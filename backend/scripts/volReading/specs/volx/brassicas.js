// Extra (not a Vol test): "Brassicas" — Passage 1, Q1–13, sent by thầy as photos 2026-12-04 (P2/P3 of the same paper = bank
// "A new look for Talbot Park" (Vol 5 - Test 8) and "200 Years of Australian Landscapes…" (Vol 9 - Test 8): same text, same
// questions, same keys → not seeded again). Not in the bank (fresh dump 2026-12-04). No key printed, none online → key from the text.
// SOURCE FIX: the photo's page 1 ends "Kohlrabi … the greater width of its stem, was known in late-nineteenth-century Germany.
// Brussels sprouts, on the other hand, were not widely cultivated until the mid-nineteenth century." and page 2 then starts mid-
// sentence "fifteenth-century northern Europe, and was first described by … Pierandrea Mattioli". The inserted sentence contradicts
// page 2 (sprouts "only became widely known during the twentieth century") and the table row (kohlrabi "originated in northern
// Europe and spread around the Mediterranean"). The passage is adapted from Oxford Plants 400 "Brassica oleracea" (kohlrabi first
// described by Mattioli 1554, not grown extensively in England until the late nineteenth century) → joined as "…its stem, was
// known in fifteenth-century northern Europe, and was first described by …". No answer depends on the dropped words.
const { tfng, table } = require('../../vr_build');
module.exports = {
  vol: 'x', test: 6, part: 1, title: 'Brassicas', text: 'brassicas.txt', lettered: false,
  tags: ['extra-reported'],
  groups: [
    tfng(1, [
      'Every kind of Brassica now available has been developed from the same wild cabbage species.',
      'Today’s cabbages have larger leaves than those grown in the past.',
      'The flower formations of cauliflowers and broccoli were originally produced by selective breeding.',
      'Charles Darwin felt that botanists should pay less attention to cultivated plants and more to wild plants.',
      'Over the last century, knowledge about the history of Brassicas has come from a number of different sources.',
    ]),
    table(6, 13, ['Species of Brassica', 'Description and features', 'History and use'], [
      ['kales', 'have dark green loose leaves', '• one of the earliest species of Brassica to be __Q6__<br>• originated in the Mediterranean and Asia Minor'],
      ['headed cabbages', 'have tightly packed leaves which are not harmed by cold weather', '• there are no correct __Q7__ of the cabbage from before 1536<br>• they were introduced to North America from France in 1541'],
      ['kohlrabi', 'has a thick __Q8__', '• originated in northern Europe and spread around the Mediterranean'],
      ['Calabrese broccoli', 'has a large green head', '• has become the most popular variety among __Q9__'],
      ['Brussels sprouts', 'consist of the __Q10__ of the plant', '• only became widely known in the 20th century'],
      ['mustard', 'contains oils which defend it against __Q11__', '—'],
      ['oilseed rape', 'has bright yellow flowers', '• __Q12__ has recently increased<br>• used as a source of oil and to feed animals<br>• also used for __Q13__ on plant breeding'],
    ], { instruction: 'Complete the table below. Choose ONE WORD ONLY from the passage for each answer. Write your answers in boxes 6–13 on your answer sheet.' }),
  ],
  key: { 1: 'TRUE', 2: 'NOT GIVEN', 3: 'TRUE', 4: 'FALSE', 5: 'TRUE',
    6: 'cultivated', 7: 'descriptions', 8: 'stem', 9: 'westerners', 10: 'buds', 11: 'insects', 12: 'production', 13: 'research' },
  expl: {
    1: ['Mọi loại Brassica hiện có đều được phát triển từ cùng một loài bắp cải dại.', 'Đoạn 2',
      '“The diversity of Brassicas we see today is the result of selective breeding at different times by different cultures, but they are all ultimately descended from one type of wild cabbage.”',
      '“all ultimately descended from one type of wild cabbage” = every kind … developed from the same wild cabbage species → TRUE'],
    2: ['Bắp cải ngày nay có lá to hơn bắp cải trồng trước đây.', 'Đoạn 2',
      '“Variations in leaf form produced the tightly packed heads of today\'s cabbages and also other species with loose heads”',
      'Bài chỉ nói hình dạng lá thay đổi tạo ra bắp cuốn chặt hay lỏng; không so sánh kích thước lá xưa và nay → NOT GIVEN'],
    3: ['Các dạng hoa của súp lơ trắng và bông cải xanh ban đầu được tạo ra nhờ chọn giống.', 'Đoạn 2',
      '“the development through selective breeding of various flower formations resulted in cauliflowers and broccolis.”',
      'Các dạng hoa được phát triển qua chọn giống, tạo ra súp lơ và bông cải → TRUE'],
    4: ['Charles Darwin cho rằng các nhà thực vật học nên ít chú ý đến cây trồng và chú ý nhiều hơn đến cây hoang dã.', 'Đoạn 3',
      '“he complained that botanists had generally neglected cultivated varieties.”',
      'Darwin phàn nàn rằng giới thực vật học đã bỏ bê các giống cây trồng — tức ông muốn họ chú ý NHIỀU hơn đến cây trồng, ngược với câu hỏi → FALSE'],
    5: ['Trong thế kỷ qua, hiểu biết về lịch sử Brassica đến từ nhiều nguồn khác nhau.', 'Đoạn 3',
      '“in the course of the past hundred years or so, developments in areas as diverse as physics, genetics and computing have all contributed data to the search for the origins of Brassicas.”',
      '“the past hundred years” = the last century; vật lý, di truyền học, tin học = a number of different sources → TRUE'],
    6: ['Cải xoăn: một trong những loài Brassica sớm nhất được ______.', 'Đoạn 4',
      '“Kales, with their dark green, loose leaves, are the most ancient Brassica species. They were among the first to have been cultivated in the eastern Mediterranean and Asia Minor”',
      '“among the first to have been cultivated” = one of the earliest … to be ___ → cultivated'],
    7: ['Bắp cải cuộn: không có ______ chính xác nào về loại bắp cải này từ trước năm 1536.', 'Đoạn 5',
      '“since no accurate descriptions have survived, it is difficult to be sure whether or not they were known in the fourteenth and fifteenth centuries. But in 1536, the Frenchman Jean Ruel wrote about a species that was clearly a headed cabbage”',
      '“no accurate descriptions” = no correct ___; mô tả rõ ràng đầu tiên là của Jean Ruel năm 1536 → descriptions'],
    8: ['Su hào: có ______ dày.', 'Đoạn 6',
      '“Kohlrabi, which is distinguished from other forms of Brassica by the greater width of its stem”',
      '“the greater width of its stem” = has a thick ___ → stem'],
    9: ['Bông cải Calabrese: trở thành giống phổ biến nhất đối với ______.', 'Đoạn 6',
      '“today the Calabrese type, with its large green head, is the type of broccoli most frequently consumed by westerners.”',
      '“most frequently consumed by” = the most popular variety among → westerners'],
    10: ['Cải Brussels: gồm ______ của cây.', 'Đoạn 6',
      '“Brussels sprouts, where the part of the plant consumed is the large lateral buds on the plant stems”',
      'Phần ăn được là các chồi bên lớn; bảng chỉ cho MỘT từ → buds'],
    11: ['Mù tạt: chứa dầu giúp bảo vệ nó khỏi ______.', 'Đoạn 7',
      '“it is the chemicals in mustard oils, which were evolved to protect the Brassicas from attack by insects”',
      '“protect … from attack by” = defend it against → insects'],
    12: ['Cải dầu: ______ đã tăng gần đây.', 'Đoạn 8',
      '“In the early 1960s, global oilseed rape production was just under 4 million tonnes; by 2012 this had risen to approximately 65 million tonnes.”',
      'Sản lượng tăng từ gần 4 lên khoảng 65 triệu tấn (risen = increased) → production'],
    13: ['Cải dầu cũng được dùng cho ______ về chọn tạo giống cây.', 'Đoạn 8',
      '“Furthermore, oilseed rape has become important in research being carried out in the area of plant breeding.”',
      '“research … in the area of plant breeding” = ___ on plant breeding → research'],
  },
};
