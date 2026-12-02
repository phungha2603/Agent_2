/**
 * Shared rules that make AI pictures read as a candid moment someone happened
 * to catch, not a staged ad poster. Used by every prompt that asks an AI to
 * describe or draw a photographic frame (collab art director, explainer
 * script writer, the explainer image style, Muse's own prompt).
 */

/** The photographic look in Vietnamese, for prompts whose output is read by Muse and the owner. */
export const REALISM_STYLE_VI =
  "ảnh chụp đời thường kiểu phóng sự bằng điện thoại hoặc ống 35mm, màu trung tính hơi trầm, da thật tự nhiên, nhiễu hạt nhẹ";

/** The five layers every request must cover, in this order. */
export const REALISM_LAYERS = `1. Subject mid-action with a natural expression: caught doing something unfinished (sipping a half-drunk drink, adjusting a collar, chin resting on a hand with visible weight), looking slightly off-camera, squinting in the sun, lips pressed or a half smile. Never standing straight, staring into the lens with a model smile. Everyday clothes in good condition: natural creases at elbows/waist, a slightly crooked collar, visible fabric weave (cotton, linen, denim).
2. A lived-in setting true to the place: one or two small details that would really be there — for this place, this hour, this person — and something of the place behind the subject, so the backdrop is not empty or perfectly symmetrical. Choose them fresh for each scene: the same detail (a passer-by behind, a half-empty glass, keys on the table) in two scenes of one video reads as a formula, and viewers spot a formula faster than a flaw. A person in the background only where people would really be passing. Lived-in means used, not dirty: homes, kitchens and food look clean and cared for — the way a real family keeps them — so the viewer would eat there. No grime, stains, mould, rust, soot, peeling paint, greasy walls or filthy tiles unless the narration is about dirt.
3. Real-world light from one named source, neutral by default: soft overcast daylight, open shade on a bright day, daylight through a window, ordinary indoor tubes. Warm low sun (golden hour, backlight) in at most ONE scene of a video — the same golden backlight in every scene is what gives AI pictures away; the light changes only when the place does. Accept real dynamic range: some shadow detail lost, a bright patch slightly blown out.
4. A "person holding the camera" angle and framing: where someone could really stand or sit with a phone. Eye level is the usual one, but a video of nothing else is flat — across the scenes vary it the way a person filming would: a step back for the whole place, looking down at a table or into a pot, leaning in close on the detail the narration names, from a doorway or a seat. Not an angle only a crane, a drone or a camera lying on the ground gets. Composition slightly off-balance rather than centred and symmetrical.
5. Real photographic qualities: moderate depth of field (35mm lens or a phone's normal mode), background only softly blurred, never fake heavy bokeh like a pasted backdrop. Neutral, slightly muted colours, true skin tones, colours as the eye sees them. Surfaces — skin, plastic, metal, paint — look the way they do on things in normal good condition: clean, their texture present but ordinary, as a phone camera records it. Name the camera feel: phone snapshot, f/2.2–f/5.6, light grain.
6. True to the real thing: a machine part is shown where it really sits on the machine and in its real shape (a scooter's brake-fluid reservoir is the small box on the handlebar by the brake lever, not a jug on a workbench); the vehicle is the kind the narration talks about, the same one through the video unless the narration changes it; a vehicle that is moving has its rider or driver in the frame.`;

/** Rewritten from the owner's samples so they obey the no-text rule. */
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

/**
 * Main people are pleasant to look at, in an everyday way. Told as concrete
 * features: "đẹp", "xinh", "hoàn hảo" pull image models to one doll face.
 */
export const LOOK_RULE =
  "Main people (whoever the narration is about or who acts in the foreground — not passers-by, not a close-up of hands): good-looking the way real people are. A woman has an attractive face — balanced features, bright eyes, healthy skin, very light make-up — and a well-proportioned, healthy figure with natural curves, in everyday clothes that fit her. A man has presence: upright posture, open shoulders, a calm, confident look, well groomed. Say it with concrete features, never with \"xinh\", \"đẹp\" or \"hoàn hảo\".";

