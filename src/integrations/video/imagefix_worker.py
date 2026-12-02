# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = [
#   "torch>=2.2",
#   "numpy<3",
#   "pillow>=10",
#   "spandrel>=0.4",
# ]
# ///
"""
Fixes for AI pictures, run by the dashboard with `uv run --script`:

  inpaint IN OUT BOXES_JSON   paint over text/logo boxes (LaMa, Apache-2.0)
  upscale IN OUT MIN_WIDTH    sharpen a picture up to at least MIN_WIDTH (Real-ESRGAN x2, BSD-3)
  upscale-batch PAIRS_JSON MIN_WIDTH   the same for [[in, out], ...] with one model load

Both models load through spandrel (MIT) from files in MODELS_DIR (downloaded
once from their official GitHub releases). Prints one JSON line.
"""
import json
import warnings
import os
import sys
import urllib.request

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter
from spandrel import ModelLoader

warnings.filterwarnings("ignore")

MODELS_DIR = os.environ.get("IMAGEFIX_MODELS", os.path.expanduser("~/.cache/imagefix"))
MODELS = {
    "lama": ("big-lama.pt", "https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt"),
    "esrgan": ("RealESRGAN_x2plus.pth", "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth"),
}
DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"


def model_file(name):
    file, url = MODELS[name]
    path = os.path.join(MODELS_DIR, file)
    if not os.path.exists(path):
        os.makedirs(MODELS_DIR, exist_ok=True)
        urllib.request.urlretrieve(url, path + ".part")
        os.rename(path + ".part", path)
    return path


def model(name):
    if name == "lama":
        # The released big-lama.pt is TorchScript; it runs on the CPU (a few seconds a picture).
        return torch.jit.load(model_file(name), map_location="cpu").eval()
    return ModelLoader().load_from_file(model_file(name)).to(DEVICE).eval()


def to_tensor(img):
    return torch.from_numpy(np.asarray(img, dtype=np.float32) / 255.0).permute(2, 0, 1).unsqueeze(0).to(DEVICE)


def to_image(t):
    return Image.fromarray((t.squeeze(0).permute(1, 2, 0).clamp(0, 1).cpu().numpy() * 255).round().astype(np.uint8))


# LaMa's memory grows with the area it is shown (measured: 512² px 4.4 GB, 768² 9 GB,
# a whole 1536×2752 picture 51 GB), so it only sees each box with its surroundings,
# at most LAMA_SIDE px a side. A 256 px crop left marks; 512 matched the whole-picture result.
LAMA_MARGIN = 192
LAMA_MIN = 512
LAMA_SIDE = 512


