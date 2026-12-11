# Nhập bài lẻ Reading từ DOL Tự học (tuhoc.dolenglish.vn)

Nguồn: https://tuhoc.dolenglish.vn/luyen-thi-ielts/ielts-reading-practice — 437 passage (30 trang × 15), thầy yêu cầu 2026-12-04
("tiếp tục seed thêm các bài reading …; các bài nào trùng với trên web thì không lấy thêm").

## Quy tắc (giống `../dolListening/README.md`)

- **Giải thích "Linearthinking" của DOL là nội dung TRẢ PHÍ** (lọt trong payload trang nhưng ẩn với người dùng miễn phí) → **không lấy**:
  `dol_fetch.js` bỏ mọi khoá `explanation*` / `locatedPassage` / `readingExplanationEditorDoc` trước khi ghi file. Giải thích tiếng Việt
  tự viết theo format của `../volReading` (dịch / vị trí / trích / phân tích → đáp án).
- Lấy phần miễn phí: bài đọc, câu hỏi, đáp án.
- **Bài đã có trên web thì bỏ** (so tên + so chữ bài đọc 8-gram với ngân hàng `../volReading/web/passages.json`, và so bộ câu hỏi).
- API tìm kiếm `api.dolenglish.vn/public/search-transform/api/filter` nay trả `HUMAN_CHECK_REQUIRED` (Cloudflare Turnstile) —
  **không vượt**. Danh sách lấy từ trang danh sách công khai (SSR `?page=N`, `__NEXT_DATA__` → `encryptedData` = JSON urlencode).

## Công cụ (cwd = backend/scripts/dolReading; `web/` không commit)

1. `node dol_list.js` → `web/dol_items.json` (id, tên).
2. `node dol_meta.js` → `web/meta.json` (resourceId kiểu `CAM16_R1_P3` / `RT2025_R5_P1`, url DO_TEST / VIEW_SOLUTION).
3. `node dol_titlecmp.js [-v]` — tên DOL vs tên ngân hàng.
4. `node dol_fetch.js [--all|--only ids]` → `web/dol/<id>.json` (mặc định chỉ các bài không trùng tên).
5. Chống trùng theo chữ, rồi dựng spec trong `../volReading/specs/dol/` và đi tiếp quy trình `../volReading/README.md` bước 4–7
   (vr_build → pw_mini → vr_import → ảnh bìa → audit/pw_admin → `--activate` → pw_grade).

### Chống trùng — 2026-12-04
437 dòng danh sách = 404 bài riêng (CAM 150, AT 65, PTP 50, RT/FC 2025–2026 89, OCG 21, TRIE 18, IT 11). 225 trùng tên ngân hàng → bỏ.
Tải 143 bài khác tên → `dol_dedupe.js` (8-gram chữ + tỉ lệ tên riêng/số chung, vì **"CAM Inspired" là bản DOL viết lại đề Cambridge:
0 cụm 8 từ chung nhưng cùng chuyện**): 20 dup-bank, 9 related-bank (bản khác của bài đã có), 2 rewrite-bank → bỏ hết; 17 CAM Inspired
(Cam 10/11/13/14/20 đã có Quýt → bỏ; Cam 9 → chưa lấy, quy tắc Cam < 10). **Còn 95 bài mới** (`web/triage.txt`, dòng "new" không phải CAM).

### Bộ chuyển `dol2spec.js` — bẫy đã gặp
- Ô trống: `blank` / `editable-blank-void` (blankId nằm ở con). Đáp án ghép theo `key` của ô (`blanks[]`, `sentences[].blanks`,
  `nodeBlanks[].blanks.blankIndex`), KHÔNG theo `blankId` trên đáp án — Seaweeds lưu đồ bị DOL tráo blankId (seameal ↔ cough mixtures).
- Dạng: TFN/YNN, SINGLE/MULTIPLE_ANSWER, MATCHING_HEADING (DOL bỏ heading ví dụ → đánh số lại danh sách hiển thị), MATCHING_PARAGRAPH,
  MATCHING_FEATURE_NAME, MATCHING_ENDING, SHORT_ANSWER, *COMPLETION* (note/table/summary có word bank), SENTENCE_COMPLETE,
  FLOWCHART_ANSWER, DIAGRAM_LABEL_COMPLETION (ảnh sơ đồ của DOL không dùng — gõ các câu kèm theo thành ghi chú).
