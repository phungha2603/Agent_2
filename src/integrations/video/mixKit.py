"""Helpers for a film's mixing script (written by the Auto Video pipeline, not part of the style library).

Needs numpy, scipy and soundfile (the Lemo-Opuscar python environment has them). In your mix.py:

    import mixkit as mk
    nar = mk.load_narration()                  # narration.json
    voice = mk.load_voice()                    # narration.wav, stereo float, mk.SR
    n = len(voice)                             # covers the outro too (narration.json "outro"): the score resolves there
    spoken = mk.spoken_mask(nar, n)            # 1.0 while a phrase is read, 0.0 between
    quiet = mk.quiet_mask(nar, n)              # 1.0 over each pauseBefore (and a little around it)
    music = ...; foley = ...; accents = ...    # your own synthesis: stereo float arrays of length n
    music = mk.duck(music, spoken, -3)         # ease under each phrase (0.3 s down, 0.6 s back)
    music, foley = music * (1 - quiet * .9), foley * (1 - quiet * .95)
    mk.write_stems(voice, music, foley, accents)   # out/stems/*.wav, after every gain, before the limiter
    mk.write_mix(voice + music + foley + accents)  # out/mix.wav, for core/render/mux.sh

Levels while the voice speaks are short-term loudness (see the build brief); `gap_lu` reads them for you.
"""
import json
import os
import subprocess

import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfilt

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")


def db(x):
    return 10 ** (x / 20)


def rms(x):
    return float(np.sqrt(np.mean(np.square(x)) + 1e-12))


def load_narration():
    with open(os.path.join(HERE, "narration.json"), encoding="utf-8") as f:
        return json.load(f)


def load_voice():
    """narration.wav as stereo float32 at SR, padded with silence to the end of the outro when narration.json has one."""
    x, sr = sf.read(os.path.join(HERE, "narration.wav"), dtype="float32", always_2d=True)
    if sr != SR:
        x = resample_poly(x, SR, sr, axis=0).astype("float32")
    x = x if x.shape[1] == 2 else np.repeat(x[:, :1], 2, axis=1)
    outro = load_narration().get("outro")
    if outro:
        want = int(round(float(outro["end"]) * SR))
        if len(x) < want:
            x = np.concatenate([x, np.zeros((want - len(x), 2), dtype="float32")])
    return x


def _sos(kind, f, order=2):
    return butter(order, f, kind, fs=SR, output="sos")


def lp(x, f, order=2):
    return sosfilt(_sos("low", f, order), x, axis=0)


def hp(x, f, order=2):
    return sosfilt(_sos("high", f, order), x, axis=0)


def bp(x, lo, hi, order=2):
    return sosfilt(_sos("band", [lo, hi], order), x, axis=0)


def notch_band(x, lo=2000, hi=4000, cut_db=-4):
    """Take `cut_db` out of the voice's presence band (music under speech)."""
    return x + (bp(x, lo, hi) * (db(cut_db) - 1))


def _ramp(mask, attack, release):
    """Follow a 0/1 mask with a rise of `attack` seconds and a fall of `release` seconds (one-pole)."""
    a = np.exp(-1 / (SR * max(attack, 1e-3)))
    r = np.exp(-1 / (SR * max(release, 1e-3)))
    out = np.empty(len(mask), dtype="float32")
    y = 0.0
    step = 480  # 10 ms control rate keeps this fast in numpy-free python loops
    for i in range(0, len(mask), step):
        target = float(mask[i])
        k = a if target > y else r
        y = target + (y - target) * k ** step
        out[i : i + step] = y
    return out


def spoken_mask(nar, n, lead=0.0):
    """1.0 where a phrase of narration.json is being read (from `lead` seconds early), else 0.0."""
    m = np.zeros(n, dtype="float32")
    for ln in nar.get("lines", []):
        a = max(0, int((ln["start"] - lead) * SR))
        b = min(n, int(ln["end"] * SR))
        if b > a:
            m[a:b] = 1.0
    return m


