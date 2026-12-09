import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createBilingualTts, createEnglishTts, exaggerationOf, type SpeakRequest } from "../src/integrations/video/englishTts.js";
import { createMockTts } from "../src/integrations/video/providers.js";
import { polishPrompt } from "../src/integrations/video/script.js";
import { biblePrompt, fieldResearchPrompt, lengthOf, researchPrompt, scriptLint, scriptPrompt, withLanguage, wordsFor } from "../src/integrations/video/script.js";
import { imageRequestsPrompt, scriptCritiquePrompt, scriptReviewPrompt } from "../src/integrations/video/collab.js";
import { publishText, seoPrompt } from "../src/integrations/video/seo.js";
import { youtubeMetadata } from "../src/integrations/video/publish.js";
import { VideoService, type VideoDeps } from "../src/integrations/video/service.js";

async function english() {
  const voicesDir = await mkdtemp(path.join(os.tmpdir(), "voices-en-"));
  const spoken: SpeakRequest[] = [];
  const en = createEnglishTts({ voicesDir, speak: async (req) => void spoken.push(req) });
  return { voicesDir, spoken, en };
}

const job = (over: object = {}) => ({ id: "v", niche: "explainer", format: "short", duration: "60s", topic: "Why the sky is blue", stage: "writing", feedback: [], publish: {}, ...over }) as any;
const script = { title: "t", description: "d", tags: [], thumbnailText: "x", scenes: [{ lines: [{ speaker: "narrator", text: "Why is the sky blue?" }], visual: "sky", onScreenText: "" }] } as any;

describe("English voices", () => {
  it("reads a preset with Kokoro and a cloned voice with Chatterbox, by the voice's name", async () => {
    const { voicesDir, spoken, en } = await english();
    await mkdir(voicesDir, { recursive: true });
    await writeFile(path.join(voicesDir, "My voice.wav"), "x");
    await en.synthesize("Hello.", "af_heart", path.join(voicesDir, "out", "a.wav"));
    await en.synthesize("Hello.", "My voice", path.join(voicesDir, "out", "b.wav"), { temperature: 1.2 });
    expect(spoken[0]).toMatchObject({ text: "Hello.", voice: "af_heart" });
    expect(spoken[0].ref).toBeUndefined();
    expect(spoken[1]).toMatchObject({ ref: path.join(voicesDir, "My voice.wav"), expr: 0.9 });
    await expect(en.synthesize("Hello.", "Hải Đăng", path.join(voicesDir, "c.wav"))).rejects.toThrow(/Không có giọng tiếng Anh/);
    const voices = await en.voices();
    expect(voices[0]).toMatchObject({ name: "My voice", label: "Giọng nhái", lang: "en" });
    expect(voices.find((v) => v.name === "bm_george")).toMatchObject({ gender: "MALE", lang: "en" });
  });

  it("maps the expression dial onto Chatterbox's range, the default onto its default", () => {
    expect(exaggerationOf(undefined)).toBe(0.5);
    expect(exaggerationOf(0.5)).toBe(0.2);
    expect(exaggerationOf(1.2)).toBe(0.9);
  });

  it("sends each voice to the provider of its language and lists both", async () => {
    const { spoken, en, voicesDir } = await english();
    const vi = createMockTts();
    const viCalls: string[] = [];
    const tts = createBilingualTts({ ...vi, synthesize: async (_t, voice) => void viCalls.push(voice) }, en);
    await tts.synthesize("Xin chào.", "mock-female", path.join(voicesDir, "a.wav"));
    await tts.synthesize("Hello.", "am_michael", path.join(voicesDir, "b.wav"));
    expect(viCalls).toEqual(["mock-female"]);
    expect(spoken.map((s) => s.voice)).toEqual(["am_michael"]);
    const voices = await tts.voices();
    expect(voices.find((v) => v.name === "mock-female")?.lang).toBe("vi");
    expect(voices.find((v) => v.name === "af_heart")?.lang).toBe("en");
    expect(tts.langs?.()).toEqual(["vi", "en"]);
    expect(tts.kind).toBe("mock"); // file names of Vietnamese lines already read do not change
  });
});

describe("number rule in the four script prompts", () => {
  const styled = (over: object = {}) => job({ engine: "styled", styled: { name: "Marker on Paper", slug: "marker-on-paper", idea: "a page" }, ...over });
  const prompts = (j: any) => [scriptPrompt({ job: j, brief: "b" }), polishPrompt(j, script, "b", []), scriptCritiquePrompt(j, "b", script), scriptReviewPrompt(j, "b", script)];
  it("is there for a Vietnamese video, as a rule for the writers and a hint for the reviewers", () => {
    const [write, polish, critique, review] = prompts(styled());
    expect(write).toContain('never "2:1"');
    expect(polish).toContain('never "2:1"');
    expect(critique).toContain('không viết "2:1"');
    expect(review).toContain('never "2:1"');
  });
  it("is left out of an English video", () => {
    for (const p of prompts(styled({ language: "en" }))) expect(p).not.toMatch(/2:1/);
  });
});