- Luôn sửa tay sau khi sinh: chỉ dẫn (thêm "boxes a–b", gạch nối → –), "in line N" (màn hình không có số dòng), tiêu đề con `## `,
  biến thể đáp án không nguyên văn → `free`.

## Log
- **Lô 1 — 2026-12-04 (bật)**: The Sense of Flavour (RT2026Q4 R1 P1), Rewilding (RT2026Q4 R4 P3), Seaweeds of New Zealand (RT2026Q3 R4 P2),
  Fungi: new sustainable alternatives (FC2026Q3 R1 P1), The Changing Face of Farming in the Canterbury Region of New Zealand (FC2026Q4 R1 P2).
  Sửa: Flavour Q10 nhận "seasonings / spices" (chữ trong bài là "new seasonings"); Rewilding đoạn 3 bỏ mảnh câu hỏng "although never on a range",
  Q31 "line 49" → "fifth paragraph", tiêu đề viết thường; Seaweeds key 22/23 (xem trên).
- **Lô 2 — 2026-12-04 (bật)**: Space clean-up (RT2025 R5 P3), Sleeping on the Job (RT2025 R20 P1), Manage Your Energy, Not Your Time
  (FC2026Q3 R1 P3), James Hargreaves and the Spinning Jenny (FC2026Q3 R2 P1), Building a New Future (FC2026Q3 R4 P1).
  Sửa: Sleeping Q2 DOL "NOT GIVEN" → nhận "FALSE / NOT GIVEN" (Kennedy: tối thiểu 10 phút; Lack: 5 phút "very few benefits").
- **Lô 3 — 2026-12-04 (bật)**: A great leap forward (FC2026Q3 R1 P2), Keeping an eye on shoppers (FC2026Q3 R2 P2),
  Mark Strizic: A career of an Australian photographer (RT2026Q3 R1 P3), Sign, baby, sign! (RT2026Q4 R5 P3 — 699 chữ, đủ 8 đoạn A–H,
  không bị cắt), War of the Plants (RT2026Q2 R1 P2). Key DOL khớp bài cả 67 câu. Sửa: Great leap Q14 nhận thêm "40 millimeters / 40mm"
  (`free`); War of the Plants thêm dòng chú thích "* herbicides" (đoạn E có dấu * mà DOL thiếu); danh sách có "NB any letter more than once"
  → `reuse: true`; thêm tiêu đề danh sách (List of Technologies / People / Dates). pw_mini bị timeout mạng lần đầu, vr_import lần đầu
  ECONNRESET (không ghi gì) → chạy lại là được. Ảnh bìa `web/voldol/covers3.json`.
- **Lô 4 — 2026-12-07 (bật)**: Proto-writing (FC2025Q2 R6 P3 — DOL chỉ có 13 câu 27–39, không tìm được bản gốc có câu 40 → giữ 39),
  Is it a farm or a forest? (FC2025Q2 R7 P1), The science of sleep (FC2025Q2 R7 P2 — DOL đánh 14–27, 14 câu ở P2 → giữ),
  History of the Globe Theatre (RT2025 R18 P1), Saturn Spectacular (RT2025 R19 P2). Key DOL khớp bài cả 66 câu, trừ Saturn Q26: bỏ đáp án
  thay thế "giant planets" (bài: giant planets *form*; câu hỏi: the way __ *function* = weather systems *work*). Sửa: Proto-writing chỉ dẫn
  Q27–33 bị DOL cắt cụt → viết lại (A pictographic / B knot / C notch / D other mnemonics, NB reuse), tiêu đề con `## `; Sleep tiêu đề con
  `## ` + bảng giờ ngủ các loài thành bảng thật (**vr_build.js nay nhận khối dòng `| a | b |` = bảng trong bài đọc**, dòng đầu = tiêu đề
  cột, viền inline vì frontend không có CSS bảng trong bài); biến thể (paralyzed, twenty minutes, tiring-house, forty years) → `free`;
  chỉ dẫn "boxes a–b", List of Methods / People. Ảnh bìa `web/voldol/covers4.json` (sleep: query "sleeping child…", bản đầu toàn ảnh xấu).
  pw_grade sau `--activate` phải chạy lại `dump_passages.js` trước (không thì 0/0).
