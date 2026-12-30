// Quyển 3 (Band 6–7) — see practice1.js / dsl.js.
'use strict';
const { M, G, T, E, C, X, O } = require('./dsl');

const TOOLS = { d: 'DIRECT', v: 'DEVELOP', m: 'DEMONSTRATE', s: 'DIVERSIFY', c: 'DECIDE' };

module.exports = {
  1: [
    M('lang', 'Hide the framework', 'Choose the more natural (Band 7) version of each step.', [
      ['Opening — Do you like your major?', "Honestly, more than I expected to.", ['Yes, of course. I like my major.', 'I think that I like my major.'], 'Câu mở có thái độ, không “Yes, of course” / “I think”.'],
      ['Reason', "The thing is, I get to solve real problems.", ['The first reason is that it is interesting.', 'Firstly, it is useful for my future.'], 'The thing is,… thay cho The first reason is…'],
      ['Example', 'Like last week, I spent two hours chasing one tiny bug.', ['For example, it is very interesting.', 'Secondly, for example, last week.'], 'Like last week… nghe như đang trò chuyện.'],
      ['Extra layer', 'Mind you, the deadlines are brutal.', ['Moreover, the deadlines are difficult.', 'In addition, there are deadlines.'], 'Mind you = ý đối lập nhẹ trong văn nói.'],
      ['Ending', "…so yeah, I can see myself doing it long-term.", ["That's all.", 'In conclusion, I like my major.'], 'Kết mềm, không “In conclusion”.'],
    ]),
    X('lang', 'Openings by attitude', 'Match each attitude with a natural opening.', [
      ['strong yes', 'Oh, definitely.', 'Đồng ý mạnh.'],
      ['soft yes', "Yeah, I'd say so.", 'Đồng ý nhẹ.'],
      ['not really', "Not as much as I'd like to.", 'Không hẳn.'],
      ['undecided', "Hmm, that's a tricky one.", 'Phân vân.'],
      ['surprising', 'Funnily enough, quite the opposite.', 'Bất ngờ / thú vị.'],
    ]),
    M('gram', 'Tenses for work and study', 'Choose the correct verb form.', [
      ['I ____ as an accountant for a bank.', 'work', ['am working since 2020', 'have work'], 'Công việc ổn định → present simple.'],
      ["These days I ____ on a big project, so I'm doing a lot of overtime.", "'m working", ['work since', "'ve work"], 'Tạm thời “dạo này” → present continuous.'],
      ['I ____ marketing for three years.', "'ve been studying", ["'m studying", 'study'], 'for three years, vẫn tiếp diễn → present perfect continuous.'],
      ['I ____ two internships already.', "'ve finished", ["'ve been finishing", 'finish'], 'Số lượng đến nay → present perfect.'],
    ]),
    E('gram', 'since and for', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I am working here since 2022.', "I've been working here since 2022.", 'since → present perfect continuous.', ['I have been working here since 2022.', "I've worked here since 2022."]],
      ['I learn English for ten years.', "I've been learning English for ten years.", 'for ten years đến nay → have been learning.', ['I have been learning English for ten years.', "I've learnt English for ten years.", "I've learned English for ten years."]],
      ["I've been working there since two years.", "I've been working there for two years.", 'for + khoảng thời gian; since + mốc.', ['I have been working there for two years.']],
    ]),
    M('pron', 'Thought groups', 'Choose the version with natural pauses ( / ).', [
      ["To be honest, the hardest part isn't the work itself but the commute.", "To be honest / the hardest part / isn't the work itself / but the commute.", ["To be / honest the hardest / part isn't the work itself but / the commute.", "To be honest the / hardest part isn't the / work itself but the / commute."], 'Ngắt sau cụm trạng ngữ, trước but; không ngắt sau the.'],
      ["I've been working at a logistics company for about two years now.", "I've been working / at a logistics company / for about two years now.", ["I've been / working at a / logistics company for / about two years now.", "I've been working at / a logistics / company for about / two years now."], 'Mỗi cụm 3–6 từ, trọn ý.'],
    ]),
  ],
  2: [
    C('lang', 'Six kinds of Part 1 question', 'Name the type of each question.', { p: 'Preference', h: 'Habit', y: 'Yes/No opinion', a: 'Past', c: 'Change', w: 'Hypothetical' }, [
      ['Do you prefer weekdays or weekends?', 'p', 'prefer A or B → phải chọn.'],
      ['When did you get your first phone?', 'a', 'did → quá khứ.'],
      ['Would you ever buy a second-hand phone?', 'w', 'Would you → giả định.'],
      ['How do you usually spend your Saturday?', 'h', 'usually → thói quen.'],
      ['Do you think shopping is a waste of time?', 'y', 'Do you think → ý kiến Yes/No.'],
      ['Has the way you shop changed in recent years?', 'c', 'Has … changed → thay đổi.'],
      ['Is it better to buy things online or in shops?', 'p', 'Nghe như Yes/No nhưng phải chọn một → Preference.'],
    ]),
    O('lang', 'It depends: four steps', 'Put the answer in order: specific condition → case A → case B → decision.', [
      ['Do you prefer shopping online or in stores?', ["It depends on what I'm buying, really.", 'For cheap things like phone cases, I just order online.', 'But for clothes or anything expensive, I want to see it first.', "Most of the time, though, I'd say I'm an online shopper."], 'Điều kiện → kịch bản A → kịch bản B → CHỐT.'],
      ['Do you usually spend your weekends at home?', ['That depends on how tired I am.', "If it's been a hectic week, I barely leave my bed.", "If not, I'm usually out with friends by nine.", 'On balance, though, home wins.'], 'Không có câu CHỐT thì It depends chỉ là né tránh.'],
    ]),
    M('lang', 'Add the decision', 'Choose the best final sentence.', [
      ["It depends on the weather. If it's sunny, I go cycling by the river; if it rains, I just binge-watch something.", "Generally speaking, though, I'm an outdoor person.", ['It depends on the weather, you know.', 'Sometimes it is sunny.'], 'Chốt nghiêng về một phía.'],
      ["It depends on who I'm with. With my parents we go to the pagoda; with friends we end up in a coffee shop.", "But if I had to choose, I'd go for the coffee shop.", ['So it depends on people.', 'My parents and my friends are different.'], 'But if I had to choose,…'],
      ['It depends on how much I need it. Cheap things I buy on impulse, expensive things I research for weeks.', "On balance, though, I'm quite a careful shopper.", ['Cheap things are cheap.', 'It really depends, actually.'], 'On balance,… = xét chung.'],
    ]),
    E('gram', 'depend on + wh- clause', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['It depends the weather.', 'It depends on the weather.', 'depend ON + danh từ.'],
      ['It depends on if I have time.', 'It depends on whether I have time.', 'Sau giới từ on dùng whether, không if.'],
      ['It depends on how much does it cost.', 'It depends on how much it costs.', 'Mệnh đề sau how much ở dạng khẳng định.'],
      ["It's depend on who I'm with.", "It depends on who I'm with.", 'depend là động từ thường, không đi với is.', ["It depends on who I am with."]],
    ]),
    M('pron', 'It depends… ↗ or ↘?', 'Choose the right intonation.', [
      ["“It depends / on what I'm buying.”", 'depends ↗ … buying ↘', ['depends ↘ … buying ↗', 'depends ↘ … buying ↘'], 'Lên giọng ở depends = “tôi chưa nói xong”.'],
      ['“Do you prefer shopping online or in stores?”', 'online ↗ … stores ↘', ['online ↘ … stores ↗', 'online ↗ … stores ↗'], 'Lựa chọn đầu lên, lựa chọn cuối xuống.'],
      ['“For clothes, shoes, and anything expensive, I go to a store.”', 'clothes ↗, shoes ↗, expensive ↘', ['clothes ↘, shoes ↘, expensive ↗', 'clothes ↘, shoes ↘, expensive ↘'], 'Liệt kê: chỉ mục cuối xuống giọng.'],
    ]),
  ],
  3: [
    M('lang', 'From written linkers to spoken markers', 'Choose the version that sounds like real speech.', [
      ['Moreover, it helps me relax.', 'Plus, it helps me relax.', ['Furthermore, it helps me relax.', 'Secondly, it helps me relax.'], 'Plus / On top of that = thêm ý khi nói.'],
      ["I like K-pop. However, I don't like all the groups.", "I'm into K-pop. Mind you, I can't stand some of the groups.", ["I like K-pop. Nevertheless, I don't like all the groups.", "I like K-pop. In contrast, I don't like all the groups."], 'Mind you = nhượng bộ khẩu ngữ.'],
      ['In conclusion, music is very important in my life.', "So yeah, at the end of the day, I couldn't live without music.", ['To conclude, music is very important.', 'To sum up, music is important.'], 'So yeah, / At the end of the day, = chốt khi nói.'],
      ['For example, last week I watched a film three times.', 'Like last week, I watched the same film three times.', ['For instance as an example, I watched a film.', 'Such as last week I watched a film.'], 'Like last week… = ví dụ tự nhiên.'],
      ["Therefore, I don't go to the cinema very often.", "…which is why I hardly ever go to the cinema.", ["Thus, I don't go to the cinema.", "Hence, I don't go to the cinema."], 'which is why… = kết quả khi nói.'],
    ]),
    G('lang', 'The right marker for the job', 'Complete the answer about Vietnamese rap with the markers.', [
      ["I used to be a huge fan. ____ , I still listen to it on the way to work.", ["Don't get me wrong|To be fair|That said|Having said that|Mind you"], 'Nhượng bộ: không còn mê như trước nhưng vẫn nghe. That said / Mind you cũng đúng.'],
      ["____ , I've got a bit tired of the lyrics — they all seem to be about money.", ['That said|The thing is|Mind you|Having said that'], 'Đối lập: vẫn nghe nhưng đã chán lời. The thing is cũng đúng.'],
      ['____ my favourite artist: his first album was brilliant, but the new one is just the same three ideas.', ['Take'], 'Take + ví dụ: “Lấy … làm ví dụ”.'],
      ["____ I've been getting into old jazz recently.", ["That's probably why|So"], 'Kết quả: vì chán rap nên chuyển sang jazz. So cũng đúng.'],
      ["____ , I'm not giving up on rap completely.", ["Mind you|Having said that|That said|Don't get me wrong"], 'Nhượng bộ cuối: nói vậy chứ chưa bỏ hẳn. Having said that cũng đúng.'],
    ]),
    C('lang', 'What does the marker do?', 'Sort the markers by function.', { t: 'Buy time', a: 'Add an idea', c: 'Contrast / concede', z: 'Wrap up' }, [
      ['Hmm, let me think.', 't', 'Mua thời gian.'], ['How can I put this?', 't', 'Mua thời gian.'],
      ['On top of that,', 'a', 'Thêm ý.'], ['Not to mention…', 'a', 'Thêm ý.'],
      ['Mind you,', 'c', 'Nhượng bộ.'], ['Then again,', 'c', 'Nhìn lại mặt kia.'], ['Having said that,', 'c', 'Nhượng bộ.'],
      ['At the end of the day,', 'z', 'Chốt.'], ['So yeah, …', 'z', 'Chốt nhẹ.'],
    ]),
    C('pron', 'Weak or strong form?', 'How is the word in CAPITALS said in each sentence?', { w: 'Weak (/ə/)', s: 'Strong (full vowel)' }, [
      ['a lot OF time', 'w', '/əv/.'], ['I want TO go', 'w', '/tə/.'], ['good FOR you', 'w', '/fə/.'], ['I CAN read music', 'w', '/kən/ trong câu khẳng định.'], ['It WAS great', 'w', '/wəz/.'],
      ['Yes, I CAN.', 's', 'Cuối câu → /kæn/.'], ["Who is it FOR?", 's', 'Cuối câu → /fɔː/.'], ['Yes, it WAS.', 's', 'Cuối câu → /wɒz/.'],
    ]),
  ],
  4: [
    M('gram', 'Talking about learning', 'Choose the correct form.', [
      ['It took me about three months ____ the hang of it.', 'to get', ['for getting', 'getting'], 'It took me + thời gian + to V.'],
      ["I ____ myself Japanese since last summer.", "'ve been teaching", ["'m teaching", 'teach'], 'since → present perfect continuous.'],
      ['By the time I finished the course, I ____ about twenty short videos.', 'had made', ['have made', 'made already'], 'By the time + quá khứ, had + V3.'],
      ['____ I practised, the more confident I became.', 'The more', ['More', 'As more'], 'The more…, the more…'],
      ['I wish I ____ earlier.', 'had started', ['started', 'have started'], 'Tiếc về quá khứ: I wish I had + V3.'],
    ]),
    E('gram', 'Learning-process mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['It took me three months for learning it.', 'It took me three months to learn it.', 'It took me + thời gian + to V.'],
      ['The more I practised, more confident I became.', 'The more I practised, the more confident I became.', 'Cả hai vế đều có the.'],
      ['I wish I have started earlier.', 'I wish I had started earlier.', 'I wish + had + V3.'],
      ["I've been learning guitar since six months.", "I've been learning guitar for six months.", 'for + khoảng thời gian.', ["I've been learning the guitar for six months."]],
    ]),
    X('lang', 'Three self-study techniques', 'Match each technique with what you do.', [
      ['shadowing', 'play a short clip and speak along with it, copying the rhythm', 'Bám theo nhịp, trọng âm của người nói.'],
      ['4-3-2', 'tell the same story three times, in less time each time', 'Nói lại cùng nội dung, rút ngắn thời gian → trôi hơn.'],
      ['record and review', 'listen to your own answer and note three things to fix', 'Nghe lại chính mình.'],
      ['AI as examiner', 'ask it to put one question at a time and wait for your spoken answer', 'AI hỏi từng câu; bạn nói phần lớn thời gian.'],
    ]),
    M('pron', 'Find the beat', 'Which words carry the beat (stress)?', [
      ["It took me a while to get the hang of it, but now I love it.", 'took, while, hang, now, love', ['it, me, to, the, of', 'me, a, get, but, it'], 'Từ mang thông tin được nhấn; từ nhỏ bị nén lại.'],
      ["I've been learning to edit videos on YouTube for about six months.", 'learning, edit, videos, YouTube, six, months', ['been, to, on, for, about', "I've, to, on, for"], 'Giữ nhịp đều theo các từ nhấn.'],
    ]),
  ],
  5: [
    X('lang', 'One story, many cue cards', 'Which story from a story bank fits each cue card best?', [
      ['a person who taught you a skill', 'PERSON — my uncle, who showed me how to fix my bike', 'Câu chuyện về một NGƯỜI.'],
      ['a time you got lost', 'TRIP — the night our motorbikes broke down near Da Lat', 'Câu chuyện CHUYẾN ĐI.'],
      ['something you would hate to lose', "OBJECT — my grandfather's old watch", 'Câu chuyện ĐỒ VẬT.'],
      ['an important choice you made', 'DECISION — leaving a bank job to study design', 'Câu chuyện QUYẾT ĐỊNH.'],
      ['a goal you worked hard for', 'SUCCESS — running my first half marathon', 'Câu chuyện THÀNH CÔNG / KHÓ KHĂN.'],
    ]),
    M('lang', 'A moment, not a list', 'Choose the sentence that shows a real MOMENT.', [
      ['Describe a person who has influenced you.', 'She put my essay down, looked at me and said, “You\'re better than you think.”', ['She is kind, patient, friendly and intelligent.', 'She has influenced me a lot in my life.'], 'Một hành động + một câu nói trực tiếp.'],
      ['Describe an older person you admire.', "At 78, he got up at five to repair the neighbours' roof after the storm.", ['He is old but he is very healthy and good.', 'Everybody admires him because he is admirable.'], 'Chi tiết cụ thể thay cho chuỗi tính từ.'],
      ['Describe a good teacher.', 'One evening she stayed until eight just to explain the same equation five times.', ['My teacher teaches very well.', 'I think teachers are important in society.'], 'Một buổi tối cụ thể → giám khảo hình dung được.'],
    ]),
    E('gram', 'Relative clauses and reported speech', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ["She's someone who I really look up to her.", "She's someone who I really look up to.", 'who đã thay cho her → bỏ her.', ["She's someone I really look up to.", "She's someone that I really look up to."]],
      ['My uncle, that runs a small garage, taught me to fix my bike.', 'My uncle, who runs a small garage, taught me to fix my bike.', 'Có dấu phẩy → who, không dùng that.'],
      ['She told me that I am better than I thought.', 'She told me that I was better than I thought.', 'Tường thuật → lùi thì.', ['She told me I was better than I thought.']],
      ["He's the person which taught me to cook.", "He's the person who taught me to cook.", 'Người → who.', ["He's the person that taught me to cook."]],
    ]),
    M('pron', 'Emphatic stress', 'Which word should carry the strongest stress?', [
      ['I was genuinely touched.', 'genuinely', ['was', 'I'], 'Từ tăng cường thường nhận trọng âm mạnh nhất.'],
      ['She never gave up on me.', 'never', ['She', 'on'], 'Từ phủ định never được nhấn.'],
      ['It was absolutely terrifying.', 'absolutely', ['It', 'was'], 'absolutely + tính từ mạnh.'],
    ]),
    O('p3', 'A nuanced opinion', 'Put the answer in order.', [
      ['Are celebrities good role models for young people?', ['Up to a point, yes, but I think it depends on what they are famous for.', "Athletes, for instance, show teenagers what years of hard training look like.", "Take Nguyen Thi Anh Vien — lots of kids in my area started swimming because of her.", "That said, I wouldn't say the same about people who are only famous for scandals.", 'So overall, some of them are, but parents still matter far more.'], 'Mức độ → lý do → người thật → giới hạn phạm vi → chốt.'],
    ]),
  ],
  6: [
    M('lang', 'Precise adjectives + ZOOM', 'Choose the best upgrade.', [
      ['My phone is old but good.', "My phone's pretty battered — there's a crack across one corner — but it's never let me down.", ['My phone is very old but very good.', 'My phone is old, nice and good.'], 'battered + chi tiết vết nứt.'],
      ['The café is small and nice.', "It's a tiny place tucked away down an alley, with just four tables and the smell of roasted beans.", ['The café is really small and really nice.', 'It is a beautiful small nice café.'], 'tucked away + con số + mùi.'],
      ["My grandmother's house is old and beautiful.", "It's a hundred-year-old wooden house, and the floor creaks every time you walk in.", ["My grandmother's house is ancient and very beautiful.", 'The house is old, so it is beautiful.'], 'Con số + âm thanh.'],
      ['The bag was expensive but I like it.', "The bag cost a fortune, but I still run my hand over the leather every time I pick it up.", ['The bag was very expensive, but I like it a lot.', 'The bag was not cheap but it is good.'], 'cost a fortune + cảm giác chạm.'],
    ]),
    M('gram', 'How much more?', 'Choose the correct form.', [
      ['Shopping online is ____ than going to the mall.', 'far cheaper', ['more cheaper', 'very cheaper'], 'far / much + so sánh hơn.'],
      ['Markets are ____ as hygienic as supermarkets.', 'nowhere near', ['no where', 'not near'], 'nowhere near as … as = kém xa.'],
      ['It was ____ more expensive than I had expected.', 'slightly', ['very', 'nowhere'], 'slightly = nhỉnh hơn một chút.'],
      ['____ it is, the faster it sells.', 'The cheaper', ['Cheaper', 'The more cheap'], 'The + so sánh hơn, the + so sánh hơn.'],
    ]),
    E('gram', 'Comparison mistakes at Band 6', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Buying second-hand is more cheaper.', 'Buying second-hand is much cheaper.', 'much / far + cheaper.', ['Buying second-hand is cheaper.', 'Buying second-hand is far cheaper.']],
      ['The service is much more better now.', 'The service is much better now.', 'better đã là so sánh hơn.'],
      ['Malls are nowhere near as cheap than markets.', 'Malls are nowhere near as cheap as markets.', 'as … as.'],
    ]),
    M('pron', 'Contrastive stress', 'Which words should be stressed?', [
      ['Young people shop online, whereas older people prefer markets.', 'YOUNG … ONLINE / OLDER … MARKETS', ['people … people', 'shop … prefer'], 'Nhấn các cặp tạo ra đối lập.'],
      ["It's not the product that sells — it's the story behind it.", 'PRODUCT … STORY', ['not … behind', 'sells … it'], 'Đối lập product / story.'],
      ['Back then it was the neighbour; now it\'s a reviewer.', 'THEN … NEIGHBOUR / NOW … REVIEWER', ['it … it', 'Back … a'], 'Xưa / nay.'],
    ]),
    O('p3', 'COMPARE+', 'Put the answer in order: overview → difference with degree → surprising similarity → judgement.', [
      ['How is shopping today different from shopping in the past?', ["It's changed almost beyond recognition, I'd say.", "The biggest difference is speed: my mum used to spend a whole morning at the market, whereas I order everything in ten minutes.", 'Funnily enough, though, we both still ask other people before buying — she asked the neighbours, and I read reviews.', "So the tools are far more convenient, but the habits aren't as new as we think."], 'Điểm giống bất ngờ là thứ tách Band 7 khỏi Band 6.'],
    ]),
  ],
  7: [
    T('gram', 'Four tenses in one story', 'Type the correct form of the verb in brackets.', [
      ['I ____ (study) for my final exams when my father ____ (call) with the news.', ['was studying', 'called'], 'Bối cảnh → was studying; biến cố → called.'],
      ['By the time I ____ (make) up my mind, the deadline ____ (already / pass).', ['made', 'had already passed'], 'By the time + past simple, had + V3.'],
      ["When I was a kid, I ____ (spend) every summer at my grandparents' house.", ['would spend|used to spend|spent'], 'Thói quen cũ → would / used to.'],
      ['I ____ (never / live) alone before, so the first month ____ (be) really hard.', ["had never lived|'d never lived", 'was'], 'Trước thời điểm đó → had never lived.'],
      ['While we ____ (wait) for the results, nobody ____ (say) a word.', ['were waiting', 'said'], 'While + past continuous.'],
    ]),
    X('gram', 'Conditionals for reflection', 'Match the two halves.', [
      ['If I had stayed at the bank, …', 'I would have earned much more that year.', 'Loại 3: quá khứ → quá khứ (that year).'],
      ["If I hadn't left my job back then, …", 'I would probably still be unhappy now.', 'Hỗn hợp: quá khứ → hiện tại (now).'],
      ["If I weren't so stubborn, …", 'I would have listened to my parents.', 'Hỗn hợp: tính cách hiện tại → quá khứ.'],
    ]),
    E('gram', 'Reflection mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['If I would have stayed, I would have regretted it.', 'If I had stayed, I would have regretted it.', 'Sau if: had + V3, không would have.'],
      ['If I stayed at the bank last year, I would have been miserable.', 'If I had stayed at the bank last year, I would have been miserable.', 'Quá khứ không có thật → had stayed.'],
      ['When I arrived, the bus already left.', 'When I arrived, the bus had already left.', 'Việc xảy ra trước → past perfect.'],
    ]),
    M('pron', 'Storytelling voice', 'What should you do at the turning point?', [
      ['And then he said… “When I was your age, I chose safety every time.”', 'pause for a second before the quote', ['speak faster to finish the story', 'read every word with the same pitch'], 'Ngắt 1 giây → người nghe chờ đợi.'],
      ["Quoting your grandfather's words", 'lower and slow down your voice a little', ['laugh loudly', 'keep exactly the same voice'], 'Đổi giọng nhẹ khi trích lời nhân vật.'],
      ['I was expecting him to tell me to take the safe option… Instead, he was quiet for a while.', 'option ↗ … Instead ↘', ['option ↘ … Instead ↗', 'option ↘ … Instead ↘'], '↗ = chưa xong; ↘ = xong.'],
    ]),
    C('p3', 'Surface reason or root cause?', 'Why do young people change jobs more often than in the past?', { s: 'Surface reason', r: 'Root cause' }, [
      ['They want a higher salary.', 's', 'Lý do ai cũng thấy ngay.'], ['They get bored easily.', 's', 'Lý do bề mặt.'], ["They don't like their boss.", 's', 'Lý do bề mặt.'],
      ["Companies no longer offer jobs for life, so loyalty isn't rewarded.", 'r', 'Thay đổi trong hệ thống việc làm → gốc.'], ['Many marry later, so they can afford to take risks.', 'r', 'Thay đổi xã hội → gốc.'], ['Their parents\' generation needed stability; they grew up expecting choice.', 'r', 'Khác biệt giá trị giữa hai thế hệ → gốc.'],
    ]),
  ],
  8: [
    C('lang', 'The 4D+ frame', 'Should schools teach practical skills? Decide which D each sentence is.', TOOLS, [
      ["Yes, absolutely — I'm surprised it isn't already standard.", 'd', 'Trả lời thẳng → DIRECT.'],
      ['The thing is, schools are supposed to prepare us for life, but they mainly prepare us for exams.', 'v', 'Giải thích vì sao → DEVELOP.'],
      ['Take my own case: when I moved to Saigon, I ran out of money by the twentieth.', 'm', 'Ví dụ thật → DEMONSTRATE.'],
      ["Twenty years ago this wasn't such a big problem, because children helped more at home.", 's', 'Mở sang góc xưa – nay → DIVERSIFY.'],
      ['Some people would argue that this is the parents\' job, though.', 's', 'Đưa góc nhìn khác → DIVERSIFY.'],
      ['So all in all, even one hour a week would make a real difference.', 'c', 'Chốt → DECIDE.'],
    ]),
    M('lang', 'Which extension technique?', 'Is it better to study at university or to start working straight after school? Name the technique.', [
      ['“For people who want to become doctors, obviously university is essential, whereas for someone who wants to be a chef…”', 'compare different groups of people', ['define a key word', 'give an example from another country'], 'For people who… whereas for… = chia nhóm người.'],
      ['“Imagine an 18-year-old who spends four years and a lot of money on a degree she never uses…”', 'imagine a specific situation', ['compare past and present', 'define a key word'], 'Imagine… = giả định một tình huống.'],
      ["“It depends what we mean by ‘better’ — better paid, or happier?”", 'define a key word', ['imagine a specific situation', 'compare different groups of people'], 'what we mean by… = định nghĩa lại từ khoá.'],
      ['“In Germany, for example, a lot of young people do apprenticeships instead…”', 'give an example from another country', ['compare past and present', 'define a key word'], 'In Germany… = nhìn ra nước khác.'],
    ]),
    M('gram', 'Structures that help you go on', 'Choose the correct form.', [
      ['____ both parents work, children learn less at home.', 'Now that', ['Now', 'Because of'], 'Now that + mệnh đề = vì bây giờ…'],
      ['____ worries me is that students forget everything after the exam.', 'What', ['That', 'It'], 'What + V… is that… (câu cleft).'],
      ['The earlier children start, ____ natural it becomes.', 'the more', ['more', 'the most'], 'The + so sánh hơn, the + so sánh hơn.'],
      ["It's not only cheaper ____ far more flexible.", 'but also', ['and also', 'also but'], 'not only … but also …'],
      ["It's much harder for teachers today ____ students' attention.", 'to keep', ['keep', 'keeping'], "It's + adj + for sb + to V."],
    ]),
    O('lang', 'From 30 to 70 seconds', 'Put the extended answer in order.', [
      ['Do you think online learning will replace traditional classrooms?', ["No, I doubt it, at least not completely.", 'Students need to be with other people, because that is what keeps them motivated.', 'During Covid, for example, my younger brother lost interest after just a few weeks of online classes.', "It might be different for adults, though — my aunt did a whole accounting course online while working full-time.", 'So online learning will grow, but I think it will sit next to classrooms, not replace them.'], 'DIRECT → DEVELOP → DEMONSTRATE → DIVERSIFY → DECIDE.'],
    ]),
    M('pron', 'Pitch reset', 'Where should your voice go UP a little?', [
      ['A 70-second Part 3 answer', 'at the beginning of each new idea', ['at the end of every sentence', 'only on the last word'], 'Nâng giọng ở đầu mỗi ý mới, hạ dần đến cuối ý.'],
      ['“…they mainly prepare us for exams. Take my own case: when I moved to Saigon…”', 'on “Take my own case”', ['on “exams”', 'on “us for”'], 'Take my own case = ý mới bắt đầu.'],
    ]),
  ],
  9: [
    M('lang', 'Rank, don\'t list', 'Choose the answer that EVALUATES.', [
      ['What are the advantages of using AI in education?', 'The biggest advantage, by far, is personalised feedback.', ['There are many advantages: feedback, speed, ideas and price.', 'Firstly feedback, secondly speed, thirdly price.'], 'by far + xếp hạng.'],
      ['Do the benefits of smartphones outweigh the drawbacks?', 'On balance, yes — but only if people control how long they use them.', ['Smartphones have benefits and drawbacks.', 'Yes, because smartphones are very useful and good.'], 'Có phán quyết + điều kiện.'],
      ['Who benefits most from working at home?', "Parents with young children, I'd say; new graduates probably lose out.", ['Everybody benefits from working at home.', 'Working at home is popular now.'], 'Chỉ rõ nhóm được lợi / chịu thiệt.'],
    ]),
    X('lang', 'A solution that works', 'Problem: fake news spreads quickly online. Match each part of the solution.', [
      ['WHAT', 'teach media literacy', 'Giải pháp là gì.'],
      ['WHO', 'secondary schools, with help from journalists', 'Ai làm.'],
      ['HOW', 'one short lesson a month checking real headlines', 'Làm thế nào.'],
      ['LIMIT', "it won't reach older people, who share the most fake news", 'Giới hạn của giải pháp.'],
    ]),
    G('gram', 'Conditions for judging', 'Complete the sentences.', [
      ["It's useful ____ students use it to check, not to copy.", ['as long as'], 'as long as = miễn là.'],
      ["It won't work ____ parents set an example.", ['unless'], 'unless = trừ khi.'],
      ["Companies need clear rules; ____ , they'll collect as much data as they can.", ['otherwise'], 'otherwise = nếu không thì.'],
      ['If schools banned phones completely, kids ____ just use them secretly.', ['would'], 'If + past, would + V.'],
    ]),
    E('gram', 'Condition mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['It is a good idea as long as it will be cheap.', 'It is a good idea as long as it is cheap.', 'as long as + hiện tại.', ["It's a good idea as long as it's cheap."]],
      ["It is dangerous unless you don't use it carefully.", 'It is dangerous unless you use it carefully.', 'unless đã phủ định.', ["It's dangerous unless you use it carefully."]],
      ['If schools banned phones, students will use them secretly.', 'If schools banned phones, students would use them secretly.', 'If + past → would.'],
    ]),
    M('pron', 'Stress the judgement', 'Which word should carry the main stress?', [
      ['The biggest advantage, by far, is personalised feedback.', 'biggest', ['advantage', 'is'], 'Từ mang đánh giá nhận trọng âm.'],
      ["They do more good than harm — but only if they're used properly.", 'only', ['they', 'if'], 'only = điều kiện quan trọng nhất.'],
      ["It's great as a tutor, but harmful as a shortcut.", 'tutor … shortcut', ['as … as', "It's … but"], 'Nhấn cặp đối lập.'],
    ]),
  ],
  10: [
    O('lang', 'The certainty scale', 'Put the predictions in order from MOST certain to LEAST certain.', [
      ['Will cities become greener?', ['Cities are bound to become greener.', 'Cities will in all likelihood become greener.', 'Cities may well become greener.', 'Cities might become greener.', "I can't see cities becoming greener."], 'bound to (~95%) → in all likelihood → may well → might → I can\'t see… (~5%).'],
    ]),
    M('lang', 'Soften absolute predictions', 'Choose the best careful version.', [
      ['In the future, everyone will work from home.', 'More office workers will probably work from home, since the technology is already there.', ['In the future, all people will work from home.', 'Working from home is the future.'], 'Giới hạn nhóm + probably + căn cứ.'],
      ['Plastic bags will disappear.', "Plastic bags are likely to become rarer, at least in supermarkets that already charge for them.", ['Plastic bags will never exist.', 'Plastic bags must disappear.'], 'be likely to + giới hạn.'],
      ['Climate change will be solved by technology.', "Technology may well help to some extent, but I can't see it solving the problem on its own.", ['Technology solves everything.', 'Climate change will be solved.'], 'to some extent + I can\'t see it…'],
    ]),
    M('gram', 'Future forms for predictions', 'Choose the correct form.', [
      ['In 2040, most people ____ electric vehicles.', 'will be driving', ['will driving', 'will have drive'], 'Đang diễn ra tại mốc tương lai → will be + V-ing.'],
      ['By 2050, many coastal areas ____ .', 'will have disappeared', ['will disappearing', 'have disappeared'], 'By + mốc tương lai → will have + V3.'],
      ['Prices are likely ____ .', 'to rise', ['rising', 'rise'], 'be likely to + V.'],
      ['Things are bound ____ as the population grows.', 'to change', ['changing', 'change'], 'be bound to + V.'],
      ['Cities ____ hotter.', 'will probably get', ['probably will to get', 'will probably getting'], 'will + probably + V.'],
    ]),
    E('gram', 'Prediction mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['People will using more public transport.', 'People will use more public transport.', 'will + V hoặc will be + V-ing.', ['People will be using more public transport.']],
      ['If everyone stopped driving, the air will be cleaner.', 'If everyone stopped driving, the air would be cleaner.', 'If + past → would.'],
      ['By 2050, the sea level will risen a lot.', 'By 2050, the sea level will have risen a lot.', 'will HAVE + V3.'],
    ]),
    X('pron', 'Contractions of will, would and have', 'Match the written form with the spoken form.', [
      ['it will', "it'll /ˈɪtl/", 'it will → it\'ll.'], ['it would', "it'd /ˈɪtəd/", 'it would → it\'d.'], ['would have', "would've /ˈwʊdəv/", 'would have → would\'ve.'], ['there would be', "there'd be /ðeəd biː/", 'there would → there\'d.'],
    ]),
  ],
  11: [
    O('lang', 'Build a bridge', 'Put the opening in order: opening → bridge to your story → back to the topic.', [
      ['Describe a rule that you think is important.', ["The rule I'd like to talk about is quite a small one: no phones at the dinner table.", 'It reminds me of a dinner two years ago when nobody noticed my grandmother had stopped talking.', "She just smiled and said, “I'll wait until you're all finished.”", "So that's why, for me, it's a rule worth keeping."], 'Mở → bắc cầu sang câu chuyện thật → khoảnh khắc → quay về đề.'],
      ["Describe a goal you haven't achieved yet.", ["One goal I still haven't managed to reach is running a full marathon.", 'The closest I got was last year, when I had to stop at kilometre thirty.', 'I sat on the pavement and a stranger gave me half of her orange.', "So I haven't achieved it yet, but that orange is the reason I'm still trying."], 'Đề “chưa đạt được” vẫn cần một chuyện cụ thể.'],
    ]),
    M('lang', 'Honest ways to start an unfamiliar topic', 'Choose the best first sentence.', [
      ['Describe a law that you think should be changed.', "I'm no expert on law, but there's one that affects me every single morning.", ["I don't have any experience about this.", 'Laws are rules made by the government.'], 'Một câu trung thực rồi vào chuyện ngay.'],
      ['Describe a time you were proud of a family member.', 'The one that comes to mind is the day my brother finally passed his driving test — on the fifth attempt.', ['I am proud of all my family members.', 'It is difficult to talk about this topic.'], 'Chọn ngay một lần cụ thể.'],
      ['Describe a piece of advice you ignored.', "This is slightly embarrassing, but I once ignored my mum's advice about lending money.", ['Advice is very useful in life.', 'My mum gives me a lot of advice every day.'], 'Thái độ + bối cảnh trong một câu.'],
    ]),
    E('gram', 'Rules and permission', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Students are not allowed using phones.', 'Students are not allowed to use phones.', 'be allowed TO + V.', ["Students aren't allowed to use phones."]],
      ['Drivers are banned to use phones.', 'Drivers are banned from using phones.', 'be banned FROM + V-ing.'],
      ["You're supposed wear a helmet.", "You're supposed to wear a helmet.", 'be supposed TO + V.', ['You are supposed to wear a helmet.']],
      ['Sugary drinks should taxed.', 'Sugary drinks should be taxed.', 'Bị động: should BE + V3.'],
      ["It isn't fair for celebrities getting special treatment.", "It isn't fair for celebrities to get special treatment.", "It isn't fair for sb TO + V.", ['It is not fair for celebrities to get special treatment.']],
    ]),
    M('pron', 'Stress that moves', 'Choose the correct stress.', [
      ['photographer', 'phoTOGrapher', ['PHOtographer', 'photoGRAPHer'], 'PHOtograph → phoTOGrapher.'],
      ['photographic', 'photoGRAPHic', ['PHOtographic', 'phoTOGraphic'], '-ic → nhấn âm ngay trước.'],
      ['politician', 'poliTIcian', ['POlitician', 'poLItician'], 'POLitics → poliTIcian → poLITical.'],
      ['economic', 'ecoNOMic', ['eCOnomic', 'Economic'], 'eCONomy → ecoNOMic.'],
      ['beneficial', 'beneFIcial', ['BEneficial', 'beNEficial'], 'BENefit → beneFIcial.'],
      ['advertisement', 'adVERtisement', ['ADvertisement', 'adverTISEment'], 'ADvertise → adVERtisement (Anh-Anh).'],
    ]),
    O('p3', 'In principle… In practice…', 'Put the answer in order.', [
      ['Should parents set strict rules for teenagers?', ['In principle, yes — teenagers do need clear limits.', "In practice, though, very strict rules often just teach them to hide things.", 'A friend of mine, for example, had a nine o\'clock curfew and simply climbed out of the window.', "It comes down to trust, I think: fewer rules, but ones that everybody has agreed on."], 'Nguyên tắc → thực tế → ví dụ → tiêu chí.'],
    ]),
  ],
  12: [
    C('lang', 'Four tools for hard questions', 'Sort the sentences by tool.', { t: 'Buy time', c: 'Clarify', s: 'Make it specific', l: 'Land safely' }, [
      ["That's a big question — I've never really thought about it.", 't', 'Mua thời gian (chỉ một câu!).'], ['Hmm, how can I put this?', 't', 'Mua thời gian.'],
      ['Sorry, what do you mean by “heritage”?', 'c', 'Hỏi lại từ không hiểu.'], ["If I understand correctly, you're asking whether art can change society.", 'c', 'Diễn đạt lại câu hỏi.'],
      ['Let me take films as an example, because I know more about them.', 's', 'Thu hẹp về thứ mình biết.'], ['In my city, for instance, the art museum is free on Sundays.', 's', 'Đưa về một nơi cụ thể.'],
      ["I'm no expert, but from what I've seen, young people do care.", 'l', 'Thừa nhận giới hạn rồi vẫn trả lời.'], ["I can't speak for everyone, but among my friends it's quite common.", 'l', 'Giới hạn phạm vi an toàn.'],
    ]),
    M('lang', 'The first sentence', 'Choose the best first sentence for each abstract question.', [
      ['Is there a difference between art and entertainment?', "Hmm, good question — I'd say the line between them is getting thinner.", ["I don't know anything about art.", 'Art is art and entertainment is entertainment.'], 'Mua thời gian ngắn + có quan điểm.'],
      ['Is censorship of films ever justified?', 'By censorship, do you mean cutting scenes, or banning films completely?', ['Yes. No. Maybe.', 'Films are very popular in my country.'], 'Làm rõ từ khoá trước khi trả lời.'],
      ['Why do humans need stories?', "I've never thought about it like that, but if I look at my little cousin, she can't sleep without one.", ['Humans need stories because stories are needed.', 'Stories are long or short.'], 'Đưa câu trừu tượng về một người cụ thể.'],
    ]),
    E('gram', 'Indirect questions', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Could you tell me what does “heritage” mean?', 'Could you tell me what “heritage” means?', 'Câu hỏi gián tiếp: chủ ngữ + động từ, không does.'],
      ['Do you mean should the government pay?', 'Do you mean whether the government should pay?', 'whether + S + should + V.'],
      ["I'm not sure what do you mean by “mainstream”.", "I'm not sure what you mean by “mainstream”.", 'what you mean, không do.', ["I am not sure what you mean by “mainstream”."]],
      ["You're asking can art change society.", "You're asking whether art can change society.", 'whether + S + can + V.', ["You're asking if art can change society."]],
    ]),
    X('pron', 'Attitude in your voice', 'Match each attitude with its intonation.', [
      ['certain', "“It's definitely worth it.” — a firm fall ↘", 'Xuống giọng dứt khoát.'],
      ['doubtful', '“It might be worth it…” — fall-rise ↘↗', 'Xuống rồi lên = còn nghi ngờ.'],
      ['surprised', "“Really? I'd never thought of that.” — a high rise ↗", 'Lên cao.'],
      ['listing, not finished', '“music, films, painting…” — a small rise on each item ↗', 'Lên nhẹ ở mỗi mục.'],
    ]),
  ],
  13: [
    M('lang', 'Upgrade with a collocation', 'Choose the version with a precise, natural collocation.', [
      ['I work too much and I am very tired.', "I've been burning out lately.", ['I am very very tired of work.', 'I have a big tired from work.'], 'burn out = kiệt sức vì làm quá nhiều.'],
      ['Eating a lot of fast food is bad for your health over time.', 'Eating a lot of fast food takes a toll on your health in the long run.', ['Fast food makes a toll to your health.', 'Eating fast food is bad to health.'], 'take a toll on sth.'],
      ['I started doing yoga last year and now I do it every week.', 'I got into the habit of doing yoga last year.', ['I made the habit to do yoga last year.', 'I entered yoga habit last year.'], 'get into the habit of + V-ing.'],
      ["It's difficult to have time for work and also for exercise.", "It's hard to strike a balance between work and exercise.", ["It's hard to make a balance work and exercise.", "It's hard to hit the balance of work and exercise."], 'strike a balance between A and B.'],
      ['When my father went to hospital, it made me think about my health.', "My father's hospital stay was a real wake-up call for me.", ['My father was a wake-up bell for me.', 'My father woke me up about health.'], 'a wake-up call = hồi chuông cảnh tỉnh.'],
    ]),
    E('gram', 'Collocations Vietnamese learners get wrong', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I play gym three times a week.', 'I go to the gym three times a week.', 'go to the gym, không play gym.'],
      ['Healthy food is good to health.', 'Healthy food is good for your health.', 'good FOR your health.', ['Healthy food is good for health.']],
      ['I reduce stress by relax at home.', 'I reduce stress by relaxing at home.', 'by + V-ing.'],
      ['I had a big stress before the exam.', 'I was under a lot of stress before the exam.', 'be under a lot of stress / be stressed out.', ['I was really stressed before the exam.', 'I was stressed out before the exam.', 'I was very stressed before the exam.']],
      ["I don't sleep enough sleep.", "I don't get enough sleep.", 'get enough sleep.'],
      ['My brother makes sport every weekend.', 'My brother does sport every weekend.', 'do / play sport.', ['My brother plays sport every weekend.']],
    ]),
    C('lang', 'Idioms: safe or risky?', 'Would this phrase help or hurt your score?', { y: 'Natural — use it', n: 'Avoid — overused or wrong' }, [
      ['a wake-up call', 'y', 'Tự nhiên, đúng ngữ cảnh sức khoẻ.'], ['easier said than done', 'y', 'Rất hay gặp trong hội thoại.'], ['a double-edged sword', 'y', 'Hợp với câu lợi / hại.'],
      ['raining cats and dogs', 'n', 'Giám khảo nghe hàng nghìn lần, người bản xứ ít dùng.'], ['as busy as a bee', 'n', 'Sáo mòn.'], ['burn the candle at two ends', 'n', 'Sai chữ: đúng là at BOTH ends.'],
    ]),
    X('pron', 'Connected speech', 'Match the phrase with the way it sounds when spoken fast.', [
      ['next door', 'nex(t) door — the /t/ disappears', '/t/ giữa hai phụ âm bị nuốt.'],
      ['would you', '/ˈwʊdʒu/', 'd + y → /dʒ/.'],
      ["don't you", '/ˈdəʊntʃu/', 't + y → /tʃ/.'],
      ['ten people', '/tem ˈpiːpl/', 'n + p → m.'],
      ['far away', 'far_away — the /r/ is pronounced', 'Nối /r/ trước nguyên âm.'],
    ]),
  ],
  14: [
    E('gram', 'Six high-scoring structures', 'Rewrite each sentence with the structure in brackets.', [
      ['I love the street food in Bangkok. (What… is…)', 'What I love about Bangkok is the street food.', 'What + S + V + is + phần được nhấn.', ['What I love in Bangkok is the street food.']],
      ['The kindness of the locals made the trip memorable. (It was… that…)', 'It was the kindness of the locals that made the trip memorable.', 'It was … that … = câu chẻ.'],
      ["I didn't learn English, so I can't work in tourism now. (mixed conditional)", 'If I had learnt English, I could work in tourism now.', 'If + had V3, could / would + V (now).', ['If I had learned English, I could work in tourism now.', 'If I had learnt English, I would be able to work in tourism now.']],
      ['It was a mistake not to bring a raincoat. (should have)', 'I should have brought a raincoat.', 'should have + V3 = lẽ ra đã nên.', ['We should have brought a raincoat.']],
      ['Ha Long Bay attracts millions of visitors every year. It is a UNESCO site. (which)', 'Ha Long Bay, which is a UNESCO site, attracts millions of visitors every year.', 'Mệnh đề quan hệ không xác định: có dấu phẩy.'],
      ['People believe tourism damages the environment. (It is believed that…)', 'It is believed that tourism damages the environment.', 'It is believed that + mệnh đề.', ['Tourism is believed to damage the environment.']],
    ]),
    E('gram', 'Find and fix', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['What I like about Da Nang is the beaches are clean.', 'What I like about Da Nang is that the beaches are clean.', 'is THAT + mệnh đề.'],
      ['It was my mother who she suggested the trip.', 'It was my mother who suggested the trip.', 'who đã là chủ ngữ.'],
      ["If I didn't go to Japan last year, I wouldn't be learning Japanese now.", "If I hadn't gone to Japan last year, I wouldn't be learning Japanese now.", 'Quá khứ thật đã xảy ra → hadn\'t gone.'],
      ['We should have book the hotel earlier.', 'We should have booked the hotel earlier.', 'should have + V3.'],
      ['My hometown, that is near the sea, is very popular.', 'My hometown, which is near the sea, is very popular.', 'Sau dấu phẩy: which, không that.'],
      ['It is said that tourism is bring many jobs.', 'It is said that tourism brings many jobs.', 'tourism brings.', ['Tourism is said to bring many jobs.']],
    ]),
    M('lang', 'Name the structure', 'Which structure is used?', [
      ['What really surprised me was how friendly everyone was.', 'cleft sentence', ['mixed conditional', 'passive reporting'], 'What … was … = câu cleft.'],
      ["If I'd taken the job, I'd be living in Hanoi now.", 'mixed conditional', ['cleft sentence', 'non-defining clause'], 'If + had V3 → would … now.'],
      ['Hoi An, which used to be a quiet port, is packed every evening.', 'non-defining clause', ['passive reporting', 'cleft sentence'], ', which …, = thông tin thêm.'],
      ['Tourism is believed to damage local culture.', 'passive reporting', ['cleft sentence', 'mixed conditional'], 'is believed to + V.'],
    ]),
    M('pron', 'Stress in cleft sentences', 'Which word should stand out?', [
      ['What I love about Hoi An / is the atmosphere at night.', 'atmosphere', ['about', 'the'], 'Nhấn phần được làm nổi bật.'],
      ['It was the food, not the scenery, that made it special.', 'food … scenery', ['was … that', 'it … it'], 'Đối lập food / scenery.'],
      ['What really surprised me was how friendly everyone was.', 'friendly', ['how', 'was'], 'friendly là thông tin mới.'],
    ]),
  ],
  15: [
    M('lang', 'In the exam room', 'Choose the best thing to do.', [
      ["You don't understand a Part 3 question.", "Say: “Sorry, do you mean…?”", ['Stay silent and wait.', 'Answer a different question.'], 'Được phép hỏi lại; im lặng mới mất điểm.'],
      ['The examiner stops you in the middle of Part 2.', "Stop calmly — it only means two minutes are up.", ['Ask “Was my answer OK?”', 'Keep talking until you finish.'], 'Bị ngắt là bình thường, không phải dấu hiệu xấu.'],
      ['The examiner never smiles.', "Ignore it — they have to stay neutral.", ['Apologise for your English.', 'Speak more quietly.'], 'Giám khảo được yêu cầu giữ thái độ trung lập.'],
      ['Your story for Part 2 is not completely true.', "It's fine — they mark your English, not the facts.", ['Tell the examiner it is not true.', 'Refuse the topic.'], 'Chuyện có thật hay không không bị chấm.'],
      ['You notice a small grammar mistake as you speak.', 'Correct it quickly and go on.', ['Start the whole answer again.', 'Stop and say sorry three times.'], 'Tự sửa nhanh là điểm tốt của người nói tốt.'],
    ]),
    C('lang', 'Do or avoid?', 'Exam-day habits: which help, which hurt?', { y: 'Do it', n: 'Avoid it' }, [
      ['speak loudly enough for the recording', 'y', 'Bài thi được ghi âm.'], ['pause between ideas', 'y', 'Ngắt cụm ý.'], ['slow down at the key moment in Part 2', 'y', 'Nhấn khoảnh khắc quan trọng.'], ['start sentences in different ways', 'y', 'Câu mở đa dạng.'],
      ['ask what band you will get', 'n', 'Giám khảo không được trả lời.'], ['recite a memorised answer', 'n', 'Dễ bị phát hiện và hỏi thêm.'], ['begin every answer with “Well, to be honest”', 'n', 'Lặp câu mở.'], ['look down at the table the whole time', 'n', 'Giọng nhỏ, thiếu giao tiếp.'],
    ]),
  ],
  16: [
    C('lang', 'Which tool for which question?', 'Choose the strategy that fits each question.', { d: 'It depends + decision', f: 'Prediction with degree of certainty', w: 'Root cause (Why?)', s: 'Solution: who + how + limit', j: 'Rank and judge' }, [
      ['Do you prefer to plan things or be spontaneous?', 'd', 'Preference có thể mở bằng điều kiện cụ thể rồi chốt.'],
      ['Will communities become stronger or weaker in the future?', 'f', 'Dự đoán → mức chắc chắn + căn cứ.'],
      ['Why do people in cities often not know their neighbours?', 'w', 'Why → tìm nguyên nhân gốc.'],
      ['What can be done to build a stronger sense of community?', 's', 'Giải pháp cần chủ thể, cách làm, giới hạn.'],
      ['Do the benefits of scientific progress outweigh the risks?', 'j', 'outweigh → xếp hạng và phán quyết.'],
      ['What will be the most important scientific breakthrough in the next 50 years?', 'f', 'Dự đoán.'],
      ['How can science be made more interesting for children?', 's', 'Đề xuất giải pháp.'],
    ]),
    E('gram', 'Final accuracy check', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I am working here since 2022.', "I've been working here since 2022.", 'since → present perfect continuous.', ['I have been working here since 2022.']],
      ['When I got home, my family already ate dinner.', 'When I got home, my family had already eaten dinner.', 'Việc trước → past perfect.'],
      ['Shopping online is more cheaper.', 'Shopping online is much cheaper.', 'much / far + cheaper.', ['Shopping online is cheaper.', 'Shopping online is far cheaper.']],
      ['I should go there earlier, but it was too late.', 'I should have gone there earlier, but it was too late.', 'Tiếc về quá khứ → should have + V3.'],
      ['Could you tell me what does it mean?', 'Could you tell me what it means?', 'Câu hỏi gián tiếp không đảo ngữ.'],
    ]),
  ],
};