describe("English videos: prompts and checks", () => {
  it("leaves a Vietnamese video's prompts exactly as they were", () => {
    expect(withLanguage(job(), "PROMPT")).toBe("PROMPT");
    expect(withLanguage(undefined, "PROMPT")).toBe("PROMPT");
    expect(scriptPrompt({ job: job(), brief: "b" })).not.toContain("LANGUAGE OF THIS VIDEO");
  });

  it("tells every writer what is English and that the owner's papers stay Vietnamese", () => {
    const en = job({ language: "en" });
    for (const prompt of [scriptPrompt({ job: en, brief: "b" }), researchPrompt(en), seoPrompt(en, script, ["YouTube"])]) {
      expect(prompt).toMatch(/LANGUAGE OF THIS VIDEO: English/);
      expect(prompt).toMatch(/stay in Vietnamese/);
    }
    // The first word still names the kind of call.
    expect(scriptPrompt({ job: en, brief: "b" })).toMatch(/^VIDEO SCRIPT:/);
    // Muse's critique is written in Vietnamese, so its note is too.
    expect(scriptCritiquePrompt(en, "b", script)).toMatch(/NGÔN NGỮ CỦA VIDEO NÀY: tiếng Anh/);
    expect(biblePrompt({ premise: "p", genre: "g", voices: [], language: "en" })).toMatch(/title in English/);
  });

  it("sets an English explainer where its viewers live, and leaves a series and a Vietnamese video alone", () => {
    const en = job({ language: "en" });
    const series = { id: "s", title: "S", premise: "p", genre: "g", style: "anime", format: "short", characters: [{ name: "Ann", look: "l", personality: "p" }], createdAt: "" } as any;
    for (const prompt of [fieldResearchPrompt(en, "looks"), researchPrompt(en), scriptPrompt({ job: en, brief: "b" }), imageRequestsPrompt(en, "b", script, [{ scene: 1 }])]) expect(prompt).toMatch(/SETTING OF THIS VIDEO/);
    expect(fieldResearchPrompt(en, "facts")).toMatch(/^FIELD RESEARCH:/);
    expect(scriptPrompt({ job: en, series, brief: "b" })).not.toMatch(/SETTING OF THIS VIDEO/);
    for (const prompt of [fieldResearchPrompt(job(), "looks"), researchPrompt(job()), imageRequestsPrompt(job(), "b", script, [{ scene: 1 }])]) expect(prompt).not.toMatch(/SETTING OF THIS VIDEO/);
  });

  it("offers one-to-two and two-to-three minute videos", () => {
    expect(lengthOf(job({ duration: "1-2m" }))).toContain("1–2 minutes: 220–390 spoken words");
    expect(lengthOf(job({ duration: "2-3m", language: "en" }))).toContain("2–3 minutes: 380–540 spoken words");
  });

  it("asks for fewer words in English and measures a script against them", () => {
    expect(wordsFor("60s", "vi")).toEqual([180, 200]);
    expect(wordsFor("60s", "en")).toEqual([160, 180]);
    expect(lengthOf(job({ language: "en" }))).toContain("160–180 spoken words");
    const long = { ...script, scenes: [{ ...script.scenes[0], lines: [{ speaker: "narrator", text: Array(195).fill("word").join(" ") }] }] };
    expect(scriptLint(long, job()).some((x) => x.scene === 0)).toBe(false);
    expect(scriptLint(long, job({ language: "en" })).some((x) => x.scene === 0)).toBe(true);
  });

  it("finds English filler and greetings in an English script only", () => {
    const s = { ...script, scenes: [{ ...script.scenes[0], lines: [{ speaker: "narrator", text: "Hello everyone, in this video let's find out why." }] }] };
    const en = scriptLint(s, job({ language: "en" })).map((x) => x.text).join("\n");
    expect(en).toMatch(/in this video/);
    expect(en).toMatch(/chào hỏi/);
    expect(scriptLint(s, job()).map((x) => x.text).join("\n")).not.toMatch(/in this video/);
  });

  it("labels the description's key points and music credit in the video's language", () => {
    const seo = { title: "T", description: "D", keyPoints: ["One."], hashtags: ["#Sky"], tags: [] } as any;
    const music = { source: "openverse", title: "Calm", license: "CC0" } as any;
    expect(publishText(script, seo, music, "en").description).toBe('D\n\nKey points:\n• One.\n\nMusic: "Calm" (CC0)\n\n#Sky');
    expect(publishText(script, seo, music).description).toContain("Ý chính:");
  });

  it("gives a cloned voice's line the heavy lock and lets a preset through", async () => {
    const voicesDir = await mkdtemp(path.join(os.tmpdir(), "voices-en-"));
    await writeFile(path.join(voicesDir, "Mine.wav"), "x");
    await writeFile(path.join(voicesDir, ".upload-1.wav"), "x");
    let locked = 0;
    const en = createEnglishTts({ voicesDir, speak: async () => {}, heavy: async (run) => (locked++, run()) });
    await en.synthesize("Hi.", "af_heart", path.join(voicesDir, "a.wav"));
    expect(locked).toBe(0);
    await en.synthesize("Hi.", "Mine", path.join(voicesDir, "b.wav"));
    expect(locked).toBe(1);
    expect((await en.voices()).filter((v) => v.label === "Giọng nhái").map((v) => v.name)).toEqual(["Mine"]);
  });

  it("marks an English upload as English", () => {
    const meta = { script, niche: "explainer" as const, privacy: "private" as const };
    expect(youtubeMetadata(meta).snippet.defaultLanguage).toBe("vi");
    expect(youtubeMetadata({ ...meta, language: "en" }).snippet.defaultAudioLanguage).toBe("en");
  });
});