- **2026-12-07 thầy: mỗi phiên 15 bài.**
- **Lô 5 — 2026-12-07 (bật, 15 bài)**: RT2025 Chocolate for the Masses (R28 P3), The Power of Music (R29 P2), Sleep Paralysis (R4 P2),
  Maori Fish Hooks (R40 P2 — chưa có trên web: bản mini-ielts 1497 từng bị loại vì key sai), Father of Modern Management (R42 P1),
  Dogme 95 (R5 P1), The Story of the Saxophone (R5 P2); RT2026 Let's All Be Friends (Q2 R4 P3), Public Libraries (Q3 R5 P1 — DOL list ghi
  "The History of…"), The Plan to Bring an Asteroid to Earth (Q4 R1 P2), What Are the 1,000 Foods… (Q4 R1 P3); OCG The Dover Bronze Age
  Boat, The Changing Role of Airports, Is Photography Art?, The Flavor of Pleasure (OCG R1 P1–P3, R2 P1). 4 bài < 700 chữ đều đọc hết:
  đủ mở–thân–kết, không bị cắt. Key DOL khớp bài (199 câu); chỉ bỏ biến thể sai/cụt và nhận thêm biến thể đúng: Airports Q19 "security p"
  (cụt) bỏ, Q23 "climate" đứng một mình bỏ; Flavor Q1 "smell", Q4 "internal smells" bỏ; Dover Q13 "cost time" bỏ; nhận thêm Maori Q19
  "B / A" (đoạn A cũng liệt kê vật liệu), Libraries Q10 "sizes", Friends Q30 "right mix", Foods Q39 "travels". Drucker: key đối chiếu
  ieltsmaterial.com (headings + 11–14 khớp, Q7–8 NG như DOL); đoạn B bỏ "BB."; "decentralization fad" không được giới thiệu — bản gốc
  cũng vậy. Sửa bài: Chocolate tách lại đoạn (milk chocolate / Lindt / Hershey); Maori đoạn F bỏ câu lặp (chú thích ảnh "(105 mm length)…");
  Photography footnote "* daguerreotype:", Q29 bỏ "second line"; sapo "# " cho Friends + Asteroid. Flavor bảng Q6–9: DOL để ô trống ở dòng
  tiêu đề → dựng lại; **pw_mini kiểm thứ tự badge theo hàng** → mỗi giác quan một DÒNG (dựng theo cột thì ra 6→8→9→7). Ảnh bìa
  `web/voldol/covers5.json` (Management/Chocolate/Dover phải tìm lại: lần đầu ra ảnh chính trị gia / kẹo có nhãn / hình vẽ).
- **Lô 6 — 2026-12-07 (bật, 15 bài OCG)**: Dawn of the Robots (R2 P2), It's Your Choice! – Or Is It Really? (R2 P3), Secrets of the Swarm,
  High Speed, High Rise, When Conversations Flow (R3), South Pole Adventurer, The Rise of Agribots, Homer's Literary Legacy (R4),
  Trees in Trouble, Whale Strandings, Science in Space (R5), Why Are Finland's Schools Successful?, The Magic of Kefir, The Swiffer (R6),
  The Hidden Histories of Exploration Exhibition (R7 P1). Key DOL khớp bài cả 203 câu; chỉ bỏ Conversations Q33 "activities" (bài: phối hợp
  "their behavior"; "activities" là hoạt động có sự phối hợp) và nhận thêm Choice Q34 "door". Sửa: 2 sơ đồ (High Rise Q19–22, Whale
  Q18–21) → ghi chú có tiêu đề; Trees + Swiffer phần "Glossary:" bị dính vào đoạn cuối → dòng chú giải `* …`; Homer có dấu * mà DOL
  thiếu chú giải → thêm 6 dòng; Swiffer ghi chú Q35–39 dàn lại (DOL dồn 3 ý Lehrer vào một dòng); Hidden Histories đoạn C thiếu ":";
  tên viết hoa đúng, chỉ dẫn chuẩn đề + tiêu đề danh sách. Ảnh bìa `web/voldol/covers6.json`.