const FACES = ["mặt trái xoan", "mặt tròn đầy", "mặt hơi dài, gò má cao", "mặt góc cạnh nhẹ, cằm rõ", "mặt nhỏ, cằm thon", "mặt vuông mềm"];
const EYES = ["mắt hai mí to", "mắt một mí dài", "mắt hơi xếch", "mắt tròn, lông mày đậm", "mắt sâu, lông mày thanh"];
const MARKS = ["má lúm đồng tiền", "nốt ruồi nhỏ gần khoé môi", "tàn nhang rất nhẹ trên sống mũi", "răng khểnh khi cười", "sống mũi cao thanh", "môi dày vừa", "nốt ruồi nhỏ dưới đuôi mắt"];
const SKIN = ["da trắng sáng", "da bánh mật", "da ngăm khoẻ", "da sáng hồng"];
const HAIR_F = ["tóc đen dài thẳng buộc thấp", "tóc ngang vai uốn nhẹ", "tóc bob ngắn ngang cằm", "tóc dài búi lỏng sau gáy", "tóc nâu sẫm xoăn sóng dài", "tóc tém ngắn gọn", "tóc dài tết một bên"];
const HAIR_M = ["tóc đen ngắn vuốt gọn", "tóc undercut chải ngược", "tóc hơi dài rẽ ngôi giữa", "tóc húi cua", "tóc xoăn nhẹ ngắn", "tóc ngắn, râu quai nón tỉa gọn"];
const BUILD_F = ["dáng cao thanh", "dáng nhỏ nhắn cân đối", "dáng đầy đặn khoẻ khoắn", "dáng thể thao săn gọn"];
const BUILD_M = ["dáng cao gầy", "dáng vạm vỡ vai rộng", "dáng tầm thước rắn rỏi", "dáng cao, săn chắc"];

/**
 * Faces for one video, chosen by code from the video's id: left to itself an
 * image model draws the same woman and the same man in every video.
 */