def lama_regions(rects, w, h):
    """One crop per box (boxes whose crops overlap share one): the box, LAMA_MARGIN around it, at least LAMA_MIN a side."""
    out = []
    for x0, y0, x1, y1 in rects:
        # Exactly LAMA_MIN for a small box: one pixel more and the crop would be resampled for nothing.
        gx = max(2 * LAMA_MARGIN, LAMA_MIN - (x1 - x0))
        gy = max(2 * LAMA_MARGIN, LAMA_MIN - (y1 - y0))
        r = [x0 - gx // 2, y0 - gy // 2, x1 + gx - gx // 2, y1 + gy - gy // 2]
        # Pushed back inside the picture rather than cut, so a logo in a corner keeps its full context.
        if r[0] < 0:
            r[2] -= r[0]
            r[0] = 0
        if r[1] < 0:
            r[3] -= r[1]
            r[1] = 0
        if r[2] > w:
            r[0] -= r[2] - w
            r[2] = w
        if r[3] > h:
            r[1] -= r[3] - h
            r[3] = h
        out.append([max(0, r[0]), max(0, r[1]), r[2], r[3]])
    merged = True
    while merged:
        merged = False
        for i in range(len(out)):
            for j in range(i + 1, len(out)):
                a, b = out[i], out[j]
                if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                    out[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                    del out[j]
                    merged = True
                    break
            if merged:
                break
    return out


def lama_patch(net, img, mask):
    """Inpaints one crop; a crop larger than LAMA_SIDE is worked on smaller and scaled back."""
    w, h = img.size
    k = min(1.0, LAMA_SIDE / max(w, h))
    sw, sh = max(8, round(w * k)), max(8, round(h * k))
    small = img.resize((sw, sh), Image.LANCZOS) if k < 1 else img
    smask = mask.resize((sw, sh), Image.BILINEAR) if k < 1 else mask
    # LaMa wants sides divisible by 8.
    pw, ph = (8 - sw % 8) % 8, (8 - sh % 8) % 8
    padded = Image.new("RGB", (sw + pw, sh + ph))
    padded.paste(small)
    pmask = Image.new("L", (sw + pw, sh + ph), 0)
    pmask.paste(smask)
    m = (torch.from_numpy(np.asarray(pmask, dtype=np.float32) / 255.0)[None, None] > 0.5).float()
    image = torch.from_numpy(np.asarray(padded, dtype=np.float32) / 255.0).permute(2, 0, 1).unsqueeze(0)
    with torch.no_grad():
        result = to_image(net(image, m)).crop((0, 0, sw, sh))
    return result.resize((w, h), Image.LANCZOS) if k < 1 else result


def inpaint(src, out, boxes):
    img = Image.open(src).convert("RGB")
    w, h = img.size
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    rects = []
    # Boxes are [ymin, xmin, ymax, xmax] on a 0–1000 scale (Gemini's detection format), padded a little.
    pad_x, pad_y = 0.015 * w, 0.015 * h
    for b in boxes:
        y0, x0, y1, x1 = [max(0, min(1000, float(v))) for v in b]
        r = (int(max(0, x0 / 1000 * w - pad_x)), int(max(0, y0 / 1000 * h - pad_y)), int(min(w, x1 / 1000 * w + pad_x)), int(min(h, y1 / 1000 * h + pad_y)))
        if r[2] <= r[0] or r[3] <= r[1]:
            continue
        draw.rectangle((r[0], r[1], r[2] - 1, r[3] - 1), fill=255)
        rects.append(r)
    mask = mask.filter(ImageFilter.MaxFilter(9))
    net = model("lama") if rects else None
    # Only the masked pixels change: everything else stays the drawer's own.
    soft = mask.filter(ImageFilter.GaussianBlur(2))
    for region in lama_regions(rects, w, h):
        patch = lama_patch(net, img.crop(region), mask.crop(region))
        img.paste(patch, region[:2], soft.crop(region))
    img.save(out)
    return {"ok": True, "size": [w, h]}


def upscale(src, out, min_width, net=None):
    img = Image.open(src).convert("RGB")
    if img.width >= min_width:
        img.save(out)
        return {"ok": True, "size": list(img.size), "upscaled": False}
    with torch.no_grad():
        big = to_image((net or model("esrgan"))(to_tensor(img)))
    big.save(out)
    return {"ok": True, "size": list(big.size), "upscaled": True}


def upscale_batch(pairs, min_width):
    # One model load for every picture of a video.
    net = model("esrgan")
    done = [upscale(src, out, min_width, net) for src, out in pairs]
    return {"ok": True, "upscaled": sum(1 for d in done if d["upscaled"])}


if __name__ == "__main__":
    cmd = sys.argv[1]
    try:
        if cmd == "inpaint":
            res = inpaint(sys.argv[2], sys.argv[3], json.loads(sys.argv[4]))
        elif cmd == "upscale-batch":
            res = upscale_batch(json.loads(sys.argv[2]), int(sys.argv[3]))
        elif cmd == "upscale":
            res = upscale(sys.argv[2], sys.argv[3], int(sys.argv[4]))
        else:
            raise SystemExit(f"unknown command {cmd}")
    except Exception as e:  # one JSON line either way, so the caller reads the reason
        print(json.dumps({"ok": False, "error": (str(e) or type(e).__name__)[:500]}))
        sys.exit(1)
    print(json.dumps(res))