- **Lô 7 — 2026-12-07 (bật, 15 bài)**: OCG Want to Be Friends? (R7 P3); PTP1 Reading the Screen (R1 P2), Tackling Obesity in the Western
  World, Wheel of Fortune, Nurturing Talent within the Family (R2), Indoor Pollution, Robots, Saving Language (R3), The Great Australian
  Fence, It's Eco-logical, Striking the Right Note (R4), Twist in the Tale (R5 P1, 14 câu); IT Walking with Dinosaurs, The Robots Are Coming
  (R1), Our Vanishing Night (R2 P1). **PTP1: P2 có 14 câu (14–27) nên P3 đánh lại 28–40 như sách** (spec `start: 28`; DOL đánh 27–39).
  Key DOL khớp bài (199 câu); bỏ Nurturing Q28 "intelligence" (cách tiếp cận là IQ tests), Robots Q27 "small pressure pads" (bài: tiny →
  nhận "pressure pads"). Sửa: Saving Language DOL dồn thành 2 khối → tách 12 đoạn; Fence thêm chú giải "* cull"; Dinosaurs sơ đồ Q7–9 →
  ghi chú, sapo "# "; Obesity chỉ dẫn "seven paragraphs A–H" → eight; Reading the Screen tên "sCreen"; Friends dấu nháy lệch. Ảnh bìa
  `web/voldol/covers7.json` (Reading the Screen + Saving Language tìm lại: bé dùng máy tính / biển song ngữ xứ Wales).