describe("English videos: the service", () => {
  const publisher = (ready: boolean) => ({ youtubeReady: ready, facebookReady: false, youtube: async () => ({ id: "y", url: "u" }), facebook: async () => ({ id: "f", url: "u" }), youtubeViews: async () => 1, facebookViews: async () => 1 });
  async function service(over: Partial<VideoDeps> = {}) {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), "video-en-"));
    const { en, spoken } = await english();
    const svc = new VideoService({ dataDir, gemini: null, claude: null, tts: createBilingualTts(createMockTts(), en), renderer: {} as any, publisher: publisher(true), defaultVoice: "mock-female", ...over });
    await svc.init();
    return { svc, spoken };
  }

  it("refuses an English video when no English voice is set up", async () => {
    const { svc } = await service({ tts: createMockTts() });
    await expect(svc.createExplainer({ topic: "Why the sky is blue", engine: "collab", language: "en" })).rejects.toThrow(/VIDEO_TTS_EN/);
    expect(svc.snapshot().config.english).toBe(false);
  });

  it("refuses a voice of the other language", async () => {
    const { svc } = await service();
    await expect(svc.createExplainer({ topic: "Why the sky is blue", engine: "collab", language: "en", voice: "mock-female" })).rejects.toThrow(/đọc tiếng Việt, video này là tiếng Anh/);
    await expect(svc.createExplainer({ topic: "Vì sao trời xanh", engine: "collab", voice: "af_heart" })).rejects.toThrow(/đọc tiếng Anh, video này là tiếng Việt/);
  });

  it("reads the English sample with the English default voice", async () => {
    const { svc, spoken } = await service({ ffmpeg: "true" });
    await svc.previewVoice("", "en").catch(() => {}); // the fake worker writes no file
    expect(spoken[0]).toMatchObject({ voice: "af_heart" });
    expect(spoken[0].text).toMatch(/^Hello/);
    // A named English voice gets the English sample even when the page does not say the language.
    await svc.previewVoice("am_michael").catch(() => {});
    expect(spoken[1]).toMatchObject({ voice: "am_michael" });
    expect(spoken[1].text).toMatch(/^Hello/);
  });

  it("does not play an old recording for a cloned voice added again under the same name", async () => {
    const voicesDir = await mkdtemp(path.join(os.tmpdir(), "voices-en-"));
    const en = createEnglishTts({ voicesDir, speak: async () => {} });
    const { svc } = await service({ tts: createBilingualTts(createMockTts(), en) });
    await writeFile(path.join(voicesDir, "Mine.wav"), "first recording");
    const first = await svc.previewVoice("Mine");
    expect(await svc.previewVoice("Mine")).toBe(first);
    await writeFile(path.join(voicesDir, "Mine.wav"), "another, longer recording");
    expect(await svc.previewVoice("Mine")).not.toBe(first);
    // A preset has no recording: its sample keeps one name.
    expect(await svc.previewVoice("af_heart")).toBe(await svc.previewVoice("af_heart"));
    // A second voice under a taken name is refused: replacing goes through removing.
    await expect(svc.addVoice("Mine", Buffer.alloc(30_000), "wav", "en")).rejects.toThrow(/Đã có giọng nhái tên "Mine"/);
  });

  it("keeps the 1-2 and 2-3 minute lengths a video is created with", async () => {
    const { svc } = await service();
    await expect(svc.createExplainer({ topic: "Vì sao trời xanh", engine: "nope", duration: "2-3m" })).rejects.toThrow(/Chọn kiểu dựng/);
  });

  it("keeps English videos off the Vietnamese channel", async () => {
    const { svc } = await service();
    const c = svc.snapshot().config;
    expect(c.youtube).toBe(true);
    expect(c.publishEn).toEqual({ youtube: false, facebook: false });
    const withEn = await service({ publisherEn: publisher(true) });
    expect(withEn.svc.snapshot().config.publishEn.youtube).toBe(true);
  });
});
