import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const python = path.join(os.homedir(), "lemo-opuscar", ".venv", "bin", "python");
const ready = existsSync(python);

describe("mixkit.py", () => {
  it.skipIf(!ready)("ducks under speech, keeps the silence, and writes four stems of the voice's length", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "mixkit-"));
    copyFileSync(path.resolve("src/integrations/video/mixKit.py"), path.join(dir, "mixkit.py"));
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=f=220:d=6", "-ar", "48000", "-ac", "2", path.join(dir, "narration.wav")]);
    writeFileSync(path.join(dir, "narration.json"), JSON.stringify({ lines: [{ start: 0.5, end: 2.5 }, { start: 3.2, end: 5 }], scenes: [{ start: 0, end: 3 }, { start: 3.2, end: 6, pauseBefore: 0.7 }] }));
    writeFileSync(
      path.join(dir, "mix.py"),
      `import numpy as np, mixkit as mk
nar = mk.load_narration(); voice = mk.load_voice(); n = len(voice)
sp = mk.spoken_mask(nar, n); q = mk.quiet_mask(nar, n)
t = np.arange(n) / mk.SR
music = np.stack([np.sin(2*np.pi*330*t)*.3]*2, 1).astype("float32")
ducked = mk.duck(music, sp, -12)
silent = ducked * (1 - q[:, None] * .9)
zeros = np.zeros((n, 2), dtype="float32")
mk.write_stems(voice, silent, zeros, zeros); mk.write_mix(voice + silent)
print(round(mk.rms(ducked[int(1*mk.SR):int(2*mk.SR)]) / mk.rms(music[int(1*mk.SR):int(2*mk.SR)]), 2), round(float(q.max()), 2), round(float(q[0]), 2))
`,
    );
    const out = execFileSync(python, ["mix.py"], { cwd: dir, encoding: "utf8" }).trim().split(" ");
    expect(Number(out[0])).toBeLessThan(0.35); // about -12 dB = 0.25 (the ramp is still easing)
    expect(Number(out[1])).toBeGreaterThan(0.9); // the pause is held quiet
    expect(Number(out[2])).toBe(0);
    for (const f of ["voice", "music", "foley", "accents"]) expect(existsSync(path.join(dir, "out", "stems", `${f}.wav`))).toBe(true);
    expect(existsSync(path.join(dir, "out", "mix.wav"))).toBe(true);
  });

  it.skipIf(!ready)("pads the voice with silence to the end of the outro", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "mixkit-"));
    copyFileSync(path.resolve("src/integrations/video/mixKit.py"), path.join(dir, "mixkit.py"));
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=f=220:d=6", "-ar", "48000", "-ac", "2", path.join(dir, "narration.wav")]);
    writeFileSync(path.join(dir, "narration.json"), JSON.stringify({ lines: [], scenes: [], outro: { start: 6, end: 9 } }));
    writeFileSync(path.join(dir, "len.py"), "import mixkit as mk\nprint(len(mk.load_voice()) / mk.SR)\n");
    expect(Number(execFileSync(python, ["len.py"], { cwd: dir, encoding: "utf8" }).trim())).toBeCloseTo(9, 2);
    writeFileSync(path.join(dir, "narration.json"), JSON.stringify({ lines: [], scenes: [] }));
    expect(Number(execFileSync(python, ["len.py"], { cwd: dir, encoding: "utf8" }).trim())).toBeCloseTo(6, 2);
  });
});