- **Lô 8 — 2026-12-07 (bật, 15 bài)**: AT3 The Forgotten Forest, Accidental Scientists, Otters, High Speed Photography, Antarctica – In
  from the Cold?; AT4 Ancient Chinese Chariots, Stealth Forces in Weight Loss, T-Rex: Hunter or Scavenger?, Honey Bees in Trouble; IT Is There
  a Psychologist in the Building? (R2 P2), Seed Vault Guards Resources for the Future, What Cookbooks Really Teach Us, Is There More to Video
  Games than People Realize? (R3), Is It Time to Halt the Rising Tide of Plastic Packaging?, The Growth of Intelligence (R4). 201 câu.
  **Key DOL sai, đã sửa**: Antarctica Q25 C → B (gió thổi băng mới đi, nước "increasingly salty"); T-Rex Q1 TRUE → FALSE ("it probably
  wasn't a duckbilled dinosaur"). Thêm đáp án: Chariots Q21 "cone", HSP Q31 "time interval". Sửa: Forgotten Forest + Seed Vault sơ đồ/flow-chart
  → ghi chú (dol2spec nhận FLOW_CHART_COMPLEX); Psychologist câu 26 chỗ trống sai vị trí + dấu nháy; Plastic "Dick Scarle" → Searle;
  Cookbooks "Becton" → Beeton; Stealth chỉ dẫn ONE WORD AND/OR A NUMBER ("adenovirus 36"). Ảnh bìa `web/voldol/covers8.json`.
- **Lô 9 — 2026-12-07 (bật, 15 bài, lô cuối)**: AT4 Ants Could Teach Ants, Global Warming in New Zealand, The History of Pencil; AT5 The
  Extraordinary Watkin Tench, Theory or Practice?, The “Extinct” Grass in Britain, What Do Babies Know?, The Connection Between Culture and
  Thought, Eco-Resort Management Practices, The Tyranny of Choice, Implication of False Belief Experiments, What Is Meaning?; AT6 The Concept
  of Childhood in Western Countries, The Innovation of Grocery Stores, The Study of Chimpanzee Culture (P2 14 câu, 14–27). 200 câu.
  **Key DOL sai, đã sửa**: Global Warming NZ Q37 NOT GIVEN → NO (nông dân "adjust the breeds", nhà nông học "tackle the problems").
  Thêm đáp án: Grocery Q10 "consumers". Sửa: False Belief bỏ đoạn I (chép trùng đoạn H); NZ tách đoạn để NIWA đúng "sixth paragraph";
  Extinct Grass câu 9 diễn đạt lại ("a mere variety of soft brome"); Ants gạch nối " -x". Ảnh bìa `web/voldol/covers9.json`
  (Extinct Grass, Childhood, What Is Meaning? tìm lại: cỏ dại kết hạt / trẻ em trong xưởng dệt (Lewis Hine) / từ điển Chambers 1902).
- Mỗi lô: spec `../volReading/specs/dol/` (registry.json = dolId → slug/test), `vr_build` 0 cảnh báo, pw_mini, `vr_import.js dol`, ảnh bìa
  CC0/PD (`web/voldol/covers*.json`), audit + pw_admin, `--activate`, pw_grade 100%. Tag `dol-practice`.
- **XONG 2026-12-07**: hết bài DOL mới (lô 1–9, 95 bài, tests 1–95). Còn lại trong `web/triage.txt` chỉ là CAM (Cam 9 chưa lấy theo quy tắc
  Cam < 10; Cam 10/11/13/14/20 đã có Quýt) và các bài dup/related/rewrite — bỏ. Nếu DOL thêm bài mới: chạy lại dol_meta + dol_dedupe.
- **Quét lại 2026-12-11** (thầy: "seed tiếp lô mới, mỗi lô 15 bài xong thì debug lại và push"): `dol_list` ra 34 id chưa từng thấy (DOL đổi
  thứ tự trang, phân trang xô lệch: 1 bài lặp 2 lần) → **gộp danh sách cũ + mới** (`web/dol_items.prev.json` = bản cũ) rồi dol_meta →
  dump_reading (715 bài) → dol_titlecmp → dol_fetch (72 bài mới tải) → dol_dedupe (`web/triage_v2.txt`). Ngoài 33 bài mới lên DOL, có cả
  loạt PTP2/PTP3/AT hôm 04/12 bị coi là "trùng tên ngân hàng" mà nay ngân hàng không có tên nào khớp (so 5-gram với cả 715 bài: tối đa
  0.007, trừ "Learning lessons from the past" 0.126 ~ "Drawing Lessons from History" → kiểm tay trước khi lấy). **Còn 66 bài mới
  (không tính CAM)** → lô 10–14. Danh sách id từng lô: `web/batch<N>.txt`.
- **Lô 10 — 2026-12-11 (bật, 15 bài)**: RT2026 The unsung sense (Q2 R2 P1), Decision Fatigue (Q2 R4 P2), The Slow Food Organization
  (Q3 R3 P1), Walking and shoes in eighteenth-century London (Q3 R3 P2); FC2026 The search for extra-terrestrial life (Q3 R4 P3),
  Creating artificial reefs (Q4 R1 P1), The Robbers Cave Study (Q4 R2 P3), What is social history? (Q4 R3 P3), The Long Road to
  Artificial Intelligence (Q4 R4 P3); IT Endangered languages (R1 P3), Nature on display in American zoos, America's oldest art? (R5),
  Communicating in Colour, The Pursuit of Happiness, The Deep Sea (R6). Tests 96–110, 203 câu. Key DOL khớp bài cả 203 câu; chỉ nhận
  thêm biến thể: Walking Q23 "comfort" ("improved fit and comfort"), Robbers Q37 "common goals", Unsung Q6 "95 per cent"; bỏ biến thể
  sai/chung chung: Reefs Q10 "sea floor / sea bottom" (bài: "destroying seagrass beds"), Colour Q3 "forest / a forest" + bản 4 chữ.
  **Bảng DOL `hasColumnHeading: false` → dol2spec lấy hàng đầu làm tiêu đề**: Slow Food Q7–9 (thêm ô đầu trống, bỏ cột "Cost" rỗng),
  Zoos Q8–13 (hàng "Up to 1940" thành dữ liệu, tiêu đề Period / Developments) — gặp lại thì sửa tay. Sửa bài: Reefs đoạn 3 bỏ mảnh câu
  hỏng "Strong currents, for example,"; Endangered languages thêm chú giải "* creole" (có dấu * mà DOL thiếu); America's oldest art bỏ
  gạch nối có dấu cách ("palaeo – anthropologists"). Chỉ dẫn chuẩn đề (boxes, –, NB reuse thật, ONE WORD ONLY). vr_build 0 cảnh báo,
  pw_mini 15/15, audit 0 (3 cảnh báo cũ của Mindset), pw_admin 15/15, rd_deep_audit 0 ở lô này, pw_grade 15/15 100%. Ảnh bìa
  `web/voldol/covers10.json` (Slow Food, Endangered languages, America's oldest art, social history tìm lại: trại gà tây / trang
  từ điển cổ / tranh đá Brazil / gia đình lao động — Lewis Hine-era). **Lời giải thích**: kết luận phải là "→ <một biến thể key>"
  (không thêm "(E)", không "a / b"); trích dẫn không lồng “ ” bên trong — vr_build cắt ở dấu ” đầu tiên.
- **Lô 11 — 2026-12-11 (bật, 15 bài)**: AT Motivating Drives (AT4 R6 P3), What the Managers Really Do? (AT5 R1 P1), Are Artists Liars?
  (R2 P2), Radiocarbon Dating – The Profile of Nancy Athfield (R3 P1), The Future of the World's Languages (R5 P3), Can Hurricanes be
  Moderated or Diverted? (AT6 R1 P3), Quantitative Research in Education (R2 P3, 28–40), Timekeeper: Invention of Marine Chronometer
  (R3 P1, 1–14), The Evolutionary Mystery: Crocodile Survives (R3 P2, 15–27), Morse Code (AT3 R5 P1); PTP1 In Praise of Amateurs (R1 P1),
  The Revolutionary Bridges of Robert Maillart (R1 P3), Fun for the Masses (R5 P2, 15–27), The Art of Healing (R5 P3, 28–40); PTP2
  Snow-makers (R1 P1). Tests 111–125, 200 câu. Key DOL khớp bài; biến thể không nguyên văn để trong `free` (thunderstorms, a sextant,
  4 months, cooperation / conservation program, second century BC). **Đánh số PTP/AT**: passage có 14 câu đẩy passage sau → sửa số
  (start, __Qn__, boxes, key) — kiểm tay sau script. Sửa đề: Crocodile bỏ câu 26 "??" thừa; Languages bỏ "education" lặp trong word
  bank; heading list bỏ heading ví dụ DOL để lại (Fun iii; Snow-makers A, B) và đánh lại key; sơ đồ (DOL dùng ảnh) → notes có tiêu đề
  (Maillart "Two types of arch bridge", Snow-makers "How the snow gun works") + bỏ "(see diagram)" trong bài. Sửa bài: Artists đoạn E
  nối lại câu "…bring him victory. But the evidence revealed…"; Amateurs bỏ dấu chấm lạc; Motivating Drives 4 tiêu đề phụ "The Drive to …".
  vr_build 0 cảnh báo, pw_mini 15/15, audit 0 (3 cảnh báo cũ Mindset), pw_admin 15/15, pw_grade 15/15 100%, rd_deep_audit 0 ở lô này.
  Ảnh bìa `web/voldol/covers11.json` (Motivating Drives = công nhân nhà máy 1940s CC0, Maillart = bản vẽ cầu vòm Spittelbrücke).
- **Lô 12 — 2026-12-11 (bật, 15 bài)**: PTP2 Why are so few tigers man-eaters? (R1 P2), Keep taking the tablets (R1 P3), There Has Always
  Been a Sense in Which America and Europe Owned Film (R2 P2), A song on the brain, Worldly Wealth (14–27), Space: The Final Archaeological
  Frontier (28–40) (R3), Green virtues of green sand (1–14), Natural Choice: Coffee and Chocolate (15–27), Painters of Time (28–40) (R4),
  Sustainable Architecture – Lessons from the Ant, Inside the Mind of the Consumer, The Accidental Rainforest (R5), Astronaut Ice Cream,
  Anyone?, The Wild Side of Town (14–27), Running on Empty (28–40) (R6). Tests 126–140, 200 câu. Key DOL khớp bài cả 200 câu; bỏ biến thể
  Worldly Q20 "farmland" ("the use of land for ___"); `free`: "the …" của Ant Q6–10, Wild Side "eighty-one". **renum.py từng dịch cả
  số đáp án của `multi(a, n, …)`** (Space ra Q41) → đã sửa script; vẫn kiểm tay. Notes DOL dồn một dòng → dựng lại (Film: summary có
  `<strong>`/`<br>`, tiêu đề "Asian cinema"; Ice Cream notes 1–5 gạch đầu dòng); flow-chart "Untitled" → đặt tiêu đề (Space, Painters);
  sơ đồ máy sấy thăng hoa (Ice Cream 6–9) → notes "A simplified freeze-drying machine". Sửa bài: Tigers tách "Note: Ethology = …" thành
  chú giải "* ethology"; DOL mất dấu gạch quanh mệnh đề chèn (Song A, Worldly Calder, Ant ×4) → thêm "–"; Space "probe, Surveyor 3,";
  Consumer "brain’s", "Marketing"; Green sand "sand, but". NB reuse thật ở Coffee 20–23; tiêu đề danh sách (List of People/Opinions).
  vr_build 0 cảnh báo, pw_mini 15/15, audit 0 (3 cảnh báo cũ Mindset), pw_admin 15/15, pw_grade 15/15 100%, rd_deep_audit 0 ở lô này.
  Ảnh bìa `web/voldol/covers12.json` (CC0/PD; Consumer = xe đẩy siêu thị vì không có ảnh fMRI tự do).
- **Lô 13 — 2026-12-11 (bật, 15 bài)**: PTP3 Reducing Electricity Consumption on the Isle of Eigg, Change in Business Organisations,
  The Creation of Lasting Memories (R1), Sport Science in Australia, An Assessment of Micro-wind Turbines, Pottery Production in Ancient
  Akrotiri (R2), The Rufous Hare-Wallaby, Measures to Combat Infectious Disease in Tsarist Russia, Recovering a Damaged Reputation (R3),
  Geoff Brash (664 chữ — đủ bài), Early Occupations around the River Thames, Video Game Research (R4), The Economic Importance of Coral
  Reefs, Acquiring the Principles of Mathematics and Science (R5), Trends in the Indian Fashion and Textile Industries (R6 P1). Tests
  141–155, 200 câu; PTP3 mọi round 13/13/14 → không cần đánh số lại. **Bỏ PTP3 R5 P3 "Learning lessons from the past"**: cùng đoạn mở
  đầu sách Collapse (Jared Diamond) với bài ngân hàng "Drawing Lessons from History" (bản viết lại) → trùng. Key DOL khớp bài cả 200
  câu; bỏ biến thể vượt số chữ (Eigg Q1 "about a hundred", Wallaby Q5 "extinct in the wild"), bỏ biến thể lặp (Brash Q6). Sửa đề:
  2 summary có chỉ dẫn sai dạng ("Complete each sentence…") → "Complete the summary using the list of words"; Business "(Questions
  6-10)" → 19–23; Thames 24–26 thêm NO MORE THAN TWO WORDS; notes dồn dòng → tách (Coral Reefs, Brash, Indian fashion theo thập kỷ).
  Sửa bài: **ký tự soft hyphen U+00AD** (Sport Science "side­line", Micro-wind, Pottery — xoá; bài cũ twist-in-the-tale còn 1, vô hại);
  Eigg tách tiêu đề mục thành "## …"; Memories bỏ số "1." … "10." đầu đoạn; Indian fashion chú thích [1][2][3] → "*"; Business
  "which, Goodman (1995) maintains,". pw_mini lần đầu 13/15 do máy bận (phiên khác chạy e2e) → chạy lại 15/15. audit 0 (3 cũ Mindset),
  pw_admin 15/15, pw_grade 15/15 100%, rd_deep_audit 0 ở lô này. Ảnh bìa `web/voldol/covers13.json` (Eigg = pin mặt trời trên mái vì
  Commons không có ảnh Eigg tự do; Reputation = sông băng).
