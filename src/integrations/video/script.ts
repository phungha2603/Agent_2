import { isMainPhoto, viewerOf, type PhotoRules, type ViewerRules } from "./viewerRules.js";
import { briefControls } from "./brief.js";
import { formatDate } from "./newsSources.js";
import { lessonBlock, type LessonRef } from "./lessonBlock.js";
import { langOf, type Language } from "./types.js";
import type { Callout, Character, Scene, SceneBeat, SceneKind, Script, Series, ShotType, SourcePhoto, VideoDuration, VideoFormat, VideoJob } from "./types.js";

export const HOOK_WORDS = 14;

/** The first seconds decide whether a viewer stays. */
export const HOOK_RULE = `- Scene 1, first line: the viewer decides within about 3 seconds, so it is short (around ${HOOK_WORDS} words or fewer) and gives a reason to stay. Choose the opening this topic calls for — a counter-intuitive question, a surprising number, a misconception the viewer holds, a moment dropped into mid-action, what the viewer stands to lose or gain, a plain bold statement — rather than the same kind every time. Never a greeting, never an announcement of the topic.`;

/** The last seconds decide whether a viewer watches again or follows. */
export const ENDING_RULE = `- Ending: the last line is the one the viewer leaves with — short and easy to remember. Most often it closes the loop (answers the opening question or turns the opening misconception around); a single image, a consequence or a question worth thinking about can do it too, when the opening has been answered before it. Tips, cautions and safety notes come before it, never as the last line. No call to like or subscribe.`;

/** Written to be heard: what makes narration sound like a person talking, not a text being read. */
export const SPOKEN_RULES = `- Write to be heard, not read: a listener cannot go back, so each sentence fits in one breath and carries one idea — usually up to about 15 words; a longer one stays when it still sounds natural aloud. Mix short and longer sentences the way a person talks. Talk to the viewer as "bạn", and say numbers the way people say them.
- A new idea lands through something the viewer already knows: most often a concrete everyday example before the definition; a term the audience already uses can simply be said.
- Every line gives the viewer something — a fact, a picture, a feeling. Lines that only announce or pad are where people leave ("Trong video này", "Như chúng ta đã biết", "Hãy cùng tìm hiểu", "vô cùng/cực kỳ quan trọng", "đóng vai trò quan trọng", "có thể nói rằng"), and so are greetings and calls to like and subscribe.
- Do not make the viewer wait: no long stretch without something new — a fact, a question to the viewer, a contrast, a picture of another kind. How often depends on the material; a moment that has to land may take its time.
${ENDING_RULE}`;

/** Habits of machine-written prose (after blader/humanizer, MIT): a viewer hears them as filler. Explainers only — a series speaks in its characters' voices. */
export const PLAIN_RULE = `- Say it plainly — these habits make narration sound machine-written: a contrast that only makes the point sound bigger ("không chỉ… mà còn…", "đây không phải X, mà là Y"), kept only where the viewer really believes X, as in an opening that turns a misconception around; a line after a fact that only says it matters ("Và đó mới là điều đáng nói.", "Suy cho cùng…", "Điều thực sự quan trọng là…"); answering an objection nobody raised; inflated or sales words where a plain one does ("bước ngoặt lịch sử", "minh chứng cho", "không thể phủ nhận", "tuyệt vời", "đáng kinh ngạc") — say what happened, with its number or its name; "đóng vai trò là", "được xem như" where "là" does; three items or three adjectives by habit — give as many as the facts have.`;
export const PLAIN_RULE_VI = `Nói thẳng, vì mấy thói quen này làm lời đọc nghe như máy viết: dựng thế đối chỉ để ý nghe to hơn ("không chỉ… mà còn…", "đây không phải X, mà là Y"), chỉ giữ khi người xem thật sự tin X, như câu mở lật một hiểu lầm; thêm câu sau một sự thật chỉ để nói nó quan trọng ("Và đó mới là điều đáng nói.", "Suy cho cùng…", "Điều thực sự quan trọng là…"); cãi lại một ý không ai nêu; chữ thổi phồng hay chữ quảng cáo khi chữ thường là đủ ("bước ngoặt lịch sử", "minh chứng cho", "không thể phủ nhận", "tuyệt vời", "đáng kinh ngạc"): nói điều đã xảy ra, kèm số hoặc tên; "đóng vai trò là", "được xem như" khi chỉ cần "là"; liệt kê ba vế hay ba tính từ theo thói quen: sự thật có bao nhiêu thì nêu bấy nhiêu.`;
/** The contrast that only adds weight ("không chỉ X mà còn Y", "không phải là X, mà là Y"): found by the checker outside the opening, where turning a misconception around is the point. */
export const STAGED_CONTRAST = /không (?:chỉ|những) [^.!?]{1,60}? mà còn(?=[\s,.!?…]|$)|không (?:phải|đơn thuần) (?:là )?[^.!?]{1,50}?, mà (?:là|chính là)(?=[\s,.!?…]|$)/iu;
export const STAGED_CONTRAST_EN = /\bnot (?:just|only|merely) [^.!?]{1,60}?\bbut\b|\bit'?s not [^.!?]{1,40}?, it'?s\b/i;

/** The voice is synthesised: it breathes only where the punctuation says, and runs a list together. */
/** How numbers are written so the voice reads them right (the voice gets scores and formations rewritten by spokenScores). */
export const NUMBER_RULE = `- Numbers read aloud: a score or a formation is written with digits and a hyphen ("thua 1-2", "sơ đồ 4-3-3") — never "2:1", never "Barcelona 2, Man City 1"; a range is written with the word "đến" ("từ 10 đến 15 người", "phút 45 đến 50"), never with a hyphen.`;
export const NUMBER_RULE_VI = `Số đọc thành tiếng: tỉ số và sơ đồ viết bằng chữ số và gạch nối ("thua 1-2", "sơ đồ 4-3-3"), không viết "2:1" hay "Barcelona 2, Man City 1"; khoảng số viết bằng chữ "đến" ("từ 10 đến 15 người"), không dùng gạch nối.`;
export const BREATH_RULE = `- Punctuate for a synthetic voice: a comma or full stop wherever a person would take a breath — no stretch of more than ~12 words without one. A synthetic voice runs a list together: keep a list of three or more things to short items with a comma after each, and give an item its own sentence when it is long or is the point. Do not chop everything into fragments either — a row of three-word sentences sounds as machine-made as one long one; mix short and longer sentences the way a person talks. Where two words next to each other could be heard as one phrase ("Xe tay ga phanh động cơ yếu hơn" sounds like "ga phanh"), add a comma or reword ("Xe tay ga thì phanh động cơ yếu hơn").`;
const NO_PAUSE_WORDS = 14;
const LIST_COMMAS = 3;

/** One picture carries a whole scene, so a scene that talks about two things shows the wrong one for half of it. */
export const ONE_SUBJECT_RULE = `- One subject per scene: a scene has one picture, so all its lines are about the same concrete thing (one vehicle, one part, one place). When the narration moves to another thing — from a scooter to an automatic car, from the brake lever to the brake disc — that starts a new scene with its own "visual". The "visual" shows exactly the thing that scene's lines name, never the thing from the scene before.`;
/** Explainers only (a series has no scene kinds): the one scene that may hold two things. */
export const COMPARE_EXCEPTION = ` The exception is a scene of kind "compare" or "process": its lines may set two things against each other, because its picture is a diagram or one real frame that holds both (two scooters parked side by side).`;
/** Instead of the one-subject rule on a film drawn in code: its scenes are animated, so a scene can hold more than one thing. */
/** Goals against a film that feels like slides, for films drawn in code (a judgement for the writer and reviewers; scriptLint checks the two countable signs). */
export const DIRECTED_RULE = `- Directed, not slides: vary what the pictures do (a build-up, a comparison, a zoom to detail, a number counting, a transformation) instead of repeating one layout; each motion has a reason in the narration (it reveals, compares, or points); the picture shows the idea and the on-screen words only label it; the framing changes where the idea changes. Three scenes in a row that open the same way or lean on text alone are a warning.`;

/** A film drawn in code draws its words itself: what "onScreenText" is there, and what stays in "visual". Shared by the writer, both reviewers and the retention editor. */
export const FILM_TEXT_RULE_SIGHT = `- onScreenText: the scene's key words, at most 5 words (~28 characters) — the number with its unit, the name or the short phrase the scene is about (e.g. "3 nguyên lý chính", "Chênh lệch 40%"), never a repeat of the whole line. Give one on every scene but at most two (a scene whose picture already says it all, or a moment of feeling): many viewers watch with the sound off and follow the film by its pictures and these words. It is a label fixed to the thing it names (on the photograph, beside the bar, under the person), drawn into the picture in the film's own type — never a card over the top or a line standing alone. Smaller labels on a diagram belong in "visual", and a scene with an onScreenText does not quote the same words again in "visual" — there, say only where it sits and what it does.
- Sound off: the pictures say it literally — the place, the person, the thing itself (a real photograph where the list has one), with a mark on the part that matters; a metaphor only where the thing itself cannot be shown. With the sound off, the pictures and key words alone carry the film's main points.`;
/** The same rule in Vietnamese, for the critique of the script. */
export const FILM_TEXT_RULE_SIGHT_VI = `"onScreenText" là chữ khoá của cảnh, tối đa 5 từ (khoảng 28 ký tự): con số kèm đơn vị, tên hoặc cụm ngắn mà cảnh nói tới, không chép lại cả câu. Mọi cảnh đều có, trừ tối đa hai cảnh (cảnh mà hình đã nói đủ, hoặc khoảnh khắc cảm xúc): nhiều người xem tắt tiếng và theo phim bằng hình và chữ khoá. Chữ là nhãn gắn vào vật nó gọi tên (trên ảnh, cạnh cột, dưới người), vẽ liền vào hình bằng kiểu chữ của phim, không phải thẻ chữ đè lên trên. Nhãn nhỏ của sơ đồ nằm trong "visual"; cảnh đã có "onScreenText" thì "visual" không chép lại đúng những chữ đó. Tắt tiếng: hình nói thẳng chính nơi chốn, người, vật (ảnh thật nếu danh sách có), có dấu nhấn vào phần quan trọng; chỉ dùng ẩn dụ khi không thể cho thấy chính vật. Cảnh thiếu chữ khoá ghi vào GỢI Ý.`;
const BEFORE_AFTER = `When a scene tells a change, it shows the before and the after at the same time (side by side or one above the other), each side marked with its date. A change you can see (a building, a street, a vehicle, a product, a line-up): use a real photograph for each side where the list has one (for the "before", one found on Commons counts); with no photograph of the earlier state, draw it and mark it "Minh hoạ". A change in a price or a rule: an old → new table.`;
const BEFORE_AFTER_VI = `Khi cảnh kể một thay đổi, cho thấy cùng lúc trước và sau (cạnh nhau hoặc trên dưới), mỗi bên ghi mốc thời gian. Thay đổi nhìn thấy được (công trình, đường phố, xe, sản phẩm, đội hình): dùng ảnh thật cho từng bên nếu danh sách có (ảnh "trước" tìm được trên Commons cũng tính); không có ảnh của trạng thái trước thì vẽ và ghi "Minh hoạ". Thay đổi về giá hay luật: bảng cũ → mới.`;

