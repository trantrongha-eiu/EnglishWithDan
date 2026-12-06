# Seed Reading từ bộ "VOL 1–9 ORIGINAL EXAMS" (đề lẻ + đề full "Vol V - Test T")

Thầy 2026-10-16: Listening Vol 1–6 xong → seed Reading các đề lẻ và gộp thành đề full của từng vol, bắt đầu Vol 1. Cùng quy tắc
với Listening (`../volListening/README.md`): bài đã có trong ngân hàng thì **dùng lại**, không seed trùng; mỗi lần 1 vol, xong thì
dừng và báo cáo; chỗ cần quyết thì hỏi thầy. Đề full: tên "Vol V - Test T", seriesName "Vol V", testNumber T (trang Reading tự
gom thành nhóm "Vol V").

## Quy trình 1 vol (cwd = backend/scripts/volReading; `web/` bị gitignore)

1. `py render.py <V> [dpi=150]` → `web/vol<V>/pages/t<T>_p<k>.png` (PDF Vol 1 là ảnh scan, không có text layer).
   `ocr.ps1` = OCR có sẵn của Windows (Windows.Media.Ocr, không cần cài gì) → chạy cho mọi trang:
   `foreach ($f in Get-ChildItem web\vol<V>\pages\*.png) { powershell -ExecutionPolicy Bypass -File ocr.ps1 $f.FullName "web\vol<V>\ocr\$($f.BaseName).txt" }`
   (mỗi dòng "x y w h<TAB>chữ"; OCR rất sạch, chỉ hay đọc "lo" thành "b", chữ cái đoạn đứng riêng một dòng thì mất).
2. Gõ trang KEY READING (trang cuối, có cả tên 3 bài) vào `web/vol<V>/keys.json` → `node split.js <V>` tách OCR thành từng bài
   (`text/t<T>p<P>.txt` = bài + "=== QUESTIONS ===" + câu hỏi; `paras/…` = bài đã nối thành đoạn).
3. Chống trùng: `node dump_reading.js` (dump ngân hàng → `web/passages.json`, `web/tests.json`) → `node dedupe.js <V>`
   (key + tên) → với bài nghi trùng: `node compare.js <V> <T> <P> <id>` (6-gram bài đọc 2 chiều; 75–97% = cùng bài, phần hụt
   là nhiễu OCR) + `node qcheck.js <V> <T> <P> <id> [offset]` (từng câu hỏi / lựa chọn có trên trang PDF không + so key).
   **So cả bộ câu hỏi**: Vol hay giữ bài đọc nhưng đổi/đảo câu hỏi mà vẫn giữ key cũ.
4. Bài mới: `specs/vol<V>/t<T>p<P>.txt` (bài đọc, đoạn cách dòng trống; "A " đầu đoạn = chữ cái đoạn in đậm; dòng đầu "# …" =
   sapo in nghiêng) + `specs/vol<V>/t<T>p<P>.js` (helpers `tfng/ynng/mc/multi/headings/matching/endings/notes/summary/table/short`
   trong `vr_build.js`, `key`, `expl: {n: [dịch, vị trí, trích “…”, phân tích … → đáp án]}`, ghi chú sửa lỗi nguồn ở đầu file).
   Công cụ: `mkpara.js` (dọn file paras, thêm chữ cái đoạn), `relet.js` (nối lại đoạn theo chữ cái), `wdiff.js <ocr> mini:<id>|bank:<id>`
   (diff theo từ với bản cào mini-ielts `../miniIelts/web/mini/x_<id>.json` hoặc bản ngân hàng — để sửa lỗi OCR).
   `node vr_build.js specs/vol<V>/*.js` → `web/vol<V>/draft/…` + kiểm: số câu liền mạch, key hợp lệ, đáp án điền từ có nguyên văn
   trong bài + đúng giới hạn số từ (`free: [...]` = biến thể hợp lệ không nguyên văn), trích dẫn có trong bài, "→ X" khớp key.
   Bài cũ đánh số sai ô (vd. Passage 1 dùng làm Passage 2): `node copy_renum.js <V> <T> <P> <idSuffix> "<tên> (Vol V)"` (bản sao
   đánh số lại — đáp án chấm theo số câu trên cả đề nên không ghép được bài trùng số câu).
5. `MINI_DATA=../volReading/web/vol<V>/batch.json node pw_mini.js` (cwd `../miniIelts`; batch = mảng các draft) → render qua frontend
   thật, phải N/N → `node vr_import.js <V> [--apply]` (thêm ẩn; chặn trùng tên / trùng chữ ≥15% trừ `SAME_TEXT_OK`).
6. Ảnh bìa (cwd `../miniIelts`): thêm từ khoá vào `cover_queries.json` → `node dump_passages.js` → `node cover_candidates.js "<regex tên>"`
   → `node cover_sheet.js 0 5` … (xem bằng mắt) → `node cover_pick.js 0=c …` → lọc `../data/passageCovers.json` theo id vừa nhập
   thành `web/vol<V>/covers.json` → `node ../setThumbnail.js reading --batch ../volReading/web/vol<V>/covers.json --apply` (R2).
7. Kiểm trước khi bật: `node ../_audit_reading_warnings.js out.json` (**tham số là file ĐẦU RA** — đừng truyền passages.json) →
   `node dump_passages.js` → `node pw_admin.js "<regex>"` → `node vr_import.js <V> --activate [--apply]` → `node pw_grade.js "<regex>"`
   (100% mỗi bài, không lưu gì).
8. Đề full: `specs/vol<V>/tests.js` (T → 3 bài: tên draft hoặc _id ngân hàng) → `node vr_tests.js <V> [--apply]` →
   `node pw_full_tests.js "^Vol <V> - Test \d+$"` (cwd `../miniIelts`, không ghi DB; `SHOT=1` chụp ảnh) → `node vr_audit.js <V>`
   (chỉ đọc: đề/bài bật, thứ tự P1/P2/P3, đủ key + giải thích, "→" khớp key, trích dẫn có trong bài, có ảnh bìa).

Playwright của `../miniIelts/pw_*.js` nay dùng UA Chrome thường (botGuard chặn "HeadlessChrome" → kẹt ở trang đăng nhập).

## Vol 1 — 2026-10-16 (xong cả 10 test)

Mỗi `Test N.pdf` (scan) có Reading ở khoảng trang 6–19, key ở trang cuối.

- **Dùng lại 19 bài nguyên trạng** (cùng bài đọc, cùng câu hỏi): T1 silk / baby mammoth / musical expert; T2 Clipper Races /
  Orientation of birds / accidents in business; T3 language development / TV advertising / A New Voyage; T4 good ideas fail /
  water away / Megafauna; T5 P2 Multitasks, P3 Grimm; T6 P1 history of tea; T9 P1 Tuatara, P2 Tasmanian Tiger; T10 P1 pesticide-free
  village, P2 Skyscraper Farming. Chỗ key Vol khác ngân hàng đều là lỗi key Vol (ngân hàng đúng theo bài): T1 Q27 C → B
  (tài năng = cấu trúc não bẩm sinh, nhận ra *trước* khi giỏi), T2 Q32 F → E, T6 Q20 NG (bản ngân hàng FALSE: "avoid monoculture"),
  T1 Q24/26, T9 Q8 gõ sai; ngân hàng lưu summary có word bank dạng chữ thay vì chữ cái (cùng đáp án). T3 P3 "A New Voyage": Vol in
  Q38–40 câu chữ khác (cùng chuỗi key NO/NG/YES) → dùng bản ngân hàng (câu chữ chuẩn).
- **Mới 11 bài** (đều bật, có ảnh bìa CC0/PD trên R2, giải thích tiếng Việt): T5 P1 Voyage of going: beyond the blue line 2;
  T6 P3 NatureWorks Polylactic acid; T7 Protecting turtles / Thoughtful Computing system / Irish Elk; T8 A Brief History of Tea /
  New filter promises clean water for millions / The Cause of Linguistic Change; T9 P3 The Cane Toad in Australia; T10 P3 Marketing
  and Mind Control; + **"Biodiversity (Vol 1)"** = bản sao đánh số lại 14–26 của "Biodiversity" (ngân hàng lưu là Passage 1).
  "New filter…" cùng bài đọc với "Water Filter" (mini, Passage 1) nhưng bộ câu hỏi khác → bài riêng.
- Đề full **Vol 1 - Test 1…10** tạo + bật. **T7, T9 chỉ 39 câu** (Passage 3 đánh số 28–40, đề gốc không có câu 27; 39 đúng vẫn
  band 9.0). pw_full_tests 10/10, pw_grade 11/11 100%, `vr_audit.js 1`: 0 problem (398 câu, 240 trích dẫn).
- Lỗi đề gốc đã sửa (chi tiết ở đầu từng spec): T5 P1 PDF thiếu câu 2 → lấy từ mini-ielts 1296; Q2/Q4 key lệch → "NOT GIVEN / NO",
  "NO / NOT GIVEN" (nhận cả hai). T6 P3 key Q37–40 A,D / A,C → A,C / A,B (đề có lựa chọn D trùng nghĩa A ở Q39–40 — nhóm chọn-2
  không nhận key thay thế). T7 P1 Q9 hỏi "leatherback" nhưng rùa chết là loggerhead → "the four turtles". T7 P2 "ONLY ONE WORD" nhưng
  key "voice mail" → TWO WORDS. T7 P3 Vol đảo câu summary/Q33–35 mà giữ key cũ → key đặt lại theo câu in; Q39 (Asia) mọi nguồn = C
  dù bài không ủng hộ — giải thích nói rõ. T8 P2 Vol đảo 4 câu TFNG mà giữ key cũ → 20 T, 21 NG, 22 F, 23 NG; Q25 D → B. T10 P3 đoạn
  de Waal mất câu ở mọi bản → bổ sung theo ece.edu.vn; Q30 D → "A / D".
