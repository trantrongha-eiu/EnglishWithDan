// What the Teacher's Books don't give in a web-ready shape, keyed
// "<book>-<lesson>-<exercise>" (1-05-1, 3-A-3):
//   EX    the whole exercise authored here (open questions turned into multiple
//         choice, "write D or S" into sorting…) — title + instruction still come
//         from the Student's Book unless given
//   NOTES one Vietnamese explanation per numbered item
//   SENT  "write N sentences" exercises: slots + target structures
//   PARA  minimum words where the book's instruction gives none
//   IDEAS category names of a "Step 2. Brainstorm" sorting exercise
'use strict';

const { M, T, E, C, X, O } = require('../speakingBooks/dsl');

const S = 'x'; // stage is set by build.js
const mcq = (rows, instruction) => ({ ...M(S, undefined, instruction, rows) });
const typed = (rows, instruction) => ({ ...T(S, undefined, instruction, rows) });
const fix = (rows, instruction) => ({ ...E(S, undefined, instruction, rows) });
const sort = (cats, rows, instruction) => ({ ...C(S, undefined, instruction, cats, rows) });
const match = (rows, instruction) => ({ ...X(S, undefined, instruction, rows) });
const order = (rows, instruction) => ({ ...O(S, undefined, instruction, rows) });