/** The rule of the viewer feedback that needs code behind it (before and after), for the four script prompts of a film with the photo rules; "" for any other film. */
export const viewerRuleText = (job: object, kind: "write" | "polish" | "critique" | "review"): string => {
  if (!viewerOf(job)?.photos) return "";
  if (kind === "critique") return `${BEFORE_AFTER_VI} Cảnh kể thay đổi mà thiếu một bên ghi vào GỢI Ý.\n`;
  if (kind === "review") return `${BEFORE_AFTER} A scene that tells a change without both sides is craft, not a reason to reject.\n`;
  return `${BEFORE_AFTER}\n`;
};

export const filmTextRule = (job: object): string => (viewerOf(job)?.sight ? FILM_TEXT_RULE_SIGHT : FILM_TEXT_RULE);

export const FILM_TEXT_RULE = `- onScreenText: the scene's one hero number or key term, at most 5 words (~28 characters) — a number with its unit or a short key phrase (e.g. "3 nguyên lý chính", "Chênh lệch 40%"), never a repeat of the whole line. The builder draws it into the picture in the film's own type, not as a card over the top. Optional: "" on most scenes; give one only where seeing it written helps. Smaller labels on a diagram belong in "visual", and a scene with an onScreenText does not quote the same words again in "visual" — there, say only where it sits and what it does.`;
/** The one or two places where a film drawn in code gets a real silence: the narration is joined with a pause before these scenes. */
export const BEAT_RULE = `- beat: optional, on at most two scenes of the whole script and never on scene 1 — "beat": "turn" on the scene where the story turns (the misconception breaks, the surprise lands) or "beat": "peak" on the scene that gives the answer. The voice pauses for most of a second before such a scene, so the picture and the sound can change there. Leave the field out everywhere else.`;

/** Styled films only (the ending rules of 2026-12-09): the film pauses before its last scene and holds a closing picture after it. */
export const CLOSE_RULE = `- The close: the story peaks near the end, then lands. The "peak" scene sits among the last three scenes; after it comes at most one short scene of practical information (a tip, a caution, what happens next), then the last scene. Long cautions, the rules of a competition and side numbers belong in the middle of the film, never trailing after the answer. The last scene is the close: 1–2 sentences, at most about 25 words, that hand the viewer the takeaway — it answers the opening question, turns the opening misconception around, or brings the opening image back changed by what the film showed. On a news topic (sport, prices, a new rule) it may end on what comes next ("Thứ Tư tới…"), once the opening question is answered. The voice pauses before the last scene and the film holds its closing picture for a few seconds after it: say the close once, plainly — never a list or a run of numbers.`;
export const CLOSE_RULE_VI = `Cái kết: câu chuyện lên đỉnh ở gần cuối rồi mới hạ cánh. Cảnh "peak" nằm trong 3 cảnh cuối; sau nó tối đa một cảnh ngắn thông tin thực dụng (lời khuyên, lưu ý, điều sắp tới), rồi tới cảnh cuối. Cảnh báo dài, thể thức giải, số liệu phụ đặt ở giữa phim, không kéo dài sau lời giải. Cảnh cuối là câu kết: 1–2 câu, khoảng 25 từ trở xuống, trao cho người xem điều mang về — trả lời câu hỏi mở đầu, lật lại hiểu lầm ban đầu, hoặc gọi lại hình ảnh mở đầu đã đổi khác. Chủ đề thời sự (thể thao, giá cả, luật mới) được kết bằng điều sắp tới ("Thứ Tư tới…") khi câu hỏi mở đầu đã được trả lời. Giọng ngừng trước cảnh cuối và phim giữ hình kết vài giây sau đó: câu kết nói một lần, rõ ràng, không liệt kê, không dồn số.`;
export const SOURCE_RULE = `- Sources aloud: a number, a quote or a claim taken from the owner's material is said with who says it the first time that source is used — the outlet, the organisation or the person, by name ("Theo Dân trí", "Theo Bộ Tài chính", "HLV Guardiola nói"); when the article itself quotes someone else, name that original ("Theo The Athletic"). Never a vague "theo báo Anh", "theo chuyên gia", "theo một nghiên cứu": name who it is, or drop the attribution if the brief does not say. Name each source aloud at most once; its date and headline go on screen, not into the voice.`;
export const SOURCE_RULE_VI = `Nguồn trong lời đọc: con số, câu trích, nhận định lấy từ tài liệu của chủ kênh được nói kèm ai nói ở lần đầu dùng nguồn đó — tên báo, tổ chức hay người cụ thể ("Theo Dân trí", "Theo Bộ Tài chính", "HLV Guardiola nói"); bài báo dẫn lại nguồn khác thì nêu nguồn gốc ("Theo The Athletic"). Không nói mơ hồ "theo báo Anh", "theo chuyên gia", "theo một nghiên cứu": nêu tên, hoặc bỏ phần dẫn nguồn nếu bản nghiên cứu không nói ai. Mỗi nguồn đọc tên tối đa một lần; ngày và tiêu đề hiện trên hình, không đưa vào lời đọc.`;
export const SOURCE_FIELD_RULE = `- source: on every scene whose facts come from the owner's material, the ids of its sources as the research brief marks them, e.g. "source": ["S2"] (at most two); leave the field out elsewhere. The film shows a small credit for them on screen.`;
export const SOURCE_FIELD_RULE_VI = `"source": cảnh nào có thông tin lấy từ tài liệu của chủ kênh thì ghi mã nguồn như bản nghiên cứu đánh dấu, ví dụ "source": ["S2"] (tối đa hai); cảnh khác bỏ trống. Phim hiện một dòng ghi nguồn nhỏ trên hình theo trường này.`;

/** The sources of a styled film that were read, so the scenes can name them with an id. */
export const hasSourceRefs = (job: object): boolean => !!styledOf(job) && ((job as { sourceDocs?: { text?: string }[] }).sourceDocs ?? []).some((d) => d.text);

/** The closing and source rules a styled film's script prompts add (the writer, the retention editor). */
export const scriptLessonTexts = (job: object): string[] => (styledOf(job) ? ((job as { styled?: { lessons?: { script?: LessonRef[] } } }).styled?.lessons?.script ?? []).map((l) => l.text) : []);
const closeRules = (job: object): string => `${CLOSE_RULE}\n${SOURCE_RULE}\n${hasSourceRefs(job) ? `${SOURCE_FIELD_RULE}\n` : ""}`;

export const ONE_BEAT_RULE = `- One beat per scene: a scene is one animated beat of the film, and its "visual" draws what its lines say, as they say it. When the narration moves on to another idea, that starts a new scene.`;
/** The Lemo-Opuscar style and agreed look of a styled film (styledFilm.ts); undefined on every other video. */
export const styledOf = (job: object): { name: string; idea?: string } | undefined => {
  const j = job as { engine?: string; styled?: { name?: string; idea?: string } };
  return j.engine === "styled" && j.styled?.name ? { name: j.styled.name, idea: j.styled.idea } : undefined;
};
/** The pictures a styled film may use: those downloaded from the owner's sources when the video was ordered with real photographs, otherwise undefined. */
export const photosOf = (job: object): SourcePhoto[] | undefined => {
  const j = job as { engine?: string; sourcePhotos?: { on?: boolean; items?: SourcePhoto[] } };
  return j.engine === "styled" && j.sourcePhotos?.on ? (j.sourcePhotos.items ?? []) : undefined;
};

const photoLine = (p: SourcePhoto, rules?: PhotoRules) => `- ${p.file}${isMainPhoto(p, rules) ? " [main]" : ""} · ${p.site}${p.author ? ` (${p.author})` : ""} · ${(p.caption || p.alt || p.kind).replace(/\s+/g, " ").slice(0, 100)}`;

/**
 * What a film that may show real photographs says about them, for the writers and reviewers of the script:
 * a scene about the thing in a picture may use it, always credited, never invented.
 */
