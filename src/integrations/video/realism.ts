/**
 * Shared rules that make AI pictures read as a candid moment someone happened
 * to catch, not a staged ad poster. Used by every prompt that asks an AI to
 * describe or draw a photographic frame (collab art director, explainer
 * script writer, the explainer image style, Muse's own prompt).
 */

export const REALISM_STYLE =
  "candid documentary photo, shot at eye level on a phone or 35mm lens, natural available light, neutral slightly muted colours, true skin texture, light sensor grain";

/** Same look in Vietnamese, for prompts whose output is read by Muse and the owner. */
export const REALISM_STYLE_VI =
  "ảnh chụp đời thường kiểu phóng sự, ngang tầm mắt bằng điện thoại hoặc ống 35mm, ánh sáng tự nhiên tại chỗ, màu trung tính hơi trầm, da thật có kết cấu, nhiễu hạt nhẹ";

/** The five layers every request must cover, in this order. */
export const REALISM_LAYERS = `1. Subject mid-action with a natural expression: caught doing something unfinished (sipping a half-drunk drink, adjusting a collar, chin resting on a hand with visible weight), looking slightly off-camera, squinting in the sun, lips pressed or a half smile. Never standing straight, staring into the lens with a model smile. Clothes show use: natural creases at elbows/waist, a slightly crooked collar, visible fabric weave (cotton, linen, denim), not plastic-smooth.
2. A lived-in setting with controlled clutter true to the place: close-up details (a phone face-down, keys, an old receipt, a glass half empty with condensation, a few crumbs); far background (a passer-by with motion blur, vehicles parked unevenly, power lines, old shop signs, fallen leaves). Never an empty or perfectly symmetrical backdrop. Lived-in means used, not dirty: homes, kitchens and food look clean and cared for — the way a real family keeps them — so the viewer would eat there. No grime, stains, mould, rust, soot, peeling paint, greasy walls or filthy tiles unless the narration is about dirt.
3. Real-world light from one named source: low morning or late-afternoon sun through leaves, slightly green fluorescent tubes in a cheap eatery, light spilling from a café window at dusk. Accept real dynamic range: some shadow detail lost, a harsh sunlit patch slightly blown out. No studio lighting.
4. A "person holding the camera" angle and framing: eye level or slightly tilted, like a friend across the table with a phone, never an ultra-low cinematic angle or dramatic drone shot. Slightly off-balance composition: subject off-centre, maybe a blurred shoulder or branch at the frame edge.
5. Real photographic qualities: moderate depth of field (35mm lens or a phone's normal mode), background only softly blurred, never fake heavy bokeh like a pasted backdrop. Neutral, slightly muted colours, true skin tones (slight redness on nose and ears, faint under-eye shadows, pores), no oversaturation and no heavy teal-and-orange grade. Name the camera feel: phone snapshot, f/2.2–f/5.6, light grain.`;

/** Rewritten from the owner's samples so they obey the no-text/no-logo rule. */
export const REALISM_EXAMPLES = [
  "Ảnh chụp lén cận cảnh chân thực một phụ nữ Việt Nam khoảng 25 tuổi ngồi ở quán cà phê vỉa hè Hà Nội. Áo phông cotton xanh navy hơi cũ, tóc đen buộc lỏng có vài sợi lòa xòa, hơi cúi đầu nhìn điện thoại trên tay, mím môi nhẹ. Nắng ban ngày hắt qua mái hiên, bóng đổ mềm trên mặt; da có lỗ chân lông và tàn nhang nhẹ, không làm mịn. Góc bàn gỗ cũ với ly trà đá đã tan đá và vài tờ hóa đơn; người đi xe máy phía sau mờ chuyển động. Chất ảnh điện thoại, nhiễu hạt nhẹ, độ sâu trường ảnh nông, f/2.2.",
  "Ảnh thực tế một đôi giày thể thao trắng không nhãn hiệu đặt tự nhiên trên sàn xi măng xám, nứt nhẹ của một phòng gym bình dân. Giày đã qua sử dụng: dây hơi lỏng, mũi có vết xước và đất cát, đế bám bụi. Đèn tuýp huỳnh quang trên cao, bóng đổ thật, hơi ngả xanh lạnh. Hậu cảnh vài tạ tay sắt cũ và góc túi tập đặt lộn xộn. Ngang tầm mắt nhìn xuống, nét tập trung vào đường may trên thân giày, phần còn lại mờ dần tự nhiên. Chất ảnh raw, màu không rực, thấy rõ thớ vải và vân cao su.",
  "Khoảnh khắc đường phố chân thực, ngang tầm mắt, một người đàn ông lớn tuổi đạp chiếc xe đạp cũ chở giỏ rau và vài túi nilon trên con phố nhỏ ở TP.HCM giờ tan tầm. Đội nón cối, áo sơ mi caro cũ, nhìn về phía trước. Nắng chiều muộn xiên qua tán cây cổ thụ tạo mảng sáng tối tương phản mạnh trên mặt đường nhựa. Xung quanh đông xe máy, vài người đi bộ hơi mờ, biển hiệu cửa hàng phía sau mờ nhòe không đọc được chữ. Nhiễu hạt cảm biến cao, f/5.6 bắt nét cả khung cảnh nhưng vẫn có mờ chuyển động tự nhiên, màu trung tính hơi trầm.",
];

