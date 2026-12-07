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
- Mỗi lô: spec `../volReading/specs/dol/` (registry.json = dolId → slug/test), `vr_build` 0 cảnh báo, pw_mini, `vr_import.js dol`, ảnh bìa
  CC0/PD (`web/voldol/covers*.json`), audit + pw_admin, `--activate`, pw_grade 100%. Tag `dol-practice`.
- **Tiếp theo**: 60 bài còn lại (hết RT/FC 2025–2026) — OCG còn 16 (R2 P2 Dawn of the Robots → R7 P3 Want To Be Friends?), rồi PTP1 (11),
  IT (9), AT (24). Lấy `grep new web/triage.txt` trừ các dolId đã có trong `../volReading/specs/dol/registry.json`.