export function filmPhotoRule(all: SourcePhoto[], lang: "en" | "vi" = "en", rules?: PhotoRules): string {
  const own = all.filter((p) => p.kind === "own");
  const items = all.filter((p) => p.kind !== "headline" && p.kind !== "own");
  const heads = all.filter((p) => p.kind === "headline");
  const ownLine = (p: SourcePhoto) => `- ${p.file}${isMainPhoto(p, rules) ? " [main]" : ""} · ${(p.caption ?? "").replace(/\s+/g, " ")}${p.credit ? ` · ${lang === "vi" ? "nguồn" : "credit"}: ${p.credit}` : ""}${p.use ? ` · ${lang === "vi" ? "Dùng cho" : "Use for"}: ${p.use}` : ""}`;
  const ownVi = own.length ? `Ảnh chủ kênh đính kèm (ưu tiên cao): chủ kênh tự đưa các ảnh này vào và viết chú thích. Chú thích là dữ kiện chủ kênh đã xác nhận, ngang hàng bản nghiên cứu: lời đọc được dùng tên, con số, ngày tháng trong chú thích dù bản nghiên cứu không có; chỗ chú thích và bản nghiên cứu nói khác nhau thì theo chú thích. Không nói thêm điều chú thích không ghi về ảnh. Mỗi ảnh nên có một cảnh nói đúng về thứ trong ảnh ("visual" ghi "photo: <tên file>"); cảnh đó dùng ảnh này, không vẽ lại và không dùng ảnh báo cùng nội dung. Chỉ bỏ một ảnh khi không cảnh nào của video nói về nó. Dòng "Dùng cho" là điều chủ kênh muốn ảnh thay thế: làm theo. Ảnh này không cần dòng ghi nguồn, trừ khi có ghi "nguồn".\n${own.map(ownLine).join("\n")}\n` : "";
  const ownEn = own.length ? `Photographs the owner attached (high priority): the owner put these in and wrote the captions. A caption is a fact the owner has confirmed, on a par with the research brief: the narration may use names, numbers and dates from a caption even when the brief does not have them; where a caption and the brief differ, follow the caption. Say nothing about a photograph that its caption does not state. Each photograph should have a scene that is truly about what it shows (its "visual" says "photo: <file name>"); that scene uses it, does not redraw it, and does not use a news photograph of the same thing. Leave one out only when no scene of the video is about it. A "Use for" line is what the owner wants the photograph to replace: do it. These need no credit line unless a "credit" is given.\n${own.map(ownLine).join("\n")}\n` : "";
  const ownNoteVi = own.length ? " (ảnh chủ kênh đính kèm thì theo khối riêng ở trên)" : "";
  const ownNoteEn = own.length ? " (the owner's attached photographs follow their own block above)" : "";
  const list = items.slice(0, 24).map((p) => photoLine(p, rules)).join("\n");
  const headLine = (p: SourcePhoto) => `- ${p.file} · ${p.site} · "${(p.caption || "").replace(/\s+/g, " ").slice(0, 120)}"${p.published ? ` · ${formatDate(p.published, lang) ?? p.published}` : ""}`;
  const headlines = !heads.length
    ? ""
    : lang === "vi"
      ? `Ảnh chụp tiêu đề các bài báo nguồn (mỗi bài một ảnh): ${heads.map(headLine).join("\n")}\nCảnh đầu tiên dẫn nguồn đó được dùng ảnh ("photo: headline-1.png" trong "visual"): cả phim tối đa hai ảnh chụp tiêu đề, tính riêng với ${rules?.max ?? "sáu"} ảnh thật, hiện đủ lâu để đọc được tiêu đề (từ 2,5 giây).\n`
      : `Headline screenshots of the source articles (one per article): ${heads.map(headLine).join("\n")}\nThe first scene that cites such a source may show it ("photo: headline-1.png" in its "visual"): at most two in the whole film, counted apart from the ${rules?.max ?? "six"} photographs, on screen long enough to read the headline (2.5 s or more).\n`;
  return lang === "vi"
    ? `Phim này được dùng ảnh thật: ảnh và logo lấy từ các trang nguồn (và ảnh giấy phép mở của Wikimedia Commons). Một cảnh nói đúng về sự vật, sự kiện, người hay đội có trong ảnh thì được dùng ảnh đó: "visual" ghi "photo: <tên file>" và việc ảnh làm trong cảnh; ảnh chung chung thì ghi photo: commons "<từ khoá tiếng Anh>". ${rules ? `Cảnh nói về một nơi chốn, người, đội, vật hay sự kiện có ảnh trong danh sách (hoặc tìm được trên Commons) thì dùng ảnh, không vẽ lại: phần vẽ dành cho thứ máy ảnh không chụp được, và vẽ đè lên ảnh khi hai thứ gặp nhau. Ảnh có dấu [main] đủ lớn để làm ảnh chính của cảnh, phóng gần hết bề ngang khung. Mỗi cảnh nhiều nhất một ảnh (hai ảnh chỉ cho cặp trước/sau), cả phim nhiều nhất ${rules.max} ảnh, ảnh luôn có dòng ghi nguồn trên hình${ownNoteVi}.` : `Mỗi cảnh nhiều nhất một ảnh, cả phim nhiều nhất sáu ảnh, ảnh luôn có dòng ghi nguồn trên hình${ownNoteVi}.`} Không bịa ảnh không có trong danh sách. ${ownVi}Ảnh có trong phim: ${items.length ? `\n${list}` : "(chưa có ảnh nào từ nguồn, chỉ còn Wikimedia Commons)"}\n${headlines}`
    : `This film may show real photographs: pictures and logos taken from the owner's source pages (and openly licensed ones from Wikimedia Commons). A scene that is about the very thing, event, person or team in a picture may use it: its "visual" says "photo: <file name>" and what the picture does in the scene; a general picture says photo: commons "<english search words>". ${rules ? `A scene about a place, person, team, object or event that has a photograph in the list (or one found on Commons) uses the photograph and does not redraw it: drawing is for what a camera cannot show, and for marks drawn over the photograph where the two meet. A photograph marked [main] is large enough to be the scene's main picture, enlarged to nearly the width of the frame. At most one photograph per scene (two only for a before/after pair) and ${rules.max} in the whole film, each with a credit line on screen${ownNoteEn}.` : `At most one photograph per scene and six in the whole film, each with a credit line on screen${ownNoteEn}.`} Never invent a photograph that is not in the list. ${ownEn}Photographs available:${items.length ? `\n${list}` : " none from the sources, only Wikimedia Commons"}\n${headlines}`;
}

/** The "film" section of a script prompt: what it is drawn in, its style and agreed direction, and its photographs when it has any. */
export function filmSection(film: { name: string; idea?: string }, photos?: SourcePhoto[], rules?: PhotoRules): string {
  return `--- The film (${photos ? "drawn in code, with real photographs from the sources where a scene is about them" : "drawn entirely in code, no photographs"}) ---\nStyle: ${film.name}\n${film.idea ? `Visual direction agreed for it: ${film.idea}\n` : ""}${photos ? filmPhotoRule(photos, "en", rules) : ""}`;
}

export const ONE_SUBJECT_VI = `mỗi cảnh chỉ nói về một vật cụ thể (một loại xe, một bộ phận, một nơi) và "visual" vẽ đúng vật đó — lời chuyển sang vật khác (từ xe tay ga sang ô tô số tự động) thì phải tách thành cảnh mới có hình riêng`;
export const COMPARE_EXCEPTION_VI = `; riêng cảnh loại "compare" hoặc "process" được nói về hai vật, vì hình của nó là sơ đồ hoặc một khung có cả hai`;

const LONG_SENTENCE = 22;
export const CLICHES = [
  "trong video này",
  "trong video hôm nay",
  "như chúng ta đã biết",
  "như các bạn đã biết",
  "hãy cùng tìm hiểu",
  "cùng tìm hiểu nhé",
  "hãy cùng khám phá",
  "vô cùng quan trọng",
  "cực kỳ quan trọng",
  "đóng vai trò quan trọng",
  "có thể nói rằng",
  "nói một cách đơn giản",
  "không phải ai cũng biết",
  "thật thú vị phải không",
  "đừng quên like",
  "đăng ký kênh",
  "chào mừng các bạn",
  "suy cho cùng",
  "điều thực sự quan trọng",
  "điều đáng nói là",
  "minh chứng cho",
  "không thể phủ nhận",
];
/** The same kind of padding in English scripts. */
export const CLICHES_EN = [
  "in this video",
  "in today's video",
  "as we all know",
  "as you all know",
  "let's find out",
  "let's dive in",
  "let's explore",
  "without further ado",
  "extremely important",
  "plays an important role",
  "plays a crucial role",
  "it can be said that",
  "simply put",
  "not everyone knows",
  "isn't that interesting",
  "don't forget to like",
  "hit the subscribe",
  "welcome back",
  "at its core",
  "the real question is",
  "a testament to",
  "let that sink in",
  "here's the thing",
];
const GREETING_EN = /(^|[.!?]\s+)(hello|hi|hey) (everyone|guys|there|friends)|welcome (back )?to|in (this|today's) video|today (we|i)('ll| will| are going to)/i;
const GREETING = /(xin chào|chào (các )?bạn|chào mừng|^hello|hôm nay (chúng ta|mình|tôi) sẽ|trong video (này|hôm nay))/i;
const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

/** Sentences of a spoken text. The split needs whitespace after the mark, so "1.250.000" stays whole. */
export const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?…])\s+/).filter((x) => x.trim());

/** Numbers a listener has to hold: "2-1", "4-3-3", "1.250.000" and "12/2026" each count once. */
export const numbersIn = (text: string): number => (text.match(/\d+(?:[.,]\d+)*(?:\s*[-–/]\s*\d+(?:[.,]\d+)*)*/g) ?? []).length;

export interface ScriptIssue {
  scene: number;
  text: string;
}