const EX = {
  // ───────────── Book 1 ─────────────
  '1-01-1': mcq([
    ['What type of chart is it?', 'a bar chart', ['a line graph', 'a pie chart', 'a table'], 'Số liệu thể hiện bằng các cột → bar chart.'],
    ['What year is it about?', '2021', ['2012', '2010–2021', '2020'], 'Tiêu đề ghi in 2021: chỉ có một năm.'],
    ['What is the unit?', 'per cent (%)', ['people', 'tonnes', 'dollars'], 'Trục đứng tính bằng phần trăm.'],
    ['Which city recycled the most paper?', 'Osaka, at nearly 80%', ['Osaka, at nearly 40%', 'the city with the lowest paper column', 'all three cities recycled the same share'], 'Nhìn nhóm cột paper: cột của Osaka cao nhất, gần 80%.'],
  ], 'Look at the chart. Choose the correct answer.'),
  '1-01-2': sort({ D: 'Dynamic', S: 'Static' }, [
    ['The line graph shows the number of visitors to three museums between 1990 and 2015.', 'D', 'between 1990 and 2015: nhiều năm → dynamic.'],
    ['The pie chart shows household spending in Japan in 2018.', 'S', 'Chỉ có một năm (2018) → static.'],
    ['The table shows the average rainfall in four cities in 2020.', 'S', 'Chỉ có một năm (2020), so sánh các thành phố với nhau.'],
    ['The bar chart shows car sales from 2005 to 2020.', 'D', 'from 2005 to 2020: nhiều năm → dynamic.'],
  ], 'Is the chart dynamic or static?'),
  '1-05-1': typed([
    ['increase → ____', ['increased'], 'Động từ có quy tắc.'],
    ['rise → ____', ['rose'], 'Bất quy tắc: rise – rose – risen.'],
    ['grow → ____', ['grew'], 'Bất quy tắc: grow – grew – grown.'],
    ['peak → ____', ['peaked'], 'Động từ có quy tắc.'],
    ['fall → ____', ['fell'], 'Bất quy tắc: fall – fell – fallen.'],
    ['drop → ____', ['dropped'], 'Có quy tắc, gấp đôi p trước -ed.'],
    ['remain → ____', ['remained'], 'Động từ có quy tắc.'],
    ['hit → ____', ['hit'], 'Bất quy tắc: hit – hit – hit.'],
  ]),
  '1-05-5': match([
    ['A–C', 'rose slightly', 'Đường đi lên một chút.'],
    ['C–D', 'dropped sharply', 'Đường đi xuống rất dốc.'],
    ['D–E', 'remained stable', 'Đường nằm ngang.'],
    ['E–G', 'increased sharply', 'Đường đi lên rất dốc.'],
    ['G', 'reached a peak', 'Điểm cao nhất.'],
    ['G–L', 'fluctuated', 'Lên xuống nhiều lần.'],
    ['J', 'hit the lowest point', 'Điểm thấp nhất.'],
    ['L–N', 'fell gradually', 'Đi xuống từ từ.'],
  ], 'Match each part of the line with a description.'),
  '1-06-1': mcq([
    ['Which is the best topic sentence for a paragraph about the **advantages** of online learning?', 'One of the main advantages of online learning is its flexibility and convenience.',
      ['Online learning is very popular nowadays.', 'Online learning has some disadvantages that cannot be ignored.', 'Many students prefer studying in traditional classrooms.'],
      'Câu chủ đề phải nói rõ đoạn viết về ưu điểm nào. Câu “very popular” quá chung, hai câu còn lại nói về mặt khác.'],
  ], 'Choose the best topic sentence.'),
  '1-06-2': order([['Put the sentences in order to make a paragraph.', [
    'One of the main advantages of smartphones is that they make communication easy.',
    'This is because people can send messages and make video calls anywhere.',
    'As a result, families who live far apart can stay close.',
    'For example, a student in Canada can talk to her parents in Hue every evening.',
  ], 'Khung đoạn: ý chính → lý do (This is because) → kết quả (As a result) → ví dụ (For example).']], 'Drag the sentences into the right order.'),
  '1-10-1': sort({ A: 'Agree', D: 'Disagree' }, [
    ['Workers have more time to rest, so they feel less stressed.', 'A', 'Lợi ích cho sức khỏe → đồng ý với tuần làm việc ngắn hơn.'],
    ['Hospitals and shops cannot close for three days.', 'D', 'Một khó khăn của tuần làm việc ngắn.'],
    ['Workers who are not tired make fewer mistakes.', 'A', 'Lợi ích cho công việc.'],
    ['Small companies may have to pay for more staff.', 'D', 'Chi phí tăng cho công ty nhỏ.'],
    ['People can spend more time with their children.', 'A', 'Lợi ích cho gia đình.'],
    ['Doing five days of work in four days is tiring.', 'D', 'Việc dồn lại làm người lao động mệt hơn.'],
  ], 'Read each reason about a shorter working week. Does it support Agree or Disagree?'),
  '1-09-1': sort({ I: 'Introduction', O: 'Overview', X: 'Not suitable for either' }, [
    ['The bar chart illustrates how many people visited three museums in 2015.', 'I', 'Viết lại đề bằng từ khác → Introduction.'],
    ['Overall, the number of visitors to all three museums increased.', 'O', 'Nêu xu hướng chung, không có số liệu → Overview.'],
    ['Overall, the number of visitors rose from 5 million to 15 million.', 'X', 'Overview không có số liệu.'],
    ['The table gives information about how much money families spent on food in 2010.', 'I', 'Viết lại đề → Introduction.'],
    ['I think museums are very interesting.', 'X', 'Task 1 không nêu ý kiến.'],
  ], 'Is each sentence an introduction, an overview, or not suitable for either?'),
  '1-11-1': mcq([
    ['Which two foods increased?', 'fish and chips and hamburgers', ['fish and chips and pizza', 'hamburgers and pizza'], 'Hai đường đi lên là fish and chips và hamburgers.'],
    ['Which food decreased?', 'pizza', ['fish and chips', 'hamburgers'], 'Pizza bắt đầu cao nhất rồi đi xuống.'],
    ['Which food was the most popular in 1970? And in 1990?', 'pizza in 1970; fish and chips in 1990', ['fish and chips in 1970; pizza in 1990', 'pizza in both years', 'hamburgers in 1970; fish and chips in 1990'], 'So điểm đầu và điểm cuối của ba đường. Đây cũng là ý cho Overview.'],
  ], 'Look at the graph. Choose the correct answer.'),
  '1-11-2': mcq([
    ['Fish and chips: which figures do you need?', '1970: 75 g · 1985: 300 g · 1990: 500 g', ['1975: 100 g · 1980: 150 g', 'all five figures'], 'Lấy điểm đầu, điểm thay đổi mạnh và điểm cuối. Bỏ 1975 và 1980.'],
    ['Hamburgers: which figures do you need?', '1970: 30 g · 1985: 120 g · 1990: 280 g', ['1975: 50 g · 1980: 80 g', 'only 1990: 280 g'], 'Điểm đầu, điểm giữa đáng chú ý và điểm cuối.'],
    ['Pizza: which figures do you need?', '1970: 310 g · 1985: 200 g · 1990: 220 g', ['1975: 280 g · 1980: 220 g', 'only 1970: 310 g'], 'Pizza chạm đáy năm 1985 rồi tăng nhẹ, nên cần cả ba mốc.'],
    ['Which two years can you leave out for all three foods?', '1975 and 1980', ['1970 and 1990', '1985 and 1990'], 'Hai năm này không có điểm cao nhất, thấp nhất hay bước ngoặt nào.'],
  ], 'Choose the data you need for the Body paragraphs.'),
  '1-12-1': sort({ AD: 'Advantages & Disadvantages', OUT: 'Outweigh', AG: 'Agree or Disagree' }, [
    ['Many schools now offer online learning as an alternative to in-person classes. What are the advantages and disadvantages of this trend?', 'AD', 'What are the advantages and disadvantages → chỉ cần nêu hai mặt.'],
    ['Social media is now used all over the world to stay in touch with other people and to get news updates. Do the benefits of this trend outweigh the drawbacks?', 'OUT', 'Có outweigh → phải nói bên nào nhiều hơn.'],
    ['The working week should be shorter and workers should have a longer weekend. Do you agree or disagree?', 'AG', 'Do you agree or disagree → chọn một phía.'],
    ['The widespread use of smartphones and tablets has changed the way people communicate. Do the advantages of this development outweigh the disadvantages?', 'OUT', 'Có outweigh → phải nói bên nào nhiều hơn.'],
    ['Job satisfaction is more important than a high salary. Do you agree or disagree?', 'AG', 'Do you agree or disagree → chọn một phía.'],
  ], 'Read each question and find the essay type.'),
  '1-12-2': mcq([
    ['Which thesis statement fits an **advantages and disadvantages** essay about online learning?', 'This essay will examine both the advantages and disadvantages of online learning.',
      ['Online learning is better than in-person classes.', 'I strongly agree that online learning should replace traditional schools.', 'The government should invest more in online education.'],
      'Đề hỏi hai mặt nên câu luận điểm phải nhắc cả hai.'],
  ], 'Choose the best thesis statement.'),
  '1-12-3': mcq([
    ['“Do the advantages of this development outweigh the disadvantages?” What does this question ask you to do?', 'Say which side is stronger.',
      ['Write only about the advantages.', 'Discuss the views of two groups of people.', 'Give causes and solutions.'],
      'outweigh = lớn hơn, vượt hơn: phải kết luận bên nào mạnh hơn.'],
  ], 'Choose the correct answer.'),
  '1-13-1': mcq([
    ['The pie chart shows household spending in Korea in 2015.', 'Static — use “was”', ['Static — use “increased”', 'Dynamic — use “was”', 'Dynamic — use “increased”'], 'Một năm → static, không có thay đổi nên không dùng increased.'],
    ['The line graph shows rainfall in Hanoi from 1990 to 2020.', 'Dynamic — use “fluctuated”', ['Static — use “fluctuated”', 'Dynamic — use “had the highest”', 'Static — use “had the highest”'], 'Nhiều năm → dynamic, dùng động từ chỉ thay đổi.'],
    ['The table shows the number of cinemas in five cities in 2019.', 'Static — use “had”', ['Static — use “rose”', 'Dynamic — use “had”', 'Dynamic — use “rose”'], 'Một năm, so sánh năm thành phố → static.'],
  ], 'Is the chart static or dynamic, and which verb can you use?'),
  '1-15-1': typed([
    ['25% = ____', ['a quarter|one quarter|one-quarter']], ['51% = ____', ['just over half|just over a half|slightly over half']],
    ['74% = ____', ['nearly three-quarters|nearly three quarters|just under three-quarters|just under three quarters|almost three-quarters|almost three quarters']],
    ['32% = ____', ['nearly a third|just under a third|almost a third|nearly one third|just under one third|nearly one-third|just under one-third|almost one third']],
    ['10% = ____', ['one in ten|a tenth|one tenth|one-tenth']],
  ], 'Write each percentage in words (a quarter, just over half, nearly …).'),
  // ───────────── Book 2 ─────────────
  '2-02-1': sort({ 1: 'Type 1: Advantages & Disadvantages', 2: 'Type 2: Agree or Disagree', 3: 'Type 3: Discuss Both Views', 4: 'Type 4: Cause & Solution', 5: 'Type 5: Effect & Solution', 6: 'Type 6: Cause & Effect', 7: 'Type 7: Positive or Negative Development' }, [
    ['Some people believe that governments should build more sports facilities to train top athletes for international competitions such as the Olympic Games. Others think it is better to build sports facilities that ordinary people can use. Discuss both views and give your own opinion.', '3', 'Discuss both views → dạng 3.'],
    ['Many governments are promoting the use of electric vehicles to combat air pollution and reduce carbon emissions. Is this a positive or negative development?', '7', 'positive or negative development → dạng 7.'],
    ['Stress-related mental illnesses and anxiety disorders have become increasingly prevalent in modern society. What are the primary causes of this issue, and what solutions can be implemented to improve public mental well-being?', '4', 'causes + solutions → dạng 4.'],
    ['The number of students dropping out of university is increasing in many countries. What are the causes of this problem, and what effects does it have on individuals and society?', '6', 'causes + effects → dạng 6.'],
    ['In modern cities, fewer citizens choose to walk or cycle for daily short-distance journeys. What effects does this shift produce, and how can urban planners encourage non-motorized travel?', '5', 'effects + how can … encourage (= solutions) → dạng 5.'],
    ['Some people believe that it is better for an individual to be unemployed than to stay in a job that they do not enjoy. To what extent do you agree or disagree?', '2', 'To what extent do you agree or disagree → dạng 2.'],
    ['Nowadays, an increasing number of people use smartwatches and health-tracking applications to monitor their daily physical condition. Do the advantages of this trend outweigh the disadvantages?', '1', 'advantages outweigh the disadvantages → dạng 1.'],
  ], 'Read each question and find its essay type.'),
  '2-11-1': mcq([
    ['____ 1990, the old market ____ demolished, so there was space for a park.', 'By … had been', ['In … had been', 'By … was', 'Between … was'], 'By + năm: đến năm đó việc đã xong → Past Perfect (had been + V3).'],
    ['____ 1970, there ____ only one road through the village.', 'In … was', ['By … was', 'In … had been', 'Between … was'], 'In + năm: tình trạng tại một thời điểm → Past Simple.'],
    ['____ 1970 and 1990, two hotels ____ built near the beach.', 'Between … were', ['By … had been', 'In … were', 'Between … had been'], 'Between … and: trong khoảng thời gian → Past Simple.'],
  ], 'Choose the words that complete the sentence.'),
  '2-15-2': order([['Look at the frog diagram. Put the stages in order.', [
    'A frog lays a large number of eggs in water.',
    'The embryos inside the eggs develop into tadpoles.',
    'The tadpole becomes longer and swims in the water.',
    'Its front legs appear, and it starts to use its lungs.',
    'The young frog leaves the water, but it still has a tail.',
    'The adult frog lives on land.',
  ], 'Đi theo mũi tên từ trứng → nòng nọc → ếch non (còn đuôi) → ếch trưởng thành.']], 'Drag the sentences into the right order.'),
  '2-A-4': mcq([
    ['What are the causes of this problem, and what can be done to solve it?', 'Cause & Solution — Body 1: causes / Body 2: solutions', ['Cause & Effect — Body 1: causes / Body 2: effects', 'Effect & Solution — Body 1: effects / Body 2: solutions'], 'causes + what can be done.'],
    ['Is this a positive or negative development?', 'Positive or Negative Development — Body 1: two reasons / Body 2: the other side and your answer', ['Discuss Both Views — Body 1: view 1 / Body 2: view 2', 'Advantages & Disadvantages — Body 1: advantages / Body 2: disadvantages'], 'Phải đánh giá xu hướng tốt hay xấu.'],
    ['Discuss both views and give your own opinion.', 'Discuss Both Views — Body 1: view 1 / Body 2: view 2', ['Agree or Disagree — Body 1: reason 1 / Body 2: reason 2', 'Cause & Effect — Body 1: causes / Body 2: effects'], 'Mỗi thân bài một quan điểm.'],
    ['What are the causes of this, and what effects does it have?', 'Cause & Effect — Body 1: causes / Body 2: effects', ['Cause & Solution — Body 1: causes / Body 2: solutions', 'Effect & Solution — Body 1: effects / Body 2: solutions'], 'causes + effects, không hỏi giải pháp.'],
    ['Do the advantages outweigh the disadvantages?', 'Advantages & Disadvantages — Body 1: advantages / Body 2: disadvantages', ['Agree or Disagree — Body 1: reason 1 / Body 2: reason 2', 'Discuss Both Views — Body 1: view 1 / Body 2: view 2'], 'Nhớ nói bên nào lớn hơn.'],
  ], 'Choose the essay type and what goes in Body 1 and Body 2.'),
  // ───────────── Book 3 ─────────────
  '3-01-2': mcq([
    ['How many different ways of talking about the future are there in the sample essay?', 'seven', ['three', 'four', 'five'], 'is predicted to, is expected to, growth is forecast, is projected to, is likely to, is set to, will have overtaken.'],
    ['Which form means that something will be finished before a time in the future?', 'will have overtaken', ['is likely to', 'is projected to', 'is set to'], 'will have + V3: xong trước một mốc trong tương lai.'],
    ['Which form uses a noun as the subject instead of the group itself?', 'growth is forecast', ['is expected to', 'is set to', 'is predicted to'], 'Danh từ growth làm chủ ngữ + is forecast.'],
  ], 'Find every way of talking about the future in the sample essay. Then choose the correct answer.'),
  '3-02-1': mcq([
    ['Which paragraph is band 7?', 'B', ['A'], 'Đoạn B có một ý và phát triển ý đó đến cùng. Đoạn A có bốn ý nhưng gần như không ý nào được giải thích.'],
    ['In paragraph B, which words give the **why**?', 'staff no longer travel to an office', ['those who live in the suburbs', 'eat breakfast with their children', 'which strengthens family relationships'], 'Because mở đầu lý do.'],
    ['In paragraph B, which words give the **so what**?', 'gain up to two hours a day … which strengthens family relationships', ['staff no longer travel to an office', 'the main benefit of working from home', 'those who live in the suburbs'], 'Kết quả: có thêm thời gian, rồi gia đình gắn bó hơn.'],
    ['In paragraph B, what is the **example**?', 'parents eating breakfast with their children or helping with homework', ['staff who travel to an office', 'people who live in the suburbs', 'fewer cars on the road'], 'Ví dụ cụ thể: ai, làm gì.'],
  ], 'Read the two paragraphs. Then choose the correct answer.'),
  '3-03-1': mcq([
    ['The share of women rose from 20% to 30%. It increased by 10%.', 'Wrong → It increased by ten percentage points.', ['Correct', 'Wrong → It increased by 30%.', 'Wrong → It doubled.'], 'Từ 20% lên 30% là tăng 10 điểm phần trăm (và tăng 50% so với ban đầu).'],
    ['The figure fell from 60% to 20%. It fell to a third of its original level.', 'Correct', ['Wrong → It fell by a third.', 'Wrong → It halved.'], '20 = 1/3 của 60: fell to a third. (fell by a third = chỉ còn 40%.)'],
    ['The share of coal fell from 50% to 25%. It halved.', 'Correct', ['Wrong → It fell by 25%.', 'Wrong → It doubled.'], '25 là một nửa của 50.'],
    ['The figure rose from 5% to 15%. It rose by three times.', 'Wrong → It trebled.', ['Correct', 'Wrong → It rose by 10%.', 'Wrong → It doubled.'], 'Gấp ba: It trebled / It was three times as high.'],
  ], 'Two of the four sentences describe the data wrongly. Choose “Correct” or the right correction.'),
  '3-04-2': mcq([
    ['The introduction does not answer one part of the question. Which part?', 'whether there are more advantages or more disadvantages', ['which countries the essay is about', 'what living with parents means', 'how many people live with their parents'], 'Ý kiến chỉ xuất hiện ở kết bài. Nên thêm vào mở bài.'],
    ['Which words show that an advantage is developed, not only listed?', 'thereby improving work–life balance', ['To begin with', 'In addition', 'One of the most significant advantages'], 'thereby + V-ing nêu kết quả của ý. Tương tự: allowing parents to …; which plays a crucial role in …'],
    ['In the last sentence, where does the writer say the advantages are strongest?', 'in cultures where family cohesion and mutual assistance are highly valued', ['in rich countries', 'in families without children', 'in big cities'], 'particularly in cultures where … giới hạn phạm vi của ý kiến.'],
  ], 'Read the model essay again. Then choose the correct answer.'),
  '3-05-1': sort({ OK: '✔ You can write this in Task 1', NO: '✘ Do not write this in Task 1' }, [
    ['Coffee prices rose sharply after 2020.', 'OK', 'Sự thật đọc được từ biểu đồ.'],
    ['Coffee prices rose because of bad weather in Brazil.', 'NO', 'Biểu đồ không cho biết nguyên nhân.'],
    ['In 2022, Brazil exported more coffee than Colombia and Ethiopia combined.', 'OK', 'Tính được từ số liệu: 2.2 so với 1.0.'],
    ['Vietnam should plant more coffee.', 'NO', 'Ý kiến cá nhân.'],
  ], 'Which sentences can you write in Task 1?'),
  '3-06-1': mcq([
    ['What is the writer’s position?', 'He disagrees: printed books and newspapers are unlikely to disappear.', ['He completely agrees with the statement.', 'He does not give an opinion.', 'He thinks only newspapers will disappear.'], 'Câu luận điểm: printed materials are unlikely to vanish.'],
    ['Which sentence answers people who disagree with the writer?', 'While some may argue that digital distribution is inherently cheaper, this perspective fails to take into account …', ['A further consideration is that not all online content will remain free.', 'For instance, many universities still require students to work from printed course readers …', 'This can be attributed to the fact that printed pages create a focused … environment.'], 'While some may argue that … nêu ý phía bên kia rồi phản bác. Câu Admittedly … nevertheless … cũng làm việc này.'],
    ['How does the conclusion say the position again without copying the thesis?', '“unlikely to vanish” becomes “will not disappear entirely”', ['It repeats the thesis word for word.', 'It changes to the opposite position.', 'It gives a new reason.'], 'Cùng ý, khác từ.'],
  ], 'Read the model essay again. Then choose the correct answer.'),
  '3-08-2': mcq([
    ['Which view does the writer agree with, and where do you first see this?', 'the second view — in the last sentence of the introduction', ['the first view — in the introduction', 'the second view — only in the conclusion', 'neither view'], 'why I side with the latter: người đọc biết ngay lập trường từ mở bài.'],
    ['How does the writer show in Body 1 that the ideas belong to other people?', '“why some people support …”; “One major reason is that …”', ['“Personally, I believe that …”', '“In conclusion, …”', '“I side with …”'], 'Không dùng I trong đoạn trình bày quan điểm của người khác.'],
    ['Which sentence in Body 2 is the strongest argument?', 'A more fundamental objection is that a large share of urban emissions originates from industry …', ['On the other hand, critics argue that car-free days alone cannot address the root causes …', 'For example, in many large cities the air quality index recovers within a day or two.'], 'Vì ngay cả lệnh cấm vĩnh viễn cũng không giải quyết được phần lớn vấn đề.'],
  ], 'Read the model essay again. Then choose the correct answer.'),
  '3-09-1': mcq([
    ['How many chairs are there around the tables in each plan?', 'Plan A: 10; Plan B: 18', ['Plan A: 18; Plan B: 10', 'Plan A: 9; Plan B: 18', 'Plan A: 10; Plan B: 12'], 'Plan A: 3 + 3 + 4 = 10. Plan B: 6 + 6 + 6 = 18.'],
    ['Where is morning tea served in Plan A?', 'on a long table along the back wall', ['on an L-shaped table in the front left-hand corner', 'on a round table in the middle', 'next to the whiteboard'], 'Ở Plan A là bàn dài sát tường sau.'],
    ['Where is morning tea served in Plan B?', 'on an L-shaped table in the front left-hand corner', ['on a long table along the back wall', 'on a long table next to the door', 'outside the room'], 'Ở Plan B là bàn chữ L ở góc trước bên trái.'],
    ['What is the same in both plans?', 'three tables, a door in the front right-hand corner and a whiteboard at the front', ['the number of chairs', 'the position of the tea table', 'the number of chairs and the tea table'], 'Nêu một câu về điểm giống nhau để người đọc thấy bạn so sánh hai sơ đồ.'],
  ], 'Look at the two plans. Then choose the correct answer.'),
  '3-10-1': mcq([
    ['Which cause does “redesigning urban spaces” solve?', 'technology has replaced walking in daily life', ['long working days', 'unhealthy food', 'expensive sports clubs'], 'Thành phố dễ đi bộ, đạp xe → vận động trở lại trong sinh hoạt hằng ngày.'],
    ['Which cause do “flexible hours or on-site fitness facilities” solve?', 'the length of the modern working day', ['the influence of technology on everyday routines', 'traffic congestion', 'air pollution'], 'Giải pháp cho người ngồi làm việc cả ngày và kiệt sức vào buổi tối.'],
    ['Which phrase compares the present with the past?', 'Unlike in the past, when manual labour was common, …', ['If this pattern continues, …', 'Another significant contributor is …', 'If widely implemented, …'], 'Unlike in the past, when …, most jobs today …'],
    ['Does the conclusion treat both solutions equally?', 'No. It chooses the most effective one.', ['Yes. It says both are equally important.', 'No. It adds a third solution.', 'It does not mention any solution.'], 'Kết bài chọn một giải pháp hiệu quả nhất.'],
  ], 'Read the model essay again. Then choose the correct answer.'),
  '3-12-2': mcq([
    ['Which two effects does the writer choose, and how are they different?', 'cognitive performance (mind) and physical health (body)', ['stress and anxiety', 'poor sleep and long working hours', 'bad grades and costly errors at work'], 'Hai ý khác loại nên không trùng nhau.'],
    ['Which solution depends on individuals, and which one depends on companies?', 'Individuals: fixed sleep times. Companies: limiting after-hours emails.', ['Individuals: limiting after-hours emails. Companies: fixed sleep times.', 'Both depend on individuals.', 'Both depend on companies.'], 'Cá nhân: ngủ và dậy đúng giờ. Công ty: hạn chế email ngoài giờ.'],
    ['Find one short conditional (If + V3).', 'If implemented on a large scale, such measures could …', ['If this situation continues over months, it may lead to …', 'when rest is cut short, concentration … decline'], 'If + V3 = If (they are) implemented …'],
  ], 'Read the model essay again. Then choose the correct answer.'),
  '3-13-1': mcq([
    ['Which figures do you need for the **bus**?', '42 (1990) and 18 (2020)', ['every figure from 1990 to 2020', 'only 18 (2020)'], 'Bus giảm đều: chỉ cần điểm đầu và điểm cuối.'],
    ['Which figures do you need for the **car**?', '30 (1990), 50 (2005) and 35 (2020)', ['30 (1990) and 35 (2020) only', '50 (2005) only'], 'Car có đỉnh năm 2005, nên cần thêm điểm giữa.'],
    ['Which figures do you need for the **metro**?', '8 (1990), 18 (2005) and 39 (2020)', ['every figure from 1990 to 2020', '8 (1990) only'], 'Điểm đầu, điểm giữa và điểm cuối của mức tăng mạnh nhất.'],
    ['What is the best grouping?', 'Body 1: bus and car · Body 2: metro and bicycle', ['Body 1: the introduction · Body 2: all four', 'Body 1: only the bus · Body 2: the other three with every figure'], 'Bus và car là hai phương tiện chính lúc đầu. Metro và bicycle đi theo hai hướng ngược nhau.'],
  ], 'Look at the graph. Choose the numbers and the grouping that you will use.'),
  '3-14-2': mcq([
    ['How does Body 2 connect to Body 1?', 'It starts from the result of Body 1: readers are now used to short-form content.', ['It starts a completely new topic.', 'It repeats the two causes.', 'It gives solutions to the causes.'], 'The effects of this shift …; Readers accustomed to short-form content …: chuỗi nguyên nhân → hậu quả liền mạch.'],
    ['Which effect is immediate, and which is long-term?', 'Immediate: shorter attention span. Long-term: narrower vocabulary and weaker critical thinking.', ['Immediate: weaker critical thinking. Long-term: shorter attention span.', 'Both effects are immediate.'], 'the long-term implications may include … báo hiệu ảnh hưởng lâu dài.'],
    ['Does the writer give solutions?', 'No. This essay type does not ask for them.', ['Yes, in Body 2.', 'Yes, a full paragraph in the conclusion.'], 'Dạng Cause & Effect không hỏi giải pháp.'],
  ], 'Read the model essay again. Then choose the correct answer.'),
  '3-15-1': mcq([
    ['The table shows the number of visitors to five museums in 2019.', 'Static · Past Simple · Body 1: the busier museums / Body 2: the quieter ones', ['Dynamic · Past Simple · Body 1: up / Body 2: down', 'Static · Present Simple Passive · Body 1: first half / Body 2: second half'], 'Một năm đã qua → static, Past Simple. Nhóm bảo tàng đông khách / ít khách.'],
    ['The plans show a school library now and after its redevelopment.', 'Layout · Present Simple and will be + V3 · Body 1: the biggest changes / Body 2: the rest', ['Process · Present Simple Passive · Body 1: first half / Body 2: second half', 'Layout · Past Simple only · Body 1: now / Body 2: the past'], 'now + after its redevelopment → hiện tại và tương lai.'],
    ['The graph shows water use in three countries from 1990, with projections to 2050.', 'Dynamic with projections · Past Simple and is projected to · Body 1: the past / Body 2: the future', ['Static · Past Simple · Body 1: high / Body 2: low', 'Dynamic · Past Simple only · Body 1: the past / Body 2: the future'], 'Cũng có thể chia thân bài theo nước.'],
    ['The diagram shows how paper is recycled.', 'Process · Present Simple Passive · Body 1: first half / Body 2: second half', ['Process · Past Simple · Body 1: causes / Body 2: effects', 'Mixed · Present Simple · Body 1: diagram / Body 2: table'], 'Quy trình luôn dùng thì hiện tại, phần lớn bị động.'],
    ['The charts show how students travelled to school in 1990 and 2020, and the average distance they travelled.', 'Mixed · Past Simple · Body 1: means of transport / Body 2: distance', ['Dynamic · is projected to · Body 1: 1990 / Body 2: 2050', 'Static · Present Simple · Body 1: 1990 / Body 2: 2020'], 'Hai nguồn số liệu → mỗi thân bài một nguồn.'],
  ], 'For each question, choose the type, the tense and what goes in Body 1 and Body 2. Try to answer in 60 seconds.'),
  '3-16-2': mcq([
    ['Which words show the **degree** of the writer’s opinion?', 'a largely positive development', ['Over the past two decades', 'a profound influence', 'gained considerable momentum'], 'largely = phần lớn là, không phải hoàn toàn.'],
    ['Which word in Body 2 shows that the writer is returning to his own opinion?', 'Nevertheless', ['Admittedly', 'As a result', 'often'], 'Admittedly nhượng bộ → Nevertheless quay lại ý mình.'],
    ['How does the conclusion link back to the two reasons in Body 1?', '“personal freedom” = flexibility; “the environment” = the environmental benefit', ['It gives two new reasons.', 'It only repeats the question.', 'It talks about team communication only.'], 'Lưu ý: mở bài lại ghi urban congestion. Khi viết, hãy cho ba chỗ này khớp nhau.'],
  ], 'Read the model essay again. Then choose the correct answer.'),
  '3-03-5': sort({ A: 'Advantages of private healthcare', D: 'Disadvantages of private healthcare' }, [
    ['Competition can shorten waiting times.', 'A'], ['It brings extra resources and new technology.', 'A'],
    ['It may put profit before patients’ needs.', 'D'], ['Poorer people may not be able to afford treatment.', 'D', 'Y tế công chữa cho mọi người dù giàu hay nghèo.'],
    ['Less attention is paid to preventing illness.', 'D', 'Y tế công chú trọng phòng bệnh hơn.'],
  ]),
  '1-05-7': typed([
    ['1,980 visitors = ____ 2,000 visitors', ['just under|nearly|about|almost']],
    ['20.4 million people = ____ 20 million people', ['just over|about']],
    ['4,950 tonnes = ____ 5,000 tonnes', ['just under|nearly|about|almost']],
  ]),
  '1-10-2': fix([
    ['I am agree that people should work less.', 'I agree that people should work less.', 'agree là động từ, không dùng am.'],
    ['I agree that working weeks should be shorter because workers need time to resting.', 'I agree that working weeks should be shorter because workers need time to rest.', 'need time to + động từ nguyên mẫu.'],
    ['I disagree that job satisfaction is more important than salary, because without money, peoples cannot survive.', 'I disagree that job satisfaction is more important than salary, because without money, people cannot survive.', 'people đã là số nhiều, không thêm s.'],
    ['In my opinion, I think long hours is bad for health.', 'In my opinion, long hours are bad for health.', 'Chọn In my opinion hoặc I think, không dùng cả hai. long hours số nhiều → are.', ['I think long hours are bad for health.']],
  ]),
  '1-A-3': fix([
    ['The number of tourists were 2 million in 2015.', 'The number of tourists was 2 million in 2015.', 'Chủ ngữ là the number, số ít.'],
    ['There were 40% of workers liked their jobs.', '40% of workers liked their jobs.', 'Không dùng There were với phần trăm khi câu đã có động từ liked.'],
    ['Although phones are useful, but they waste time.', 'Although phones are useful, they waste time.', 'Đã có Although thì bỏ but.', ['Phones are useful, but they waste time.']],
    ['Many people work from home, it reduces traffic.', 'Many people work from home, and it reduces traffic.', 'Hai câu không nối với nhau chỉ bằng dấu phẩy.', ['Many people work from home, so there is less traffic.', 'Many people work from home, which reduces traffic.', 'Many people work from home, so it reduces traffic.', 'Many people work from home, and this reduces traffic.', 'Many people work from home. It reduces traffic.']],
    ['I am agree with this opinion.', 'I agree with this opinion.', 'agree là động từ, không dùng am.'],
  ]),
  // "Edit a student's paragraph": sentence by sentence
  '3-04-7': fix([
    ['One of the main advantage of private hospitals are that patients do not have to wait long time.', 'One of the main advantages of private hospitals is that patients do not have to wait a long time.', '3 lỗi: One of + số nhiều (advantages); chủ ngữ là One → is; a long time.'],
    ['In many public hospitals, people who needs an operation must wait for several month.', 'In many public hospitals, people who need an operation must wait for several months.', '2 lỗi: people who need; several months.'],
    ['Private clinics have more staffs, so they can to treat patients quickly.', 'Private clinics have more staff, so they can treat patients quickly.', '2 lỗi: staff không thêm s; can + động từ nguyên mẫu.'],
    ['This helps patients return to work soon, it is good for the economy.', 'This helps patients return to work soon, which is good for the economy.', 'Không nối hai câu bằng dấu phẩy: dùng , which is.', ['This helps patients return to work soon, and it is good for the economy.', 'This helps patients return to work soon, and this is good for the economy.']],
  ], 'This paragraph has good ideas but **eight** mistakes. Correct it sentence by sentence.'),
  '3-14-7': fix([
    ['The lack of scientists have serious effects on society.', 'The lack of scientists has serious effects on society.', 'Chủ ngữ là The lack, số ít.'],
    ['Firstly, company cannot find enough engineers, so they must to hire people from other countries.', 'Firstly, companies cannot find enough engineers, so they must hire people from other countries.', '2 lỗi: companies; must + động từ nguyên mẫu.'],
    ['This lead to higher costs.', 'This leads to higher costs.', 'This + động từ thêm s.'],
    ['For example, many technology firms in my country pays foreign experts very high salary.', 'For example, many technology firms in my country pay foreign experts very high salaries.', '2 lỗi: firms … pay; salaries số nhiều.'],
    ['Secondly, the country becomes depend on others.', 'Secondly, the country becomes dependent on others.', 'become + tính từ: dependent on.'],
    ['In long term, new industries may move to abroad.', 'In the long term, new industries may move abroad.', '2 lỗi: In the long term; move abroad không có to.'],
  ], 'This paragraph has good ideas but **nine** mistakes. Correct it sentence by sentence.'),
};

