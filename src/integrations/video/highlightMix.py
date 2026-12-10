"""Sound and credit label of a film with real goals cut in (highlightCut.ts runs this with the Lemo-Opuscar python).

usage: highlightMix.py <spec.json>
spec: { "stems": "<film>/out/stems", "clips": [{ "wav": "<48 kHz stereo wav>", "from": s, "to": s }],
        "label": { "text": "Highlight: Arsenal", "font": "<ttf or null>", "out": "<label.png>" },
        "out": "<mix.wav>", "underDb": 18, "musicDuck": 0.5, "ramp": 0.2 }
Inside each window the foley and the accents are out and the music is ducked; the match sound is `underDb` dB under
the voice (RMS of the voice in that window), faded in and out. The sum is limited to 0.98; mux.sh does the -14 LUFS master.
Prints one JSON line: {"ok": true, "gains": [dB per clip]}; any failure exits non-zero with the reason on stderr."""
import json
import os
import sys

import numpy as np
import soundfile as sf
from PIL import Image, ImageDraw, ImageFont

SR = 48000


def fail(msg):
    print(msg, file=sys.stderr)
    sys.exit(1)


def read_stem(folder, name):
    path = os.path.join(folder, name + ".wav")
    if not os.path.exists(path):
        fail(f"missing stem {path}")
    x, rate = sf.read(path, always_2d=True)
    if rate != SR:
        fail(f"{name}.wav is {rate} Hz, expected {SR}")
    return x.astype(np.float64)


def fit(x, n):
    """Mono or stereo to stereo, cut or zero-padded to n samples."""
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    out = np.zeros((n, 2))
    k = min(n, len(x))
    out[:k] = x[:k, :2]
    return out


def label_png(spec):
    font = None
    if spec.get("font") and os.path.exists(spec["font"]):
        font = ImageFont.truetype(spec["font"], 30)
    if font is None:
        font = ImageFont.load_default()
    im = Image.new("RGBA", (360, 52), (0, 0, 0, 150))
    ImageDraw.Draw(im).text((16, 8), spec["text"], font=font, fill=(255, 255, 255, 255))
    im.save(spec["out"])


def main():
    if len(sys.argv) != 2:
        fail("usage: highlightMix.py <spec.json>")
    spec = json.load(open(sys.argv[1]))
    label_png(spec["label"])
    folder = spec["stems"]
    voice = read_stem(folder, "voice")
    n = len(voice)
    music, foley, acc = (fit(read_stem(folder, k), n) for k in ("music", "foley", "accents"))
    ramp = float(spec.get("ramp", 0.2))
    duck = float(spec.get("musicDuck", 0.5))
    under = float(spec.get("underDb", 18))
    t = np.arange(n) / SR

    def env(a, b, low):
        k = np.clip(np.minimum((t - (a - ramp)) / ramp, ((b + ramp) - t) / ramp), 0, 1)
        return (1 - k * (1 - low))[:, None]

    fo = np.ones((n, 1))
    ac = np.ones((n, 1))
    mu = np.ones((n, 1))
    extra = np.zeros((n, 2))
    gains = []
    for clip in spec["clips"]:
        a, b = float(clip["from"]), float(clip["to"])
        fo = np.minimum(fo, env(a, b, 0.0))
        ac = np.minimum(ac, env(a, b, 0.0))
        mu = np.minimum(mu, env(a, b, duck))
        c, rate = sf.read(clip["wav"], always_2d=True)
        if rate != SR:
            fail(f"{clip['wav']} is {rate} Hz, expected {SR}")
        c = fit(c, len(c))
        n0, n1 = int(a * SR), min(n, int(b * SR))
        if n1 <= n0 or len(c) == 0:
            fail(f"empty window {a}-{b}")
        c = c[: n1 - n0]
        vr = np.sqrt(np.mean(voice[n0:n1] ** 2))
        cr = np.sqrt(np.mean(c ** 2)) + 1e-9
        g = vr * 10 ** (-under / 20) / cr
        c = c * g
        f = min(int(ramp * SR), len(c) // 2)
        if f > 0:
            r = np.linspace(0, 1, f)[:, None]
            c[:f] *= r
            c[-f:] *= r[::-1]
        extra[n0 : n0 + len(c)] += c
        gains.append(round(float(20 * np.log10(g)), 1))
    mix = voice + music * mu + foley * fo + acc * ac + extra
    peak = float(np.max(np.abs(mix))) if n else 0.0
    if peak > 0.98:
        mix = mix * (0.98 / peak)
    sf.write(spec["out"], mix, SR, subtype="PCM_24")
    print(json.dumps({"ok": True, "gains": gains}))


main()