/** What a script still does wrong against the hook and spoken-language rules, found by code (explainers). */
/** Hands working a tool or a part, in the English picture note: where generated clips warp. */
const HAND_WORK = /\b(grip(s|ping)?|twist(s|ing)?|turn(s|ing)? (a|the) (knob|valve|key|screw|lid|cap)|unscrew\w*|press(es|ing)? (a|the)|open(s|ing)? (a|the) (lid|cap|cover|valve)|cut(s|ting)?|pour(s|ing)?|squeez\w+|tighten\w*)\b/i;

/** A vague attribution in Vietnamese narration ("Theo báo Anh", "theo chuyên gia"): the outlet, organisation or person is not named. */
export const VAGUE_SOURCE = /(?:^|[^\p{L}])([Tt]heo\s+(?:một số |một |các |nhiều )?(?:báo chí|báo|truyền thông|chuyên gia|giới chuyên môn|nghiên cứu|nguồn tin)(?:\s+(?:Anh|Mỹ|nước ngoài|quốc tế|phương Tây))?)(?!\s+của)(?=\s*[,.;:!?]|\s+\p{Ll}|$)/u;

export function scriptLint(script: Script, target?: Sized): ScriptIssue[] {
  const issues: ScriptIssue[] = [];
  const en = langOf(target) === "en";
  const hookWords = en ? 18 : HOOK_WORDS;
  const noPauseWords = en ? 18 : NO_PAUSE_WORDS;
  const longSentence = en ? 28 : LONG_SENTENCE;
  const rate = en ? 3.4 * EN_WORDS : 3.4;
  const viewer = target ? viewerOf(target) : undefined;
  if (target) {
    const [lo, hi] = targetWords(target);
    const n = script.scenes.reduce((sum, sc) => sum + sc.lines.reduce((m, l) => m + words(l.text), 0), 0);
    // A little slack: the writer cannot count exactly, and a few words is a second or two. A viewer-ruled film has a narrower target and a wider slack.
    const [from, to] = viewerOf(target)?.words ? wordsSlack([lo, hi]) : [lo * 0.95, hi * 1.05];
    if (n < from || n > to) issues.push({ scene: 0, text: `Kịch bản ${n} từ, mục tiêu ${lo}–${hi} từ (khoảng ${Math.round(n / rate)} giây so với ${Math.round(lo / rate)}–${Math.round(hi / rate)} giây).` });
  }
  const first = script.scenes[0]?.lines[0]?.text ?? "";
  if (words(first) > hookWords) issues.push({ scene: 1, text: `Câu mở đầu dài ${words(first)} từ (nên ≤ ${hookWords}, khoảng 3 giây).` });
  if ((en ? GREETING_EN : GREETING).test(script.scenes[0]?.lines.map((l) => l.text).join(" ") ?? "")) issues.push({ scene: 1, text: "Cảnh 1 chào hỏi hoặc giới thiệu chủ đề thay vì vào thẳng điểm chạm." });
  for (const [i, sc] of script.scenes.entries()) {
    const text = sc.lines.map((l) => l.text).join(" ");
    const lower = text.toLowerCase();
    // The fields that tie picture to voice, on scripts written with them.
    const typed = script.scenes.some((x) => x.shotType);
    if (typed || script.scenes.some((x) => x.triggerWord)) {
      if (typed && !sc.shotType) issues.push({ scene: i + 1, text: 'Thiếu "shotType" (video_ai / still / diagram).' });
      if (!sc.triggerWord) issues.push({ scene: i + 1, text: 'Thiếu "triggerWord", hoặc từ đó không có trong lời đọc của cảnh: hình không biết phải khớp vào lúc nào.' });
      if (typed && !sc.realityAnchor && sc.shotType !== "diagram") issues.push({ scene: i + 1, text: 'Thiếu "realityAnchor": ảnh không có mô tả vật thật để vẽ theo.' });
      if (sc.shotType === "video_ai" && HAND_WORK.test(sc.visual)) issues.push({ scene: i + 1, text: `Cảnh clip AI có bàn tay thao tác ("${sc.visual.match(HAND_WORK)![0]}"): clip sinh ra dễ méo tay và vật — cân nhắc "still" với trạng thái trước hoặc sau.` });
    }
    // A film drawn in code (triggerWord, no photograph fields): three scenes in a row that begin the same way read as slides.
    if (!typed && script.scenes.some((x) => x.triggerWord) && i >= 2) {
      const open = (x: Script["scenes"][number]) => x.visual.toLowerCase().replace(/^(an?|the)\s+/, "").split(/\s+/).slice(0, 3).join(" ");
      if (open(sc) && open(sc) === open(script.scenes[i - 1]) && open(sc) === open(script.scenes[i - 2])) issues.push({ scene: i + 1, text: `Ba cảnh liền nhau đều mở "visual" bằng "${open(sc)}": hình lặp một bố cục, dễ thành trình chiếu ảnh — đổi cách hiện (dựng dần, so sánh, phóng to chi tiết, số đếm lên).` });
    }
    if (viewer?.words) {
      const sentences = sentencesOf(text);
      if (sentences.length > 2 || words(text) > 35) issues.push({ scene: i + 1, text: `Cảnh có ${sentences.length} câu, ${words(text)} tiếng: người xem chỉ nghe một lần. Giữ tối đa 2 câu, khoảng 30 tiếng.` });
      for (const x of sentences) if (numbersIn(x) >= 2) issues.push({ scene: i + 1, text: `Câu có ${numbersIn(x)} con số: "${x.slice(0, 60)}". Giữ một số người xem cần nhớ, số khác bỏ hoặc nói bằng lời.` });
    }
    for (const c of en ? CLICHES_EN : CLICHES) if (lower.includes(c)) issues.push({ scene: i + 1, text: `Cụm sáo rỗng: "${c}".` });
    const staged = i > 0 ? text.match(en ? STAGED_CONTRAST_EN : STAGED_CONTRAST) : null;
    if (staged) issues.push({ scene: i + 1, text: `Thế đối "${staged[0].slice(0, 50)}": nói thẳng ý chính, chỉ giữ khi người xem thật sự nghĩ vế đầu.` });
    for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
      if (words(sentence) > longSentence) issues.push({ scene: i + 1, text: `Câu dài ${words(sentence)} từ, khó nghe: "${sentence.slice(0, 60)}…"` });
      // Vietnamese words are single syllables: a dozen in one breath is natural, more reads as a rush.
      const run = sentence.split(/[,;:–—]/).find((part) => words(part) >= noPauseWords);
      if (run) issues.push({ scene: i + 1, text: `${words(run)} từ liền không có dấu câu, giọng đọc sẽ dồn: "${run.trim().slice(0, 60)}…" — thêm dấu phẩy ở chỗ lấy hơi hoặc tách câu.` });
      if ((sentence.match(/,/g) ?? []).length >= LIST_COMMAS) issues.push({ scene: i + 1, text: `Câu liệt kê nhiều vế, giọng máy dễ đọc dồn: "${sentence.slice(0, 60)}…" — giữ nếu mỗi vế ngắn; vế nào dài thì cho thành câu riêng.` });
    }
  }
  // A film drawn in code: four scenes in a row whose pictures do the same thing ("concept" after "concept") is what slides are.
  if (script.scenes.some((x) => x.triggerWord) && !script.scenes.some((x) => x.shotType)) {
    let from = 0;
    for (let i = 1; i <= script.scenes.length; i++) {
      const kind = script.scenes[from].kind;
      if (i < script.scenes.length && script.scenes[i].kind === kind) continue;
      if (kind && i - from >= 4) issues.push({ scene: from + 1, text: `Cảnh ${from + 1}–${i} (${i - from} cảnh liền nhau) cùng loại "${kind}": hình dễ lặp một kiểu như trình chiếu — xen một cảnh so sánh, quy trình hoặc chuyển động.` });
      from = i;
    }
  }
  if (script.scenes.length >= 5 && script.scenes.some((x) => x.triggerWord) && !script.scenes.some((x) => x.shotType)) {
    const withText = script.scenes.filter((x) => x.onScreenText?.trim()).length;
    const bare = script.scenes.length - withText;
    if (viewer?.sight) {
      if (bare > 2) issues.push({ scene: 0, text: `${bare} cảnh thiếu chữ khoá (onScreenText): người xem tắt tiếng chỉ theo được bằng hình và chữ khoá. Thêm chữ khoá, gắn vào vật trong hình.` });
    } else if (withText / script.scenes.length > 0.6) issues.push({ scene: 0, text: `${withText}/${script.scenes.length} cảnh có chữ trên màn hình: phim thiên về chữ, hình chỉ để trang trí. Giữ chữ cho con số hoặc ý cần nhớ.` });
  }
  // A styled film: the story peaks near the end and lands on a short close; sources are named, not hinted at.
  if (script.scenes.some((x) => x.triggerWord) && !script.scenes.some((x) => x.shotType)) {
    const n = script.scenes.length;
    for (const [i, sc] of script.scenes.entries()) {
      // The plan's test fixes the line: a peak with two scenes after it (information, then the close) already reads as trailing.
      if (sc.beat === "peak" && n - (i + 1) >= 2) issues.push({ scene: i + 1, text: `Cảnh "peak" ở cảnh ${i + 1}/${n}: sau lời giải còn ${n - i - 1} cảnh, phim dễ hụt ở cuối — dời phần thông tin phụ lên giữa phim.` });
      if (!en) {
        const m = sc.lines.map((l) => l.text).join(" ").match(VAGUE_SOURCE);
        if (m) issues.push({ scene: i + 1, text: `Dẫn nguồn mơ hồ: "${m[1]}" — nêu tên báo, tổ chức hay người, hoặc bỏ.` });
      }
    }
    const last = script.scenes[n - 1];
    if (last) {
      const lastText = last.lines.map((l) => l.text).join(" ");
      const sentences = lastText.split(/(?<=[.!?…])\s+/).filter(Boolean).length;
      const w = words(lastText);
      if (sentences > 2 || w > (en ? 24 : 28)) issues.push({ scene: n, text: `Cảnh cuối ${sentences} câu, ${w} từ: câu kết nên 1–2 câu, khoảng 25 từ.` });
    }
  }
  return issues;
}