/** Full guide for the AI that writes the picture requests. */
export const REALISM_GUIDE = `--- Realism guide: a candid everyday moment someone happened to catch, never a staged ad poster ---
Write every request as ONE paragraph of 90–150 words covering these five layers in order:
${REALISM_LAYERS}
Shop signs, papers and screens may appear but stay blurred or turned away: no readable text (Vietnamese text is added later). No brand names or logos. People are invented ordinary people, never a celebrity or identifiable real person.
When a scene cannot be a street-level moment (space, cells, a historical event, a diagram idea), keep layers 3–5: show it as a real photo someone could have taken (a lab bench, a museum display, a telescope at night, an archive photo) rather than a glossy render.
--- Sample requests (follow their structure and their Vietnamese wording style) ---
${REALISM_EXAMPLES.map((e, i) => `Sample ${i + 1}: ${e}`).join("\n")}`;

/** Short version for prompts that write one line per scene. */
export const REALISM_SHORT =
  "a candid everyday moment, not a staged ad: subject mid-action looking slightly off-camera, worn clothes with natural creases, a lived-in but clean setting (used, never grimy or stained) with small true-to-place clutter and a softly blurred passer-by, one named real light source (low sun through leaves, fluorescent tube, café window at dusk), eye-level phone-style angle with a slightly off-centre subject, moderate depth of field, neutral muted colours, true skin texture. No readable text, logos or real people";

/** Appended to what Muse is sent, as the last guard against the poster look. */
export const REALISM_AVOID =
  "Ảnh phải trông như một khoảnh khắc đời thường vô tình bắt gặp: không ánh sáng studio, không da mịn như nhựa, không xoá phông mù mịt, không bão hòa màu hay tông teal & orange, nhân vật không nhìn thẳng ống kính cười chuẩn mẫu, bố cục không đối xứng hoàn hảo. Đời thường nhưng sạch sẽ: nhà, bếp, đồ ăn gọn gàng như nhà người ta đang ở — không cáu bẩn, ố vàng, mốc, gỉ, muội than, tường bong tróc hay gạch bám bẩn.";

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
  "Quay như người thật cầm máy: rung tay rất nhẹ, tự nhiên; mỗi chuyển động có lý do (theo người, theo vật đang nói tới); tốc độ như ngoài đời — không slow-motion; người và vật chuyển động đúng vật lý. Không trôi lơ lửng, không bay vòng quanh chủ thể, không zoom kéo dài, không biến hình hay đổi mặt, không thêm vật mới.";

/** Added to a clip request whose first try barely moved. */
export const MORE_MOTION =
  "Lần trước clip gần như đứng yên. Lần này vật trong ảnh phải chuyển động rõ ngay từ giây đầu, theo đúng vật lý: hơi nước bốc lên, nước sôi sủi, tay người làm một động tác, người đi qua, lá rung — không chỉ máy quay trôi.";