export function videoLooks(seed: string): { women: string[]; men: string[] } {
  // Every trait of every person is drawn on its own, and a video's second woman or man never repeats the first's.
  const draw = (key: string) => {
    let h = 2166136261;
    for (const ch of `${String(seed ?? "")}:${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    return (h ^ (h >>> 15)) >>> 0;
  };
  const pair = (who: string, hair: string[], build: string[]) => {
    const traits = [FACES, EYES, MARKS, SKIN, hair, build];
    const first = traits.map((list, t) => draw(`${who}0:${t}`) % list.length);
    const second = traits.map((list, t) => (first[t] + 1 + (draw(`${who}1:${t}`) % (list.length - 1))) % list.length);
    return [first, second].map((ix) => ix.map((n, t) => traits[t][n]).join(", "));
  };
  return { women: pair("f", HAIR_F, BUILD_F), men: pair("m", HAIR_M, BUILD_M) };
}

/** The looks of this video's main people, for the art director. */
export const looksBlock = (seed: string) => {
  const l = videoLooks(seed);
  return `${LOOK_RULE}\nEvery main person is a distinct individual, and this video's people do not look like another video's. Looks for THIS video (take one per main person and write it into that person's cast description with age and clothes; never the same one for two people):\n${l.women.map((w, i) => `- woman ${i + 1}: ${w}`).join("\n")}\n${l.men.map((m, i) => `- man ${i + 1}: ${m}`).join("\n")}`;
};

/** Full guide for the AI that writes the picture requests. */
export const REALISM_GUIDE = `--- Realism guide: a candid everyday moment someone happened to catch, never a staged ad poster ---
Write every request as ONE paragraph of 90–150 words covering these layers in order. Describe only what IS in the frame, in positive terms ("da mịn khoẻ", "bề mặt sạch", "ánh sáng ban ngày dịu") — an image model draws the words it reads, so a request never lists what to avoid ("không vết xước", "không chia đôi") and never dwells on scratches, dust, wrinkles or wear. Each request is ONE single photograph that fills the frame from one camera position:
${REALISM_LAYERS}
${AGE_RULE}
Your request is all the image model knows about the light, the hour, the state of things and where people look: nothing is added after it to set them. So every request names its light source and time of day (a night street under sodium lamps, a kitchen under a tube light in the evening, when that is what the narration is about) and the condition of what it shows (worn brake pads look worn when the narration is about wear).
Shop signs, papers and screens may appear but stay blurred or turned away: no readable text (Vietnamese text is added later). Do not name a brand in a request; a maker's mark that would naturally sit on an object (a phone's back, a car's grille) may simply be there, small and incidental. People are invented ordinary people, never a celebrity or identifiable real person.
When a scene cannot be a street-level moment (space, cells, a historical event, a diagram idea), keep layers 3–6: show it as a real photo someone could have taken (a lab bench, a museum display, a telescope at night, an archive photo) rather than a glossy render.
--- Sample requests (follow their structure and their Vietnamese wording style; their props, places and angles are theirs — do not reuse them) ---
${REALISM_EXAMPLES.map((e, i) => `Sample ${i + 1}: ${e}`).join("\n")}`;

/** Short version for prompts that write one line per scene. */
export const REALISM_SHORT =
  "one single full-frame photograph of a candid everyday moment: subject mid-action looking slightly off-camera, everyday clothes with natural creases, a lived-in, clean setting with one or two details true to that place (different from scene to scene), one named real light source, neutral by default (soft overcast daylight, open shade, window light; warm low sun in at most one scene), the real object in its real place and shape, a moving vehicle with its rider, an angle a person with a phone could really take (mostly eye level; some scenes wider, closer or looking down) with a slightly off-centre subject, moderate depth of field, neutral muted colours, true skin texture; people and hands are healthy adults of about 25–40 unless the narration says otherwise (never elderly, wrinkled hands). No readable text or real people";

/**
 * Appended to what the image model is sent, as the last word on the look. All
 * in positive terms: an image model draws the words it reads, so "không vết
 * xước, không chia đôi" brought the scratches and the split frame. Only what
 * holds for every picture: a fixed "daylight, clean, looking away" here
 * overruled the request of a night scene or a worn part.
 */
export const REALISM_AVOID =
  "Một ảnh chụp duy nhất phủ kín khung hình, từ một góc máy, như khoảnh khắc đời thường vô tình bắt gặp: màu như mắt nhìn, da thật tự nhiên, hậu cảnh vẫn nhận ra nơi chốn. Ánh sáng, giờ trong ngày và tình trạng của người, đồ vật đúng như mô tả ở trên.";

/** Positive too: writing that may be in the frame, said as how it looks. The text check is what catches the rest. */
export const NO_TEXT_VI = "Biển hiệu, nhãn hay màn hình nếu có trong ảnh thì mờ nhoè hoặc quay đi.";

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

/**
 * How a clip must move to read as filmed, not generated — the line Muse is
 * sent with every clip (image → video). Positive terms only, like a picture
 * request; what must not be asked for is told to the writer (MOTION_CAMERA,
 * MOTION_SIMPLE), not to the video model.
 */
export const MOTION_REALISM =
  "Chuyển động như ngoài đời: tốc độ thật, đúng trọng lực và vật lý; mỗi chuyển động có lý do (theo người, theo vật đang nói tới). Máy quay chỉ làm đúng một kiểu như mô tả ở trên, đều tay từ đầu đến cuối clip. Người, khuôn mặt và đồ vật giữ nguyên hình dạng, cấu tạo và số lượng như trong ảnh từ đầu đến cuối clip; bàn tay chỉ đặt lên, bóp, nhả, ấn hoặc đưa tới.";

/** The camera of a clip, chosen per clip by the writer: handheld shake on every clip was a formula of its own. */
export const MOTION_CAMERA =
  "Each clip names ONE camera behaviour, chosen for what that clip shows: locked off (\"máy đặt cố định\" — the camera stands still and only things in the picture move; the steadiest, and often the one that looks most real), handheld (\"máy cầm tay, rung rất nhẹ\" — following a person or the thing talked about), or one short move (a slow push in, a short pan or tilt across the detail the narration names). Mix the three across the video, and give the clips of one scene different ones. Do not ask for an orbit around the subject, a long continuous zoom, slow motion, a floating or drifting camera, or anything that appears, vanishes or transforms.";

/**
 * Image-to-video models morph and ghost when a hand changes an object's shape
 * (unbuckling a helmet strap, unscrewing a cap), so those are never asked for.
 */
export const MOTION_SIMPLE =
  "Never ask for an action that changes an object's shape or parts — opening, unbuckling, unscrewing, taking off, putting on, assembling, peeling: the model morphs the object and the frames ghost. When the narration describes such an action, the clip shows the moment just before or just after it (a hand resting on the buckle; the cap already off, lying beside), with simple motion only: a hand squeezes, releases, presses or reaches; a wheel turns; steam, smoke, water, wind; a person or vehicle passes.";

/** Added to a clip request whose first try barely moved. */
export const MORE_MOTION =
  "Lần trước clip gần như đứng yên. Lần này vật trong ảnh phải chuyển động rõ ngay từ giây đầu, theo đúng vật lý: hơi nước bốc lên, nước sôi sủi, tay người bóp, nhả hoặc đưa tới, người đi qua, lá rung. Máy quay đứng yên hay di chuyển thì vật trong ảnh vẫn động.";