/** Rough timing of the narration, for the retention editor: VieNeu reads ~4.5 syllables (words) a second, English ~3.0 words a second. */
export function sceneTiming(script: Script, lang: Language = "vi"): { scene: number; start: number; end: number }[] {
  const wps = lang === "en" ? 3.0 : 4.5;
  let t = 0;
  return script.scenes.map((sc, i) => {
    const sec = sc.lines.reduce((n, l) => n + words(l.text) / wps + 0.3, 0.45);
    const out = { scene: i + 1, start: Math.round(t * 10) / 10, end: Math.round((t + sec) * 10) / 10 };
    t += sec;
    return out;
  });
}

/** Claude as a scrolling viewer: where would people leave, and the script fixed there (plus what the checker found). */
export function polishPrompt(job: VideoJob, script: Script, brief: string, issues: ScriptIssue[], reviewerNotes?: string): string {
  const film = styledOf(job);
  return withSetting(job, withLanguage(job, `SCRIPT POLISH: You are the retention editor of a Vietnamese explainer channel. Read the script below as a viewer scrolling Shorts, Reels or YouTube: at every moment they decide whether to stay.
Topic: ${job.topic}
Format: ${lengthOf(job)}
${briefControls(job, "script")}${film ? filmSection(film, photosOf(job), viewerOf(job)?.photos) : ""}${job.feedback.length ? `--- Owner's requests (they must stay done) ---\n${job.feedback.map((f) => `- ${f}`).join("\n")}\n` : ""}--- Research brief (the only source of facts) ---
${brief}
--- Script (JSON) ---
${JSON.stringify(script)}
--- Estimated timing ---
${sceneTiming(script, langOf(job)).map((t) => `Scene ${t.scene}: ${t.start}–${t.end} s`).join("\n")}
${issues.length ? `--- What a word-counting checker flagged (it cannot hear: fix what really hurts when read aloud, leave a flagged line that already sounds natural) ---\n${issues.map((x) => `- ${x.scene ? `Scene ${x.scene}` : "Whole script"}: ${x.text}`).join("\n")}\n` : ""}${reviewerNotes ? `--- The final reviewer's notes, not yet done (every numbered required change must be done first; where a fix is given word for word, use it unless it breaks a rule below; anything under "GỢI Ý" is a suggestion to take or leave) ---\n${reviewerNotes.slice(0, 6000)}\n` : ""}
Tasks:
1. Read it through as that viewer and mark only the places where you would really leave: a slow setup, a line that only repeats, an idea explained before anything concrete, a long stretch with nothing new${film ? ", a close that trails off after the answer (cautions or side facts after the peak)" : ""}. The rules below are goals, not a checklist: a line that breaks a rule of thumb and still holds the viewer stays as it is.
2. Fix those places in the script itself (tighten or cut lines, bring the most surprising fact earlier, add a concrete everyday example, break a sentence that is hard to follow aloud) and leave the rest word for word. A script that already holds needs no change: answer it unchanged and say so in NOTES.
3. Keep every fact as the brief has it: no new claims, numbers or names. Keep the length within ±10 %, the scene order, the "music" line as it is, and each scene's ${film ? `"kind", "beat"${hasSourceRefs(job) ? ' and "source"' : ""} unless you merge or remove that scene. "visual" and "onScreenText" stay as they are too, except where the checker or a reviewer's note says the pictures repeat one layout or lean on text: there, rewrite that scene's "visual" (${"${viewerOf(job)?.sight ? 'keep its \"onScreenText\", as a label on the thing drawn' : 'and drop or change its \"onScreenText\"'}"}) so the picture does something else, in the film's style and visual direction` : `"kind", "shotType", "realityAnchor", "callout" and "visual" unless you merge or remove that scene`}. "triggerWord" must stay words the scene's lines still say: when you reword them, copy the new wording.
Rules:
${HOOK_RULE}
${SPOKEN_RULES}
${PLAIN_RULE}
${BREATH_RULE}
${langOf(job) === "vi" ? `${NUMBER_RULE}\n` : ""}${film ? ONE_BEAT_RULE : `${ONE_SUBJECT_RULE}${script.scenes.some((s) => s.kind) ? COMPARE_EXCEPTION : ""}`} (Splitting a scene for this is allowed.)
${film ? `${DIRECTED_RULE}\n${filmTextRule(job)}\n${BEAT_RULE}\n${closeRules(job)}${viewerRuleText(job, "write")}${lessonBlock(scriptLessonTexts(job), "script")}` : ""}
Answer in two parts:
NOTES: up to 6 Vietnamese bullet points — where viewers would leave and what you changed${reviewerNotes ? ", and one line per reviewer change saying it is done" : ""}.
Then exactly one \`\`\`json block: the full revised script in the same JSON shape.`));
}

