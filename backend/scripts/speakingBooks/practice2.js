// Quyển 2 (Band 5–6) — see practice1.js / dsl.js.
'use strict';
const { M, G, T, E, C, X, O } = require('./dsl');

const P3_TYPES = { op: 'OPINION', co: 'COMPARE', ti: 'PAST · PRESENT · FUTURE', wh: 'WHY', ps: 'PROBLEM / SOLUTION', ad: 'ADVANTAGES / DISADVANTAGES', ro: 'ROLE' };

module.exports = {
  1: [
    C('lang', 'Four kinds of Part 1 question', 'Decide what kind of question each one is.', { w: 'Wh-', y: 'Yes / No', c: 'Change', d: 'Would' }, [
      ["Is there anything you don't like about your neighbourhood?", 'y', 'Is there…? → Yes/No.'],
      ['What kind of buildings are there in your area?', 'w', 'What kind → Wh-.'],
      ['How has your street changed since you were a child?', 'c', 'How has … changed → Change: Past → Present → Result.'],
      ['Would you recommend your area to a friend?', 'd', 'Would you…? → trả lời bằng would.'],
      ['Why do people like living in your city?', 'w', 'Why → Wh-.'],
      ['Are there more apartment blocks now than before?', 'y', 'Câu bẫy: Are there…? là Yes/No về hình thức, nhưng nội dung là thay đổi → mở bằng Yes/No rồi trả lời theo khung Change: “Yes, far more. When I was a kid…”.'],
    ]),
    T('gram', 'A story of change: choose the tense', 'Type the correct form of the verb in brackets.', [
      ['When I was in primary school, there ____ (be) a big field behind my house.', ['was|used to be'], 'Tình trạng cũ → was / used to be.'],
      ['My neighbourhood ____ (change) a lot since the new bridge opened.', ['has changed'], 'since → present perfect.'],
      ['People ____ (go) to the old market every morning, but now most of them go to supermarkets.', ['used to go|went|would go'], 'Thói quen cũ, nay không còn → used to go.'],
      ['Two years ago, the city ____ (knock) down the old cinema and ____ (build) a car park.', ['knocked', 'built'], 'Two years ago → past simple.'],
      ['These days, there ____ (be) far more coffee shops than there ____ (be) ten years ago.', ['are', 'were'], 'These days → are; ten years ago → were.'],
      ['I ____ (live) in this apartment for three years, and I ____ (not / want) to move.', ["have lived|have been living|'ve lived|'ve been living", "don't want|do not want"], 'for three years (đến nay) → present perfect; hiện tại → don\'t want.'],
    ]),
    M('lang', 'Add the RESULT step', 'Choose the sentence that gives a clear result.', [
      ["My street used to have a lot of trees; these days it's mostly shops and offices.", "As a result, it's much hotter and noisier than before.", ['As a result, there were many trees before.', 'As a result, I like trees very much.'], 'RESULT = hệ quả của thay đổi với người sống ở đó.'],
      ["There used to be only one bus a day to my village; now there's a bus every hour.", 'which means my grandparents can visit us whenever they like.', ['which means the bus is blue.', 'which means there was one bus a day.'], 'which means + hệ quả thực tế.'],
      ['My neighbourhood used to be quiet at night; these days there are three karaoke bars.', "As a result, it's hard to fall asleep before midnight.", ['As a result, karaoke is a kind of music.', 'As a result, it used to be quiet.'], 'Nêu ảnh hưởng thật, không nhắc lại PAST.'],
      ['People used to know all their neighbours; now most people live in apartment blocks.', "which means many of them don't even know who lives next door.", ['which means apartments are tall.', 'which means people used to be friendly.'], 'Hệ quả xã hội của việc ở chung cư.'],
    ]),
    E('gram', 'Then / now mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['There was used to be a lot of trees.', 'There used to be a lot of trees.', 'There used to be, không có was.'],
      ['My hometown is changed a lot.', 'My hometown has changed a lot.', 'Thay đổi đến nay → has changed.'],
      ['They have built a new bridge in 2020.', 'They built a new bridge in 2020.', 'in 2020 → past simple.'],
      ['It has become more busy than before.', 'It has become much busier than before.', 'busy → busier.', ['It has become busier than before.']],
    ]),
    M('pron', 'Word stress: places', 'Choose the correct stress (CAPITALS = stressed).', [
      ['museum', 'muSEum', ['MUseum', 'museUM'], '/mjuˈziːəm/ — nhấn âm 2.'],
      ['architecture', 'ARchitecture', ['archiTECture', 'arCHItecture'], '/ˈɑːkɪtektʃə/ — nhấn âm 1.'],
      ['accommodation', 'accommoDAtion', ['acCOMmodation', 'ACcommodation'], 'Đuôi -tion → nhấn âm ngay trước.'],
      ['environment', 'enVIronment', ['ENvironment', 'environMENT'], '/ɪnˈvaɪrənmənt/.'],
      ['convenient', 'conVEnient', ['CONvenient', 'conveNIENT'], '/kənˈviːniənt/.'],
      ['residential', 'resiDENtial', ['REsidential', 'reSIdential'], 'Đuôi -tial → nhấn âm ngay trước.'],
    ]),
  ],
  2: [
    X('lang', 'Second-layer details', 'Match each keyword with a second-layer detail (What exactly? How? Compared to what?).', [
      ['huge ceiling', 'as high as a church, with old maps on both walls', 'What exactly? / Compared to what?'],
      ['located in District 1', 'right opposite the cathedral, five minutes from my office', 'Vị trí chính xác.'],
      ['people buy stamps', 'mostly tourists, who sit on the wooden benches writing postcards', 'Who exactly? What do they do?'],
      ['why I like it', 'my grandfather used to take me there when I was six', 'Chi tiết cá nhân + cảm xúc.'],
    ]),
    M('gram', 'which, where, who, when', 'Choose the correct word.', [
      ['It has a huge ceiling, ____ makes the hall feel enormous.', 'which', ['where', 'who'], ', which thay cho cả ý phía trước.'],
      ["It's the place ____ my grandfather used to send letters.", 'where', ['which', 'who'], 'nơi mà + mệnh đề đủ chủ-vị → where.'],
      ['Most visitors are tourists, ____ buy postcards.', 'who', ['which', 'where'], 'Người → who.'],
      ["I go there in the rainy season, ____ it's quieter.", 'when', ['which', 'where'], 'Thời gian → when.'],
      ["It's a building ____ was built by the French.", 'which', ['where', 'who'], 'Vật làm chủ ngữ → which.'],
    ]),
    E('gram', 'Relative clause mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ["It's a building which it was built by the French.", "It's a building which was built by the French.", 'which đã là chủ ngữ → bỏ it.'],
      ["This is the café which I study.", 'This is the café where I study.', 'study IN the café → where / which I study in.', ['This is the café which I study in.', 'This is the café that I study in.']],
      ['I have an aunt which works in that building.', 'I have an aunt who works in that building.', 'Người → who.'],
      ["It's a market where sells fresh fish.", "It's a market which sells fresh fish.", 'Thiếu chủ ngữ cho sells → which / that.', ["It's a market that sells fresh fish."]],
    ]),
    C('p3', 'Three layers of WHY', 'Why do some people prefer living in the countryside? Put each reason in its layer.', { tt: 'Practical', cx: 'Emotional', xh: 'Social' }, [
      ["The air is cleaner and there's less noise.", 'tt', 'Điều kiện sống → thực tế.'], ['Houses are much cheaper.', 'tt', 'Tiền bạc → thực tế.'], ['They can grow their own food.', 'tt', 'Việc làm được → thực tế.'],
      ['They feel less stressed.', 'cx', 'feel → cảm xúc.'], ['They feel closer to nature.', 'cx', 'feel → cảm xúc.'], ['Life moves at a slower pace, so they feel calmer.', 'cx', 'feel calmer → cảm xúc.'],
      ['Neighbours know and help each other.', 'xh', 'Quan hệ hàng xóm → xã hội.'], ['Their family has lived there for generations.', 'xh', 'Gia đình nhiều đời → xã hội.'],
    ]),
    O('p3', 'Build a WHY answer', 'Put the sentences in order: Opening → Reason 1 → Reason 2 → Example → Close.', [
      ['Why do so many young people move to big cities?', ['I think there are a few reasons, but the main one is work.', "Practically speaking, there are simply more jobs and they're better paid.", 'On top of that, young people feel that life is more exciting there.', 'My cousin, for example, left Tay Ninh for Saigon the week after she graduated.', "So it's really a mix of money and lifestyle."], 'MỞ → tầng thực tế → tầng cảm xúc → ví dụ → CHỐT.'],
    ]),
  ],
  3: [
    C('lang', 'One side, two sides, or two sides + decision?', 'Read each answer and decide which kind it is.', { a: 'One side only', b: 'Two sides, NO decision', c: 'Two sides + decision' }, [
      ["Yes, I love football because it's exciting and healthy.", 'a', 'Chỉ có một mặt.'],
      ["It depends on the weather. If it's sunny, I go out; if it's rainy, I stay in.", 'b', 'Có hai kịch bản nhưng không chốt.'],
      ["Not really, although I used to. These days I'm just too busy, so I'd say I've become a bit of a couch potato.", 'c', "so I'd say… = câu CHỐT."],
      ["On the one hand gyms are convenient. On the other hand they're expensive.", 'b', 'Nêu hai mặt rồi dừng → thiếu CHỐT.'],
      ["Yes, but only in the evening, when it's cooler. So overall, yes — just not at noon!", 'c', 'So overall, yes = CHỐT.'],
      ["I prefer to relax at home because I'm tired after work.", 'a', 'Một lựa chọn + một lý do.'],
    ]),
    E('lang', 'Fix the two-sided answers', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Although swimming is tiring, but I really enjoy it.', 'Although swimming is tiring, I really enjoy it.', 'Đã có although thì bỏ but.', ['Swimming is tiring, but I really enjoy it.']],
      ['On the one hand gyms are useful, but on the one hand they are expensive.', 'On the one hand gyms are useful, but on the other hand they are expensive.', 'on the one hand … on the OTHER hand.'],
      ['Last week my team won the other team 3–1.', 'Last week my team beat the other team 3–1.', 'win + trận đấu / giải; beat + đối thủ.'],
      ['Despite it is expensive, I go to the gym every week.', 'Although it is expensive, I go to the gym every week.', 'despite + danh từ / V-ing; although + mệnh đề.', ["Although it's expensive, I go to the gym every week.", 'Despite the cost, I go to the gym every week.', 'Despite being expensive, I go to the gym every week.']],
    ]),
    M('gram', 'although, whereas, despite, but', 'Choose the correct word.', [
      ["____ it's tiring, I enjoy it.", 'Although', ['Despite', 'But'], 'Theo sau là mệnh đề → Although.'],
      ['____ the rain, we played until six.', 'Despite', ['Although', 'Whereas'], 'the rain là danh từ → Despite.'],
      ['My brother loves football, ____ I prefer badminton.', 'whereas', ['despite', 'in spite of'], 'Đối lập hai vế ngang nhau → whereas.'],
      ["It's tiring, ____ I enjoy it.", 'but', ['despite', 'although of'], 'but đứng giữa câu.'],
      ['Despite ____ tired, I went to the gym.', 'being', ['I was', 'be'], 'despite + V-ing.'],
    ]),
    M('pron', 'Rising and falling', 'Choose the right intonation for a two-sided answer.', [
      ["I do enjoy going to the gym, but it's quite boring alone.", 'gym ↗ … alone ↘', ['gym ↘ … alone ↘', 'gym ↘ … alone ↗'], 'Vế đầu lên nhẹ = còn nói tiếp; vế sau xuống = kết thúc.'],
      ["On the one hand it's convenient; on the other hand, it's expensive.", 'convenient ↗ … expensive ↘', ['convenient ↘ … expensive ↗', 'convenient ↘ … expensive ↘'], 'Nếu vế đầu xuống giọng, giám khảo tưởng bạn đã nói xong.'],
    ]),
  ],
  4: [
    O('lang', 'The six-step story', 'Put the story in order: INTRO → BACKGROUND → KEY MOMENT → RESOLUTION → REFLECTION → CONCLUSION.', [
      ['Describe a sports event you watched or took part in.', ["I'd like to talk about a football match I watched with my family two years ago.", 'We were all sitting in my uncle\'s café, which was packed with people.', 'The key moment came when our team scored just before half-time and everyone jumped up.', 'In the end, we won 2–1 and people drove around the city waving flags.', 'Looking back, I realise it was the first time I felt so close to complete strangers.', "So that's why I'll never forget that evening."], 'Sáu bước; KEY MOMENT cần nhiều thời gian nhất.'],
    ]),
    T('gram', 'Past simple or past continuous?', 'Type the correct form of the verb in brackets.', [
      ['The key moment came when our captain ____ (score) the winning goal.', ['scored'], 'Hành động chính → past simple.'],
      ['While we ____ (wait) for the race to start, it ____ (begin) to rain.', ['were waiting', 'began'], 'Việc đang diễn ra + việc cắt ngang.'],
      ['I ____ (sit) in the café when suddenly everyone ____ (jump) up.', ['was sitting', 'jumped'], 'was V-ing when suddenly + V-ed.'],
      ['At the time, I ____ (train) for my first 10 km run, so I ____ (be) very nervous.', ['was training', 'was'], 'Bối cảnh → was training; trạng thái → was.'],
      ['The crowd ____ (sing) the national anthem when the players ____ (walk) onto the pitch.', ['was singing|were singing', 'walked'], 'Đang hát thì cầu thủ bước ra.'],
      ['In the end, we ____ (lose) 1–2, but it ____ (be) still a great day.', ['lost', 'was'], 'lose → lost.'],
    ]),
    E('gram', 'Background or main action?', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['While we were waiting for the race, it was start to rain.', 'While we were waiting for the race, it started to rain.', 'Biến cố cắt ngang → past simple.'],
      ['I was hold a glass of tea when everyone jumped up.', 'I was holding a glass of tea when everyone jumped up.', 'Past continuous = was + V-ing.'],
      ['When the match finished, everyone was cheer.', 'When the match finished, everyone cheered.', 'Hành động nối tiếp → past simple.'],
    ]),
    O('p3', 'Build a balanced OPINION', 'Put the sentences in order: Opinion → Reason + example → Concession → Close.', [
      ['Should physical education be compulsory at school?', ['Yes, I strongly believe PE should be compulsory.', 'The main reason is that many children sit all day; my nephew, for instance, only moves when he has PE.', "Admittedly, some students hate it because they're not good at sport.", 'So schools should keep it, but offer more choices than just running and football.'], 'Ý KIẾN → LÝ DO + VD → NHƯỢNG BỘ → CHỐT.'],
      ['Do you think professional footballers are paid too much?', ["To some extent, yes, I think they're overpaid.", 'Some players earn more in a week than a nurse earns in ten years.', 'Having said that, their careers are short and millions of people pay to watch them.', 'So overall, I understand the high salaries, but the gap is too big.'], 'Nhượng bộ mở bằng Having said that / Admittedly.'],
    ]),
  ],
  5: [
    M('lang', "Don't repeat the question", 'Choose the best first sentence — it must not repeat the key words of the question.', [
      ['Do you watch TV a lot?', "Not really — I'm more of a YouTube person these days.", ['Yes, I watch TV a lot.', "No, I don't watch TV a lot."], 'Tránh lặp watch TV a lot; đưa ngay thói quen thật.'],
      ['What kind of news are you interested in?', 'I mostly follow stories about technology and the environment.', ["The kind of news I'm interested in is technology.", "I'm interested in technology news."], 'interested in → follow; news → stories.'],
      ['Do you like reading books?', "I'm a bit of a bookworm, to be honest.", ['Yes, I like reading books.', 'Reading books is what I like.'], 'Paraphrase bằng cách tả bản thân: a bit of a bookworm.'],
      ['How often do you use social media?', "Pretty much all day — I'm on Facebook and TikTok from morning till night.", ['I use social media very often.', 'I often use social media every day.'], 'Nêu tên app cụ thể thay cho social media.'],
      ['Do you trust the news you read online?', "I'd take most of it with a pinch of salt.", ["No, I don't trust the news I read online.", 'I trust some news I read online.'], 'take sth with a pinch of salt = nghe / đọc nhưng không tin hẳn.'],
    ]),
    X('lang', 'Synonyms for media words', 'Match each word with another way to say it.', [
      ['the news', "what's going on in the world", 'Diễn đạt ý thay vì lặp từ.'],
      ['social media', 'apps like Facebook and TikTok', 'Dùng ví dụ cụ thể.'],
      ['read the news', 'catch up on the headlines', 'catch up on = cập nhật.'],
      ['fake news', 'stories that turn out to be untrue', 'turn out to be = hoá ra là.'],
      ['a lot of time', 'hours every day', 'Con số cụ thể tự nhiên hơn.'],
    ]),
    M('gram', 'Four tenses for habits', 'Choose the correct verb form.', [
      ['I ____ the headlines every morning.', 'read', ['am reading', 'have been reading'], 'Thói quen ổn định → present simple.'],
      ['These days I ____ more about AI.', "'m reading", ['read yesterday', 'have read since'], 'These days = tạm thời, gần đây → present continuous.'],
      ["I ____ this story for weeks.", "'ve been following", ['follow', "'m following"], 'for weeks, vẫn đang tiếp diễn → present perfect continuous.'],
      ["I ____ a newspaper in my life.", "'ve never bought", ['never buy', "'m never buying"], 'Trải nghiệm, không nói khi nào → present perfect.'],
      ['I ____ this app since January.', "'ve been using", ['use', "'m using"], 'since → present perfect (continuous).'],
    ]),
    C('pron', 'Strong or weak?', '“I spend a lot of time on news apps and I try to keep up with it.” Sort the words.', { s: 'Clear (content word)', w: 'Weak /ə/ (function word)' }, [
      ['spend', 's', 'Động từ chính → đọc rõ.'], ['time', 's', 'Danh từ → đọc rõ.'], ['news', 's', 'Danh từ → đọc rõ.'], ['keep up', 's', 'Cụm động từ mang nghĩa → đọc rõ.'],
      ['of', 'w', '/əv/.'], ['a', 'w', '/ə/.'], ['and', 'w', '/ən/.'], ['to', 'w', '/tə/.'],
    ]),
  ],
  6: [
    C('lang', 'How strong is the feeling?', 'Sort the adjectives by feeling.', { h: 'Happy side', s: 'Sad / worried side', p: 'Surprised side' }, [
      ['delighted', 'h', 'delighted = rất vui.'], ['relieved', 'h', 'relieved = nhẹ nhõm.'], ['inspired', 'h', 'inspired = được truyền cảm hứng.'],
      ['devastated', 's', 'devastated = suy sụp.'], ['anxious', 's', 'anxious = lo lắng.'], ['heartbroken', 's', 'heartbroken = đau lòng.'],
      ['shocked', 'p', 'shocked = sốc.'], ['amazed', 'p', 'amazed = kinh ngạc.'],
    ]),
    M('lang', 'Three ways to add depth', 'Choose the sentence that uses the technique in brackets.', [
      ['I was very happy when I heard the news. (a stronger adjective)', 'I was absolutely delighted when I heard the news.', ['I was very very happy when I heard it.', 'I was happy and glad when I heard the news.'], 'Thang cảm xúc: happy → delighted.'],
      ['I was very surprised. (show it with an action)', 'I actually put my phone down and read it again.', ['I was really very surprised.', 'It was a surprising news.'], 'Hành động cho thấy sự ngạc nhiên.'],
      ['It was very sad news. (quote your thought)', "I remember thinking, 'How can this happen to such a young family?'", ['It was so sad and terrible.', 'I felt sad about the sad news.'], 'Trích suy nghĩ: I remember thinking, “…”.'],
      ['I felt bad, then I felt good. (a changing feeling)', 'At first I was really anxious, but in the end I felt so relieved.', ['I felt bad and good.', 'I felt bad, then I felt good again.'], 'At first… but in the end… + tính từ mạnh.'],
    ]),
    E('gram', 'Tell the news in the passive', 'Rewrite each sentence in the passive. Leave out “by …”.', [
      ['Someone stole a famous painting from the museum.', 'A famous painting was stolen from the museum.', 'Past simple bị động: was + stolen.'],
      ['People have watched the video ten million times.', 'The video has been watched ten million times.', 'Present perfect bị động: has been + V3.'],
      ['The police arrested two men last night.', 'Two men were arrested last night.', 'Two men → were arrested.'],
      ['They will open the new metro line next year.', 'The new metro line will be opened next year.', 'Tương lai bị động: will be + V3.'],
      ['Rescuers found the hikers after three days.', 'The hikers were found after three days.', 'find → found; were found.'],
    ]),
    E('gram', 'Passive mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['The story reported on every channel.', 'The story was reported on every channel.', 'Câu chuyện ĐƯỢC đưa tin → was reported.'],
      ['Two people were injure in the accident.', 'Two people were injured in the accident.', 'were + V3: injured.'],
      ['Fake news should removed quickly.', 'Fake news should be removed quickly.', 'should BE + V3.'],
    ]),
    O('p3', 'THEN → NOW → WHY → NEXT', 'Put the answer in order.', [
      ['Will printed newspapers disappear in the future?', ['In the past, almost every family bought a paper in the morning.', 'These days, most people, like my dad, just read the headlines on their phone.', "That's mainly because online news is free and updated every minute.", "I doubt newspapers will disappear completely, but they'll probably become something for older readers."], 'Trục thời gian: xưa → nay + ví dụ → vì sao → dự đoán thận trọng.'],
    ]),
  ],
  7: [
    T('gram', 'Second conditional', 'Type the correct form of the verb in brackets (you can use short forms).', [
      ['If I ____ (have) more time, I ____ (travel) around Vietnam by motorbike.', ['had', "would travel|'d travel"], 'If + past simple, would + V.'],
      ['If you ____ (can) live in any city, where ____ you choose?', ['could', 'would'], 'can → could; câu hỏi: would you choose.'],
      ["I ____ (not / take) a long-haul flight if I ____ (not / have) to — I hate flying.", ["wouldn't take|would not take", "didn't have|did not have"], "wouldn't take … if I didn't have to."],
      ['If my city ____ (have) a better metro system, fewer people ____ (drive) to work.', ['had', 'would drive'], 'Giả định trái hiện tại.'],
      ['If I ____ (be) you, I ____ (book) the tickets in advance.', ['were|was', "would book|'d book"], 'If I were you = nếu tôi là bạn.'],
    ]),
    C('gram', 'ever or last year?', 'Choose the tense you need after each beginning.', { pp: 'Present perfect', ps: 'Past simple', co: 'would + verb' }, [
      ["Have you ever…?", 'pp', 'Trải nghiệm → present perfect.'], ["I've never…", 'pp', "I've never + V3."],
      ['Last summer, I…', 'ps', 'Mốc quá khứ → past simple.'], ['The last time I took a train, I…', 'ps', 'Lần cụ thể → past simple.'],
      ['If I could go anywhere, I…', 'co', 'Giả định → would + V.'], ['If I had a month off, I…', 'co', 'Giả định → would + V.'],
    ]),
    E('gram', 'Experience and imagination', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ["I've been to Da Lat last December.", 'I went to Da Lat last December.', 'last December → past simple.'],
      ["If I can go anywhere, I'd go to Iceland.", "If I could go anywhere, I'd go to Iceland.", 'Giả định → If + could.', ['If I could go anywhere, I would go to Iceland.']],
      ['I have never travel abroad.', 'I have never travelled abroad.', 'have never + V3.', ["I've never travelled abroad.", 'I have never traveled abroad.']],
      ["If I would have a month off, I'd travel around Asia.", "If I had a month off, I'd travel around Asia.", 'Không dùng would sau if.', ['If I had a month off, I would travel around Asia.']],
    ]),
    M('lang', '“No” is not the end of the answer', 'Choose the best way to continue after a “No”.', [
      ['Have you ever been on a long-haul flight?', "No, I haven't — the longest I've flown is two hours to Hanoi, and even that felt long!", ["No, I haven't.", "No, I haven't. I have never been on a long-haul flight before in my life."], 'Hướng 1: kể việc gần giống.'],
      ['Have you ever travelled alone?', "Not yet, but it's on my bucket list — I'd love to do Hoi An by myself next year.", ['No, never.', "No, because I don't travel alone."], 'Hướng 2: nói mong muốn.'],
      ['Have you ever missed a flight?', "I haven't, luckily, but my sister once missed hers by five minutes and cried at the airport.", ["No, I haven't missed a flight.", 'Flights are expensive.'], 'Hướng 3: kể chuyện người khác.'],
    ]),
    X('pron', 'Contractions in real speech', 'Match the full form with the way it is said.', [
      ['I would', "I'd /aɪd/", ''], ['I have', "I've /aɪv/", ''], ['would not', "wouldn't /ˈwʊdnt/", ''], ['have not', "haven't /ˈhævnt/", ''],
    ].map((r) => [r[0], r[1], 'Dạng rút gọn nghe tự nhiên; chỉ nói đầy đủ khi muốn nhấn mạnh.'])),
  ],
  8: [
    X('lang', 'Four ways to extend one idea', 'The base sentence is “The train journey was long.” Match each technique with its example.', [
      ['ZOOM IN', 'The seats were hard and wooden, and the window next to me wouldn\'t close.', 'ZOOM IN = phóng to một chi tiết nhìn / nghe / ngửi được.'],
      ['COMPARE', 'It took fourteen hours, which is longer than flying to Europe.', 'COMPARE = so với một thứ khác.'],
      ['IMAGINE', "If I'd taken the plane, I would have missed that sunrise.", 'IMAGINE = nếu… thì…'],
      ['IMPACT', "Since then, I always bring a pillow and a book when I travel.", 'IMPACT = nó thay đổi gì ở bạn sau đó.'],
    ]),
    M('lang', 'Which technique is it?', 'A student extends a talk about a boat trip. Name the technique.', [
      ['“The boat was so small that I could touch the water with my hand.”', 'ZOOM IN', ['COMPARE', 'IMPACT'], 'Chi tiết giác quan → ZOOM IN.'],
      ['“It was much busier than the markets in my city.”', 'COMPARE', ['IMAGINE', 'ZOOM IN'], 'so sánh hơn → COMPARE.'],
      ['“If it had rained that morning, we would have missed everything.”', 'IMAGINE', ['IMPACT', 'COMPARE'], 'Câu điều kiện → IMAGINE.'],
      ['“Ever since that trip, I\'ve been much more careful about wasting food.”', 'IMPACT', ['ZOOM IN', 'IMAGINE'], 'Ever since… → ảnh hưởng lâu dài.'],
    ]),
    G('gram', 'Sequencing words', 'Complete the story with the sequencing words.', [
      ['____ , we took a bus to Ha Giang city.', ['To begin with'], 'To begin with = mở đầu.'],
      ['____ we reached the top, everyone went quiet.', ['As soon as'], 'As soon as + mệnh đề = ngay khi.'],
      ['I was taking photos. ____ , my friend was trying to find a phone signal.', ['Meanwhile'], 'Meanwhile = trong lúc đó.'],
      ['____ we arrived, the last ferry had left.', ['By the time'], 'By the time + past simple, … had + V3.'],
      ['We asked at five places, and ____ , we found a homestay that had a room.', ['eventually'], 'eventually = cuối cùng thì (sau nhiều cố gắng).'],
    ]),
    E('gram', 'By the time + past perfect', 'Join or correct the sentences with by the time and the past perfect.', [
      ['By the time we got to the station, the train already left.', 'By the time we got to the station, the train had already left.', 'Việc xảy ra trước → had + V3.'],
      ['The film started. Then we arrived. (By the time we arrived, …)', 'By the time we arrived, the film had started.', 'Phim bắt đầu TRƯỚC → had started.', ['By the time we arrived, the film had already started.']],
      ['By the time I woke up, my friends leave the hotel.', 'By the time I woke up, my friends had left the hotel.', 'leave → had left.'],
    ]),
    M('p3', 'Solutions need somebody to do them', 'Choose the Band 6 solution: a clear actor and a realistic action.', [
      ['People should not drive cars.', 'City councils could make buses cheaper so that people leave their cars at home.', ['Everybody must stop driving.', 'Cars should not be there.'], 'Có chủ thể (city councils) + cách làm.'],
      ['Ban all tourists from Ha Long Bay.', 'The local authority could limit the number of boats per day.', ['Tourists are not allowed any more.', 'People should not travel.'], 'limit thay cho ban → thực tế hơn.'],
      ['Roads should be safer.', 'The government could put more cameras and speed bumps near schools.', ['Roads should be very safe.', 'People should be careful.'], 'Ai làm + làm gì + ở đâu.'],
      ['Flights should be cheaper.', 'Airlines could offer discounts for students in the low season.', ['Flights must be free.', 'It would be good if flights were cheap.'], 'Airlines = chủ thể rõ ràng.'],
    ]),
  ],
  9: [
    M('gram', 'How sure are you?', 'Choose the structure that fits the situation in brackets.', [
      ['I ____ my internship on June 1st. (đã ký hợp đồng)', "'m starting", ['might start', "'d love to start"], 'Đã sắp xếp chắc chắn → present continuous.'],
      ["I ____ for a master's degree, but I haven't decided where. (đã quyết định)", "'m going to study", ['might study', 'would study'], 'Đã quyết định → be going to.'],
      ['I ____ abroad one day — maybe in Australia. (mong muốn)', "'d love to work", ["'m working", 'work'], "Ước muốn → I'd love to."],
      ["I ____ my job, but I'm not sure yet. (chưa chắc)", 'might quit', ["'m quitting", 'will definitely quit'], 'Chưa chắc → might.'],
      ["In ten years' time, I ____ in a bigger city. (dự đoán)", "'ll probably live", ["'m living", 'live'], 'Dự đoán → will probably.'],
      ["I ____ a promotion by the end of the year — I've been working really hard. (mong và đang cố)", "'m hoping to get", ['get', 'might getting'], 'Mong và đang cố → be hoping to.'],
    ]),
    X('gram', 'Situation → structure', 'Match each situation with the best sentence.', [
      ['You have bought a plane ticket for Friday.', "I'm flying to Da Nang this Friday.", 'Vé đã mua → present continuous.'],
      ['You dream of a job in Japan.', "I'd love to work in Japan.", 'Mơ ước → would love to.'],
      ['You are thinking about learning Korean.', "I'm thinking of learning Korean.", 'Cân nhắc → be thinking of + V-ing.'],
      ['You have decided to leave your job.', "I'm going to leave my job at the end of the year.", 'Quyết định → be going to.'],
      ['You are trying to get a pay rise.', "I'm hoping to get a pay rise.", 'Đang cố → be hoping to.'],
      ['Maybe you will move house.', 'I might move house.', 'Chưa chắc → might.'],
    ]),
    E('gram', 'to V or V-ing?', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I want become a designer.', 'I want to become a designer.', 'want + to V.'],
      ["I'm thinking to open a café.", "I'm thinking of opening a café.", 'think OF + V-ing.', ['I am thinking of opening a café.', "I'm thinking about opening a café."]],
      ["I'm looking forward to start my new job.", "I'm looking forward to starting my new job.", 'look forward TO + V-ing.', ['I am looking forward to starting my new job.']],
      ["I'm considering to change my major.", "I'm considering changing my major.", 'consider + V-ing.', ['I am considering changing my major.']],
      ['I hope graduating next year.', 'I hope to graduate next year.', 'hope + to V.'],
    ]),
    M('pron', 'Word stress: jobs', 'Choose the correct stress.', [
      ['photographer', 'phoTOGrapher', ['PHOtographer', 'photoGRAPHer'], 'Nhấn âm 2.'],
      ['engineer', 'engiNEER', ['ENgineer', 'enGIneer'], 'Đuôi -eer → nhấn chính đuôi.'],
      ['accountant', 'acCOUNtant', ['ACcountant', 'accounTANT'], 'Nhấn âm 2.'],
      ['electrician', 'elecTRIcian', ['eLECtrician', 'electriCIAN'], 'Đuôi -ian → nhấn âm ngay trước.'],
      ['architect', 'ARchitect', ['arCHItect', 'archiTECT'], 'Nhấn âm 1.'],
      ['interpreter', 'inTERpreter', ['INterpreter', 'interPREter'], 'Nhấn âm 2.'],
    ]),
  ],
  10: [
    X('lang', 'Follow-up questions', 'Cue card: Describe a job you would like to do for a day. Match the two halves of each question.', [
      ['What …', 'special skills might I need?', 'What + danh từ: kỹ năng gì.'],
      ['Who …', 'would I work with every day?', 'Who … with: làm cùng ai.'],
      ['When …', 'would I have to arrive at work?', 'When: mấy giờ phải có mặt.'],
      ['Where …', 'would I go to do this job?', 'Where: đi đâu để làm.'],
      ['How …', 'is this job different from my real job?', 'How … different.'],
      ['Why …', 'do people usually choose this job?', 'Why: vì sao người ta chọn.'],
    ]),
    M('gram', 'as long as, provided that, unless', 'Choose the correct words.', [
      ["It's a good idea ____ students don't work too many hours.", 'as long as', ['unless', 'despite'], 'as long as = miễn là.'],
      ["Small shops won't survive ____ they sell online too.", 'unless', ['as long as', 'provided that'], 'unless = trừ khi.'],
      ['Working from home is efficient, ____ people have a quiet space.', 'provided that', ['unless', 'despite'], 'provided that = với điều kiện là.'],
      ['It is a good job as long as it ____ well paid.', 'is', ['will be', 'would be'], 'Sau as long as không dùng will.'],
      ['The business will fail unless they ____ .', 'change', ["don't change", "won't change"], 'unless đã mang nghĩa phủ định.'],
    ]),
    E('gram', 'Condition mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Online shopping is fine as long as it will be safe.', 'Online shopping is fine as long as it is safe.', 'as long as + hiện tại đơn.'],
      ["They will lose customers unless they don't improve their service.", 'They will lose customers unless they improve their service.', 'unless = if … not → bỏ don\'t.'],
      ['Part-time jobs are good provided students have enough time to studying.', 'Part-time jobs are good provided students have enough time to study.', 'enough time + to V.', ['Part-time jobs are good provided that students have enough time to study.']],
    ]),
    C('p3', 'Good for whom? Bad for whom?', 'Working from home: sort each effect.', { gw: 'Good for employees', gc: 'Good for companies', bw: 'Bad for employees', bc: 'Bad for companies' }, [
      ['They save two hours of commuting a day.', 'gw', 'Nhân viên đỡ đi lại.'], ['They can look after their children.', 'gw', 'Nhân viên linh hoạt hơn.'],
      ['They pay less for office space.', 'gc', 'Công ty tiết kiệm mặt bằng.'], ['They can hire people from anywhere.', 'gc', 'Công ty tuyển rộng hơn.'],
      ['They often feel lonely.', 'bw', 'Nhân viên cô đơn.'], ["They find it hard to switch off in the evening.", 'bw', 'Nhân viên khó tách việc và nghỉ.'],
      ['New staff learn the job more slowly.', 'bc', 'Đào tạo chậm → hại cho công ty.'], ['It is harder to protect private data.', 'bc', 'Bảo mật khó hơn.'],
    ]),
    M('pron', 'Listing intonation', 'Choose the right intonation.', [
      ['They sell banh mi, coffee, and fresh juice.', 'banh mi ↗, coffee ↗, fresh juice ↘', ['banh mi ↘, coffee ↘, fresh juice ↘', 'banh mi ↘, coffee ↗, fresh juice ↗'], 'Lên ở mỗi mục, xuống ở mục cuối.'],
      ['The bread is fresh, the price is reasonable, and the owners are friendly.', 'fresh ↗, reasonable ↗, friendly ↘', ['fresh ↘, reasonable ↗, friendly ↗', 'fresh ↗, reasonable ↗, friendly ↗'], 'Mục cuối xuống giọng = danh sách kết thúc.'],
    ]),
  ],
  11: [
    C('lang', 'Which rescue strategy?', 'Read each answer and name the strategy.', { s1: 'Talk about someone else', s2: 'Make a guess', s3: 'Move to something close', s4: 'Give a general view' }, [
      ["Do you like rain? — I suppose I don't mind it, but my little brother absolutely loves it — he runs outside every time it pours.", 's1', 'Chuyển sang em trai → người khác.'],
      ["Do you often go to the beach? — Not often, but if I had to guess, I'd say I go maybe twice a year, usually in summer.", 's2', "If I had to guess, I'd say… → ước lượng."],
      ["Do you like flowers? — I've never been a huge flower person, but I really like the smell of jasmine — there was a bush outside my old house.", 's3', 'Từ flowers sang jasmine và nhà cũ → chuyển sang điều gần gũi.'],
      ["Do you think it's important to protect wild animals? — It's not something I think about every day, but I can see why people care so much.", 's4', 'I can see why people… → góc nhìn chung.'],
    ]),
    M('lang', 'Three seconds to start', 'Choose the best first sentence for a strange question.', [
      ['Do you like looking at the moon?', "Hmm, I've never really thought about it, but I do like it when it's full.", ["I don't know.", 'The moon is far from the earth.'], 'Mở lời ngay, không “I don\'t know”.'],
      ['Have you ever planted a tree?', "Not that I can remember, but my grandfather has planted dozens in his garden.", ['No.', 'Trees are green and good for us.'], 'Chuyển sang người khác để nói tiếp.'],
      ['Do you like watching birds?', "I can't say I'm a bird person, but there's a nest outside my window that I look at every morning.", ['Birds can fly.', 'No, I do not like watching birds.'], 'Chuyển sang điều gần gũi.'],
      ['Is it important to have parks in cities?', "I'd say so, yes — I can see why people need somewhere green after work.", ['Parks are in cities.', 'I have no idea about parks.'], 'Góc nhìn chung.'],
    ]),
    E('gram', "When you're not sure", 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I might to try it one day.', 'I might try it one day.', 'might + V nguyên thể.'],
      ["I'd enjoy probably it.", "I'd probably enjoy it.", 'probably đứng sau would, trước động từ.', ['I would probably enjoy it.']],
      ["If I had to guess, I say about half my friends recycle.", "If I had to guess, I'd say about half my friends recycle.", "If I had to guess, I'd say…", ['If I had to guess, I would say about half my friends recycle.']],
      ["It's likely summers that will get hotter.", "It's likely that summers will get hotter.", "It's likely THAT + mệnh đề.", ['It is likely that summers will get hotter.']],
    ]),
    M('pron', 'Silent letters', 'Which letter is silent?', [
      ['island', 's', ['l', 'd'], '/ˈaɪlənd/.'], ['autumn', 'the final n', ['m', 't'], '/ˈɔːtəm/.'], ['climb', 'b', ['m', 'l'], 'b sau m thường câm: /klaɪm/.'],
      ['listen', 't', ['s', 'n'], '/ˈlɪsn/.'], ['calm', 'l', ['m', 'c'], '/kɑːm/.'], ['foreign', 'g', ['r', 'n'], '/ˈfɒrən/.'],
    ]),
  ],
  12: [
    E('gram', 'will or would?', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['If I go to Iceland, I would see the Northern Lights.', 'If I went to Iceland, I would see the Northern Lights.', 'Giả định: If + past simple, would + V.', ["If I went to Iceland, I'd see the Northern Lights."]],
      ['I imagine it will be very cold there.', 'I imagine it would be very cold there.', 'Trong bài giả định: I imagine it would…'],
      ["If I would have more money, I'd go next year.", "If I had more money, I'd go next year.", 'Không dùng would sau if.', ['If I had more money, I would go next year.']],
      ["I'd love to visiting Ha Long Bay by kayak.", "I'd love to visit Ha Long Bay by kayak.", "I'd love to + V nguyên thể.", ['I would love to visit Ha Long Bay by kayak.']],
      ['If I went there, I will stay in a tent.', 'If I went there, I would stay in a tent.', 'Mệnh đề chính: would + V.', ["If I went there, I'd stay in a tent."]],
    ]),
    O('lang', 'Describe a place you have never been to', 'Put the talk in order: WHAT & WHERE → HOW I KNOW → WHAT I\'D DO → IMAGINE → WHY.', [
      ['Describe a place of natural beauty you would like to visit.', ["I'd love to visit Son Doong Cave, which is in Quang Binh.", 'I first saw it in a documentary, and my cousin went there last year.', "If I went, I'd camp inside for a night and swim in the underground river.", "I imagine it would be completely silent, and I can picture myself standing there feeling tiny.", "So the main reason is that it's unlike anywhere else, and it's in my own country."], 'Nguồn vay mượn (phim, bạn bè) giúp bạn nói về nơi chưa từng đến.'],
    ]),
    M('gram', 'Imagine structures', 'Choose the correct form.', [
      ['I can picture myself ____ on the top.', 'standing', ['stand', 'to stand'], 'picture myself + V-ing.'],
      ['It would be amazing ____ it at sunrise.', 'to see', ['see', 'seeing to'], 'It would be + adj + to V.'],
      ["I'd probably ____ a whole day there.", 'spend', ['to spend', 'spending'], 'would probably + V.'],
      ['If I ____ there, I\'d stay in a homestay.', 'went', ['go', 'would go'], 'If + past simple.'],
    ]),
    C('p3', 'What is the examiner asking you to do?', 'Name the function of each Part 3 question.', { as: 'ASSESS', co: 'COMPARE', ex: 'EXPLAIN', pr: 'PREDICT', su: 'SUGGEST', ro: 'ROLE' }, [
      ['What will the environment be like in fifty years?', 'pr', 'will … in fifty years → dự đoán.'],
      ['Why have private businesses not done more to help the environment?', 'ex', 'Why → giải thích.'],
      ['Is there more environmental damage now than in the past?', 'co', 'more now than in the past → so sánh.'],
      ['How can we educate children to protect the environment?', 'su', 'How can we…? → đề xuất.'],
      ['Should the government ban single-use plastic?', 'ro', 'Should the government…? → vai trò của ai.'],
      ['Do you think individuals can really make a difference?', 'as', 'Do you think…? → đánh giá ý kiến.'],
    ]),
  ],
  13: [
    M('gram', 'because or because of?', 'Choose the correct words.', [
      ["I didn't enjoy PE ____ I was always the slowest runner.", 'because', ['because of', 'due to'], 'Theo sau là mệnh đề (I was…) → because.'],
      ['Many students go to extra classes ____ the pressure to pass exams.', 'because of', ['because', 'so'], 'the pressure = danh từ → because of / due to.'],
      ['I changed schools in grade 7 ____ my dad got a new job in Da Nang.', 'because', ['because of', 'due to'], 'Mệnh đề → because.'],
      ['Our class was cancelled ____ the heavy rain.', 'due to', ['because', 'so that'], 'the heavy rain = danh từ → due to.'],
      ["I was quite shy ____ I didn't know anyone at my new school.", 'because', ['because of', 'due to'], 'Mệnh đề → because.'],
      ['I chose this university mainly ____ its English programme.', 'because of', ['because', 'which means'], 'Danh từ → because of.'],
    ]),
    O('lang', 'A chain of reasons', 'Put the answer in order: Answer → Because (specific) → So / Which means → Example.', [
      ['What was your favourite subject at school?', ['It was definitely geography.', 'Mainly because our teacher had travelled a lot and told us stories instead of reading from the book.', 'which meant that nobody ever fell asleep in her class.', 'I still remember her lesson about volcanoes, with a real piece of lava on the desk.'], 'Lý do cụ thể → hệ quả → ví dụ.'],
      ['Do you prefer studying alone or with other people?', ['Alone, most of the time.', "It's because I get distracted as soon as someone starts chatting.", 'so I finish everything in half the time when I study by myself.', 'Last month, for example, I learnt a whole unit in one quiet evening.'], 'because → so → example.'],
    ]),
    C('lang', 'Cause or effect?', 'Do these words introduce a cause or an effect?', { c: 'Cause (vì…)', e: 'Effect (nên…)' }, [
      ['because', 'c', 'because + mệnh đề nguyên nhân.'], ['due to', 'c', 'due to + danh từ nguyên nhân.'], ['because of', 'c', 'because of + danh từ.'],
      ['so', 'e', 'so + kết quả.'], ['which meant that', 'e', 'which meant that + hệ quả.'], ['as a result', 'e', 'as a result = kết quả là.'], ['it made me', 'e', 'nó khiến tôi… → hệ quả.'],
    ]),
    E('gram', 'used to, would, past simple', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I would be very shy when I was a child.', 'I used to be very shy when I was a child.', 'Trạng thái → used to, không dùng would.', ['I was very shy when I was a child.']],
      ["I didn't used to like maths.", "I didn't use to like maths.", 'Sau didn\'t: use to (không -d).', ['I did not use to like maths.']],
      ['Every morning, my mum would took me to school by bike.', 'Every morning, my mum would take me to school by bike.', 'would + V nguyên thể.'],
      ['In grade 9, I used to win a prize for my essay.', 'In grade 9, I won a prize for my essay.', 'Việc xảy ra một lần → past simple.'],
    ]),
    M('pron', 'Moving stress in word families', 'Choose the correct stress.', [
      ['education', 'eduCAtion', ['EDucation', 'eDUcation'], '-tion → nhấn âm ngay trước.'],
      ['photography', 'phoTOGraphy', ['PHOtography', 'photoGRAphy'], 'PHOtograph → phoTOGraphy.'],
      ['academic', 'acaDEMic', ['aCADemic', 'ACademic'], '-ic → nhấn âm ngay trước.'],
      ['scientific', 'scienTIFic', ['SCIentific', 'sciENtific'], 'SCIence → scienTIFic.'],
      ['economic', 'ecoNOMic', ['eCONomic', 'Economic'], 'eCONomy → ecoNOMic.'],
    ]),
  ],
  14: [
    X('lang', 'Bring abstract topics back to your life', 'Match each cue card with a personal experience you could use.', [
      ['a rule at school that you disagree with', 'the day I was sent home for wearing the wrong shoes', 'Kéo quy định về một lần của chính bạn.'],
      ['a change you would like to see in your city', 'waiting fifty minutes for a bus in the rain', 'Trải nghiệm thật → đề xuất đổi xe buýt.'],
      ['a law that you think is useful', 'my helmet saving me in a small accident', 'Luật đội mũ bảo hiểm.'],
      ['an important decision you made', 'choosing between two universities in one night', 'Một quyết định thật.'],
    ]),
    O('lang', 'PROBLEM → EXAMPLE → EFFECT → SOLUTION', 'Put the talk in order.', [
      ['Describe a problem with the education system in your country.', ["The problem I'd like to talk about is the pressure of exams.", 'In grade 12, I had extra classes until nine every evening, even on Sundays.', 'As a result, I was always tired and I stopped enjoying the subjects I used to love.', "I think schools should test understanding instead of memory, although that won't happen overnight."], 'Trải nghiệm cá nhân cứu bài khỏi “đọc luận”.'],
    ]),
    E('gram', 'Suggesting with modal verbs', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['The government should to reduce class sizes.', 'The government should reduce class sizes.', 'should + V nguyên thể.'],
      ['It would be better if classes are smaller.', 'It would be better if classes were smaller.', 'It would be better if + past simple.'],
      ['Parents ought give children more free time.', 'Parents ought to give children more free time.', 'ought TO + V.'],
      ['It might be a good idea for schools offer free extra help.', 'It might be a good idea for schools to offer free extra help.', 'for sb TO + V.'],
    ]),
    G('p3', 'Two differences and one similarity', 'Complete the COMPARE answer.', [
      ['I think ____ is that city students have far more choice.', ['the main difference'], 'Mở bằng điểm khác lớn nhất.'],
      ['Schools in the city often have labs and swimming pools, ____ many village schools only have a yard.', ['whereas'], 'whereas + mệnh đề đối lập.'],
      ['____ children in the countryside, city kids usually spend their evenings in extra classes.', ['Unlike'], 'Unlike + danh từ = không giống như.'],
      ['____ , though, work really hard for the same national exam.', ['Both groups'], 'Both = điểm giống.'],
      ['So ____ , the gap is about resources, not about the students.', ['on the whole'], 'on the whole = nhìn chung → CHỐT.'],
    ]),
    M('pron', 'can or can\'t?', 'Which pronunciation is right for the word in bold?', [
      ['Students **can** learn online.', '/kən/ (weak)', ['/kæn/ (strong)', '/kɑːnt/'], 'Câu khẳng định → dạng yếu.'],
      ["They **can't** afford it.", '/kɑːnt/ (strong)', ['/kən/ (weak)', '/kət/'], 'Phủ định → đọc mạnh, rõ.'],
      ['Schools **should** reduce homework.', '/ʃəd/ (weak)', ['/ʃʊd/ (strong)', '/ʃuːd/'], 'Khẳng định giữa câu → yếu.'],
      ['Yes, I think they **should**.', '/ʃʊd/ (strong)', ['/ʃəd/ (weak)', '/ʃt/'], 'Đứng cuối câu → mạnh.'],
    ]),
  ],
  15: [
    M('gram', 'Five structures for Band 6', 'Name the structure used in each sentence.', [
      ['Tet has become much shorter in recent years.', 'present perfect', ['passive', 'second conditional'], 'has become.'],
      ['We would visit ten houses on the first day.', 'would for past habits', ['second conditional', 'present perfect'], 'would + V kể thói quen cũ.'],
      ["If I could celebrate anywhere, I'd go to Rio for the carnival.", 'second conditional', ['relative clause', 'passive'], "If + past, would."],
      ['The streets are decorated with red lanterns.', 'passive', ['present perfect', 'relative clause'], 'are + V3.'],
      ["It's the only time when the whole family gets together.", 'relative clause', ['would for past habits', 'passive'], 'when + mệnh đề bổ nghĩa cho time.'],
    ]),
    E('gram', 'Festival grammar', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['In Tet, we visit our relatives.', 'At Tet, we visit our relatives.', 'at / during Tet, không dùng in.', ['During Tet, we visit our relatives.']],
      ["I give my nephews lucky money at New Year's Day.", "I give my nephews lucky money on New Year's Day.", 'on + ngày cụ thể (… Day).'],
      ['The houses are decorate with peach blossoms.', 'The houses are decorated with peach blossoms.', 'are + V3.'],
      ['Tet become more commercial in recent years.', 'Tet has become more commercial in recent years.', 'in recent years → present perfect.'],
    ]),
    G('lang', 'Upgrade a Band 5 answer', 'Band 5: “Yes, I like Tet. Because Tet is fun. I get lucky money.” Complete the Band 6 version.', [
      ['I do, yes, ____ because it is the only time my whole family is in one place.', ['mainly'], 'mainly because + lý do cụ thể.'],
      ['When I was little, we ____ go back to my grandparents\' village, and I collected a lot of lucky money.', ['would'], 'would + V: thói quen thời nhỏ.'],
      ['These days, I am the one giving the envelopes, ____ I end up quite poor every February!', ['which means'], 'which means + hệ quả (có chút hài hước).'],
      ['____ , I still look forward to it every single year.', ['Having said that'], 'Having said that = tuy vậy → nhượng bộ rồi chốt.'],
    ]),
    M('pron', 'Contrastive stress', 'Which word should you stress?', [
      ['“So you celebrate Christmas?” — “Not really — we celebrate Tet.”', 'Tet', ['we', 'celebrate'], 'Sửa thông tin → nhấn từ đúng.'],
      ["My family eats banh chung, but my friend's family prefers banh tet.", 'chung … tet', ['eats … prefers', 'banh … banh'], 'Nhấn hai từ tạo ra sự khác biệt.'],
      ["It used to last for weeks, but now it's just a few days.", 'weeks … days', ['used … just', 'it … it'], 'Đối lập weeks / days.'],
    ]),
  ],
  16: [
    C('lang', 'Ten seconds per cue card', 'Which family does each cue card belong to?', { pl: 'PLACES', ev: 'EVENTS (a story)', ob: 'ORGANISATIONS / OBJECTS', im: 'FUTURE / IMAGINED', ab: 'ABSTRACT' }, [
      ['a piece of advice you received that helped you', 'ab', 'advice là ý trừu tượng → kéo về một trải nghiệm.'],
      ['a website or app you use a lot', 'ob', 'WHAT → HOW I USE IT → WHY USEFUL → ME.'],
      ['a time when you helped someone', 'ev', 'a time when → kể chuyện 6 bước.'],
      ['a skill you would like to learn in the future', 'im', 'would like to → would suốt bài.'],
      ['a sports club or team in your area', 'ob', 'Câu lạc bộ, đội nhóm là một tổ chức: WHAT → STORY → WHY → ME.'],
      ['a quiet place where you like to spend time', 'pl', 'Nơi chốn.'],
      ['a law in your country that you think is useful', 'ab', 'Luật → trừu tượng.'],
    ]),
    M('gram', 'Advanced comparison', 'Choose the correct form.', [
      ['Tet is ____ commercialised than it was.', 'far more', ['very more', 'far most'], 'far / much + so sánh hơn.'],
      ['Festivals are not ____ long as they used to be.', 'as', ['so than', 'more'], 'not as … as.'],
      ['____ people get, the less time they spend on traditions.', 'The busier', ['More busy', 'The more busier'], 'The + so sánh hơn, the + so sánh hơn.'],
      ['My grandparents made everything at home, ____ we buy most things.', 'whereas', ['despite', 'unlike'], 'whereas + mệnh đề.'],
      ['____ Tet and Christmas focus on family.', 'Both', ['Neither', 'Either'], 'Both … and … = cả hai.'],
    ]),
    E('gram', 'Comparison mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Gifts are more expensiver than before.', 'Gifts are more expensive than before.', 'more + expensive.', ['Gifts are far more expensive than before.']],
      ['More you practise, the more confident you become.', 'The more you practise, the more confident you become.', 'Cả hai vế đều có the.'],
      ['Tet is very more crowded than Mid-Autumn Festival.', 'Tet is much more crowded than Mid-Autumn Festival.', 'much / far + so sánh hơn, không dùng very.', ['Tet is far more crowded than Mid-Autumn Festival.']],
    ]),
    C('p3', 'All the question types', 'Name the type of each question about festivals.', P3_TYPES, [
      ['Why do people celebrate traditional festivals?', 'wh', 'Why → WHY 3 tầng.'],
      ['Do you think festivals have become too commercialised?', 'op', 'Do you think → ý kiến cân bằng.'],
      ["How have celebrations changed compared with your grandparents' time?", 'ti', 'changed … grandparents\' time → trục thời gian.'],
      ['What problems do big festivals cause, and how can they be solved?', 'ps', 'problems … solved.'],
      ['What are the advantages and disadvantages of having many public holidays?', 'ad', 'Lợi / hại cho ai.'],
      ['Should the government spend money on preserving traditional festivals?', 'ro', 'Should the government → ROLE.'],
      ['How are festivals in Vietnam different from festivals in Western countries?', 'co', 'different from → so sánh.'],
      ['Will traditional festivals disappear in the future?', 'ti', 'Will … in the future → THEN · NOW · NEXT.'],
    ]),
  ],
};