const NOTES = {
  '1-01-3': ['electricity không đếm được.', 'tourists đếm được, số nhiều.', 'coffee không đếm được.', 'Đơn vị là %.', 'rice không đếm được.', 'houses đếm được, số nhiều.'],
  '1-01-4': ['Chủ ngữ the number số ít → was.', 'use → used.', 'There + users (số nhiều) → were.', 'have → had.', 'study → studied (y → ied).'],
  '1-01-8': ['water không đếm được → amount.', 'Chủ ngữ the number số ít → was.', 'cars đếm được → number.', 'In 2010 là quá khứ → used.', 'students số nhiều → There were.'],
  '1-02-1': ['Một chiếc điện thoại, số ít → helps.', 'teenagers số nhiều → spend.', 'Social media thường dùng như số ít → is.', 'Children số nhiều → need.', 'The number of … luôn là số ít → is.'],
  '1-02-2': ['Many + danh từ số nhiều.', 'Trước tính từ phải có be.', 'Không bắt đầu bằng Have; dùng There are.', 'help là động từ chính, không thêm are.', 'information không đếm được, không thêm s.', 'make + người + động từ nguyên mẫu (không to).'],
  '1-03-2': ['5,000 > 2,000.', '400 < 10,000.', 'Cao nhất trong bốn nước: so sánh nhất.', 'Thấp nhất trong bốn nước.'],
  '1-04-1': ['Vế sau là lý do.', 'Vế sau là kết quả.', 'Hai vế trái ngược nhau.', 'Hai vế trái ngược, đứng giữa câu.', 'Điều kiện: nếu … thì.'],
  '1-04-3': ['Đã có Although thì bỏ but.', 'Hai câu cần từ nối, không chỉ dấu phẩy.', 'Đã có Because thì bỏ so.', 'one of the + danh từ số nhiều.'],
  '1-05-2': ['Chỉ tăng 5%: thay đổi nhỏ.', 'Giữ nguyên suốt mười năm.', 'Gấp bốn lần trong một năm.', 'Lên xuống nhiều lần.', 'Giảm ba phần tư: giảm mạnh.'],
  '1-05-3': ['Sau động từ increased → trạng từ.', 'Trước danh từ fall → tính từ.', 'Sau động từ grew → trạng từ.', 'Trước danh từ increase → tính từ.'],
  '1-07-1': ['to + con số đến.', 'by + khoảng chênh lệch (150 − 100 = 50).', 'from … to …', 'by + khoảng chênh lệch (150 − 120 = 30).'],
  '1-07-2': ['From … to … cho thời gian; a drop of + mức giảm.', 'peaked at + con số; in + năm.', 'an increase in + thứ tăng.', 'fell by + mức giảm.', 'a peak of + con số; in + tháng.', 'remained stable at + con số.'],
  '1-07-4': ['an increase of + mức tăng.', 'peaked at; in + năm; fell to + con số đến.', 'from … to …', 'a fall in + thứ giảm.', 'increased by + mức tăng (25 − 20 = 5).'],
  '1-08-1': ['social media nói chung, không dùng mạo từ.', 'Một vấn đề, đếm được số ít.', 'children nói chung, số nhiều.', 'Internet luôn có the.', 'active bắt đầu bằng nguyên âm.', 'app bắt đầu bằng nguyên âm.'],
  '1-09-6': ['cars đếm được.', 'coffee không đếm được.', 'people đếm được, số nhiều.', 'money không đếm được.'],
  '1-A-1': ['coal không đếm được.', 'visitors đếm được.', 'the figure for + tên nước.', 'Đơn vị là %.', 'milk không đếm được.', 'Đơn vị là %.', 'accidents đếm được.', 'Đơn vị là %.', 'factories đếm được.', 'the figure for boys / for girls.'],
  '1-A-2': ['2 → 5 triệu: tăng.', '900 → 600: giảm.', 'Trước danh từ increase → tính từ.', 'Sau động từ → trạng từ.', 'by + mức chênh lệch.', 'peaked at + con số.', 'a fall in + thứ giảm.', 'from … to …', 'dropped to + con số đến.', 'while nối hai ý trái ngược.'],
  '2-03-2': ['account for là chủ động, không thêm is.', 'make up + % + of + tổng.', 'So sánh số liệu với số liệu: that for Melbourne.', 'be + the most popular: dùng is.'],
  '2-07-2': ['was built: bị động.', 'replaced by + vật thay thế; relocated to + chỗ mới.', 'cut down = chặt; make way for = nhường chỗ cho.', 'reopened = mở lại; was built.', 'converted into = chuyển thành.'],
  '2-10-6': ['because + mệnh đề (they do not have …).', 'Because of + danh từ (heavy traffic).', 'because of + danh từ (a lack of exercise).', 'because + mệnh đề (they are cheap).'],
  '2-12-6': ['Điều kiện loại 2: If + Past Simple, would + V.', 'built; would feel.', 'Vế chính đứng trước: would be … if … drove.'],
  '2-15-1': ['Ong cái tự đẻ trứng: chủ động.', 'Trứng được đẻ: bị động are laid.', 'hatch là nội động từ: luôn chủ động.', 'feed on: chủ động, số ít thêm s.', 'Its body changes; it becomes.'],
  '2-A-1': ['before + V-ing.', 'Nhà máy bị phá: bị động.', 'By + năm → Past Perfect.', 'Despite + cụm danh từ (its high price).', 'account for: chủ động.', 'hatch là nội động từ.', 'because of + cụm danh từ.', 'Điều kiện loại 2: would.', 'The more …, the better …', 'tank là nơi chốn, sau đó có đủ chủ ngữ + động từ → where.'],
  '2-A-3': ['One of the + danh từ số nhiều.', 'replace … by: replaced by.', 'Không nối hai câu bằng dấu phẩy: dùng , which.', 'According to + danh từ, + mệnh đề (bỏ say that).', 'Số lượng tự tăng: chủ động increased.'],
  '3-01-3': ['Mốc 2015 đã qua → Past Simple.', 'By 2035: xong trước mốc tương lai → will have + V3.', 'is expected to + V.', 'Danh từ làm chủ ngữ → is forecast.', 'Quá khứ stood; tương lai are likely to double.'],
  '3-A-1': ['By + năm tương lai → will have + V3.', '40 − 30 = 10 điểm phần trăm.', 'Not only đứng đầu → đảo trợ động từ.', 'stem from.', 'What … need + is.', 'If (it is) implemented.', 'the latter = cái sau.', 'be due to be + V3: thư viện được xây.', 'Có mệnh đề phía sau → While.', 'thereby + V-ing.'],
};

