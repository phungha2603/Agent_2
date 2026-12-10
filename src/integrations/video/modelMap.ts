/**
 * Which model runs each Auto Video step, from the values the dashboard was
 * started with (config.ts resolves them). Shown on /video so the owner can
 * check them and ask for changes; `env` names the setting that changes a row.
 */

export interface ModelRow {
  stage: string;
  step: string;
  /** Which video types run the step. */
  styles: string;
  who: string;
  model: string;
  via: string;
  fallback?: string;
  env?: string;
  /** False: the step is off or not connected with the current settings. */
  on: boolean;
}

export interface ModelInputs {
  /** Light Gemini model on the free API keys; undefined = no real Gemini. */
  geminiLight?: string;
  /** Strong Gemini model run through Antigravity (`agy`). */
  geminiStrong?: string;
  /** Model the AI-collab pictures are drawn with on gemini.google.com; undefined = Muse draws. */
  geminiWeb?: string;
  /** Who draws them in that model: "Gemini iPhone" or "Gemini web" (the default). */
  imageDrawer?: string;
  /** Configured retry count for Gemini drawer (default 5). */
  geminiWebAttempts?: number;
  collab?: { claude: string; gemini: string };
  /** Claude model of the LumReels scripts; "" = the CLI's default; undefined = no real Claude. */
  claude?: string;
  claudeVia: "cli" | "api";
  /** True when Claude CLI can open rendered frames with Read (VIDEO_EDIT_REVIEW_ROUNDS > 0 && cli). */
  claudeFrameReview?: boolean;
  muse: boolean;
  textCheck?: string;
  /** Model that finds the things the cut points at in their pictures. */
  locate?: string;
  /** Model that watches each Muse clip as video. */
  clipWatch?: string;
  /** Model that searches the web for the field research and writes an explainer's picture requests. */
  visual?: string;
  tts: string;
  /** English voices on this machine (Kokoro presets, Chatterbox clones). */
  ttsEn?: boolean;
  music: { ai: boolean; stock: boolean };
  imageFix: boolean;
  rea?: { vlm: boolean; model?: string };
  hyperframes?: string;
  /** Claude model that settles a styled film's style, builds the film and fixes it. */
  styled?: string;
  /** The cut of real goals into a styled film (highlightCut.ts): the Gemini model that finds the goals in the highlight; undefined = off. */
  highlightCut?: { locate: string };
  /** Model that looks at frames of a built styled film. */
  styledReview?: string;
  /** The styled film is watched whole on gemini.google.com instead of in frames through agy. */
  styledReviewWeb?: "mcp" | "web";
  lumreels?: string;
  /** The AI-look fix on the final review: the model that looks at the frames, the one that plans the fixes. */
  aiFix?: { review: string; propose: string };
}

const EXPLAINER = "AI phối hợp (video giải thích)";
const COLLAB = "AI phối hợp, phim dài tập";
const STYLED = "Phim phong cách";
const EXPLAINERS = `${EXPLAINER}, phim phong cách`;
const WRITTEN = `${COLLAB}, phim phong cách`;
const SOLO = "LumReels";
const ALL = "Mọi kiểu";