- **Lô 14 — 2026-12-11 (bật, 4 bài — lô cuối)**: PTP3 Sustainable Growth at Didcot (R6 P2), The Construction of Roads and Bridges,
  Neanderthals and Modern Humans, The Future of Fish (R7). Tests 156–159, 53 câu; đánh số mặc định đúng. Key DOL khớp bài cả 53 câu
  (Neanderthals Q23 = E — đối chiếu thêm các bộ key ngoài, đều E). Sửa đề: Didcot tiêu đề rút gọn + sapo "# The outline of a report…",
  "List of Statements"; Roads sơ đồ mặt đường (ảnh DOL) → notes "Flexible pavement", bảng cầu thêm `<br>`/"–", Q2 thêm "5 cm"…;
  Neanderthals "List of Species", Q24 biến thể đầu có soft hyphen → bỏ; Fish "mean by the question", chỉ dẫn MC/summary chuẩn. Sửa bài:
  chú thích [1][2][3] (Neanderthals), "greenfield" (Didcot), "NOTE: Species reintroduction" (Fish) → kiểu "*"; Roads "## Roads"/
  "## Bridges"; Fish "on their own – other". vr_build 0 cảnh báo, pw_mini 4/4, audit 0 (3 cũ Mindset), pw_admin 4/4, pw_grade 4/4 100%,
  rd_deep_audit 0 ở lô này. Ảnh bìa `web/voldol/covers14.json` (Didcot = khu nhà mới nhìn từ trên cao, Commons không có ảnh Didcot tự do).
- **XONG (2026-12-11)**: hết bài DOL Reading mới không thuộc CAM. Phần còn lại trong triage_v2 là CAM (đã có từ Quýt 10–21), bài trùng
  ngân hàng, và PTP3 R5 P3 (bỏ vì trùng). Lần sau: quét lại tuhoc.dolenglish.vn để tìm bài mới rồi chạy cùng quy trình.
