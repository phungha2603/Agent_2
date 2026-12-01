/**
 * Shared rules that make AI pictures read as a candid moment someone happened
 * to catch, not a staged ad poster. Used by every prompt that asks an AI to
 * describe or draw a photographic frame (collab art director, explainer
 * script writer, the explainer image style, Muse's own prompt).
 */

/** The photographic look in Vietnamese, for prompts whose output is read by Muse and the owner. */
export const REALISM_STYLE_VI =
  "ảnh chụp đời thường kiểu phóng sự, ngang tầm mắt bằng điện thoại hoặc ống 35mm, ánh sáng ban ngày dịu và trung tính, màu trung tính hơi trầm, da thật tự nhiên, bề mặt sạch, nhiễu hạt nhẹ";

/** The five layers every request must cover, in this order. */
export const REALISM_LAYERS = `1. Subject mid-action with a natural expression: caught doing something unfinished (sipping a half-drunk drink, adjusting a collar, chin resting on a hand with visible weight), looking slightly off-camera, squinting in the sun, lips pressed or a half smile. Never standing straight, staring into the lens with a model smile. Everyday clothes in good condition: natural creases at elbows/waist, a slightly crooked collar, visible fabric weave (cotton, linen, denim).
2. A lived-in setting with controlled clutter true to the place: close-up details (a phone face-down, keys, an old receipt, a glass half empty with condensation, a few crumbs); far background (a passer-by with motion blur, vehicles parked unevenly, power lines, old shop signs, fallen leaves). Never an empty or perfectly symmetrical backdrop. Lived-in means used, not dirty: homes, kitchens and food look clean and cared for — the way a real family keeps them — so the viewer would eat there. No grime, stains, mould, rust, soot, peeling paint, greasy walls or filthy tiles unless the narration is about dirt.
3. Real-world light from one named source, neutral by default: soft overcast daylight, open shade on a bright day, daylight through a window, ordinary indoor tubes. Warm low sun (golden hour, backlight) in at most ONE scene of a video — the same golden backlight in every scene is what gives AI pictures away; the light changes only when the place does. Accept real dynamic range: some shadow detail lost, a bright patch slightly blown out.
4. A "person holding the camera" angle and framing: eye level or slightly tilted, like a friend across the table with a phone, never an ultra-low cinematic angle or dramatic drone shot. Slightly off-balance composition: subject off-centre, maybe a blurred shoulder or branch at the frame edge.
5. Real photographic qualities: moderate depth of field (35mm lens or a phone's normal mode), background only softly blurred, never fake heavy bokeh like a pasted backdrop. Neutral, slightly muted colours, true skin tones, colours as the eye sees them. Surfaces — skin, plastic, metal, paint — look the way they do on things in normal good condition: clean, their texture present but ordinary, as a phone camera records it. Name the camera feel: phone snapshot, f/2.2–f/5.6, light grain.
6. True to the real thing: a machine part is shown where it really sits on the machine and in its real shape (a scooter's brake-fluid reservoir is the small box on the handlebar by the brake lever, not a jug on a workbench); the vehicle is the kind the narration talks about, the same one through the video unless the narration changes it; a vehicle that is moving has its rider or driver in the frame.`;

/** Rewritten from the owner's samples so they obey the no-text/no-logo rule. */
export const REALISM_EXAMPLES = [
  "Ảnh chụp lén cận cảnh chân thực một phụ nữ Việt Nam khoảng 25 tuổi ngồi ở quán cà phê vỉa hè Hà Nội. Áo phông cotton xanh navy, tóc đen buộc lỏng có vài sợi lòa xòa, hơi cúi đầu nhìn điện thoại trên tay, mím môi nhẹ. Nắng ban ngày hắt qua mái hiên, bóng đổ mềm trên mặt; da thật tự nhiên. Góc bàn gỗ với ly trà đá đã tan đá và vài tờ hóa đơn; người đi xe máy phía sau mờ chuyển động. Chất ảnh điện thoại, nhiễu hạt nhẹ, độ sâu trường ảnh vừa phải, f/2.2.",
  "Ảnh thực tế một đôi giày thể thao trắng không nhãn hiệu đặt tự nhiên trên sàn xi măng xám của một phòng gym bình dân. Giày đang dùng hằng ngày, còn tốt: dây buộc hơi lỏng, thân giày sạch. Đèn tuýp trên cao, ánh sáng trung tính, bóng đổ thật. Hậu cảnh vài quả tạ tay và góc túi tập đặt tự nhiên. Ngang tầm mắt nhìn xuống, nét tập trung vào đường may trên thân giày, phần còn lại mờ dần tự nhiên. Chất ảnh raw, màu không rực, thấy rõ thớ vải và vân cao su.",
  "Khoảnh khắc đường phố chân thực, ngang tầm mắt, một người đàn ông khoảng 35 tuổi đạp chiếc xe đạp chở giỏ rau và vài túi nilon trên con phố nhỏ ở TP.HCM giờ tan tầm. Đội mũ lưỡi trai, áo sơ mi caro, nhìn về phía trước. Trời râm sáng, ánh sáng dịu và đều trên mặt đường nhựa dưới tán cây. Xung quanh đông xe máy, vài người đi bộ hơi mờ, biển hiệu cửa hàng phía sau mờ nhòe không đọc được chữ. Nhiễu hạt nhẹ, f/5.6 bắt nét cả khung cảnh nhưng vẫn có mờ chuyển động tự nhiên, màu trung tính hơi trầm.",
];

