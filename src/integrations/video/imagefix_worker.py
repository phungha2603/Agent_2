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
  serve                       persistent NDJSON mode keeping models warm in memory

Both models load through spandrel (MIT) from files in MODELS_DIR (downloaded
once from their official GitHub releases). Prints one JSON line per command.
"""
import hashlib
import json
import os
import shutil
import sys
import urllib.request
import warnings

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter
from spandrel import ModelLoader

warnings.filterwarnings("ignore")

MODELS_DIR = os.environ.get("IMAGEFIX_MODELS", os.path.expanduser("~/.cache/imagefix"))
MIN_MODEL_BYTES = 10 * 1024 * 1024
DOWNLOAD_TIMEOUT_SEC = 120
MODELS = {
    "lama": (
        "big-lama.pt",
        "https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt",
        "7ba7aa7ac37a4d41fdbbeba3a2af7ead18058552997e3a3cd1a3b2210c9e6b4c",
    ),
    "esrgan": (
        "RealESRGAN_x2plus.pth",
        "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth",
        "49fafd45f8fd7aa8d31ab2a22d14d91b536c34494a5cfe31eb5d89c2fa266abb",
    ),
}
DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"
TILE_SIZE = 512
TILE_PAD = 32
_LOADED = {}


def _sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1 << 20)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def _verify_model_file(path, expected_hash):
    size = os.path.getsize(path)
    if size < MIN_MODEL_BYTES:
        raise RuntimeError(f"Model file {os.path.basename(path)} too small ({size} bytes) — download truncated")
    if os.environ.get("IMAGEFIX_SKIP_HASH") == "1" or not expected_hash:
        return
    actual = _sha256_file(path)
    if actual != expected_hash:
        raise RuntimeError(f"Model SHA-256 mismatch for {os.path.basename(path)}: got {actual[:12]}, expected {expected_hash[:12]}")


def model_file(name):
    file, url, expected_hash = MODELS[name]
    path = os.path.join(MODELS_DIR, file)
    if os.path.exists(path):
        try:
            _verify_model_file(path, expected_hash)
            return path
        except Exception:
            # Remove truncated or corrupted cache file and re-download cleanly.
            try:
                os.remove(path)
            except OSError:
                pass
    os.makedirs(MODELS_DIR, exist_ok=True)
    tmp = f"{path}.part.{os.getpid()}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "imagefix-worker/1.0"})
        with urllib.request.urlopen(req, timeout=DOWNLOAD_TIMEOUT_SEC) as resp:
            content_len = resp.headers.get("Content-Length")
            expected_len = int(content_len) if content_len and content_len.isdigit() else None
            hasher = hashlib.sha256()
            written = 0
            with open(tmp, "wb") as out_f:
                while True:
                    chunk = resp.read(1 << 20)
                    if not chunk:
                        break
                    out_f.write(chunk)
                    hasher.update(chunk)
                    written += len(chunk)
                out_f.flush()
                os.fsync(out_f.fileno())
        if expected_len is not None and written != expected_len:
            raise RuntimeError(f"Incomplete download for {file}: {written}/{expected_len} bytes")
        if written < MIN_MODEL_BYTES:
            raise RuntimeError(f"Downloaded {file} too small ({written} bytes)")
        if os.environ.get("IMAGEFIX_SKIP_HASH") != "1" and expected_hash:
            actual = hasher.hexdigest()
            if actual != expected_hash:
                raise RuntimeError(f"SHA-256 mismatch for {file}: got {actual[:12]}, expected {expected_hash[:12]}")
        os.replace(tmp, path)
    except Exception:
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except OSError:
            pass
        raise
    return path


def model(name):
    if name in _LOADED:
        return _LOADED[name]
    if name == "lama":
        # The released big-lama.pt is TorchScript; it runs on the CPU (a few seconds a picture).
        net = torch.jit.load(model_file(name), map_location="cpu").eval()
    else:
        net = ModelLoader().load_from_file(model_file(name)).to(DEVICE).eval()
    _LOADED[name] = net
    return net


def empty_device_cache():
    if DEVICE == "mps" and hasattr(torch, "mps"):
        torch.mps.empty_cache()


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


def _upscale_tiled(net, img):
    w, h = img.size
    if w <= TILE_SIZE and h <= TILE_SIZE:
        with torch.no_grad():
            return to_image(net(to_tensor(img)))
    scale = getattr(net, "scale", 2)
    out_img = Image.new("RGB", (w * scale, h * scale))
    with torch.no_grad():
        for y in range(0, h, TILE_SIZE):
            y1 = min(y + TILE_SIZE, h)
            py0 = max(0, y - TILE_PAD)
            py1 = min(h, y1 + TILE_PAD)
            for x in range(0, w, TILE_SIZE):
                x1 = min(x + TILE_SIZE, w)
                px0 = max(0, x - TILE_PAD)
                px1 = min(w, x1 + TILE_PAD)
                tile = img.crop((px0, py0, px1, py1))
                up_tile = to_image(net(to_tensor(tile)))
                cx0 = (x - px0) * scale
                cy0 = (y - py0) * scale
                cx1 = (x1 - px0) * scale
                cy1 = (y1 - py0) * scale
                out_img.paste(up_tile.crop((cx0, cy0, cx1, cy1)), (x * scale, y * scale))
    return out_img


def upscale(src, out, min_width, net=None):
    with Image.open(src) as opened:
        w, h = opened.size
        if w >= min_width:
            if os.path.abspath(src) != os.path.abspath(out):
                shutil.copy2(src, out)
            return {"ok": True, "size": [w, h], "upscaled": False}
        img = opened.convert("RGB")
    big = _upscale_tiled(net or model("esrgan"), img)
    big.save(out)
    empty_device_cache()
    return {"ok": True, "size": list(big.size), "upscaled": True}


def upscale_batch(pairs, min_width):
    # Skip loading Real-ESRGAN completely if every image is already wide enough.
    net = None
    upscaled = 0
    for src, out in pairs:
        with Image.open(src) as opened:
            w, h = opened.size
            if w >= min_width:
                if os.path.abspath(src) != os.path.abspath(out):
                    shutil.copy2(src, out)
                continue
            img = opened.convert("RGB")
        if net is None:
            net = model("esrgan")
        big = _upscale_tiled(net, img)
        big.save(out)
        empty_device_cache()
        upscaled += 1
    return {"ok": True, "upscaled": upscaled}


def dispatch(req):
    cmd = req.get("cmd")
    if cmd == "inpaint":
        return inpaint(req["src"], req["out"], req["boxes"])
    if cmd == "upscale":
        return upscale(req["src"], req["out"], int(req["min_width"]))
    if cmd in ("upscale_batch", "upscale-batch"):
        return upscale_batch(req["pairs"], int(req["min_width"]))
    if cmd == "ping":
        return {"ok": True}
    raise ValueError(f"unknown command {cmd}")


def serve():
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            res = dispatch(json.loads(line))
        except Exception as e:
            res = {"ok": False, "error": (str(e) or type(e).__name__)[:500]}
        sys.stdout.write(json.dumps(res) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "serve":
        serve()
        sys.exit(0)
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