def quiet_mask(nar, n, around=0.1):
    """1.0 over each scene's pauseBefore (the silence put in before a turn or a peak)."""
    m = np.zeros(n, dtype="float32")
    for sc in nar.get("scenes", []):
        p = sc.get("pauseBefore")
        if not p:
            continue
        a = max(0, int((sc["start"] - p - around) * SR))
        b = min(n, int((sc["start"] + around) * SR))
        if b > a:
            m[a:b] = 1.0
    return _ramp(m, 0.15, 0.3)


def duck(sig, spoken, amount_db=-4, attack=0.3, release=0.6):
    """Lower `sig` by `amount_db` while `spoken` is 1, easing down over `attack` s and back over `release` s.
    Look-ahead: the dip starts `attack` s before the first word, so shift the mask earlier by that much."""
    shift = int(attack * SR)
    early = np.concatenate([spoken[shift:], np.zeros(min(shift, len(spoken)), dtype=spoken.dtype)])[: len(spoken)]
    env = _ramp(early, attack, release)
    gain = 1 + (db(amount_db) - 1) * env
    return sig * gain[:, None] if sig.ndim == 2 else sig * gain


def place(buf, sig, at, gain=1.0, pan=0.0):
    """Add `sig` (mono or stereo) into stereo `buf` at `at` seconds."""
    i = int(round(at * SR))
    if i >= len(buf) or i + len(sig) <= 0:
        return
    if i < 0:
        sig = sig[-i:]
        i = 0
    sig = sig[: len(buf) - i] * gain
    if sig.ndim == 1:
        left, right = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
        buf[i : i + len(sig), 0] += sig * left * 1.414
        buf[i : i + len(sig), 1] += sig * right * 1.414
    else:
        buf[i : i + len(sig)] += sig


def _fit(x, n):
    x = np.asarray(x, dtype="float32")
    if x.ndim == 1:
        x = np.repeat(x[:, None], 2, axis=1)
    if len(x) < n:
        x = np.concatenate([x, np.zeros((n - len(x), x.shape[1]), dtype="float32")])
    return x[:n]


def write_stems(voice, music, foley, accents):
    """out/stems/{voice,music,foley,accents}.wav, all the length of the voice: write them after every gain/duck/EQ, before the limiter."""
    os.makedirs(os.path.join(OUT, "stems"), exist_ok=True)
    n = len(voice)
    for name, x in (("voice", voice), ("music", music), ("foley", foley), ("accents", accents)):
        sf.write(os.path.join(OUT, "stems", name + ".wav"), _fit(x, n), SR, subtype="PCM_24")


def write_mix(mix):
    """out/mix.wav, the sum of the stems (the limiter and the −14 LUFS master are mux.sh's)."""
    os.makedirs(OUT, exist_ok=True)
    peak = float(np.max(np.abs(mix))) if len(mix) else 0.0
    if peak > 0.98:
        mix = mix * (0.98 / peak)
    sf.write(os.path.join(OUT, "mix.wav"), _fit(mix, len(mix)), SR, subtype="PCM_24")


def gap_lu(voice_path, other_path, ffmpeg="ffmpeg"):
    """Median short-term loudness of `voice_path` minus that of `other_path` where the voice speaks, in LU
    (how far under the voice the other stem sits). Reads both files with ffmpeg ebur128."""

    def short(path):
        p = subprocess.run([ffmpeg, "-nostats", "-i", path, "-af", "ebur128=peak=none", "-f", "null", "-"], capture_output=True, text=True)
        vals = []
        for line in p.stderr.splitlines():
            if " S:" in line and " I:" in line:
                try:
                    vals.append(float(line.split(" S:")[1].split()[0]))
                except (ValueError, IndexError):
                    pass
        return np.array(vals)

    v, o = short(voice_path), short(other_path)
    k = min(len(v), len(o))
    v, o = v[:k], o[:k]
    speaking = v > (np.max(v) - 20) if k else np.array([], dtype=bool)
    return float(np.median(v[speaking] - o[speaking])) if speaking.any() else float("nan")