/**
 * Without an age the image models drift to old, wrinkled hands (the realism
 * words "texture", "worn", "used" pull that way), so every request states one.
 */
export const AGE_RULE =
  "People and hands: unless the narration is about someone older or younger, every person — and every hand in a close-up — is a healthy adult of about 25–40 with smooth, healthy skin. State that in the request and in the cast description (e.g. \"bàn tay một người đàn ông khoảng 30 tuổi, da mịn khoẻ\").";
/** The same, as the last line Muse or Gemini reads before drawing. */
export const AGE_RULE_VI =
  "Người và bàn tay trong ảnh là người trưởng thành khoảng 25–40 tuổi, da mịn khoẻ, trừ khi mô tả ở trên ghi tuổi khác hoặc nhân vật có ảnh tham chiếu.";

/** Full guide for the AI that writes the picture requests. */
export const REALISM_GUIDE = `--- Realism guide: a candid everyday moment someone happened to catch, never a staged ad poster ---
Write every request as ONE paragraph of 90–150 words covering these layers in order. Describe only what IS in the frame, in positive terms ("da mịn khoẻ", "bề mặt sạch", "ánh sáng ban ngày dịu") — an image model draws the words it reads, so a request never lists what to avoid ("không vết xước", "không chia đôi") and never dwells on scratches, dust, wrinkles or wear. Each request is ONE single photograph that fills the frame from one camera position:
${REALISM_LAYERS}
${AGE_RULE}
Shop signs, papers and screens may appear but stay blurred or turned away: no readable text (Vietnamese text is added later). No brand names or logos. People are invented ordinary people, never a celebrity or identifiable real person.
When a scene cannot be a street-level moment (space, cells, a historical event, a diagram idea), keep layers 3–6: show it as a real photo someone could have taken (a lab bench, a museum display, a telescope at night, an archive photo) rather than a glossy render.
--- Sample requests (follow their structure and their Vietnamese wording style) ---
${REALISM_EXAMPLES.map((e, i) => `Sample ${i + 1}: ${e}`).join("\n")}`;

/** Short version for prompts that write one line per scene. */
export const REALISM_SHORT =
  "one single full-frame photograph of a candid everyday moment: subject mid-action looking slightly off-camera, everyday clothes with natural creases, a lived-in, clean setting with small true-to-place clutter and a softly blurred passer-by, one named real light source, neutral by default (soft overcast daylight, open shade, window light; warm low sun in at most one scene), the real object in its real place and shape, a moving vehicle with its rider, eye-level phone-style angle with a slightly off-centre subject, moderate depth of field, neutral muted colours, true skin texture; people and hands are healthy adults of about 25–40 unless the narration says otherwise (never elderly, wrinkled hands). No readable text, logos or real people";

/**
 * Appended to what the image model is sent, as the last word on the look. All
 * in positive terms: an image model draws the words it reads, so "không vết
 * xước, không chia đôi" brought the scratches and the split frame.
 */
export const REALISM_AVOID =
  "Một ảnh chụp duy nhất phủ kín khung hình, từ một góc máy, như khoảnh khắc đời thường vô tình bắt gặp: ánh sáng ban ngày dịu và trung tính; da thật tự nhiên; hậu cảnh mờ nhẹ vẫn nhận ra nơi chốn; màu trung tính như mắt nhìn; người trong ảnh đang làm dở việc, nhìn lệch khỏi ống kính; bố cục hơi lệch tâm. Nhà cửa, bếp, đồ ăn, đồ vật và xe cộ sạch sẽ, gọn gàng, còn tốt như đang được dùng hằng ngày.";

