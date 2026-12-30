'use strict';
// Writing Task 2 prompts of IELTS Writing Book 3 (Band 6–7) that were not in
// the bank yet: the "Read a model essay on another topic" essays. Prompt and
// model essay come word for word from task2Samples.json.
//   specs  — sentence roles per section (see task2SampleHighlights.js)
//   cover  — coverFrom: matches the bank prompt on the same topic whose card image is reused,
//            coverFile: public-domain file in this folder
module.exports = [
  {
    slug: 'living-near-parents', essayType: 'type01', lesson: 'Buổi 4',
    coverFile: 'cover-living-near-parents.jpg', // commons.wikimedia.org File:Family_eating_meal.jpg (National Cancer Institute, public domain)
    specs: ['H0-1 P2', 'T0 I1 S2 J3 U4', 'T0 I1 S2 J3', 'R0 F1'],
    dang: 'Advantages & Disadvantages (Ưu điểm – Nhược điểm).\nĐề hỏi "more advantages or more disadvantages?" → viết cả hai mặt VÀ nói rõ bên nào nhiều hơn.\nLưu ý: mở bài mẫu chưa nêu bên nào nhiều hơn, câu trả lời nằm ở kết bài. Khi viết bài của mình, hãy nêu luôn ở mở bài.',
    kw: ['live with or very near their parents → live in close proximity to their parents / multigenerational households', 'even when they are married → even after starting families of their own', 'situation → arrangement', 'more advantages or more disadvantages → the advantages outweigh the drawbacks'],
    huong: 'Ưu điểm lớn hơn nhược điểm, nhất là ở nơi coi trọng sự gắn kết gia đình.',
    b1: ['Ưu điểm', 'Ông bà giúp trông cháu → bố mẹ đi làm toàn thời gian, bớt áp lực tiền bạc', 'Gia đình gắn bó hơn → trẻ được yêu thương, dạy dỗ, hiểu cội nguồn'],
    b2: ['Nhược điểm', 'Thiếu riêng tư → bất đồng về cách nuôi con, lối sống, tiền bạc', 'Phụ thuộc vào bố mẹ → kém tự lập'],
    lang: ['One of the most significant advantages of ... is that ...', '..., thereby improving work–life balance', 'Despite its advantages, ... is not without its limitations.', 'On balance, it can be argued that the advantages of ... outweigh its drawbacks, particularly in ...'],
    vocab: [['live in close proximity to', 'sống gần (ai, nơi nào)', 'Many couples live in close proximity to their parents.'], ['multigenerational household', 'gia đình nhiều thế hệ', 'Multigenerational households are common in Vietnam.'], ['start a family', 'lập gia đình, sinh con', 'They moved back home after starting a family.'], ['assistance with childcare', 'sự giúp đỡ trông con', 'Grandparents often offer assistance with childcare.'], ['reduce financial pressure', 'giảm áp lực tài chính', 'Sharing a house can reduce financial pressure.'], ['strengthen family bonds', 'thắt chặt tình cảm gia đình', 'Eating together helps strengthen family bonds.'], ['a lack of privacy', 'thiếu sự riêng tư', 'A lack of privacy may lead to arguments.'], ['over-reliance on parents', 'sự phụ thuộc quá mức vào bố mẹ', 'Over-reliance on parents can limit personal growth.'], ['parenting style', 'cách nuôi dạy con', 'Differences in parenting styles can cause conflict.'], ['family cohesion', 'sự gắn kết gia đình', 'Family cohesion is highly valued in many Asian cultures.']],
  },
  {
    slug: 'printed-newspapers-books', essayType: 'type06', lesson: 'Buổi 6', coverFrom: /free local public libraries/i,
    specs: ['H0-1 P2', 'I0 S1-3', 'I0 S1-3', 'R0 F1'],
    dang: 'Agree / Disagree (Đồng ý hay không đồng ý).\nĐề nói "nobody will buy" – một khẳng định tuyệt đối → dễ phản đối: báo và sách in sẽ giảm nhưng không biến mất.\nChọn một phía và giữ phía đó: Thân bài 1 = lý do 1, Thân bài 2 = lý do 2 + trả lời ý kiến ngược lại.',
    kw: ['printed newspapers or books → printed materials / physical publications / print', 'read everything online without paying → content becomes freely accessible online', 'nobody will buy → disappear / vanish'],
    huong: 'Không đồng ý: báo và sách in khó biến mất vì trải nghiệm đọc riêng và vì nội dung chất lượng khó miễn phí mãi.',
    b1: ['Lý do 1', 'Người đọc vẫn quý trải nghiệm cầm sách: ít xao nhãng, nhớ lâu hơn', 'Ví dụ: nhiều đại học vẫn dùng tài liệu in'],
    b2: ['Lý do 2', 'Báo chí, xuất bản cần doanh thu → nhiều tờ báo chất lượng đã thu phí', 'Nhượng bộ: bản số sẽ chiếm phần lớn, nhưng vẫn còn thị trường cho bản in'],
    lang: ['One compelling reason for this position is that ...', 'This can be attributed to the fact that ...', 'While some may argue that ..., this perspective fails to take into account ...', 'Admittedly, ...; nevertheless, ...'],
    vocab: [['printed materials', 'tài liệu in', 'Printed materials are unlikely to vanish completely.'], ['digital media', 'phương tiện truyền thông số', 'Digital media has expanded rapidly.'], ['freely accessible', 'truy cập miễn phí', 'Not all news is freely accessible online.'], ['tangible experience', 'trải nghiệm hữu hình, cầm nắm được', 'Physical books offer a tangible experience.'], ['distraction-free environment', 'môi trường không bị xao nhãng', 'Paper creates a distraction-free environment.'], ['retain information', 'ghi nhớ thông tin', 'Some readers retain information better from paper.'], ['professional journalism', 'báo chí chuyên nghiệp', 'Professional journalism depends on revenue.'], ['move behind a paywall', 'chuyển sang thu phí người đọc', 'Many quality newspapers have moved behind paywalls.'], ['copyright', 'bản quyền', 'Publishers must cover the cost of editing and copyright.'], ['coexist', 'cùng tồn tại', 'Print and digital formats are likely to coexist.']],
  },
  {
    slug: 'less-physically-active', essayType: 'type03', lesson: 'Buổi 10', coverFrom: /struggle to get enough physical exercise/i,
    specs: ['H0 P1', 'T0 I1 S2-4 J5 U6-7', 'T0 I1 S2-3 J4 U5', 'R0 F1'],
    dang: 'Cause & Solution (Nguyên nhân – Giải pháp).\nĐề hỏi "causes" + "measures ... to reverse the trend" → Thân bài 1 nêu 2 nguyên nhân, Thân bài 2 nêu 2 giải pháp khớp với nguyên nhân.',
    kw: ['less physically active → declining levels of physical activity / inactivity', 'causes → underlying factors', 'measures to reverse the trend → practical measures to reverse it / address this issue'],
    huong: 'Người ta ít vận động vì công nghệ quá tiện và công việc ngồi nhiều; giải pháp là quy hoạch lại đô thị và yêu cầu doanh nghiệp hỗ trợ.',
    b1: ['Nguyên nhân', 'Công nghệ: làm việc, mua sắm, giao lưu tại nhà → ví dụ ứng dụng giao hàng ở TP.HCM', 'Ngày làm việc dài, công việc ngồi nhiều → tối về kiệt sức'],
    b2: ['Giải pháp', 'Thiết kế lại đô thị để đi bộ, đạp xe trở thành lựa chọn dễ nhất', 'Yêu cầu doanh nghiệp lớn cho giờ linh hoạt hoặc có chỗ tập tại nơi làm việc'],
    lang: ['There are several underlying factors contributing to this decline.', 'Unlike in the past, when ..., most jobs today ...', 'Not only would this improve public health, but it would also ...', 'If widely implemented, such a policy could serve as ...'],
    vocab: [['physical inactivity', 'sự thiếu vận động', 'Physical inactivity is a growing concern.'], ['sedentary job', 'công việc ngồi nhiều', 'Most office jobs are sedentary.'], ['manual labour', 'lao động chân tay', 'Manual labour was more common in the past.'], ['pervasive influence', 'ảnh hưởng lan rộng', 'Technology has a pervasive influence on daily life.'], ['cardiovascular disease', 'bệnh tim mạch', 'Lack of exercise increases the risk of cardiovascular disease.'], ['obesity rate', 'tỉ lệ béo phì', 'Obesity rates are likely to rise.'], ['redesign urban spaces', 'thiết kế lại không gian đô thị', 'Cities should redesign urban spaces for walking.'], ['daily routine', 'thói quen hằng ngày', 'Exercise should be part of a daily routine.'], ['on-site fitness facilities', 'phòng tập tại nơi làm việc', 'Some companies provide on-site fitness facilities.'], ['reverse the trend', 'đảo ngược xu hướng', 'Governments need to act to reverse the trend.']],
  },
  {
    slug: 'lack-of-sleep', essayType: 'type04', lesson: 'Buổi 12', coverFrom: /workplace burnout and severe stress/i,
    specs: ['H0-1 P2', 'T0 I1 S2-3 J4 U5-6', 'T0 I1 S2-3 J4 U5', 'R0 F1'],
    dang: 'Effect & Solution (Hậu quả – Giải pháp).\nĐề hỏi "What problems can lack of sleep cause?" (hậu quả) + "What can be done?" (giải pháp).\nLỗi hay gặp: viết về nguyên nhân mất ngủ. Đề KHÔNG hỏi nguyên nhân, chỉ nhắc ngắn ở mở bài nếu cần.',
    kw: ['difficulties getting enough sleep → struggle to maintain healthy sleeping patterns', 'lack of sleep → sleep deprivation / insufficient sleep', 'problems → effects / consequences', 'what can be done → practical solutions to mitigate its impact'],
    huong: 'Thiếu ngủ làm giảm khả năng tập trung và hại sức khỏe; giải pháp gồm thói quen ngủ cố định và chính sách bảo vệ thời gian cá nhân.',
    b1: ['Hậu quả', 'Giảm tập trung, ra quyết định kém → kết quả học tập kém, sai sót ở nơi làm việc', 'Hại thể chất: béo phì, bệnh tim mạch, miễn dịch yếu → áp lực lên hệ thống y tế'],
    b2: ['Giải pháp', 'Cá nhân: ngủ và dậy đúng giờ → đồng hồ sinh học ổn định', 'Doanh nghiệp: hạn chế email ngoài giờ làm'],
    lang: ['Two particularly alarming effects of ... stand out.', 'If this situation continues over months, it may lead to ...', 'By + V-ing, individuals ...', 'If implemented on a large scale, such measures could bring about ...'],
    vocab: [['sleep deprivation', 'sự thiếu ngủ', 'Sleep deprivation affects both mental and physical health.'], ['sleeping pattern', 'thói quen ngủ', 'Shift work can disrupt sleeping patterns.'], ['demanding work schedule', 'lịch làm việc nặng', 'Demanding work schedules leave little time for rest.'], ['cognitive performance', 'khả năng nhận thức', 'Poor sleep reduces cognitive performance.'], ['consolidate memory', 'củng cố trí nhớ', 'The brain consolidates memory during deep sleep.'], ['weakened immunity', 'hệ miễn dịch suy yếu', 'Long-term sleep loss is linked to weakened immunity.'], ['internal body clock', 'đồng hồ sinh học', 'Regular bedtimes regulate the internal body clock.'], ['reliance on caffeine', 'sự phụ thuộc vào caffeine', 'Better sleep reduces reliance on caffeine.'], ['after-hours emails', 'email ngoài giờ làm', 'Companies should limit after-hours emails.'], ['mitigate the impact', 'giảm nhẹ tác động', 'Several measures can mitigate the impact of poor sleep.']],
  },
  {
    slug: 'reading-fewer-books', essayType: 'type05', lesson: 'Buổi 14', coverFrom: /Young people are reading fewer books/i,
    specs: ['H0 P1', 'T0 I1 S2-4 J5', 'T0 I1 S2 J3 U4', 'R0 F1'],
    dang: 'Cause & Effect (Nguyên nhân – Hậu quả).\nĐề hỏi "causes" + "effects" → Thân bài 1 nêu nguyên nhân, Thân bài 2 nêu hậu quả.\nLỗi hay gặp: viết thêm giải pháp. Đề không hỏi giải pháp.',
    kw: ['people are reading fewer books than in the past → the steady decline in book reading / falling reading rates', 'causes → the underlying causes / contributing factors', 'effects → consequences / implications'],
    huong: 'Người ta đọc ít sách vì giải trí số quá tiện và lịch làm việc, học tập dày; hậu quả là giảm tập trung, vốn từ và tư duy phản biện.',
    b1: ['Nguyên nhân', 'Giải trí số cạnh tranh thời gian rảnh → ví dụ người đi làm ở Hà Nội lướt video thay vì đọc sách', 'Lịch làm việc, học tập dày → không còn sức tập trung lâu'],
    b2: ['Hậu quả', 'Trước mắt: khả năng tập trung giảm → ảnh hưởng học tập', 'Lâu dài: vốn từ hẹp hơn, tư duy phản biện yếu đi → áp lực lên hệ thống giáo dục'],
    lang: ['One primary factor is the sheer availability of ...', 'Not only does this convenience displace reading, but it also ...', 'The effects of this shift are both immediate and long-term.', 'More alarmingly, the long-term implications may include ...'],
    vocab: [['a steady decline in', 'sự giảm đều đặn về', 'There has been a steady decline in book reading.'], ['digital entertainment', 'giải trí số', 'Digital entertainment competes for our free time.'], ['instant access to', 'truy cập tức thì vào', 'Smartphones offer instant access to videos and games.'], ['displace reading', 'thay thế việc đọc sách', 'Short videos have displaced reading for many people.'], ['sustained concentration', 'sự tập trung lâu', 'Reading a novel requires sustained concentration.'], ['attention span', 'khoảng thời gian tập trung', 'Short-form content may reduce our attention span.'], ['short-form content', 'nội dung ngắn', 'Teenagers are used to short-form content.'], ['a narrower vocabulary', 'vốn từ hẹp hơn', 'People who rarely read may have a narrower vocabulary.'], ['critical thinking', 'tư duy phản biện', 'Books help develop critical thinking.'], ['long-term implications', 'hệ quả lâu dài', 'The long-term implications for education are serious.']],
  },
  {
    slug: 'working-from-home', essayType: 'type07', lesson: 'Buổi 16', coverFrom: /work from home or follow a hybrid model/i,
    specs: ['H0-1 P2', 'I0 S1-3 J4', 'T0 I1 S2-3 J4', 'R0 F1'],
    dang: 'Positive or Negative Development (Tích cực hay tiêu cực).\nChọn một phía, có thể thêm mức độ: a largely positive development.\nThân bài 1 = hai lý do cho phía mình chọn; Thân bài 2 = thừa nhận mặt kia rồi trả lời lại.',
    kw: ['an increasing number of people → remote working has gained considerable momentum', 'work from home rather than in an office → remote working', 'positive development → a largely positive development / constitutes a positive development'],
    huong: 'Phần lớn là tích cực, nhờ sự linh hoạt cho người lao động và lợi ích cho môi trường.',
    b1: ['Lý do chính', 'Linh hoạt: đánh giá theo kết quả, tiết kiệm thời gian đi lại → ví dụ người sống ở quận xa tại thành phố lớn', 'Môi trường: ít chuyến đi hơn → giảm khí thải, giảm tải giao thông'],
    b2: ['Thừa nhận rồi trả lời lại', 'Nhân viên từ xa mất giao tiếp trực tiếp → người mới dễ cô lập, học chậm', 'Trả lời: mô hình kết hợp (hybrid) vẫn giữ được gặp mặt đều đặn → lợi ích lớn hơn'],
    lang: ['The most compelling reason for regarding this trend as positive lies in ...', 'Admittedly, this trend is not without its drawbacks.', 'Nevertheless, such drawbacks are largely outweighed by ..., particularly when ...', 'Provided that ..., its benefits are likely to become even more pronounced.'],
    vocab: [['remote working', 'làm việc từ xa', 'Remote working has become common since the pandemic.'], ['gain momentum', 'phát triển mạnh dần', 'This trend has gained considerable momentum.'], ['personal autonomy', 'sự tự chủ cá nhân', 'Working from home increases personal autonomy.'], ['be judged on output', 'được đánh giá theo kết quả', 'Remote staff are often judged on output.'], ['family commitments', 'trách nhiệm gia đình', 'Flexible hours help parents manage family commitments.'], ['commute', 'đi lại giữa nhà và nơi làm', 'Many workers commute for two hours a day.'], ['strain on transport infrastructure', 'áp lực lên hạ tầng giao thông', 'Fewer journeys mean less strain on transport infrastructure.'], ['feel isolated', 'cảm thấy bị cô lập', 'Junior staff may feel isolated at home.'], ['hybrid arrangement', 'hình thức làm việc kết hợp', 'Hybrid arrangements combine office days and home days.'], ['face-to-face contact', 'giao tiếp trực tiếp', 'Regular face-to-face contact builds trust.']],
  },
];