export function parsePolish(text: string, speakers?: string[]): { notes: string; script: Script } {
  let cut = text.search(/```/);
  if (cut === -1) {
    const spans = findBalancedObjects(text);
    for (let i = spans.length - 1; i >= 0; i--) {
      try {
        JSON.parse(spans[i].raw);
        cut = spans[i].start;
        break;
      } catch {
        // keep looking for the JSON object that parses
      }
    }
    if (cut === -1) cut = text.indexOf("{");
  }
  const notes = (cut <= 0 ? "" : text.slice(0, cut)).replace(/^\s*NOTES:\s*/i, "").trim();
  return { notes, script: parseScript(text, speakers) };
}

export const SCENE_KINDS: Record<SceneKind, string> = {
  concept: "Minh hoạ khái niệm",
  compare: "So sánh / đối chiếu",
  process: "Sơ đồ / quy trình",
  example: "Ví dụ thực tế",
  motion: "Chuyển động thực tế",
};

/**
 * Prompts and parsing for the writing stages. Gemini researches (explainer)
 * or outlines the episode (series); Claude writes the final script as JSON.
 * Every prompt pushes toward what YouTube's and Meta's monetization rules
 * reward: one clear original angle per video, no mass-produced template text.
 */

const FRAME: Record<VideoFormat, string> = { short: "vertical 9:16", long: "horizontal 16:9", square: "square 1:1" };

/**
 * Spoken words per target length, measured on VieNeu with the slower key
 * lines and the beats after questions: ~3.4 words a second all in (224 words
 * made 65.3 s; 176 made 47.9 s before those pauses). Outside the range a
 * "60 s" video comes out short or runs past a minute.
 */
export const WORDS: Record<VideoDuration, [number, number]> = { "30s": [85, 100], "60s": [180, 200], "1-2m": [220, 390], "2-3m": [420, 600], "3-5m": [620, 1000], "6-8m": [1250, 1600] };
/**
 * English words run longer than Vietnamese syllables: Kokoro read 43 words
 * in 15.7 s and 88 in 26.5 s (2.7–3.3 a second), Chatterbox 88 in 28.0 s.
 * Two samples only — measure again on the first finished English videos.
 */
export const EN_WORDS = 0.9;
/** Words a viewer-ruled film (viewerRules.ts) is written to; only 1–2 minutes so far. */
export const FILM_WORDS: Partial<Record<VideoDuration, [number, number]>> = { "1-2m": [230, 300] };

/** The range a script is warned outside of: a few words either side of the target, as the writer cannot count exactly. */
export const wordsSlack = ([lo, hi]: [number, number]): [number, number] => [Math.round(lo * 0.9), Math.round(hi * 1.1)];

export const wordsFor = (d: VideoDuration, lang: Language): [number, number] => (lang === "en" ? [Math.round((WORDS[d][0] * EN_WORDS) / 5) * 5, Math.round((WORDS[d][1] * EN_WORDS) / 5) * 5] : WORDS[d]);

const SPAN: Record<VideoDuration, (words: string) => string> = {
  "30s": (w) => `about 30 seconds: ${w} spoken words in total, 3–6 scenes`,
  "60s": (w) => `about 60 seconds: ${w} spoken words in total, 6–12 scenes`,
  "1-2m": (w) => `1–2 minutes: ${w} spoken words in total, 10–20 scenes`,
  "2-3m": (w) => `2–3 minutes: ${w} spoken words in total, 18–30 scenes`,
  "3-5m": (w) => `3–5 minutes: ${w} spoken words in total, 25–45 scenes`,
  "6-8m": (w) => `6–8 minutes: ${w} spoken words in total, 45–70 scenes`,
};

const LANGUAGE_NOTE = `LANGUAGE OF THIS VIDEO: English. This overrides every place above that says Vietnamese.
- Everything the viewer hears or reads is natural, idiomatic English written for native listeners, never translated-sounding: every spoken line, onScreenText, triggerWord, title, description, tags, hashtags, thumbnailText, labels on pictures and diagrams, subtitles, and any text drawn in the frame. Talk to the viewer as "you".
- Where these instructions give Vietnamese examples, or Vietnamese phrases to avoid, apply their English counterparts ("In this video", "As we all know", "Let's find out", "extremely important", "plays an important role", greetings, calls to like and subscribe).
- Word limits count English words.
- The papers the channel owner reads to approve the work stay in Vietnamese, exactly as instructed above: research, outlines, episode summaries, critiques, notes, lists of changes, picture and motion requests, visual directions.`;
const LANGUAGE_NOTE_VI = `NGÔN NGỮ CỦA VIDEO NÀY: tiếng Anh. Điều này ghi đè mọi chỗ ở trên nói "tiếng Việt".
- Mọi thứ người xem nghe hoặc đọc đều bằng tiếng Anh tự nhiên như người bản ngữ nói: lời đọc, onScreenText, triggerWord, tiêu đề, mô tả, nhãn trên hình. Đừng góp ý đòi chuyển sang tiếng Việt; hãy xét lời tiếng Anh theo đúng các tiêu chí trên (dễ nghe, đúng bản nghiên cứu, không sáo rỗng kiểu "In this video", "Let's find out").
- Số từ đếm theo từ tiếng Anh.
- Phần bạn viết cho chủ kênh đọc (góp ý, ghi chú, danh sách thay đổi) vẫn bằng tiếng Việt.`;

const SETTING_NOTE = `SETTING OF THIS VIDEO: its viewers are English speakers around the world. Wherever these instructions say "in Vietnam", read "where those viewers live" — mainly North America, the UK, Europe and Australia.
- Most scenes are set there: the homes, streets, shops, roads, vehicles, sockets, appliances, packaging and tools people there know, with people of the varied backgrounds seen there (any listed looks are a starting point: hair colour and skin tone vary).
- How a thing is sold and used, its common models and its prices come from those markets; give measures in metric and, where the audience expects it, in imperial too.
- A Vietnamese or other Asian setting stays where the topic itself is about it, and may appear in a few scenes for variety — it is not the default. Sample requests in these instructions show the wording only, never the place.`;

/** The prompts that decide where an English video takes place (research, script, picture requests) also get the setting note. */
export function withSetting(of: { language?: Language } | undefined, prompt: string): string {
  return langOf(of) === "en" ? `${prompt}\n\n${SETTING_NOTE}` : prompt;
}

/** A prompt of an English video ends with what is English in it; a Vietnamese video's prompt is returned as it is. `voice` = the language the prompt itself is written in. */
export function withLanguage(of: { language?: Language } | undefined, prompt: string, voice: "en" | "vi" = "en"): string {
  return langOf(of) === "en" ? `${prompt}\n\n${voice === "vi" ? LANGUAGE_NOTE_VI : LANGUAGE_NOTE}` : prompt;
}

/** Jobs from before the frame and the length were split: short meant a minute, long 6–8 minutes. */
export const durationOf = (j: { format: VideoFormat; duration?: VideoDuration }): VideoDuration => j.duration ?? (j.format === "long" ? "6-8m" : "60s");

type Sized = { format: VideoFormat; duration?: VideoDuration; language?: Language; engine?: string; styled?: { viewer?: ViewerRules } };
const targetWords = (j: Sized): [number, number] => viewerOf(j)?.words ?? wordsFor(durationOf(j), langOf(j));
export const lengthOf = (j: Sized) => `${FRAME[j.format]} video, ${SPAN[durationOf(j)](targetWords(j).join("–"))}`;

/** Scenes a script of this length usually has, before it is written. */
export const SCENES_GUESS: Record<VideoDuration, number> = { "30s": 5, "60s": 10, "1-2m": 15, "2-3m": 24, "3-5m": 34, "6-8m": 56 };

const SAFETY = [
  "Original work only: no copied text, no existing films' plots or characters, no real people's likeness or names as characters, no brand logos.",
  "No graphic violence, gore, sexual content, or shock tactics meant to upset viewers.",
  "No medical, financial or legal advice presented as fact for the viewer to act on.",
].join("\n- ");

export function bibleText(s: Series): string {
  return [
    `Title: ${s.title}`,
    `Genre: ${s.genre}`,
    `Premise: ${s.premise}`,
    `Visual style: ${s.style}`,
    `Characters:\n${s.characters.map((c) => `- ${c.name}: ${c.look}. Personality: ${c.personality}`).join("\n")}`,
  ].join("\n");
}

/** What the visual researcher is asked first: it can search the web, so it brings what is published and what the things look like. */
/** The two parts of the field research, asked as two turns at once: each searches for its own half. */
export const FIELD_PARTS = { facts: "ĐÃ TRA CỨU", looks: "NGOÀI ĐỜI TRÔNG RA SAO" } as const;

/** A film drawn in code can cut a thing open and enlarge it, which a photograph cannot: section 6 then also needs the inside and the proportions. */
const drawnInCode = (job: VideoJob) => (job as { engine?: string }).engine === "styled";
const CUTAWAY = ` This video is drawn in code, which can cut a thing open and enlarge it: for a thing with a mechanism inside, or whose size is set against another, also give its cross-section — the layers or parts inside, in order — and its real proportions, where you found them.`;

export function fieldResearchPrompt(job: VideoJob, part: keyof typeof FIELD_PARTS): string {
  const body = {
    facts: `The facts this video stands on — numbers, how the thing works, what it is made of, how it is sold and used in Vietnam — each on its own line with the site you found it on. Prefer a maker's manual, a standard, a textbook, a public agency or a trade publication to a blog. A fact you looked for and did not find: say so. Never invent a number or a source.`,
    looks: `The 3–6 things this video will have to show. For each, what a person standing in front of it in Vietnam sees: its shape and its size next to something familiar, its parts and where each sits, what it is made of and its usual colours, the place it is normally found and how it is held or used — and the one thing pictures of it usually get wrong. Plain description from product pages, manuals and repair guides; no comparisons to other things; "không chắc" for a detail you could not confirm.${drawnInCode(job) ? CUTAWAY : ""}`,
  };
  return withSetting(job, `FIELD RESEARCH: You are the field researcher of a Vietnamese-language channel that explains knowledge. A colleague will write the research brief and an art director the pictures; neither can look anything up, so they work from what you bring back. Search the web before you answer.
Topic: ${job.topic}
${job.notes ? `Notes from the channel owner: ${job.notes}\n` : ""}${briefControls(job, "research")}
Another researcher is covering ${part === "facts" ? "what the things look like in real life" : "the facts and figures"}: leave that to them.
Answer in Vietnamese, plain text, at most about 500 words, under exactly this heading:
${FIELD_PARTS[part]}
${body[part]}`);
}

/** The captions of the photographs the owner attached, for the research desk: facts the owner confirms. Empty when there are none. */
function ownResearch(job: VideoJob): string {
  const own = (photosOf(job) ?? []).filter((p) => p.kind === "own");
  if (!own.length) return "";
  return `--- Photographs the owner attached, with the owner's captions ---\n${own.map((p) => `- ${p.file}: ${(p.caption ?? "").replace(/\s+/g, " ")}`).join("\n")}\nThe captions are facts the owner confirms: use them as key facts, marked "chủ kênh xác nhận". Do not correct them; where your own knowledge disagrees, keep the caption and add one line saying what differs.\n`;
}

/** `field` = what the field researcher found on the web: the brief is then checked against it, and its section 6 starts from it. */
export function researchPrompt(job: VideoJob, field?: string): string {
  return withSetting(job, withLanguage(job, `RESEARCH: You are the research desk of a Vietnamese-language channel (YouTube + Facebook) that explains knowledge.
Topic: ${job.topic}
Format: ${lengthOf(job)}
${job.notes ? `Notes from the channel owner: ${job.notes}\n` : ""}${briefControls(job, "research")}
${field ? `--- Field research: Gemini searched the web for this video ---\n${field.slice(0, 16000)}\n--- end of the field research ---\nUse it as a source, not as the truth: where it disagrees with what you know, say which you trust and why.\n` : ""}${ownResearch(job)}Write a research brief in Vietnamese, plain text, no preamble:
1. The angle: the one question this video answers and why a viewer would care (a concrete everyday hook, not clickbait).
2. 6–12 key facts. For each: how certain it is and what kind of source supports it${field ? ' — "đã tra cứu" with the site when the field research found it, "nhớ lại" when it comes from you alone' : ""}. Mark anything disputed or uncertain. Never invent numbers, dates or quotes.${hasSourceRefs(job) ? " Each fact taken from the owner's material carries its source id in brackets, e.g. [S2]; when the article itself quotes someone (a club, a ministry, another paper), name that original too: [S2, dẫn The Athletic]." : ""}
3. Common misconceptions worth correcting.
4. One simple analogy or example that makes the core idea click.
5. What NOT to say: claims that would be misleading or unsafe.
6. What it looks like in real life: the 3–6 things this video will have to show. For each, what a person standing in front of it in Vietnam sees — its shape and size next to something familiar, its parts and where each sits, what it is made of and its usual colours, the place it is normally found and how it is held or used — and the one thing pictures of it usually get wrong. ${field ? 'Start from the field research\'s "NGOÀI ĐỜI TRÔNG RA SAO" and judge it: keep what holds, correct what you know to be wrong (mark each correction "Claude sửa: …" with the reason), and drop what does not fit this video. ' : ""}Plain description, no comparisons to other things; say "không chắc" for a detail you are not sure of.${drawnInCode(job) ? CUTAWAY : ""} The pictures are drawn from this section, so a wrong detail here becomes a wrong picture.`));
}