export function videoModelMap(m: ModelInputs): ModelRow[] {
  const light = m.geminiLight ?? "—";
  const gemini = (model: string | undefined, session = false) =>
    model && model === m.geminiStrong
      ? { model, via: session ? "Antigravity (agy), 1 hội thoại mỗi video + /compact" : "Antigravity (agy), mỗi lượt 1 hội thoại", fallback: `Lượt đó chạy ${light} (API free)` }
      : { model: model ?? "—", via: "Gemini API free (GEMINI_API_KEYS)", fallback: "Thử key khác trong bể" };
  const claudeModel = m.claude === undefined ? "—" : m.claude || "Mặc định của Claude CLI";
  const claudeVia = m.claudeVia === "api" ? "Claude API" : "Claude CLI";
  const strong = gemini(m.geminiStrong ?? m.geminiLight);
  const collabGemini = gemini(m.collab?.gemini, true);
  const collabClaude = { who: "Claude", model: m.collab?.claude ?? "—", via: claudeVia, env: "VIDEO_COLLAB_CLAUDE_MODEL", on: Boolean(m.collab) };
  const soloClaude = { who: "Claude", model: claudeModel, via: claudeVia, env: "VIDEO_CLAUDE_MODEL", on: m.claude !== undefined };
  const muse = { model: "Model của Muse", via: "Muse (MCP, bể tài khoản)" };
  const attempts = m.geminiWebAttempts ?? 5;
  const drawer = !m.geminiWeb
    ? { who: "Muse", ...muse, env: "VIDEO_COLLAB_IMAGES" }
    : m.imageDrawer === "Gemini iPhone"
      ? { who: "Gemini iPhone", model: m.geminiWeb, via: "App Gemini trên iPhone (USB + WebDriverAgent)", fallback: `Vẽ lại tối đa ${attempts} lần → cảnh đó báo lỗi; iPhone mất kết nối → video dừng và báo (Muse không vẽ thay)`, env: "GEMINI_WEB_MODEL" }
      : { who: "Gemini web", model: m.geminiWeb, via: "gemini.google.com (Chrome + Playwright)", fallback: `Vẽ lại tối đa ${attempts} lần → cảnh đó báo lỗi; mất đăng nhập → video dừng và báo (Muse không vẽ thay)`, env: "GEMINI_WEB_MODEL" };
  const styledOn = Boolean(m.styled && m.collab);
  const styledReviewOn = Boolean(styledOn && m.styledReview);
  const styleGemini = m.visual
    ? { model: m.visual, via: "Antigravity (agy), mỗi lượt 1 hội thoại" }
    : gemini(m.collab?.gemini);
  const canReadFrames = m.claudeFrameReview ?? m.claudeVia === "cli";

  return [
    { stage: "Nghiên cứu", step: "Nghiên cứu chủ đề", styles: SOLO, who: "Gemini", ...strong, env: "GEMINI_MODEL_STRONG", on: Boolean(m.geminiLight) },
    { stage: "Nghiên cứu", step: "Dàn ý tập phim", styles: "Phim dài tập", who: "Gemini", ...strong, env: "GEMINI_MODEL_STRONG", on: Boolean(m.geminiLight && m.collab) },
    { stage: "Nghiên cứu", step: "Tra cứu web: dữ kiện và \"ngoài đời trông ra sao\"", styles: EXPLAINERS, who: "Gemini", model: m.visual ?? "—", via: "Antigravity (agy), mỗi lượt 1 hội thoại, có tìm web", fallback: "Claude viết từ kiến thức sẵn có", env: "VIDEO_VISUAL_MODEL", on: Boolean(m.visual) && Boolean(m.collab) },
    { stage: "Nghiên cứu", step: "Viết bản nghiên cứu, xét mục \"ngoài đời trông ra sao\", sửa theo góp ý", styles: EXPLAINERS, ...collabClaude },
    { stage: "Nghiên cứu", step: "Góp ý bản nghiên cứu", styles: EXPLAINERS, who: "Gemini", ...collabGemini, env: "VIDEO_COLLAB_GEMINI_MODEL", on: Boolean(m.collab) },

    { stage: "Kịch bản", step: "Bộ khung series (bible)", styles: "Phim dài tập", ...soloClaude },
    { stage: "Kịch bản", step: "Viết kịch bản", styles: SOLO, ...soloClaude },
    { stage: "Kịch bản", step: "Chọn phong cách và hướng hình (mỗi bên tối đa 5 lượt, tới khi cùng ý)", styles: STYLED, who: "Gemini", ...styleGemini, fallback: "Hết lượt mà chưa cùng ý → Gemini quyết định giữa hai đề xuất cuối, báo ở bước duyệt kịch bản", env: "VIDEO_VISUAL_MODEL", on: styledOn },
    { stage: "Kịch bản", step: "Chọn phong cách và hướng hình (mỗi bên tối đa 5 lượt, tới khi cùng ý)", styles: STYLED, who: "Claude", model: m.styled ?? "—", via: claudeVia, env: "VIDEO_STYLED_MODEL", on: styledOn },
    { stage: "Kịch bản", step: "Viết kịch bản", styles: WRITTEN, who: "Gemini", ...collabGemini, env: "VIDEO_COLLAB_GEMINI_MODEL", on: Boolean(m.collab) },
    { stage: "Kịch bản", step: "Góp ý kịch bản (tài khoản không làm video, nếu có)", styles: WRITTEN, who: "Muse", ...muse, fallback: "Thử lại 1 lần", on: Boolean(m.collab) && m.muse },
    { stage: "Kịch bản", step: "Duyệt kịch bản", styles: WRITTEN, ...collabClaude },
    { stage: "Kịch bản", step: "Đánh bóng kịch bản", styles: EXPLAINERS, ...collabClaude },
    { stage: "Kịch bản", step: "Đánh bóng kịch bản", styles: SOLO, ...soloClaude },

    { stage: "Hình ảnh", step: "Ảnh tham chiếu nhân vật", styles: "Phim dài tập", ...drawer, on: Boolean(m.geminiWeb) || m.muse },
    { stage: "Hình ảnh", step: "Viết yêu cầu vẽ ảnh", styles: EXPLAINER, who: "Gemini", model: m.visual ?? "—", via: "Antigravity (agy), mỗi lượt 1 hội thoại", fallback: `Gemini ${m.collab?.gemini ?? ""} viết thay`, env: "VIDEO_VISUAL_MODEL", on: Boolean(m.visual) && Boolean(m.collab) },
    { stage: "Hình ảnh", step: m.visual ? "Viết yêu cầu chuyển động (phim dài tập: cả yêu cầu vẽ ảnh)" : "Viết yêu cầu vẽ ảnh và chuyển động", styles: COLLAB, who: "Gemini", ...collabGemini, env: "VIDEO_COLLAB_GEMINI_MODEL", on: Boolean(m.collab) },
    { stage: "Hình ảnh", step: "Vẽ ảnh", styles: COLLAB, ...drawer, on: Boolean(m.collab) && (Boolean(m.geminiWeb) || m.muse) },
    { stage: "Hình ảnh", step: "Dò chữ/số/watermark trong ảnh và 5 khung mỗi clip", styles: COLLAB, who: "Gemini", model: m.textCheck ?? "—", via: "Gemini API free", env: "VIDEO_IMAGE_CHECK_MODEL", on: Boolean(m.textCheck && m.collab) },
    { stage: "Hình ảnh", step: "Xem từng clip dạng video, tìm chuyển động lộ AI", styles: COLLAB, who: "Gemini", model: m.clipWatch ?? "—", via: "Antigravity (agy), mở file clip", fallback: "Không xem được thì clip vẫn dùng", env: "VIDEO_CLIP_WATCH_MODEL", on: Boolean(m.clipWatch && m.collab && m.muse) },
    { stage: "Hình ảnh", step: "Định vị vật được chú thích trong ảnh", styles: EXPLAINER, who: "Gemini", model: m.locate ?? "—", via: "Gemini API free", fallback: "Không thấy vật thì bỏ chú thích", env: "VIDEO_LOCATE_MODEL", on: Boolean(m.locate) && Boolean(m.collab) },
    { stage: "Hình ảnh", step: "Xoá chữ/logo, làm nét", styles: COLLAB, who: "LaMa + Real-ESRGAN", model: "big-lama + RealESRGAN x2plus", via: "Trên máy (uv)", on: m.imageFix },

    { stage: "Âm thanh", step: "Giọng đọc", styles: ALL, who: "VieNeu-TTS", model: m.tts === "vieneu" ? "VieNeu-TTS-v3-Turbo" : "Giọng giả (mock)", via: "Trên máy", env: "VIENEU_DIR", on: m.tts === "vieneu" },
    { stage: "Âm thanh", step: "Giọng đọc tiếng Anh: giọng có sẵn", styles: WRITTEN, who: "Kokoro", model: "Kokoro-82M (mlx-audio)", via: "Trên máy", env: "VIDEO_TTS_EN", on: Boolean(m.ttsEn) },
    { stage: "Âm thanh", step: "Giọng đọc tiếng Anh: giọng nhái", styles: WRITTEN, who: "Chatterbox", model: "chatterbox-fp16 (mlx-audio)", via: "Trên máy", env: "VIDEO_TTS_EN", on: Boolean(m.ttsEn) },
    { stage: "Âm thanh", step: "Nhạc nền", styles: COLLAB, who: "ACE-Step", model: "acestep-v15-turbo", via: "Trên máy", fallback: m.music.stock ? "Nhạc CC0 từ Openverse" : undefined, env: "ACESTEP_DIR", on: m.music.ai },

    { stage: "Clip và dựng", step: "Ảnh góc máy thứ hai (cảnh nhiều clip), vẽ từ ảnh đã duyệt", styles: COLLAB, ...drawer, fallback: "Không vẽ được hoặc còn chữ → bỏ clip đó, cảnh dùng các clip còn lại", on: Boolean(m.collab) && Boolean(m.geminiWeb) },
    { stage: "Clip và dựng", step: "Clip 10 giây từ ảnh", styles: COLLAB, who: "Muse", ...muse, fallback: "Clip ít chuyển động → làm lại 1 lần", on: Boolean(m.collab) && m.muse },
    { stage: "Clip và dựng", step: "Sơ đồ động (HyperFrames)", styles: EXPLAINER, who: "Claude", model: m.hyperframes ?? "—", via: "Claude CLI có công cụ", env: "VIDEO_HYPERFRAMES_MODEL", on: Boolean(m.hyperframes && m.collab) },
    { stage: "Clip và dựng", step: "Motion graphics", styles: "LumReels", who: "LumReels", model: m.lumreels === "auto" ? "Tự chọn (Opus cho 3D, Sonnet cho 2D)" : (m.lumreels ?? "—"), via: "LumReels trên máy", env: "LUMREELS_MODEL", on: Boolean(m.lumreels) },
    { stage: "Clip và dựng", step: "Phim phong cách vẽ bằng code", styles: STYLED, who: "Claude", model: m.styled ?? "—", via: "Claude CLI có công cụ", env: "VIDEO_STYLED_MODEL", on: styledOn },
    m.styledReviewWeb
      ? { stage: "Clip và dựng", step: "Xem cả phim (video có tiếng): chữ tiếng Việt, phụ đề, hình khớp lời", styles: STYLED, who: "Gemini", model: m.styledReview ?? "—", via: m.styledReviewWeb === "mcp" ? "gemini.google.com (Chrome điều khiển qua chrome-devtools-mcp), tệp video đính kèm" : "gemini.google.com (Chrome + Playwright), tệp video đính kèm", fallback: `Không xem được thì ${m.styledReviewWeb === "mcp" ? "thử Playwright, rồi " : ""}xem từng khung hình qua agy; không có agy thì dùng phim như đã dựng`, env: "VIDEO_FILM_WATCH_MODEL", on: styledReviewOn }
      : { stage: "Clip và dựng", step: "Xem khung hình của phim: chữ tiếng Việt, phụ đề, hình khớp lời", styles: STYLED, who: "Gemini", model: m.styledReview ?? "—", via: "Antigravity (agy), ảnh đính kèm", fallback: "Không xem được thì dùng phim như đã dựng", env: "VIDEO_AIFIX_REVIEW_MODEL", on: styledReviewOn },
    { stage: "Clip và dựng", step: "Sửa phim theo lỗi Gemini tìm thấy (Gemini xem lại, tối đa 4 vòng)", styles: STYLED, who: "Claude", model: m.styled ?? "—", via: "Claude CLI có công cụ", env: "VIDEO_STYLED_MODEL", on: styledReviewOn },
    { stage: "Clip và dựng", step: "Tìm giây bàn thắng trong highlight chính chủ (bản có highlight)", styles: STYLED, who: "Gemini", model: m.highlightCut?.locate ?? "—", via: "Antigravity (agy), mở file highlight 360p", fallback: "Không có thì bản có highlight thành Lỗi, phim gốc không đổi", env: "VIDEO_HIGHLIGHT_LOCATE_MODEL", on: Boolean(m.highlightCut) },
    { stage: "Clip và dựng", step: "Ghép bàn thắng với cảnh của phim (bản có highlight)", styles: STYLED, who: "Claude", model: claudeModel, via: `${claudeVia}, không công cụ`, env: "VIDEO_CLAUDE_MODEL", on: Boolean(m.highlightCut) && m.claude !== undefined },
    { stage: "Clip và dựng", step: "Chia đoạn quay, xem bản dựng và sửa", styles: COLLAB, ...collabClaude, via: canReadFrames ? `${claudeVia} (Read để mở khung hình)` : `${claudeVia} (chỉ chia đoạn, không mở khung hình)` },
    { stage: "Clip và dựng", step: "Dựng video", styles: COLLAB, who: "Remotion", model: "Không dùng AI", via: "Trên máy", on: Boolean(m.collab) },

    { stage: "Kiểm tra và xuất bản", step: "Dò \"mùi AI\" của bản dựng", styles: `${COLLAB}, LumReels`, who: "rea-video", model: m.rea?.vlm ? `Model trên máy + ${m.rea.model ?? "mặc định rea-video"}` : "Model trên máy", via: "Trên máy", env: "VIDEO_REA_VLM", on: Boolean(m.rea) },
    { stage: "Kiểm tra và xuất bản", step: "Xem khung hình từng đoạn theo báo cáo lộ AI", styles: COLLAB, who: "Gemini", model: m.aiFix?.review ?? "—", via: "Antigravity (agy), ảnh đính kèm", env: "VIDEO_AIFIX_REVIEW_MODEL", on: Boolean(m.aiFix) },
    { stage: "Kiểm tra và xuất bản", step: "Đề xuất sửa lộ AI (bạn chọn rồi áp dụng)", styles: COLLAB, who: "Gemini", model: m.aiFix?.propose ?? "—", via: "Antigravity (agy)", fallback: `Sửa ảnh: ${drawer.who}; clip: Muse; cách dựng: Claude`, env: "VIDEO_AIFIX_MODEL", on: Boolean(m.aiFix) },
    { stage: "Kiểm tra và xuất bản", step: "SEO: tiêu đề, mô tả, ý chính, hashtag", styles: ALL, who: m.geminiLight ? "Gemini" : "Claude", model: m.geminiLight ?? claudeModel, via: m.geminiLight ? "Gemini API free" : claudeVia, fallback: "Dùng chữ của kịch bản", env: m.geminiLight ? "VIDEO_GEMINI_MODEL" : "VIDEO_CLAUDE_MODEL", on: Boolean(m.geminiLight || m.claude !== undefined) },
  ];
}