// also accepted, by item index
const ALSO = {
  '1-02-2': { 4: ['We can find much information online.', 'We can find lots of information online.', 'We can find information online.', 'We can find some information online.'], 3: ['Phones help people to talk to their friends.'] },
  '1-04-3': { 1: ['Although social media is fast, it is not always reliable.'], 2: ['Many people trust social media, so fake news spreads easily.'], 0: ['Online learning has many advantages, but it also has some disadvantages.'] },
  '2-03-2': { 2: ['The figure for Sydney is higher than the figure for Melbourne.'] },
  '2-A-3': { 1: ['The park was replaced with a car park.'], 2: ['Many people work from home, and this reduces traffic.', 'Many people work from home. This reduces traffic.'], 3: ['Experts say that sugar is harmful.', 'According to experts, sugar is harmful.'] },
};

const SENT = {
  '1-01-5': { slots: 4, min: 25, targets: ['The number of', 'There were', 'people used / people travelled'], check: ['2 câu cho Car, 2 câu cho Bus', 'Mỗi câu một kiểu khác nhau', 'Thì quá khứ'] },
  '1-01-6': { slots: 4, min: 30, targets: ['The number of international students', 'There were', 'studied in / chose to study in', 'had'], check: ['Mỗi nước một câu', 'Dùng cả ba kiểu câu', 'Thì quá khứ'] },
  '1-02-6': { slots: 6, min: 30, targets: ['mobile technology', 'digital devices', 'social networking sites', 'instant communication', 'face-to-face communication', 'screen time', 'digital addiction', 'stay connected with'], use: 4, check: ['3 điều tốt, 3 điều xấu', 'Dùng ít nhất 4 cụm từ trong bảng từ vựng', 'Câu nào cũng có chủ ngữ và động từ'] },
  '1-03-4': { slots: 5, min: 40, targets: ['higher than / lower than', 'compared to', 'while', 'By contrast'], check: ['4 câu theo cách 1–4', '1 câu theo một cách có dấu ★', 'Có số liệu trong câu'] },
  '1-04-7': { slots: 6, min: 45, targets: ['because', 'although', 'so', 'if'], use: 4, check: ['2 câu because, 2 câu although, 1 câu so, 1 câu if', 'Dùng ít nhất 3 cụm từ trong bảng từ vựng'] },
  '1-05-6': { slots: 5, min: 45, targets: ['rose / increased / grew', 'fell / dropped / decreased', 'remained stable', 'fluctuated', 'reached a peak / peaked'], use: 3, check: ['Mỗi phần một câu', 'Có chủ đề, năm và con số', 'Thì quá khứ'] },
  '1-07-6': { slots: 3, min: 30, targets: ['from', 'to', 'remained stable / remained unchanged'], check: ['Đủ ba giai đoạn', 'from … to … đúng chỗ', 'Thì quá khứ'] },
  '2-02-3': { slots: 3, min: 45, targets: ['because', 'As a result / so', 'For example / For instance'], check: ['Mỗi ô một ý: why? → so what? → example', 'Ví dụ có người thật, nơi chốn thật'] },
  '2-07-4': { slots: 5, min: 35, targets: ['was built', 'was cut down / were cut down', 'converted into / became', 'remained unchanged'], use: 2, check: ['3 thay đổi, 2 điều không đổi', 'Bị động quá khứ: was / were + V3'] },
  '2-07-5': { slots: 8, min: 70, targets: ['demolished / knocked down', 'was built / were built', 'cut down', 'replaced by', 'make way for', 'remained'], use: 4, check: ['6 câu về thay đổi, 2 câu về thứ không đổi', 'Ít nhất 5 động từ khác nhau', 'Có vị trí: in the north, next to …'] },
};

const PARA = {
  '1-03-6': 40, '1-06-6': 60, '1-09-4': 20, '1-09-5': 45, '1-11-3': 90, '1-12-4': 55, '1-12-8': 35, '1-14-8': 35, '1-13-4': 30,
  '2-09-3': 100, '3-01-1': 25, '3-01-4': 60, '3-01-5': 35, '3-06-5': 130, '3-11-1': 30,
};

const IDEAS = {
  '2-05-5': ['Reasons to stay in the job', 'Reasons to leave the job'],
  '3-05-5': ['Positive effects', 'Negative effects'],
  '3-07-5': ['View 1: vocational training', 'View 2: university'],
};

module.exports = { EX, NOTES, ALSO, SENT, PARA, IDEAS };