export function outlinePrompt(job: VideoJob, series: Series, previous: { episode: number; summary: string }[]): string {
  return withLanguage(job, `OUTLINE: You are the writers' room of an original Vietnamese AI-animated series.
--- Series bible ---
${bibleText(series)}
--- Previous episodes ---
${previous.length ? previous.map((p) => `Episode ${p.episode}: ${p.summary}`).join("\n") : "(none — this is episode 1)"}
--- This episode ---
Episode ${job.episode}. ${job.topic ? `The owner's idea for it: ${job.topic}` : "Continue the story naturally from the previous episode."}
Format: ${lengthOf(job)}
${job.notes ? `Notes from the owner: ${job.notes}\n` : ""}
Write the outline in Vietnamese, plain text, no preamble: a one-line logline; 4–8 beats (who is in each, what changes); the emotional turn; the hook that makes viewers want the next episode.
Keep every character consistent with the bible and with what already happened.
- ${SAFETY}`);
}

export function scriptPrompt(opts: {
  job: VideoJob;
  series?: Series;
  brief: string;
  previousScript?: Script;
  /** Extra section before the rules (the collab engine's reviewers' notes). */
  extra?: string;
}): string {
  const { job, series, brief } = opts;
  const speakers = series ? `"narrator" or exactly one of: ${series.characters.map((c) => JSON.stringify(c.name)).join(", ")}` : `always "narrator"`;
  const film = series ? undefined : styledOf(job);
  const visual = series
    ? `an English image prompt for this scene's single frame: setting, which characters (by name), their pose and expression, camera angle, lighting. Do not describe the characters' looks or the art style — those are added automatically.`
    : film
      ? `an English note (20–40 words) of what this scene's animation draws in the "${film.name}" style: what appears, how it arrives or moves, and any word or number drawn as part of the picture (quoted, in Vietnamese). The film is drawn in code — the shapes, lines, figures and diagrams of that style — so name only what such a style can draw, in line with the agreed visual direction; never filmed footage${photosOf(job) ? ", and a photograph only as the film's photograph rule says" : " or a photograph"}.`
      : `an English note (20–40 words) of what this scene's single picture shows: the subject and what it is doing, where, and the hour when the narration implies one. Only the content, something one real photograph can hold, with no readable text in it — the photographic look is the art director's job later.`;
  // Explainers label each scene by what its picture does: compare/process scenes can become HyperFrames diagrams.
  // A collab explainer made with clipScenes = "motion" also says how each scene is made and what ties its picture to the voice.
  const made = job as { engine?: string; clipScenes?: string; sceneGraphics?: string };
  const shotSchema = !series && made.engine === "collab" && made.clipScenes === "motion";
  const diagrams = made.sceneGraphics === "hyperframes";
  const kinds = series
    ? ""
    : `\n- kind: what the scene's picture does — "concept" (illustrate an idea), "compare" (two or more things side by side), "process" (a diagram, cause → effect, or steps), "example" (a real-world case or object), "motion" (something that must be seen moving to be understood). Use compare/process wherever the narration compares or lists steps.${
        shotSchema
          ? `
- shotType: how the scene is made — the choice that decides whether the video looks real and reads clearly:
  "video_ai": a generated clip of the scene's picture. For movement that is itself the point and that is simple: one thing moving one way (water boiling, steam or smoke rising, a wheel turning, a vehicle passing, light changing), or a slow camera over something still. The opening scene is usually one, so the first second moves. Not for a hand working a tool or a part (gripping, turning, pressing, opening, cutting, pouring), not for two or three actions in a row, not for the inside of a thing: generated clips warp exactly there.
  "still": one sharp photograph, cropped by the editor, with a pointer drawn on the part the narration names. For a real object, part or place the viewer has to see clearly, and for anything a hand does to it (show the state before or after, not the doing).
${diagrams ? `  "diagram": drawn by code as motion graphics. For what a camera cannot see or a photograph cannot hold: a mechanism inside a thing, a cause leading to an effect, a comparison of two things or two numbers, steps in order. Its kind is "compare" or "process".\n` : ""}  A video that is all clips looks generated and one that is all stills looks like slides: let each scene have the type its content calls for.
- triggerWord: the 1–4 words of this scene's lines, copied exactly, that name what the picture shows — the moment picture and voice have to meet. The thing is on screen when they are said, and a still's pointer appears with them.
- realityAnchor: {"truth": one Vietnamese sentence of what is physically true of the thing this scene shows — its real shape, parts, material, state — taken from the brief's section 6 or its facts, never a figure of speech (a scene whose line is an analogy anchors the real thing the analogy explains or the everyday object it uses, as that object really looks); "setting": where and under what light it is, in Vietnam}. The picture is drawn to the anchor, so "visual" must agree with it.
- callout: only on a "still" scene, and on most of them — {"what": the one part to point at, 2–8 Vietnamese words naming something the picture visibly shows, "kind": "ring" (an outline around it) | "arrow" (an arrow to a small part, or to one of several alike) | "loupe" (a round magnifier showing a detail too small to see at full frame), "label": at most 3 Vietnamese words written next to it — its name, or a number with its unit the line says; "" for none}. null when the whole picture is the point and nothing in it needs finding.`
          : film
            ? `
- triggerWord: the 1–4 words of this scene's lines, copied exactly, that name what the animation shows — the moment picture and voice have to meet: the builder times the drawing so that thing is on screen when they are said.
${BEAT_RULE}`
            : ""
      }`;
  const revision = opts.previousScript
    ? `\n--- Your previous draft (rewrite it; keep what works) ---\n${JSON.stringify(opts.previousScript)}\n--- Owner's revision requests (every one must be done) ---\n${job.feedback.map((f) => `- ${f}`).join("\n")}\n`
    : job.feedback.length
      ? `\n--- Owner's requests (every one must be done) ---\n${job.feedback.map((f) => `- ${f}`).join("\n")}\n`
      : "";
  const prompt = withLanguage(job, `VIDEO SCRIPT: Write the final script of one ${series ? `episode (episode ${job.episode}) of an original series` : "explainer video"} for a Vietnamese channel on YouTube and Facebook.
${series ? `--- Series bible ---\n${bibleText(series)}\n` : ""}--- ${series ? "Episode outline" : "Research brief"} ---
${brief}
${job.notes ? `--- Notes from the owner ---\n${job.notes}\n` : ""}${series ? "" : briefControls(job, "script")}${film ? filmSection(film, photosOf(job), viewerOf(job)?.photos) : ""}${revision}${opts.extra ? `\n${opts.extra}\n` : ""}
Rules:
- Length: ${lengthOf(job)}.
${langOf(job) === "en" ? `- Every spoken line, title, description, tags, thumbnailText and onScreenText in natural spoken English.${series ? ' "summary" is in Vietnamese.' : ""}` : `- Every spoken line, title, description, tags, thumbnailText, onScreenText and summary in natural spoken Vietnamese. Only "visual" is in English.`}
${series ? '- The first scene opens on the concrete question or conflict within 3 seconds — no greeting, no "xin chào các bạn".' : `${HOOK_RULE}\n${SPOKEN_RULES}\n${PLAIN_RULE}`}
- speaker: ${speakers}.${series ? "" : " Every claim must come from the research brief; say plainly when something is uncertain."}
${BREATH_RULE}
${langOf(job) === "vi" ? `${NUMBER_RULE}\n` : ""}${film ? `${ONE_BEAT_RULE}\n${DIRECTED_RULE}` : `${ONE_SUBJECT_RULE}${series ? "" : COMPARE_EXCEPTION}`}
- Each scene: 1–4 lines and one picture. visual: ${visual}${kinds}
${film ? `${filmTextRule(job)}\n${closeRules(job)}${viewerRuleText(job, "polish")}${lessonBlock(scriptLessonTexts(job), "script")}`.trimEnd() : `- onScreenText: a small one-line card at the top of the frame, at most 5 words (~28 characters) — a number with its unit or a short key phrase (e.g. "3 nguyên lý chính", "Chênh lệch 40%"), never a repeat of the whole line. Optional: "" on most scenes. A card on every scene looks like a template; give one only where seeing it written helps — a number, a term to remember, the main takeaway.`}
- title: at most 70 characters, honest — it must not promise what the video does not deliver.
- description: 2–4 sentences, then 3–5 hashtags on the last line.
- tags: 5–12 short tags. thumbnailText: at most 5 words, different from the title.
${series ? '- summary: 2–4 sentences of what happened in this episode, for continuity.\n' : `- music, in English: the mood and 2–3 instruments of an instrumental background bed, at most 20 words (e.g. "curious and light, soft piano, pizzicato strings, gentle pulse"). ${job.musicMood ? `The owner wants this music: "${job.musicMood}" — write exactly that, in English, adding only instruments if none are named.` : "Fit it to the topic and the audience."}\n`}- ${SAFETY}

Answer with exactly one \`\`\`json block and nothing else:
{"title": "...", "description": "...", "tags": ["..."], "thumbnailText": "...",${series ? ' "summary": "...",' : ' "music": "...",'} "scenes": [{"lines": [{"speaker": "narrator", "text": "..."}],${series ? "" : shotSchema ? ' "kind": "example", "shotType": "still", "triggerWord": "...", "realityAnchor": {"truth": "...", "setting": "..."}, "callout": {"what": "...", "kind": "ring", "label": "..."},' : film ? ` "kind": "concept", "triggerWord": "...",${hasSourceRefs(job) ? ' "source": ["S1"],' : ""}` : ' "kind": "concept",'} "visual": "...", "onScreenText": "..."}]}`);
  // A series has its own world (the bible); an explainer takes place where its viewers live.
  return series ? prompt : withSetting(job, prompt);
}

export function biblePrompt(input: { premise: string; genre: string; style?: string; voices: string[]; language?: Language }): string {
  const en = langOf(input) === "en";
  return `SERIES BIBLE: Create the bible of an original ${en ? "English" : "Vietnamese"} AI-animated series.
Premise from the owner: ${input.premise}
Genre: ${input.genre}
${input.style ? `Visual style wanted: ${input.style}\n` : ""}Available voices (name — gender): ${input.voices.join("; ")}

Rules:
- 2–5 main characters with ${en ? "names that fit the premise and are easy to say in English" : "Vietnamese names"}. "look" in English, precise and stable enough to draw the same person in every episode: age, face, hair, build, signature clothes and colours.
- personality in Vietnamese, one sentence. voice: one name from the list that fits the character's gender and age; give different characters different voices where possible.
- style in English: one art style for every frame (e.g. "2D anime, soft cel shading, warm muted palette"). Pick a style a still-image model draws consistently.
- title in ${en ? "English" : "Vietnamese"}, at most 40 characters.
- ${SAFETY}

Answer with exactly one \`\`\`json block:
{"title": "...", "style": "...", "narratorVoice": "...", "characters": [{"name": "...", "look": "...", "personality": "...", "voice": "..."}]}`;
}

function findBalancedObjects(text: string): { start: number; raw: string }[] {
  const out: { start: number; raw: string }[] = [];
  let i = 0;
  while (i < text.length) {
    const start = text.indexOf("{", i);
    if (start === -1) break;
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let j = start; j < text.length; j++) {
      const ch = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) {
            end = j;
            break;
          }
        }
      }
    }
    if (end !== -1) {
      out.push({ start, raw: text.slice(start, end + 1) });
      i = end + 1;
    } else {
      i = start + 1;
    }
  }
  return out;
}