- 2026-10-17 thầy bảo tra mạng rồi tự sửa (`vr_update.js 1 … --apply`, backup `web/vol1/backup/`, chưa ai làm bài):
  - Câu 27 của T7/T9: không nguồn nào có (Giant Deer trên ieltsmaterial.com đánh 28–40, Cane Toad trên ece.edu.vn 1–13, đều 13
    câu) — đề gốc có Passage 2 dài 14 câu, Vol thay bằng bài 13 câu → giữ 39 câu như PDF.
  - T6 P3 Q39–40: bỏ lựa chọn D trùng nghĩa A (E in → D), key A, B. Không có key độc lập trên mạng.
  - T7 P3 Q36–39: mọi key B D A C (mỗi chữ một lần); theo bài Q37 = châu Phi hoặc nhiệt đới châu Á, Q39 = Úc → key "D / C", "B / C"
    (vẫn nhận key in), cho dùng lại chữ cái.
  - T10 P3: câu de Waal viết lại theo đúng quan sát gốc (de Waal 1982: một con đực non bắt chước dáng khập khiễng của con đực
    đầu đàn; dẫn trong bài báo của Queen's University Belfast) thay cho bản đoán của ece.edu.vn.
  - T3 P3 "A New Voyage": bộ Q38–40 của Vol = bản "Recent Actual Tests" của mini-ielts 1451 (cùng key NO/NG/YES) → giữ bản ngân hàng.
  Sau đó `vr_audit.js 1` 0 problem, `_audit_reading_warnings` 0, pw_admin / pw_grade / pw_full_tests đạt.

## Vol 2+ — khác Vol 1 (công cụ)

Reading của Vol 2 nằm ở `<VOL>/reading/*.pdf` (không theo thư mục test; Vol 2 = 9 file 3 bài + 2 file 1 bài, chỉ "Test 1" và
"Test 3" có trang KEY; tất cả là ảnh scan, nhiều trang chụp điện thoại → OCR kém, watermark "Group: Real Ielts Exams" đè lên 1 dòng).
- `py render2.py <V>` → `web/vol<V>/pages/<stem>_p<k>.png` (stem = tên file bỏ cách, "AC_" → "ACx"), OCR như Vol 1.
- `node dedupe2.js <V> [minPct]` (chỉ đọc): mỗi file chứa bài ngân hàng nào (6-gram của bài ngân hàng có trong OCR cả file; 80–98% =
  cùng bài, 20–47% = cùng bài nhưng scan mờ → xem ảnh). Không cần key.
- `web/vol<V>/keys.json` dạng `{ "<stem>": [{title, start, pages:[trang bài], qpages:[trang câu hỏi], key?}] }` → `node split2.js <V>`
  → `text/<stem>p<P>.txt` → `node qcheck.js <V> <stem> <P> <id> [offset]` (key so sánh khi có).
- `node showbank.js <id|đuôi id>`: in gọn câu hỏi + key một bài ngân hàng (so với ảnh trang PDF).
- Bài mới vẫn đặt tên `specs/vol<V>/t<T>p<P>` theo số đề full; bản sao đánh số lại cần thêm vào `SAME_TEXT_OK[<V>]` của vr_import.js.
- Lỗi của chính bài ngân hàng: `specs/vol<V>/bank_fixes.js` (`[{id, why, fix(doc)}]`) → `node bank_fix.js <V> [--apply]` (in diff
  từng trường, backup `web/vol<V>/backup/bank_<id>_*.json`, ghi có điều kiện updatedAt; chỉ title/content/questionGroups).
- `vr_audit.js` nay chấp nhận kết luận "→ E (Sound)" (chú thích trong ngoặc sau đáp án).

## Vol 2 — 2026-10-23 (xong: 9 đề full, 3 bài mới)

- **Đề full Vol 2 - Test 1…9** (đánh số theo số trong tên file; "AC3" trùng số với "Test 3" → 8, "AC_" → 9):
  T1 = Test 1 (The Iceman (Vol 2) / Twin Study / The origin of ancient writing), T2 = AC2 (Bondi / economic effect of climate /
  verbal and non-verbal messages), T3 = Test 3 (Becoming an Expert / Revolutions in Mapping / Sir Francis Ronalds and Telegraph),
  T4 = AR4, T5 = AC5, T6 = AC6, T7 = AC7, T8 = AC3, T9 = AC_. "book review" (P1) + "whale culture" (P3) là bài lẻ không có P2 →
  không có đề full; cả hai đã có trong ngân hàng.
- **Dùng lại 26 bài nguyên trạng** (Actual Mocktest 21–76; text 6-gram + từng câu hỏi/lựa chọn + xem ảnh mọi chỗ yếu). Key Test 1/3
  khớp ngân hàng. AC5 "Footprints" Vol in Q1–6 YES/NO/NG, ngân hàng TRUE/FALSE/NG — cùng câu, cùng đáp án → giữ. "Jewels from the
  Sea" có 2 bản ngân hàng → dùng bản Mocktest 29 (bản 33 sai key Q5).
- **Mới 3 bài** (bật, giải thích tiếng Việt): "The Iceman (Vol 2)" = bản sao đánh số lại 1–13 (ngân hàng lưu là Passage 2, giữ ảnh
  bìa gốc); "The origin of ancient writing" (Test 1 P3; mini 1460 chỉ có câu hỏi) — word bank in "L clay tablets Uruk" → L / N,
  "oracle message" → oral; "Sir Francis Ronalds and Telegraph" (Test 3 P3; mini 1463 lẫn 2 câu của bài Mapping, PDF đúng) —
  "Queen Elizabeth I" → Queen Victoria (phong tước 1870), Q32 key không nguyên văn (`free`), Q39 nhận "D / C" (đoạn C cũng nói
  "The system was slow"). Ảnh bìa CC0/PD trên R2.
- **Sửa ngân hàng** (`bank_fix.js 2 --apply`, backup web/vol2/backup): Whale Culture Q29 chép nhầm câu 27 (key + giải thích vốn
  đúng cho câu thật) + lựa chọn F; Jewels (Mocktest 33) Q5 TRUE → FALSE; "A closer examination…" lỗi chính tả Q38 + dấu cách cuối
  tên; "Bondi " → Bondi; "Nature's use Full designs" → Nature's Useful Designs.
- Kiểm: pw_mini 3/3, pw_admin 3/3, pw_grade 100% (bài mới + bài vừa sửa + cả 27 bài của 9 đề), pw_full_tests 9/9,
  `_audit_reading_warnings` 0, `vr_audit.js 2`: 0 problem (360 câu).

## Vol 3 — 2026-10-23 (xong: 10 đề full, 9 bài mới)

Nguồn: `reading/TEST N.pdf` / `test N - full.pdf` (scan, 1 file = 1 đề, đánh số theo tên file) + `reading/explain/test N.pdf`
(bảng "key + đoạn trích" tiếng Anh, chính là key của T1–T9; scan) + `reading/key/key.pdf` (= `explain/reading tets 10.pdf`, key T10,
có text layer). `render2.py` đặt tên `t<N>` cho file đề, `explain-t<N>` / `key-key` cho file trong thư mục con; `split2.js` /
`qcheck.js` nhận số đề (`3 1 …`). `node keycmp3.js <V> <T> <id…>` (chỉ đọc) = key đọc từ cột trái file explain so với key ngân hàng
(OCR hay mất vài số → xem ảnh). `node vol_titles_re.js <V>` = regex tên mọi bài của các đề "Vol V" (cho pw_grade / pw_admin).

- **Đề full Vol 3 - Test 1…10** tạo + bật.
- **Dùng lại 21 bài** (T1 P1, T3 cả 3 — P2 = "New filter…" đã làm ở Vol 1, T4 P2–P3, T5–T9 cả 3). Khác biệt giữ bản ngân hàng:
  T5 P2 Q20–21 Vol đảo thứ tự lựa chọn B/C (đáp án vẫn A + D); T9 P1 Q6 Vol in "cannot cope with supermarket ___" (key
  competition), ngân hàng "competition from ___ supermarkets" (key suburban) — như "A New Voyage" ở Vol 1. Key Vol sai theo bài
  (giữ ngân hàng): T4 P2 Q20 (chính trích dẫn của explain nói "a long way behind"), T5 P1 Q1, T5 P3 Q39, T8 P2 Q20, T9 P1 Q13,
  T9 P3 Q35. explain/test 8.pdf giải thích nhầm bài "tone deaf" của T7 thay cho "Yawning" → dùng key ngân hàng.
- **Sửa ngân hàng** (`bank_fix.js 3 --apply`): "Science and the Stradivarius" Q17 (đoạn E) vii → viii (thợ Ý chỉnh cộng hưởng theo
  "exact musical intervals… numbers and exact ratios"; key Vol đúng) + giải thích mới.
- **Mới 9 bài** (bật, ảnh bìa CC0/PD trên R2, giải thích tiếng Việt): T1 P2 Insect decision-making (2 câu cụt ở mọi bản → bổ sung
  theo bài gốc The Economist trên trang LSE của Christian List), T1 P3 Fear of the Unknown (Peter Chemin → Chernin), T2 P1 Bovids
  (bản Vol nói nhiều nhất ở "Southeast Asian islands" → Q1 = D theo bài in), T2 P2 Photovoltaics on the rooftop (mini thiếu đoạn G;
  PDF đủ 9 đoạn; explain "16 D" nhưng trích đoạn H → H), T2 P3 How should reading be taught? (Q33 explain NG / key gốc TRUE → nhận
  cả hai), T4 P1 The Wonder Plant (bản Vol khác hẳn mini 1062 cả bài lẫn câu hỏi → theo PDF), T10 P1–P3 (chỉ có PDF; Q19 nhận
  "movie / dancing", P2 đoạn B mất "not exist").
- Kiểm: pw_mini 9/9, pw_admin 9/9, pw_grade 100% (9 bài mới + cả 30 bài của 10 đề), pw_full_tests 10/10, `_audit_reading_warnings` 0,
  `vr_audit.js 3`: 0 problem (400 câu).
  `vr_audit.js` nay chấp nhận "→ vii Heading text" như vr_build.js.

## Vol 4 — 2026-10-24 (xong: 8 đề full, 23 bài mới)

Nguồn: `reading/test N/*.pdf` (scan/ảnh chụp, 1 thư mục = 1 đề) + `reading/explain key/*.pdf` (bảng "số câu | đáp án | ảnh đoạn
trích"; T1, T2, T10 có chữ gõ — đọc bằng pymupdf; còn lại scan → xem ảnh, `keycmp3.js` không đọc được bố cục bảng này).
`render2.py` nay đặt tên `t<N>` cho file trong thư mục con `test N/`, `explainkey-t<N>` cho file key. `test 6/test 6.docx` = bản
OCR sẵn của đề 6 (dùng làm nền chữ, đối chiếu ảnh). Công cụ mới: `dedupe_mini.js <V> [minPct] [stem]` (như dedupe2 nhưng dò kho
cào mini-ielts, kể cả bài chưa vào ngân hàng → tìm bản chữ sạch: T3 P3 = mini 1513, T5 P3 = mini 1029); `vol_new_titles_re.js <V>`
(regex tên các bài draft của vol — cho pw_admin / pw_grade; đừng dựng regex bằng `node -e` trong bash, escape hỏng → regex rỗng =
chạy cả ngân hàng).

- **Đề full Vol 4 - Test 1…6, 8, 9** tạo + bật. **T7 = nguyên Vol 3 - Test 9, T10 = nguyên Vol 3 - Test 10 → không tạo** (thầy chọn,
  vr_tests chặn đề trùng bộ 3 bài). **T9 chỉ 37 câu**: PDF và file key đều không có câu 27–29 (P3 "Temperament" bắt đầu ở câu 30).
- **Dùng lại**: T8 P1 Traditional Maori medicines (Mocktest 65); T7/T10 (6 bài của Vol 3). Key khớp. T7 PDF trang 4 là trang câu
  27–31 của P3 đặt nhầm (thiếu trang Q7–13 của P1). **Sửa ngân hàng** (`bank_fix.js 4 --apply`): The dingo debate Q25 nhận thêm
  "rabbit numbers" (key Vol, đúng cụm trong bài).
- **Mới 23 bài** (bật, ảnh bìa CC0/PD trên R2, giải thích tiếng Việt). Key Vol sai đã sửa theo bài (chi tiết đầu từng spec):
  T1 P2 Q22–23 A,B → B,D (langmaster xác nhận); T2 P1 Q2 NG → FALSE, Q6 NG → TRUE; T2 P3 Q33 NO → YES, Q34 NG → NO; T3 P1 Q5
  NG (Vol TRUE nhầm Rayner/Raymond — nhận cả hai); T4 P1 Q8 "other people" → construction materials; T4 P2 Q21 C → A; T6 P2 Q15
  vi → ii, Q17 ii → vii; T8 P3 Q37 B → A; T9 P3 Q33 C → D.
- **Chữ bị mất trong PDF, đã bổ sung** (ghi rõ trong spec): T4 P1 (thiếu mô tả Bodily-kinesthetic, nhãn Interpersonal, cả mục
  Naturalist → theo danh sách của M. A. Christison, English Teaching Forum 1998 — không kiểm chứng được nguyên văn trên mạng);
  T4 P3 nửa đầu câu mở đoạn 3; T5 P2 đoạn A ("…to do business. Reputation is used…", theo Porter & Kramer HBR 2006, file key còn
  giữ phần đầu); T9 P2 mục C một câu nối về enzyme trong máu sam (PDF và file key cùng mất).
- Kiểm: pw_mini 23/23, pw_admin 23/23, pw_grade 100% (23 bài mới + dingo + Maori), pw_full_tests 8/8, `_audit_reading_warnings` 0,
  `vr_audit.js 4`: 0 problem (317 câu, 355 trích dẫn).
- **Đối chiếu bản online (thầy bảo, cùng ngày)** — tải trang bằng curl (WebFetch chỉ trả tóm tắt), `py webcmp.py <spec.txt>
  <page.html> <out.txt>` cắt đúng đoạn bài rồi `wdiff.js` so từng từ. Có bản: ieltsit.com (`/news/e-482-<slug>-reading-answers`),
  tuhoc.dolenglish.vn (`/<slug>-de`), ieltsreading.info, izone.edu.vn, ieltscity.vn, thesol.edu.vn. Kết quả:
  T9 P2 mục C khôi phục nguyên văn (ieltsit) thay câu tự viết; T4 P3 "When he realised that traditional experiments…"
  (ieltsit/dolenglish); T3 P1 Q5 là "Jane Raymond believes…" (izone) → key TRUE; T5 P2 câu Porter & Kramer đúng nguyên văn
  (dolenglish cũng mất đoạn như PDF). Key đã sửa được xác nhận: T2 P1 (ieltsreading.info), T2 P3 (thesol), T4 P2 Q21 (ieltsit),
  T6 P2 B ii / D vii (ieltscity; ieltsit chép key Vol), T8 P3 Q37 A (izone/ece/ieltscity; ieltsit chép key Vol). Không tìm được:
  nguyên văn Christison cho T4 P1 (Wayback chặn 429; các trang IELTS tự dựng lại mục này từ bảng câu hỏi), câu 27–29 và key Q33 của
  T9 P3 "Temperament". `vr_update.js 4 t3p1 t4p3 t9p2 --apply` (0 lượt làm bài). Debug lại: pw_admin 24/24, pw_grade 24/24 100% +
  dingo, pw_full_tests 8/8, `_audit_reading_warnings` 0, `vr_audit.js 4` 0 problem.

## Đề / bài thiếu câu — không publish (thầy 2026-10-24)

"Đề nào thiếu câu thì tạm thời không publish cho học sinh." `node vr_incomplete.js [--apply]` liệt kê (và ẩn, isActive:false) mọi
đề full có cố định 3 bài mà không đủ câu 1–40, và mọi bài lẻ có dưới 13 câu (bài 13 câu đánh số 28–40 vẫn đủ, giữ). Đề "MockTest
Đề Random" (không gắn bài) bỏ qua. Thầy: "đề nào sửa được thì sửa, không sửa được mới ẩn" → tìm câu thiếu trong bản gốc trước.
- **Vol 1 - Test 9: đã sửa, bật lại** — Cane Toad (mọi bản online cũng 13 câu, đoạn A là ví dụ) → ví dụ thành câu 27 (Paragraph A →
  v, đáp án có sẵn), tiêu đề 27–33 cho A–G, đề đủ 40 câu (`vr_update.js 1 t9p3 --apply`, 0 lượt làm).
- **Vol 1 - Test 7: đã bật lại 2026-10-29** (xem mục Vol 8 / bản update). Trước đó: bản gốc "Bestcom—Considerate Computing" có 13 câu (14–26), "Extinct: the Giant
  Deer" (engnovate) đánh số 28–40: đề nguồn có Passage 2 dài 14 câu nhưng không còn bản nào, không có ví dụ để chuyển thành câu.
  Vol 4 - Test 9 + bài **Temperament** (chỉ Q30–40) — không tìm thấy bản nào của bài này trên mạng. Backend chỉ trả đề/bài isActive:true cho học sinh. Khi tìm được câu bị thiếu: bổ sung spec →
`vr_update.js` → bật lại trong admin (Đề thi → bật / Bài đọc → bật). Chạy `vr_incomplete.js` sau mỗi vol mới.

## Vol 5 — 2026-10-24 (xong: 10 đề full, 30 bài mới)

Nguồn: `Reading/Test N/Test N- up.pdf` (đề, scan) + `Reading/Test N/Explanation- N.pdf` (bảng key + đoạn trích; scan, riêng
Test 8 có chữ gõ — đọc bằng pymupdf). `render2.py` nay đặt tên `explain-tN` cho file "Expla…" trong thư mục `Test N/`
(trước đây trùng tên `tN` với file đề). Công cụ mới: `webgrep.py <page.html> "<cụm>" …` (xem cụm từ trong trang online đã
curl — để lấy nguyên văn chỗ PDF mất chữ); `vr_build.js`: số viết bằng chữ ("five hours") được tính như số khi đề cho
"AND/OR A NUMBER", và `longOk: [n]` cho câu in hai chỗ trống dưới một số câu (T10 P3 Q33 "weight and position").

- **Đề full Vol 5 - Test 1…10** tạo + bật, đều đủ 40 câu.
- **Không dùng lại bài nào**: chỉ T7 P2 "Art and engineering" (~ "Art in Iron and Steel", Mocktest 70) và T9 P3 "The Placebo
  Effect" (~ "The Power of Nothing", Mocktest 66) trùng một phần chữ (bản gốc dài hơn) nhưng bộ câu hỏi khác hẳn → bài mới,
  ghi trong `SAME_TEXT_OK[5]` của vr_import.js.
- **Mới 30 bài** (bật, ảnh bìa CC0/PD trên R2, giải thích tiếng Việt). Key Vol sai đã sửa theo bài (chi tiết đầu từng spec):
  T3 P2 Q14 B → F (B đã là đáp án Q16); T3 P3 Q37 file key in "G" (tên đoạn) → marketing managers; T4 P1 Q9 NG → FALSE (nhận cả
  hai); T4 P3 Q27 F → E; T5 P1 Q6 genetically-engineered → traditional, Q11 NG → FALSE; T5 P2 Q23 B → A, Q24 C → B (ghép theo
  người nói); T5 P3 Q33 NG → NO; T6 P3 Q31 A → B. Key không chắc: T10 P1 Q2 "growing problem" giữ TRUE, nhận thêm NOT GIVEN.
  T4 P2 file key bỏ trống Q25–26 → records, nutrition (theo bài).
- **Chữ bị mất trong PDF**: lấy lại nguyên văn khi có nguồn — T2 P2 "homes to lose no more than 60 kilowatt-hours per square
  metre" (langmaster), T4 P2 câu "they can achieve records … nutrition … 0.0001 of a second" (Prospect "Out of thin air"),
  T7 P2 "the artless and dehumanising aspects…" (bản Petroski trong ngân hàng), T9 P3 "inflating a blood-pressure cuff",
  T10 P1 cả bài đối chiếu langmaster, T10 P2 "arrival of humans in the New World". **Tự bổ sung tối thiểu** (không có nguồn,
  ghi rõ trong spec): T4 P1 "a … know as graphite. It crumbled", T6 P1 "showing that teens are biologically", T7 P1 "engineering
  graduate, Nolan Bushnell, realised that technology had developed" (chứa đáp án Q1 của key Vol), T7 P3 "are more open to it,
  but Nicholson".
- **Câu hỏi bị thiếu / cụt trong PDF**: T9 P3 Q34 (PDF chỉ in 32–33, key có "34 C") → khôi phục từ bộ câu gốc trên
  koolearn / ielts.xdf.cn ("Fabrizio Benedetti's research … neutralized by introducing naloxone", khớp key); T7 P3 Q33 bị cắt →
  "…has prepared our brains well for post-industrial life"; T7 P3 PDF không có tên bài → đặt "Managing the Human Animal" (tên
  sách trong bài).
- Kiểm: pw_mini 30/30, pw_admin 30/30, pw_grade 30/30 100%, pw_full_tests 10/10, `_audit_reading_warnings` 0,
  `vr_audit.js 5`: 0 problem (400 câu, 484 trích dẫn), `vr_incomplete.js`: 0.
- **Debug lại (cùng ngày)**: dò từ lạ trong chữ bài so với toàn ngân hàng + dò lỗi dấu câu/khoảng trắng → sửa 3 chỗ gạch nối /
  dấu phẩy (T9 P1 "USA , the", T9 P2 "radio- tagged", T10 P3 "thrill- seeking"), `vr_update.js 5 t9p1 t9p2 t10p3 --apply`
  (0 lượt làm). So DB với draft: 27 bài còn lại khớp. T9 P2 tiêu đề iv in lỗi ("The importance in the natural world") — bản
  online (bestmytest) là phiên bản khác bộ tiêu đề, giữ như PDF. Kiểm lại: pw_admin 30/30, pw_grade 30/30 100%,
  pw_full_tests 10/10, `_audit_reading_warnings` 0, `vr_audit.js 5` 0 problem, `vr_incomplete.js` 0.

## Vol 6 — 2026-10-24 (xong: 6 đề full, 18 bài mới)

Nguồn: thư mục `Read/` (không phải `reading/`): `R-TEST N.pdf` (đề, scan; Test 1 có 4 trang bìa/mục lục đầu), `expl 1-4.pdf` +
`expl 5-6.pdf` (key + giải thích tiếng Anh, scan in sạch → OCR đọc tốt) và **`Full Reading.docx` = bản gõ sẵn cả 6 đề** (làm nền
chữ, có vài ghi chú tiếng Việt của người gõ phải xoá). `render2.py` nay tìm thư mục `read` và nhận tên `R-TEST N` → `tN`
(file `expl 1-4` → `expl1-4`); trang Vol 6 rất to → render 72 dpi. Công cụ mới: `py docx2txt.py <docx> web/vol6/full_reading.txt`
(văn bản + bảng) → `node docxsplit.js 6` → `web/vol6/docx/t<T>p<P>.txt`; `SRC=docx node dedupe2.js 6` / `SRC=docx node
dedupe_mini.js 6` đọc các file này thay cho OCR. So docx với OCR trang PDF bằng `wdiff.js` (docx khớp PDF gần như từng chữ).
`vr_build.js`: đoạn "## Tiêu đề" = tiêu đề phụ in đậm trong bài. `_audit_reading_warnings.js`: key sentence-endings dạng
"C / E" hợp lệ khi mọi lựa chọn đều có trong danh sách (máy chấm vốn tách "/").

- **Đề full Vol 6 - Test 1…6** tạo + bật, đều đủ 40 câu.
- **Không dùng lại bài nào**: chỉ "Mungo Lady and Mungo Man" trùng ~21% chữ với "Mungo Man" (Mocktest 48, bài khác, bộ câu hỏi
  khác) → `SAME_TEXT_OK[6]`.
- **Mới 18 bài** (bật, ảnh bìa CC0/PD trên R2, giải thích tiếng Việt). File key Vol 6 sai nhiều — hay gặp nhất là chữ cái lệch so
  với chính lời giải thích của nó. Đã sửa theo bài (chi tiết đầu từng spec): T1 P1 Q10 FALSE → NOT GIVEN; T1 P3 Q29 F → G, Q30
  E → F, Q36 C → D, Q40 E → C (nhận cả E); T2 P1 Q2 FALSE → NOT GIVEN; T2 P3 Q38–40 D,C,B → F,B,C; T3 P2 Q25–26 B,E → C,E;
  T3 P3 file key bỏ câu 30 và đánh lệch số → 30 C, 31 B, 32 G; T4 P1 Q7 FALSE → TRUE (dolacademy/ece/izone cũng TRUE); T5 P2
  Q20 key bỏ trống → laboratory rats, Q24 E → G; T5 P3 Q36 NOT GIVEN → NO, Q38 B (setting) → H (period).
- **Câu hỏi thiếu trong PDF**: T5 P2 PDF dừng ở Q23 — Q24–26 (nối đoạn A–G) lấy từ file key (in đủ đề). T4 P3 Q40 bị cắt
  ("…an effect which is") → "positive" theo file key (người gõ docx tự đoán "unexpected" — bỏ). T4 P3 PDF đánh nhầm Q27 thành "24".
- **Chữ hỏng trong PDF**: T3 P1 bản scan dán lẫn dòng của đoạn khác (3 chỗ) → khôi phục ("lives hunting animals", "…in Africa,
  Asia, and Europe. By 2,000 years ago much of the Earth's population…"), notes Q2–3 lặp câu; T5 P2 sửa theo bài gốc "Bedtime
  Stories" (National Wildlife 2007: "10 to 20 seconds", "tired muscles", câu của Bingman in hai lần). **Tự bổ sung tối thiểu**
  (không tìm được nguyên văn, ghi trong spec): T3 P2 "some realised it was the shape", "forces involved in flight - weight, lift,
  drag and thrust" (câu sau nói "four forces"); T6 P3 "mixes the quantitative and the qualitative" (mất một dòng ở chỗ sang trang).
- Kiểm: pw_mini 18/18, pw_admin 18/18, pw_grade 18/18 100%, pw_full_tests 6/6, `_audit_reading_warnings` 0 (cả 352 bài),
  `vr_audit.js 6`: 0 problem (240 câu, 304 trích dẫn), `vr_incomplete.js`: 0.
- **Debug lại (thầy bảo, cùng ngày)**: không có bản online kèm key cho các bài đã sửa key (chỉ "Radiocarbon dating" có — Q7 TRUE
  khớp). `vr_update.js 6 <18 bài>` (dry run): DB trùng khớp spec, 0 lượt làm. So từng câu hỏi / lựa chọn / tiêu đề / ending trong
  DB với OCR trang PDF (bigram ≥ 80%): chỉ lệch ở chỗ OCR đọc sai hoặc chỗ đã sửa có chủ ý (thêm: T6 P3 lựa chọn C in "The
  world's first futurology was hosted by Finland" → "futurology conference"). Chạy lại: pw_admin 18/18, pw_grade 18/18 100%,
  pw_full_tests 6/6, `_audit_reading_warnings` 0, `vr_audit.js 6` 0 problem, `vr_incomplete.js` 0.

## Vol 7 — 2026-10-25 (xong: 16 đề full, 46 bài mới)

Nguồn: `Reading/Test 1-10/Test N.pdf`, `Reading/Test 11-16/Test N.pdf` — **PDF có chữ (text layer)**, không cần OCR.
`Reading T1-10 VOL 7.pdf` = 10 đề đầu gộp lại (bỏ qua). Key: `Test 1-10/Key Read VOL 7 (T1-T10).pdf`, `Test 11-16/Key Test 11.pdf`
(trang kết quả làm bài: dòng đầu dưới mỗi "Câu số" là đáp án đúng), trang "Key"/"Keys"/"Đáp án" ở cuối Test 12–16.pdf,
`Explaination Read VOL 7/Key VOL 7 TEST 13 và 14.pdf` (key + giải thích 13–14) và `giải vol 7.1–7.12.docx` (giải thích T1–T12).
Thư mục `các đề update web khác trên bản pdf/` là **bản cập nhật của đề vol cũ** (Vol 1 T5/T7/T9, Vol 2 T1/T3/T9/T10, Vol 4
T4/T5) — đã xử lý hết (Vol 1 T7: 2026-10-29; còn lại 2026-10-30, xem mục "Đề update" cuối file).

Công cụ mới (cho PDF có chữ): `py` + pymupdf `get_text()` từng trang → `web/vol7/txt/t<T>.txt`; `node pdfparas.js 7` → nối dòng
thành đoạn `web/vol7/paras/t<T>.txt` (`[n|p<trang>]` mỗi đoạn); `node cutparas.js 7 <T> specs/vol7/t<T>p<P>.txt <từ-đến>` cắt
đoạn thành file bài; `node txtfix.js <fixes.js>` sửa chữ chính xác (mỗi chuỗi phải xuất hiện đúng 1 lần; `'\n\n'` = nối đoạn
bị ngắt trang); `node explkeys.js 7 [T]` (chỉ đọc) so key spec với "Đáp án:" trong docx giải thích. Nhiều đề in các đoạn A–J
liền một khối → tách đoạn bằng txtfix. Docx giải thích → chữ: `py docx2txt.py <docx> web/vol7/expl/t<T>.txt`.

- **Đề full Vol 7 - Test 1…16** tạo + bật, đều đủ 40 câu.
- **Dùng lại 2 bài**: T8 P3 "The fluoridation controversy" (Vol 4 - Test 3; ending B của PDF bị hỏng, ngân hàng đúng); T16 P2
  "Bird Migration" (Actual Mocktest 56; key Vol Q19 iii, ngân hàng i "The best moment to migrate" — đoạn F nói chọn thời điểm
  khởi hành → giữ ngân hàng).
- **Mới 46 bài** (bật, ảnh bìa CC0/PD trên R2, giải thích tiếng Việt). "The history of the guitar" trùng tên một bài khác trong
  ngân hàng (Mocktest 48) → "The history of the guitar (Vol 7)". Key hai nguồn lệch → nhận cả hai: T1 Q17 NG/NO, T3 Q37 NG/NO,
  T4 Q2 NG/TRUE, T7 Q35–36 TRUE/NG. Key sai đã sửa: T14 Q10 TRUE → FALSE (xăng-đan sợi thực vật; phần giải thích của chính file
  key ghi FALSE), T14 Q20 (Test 14.pdf lặp "iv") → vi; T4 Q37 "barchans / dunes" → barchans / barchan dunes.
- **Chữ / câu hỏi hỏng trong PDF, đã khôi phục** (ghi đầu từng spec): T2 P2 thư của Lambert bị đảo dòng; T4 P2 "London … until
  1584" → 1684, "could be changing. If it makes…" → "could be damaging if…"; T7 P1 "charter" → chartar, ES150 "1836" → 1936;
  T10 P1 Q3 bị cắt → lấy từ docx giải thích; T13 P2 "Не" (chữ Н Kirin) → He; T13 P3 "S.V." trong thí nghiệm của Ericsson → S.F.;
  T14 P2 danh sách tiêu đề thiếu vi → lấy từ file giải thích; T12 P2 Q14–16 dán nhãn sơ đồ (xích/bánh răng/mô-tơ) → chuyển
  thành dòng ghi chú như Vol 1 T7. Nhiều lỗi gõ nhỏ khác (ghi trong spec).
- Kiểm: pw_mini 46/46, pw_admin 46/46, pw_grade 46/46 100% (+ fluoridation, Bird Migration), pw_full_tests 16/16,
  `_audit_reading_warnings` 0 (398 bài), `vr_audit.js 7`: 0 problem (640 câu, 717 trích dẫn), `vr_incomplete.js`: 0.
- **Debug lại (thầy bảo, cùng ngày)**: `vr_update.js 7 <46 bài>` (dry run): DB trùng khớp spec, 0 lượt làm. Dò dấu câu / khoảng
  trắng / từ lặp và từ không có ở đâu khác trong ngân hàng: chỉ còn dấu lược trong trích dẫn nguyên văn, tên riêng, từ có dấu.
  So từng câu hỏi / lựa chọn / tiêu đề / ending / ô bảng với chữ PDF (bigram ≥ 85%): chỉ lệch ở chỗ đã sửa có chủ ý.
  `explkeys.js 7`: key khớp file giải thích ở mọi câu (trừ các câu đã ghi "nhận cả hai"). Chạy lại: pw_grade 48/48 100%,
  pw_full_tests 16/16, pw_admin 46/46, `_audit_reading_warnings` 0, `vr_audit.js 7` 0 problem, `vr_incomplete.js` 0.

## Vol 8 — 2026-10-29 (xong: 12 đề full, 33 bài mới)

Nguồn: `READING/Test N.pdf` (`Tets 11.pdf` = Test 11) — **PDF có chữ** nhưng là bản gõ lại có lỗi OCR in sẵn (dấu phẩy thành
dấu chấm, "1Q", "visuo-10 tests set ou spatial", ngoặc kép lệch…); `Full Reading vol 8.pdf` = 12 đề gộp (bỏ qua). Các danh sách
tiêu đề / word bank / endings / sơ đồ là **ảnh** trong PDF → xem ảnh trang (`web/vol8/pages/t<T>_p<k>.png`, 100 dpi) rồi gõ.
`Key.pdf` = 47 trang ảnh chụp Google Docs "ĐÁP ÁN READING VOL 8" (key + trích dẫn, mỗi đề một kiểu; T1–8 rồi T9–12): render
300 dpi `web/vol8/keyhi/` → OCR → `web/vol8/keytext.txt`; chỗ OCR hỏng thì cắt ảnh xem.
Công cụ: `py web/vol8/extract.py` (pymupdf `get_text('dict')`, dòng trống khi khoảng cách dòng > 0.6 × cao dòng = ngắt đoạn;
thay cho get_text thường vì PDF không có dòng trống giữa đoạn) → `pdfparas.js 8` → `cutparas.js` → `web/vol8/fix_t<T>.js` (txtfix).
Dò trùng: chép txt vào `web/vol8/docx/` rồi `SRC=docx node dedupe2.js 8` / `dedupe_mini.js 8`.

- **Đề full Vol 8 - Test 1…12** tạo + bật, đều đủ 40 câu.
- **Dùng lại**: T9 P1 "Ahead of its time" (Mocktest 58, cùng ô P1). T5 P1 / T7 P1 = bản sao đánh số lại 1–13 của "Western
  Immigration of Canada" / "William Gilbert and Magnetism" (ngân hàng lưu là P2; key khớp) → `SAME_TEXT_OK[8]`, giữ ảnh bìa gốc.
- **Sửa ngân hàng** (`bank_fix.js 8 --apply`): Ahead of its time Q10 key "296" (ghi chú "Age – ___ – Gender" bị gộp dòng) → race;
  William Gilbert Q24 (và bản sao Q11) giải thích có chữ sau "→ C".
- **Mới 33 bài** (bật, ảnh bìa CC0/PD trên R2, giải thích tiếng Việt). Các bài có ô "(14) ____" trên mỗi đoạn không đánh chữ
  (T3 P2, T7 P2, T9 P2) → đánh chữ đoạn A–G, câu hỏi "Paragraph/Section A…". T8 P1 Q1–4 dán nhãn sơ đồ → dòng ghi chú.
  Key Vol sửa theo bài: T7 P3 Q27–30 key ghi YES/NO nhưng đề hỏi TRUE/FALSE → FALSE/TRUE; T8 P2 Q23–24 C, D → B, C (D là
  "critical days" của thuyết biorhythms mà bài nói đã bị bác bỏ; không tìm được key online); T12 P3 Q32 YES → "NOT GIVEN / YES"
  (nhận cả hai). Chữ hỏng đã khôi phục (ghi đầu từng spec): T1 P2 nhiều lỗi OCR in sẵn, T2 P1 sapo bị cắt, T6 P1 câu Freud mất
  động từ ("equated"), T12 P1 câu sáp ong bị lặp/rối + dòng ghi chú biên tập "Additional passage…" (bỏ).
- Kiểm: pw_mini 35/35, pw_admin 35/35, pw_grade 36/36 100% (+ Ahead of its time) và Gilbert 2/2, pw_full_tests 12/12,
  `_audit_reading_warnings` 0 (433 bài), `vr_audit.js 8`: 0 problem (480 câu, 550 trích dẫn), `vr_incomplete.js`: 0.
- **Debug lại (thầy bảo, cùng ngày)**: `vr_update.js 8 <33 bài>` dry run: DB trùng spec, 0 lượt làm. `web/vol8/debug_text.js` (dấu câu,
  từ lặp, gạch nối gãy, nháy mở/đóng, từ không có ở bài nào khác trong ngân hàng): chỉ còn tên riêng / thuật ngữ; sửa 1 dấu ” thừa
  ở "Western Immigration of Canada" (bản gốc + bản sao, `bank_fixes.js`). `web/vol8/debug_q.js` so từng câu hỏi / lựa chọn / tiêu
  đề / ending / word bank / dòng ghi chú với chữ PDF + OCR ảnh trang (`web/vol8/ocrp/`, 200 dpi; các danh sách in dạng ảnh):
  chỉ lệch ở chỗ sửa có chủ ý. `vr_audit.js 8` 0, `_audit_reading_warnings` 0.

## Vol 1 - Test 7 bật lại từ bản update — 2026-10-29

Nguồn: `VOL 7…/Reading/các đề update web khác trên bản pdf/Reading khác bản pdf update/VOL 1 TEST 7.pdf` (có chữ; P1 Pepper,
P2 bản viết lại của Thoughtful Computing, P3 "Thinking Small: Globalization and the Choice of Technology" 27–40) + key
`giải thích reading/vol 1 test 7.docx key.docx`. Key P1–P2 trùng hẳn bộ câu hỏi của 2 bài ngân hàng (P2 key theo bản ngân hàng
"office competitors"/"65%", không theo chữ PDF update) → dùng lại **A Brief Introduction to Pepper** (Vol 4 - Test 9 P1) và
**Thoughtful Computing system** nguyên trạng; P3 mới: `specs/vol1u/t7p3` (`vol: '1u'` → `web/vol1u/`, không đụng draft t7p3
Irish Elk của Vol 1), nhập + ảnh bìa + bật. Đề "Vol 1 - Test 7" trỏ sang 3 bài mới bằng `vr_retest.js 1 7 <id1> <id2> <id3>
--apply` (backup `web/vol1/backup/test7_*.json`, 0 lượt làm) và bật. "Protecting turtles" và "Irish Elk" vẫn là bài lẻ đang bật.
Kiểm: pw_mini / pw_admin 1/1, pw_grade 3/3 100%, pw_full_tests 1/1, `vr_audit.js 1` 0, `vr_incomplete.js` 0.
Các bản update khác trong thư mục đó: xử lý 2026-10-30, xem mục "Đề update" cuối file.

## Vol 9 — 2026-10-29 (xong: 9 đề full, 27 bài mới)

Nguồn: `READING/TEST N-R.docx` (**bản gõ sẵn**, 1 file = 1 đề, không ảnh) + `READING/KEY - EXPLAINATION/KEY TEST N-R.docx` (chỉ bảng
key 3 cột; T1 dạng "Câu số n:"; không có giải thích). `py docx2txt.py` → `web/vol9/src/t<T>.txt`, `web/vol9/key/t<T>.txt` →
`node web/vol9/split9.js` (tách ở dòng "PASSAGE N[:]") → `web/vol9/docx/t<T>p<P>.txt` (cho `SRC=docx dedupe2.js` / `dedupe_mini.js`);
`web/vol9/text/` = cùng bài + "=== QUESTIONS ===" (cho compare.js). Docx không có chữ cái đoạn ở các bài có ô "14____" trên mỗi
đoạn → đánh A–G, câu hỏi "Paragraph/Section X". Lựa chọn MC trong docx không có chữ cái → A–D theo thứ tự in.

- **Đề full Vol 9 - Test 1…9** tạo + bật, đều đủ 40 câu.
- **Không dùng lại bài nào**: T1 P3 (~ "Biology of Bitterness"), T4 P1 (~ "Traditional Farming System in Africa"), T6 P1 (~ "Health in
  the Wild", Mocktest 47 → đặt tên "Health in the Wild (Vol 9)") là bản khác của bài ngân hàng, bộ câu hỏi khác → `SAME_TEXT_OK[9]`.
  "Sir Francis Ronalds 1788 – 1873" khác hẳn bài Ronalds của Vol 2 (9% chữ).
- **Mới 27 bài** (bật, ảnh bìa CC0/PD trên R2, giải thích tiếng Việt tự viết). Key Vol sai đã sửa theo bài (chi tiết đầu từng spec):
  T2 P1 Q12–13 TRUE → FALSE; T2 P2 Q24–26: docx bỏ lựa chọn F của đề gốc (talk915.com, IELTS 25/10/2025: key B, D, F) → khôi phục F,
  key A,B,D → B,D,F; T3 P2 Q16 ii → vi; T3 P3 file key bỏ trống Q40 → YES; T4 P3 Q37–40 B,C,F,D → F,C,A,D; T5 P1 Q4/Q5 đảo → FALSE /
  NOT GIVEN; T5 P3 Q28 F → H (phong tước 1870), Q30 D → B (1814), Q32 "a revolving disc" → letters and numbers (như bản Vol 2);
  T6 P3 Q31 "ix" → xi; T7 P2 Q25 "British" không điền được vào câu in → divergence. Nhận cả hai: T1 P3 Q38 taste buds / top, T2 P2
  Q18 stylistic / stylistic features, T3 P2 Q23 A / B, T4 P1 Q4 ridges / series of ridges, T5 P2 Q21 revolution / philosophy,
  T6 P1 Q7 alkaloid / poisons, T6 P3 Q38 Taylor / Ford, T8 P1 Q6 NOT GIVEN / FALSE.
- **Câu hỏi thiếu / hỏng trong docx**: T5 P2 danh sách tiêu đề dừng ở viii nhưng key Q16 = ix → tự bổ sung "ix How Ray became a
  botanist" (không tìm được bản online); T3 P2 ô Q25 đặt sai chỗ trong summary; T8 P2 câu Q25 rối → viết lại theo chữ bài; T1 P3 Q39
  lựa chọn lệch chữ cái. Lỗi gõ trong bài (weaning → weaving, pait, livehoods, Mueh, cilemene, 250 → 25¢, câu lặp ở T6 P1…) ghi trong spec.
  T7 P2 "was similar to historical linguists, many of whom restrict…" → "superior to that of" (tự sửa cho có nghĩa).
- Kiểm: pw_mini 27/27, pw_admin 27/27, pw_grade 27/27 100%, pw_full_tests 9/9, `_audit_reading_warnings` 0 (461 bài),
  `vr_audit.js 9`: 0 problem (360 câu, 428 trích dẫn), `vr_incomplete.js`: 0.
- **Debug lại (thầy bảo, cùng ngày)**: `vr_update.js 9 <27 bài>` dry run: DB trùng spec, 0 lượt làm. `web/vol9/debug_text.js` (dấu câu,
  từ lặp, gạch nối gãy, nháy, từ không có ở bài nào khác): chỉ còn tên riêng / thuật ngữ / dấu lược sở hữu. `web/vol9/debug_q.js` so
  từng câu hỏi / lựa chọn / tiêu đề / ending / ô bảng với chữ docx (bigram ≥ 85%): chỉ lệch ở chỗ số ô trống nằm giữa câu và chỗ sửa
  có chủ ý (lựa chọn F của T2 P2, tiêu đề ix của T5 P2). So key spec với file key docx: chỉ khác ở các câu đã sửa ghi ở trên (T9 P3
  key in chữ cái, spec lưu từ trong word bank — cùng đáp án). Pushed fc5a672b.

## Đề update (thư mục `VOL 7…/Reading/các đề update web khác trên bản pdf/`) — 2026-10-30

Thầy: "fix các đề update Vol 1 T5/T9, Vol 2 T1/T3/T9/T10, Vol 4 T4/T5". Nguồn có chữ sẵn (PDF text layer / docx), không OCR:
`web/volupd/extract.py` (pymupdf, như vol1u) + `docx2txt.py` → `web/volupd/txt/`; `web/volupd/split.js` cắt ở "PASSAGE N" →
`web/volupd/docx/<v2t9>p<N>.txt` (cho `SRC=docx dedupe2.js upd` / `dedupe_mini.js upd`), `web/volupd/text/` (+ "=== QUESTIONS ===",
cho `qcheck.js upd <code> <P> <id>`; key gõ vào `web/volupd/keys.json`). Thầy chọn (hỏi trước khi làm): đề có sẵn → **trỏ sang bài
của bản update** (`vr_retest.js`, như Vol 1 - Test 7; bài cũ vẫn bật làm bài lẻ); Vol 2 **giữ Test 1…9**, thêm Test 10, 11.
Bài mới dùng vol `1u` / `2u` / `4u` (`specs/vol<V>u/`, `web/vol<V>u/`) để tên draft không đụng nhau.

- **Vol 1 T5 = đề Listening** (audio + key + transcript) → xem `../volListening/README.md` mục "Vol 1 - Test 5 bản update".
- **Vol 1 - Test 9** → Tuatara / Tasmanian Tiger (ngân hàng, câu hỏi + key khớp) / **Graffiti in New York City** (mới, `specs/vol1u/t9p3`,
  14 câu 27–40). Danh sách 36–40 in A, B, C, E, F, G, H (thiếu D, không có bản online) → đánh lại A–G. "The Cane Toad in Australia"
  còn là bài lẻ. 0 lượt làm.
- **Vol 2 T1** = Vol 2 - Test 1 (cùng bài, cùng câu, cùng key) → không đổi. **Vol 2 T3** = Vol 2 - Test 8 → không đổi đề.
- **Vol 2 - Test 10** (mới) = bản update T10: Book review: Triumph of the City / Australian parrots… / Whale Culture (cả ba có sẵn,
  câu + key khớp; Whale Culture bản update in TRUE/FALSE, ngân hàng YES/NO — cùng câu, cùng đáp án).
- **Vol 2 - Test 11** (mới) = bản update T9: **Becoming an expert (Vol 2)** (bản viết lại ngắn của "Becoming an Expert", ~41% chữ,
  câu hỏi khác → `SAME_TEXT_OK['2u']`) / **The fascinating world of attine ants** / **Decisions, decisions!** (mini 1362 cùng bài, bản
  PDF sạch hơn). Q37 key Vol YES, mini NOT GIVEN → nhận cả hai.
- **Vol 4 - Test 4** → **Sydney Opera House** (mới) / A unique golden textile / The power of persuasion (bài cũ, khớp). "Multiple
  intelligences" (bài có chữ tự bổ sung) còn là bài lẻ.
- **Vol 4 - Test 5** → **Categorizing societies** (mới; bản khác của "Classifying societies": bands thay clans, Q13 khác →
  `SAME_TEXT_OK['4u']`) / Undoing Our Emotions / The Voynich Manuscript (ngân hàng, khớp; Voynich cũng ở Vol 5 - Test 1).
- **Sửa ngân hàng** (`specs/volupd/bank_fixes.js`, `bank_fix.js upd --apply`, backup `web/volupd/backup/`; `sub()` sửa luôn trích dẫn
  trong giải thích): The art of deception Q31 C → B (chính giải thích ghi B; lựa chọn D chép trùng C → "They can be used by a limited
  range of occupations."), Q39 NO → NOT GIVEN (key update + ece.edu.vn + izone), lỗi gõ ("sold him", "sound since", "has was
  skeptical"…); "Good Nuggets of Australia" → **Gold** Nuggets (21 lượt làm cũ — chỉ đổi tên + thêm "3 cm" Q8), câu cụt ở mọi bản
  "due to the fact that found on the surface" → tự bổ sung tối thiểu "that much of it was found"; Nature's Useful Designs ("month
  eyes", "in a which"…) và Whale Culture (incooperate, accross, Barrett-Lennard…) sửa lỗi gõ theo PDF update.
- 6 bài mới: ảnh bìa CC0/PD trên R2, giải thích tiếng Việt, bật. Kiểm: pw_mini 6/6, pw_admin 6/6, pw_grade 6/6 100% (+ 4 bài vừa
  sửa 4/4), `_audit_reading_warnings` 0 (467 bài), pw_full_tests 7/7 (Vol 1 T9, Vol 2 T1/T8/T10/T11, Vol 4 T4/T5), `vr_audit.js` 1: 0,
  2: 0 (11 đề), 4: chỉ Vol 4 - Test 9 đang ẩn có chủ ý; `vr_incomplete.js` 0.

## Debug toàn ngân hàng Reading (thầy bảo "debug lại … thiếu key, sai đáp án, giải thích, lỗi format") — 2026-10-30
Công cụ mới (chỉ đọc): `rd_deep_audit.js [out.json]` — soi CẢ 467 bài (không chỉ Vol): key điền từ chấm không được (ngoặc,
" or ", dấu câu cuối, dấu nháy cong), key không có trong bài / vượt giới hạn từ (chỉ báo khi KHÔNG phương án nào vừa), kết luận
giải thích ("→ X", "Đáp án: X", "Chọn X") ≠ key, trích dẫn "Trích/Transcript" không có nguyên văn trong bài (bịa/diễn ý), giải thích
chép trùng giữa hai câu khác key, HTML bị escape (hiện thẻ thô), ô trống dính chữ, câu hỏi lặp số thứ tự, khung `<html><head>`.
Còn lại sau khi sửa = 12 dòng đã duyệt (cặp "chọn 2" dùng chung giải thích, huarango Q7 "leaves (and) bark" theo key gốc…).
`cam_keys.txt` + `cam_keycmp.js`: Actual Mocktest 1–16 = Cambridge 15 (AM1–4), 16 (AM5–8), 17 (AM9–12), 20 (AM13–16); Cam 19 T1
nằm ở AM23 P1 / AM24 P2 / AM27 P3; AM17–20 = Cam 21 (chưa có key công khai). So 657 câu: 0 lệch sau khi sửa.
Sửa (`../fixReadingDebug.js` + `../data/readingDebugFixes.js`, dry run mặc định, backup `../backups/reading-debug-fix-*.json`, 75 bài):
- **Key sai**: The future of work Q31–34 Pressure/Information/Satisfaction/Promotion → information/reliance/intuition/confidence
  (giải thích cũ bịa câu trích để hợp key sai); Robots and us Q30 C → A (câu "Moral questions…" là của Rees); Building the Skyline
  Q40 deep excavations (trùng Q39) → associated risks, tóm tắt "their 4 __Q40__" bỏ số 4, từ bank "great distanc" → distances.
- **YES/NO lưu thành TRUE/FALSE** (đề gốc "claims of the writer"): How stress affects our judgement 36–40, Having a laugh 37–40,
  Changes in reading habits 23–26 → yes-no-ng + instruction chuẩn.
- **Giải thích**: Timur Gareyev viết lại cả 14 câu (Transcript bịa/tiếng Việt); fairy tales Q39 + history Q1 + Having a laugh Q36
  (chép của câu khác) viết lại; Whale Culture 35–37 bỏ câu thừa của chatbot; extinct species Q16 bỏ dòng "Câu 17: Đáp án A";
  Clipper Q13 (câu cụt), space Q22; ~55 trích dẫn diễn ý → câu nguyên văn trong bài (Henry Moore, Stadiums, Palm oil, Djoser…);
  "Transcript:" → "Trích:" ở mọi giải thích Reading.
- **Chữ bài sai so với bản Cambridge**: Nutmeg "flesh husk" → fleshy; urban engineers "access points divide" → "to divide";
  driverless "mileage double" → "would double"; To catch a king "with Scots" → "with the Scots"; education "guide ordinance" → guild.
- **Format**: ô trống dính chữ (18 bài: "a__Q1__", "__Q3__is"), số in sẵn dính ô ("covered with 6__Q6__", "called 13__Q13__",
  bảng "7. __Q7__(and)"), "__Q2__. surrounds", 119 câu hỏi lặp số ("31   At times…"), dòng note "24 Corals…"; khung
  `<!DOCTYPE><html><head>` trong 6 bài; instruction có `<strong>…<br>` (3 bảng Vol 5/7) → tiêu đề chuyển sang groupTitle;
  "ONE WORD ONL Y"; từ bank/matching có dấu cách thừa; tên "Manatees(kon bòa bỉn á)" → Manatees.
- Kiểm: `_audit_reading_warnings` 0, `vr_audit.js` 1–9 0 (trừ Vol 4 T9 ẩn có chủ ý), `vr_incomplete.js` 0, `cam_keycmp.js` 0,
  pw_grade 14/14 100% (các bài đổi key), pw_full_tests Actual Mocktest 1–39 39/39.
- Lưu ý khi viết script thay chuỗi: `String.replace(x, chuỗi)` hiểu "$2" trong chuỗi thay ("$232") là nhóm bắt → luôn dùng hàm `() => to`.

## Vol 10 — đang làm (2026-11-04): mới chống trùng, CHƯA seed
Không có thư mục gốc local. ieltsmate.vn có đủ Vol 10 (8 Reading + 8 Listening) nhưng nội dung nằm sau API riêng của app → Claude Code
chặn (vượt kiểm soát truy cập / chống bot), không dùng. Nguồn dùng: **izone.edu.vn** (`/luyen-thi-ielts/giai-de-vol-ielts/giai-de-vol-10/`,
bài "Giải chi tiết đề VOL 10 – Test N Reading/Listening"): mỗi bài có link Google Drive công khai tới PDF đề (có text layer; Listening kèm
transcript, riêng Listening T3 transcript nằm trong bài viết có mốc [m:ss]) + bảng đáp án + giải thích tiếng Việt. Đến 04/11 izone mới có
**Reading T1–5, Listening T1–4**; **không có audio**. Đã tải về `web/vol10/izone/` (Reading) và `../volListening/web/vol10/izone/`
(pdf, pdftxt = chữ PDF, article = chữ bài viết). Công cụ (git-ignored, đường dẫn còn trỏ scratchpad): `web/vol10/dedupe10.js` (6-gram bài/
transcript + chữ câu hỏi + key với ngân hàng), `kd.js`/`lkd.js` (so key từng câu), kết quả `web/vol10/dedupe10.txt`.
Chống trùng Reading (15 bài):
- Dùng lại nguyên trạng: T1 P1 The history of glass (Mocktest 62, key 13/13), T1 P3 Save Endangered Language (Mocktest 38, 14/14).
- Cần bản sao đánh số lại: T4 P1 Formation of continents = "Origin of Species and Continent Formation" (Mocktest 50, ngân hàng 14–26).
- Cùng bài đọc, bộ câu khác → bài riêng: T2 P2 Yawning (ngân hàng 27–40, 14 câu; Vol 10 14–26 bỏ câu "nose yawn experiment… test whether",
  còn lại cùng key); T5 P3 Tuatara (Q27–35 trùng, summary 36–40 khác word list: imagination/possibility…); T5 P1 "Australia's cane toad
  problem" trùng TÊN bài Vol 8 - T2 nhưng chữ chỉ 35–47 %, câu hỏi khác hẳn → bài mới, cần tên "(Vol 10)".
- Mới hẳn: T1 P2 black-footed ferret, T2 P1 Sleep study hunter-gatherer, T2 P3 Rights for Apes, T3 P1–P3 (Thames tunnel, waste disposal,
  Antikythera — khác "Computer Provides More Questions…"), T4 P2 plants talk, T4 P3 Termite Mounds, T5 P2 Learning from the Romans.
Không đề full nào trùng nguyên đề cũ.

## Vol 10 — 2026-11-05 (Reading T1–5 xong: 5 đề full, 12 bài mới)
Thầy: "chỉ seed các bài mới thôi, bài trùng thì dùng lại". Nguồn izone (mục trên). Chữ PDF: `py web/vol10/extract.py` → `pdfparas.js 10`
→ cắt tay sang `specs/vol10/t<T>p<P>.txt`. PDF T3 có câu gài "Mate is a thief." trong bài (dấu vết chống chép) → xoá.
- **Đề full Vol 10 - Test 1…5** tạo + bật (40 câu mỗi đề). Dùng lại nguyên trạng: The history of glass, Save Endangered Language,
  The tuatara – past and future (Vol 10 in bộ từ Q36–40 khác → giữ bộ của ngân hàng như "A New Voyage" Vol 1).
- **Mới 12 bài** (bật, ảnh bìa CC0/PD trên R2): 10 bài mới hẳn + 2 bản sao: "Origin of Species and Continent Formation (Vol 10)" (copy_renum
  1–13) và "Yawning (Vol 10)" (copy_renum 14–26, bỏ câu "nose yawn experiment" mà Vol 10 không có). "Australia's cane toad problem (Vol 10)"
  = bản khác của bài Vol 8 - T2 (SAME_TEXT_OK[10]).
- Key izone sai / tranh chấp (ghi đầu spec): T1 Q17–19 bảng đáp án A,B,H ≠ giải thích của chính izone → B,H,A; T3 Q1 "NOT GIVEN / FALSE";
  T3 P2 danh sách ý kiến in thiếu E → đánh lại A–F (key F,G → E,F); T4 P3 Q40 "YES / NOT GIVEN"; T5 Q3 "NOT GIVEN / FALSE".
- Chữ hỏng: T4 P3 Termite Mounds sửa theo ece.edu.vn (`web/vol10/online/`), câu Soar "perceive to be life… warm up" tự bổ sung tối thiểu;
  T5 P2 "endured the harsh saltwater environment" tự bổ sung. T4 P2 tiêu đề ii "Potential advantages for trees" giữ như in.
- Kiểm: pw_mini 12/12, pw_admin 12/12, pw_grade 12/12 100%, pw_full_tests 5/5, `_audit_reading_warnings` 0 (479 bài), `vr_audit.js 10` 0
  problem (200 câu, 207 trích dẫn), `vr_incomplete.js` chỉ Vol 4 - T9 (ẩn có chủ ý). Còn: Reading T6–8 khi izone đăng.
- SEO: trang công khai `/de-thi-ielts` là React (student-src/src/site/pages/TestCatalog.jsx), dữ liệu `student-src/src/site/data/test-catalog.json` sinh từ DB bằng `../seo/buildTestCatalog.js` → sau mỗi vol: chạy lại script + `cd student-src && npm run build` + `stamp-asset-versions.js` (từ 2026-12-04).

## Sửa danh sách lựa chọn bị lệch — 2026-11-05
Thầy báo: Actual Mocktest 1 P3 "What is exploration?" Q33 — Wilfred Thesiger hiện là D nhưng đáp án/giải thích là E.
Nguyên nhân: key 33–37 đúng (khớp key Cambridge 15 trong cam_keys.txt), nhưng danh sách explorer bị lệch: Peter Fleming
(A trong sách) bị dồn xuống cuối thành "EPeter Fleming" → mọi tên lệch 1 chữ cái. Sửa bằng `fixReadingDebug.js`
(kiểu fix mới `options: { qNum: [list cũ, list mới] }` trong data/readingDebugFixes.js), backup trong scripts/backups.
Dò toàn ngân hàng (479 bài): (1) chữ cái dính vào lựa chọn, (2) giải thích nhắc tên/ý của lựa chọn khác với key,
(3) câu "Trích" nằm cạnh tên người/địa điểm khác với key, (4) kết luận "→ X" khác key → ~80 cờ, xem tay từng cái:
chỉ bài này sai thật; còn lại là câu chọn 2 đáp án hoặc giải thích có nhắc phương án sai để loại. rd_deep_audit.js giờ
báo thêm FORMAT "starts with a stuck letter".

## Vol 10 — 2026-11-25 (Reading T6–10 xong: 5 đề full, 13 bài mới) + 2 bài lẻ học sinh báo trúng
Thầy gửi danh sách bài học sinh báo trúng (Q4/2026) → "chưa có thì seed thêm". izone đã đăng Vol 10 **Test 6–10** Reading
(`/luyen-thi-ielts/giai-de-vol-10-test-N-reading/`, PDF Drive công khai). Tải về `web/vol10/izone/{pdf,article}/test-6…10-reading.*`;
`py web/vol10/extract.py` (chạy **không** `-I` — pymupdf nằm ở user site) → `web/vol10/txt/t<T>.txt`. Công cụ mới (git-ignored):
`web/vol10/dedupe10b.js` (6-gram từng bài theo số dòng cắt), `kd2.js <T> <idSuffix> <from>` (key izone vs ngân hàng),
`cutpara.js <T> <a> <b>` (cắt bài thành đoạn, nối đoạn bị ngắt trang), `splitat.js <file> "<đầu đoạn>"…` (PDF T9/T10 không có
khoảng cách giữa các đoạn → tách tay).
- Dùng lại nguyên trạng: T6 P2 carbon footprints (Vol 8 - T12, key 13/13), T9 P3 Practical Learning in the Classroom (Vol 8 - T1;
  izone Q30 D và Q33 F bị loại: Q33 F là lỗi gõ — word list C = design; Q30 đoạn H liệt kê nhiều kỹ năng trong một dự án → giữ B).
- Bản sao đánh số lại (copy_renum): "Spider Silk (Vol 10)" 1–13 (ngân hàng 14–26), "The moto car (Vol 10)" 14–27 (ngân hàng 27–40;
  sửa tay group cuối "Question 27"/"box 27", Q20 nhận thêm "petrol-fueled" như key izone).
- Mới 11 bài (bật, ảnh bìa CC0/PD trên R2): Risk Taking, The Pearl, Elephant Communication (= "The secret sound of elephants" học
  sinh báo; Recent Actual Test 6 – T5 P3), Education Philosophy, How deserts are formed, The Olympic Torch, Songs of Stones,
  Internal Promotion or External Hiring (bản khác của "We have Star performers!", 9 đoạn, câu hỏi khác → SAME_TEXT_OK[10].t9p2),
  History of Refrigeration (Q1–14), Ancient People in Sahara (Q15–27), Texting the Television (Q28–40). T7 P3 bắt đầu từ Q28
  (`start: 28`). Sơ đồ (T7 Q28–31 con voi, T8 Q36–40 cấu tạo đuốc) gõ thành dòng nhãn trong note-form (ảnh PDF có watermark).
- Key izone sai đã sửa: T8 Q6 A → B ("mid-1800s" = thế kỷ 19). Ghi chú khác ở đầu từng spec.
- Kiểm: pw_mini 13/13, pw_admin 13/13, pw_grade 13/13 100%, pw_full_tests "Vol 10 - Test 6…10" 5/5, `vr_audit.js 10` 0 problem
  (10 đề, 400 câu). `_audit_reading_warnings` chỉ còn 3 bài Mindset (sentence-endings, có từ trước).
- **Bài lẻ ngoài Vol** (`specs/volx/`, vol 'x' → `web/volx/`, tags `actual-test-2025`, `extra-reported`; Passage 3 Q27–40, bật):
  "Rebranding Art Museums" (đề thật 22/2/2025; chữ + key ece.edu.vn) và "Language diversity" (= "Linguistic diversity" học sinh báo;
  chữ + key ieltspracticeonline.com Practice 95, khớp key ieltsmaterial). Chưa seed: Louis Braille (chỉ có 2 bản luyện tập khác
  nhau: ieltsmaterial "The Braille System" 15 câu, czieltslegend Test 334 13 câu — không rõ bản nào là đề thật), Science &
  filmmaking, Biotechnology, Why we need sleep (không tìm thấy nguồn khớp tên).
- SEO: `../seo/buildTestCatalog.js` chạy lại (178 Reading tests) + `stamp-asset-versions.js`.
- Thêm cùng ngày (thầy: "bài nào ổn định không lỗi là seed luôn"): **"Braille"** (= "Louis Braille"; chữ + key czieltslegend/ieltscareerzone
  "Academic Reading Test 334", P1 Q1–13, key soát đủ 13/13) và **"Science and Filmmaking"** (P3 Q27–40; chữ englishups.com, key trong
  github.com/wongjiawei18/ielts-reading; Q38 nhận cả astrophysics / mathematics). Cả hai `specs/volx/` (t3p1, t4p3), bật, ảnh bìa, pw_mini /
  pw_admin / pw_grade đạt. Vẫn chưa seed: Biotechnology, Face recognition (web đã có "Sorry – who are you?"), Why we need sleep — không có
  nguồn khớp tên.

## Cambridge (nhãn "Quýt N") — 2026-11-26
Thầy: "thiếu khá nhiều đề Cam … từ Cam 10 trở đi kiếm và seed lên web"; cùng ngày: "đổi toàn bộ chữ Cam trên web thành chữ Quýt"
(`../renameCamToQuyt.js` đổi mọi "Cam <số>" trong DB → "Quýt <số>"). Ngân hàng có sẵn Quýt 15/16/17/20/21 (+ Quýt 19 T1 nằm trong
Actual Mocktest 23/24/27). Thiếu: 10, 11, 12, 13, 14, 18, 19.
- Nguồn: **ieltsworldly.com** `ielts-cambridge-book-N-reading-practice-test-T-with-answers` (có cho 10–14, 18; KHÔNG có 19) — tải về
  `web/cam/w/cNtT.html`. engnovate.com chặn 403 sau 1 request (không thử lại). babarenglish.com có key + câu trích từng câu (dùng để đối chiếu
  chữ bị hỏng, vd. Quýt 13 T3 P2 đoạn F mất câu của Patricia Kuhl).
- `cam_extract.js <book> <test>` → `web/cam/x/cNtT.dump.txt` (bài + câu hỏi + bảng key) + `cNtTpP.txt` (bài theo format vr_build) + key.json.
  Trang kiểu cũ (Quýt 10, 11, 12 T3/T4) không có bảng key và bài bị chèn heading SEO → chế độ "READING PASSAGE n"; vài bài vẫn phải cắt tay
  từ dump (Quýt 13 T4 P2/P3, 10 T4, 11 T4 P3, 18 T4).
- Spec: `specs/camN/tTpP.{txt,js}` với `vol: 'camN', book: N` → vr_build ghi `source: "Quýt N - Test T"`, tags `cambridge`, `cam-N`;
  `vr_import.js camN`, đề full `specs/volcamN/tests.js` + `vr_tests.js camN` → "Quýt N - Test T" (seriesName "Quýt N").
- Chống trùng (`web/passages.json` 6-gram): chỉ 8 bài Quýt 12 đã có trong ngân hàng (Cork, Collecting as a hobby, Gaining knowledge,
  Risks agriculture [P2 → cần bản đánh số 1–13], Bilingual, Health Sciences, History of glass, Big cats [P1 → cần bản 14–26]).
- **Quýt 12 xong** (2026-11-26): đề full Quýt 12 - Test 1…4 bật. 5 bài ngân hàng dùng lại nguyên trạng (key khớp sách; gắn source "Quýt 12 - Test N"), 3 bản sao đánh số lại (copy_renum, SAME_TEXT_OK.cam12), 4 bài mới (Lost City, Flying tortoises, Music and the emotions, UK boards). Trang cũ T3/T4 không có bảng key → lấy key babarenglish (web/cam/b/c12t3,4.html).
- ~~CÒN LẠI: Quýt 10, 11, 19 T2–T4~~ → **xong 2026-11-27** (dưới). Cambridge Reading 10–21 giờ đủ hết.
- **Quýt 10, 11, 19 xong 2026-11-27** (thầy: "bài nào thiếu hay lỗi thì dùng trang ieltstrainingonline.com"). Nguồn
  **ieltstrainingonline.com**: `practice-cam-<B>-reading-test-0<T>-with-answer/` (bài + câu hỏi + key; Quýt 19 key nằm trong
  khối toggle "1   piston", "23&24 B, D") + `answers-and-explanations-for-cambridge-ielts-<B>-reading-test-<T>/` (giải thích
  tiếng Anh, có cho 10–15). Danh sách bài: `post-sitemap.xml` / `wp-json/wp/v2/posts?search=`. Trang lưu ở `web/cam/ito/`.
  `node ito_extract.js <B> <T>` → `web/cam/x/c<B>t<T>.dump.txt` (+ giải thích nguồn) / `c<B>t<T>p<P>.txt` / `.key.json`
  (cùng định dạng cam_extract). Đối chiếu key spec ↔ key nguồn bằng scratch `keycheck.js` (bắt được lỗi mình gõ nhầm chữ
  đoạn ↔ danh sách người ở Quýt 10 T4 P2 Q23/24). 33 bài mới (Quýt 10: 12, Quýt 11: 12, Quýt 19 T2–T4: 9) + đề full
  Quýt 10/11/19 - Test 1…4 (Quýt 19 T1 = 3 bài ngân hàng c8a831/c8ac20/c8aeb0, key khớp nguồn). Kiểm: vr_build 0 cảnh báo,
  pw_mini 33/33, pw_admin 33/33, pw_grade 33/33 100%, pw_full_tests 12/12, `vr_audit.js cam10|cam11|cam19` 0 (vr_audit
  nhận "camN" từ hôm nay). Ảnh bìa CC0/PD `web/volcam1{0,1,9}/covers.json`.
  Lỗi nguồn đã sửa (ghi ở đầu từng spec): chữ dính/sai (Ciaidini, "Com Flakes", "Rapu Nui", "Joe! Berger", "Dr Dan Hunt" →
  Lunt, "109 hectares" → 10⁹, từ tiếng Thổ…), tiêu đề nhóm sai số ("Questions 1-8" cho 14–21). **Key nguồn tự mâu thuẫn**:
  Quýt 11 T4 P1 trang đề ghi 7=A, 8=B; trang giải thích + bài đọc: 7=B (Bouchard – heritability), 8=A (Galton 1875) → dùng
  7=B, 8=A. Quýt 19 T3 P2 Q26 nguồn ghi "reserve … need to be complex" → sách "reverse … need not be complex" (key B).
  Quýt 10 T3 P3 "Beyond the blue horizon" trùng 37% chữ với "Voyage of going: beyond the blue line 2" (Vol 1 T5 P1, bản
  sửa, câu hỏi khác) → giữ cả hai (`SAME_TEXT_OK.cam10`). Sơ đồ (Falkirk Wheel, Mary Rose) gõ thành dòng nhãn như vol10/t7p3.
- **Quýt 18 xong** (2026-11-26): 12 bài mới, đề full Quýt 18 - Test 1…4 bật (pw_mini 12/12, pw_full_tests 4/4). Key trang nguồn sai: T3 Q34/35 bị tráo (34 = brightest pupils, 35 = lower expectations); T4 thiếu Q10–13 (đặt theo bài: C,D / A,D). Q20–23 T2 là YES/NO/NG.
- **Quýt 14 xong** (2026-11-26): 12 bài mới, đề full Quýt 14 - Test 1…4 bật; pw_mini 12/12, pw_full_tests 4/4. T4 P3 sách không có tiêu đề (Q40 hỏi tiêu đề) → đặt "Chelsea Rochman and ocean trash".
- **Quýt 13 xong**: 12 bài mới (bật, ảnh bìa CC0/PD `web/volcam13/covers.json`), đề full Quýt 13 - Test 1…4 bật. pw_mini 12/12, pw_full_tests 4/4.
  Sửa chữ nguồn ghi ở đầu từng spec. Kiểm từng bước: vr_build (key/trích dẫn/→ đáp án) → pw_mini → import → covers → `--activate` → vr_tests → pw_full_tests.
- Mạng nhà: DNS cục bộ từ chối SRV/A của Atlas → chạy script với preload đổi DNS sang 8.8.8.8 (scratch `dnsfix.js`, `NODE_OPTIONS=-r …`).

## Bài lẻ thầy gửi ảnh — 2026-12-04
Thầy gửi ảnh 4 bài: "seed luôn …, bài nào trùng với trên web thì không lấy thêm". Chống trùng bằng dump mới (`dump_reading.js`,
618 bài; DNS cục bộ hay làm rớt kết nối → preload `dns.setServers(['8.8.8.8'])` qua `NODE_OPTIONS=-r …`).
- **Đã có, bỏ qua** (cùng bài đọc + cùng câu hỏi + cùng key): "A new look for Talbot Park" (Vol 5 - Test 8 P2),
  "200 Years of Australian Landscapes at the Royal Academy in London" (Vol 9 - Test 8 P3).
- **Mới, đã bật** (`specs/volx/romanriver.*` = t5p1, `specs/volx/brassicas.*` = t6p1; tags `extra-reported`, P1 Q1–13, ảnh bìa CC0/PD
  `web/volx/covers3.json`): "A river reveals its Roman past" và "Brassicas". Ảnh không có key, mạng cũng không → key tự làm theo bài,
  soát từng câu. Brassicas: ảnh trang 1 có câu chèn sai ("…stem, was known in late-nineteenth-century Germany. Brussels sprouts … mid-
  nineteenth century.") rồi trang 2 bắt đầu giữa câu "fifteenth-century northern Europe…" → nối lại theo nguồn gốc của bài (Oxford
  Plants 400 "Brassica oleracea": kohlrabi do Mattioli mô tả 1554) — ghi ở đầu spec. `vr_build.js` nay nhận `spec.tags`.
  Kiểm: vr_build 0 cảnh báo, pw_mini 2/2, pw_admin 2/2, pw_grade 2/2 100%.
