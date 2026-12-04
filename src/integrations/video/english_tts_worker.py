# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = [
#   "mlx-audio==0.6.9",
#   "misaki[en]==0.9.4",
#   "en-core-web-sm @ https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl",
#   "soundfile",
#   "scipy",
#   "numpy",
# ]
# ///
"""
English voices for the dashboard, run with `uv run --script` and kept alive
between lines (models stay loaded). One JSON request per stdin line, one JSON
answer per stdout line:

  {"id", "text", "out", "voice": "af_heart"}                 Kokoro preset (Apache-2.0)
  {"id", "text", "out", "ref": "clip.wav", "expr": 0.5}      Chatterbox clone (MIT)

Both run on MLX through mlx-audio (MIT). Output is 48 kHz mono 16-bit, the
format the Vietnamese voice already has.
"""
import json
import os
import sys

# The libraries print progress to stdout; answers must be the only thing there.
ANSWERS = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

OUT_RATE = 48000
KOKORO = "mlx-community/Kokoro-82M-bf16"
CHATTERBOX = "mlx-community/chatterbox-fp16"
# Chatterbox samples its speech: now and then it drops or repeats words.
# A read far off the length the words need is thrown away and done again.
WORDS_PER_SEC = 3.0
TRIES = 3

models = {}


def model(name):
    if name not in models:
        from mlx_audio.tts.utils import load_model

        models[name] = load_model(name)
    return models[name]


def collect(results):
    parts = [np.asarray(r.audio, dtype=np.float32).reshape(-1) for r in results]
    if not parts:
        raise RuntimeError("no audio")
    return np.concatenate(parts)


def kokoro(text, voice):
    m = model(KOKORO)
    return collect(m.generate(text, voice=voice, speed=1.0, lang_code=voice[0], verbose=False)), m.sample_rate


def chatterbox(text, ref, expr):
    m = model(CHATTERBOX)
    words = max(1, len(text.split()))
    expected = words / WORDS_PER_SEC
    best = None
    last_err = None
    for _ in range(TRIES):
        try:
            audio = collect(m.generate(text, ref_audio=ref, exaggeration=expr, verbose=False))
        except Exception as e:
            # Keep an earlier valid attempt if a retry fails transiently.
            last_err = e
            continue
        sec = len(audio) / m.sample_rate
        if sec <= 0:
            last_err = RuntimeError("empty audio")
            continue
        off = abs(sec - expected) / expected
        if best is None or off < best[0]:
            best = (off, audio)
        # Short lines vary more per word, so they get more room; allow slow 1-word reads without accepting runaway hallucinations.
        lo = max(0.25, 0.5 - min(0.2, 1 / words))
        hi = 1.8 + min(1.0, 4 / words)
        max_sec = max(2.0, expected * hi) if words == 1 else expected * hi
        if expected * lo <= sec <= max_sec:
            break
    if best is None:
        raise last_err or RuntimeError("no audio")
    return best[1], m.sample_rate


def speak(req):
    text = " ".join(str(req["text"]).split())
    if not text:
        raise ValueError("empty text")
    if req.get("ref"):
        audio, rate = chatterbox(text, req["ref"], float(req.get("expr", 0.5)))
    else:
        audio, rate = kokoro(text, req["voice"])
    if rate != OUT_RATE:
        audio = resample_poly(audio, OUT_RATE, rate)
    peak = float(np.max(np.abs(audio))) if len(audio) else 0.0
    if peak > 0.98:
        audio = audio * (0.98 / peak)
    sf.write(req["out"], audio, OUT_RATE, subtype="PCM_16")
    return {"sec": round(len(audio) / OUT_RATE, 3)}


def main():
    ANSWERS.write(json.dumps({"ready": True}) + "\n")
    ANSWERS.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req = {}
        try:
            req = json.loads(line)
            res = {"id": req.get("id"), "ok": True, **speak(req)}
        except Exception as e:  # one bad line must not end the worker
            res = {"id": req.get("id"), "ok": False, "error": f"{type(e).__name__}: {e}"[:400]}
        ANSWERS.write(json.dumps(res) + "\n")
        ANSWERS.flush()


if __name__ == "__main__":
    main()