/** The JSON value in a model's reply: scans fenced blocks last-to-first, then balanced {...} objects last-to-first. */
export function extractJson(text: string): unknown {
  let firstErr: unknown;
  const fences = [...text.matchAll(/```(?:json)?[ \t]*(?:\r?\n|(?=[{\[]))([\s\S]*?)```/gi)];
  for (let i = fences.length - 1; i >= 0; i--) {
    const raw = fences[i][1].trim();
    if (!raw) continue;
    try {
      return JSON.parse(raw);
    } catch (err) {
      firstErr ??= err;
    }
  }
  const objs = findBalancedObjects(text);
  for (let i = objs.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(objs[i].raw);
    } catch (err) {
      firstErr ??= err;
    }
  }
  if (firstErr) throw firstErr;
  throw new Error("the reply has no JSON");
}

const normTriggerWords = (t: string) =>
  t
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const matchesTriggerWord = (spoken: string, trigger: string): boolean => {
  const t = normTriggerWords(trigger);
  return Boolean(t) && ` ${normTriggerWords(spoken)} `.includes(` ${t} `);
};

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Validates and normalises a script; throws with a message the model can act on. */
const SHOT_TYPES: Record<string, ShotType> = { video_ai: "video_ai", video: "video_ai", clip: "video_ai", still: "still", anh_tinh: "still", diagram: "diagram", so_do: "diagram", so_do_remotion: "diagram" };
const shotTypeOf = (v: unknown): ShotType | undefined => (typeof v === "string" ? SHOT_TYPES[v.trim().toLowerCase().replace(/[\[\]]/g, "")] : undefined);

function calloutOf(c: any): Callout | undefined {
  const what = s(c?.what).slice(0, 80);
  if (!what) return undefined;
  const label = s(c?.label).split(/\s+/).filter(Boolean).slice(0, 4).join(" ").slice(0, 26);
  const kind = c?.kind === "arrow" || c?.kind === "loupe" ? c.kind : "ring";
  return { what, kind, ...(label ? { label } : {}) };
}

export const SHOT_TYPES_VI: Record<ShotType, string> = { video_ai: "Clip AI", still: "Ảnh tĩnh + chú thích", diagram: "Sơ đồ" };

export function parseScript(text: string, speakers?: string[]): Script {
  const o = extractJson(text) as any;
  const title = s(o?.title);
  if (!title) throw new Error('"title" is missing');
  if (!Array.isArray(o?.scenes) || !o.scenes.length) throw new Error('"scenes" must be a non-empty array');
  const allowed = speakers ? new Set(["narrator", ...speakers]) : undefined;
  const scenes: Scene[] = o.scenes.map((sc: any, i: number) => {
    const lines = (Array.isArray(sc?.lines) ? sc.lines : [])
      .map((l: any) => ({ speaker: s(l?.speaker) || "narrator", text: s(l?.text) }))
      .filter((l: { text: string }) => l.text);
    if (!lines.length) throw new Error(`scene ${i + 1} has no spoken lines`);
    for (const l of lines) {
      if (allowed && !allowed.has(l.speaker)) throw new Error(`scene ${i + 1}: unknown speaker "${l.speaker}" — use "narrator" or a character name from the bible`);
    }
    const visual = s(sc?.visual);
    if (!visual) throw new Error(`scene ${i + 1} has no "visual"`);
    let kind = typeof sc?.kind === "string" && sc.kind in SCENE_KINDS ? (sc.kind as SceneKind) : undefined;
    const shotType = shotTypeOf(sc?.shotType ?? sc?.shot_type);
    // A diagram is drawn from what it compares or steps through.
    if (shotType === "diagram" && kind !== "compare" && kind !== "process") kind = "process";
    const spoken = lines.map((l: { text: string }) => l.text).join(" ");
    const trigger = s(sc?.triggerWord ?? sc?.trigger_word).normalize("NFC").replace(/[.,!?;:…]+$/u, "");
    const anchor = sc?.realityAnchor ?? sc?.reality_anchor;
    const truth = s(anchor?.truth ?? anchor?.physical_truth).slice(0, 300);
    const setting = s(anchor?.setting ?? anchor?.setting_locale).slice(0, 200);
    const callout = shotType === "still" ? calloutOf(sc?.callout) : undefined;
    const beat = sc?.beat === "turn" || sc?.beat === "peak" ? (sc.beat as SceneBeat) : undefined;
    const source = [...new Set((Array.isArray(sc?.source) ? sc.source : typeof sc?.source === "string" ? [sc.source] : []).map(s).filter((x: string) => /^S[1-5]$/.test(x)))].slice(0, 2) as string[];
    return {
      lines,
      visual,
      onScreenText: s(sc?.onScreenText) || undefined,
      kind,
      ...(shotType ? { shotType } : {}),
      // Only words the narration really says can be waited for.
      ...(trigger && matchesTriggerWord(spoken, trigger) ? { triggerWord: trigger } : {}),
      ...(truth ? { realityAnchor: { truth, ...(setting ? { setting } : {}) } } : {}),
      ...(callout ? { callout } : {}),
      ...(beat ? { beat } : {}),
      ...(source.length ? { source } : {}),
    };
  });
  // Two silences at most, and none before the film has begun.
  let beats = 0;
  for (const [i, sc] of scenes.entries()) if (sc.beat && (i === 0 || ++beats > 2)) delete sc.beat;
  return {
    title: title.slice(0, 100), // YouTube's limit
    description: s(o.description).slice(0, 4900),
    tags: (Array.isArray(o.tags) ? o.tags : []).map(s).filter(Boolean).slice(0, 15),
    thumbnailText: s(o.thumbnailText) || title.slice(0, 30),
    summary: s(o.summary) || undefined,
    music: s(o.music).slice(0, 200) || undefined,
    scenes,
  };
}

export function parseBible(text: string): Pick<Series, "title" | "style" | "narratorVoice" | "characters"> {
  const o = extractJson(text) as any;
  const characters: Character[] = (Array.isArray(o?.characters) ? o.characters : [])
    .map((c: any) => ({ name: s(c?.name), look: s(c?.look), personality: s(c?.personality), voice: s(c?.voice) || undefined }))
    .filter((c: Character) => c.name && c.look);
  if (!characters.length) throw new Error("the bible has no characters with a name and a look");
  return { title: s(o.title), style: s(o.style), narratorVoice: s(o.narratorVoice) || undefined, characters };
}

export function spokenWords(script: Script): number {
  return script.scenes.reduce((n, sc) => n + sc.lines.reduce((m, l) => m + l.text.split(/\s+/).filter(Boolean).length, 0), 0);
}

/** Deterministic stand-ins for the mock providers, so the whole flow runs without any key. */
export const mockWriter = {
  research: (job: VideoJob) => `(mock) Góc nhìn: vì sao "${job.topic}" quan trọng.\n- Dữ kiện 1\n- Dữ kiện 2`,
  outline: (job: VideoJob) => `(mock) Tập ${job.episode}: nhân vật chính gặp một bí ẩn mới.`,
  script: (job: VideoJob, series?: Series): Script => {
    const who = series?.characters[0]?.name ?? "narrator";
    return {
      title: series ? `${series.title} — Tập ${job.episode}` : `Giải thích nhanh: ${job.topic}`.slice(0, 70),
      description: `Video thử nghiệm (mock) về ${job.topic || "câu chuyện"}.\n#thunghiem`,
      tags: ["thử nghiệm", "mock"],
      thumbnailText: "Bản thử",
      summary: series ? "Nhân vật chính tìm thấy manh mối đầu tiên." : undefined,
      scenes: [
        { lines: [{ speaker: "narrator", text: `Bạn có biết điều gì đứng sau ${job.topic || "câu chuyện này"} không?` }], visual: "a curious person looking at the night sky", onScreenText: "Câu hỏi", ...(series ? {} : { kind: "concept" as const }) },
        {
          lines: [{ speaker: who, text: "Đây là cảnh thứ hai, dùng để kiểm tra giọng đọc và phụ đề." }],
          visual: "a quiet library with warm light",
          ...(series ? {} : { kind: "compare" as const, onScreenText: "Nhanh hơn 60%" }),
        },
        { lines: [{ speaker: "narrator", text: "Và đây là cảnh cuối cùng của bản thử." }], visual: "sunrise over a city", ...(series ? {} : { kind: "example" as const }) },
      ],
    };
  },
  bible: (premise: string): Pick<Series, "title" | "style" | "narratorVoice" | "characters"> => ({
    title: "Phim thử nghiệm",
    style: "2D anime, soft cel shading, warm muted palette",
    characters: [
      { name: "Minh", look: "17-year-old boy, short black hair, round glasses, navy hoodie", personality: `Tò mò, liên quan tới: ${premise.slice(0, 60)}` },
      { name: "Lan", look: "17-year-old girl, long black ponytail, white shirt, red scarf", personality: "Bình tĩnh, giỏi suy luận" },
    ],
  }),
};