/** For a series, whose look is its own art style: only what holds for any frame. */
export const SINGLE_FRAME_VI = "Một khung hình duy nhất phủ kín khung, từ một góc máy.";

/**
 * Words that pull image and video models toward the glossy "AI poster" look.
 * They are removed from every AI-written prompt before it is sent, unless a
 * negation just before them says the opposite ("không bóng bẩy", "no bokeh").
 */
export const GLOSSY_WORDS = [
  "cinematic",
  "epic",
  "8k",
  "4k",
  "hdr",
  "ultra-detailed",
  "ultra detailed",
  "hyperrealistic",
  "hyper-realistic",
  "hyper realistic",
  "photorealistic",
  "masterpiece",
  "award-winning",
  "award winning",
  "dramatic lighting",
  "volumetric lighting",
  "volumetric",
  "god rays",
  "bokeh",
  "octane render",
  "unreal engine",
  "trending on artstation",
  "studio lighting",
  "flawless",
  "glossy",
  "breathtaking",
  "stunning",
  "điện ảnh",
  "hoành tráng",
  "siêu thực",
  "hoàn hảo",
  "lung linh",
  "huyền ảo",
  "ánh sáng studio",
  "bóng bẩy",
  "tuyệt đẹp",
];

const NEGATION = /(?:^|[\s,(])(no|not|without|avoid|never|non|không|tránh|đừng|chẳng|chứ không|không có)\s+(?:[\p{L}-]+\s+){0,2}$/iu;
const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The prompt without glossy words (negated ones kept), and which words went. */
export function sanitizePrompt(text: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  let out = text;
  for (const w of [...GLOSSY_WORDS].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(w)}(?![\\p{L}\\p{N}])`, "giu");
    out = out.replace(re, (m, offset: number, all: string) => {
      if (NEGATION.test(all.slice(Math.max(0, offset - 40), offset))) return m;
      removed.push(m.toLowerCase());
      return "";
    });
  }
  out = out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/([,;])\s*(?=[,;.])/g, "")
    .replace(/,\s*,/g, ",")
    // An article left in front of a removed adjective: "A cinematic, wide shot" → "A wide shot".
    .replace(/(^|\s)(a|an|the|một|những|các)\s*,\s*/giu, "$1$2 ")
    .trim();
  return { text: out, removed: [...new Set(removed)] };
}

/** How a clip must move to read as filmed, not generated (Muse image → video). */
export const MOTION_REALISM =
  "Quay như người thật cầm máy: rung tay rất nhẹ, tự nhiên; mỗi chuyển động có lý do (theo người, theo vật đang nói tới); tốc độ như ngoài đời — không slow-motion; người và vật chuyển động đúng vật lý. Không trôi lơ lửng, không bay vòng quanh chủ thể, không zoom kéo dài, không biến hình hay đổi mặt, không thêm vật mới. Không làm động tác đổi hình dạng hay cấu tạo của vật: không mở, tháo, cài, cởi, vặn, lắp, bóc — tay chỉ đặt lên, bóp, nhả, ấn hoặc đưa tới; vật giữ nguyên hình từ đầu đến cuối clip.";

/**
 * Image-to-video models morph and ghost when a hand changes an object's shape
 * (unbuckling a helmet strap, unscrewing a cap), so those are never asked for.
 */
export const MOTION_SIMPLE =
  "Never ask for an action that changes an object's shape or parts — opening, unbuckling, unscrewing, taking off, putting on, assembling, peeling: the model morphs the object and the frames ghost. When the narration describes such an action, the clip shows the moment just before or just after it (a hand resting on the buckle; the cap already off, lying beside), with simple motion only: a hand squeezes, releases, presses or reaches; a wheel turns; steam, smoke, water, wind; a person or vehicle passes.";

/** Added to a clip request whose first try barely moved. */
export const MORE_MOTION =
  "Lần trước clip gần như đứng yên. Lần này vật trong ảnh phải chuyển động rõ ngay từ giây đầu, theo đúng vật lý: hơi nước bốc lên, nước sôi sủi, tay người bóp, nhả hoặc đưa tới, người đi qua, lá rung — không chỉ máy quay trôi.";
