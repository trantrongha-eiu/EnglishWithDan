// Quyển 1 (Band 4–5) — the book's PRACTICE / MINI-DRILL / GRAMMAR FOCUS /
// PRONUNCIATION FOCUS boxes as auto-graded exercises, plus what build.js
// can't read off the book (see dsl.js for the helpers).
'use strict';
const { M, G, T, E, C, X, O } = require('./dsl');

module.exports = {
  1: [
    M('lang', 'The O.R.E. formula', 'Read each part of an answer and decide which step it is.', [
      ["“I study marketing at a university in District 7 **because I like creative work**.”", 'Reason', ['Opinion', 'Example'], 'because + lý do → bước R (Reason).'],
      ["“**For example, last month I designed a poster for a café.**”", 'Example', ['Opinion', 'Reason'], 'For example + việc có thật, có thời gian → bước E (Example).'],
      ["“**I live in a house with my parents and my younger brother.** It's quite small, but it's cosy.”", 'Opinion', ['Reason', 'Example'], 'Câu đầu tiên trả lời thẳng câu hỏi → bước O (Opinion / câu trả lời).'],
      ["“Not really. My area is very noisy **because there's a big market nearby**.”", 'Reason', ['Opinion', 'Example'], 'Giải thích vì sao khu này ồn → Reason.'],
      ["“**Like this morning, I woke up at five because of the motorbikes.**”", 'Example', ['Opinion', 'Reason'], '“Like this morning…” kể một chuyện cụ thể vừa xảy ra → Example.'],
    ]),
    C('lang', 'Hometown, home or area?', 'Decide what each examiner question is about.', { h: 'Hometown', ho: 'Home', a: 'Area' }, [
      ['Where did you grow up?', 'h', 'grow up = lớn lên → hỏi về quê.'],
      ['Do you live in a house or an apartment?', 'ho', 'house / apartment → hỏi về ngôi nhà.'],
      ['Is it easy to get around your neighbourhood?', 'a', 'neighbourhood = khu xung quanh nơi ở.'],
      ['Has your hometown changed much?', 'h', 'Có từ hometown → hỏi về quê.'],
      ['Which room do you like most?', 'ho', 'room → bên trong ngôi nhà.'],
      ['What facilities are there near your house?', 'a', 'facilities near your house = tiện ích quanh khu bạn ở, không phải trong nhà.'],
    ]),
    M('gram', 'Answer in the right tense', 'Choose the answer that uses the same tense as the question.', [
      ['Where do you live?', 'I live in Thu Duc.', ['I lived in Thu Duc.', 'I am live in Thu Duc.'], 'Câu hỏi dùng present simple (do you live) → trả lời I live.'],
      ['Where were you born?', 'I was born in Hue.', ['I born in Hue.', 'I am born in Hue.'], 'were you born → I was born; không bỏ “was”.'],
      ['Has your hometown changed?', 'Yes, it has changed a lot.', ['Yes, it changes a lot.', 'Yes, it is changed a lot.'], 'Has … changed → it has changed (present perfect).'],
      ['Would you like to move?', 'Yes, I would like to move to Da Nang.', ['Yes, I like move to Da Nang.', 'Yes, I would like moving to Da Nang.'], 'would like + to V.'],
      ['What did you study at school?', 'I studied English and maths.', ['I study English and maths.', 'I have studied English and maths.'], 'did you study → past simple: I studied.'],
    ]),
    E('gram', 'Correct the tense mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I born in Hue.', 'I was born in Hue.', '“sinh ra” luôn là be born → I was born.'],
      ['My brother work at a bank.', 'My brother works at a bank.', 'My brother = he → động từ thêm -s: works.'],
      ['I am live with my parents.', 'I live with my parents.', 'Không dùng am + động từ nguyên thể; nói thói quen dùng I live.', ["I'm living with my parents.", 'I am living with my parents.']],
      ['My hometown have changed a lot.', 'My hometown has changed a lot.', 'My hometown = it → has changed.'],
    ]),
  ],
  2: [
    M('lang', 'Past, now or future?', 'Read each cue card and decide which time you must talk about.', [
      ['Describe a teacher who helped you.', 'Past', ['Now', 'Future / imagined'], 'helped → việc đã xảy ra: dùng past simple.'],
      ['Describe your favourite place to study.', 'Now', ['Past', 'Future / imagined'], 'Nơi bạn vẫn thích bây giờ → present simple.'],
      ['Describe a skill you would like to learn.', 'Future / imagined', ['Past', 'Now'], 'would like to → việc chưa xảy ra: dùng would.'],
      ['Describe a time when you learnt something new.', 'Past', ['Now', 'Future / imagined'], '“a time when” + learnt → một lần cụ thể trong quá khứ.'],
    ]),
    O('lang', 'Build the four-part talk', 'Put the sentences in the order: INTRODUCTION → DESCRIPTION → FEELINGS → CONCLUSION.', [
      ['Describe a time when you learnt something new.', ["I'd like to talk about the time I learnt to ride a motorbike.", 'My brother taught me in a quiet street near our house.', 'I was very nervous at first, but then I felt really proud.', "So that's why I'll always remember it."], 'Giới thiệu chủ đề → kể diễn biến → cảm xúc → câu kết.'],
      ['Describe a teacher who helped you.', ["I'd like to talk about my English teacher in grade 9.", 'She stayed after class every Friday to help me with my speaking.', "I felt grateful because I wasn't afraid of English any more.", "So that's why I still remember her today."], 'Ai → đã giúp thế nào → cảm xúc → chốt lại.'],
    ]),
    T('gram', 'Tell the story in the past simple', 'Type the past simple of the verb in brackets.', [
      ['Last year I ____ (learn) to ride a motorbike.', ['learnt|learned'], 'learn → learnt / learned.'],
      ['My brother ____ (teach) me in a quiet street.', ['taught'], 'teach → taught.'],
      ['We ____ (go) there every evening for a week.', ['went'], 'go → went.'],
      ['It ____ (take) me five days to feel confident.', ['took'], 'take → took.'],
      ['I ____ (fall) over two times.', ['fell'], 'fall → fell.'],
      ['At first I ____ (feel) very nervous.', ['felt'], 'feel → felt.'],
      ['I ____ (make) a lot of mistakes.', ['made'], 'make → made.'],
      ['I ____ (think) it was impossible.', ['thought'], 'think → thought.'],
    ]),
    M('pron', 'Pause after a complete idea', 'Choose the version with the pauses ( | ) in natural places.', [
      ['the time I learnt to ride a motorbike', 'the time I learnt | to ride a motorbike', ['the | time I | learnt to ride a | motorbike', 'the time | I learnt to | ride a | motorbike'], 'Chỉ nghỉ sau một cụm ý trọn vẹn.'],
      ['This happened about two years ago.', 'This happened | about two years ago.', ['This | happened about two | years ago.', 'This happened about | two | years ago.'], 'Không tách “two years ago”.'],
      ['I bought a red bike for my sister.', 'I bought a red bike | for my sister.', ['I bought a red | bike for | my sister.', 'I bought a | red bike for my | sister.'], 'Không nghỉ giữa tính từ và danh từ (red | bike).'],
    ]),
    O('p3', 'Build an A.R.E. answer', 'Put the sentences in the order: Answer → Reason → Example.', [
      ['Why do people like learning new skills?', ['I think people learn new skills mainly to feel more confident.', 'This is because they can do something they could not do before.', 'For example, my aunt learnt to bake last year and now she makes all our birthday cakes.'], 'Trả lời ngay câu đầu → lý do → ví dụ về một người thật.'],
      ['Should schools teach more practical skills, like cooking?', ['Yes, I think schools should teach skills like cooking.', 'The main reason is that students need to look after themselves later.', 'For instance, many university students eat instant noodles because they cannot cook.'], 'Answer → Reason → Example.'],
    ]),
  ],
  3: [
    G('lang', 'Choose the right filler', 'Complete each answer with the filler that fits best.', [
      ['____ , there are four people in my family: my parents, my sister and me.', ['Well'], 'Well = mở đầu an toàn cho mọi câu trả lời.'],
      ['I thought my brother would be a doctor. ____ , he became a chef.', ['Actually'], 'Actually = thực ra — báo một điều bất ngờ, khác dự đoán.'],
      ["____ , I don't call my grandparents very often. I should call them more.", ['To be honest'], 'To be honest = nói thật — đi với điều hơi khó nói.'],
      ['____ … the person I am closest to is probably my cousin Mai.', ['Let me think|Well'], 'Let me think… = câu giờ khi cần nghĩ (Well cũng được).'],
      ["____ I'm more similar to my mother — we're both quite talkative.", ["I'd say"], "I'd say = tôi cho là — đưa ý kiến nhẹ nhàng."],
    ]),
    M('lang', 'Extend your answer with a linking word', 'Choose the best way to continue each sentence.', [
      ['I live with my parents …', 'and my grandmother, who is 80 this year.', ['but my grandmother, who is 80 this year.', 'or my grandmother is 80 this year.'], 'and = thêm thông tin cùng chiều.'],
      ['My father works very long hours, …', "so we don't see him much during the week.", ["because we don't see him much during the week.", "or we don't see him much during the week."], 'so = nêu kết quả.'],
      ['My best friend and I have a lot in common …', 'because we grew up in the same street.', ['so we grew up in the same street.', 'but we grew up in the same street.'], 'because = nêu lý do.'],
      ["We don't have a big family gathering every month, …", 'but everyone comes home at Tet.', ['because everyone comes home at Tet.', 'so everyone comes home at Tet.'], 'but = ý trái ngược.'],
      ["I look like my mother. …", 'For example, we have the same eyes and the same smile.', ['But we have the same eyes and the same smile.', 'So we have the same eyes and the same smile.'], 'For example = đưa ví dụ minh hoạ.'],
    ]),
    E('gram', 'Third person -s', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['My father work in a factory.', 'My father works in a factory.', 'My father = he → works.'],
      ['My sister look like my mother.', 'My sister looks like my mother.', 'My sister = she → looks.'],
      ['My grandmother watch TV every evening.', 'My grandmother watches TV every evening.', 'watch kết thúc bằng -ch → thêm -es: watches.'],
      ["My brother don't live with us.", "My brother doesn't live with us.", "My brother = he → doesn't + V nguyên thể.", ['My brother does not live with us.']],
      ['My best friend have two cats.', 'My best friend has two cats.', 'have → has với he / she / it.'],
    ]),
    C('pron', 'Three ways to say the -s ending', 'Sort the verbs by the sound of the final -s.', { s: '/s/', z: '/z/', iz: '/ɪz/' }, [
      ['works', 's', 'Sau /k/ (vô thanh) → /s/.'], ['likes', 's', 'Sau /k/ → /s/.'], ['helps', 's', 'Sau /p/ → /s/.'], ['wants', 's', 'Sau /t/ → /s/.'],
      ['plays', 'z', 'Sau nguyên âm → /z/.'], ['lives', 'z', 'Sau /v/ (hữu thanh) → /z/.'], ['calls', 'z', 'Sau /l/ → /z/.'], ['enjoys', 'z', 'Sau nguyên âm → /z/.'],
      ['watches', 'iz', 'Sau /tʃ/ → /ɪz/, thêm một âm tiết.'], ['teaches', 'iz', 'Sau /tʃ/ → /ɪz/.'], ['uses', 'iz', 'Sau /z/ → /ɪz/.'], ['misses', 'iz', 'Sau /s/ → /ɪz/.'],
    ]),
  ],
  4: [
    M('lang', 'From a sentence to keywords', 'Choose the best note (4 words or fewer) for each sentence.', [
      ['My cousin Minh is two years older than me and he studies at a university in Hanoi.', 'Minh – 2 yrs older – Hanoi uni', ['My cousin is older than me', 'he studies at a university in Hanoi'], 'Giữ tên, con số, nơi chốn; bỏ động từ be, mạo từ.'],
      ['We usually play badminton together in the park near my house every Sunday morning.', 'badminton – park – Sundays', ['We usually play together', 'in the park near my house'], 'Ba từ khoá đủ để nói lại cả câu.'],
      ['I like him because he always makes me laugh when I feel stressed about exams.', 'funny – exam stress', ['I like him because he', 'he always makes me laugh when'], 'Từ khoá là ý (funny, exam stress), không phải các từ ngữ pháp.'],
    ]),
    M('lang', 'Adjective + evidence', 'Choose the sentence that PROVES the adjective.', [
      ["She's really patient.", 'She helped me with maths every night for a month before my exam.', ['She is also kind, friendly and nice.', 'I like patient people very much.'], 'Bằng chứng = một việc cụ thể người đó đã làm.'],
      ["He's very generous.", 'He bought lunch for everyone when he got his first salary.', ['He is a good person.', 'Everybody says he is generous.'], 'Hành động thật cho giám khảo thấy sự hào phóng.'],
      ["She's quite reliable.", "When my bike broke down at 11 p.m., she came to pick me up.", ['She is reliable and helpful.', 'I think reliable people are good.'], 'Lặp lại tính từ không phải là ví dụ.'],
    ]),
    E('gram', 'Join two sentences with “who”', 'Join the two ideas into ONE sentence with who.', [
      ['I have a friend he lives in Da Nang.', 'I have a friend who lives in Da Nang.', 'who thay cho “he”, nối hai ý về cùng một người.'],
      ['I have a cousin. She lives in Hanoi.', 'I have a cousin who lives in Hanoi.', 'Bỏ “She”, thay bằng who.'],
      ["I'd like to talk about my grandmother. She is 75 years old.", "I'd like to talk about my grandmother, who is 75 years old.", 'Thêm thông tin về người đã xác định → có dấu phẩy trước who.'],
      ["He's the kind of person. He always helps other people.", "He's the kind of person who always helps other people.", 'the kind of person who… = kiểu người mà…'],
    ]),
    M('pron', 'Word stress: personality adjectives', 'Choose the correct stress (CAPITALS = stressed).', [
      ['patient', 'PAtient', ['paTIENT'], 'Nhấn âm 1: /ˈpeɪʃnt/.'],
      ['generous', 'GEnerous', ['geNErous', 'geneROUS'], 'Nhấn âm 1: /ˈdʒenərəs/.'],
      ['reliable', 'reLIable', ['REliable', 'reliABLE'], 'Nhấn âm 2: /rɪˈlaɪəbl/.'],
      ['talkative', 'TALKative', ['talkaTIVE', 'talKAtive'], 'Nhấn âm 1: /ˈtɔːkətɪv/.'],
      ['helpful', 'HELPful', ['helpFUL'], 'Nhấn âm 1: /ˈhelpfl/.'],
    ]),
    M('p3', 'Say your opinion in the first sentence', 'Choose the best FIRST sentence for each Part 3 question.', [
      ['Are friends more important than family?', "Personally, I don't think so. For most people, family comes first.", ['Friends and family are in our life.', 'I have many friends and a big family.'], 'Dạng OPINION: ý kiến phải rõ ngay ở câu đầu và nói về “most people”.'],
      ['Is it easy to make real friends online?', "In my opinion, it's possible, but it isn't easy.", ['The internet is very popular now.', 'I use Facebook every day.'], 'Trả lời thẳng câu hỏi trước, giải thích sau.'],
      ['Do you think young people spend enough time with their families?', "I'd say they don't spend enough time, especially in big cities.", ['Young people are students or workers.', 'My family has four people.'], "I'd say + ý kiến rõ ràng."],
    ]),
  ],
  5: [
    G('lang', 'Pairs of adjectives', 'Complete each description with the right pair of adjectives.', [
      ["There's a lot of traffic and rubbish in the river. It's quite ____ and ____ .", ['dirty', 'polluted'], 'rubbish in the river → bẩn và ô nhiễm.'],
      ["In summer it's 37 degrees and you sweat all day. It's very ____ and ____ .", ['hot', 'humid'], '37 độ, đổ mồ hôi → nóng và ẩm.'],
      ["There are bars and street food stalls open until 2 a.m. It's ____ and ____ .", ['lively', 'exciting'], 'mở tới 2 giờ sáng → nhộn nhịp, sôi động.'],
      ["My grandparents' village has no cars, only rice fields. It's ____ and ____ .", ['quiet', 'peaceful'], 'không có xe, chỉ có ruộng lúa → yên tĩnh, thanh bình.'],
      ['Thu Thiem is a new area — you can see ____ and ____ buildings everywhere.', ['modern', 'high-rise'], 'modern and high-rise buildings = toà nhà hiện đại, cao tầng.'],
    ], { pairs: true }),
    M('gram', 'Then and now', 'Choose the correct sentence.', [
      ['Chợ lớn ngày xưa có, bây giờ không còn.', 'There used to be a big market here.', ['There was used to be a big market here.', 'There use to be a big market here.'], 'There used to be + danh từ.'],
      ['Ngày trước tôi hay đi câu với ông.', 'I used to go fishing with my grandfather.', ['I am used to go fishing with my grandfather.', 'I use to go fishing with my grandfather.'], 'used to + V cho thói quen cũ.'],
      ['Thành phố đông hơn trước (từ đó đến nay).', 'The city has become more crowded.', ['The city becomes more crowded since then.', 'The city is become more crowded.'], 'Thay đổi từ quá khứ đến nay → present perfect.'],
      ['Người ta đã xây một tuyến metro (kết quả còn đó).', 'They have built a metro line.', ['They have build a metro line.', 'They are built a metro line.'], 'have + V3: build → built.'],
    ]),
    E('gram', 'used to + V', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I am used to go fishing with my grandfather.', 'I used to go fishing with my grandfather.', 'Thói quen cũ = used to + V, không có “am”.'],
      ['I use to live in Hue.', 'I used to live in Hue.', 'Câu khẳng định luôn là used to (có -d).'],
      ['There used to a cinema near my house.', 'There used to be a cinema near my house.', 'There used to BE + danh từ.'],
      ['Many people has moved to the city.', 'Many people have moved to the city.', 'people là số nhiều → have moved.'],
    ]),
    C('pron', 'Three ways to say the -ed ending', 'Sort the verbs by the sound of the final -ed.', { t: '/t/', d: '/d/', id: '/ɪd/' }, [
      ['walked', 't', 'Sau /k/ (vô thanh) → /t/.'], ['helped', 't', 'Sau /p/ → /t/.'], ['watched', 't', 'Sau /tʃ/ → /t/.'], ['developed', 't', 'Sau /p/ → /t/.'],
      ['changed', 'd', 'Sau /dʒ/ → /d/; chỉ có 1 âm tiết.'], ['moved', 'd', 'Sau /v/ → /d/.'], ['played', 'd', 'Sau nguyên âm → /d/.'], ['called', 'd', 'Sau /l/ → /d/.'],
      ['visited', 'id', 'Sau /t/ → /ɪd/.'], ['started', 'id', 'Sau /t/ → /ɪd/.'], ['wanted', 'id', 'Sau /t/ → /ɪd/.'], ['decided', 'id', 'Sau /d/ → /ɪd/.'],
    ]),
  ],
  6: [
    M('lang', 'Openings and endings', 'Choose the best opening or ending for each cue card.', [
      ['Opening — Describe a park you like to visit.', "I'd like to talk about Tao Dan Park in District 1, which has some really old trees.", ['I like parks. Parks are good.', 'My park is very beautiful and big and nice.'], 'Mở bài = WHAT + WHERE + 1 chi tiết.'],
      ['Opening — Describe an interesting building in your city.', "I'm going to describe the Central Post Office, which is right next to the cathedral.", ['There are many buildings in my city.', 'Hello, my topic is a building.'], 'Có tên, có vị trí → giám khảo hình dung được ngay.'],
      ['Ending — Describe a café where you like to spend time.', "So that's why it's my favourite place to relax after work.", ["That's all. Thank you.", 'And I also like football.'], 'Kết bằng một câu chốt về đề bài, không nói “That\'s all” hay thêm ý mới.'],
      ['Ending — Describe a quiet place where you like to study.', "All in all, it's a place I would recommend to any student.", ['Finish.', 'My sister studies there too, she is 15.'], 'Câu kết quay về đề và nêu cảm nghĩ chung.'],
    ]),
    T('gram', 'Comparatives', 'Type the comparative form of the word in brackets (one or two words).', [
      ['Cities are ____ (big) now than in the past.', ['bigger'], '1 âm tiết, tận cùng phụ âm-nguyên âm-phụ âm → gấp đôi: bigger.'],
      ["It's ____ (noisy) than before.", ['noisier'], 'Tận cùng -y → -ier.'],
      ['Malls are ____ (convenient) than markets.', ['more convenient'], 'Từ dài → more + tính từ.'],
      ['The traffic is ____ (bad) now.', ['worse'], 'bad → worse (bất quy tắc).'],
      ['Old houses are ____ (cheap) in the countryside.', ['cheaper'], '1 âm tiết → + er.'],
      ['Public transport is ____ (good) than it was.', ['better'], 'good → better.'],
    ]),
    E('gram', 'No “more” with -er', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['The new mall is more bigger than the old one.', 'The new mall is bigger than the old one.', 'Đã có -er thì không thêm more.'],
      ['Living in the countryside is more cheaper.', 'Living in the countryside is cheaper.', 'cheaper, không “more cheaper”.'],
      ['The city is much busy than before.', 'The city is much busier than before.', 'much + so sánh hơn: much busier.'],
      ['Flats are more expensive that houses here.', 'Flats are more expensive than houses here.', 'So sánh hơn đi với than.'],
    ]),
    O('p3', 'Build a COMPARE answer', 'Put the sentences in order: Answer → side 1 → side 2 → Example.', [
      ['What are the differences between living in a city and living in the countryside?', ['I think the two are very different, especially in terms of work and noise.', 'In the city, there are more jobs, but life is noisier.', 'In the countryside, on the other hand, it is quieter, but there are fewer jobs.', 'For example, my cousin moved to Saigon for work, but she goes home every month to relax.'], 'Nói tổng quan → bên này → bên kia (on the other hand) → ví dụ.'],
    ]),
  ],
  7: [
    M('lang', 'Real examples, not general ones', 'Choose the example that says when, where or with whom.', [
      ['I love bánh xèo.', 'For example, last Sunday my mum made it for ten people at our house.', ['For example, the food is good.', 'For example, it is very popular.'], 'Ví dụ “thật” có khi nào + ở đâu + với ai.'],
      ['I eat phở a lot.', "For instance, I have it at a small place near my school every Friday morning.", ['For instance, I eat it a lot.', 'For instance, phở is Vietnamese.'], 'every Friday morning + near my school = cụ thể.'],
      ['My family likes seafood.', 'Like last summer, we ate grilled squid on the beach in Vung Tau every night.', ['Like my family likes it.', 'Like seafood is healthy.'], 'Có thời gian (last summer), nơi chốn (Vung Tau).'],
    ]),
    M('gram', 'some, any, much, many, a lot of', 'Choose the correct word.', [
      ["I don't eat ____ sweets.", 'many', ['much', 'a'], 'sweets đếm được số nhiều → many.'],
      ["I don't eat ____ meat.", 'much', ['many', 'a few'], 'meat không đếm được → much.'],
      ['I drink ____ water.', 'a lot of', ['many', 'a lot'], 'Khẳng định, không đếm được → a lot of.'],
      ['Do you eat ____ fruit?', 'any', ['many', 'a'], 'Câu hỏi với fruit (không đếm được) → any.'],
      ['Do you drink ____ coffee?', 'much', ['many', 'a lot'], 'coffee không đếm được → much; “a lot” thiếu of.'],
    ]),
    E('gram', 'Food and quantity', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I drink many coffee.', 'I drink a lot of coffee.', 'coffee không đếm được → a lot of (hoặc lots of).', ['I drink lots of coffee.']],
      ['I eat a lot of vegetable.', 'I eat a lot of vegetables.', 'vegetable đếm được → số nhiều.'],
      ["I don't eat many rice.", "I don't eat much rice.", 'rice không đếm được → much.', ["I don't eat a lot of rice."]],
      ['There are much noodles in this soup.', 'There are a lot of noodles in this soup.', 'noodles số nhiều → a lot of / many.', ['There are many noodles in this soup.']],
    ]),
    M('pron', 'Stress the content words', 'Which words should be stressed?', [
      ["I love it because it's cheap and really filling.", 'cheap, filling', ['because, and', "it's, really"], 'Nhấn từ mang nội dung (tính từ), không nhấn because / and.'],
      ["I don't eat meat, mainly because of my health.", 'meat, health', ['because, of', "don't, my"], 'Danh từ mang nghĩa chính được nhấn.'],
      ['My mum makes the best soup in the world.', 'mum, best, soup, world', ['my, the, in', 'makes, the, in'], 'Từ nhỏ (my, the, in) đọc lướt.'],
    ]),
  ],
  8: [
    X('lang', 'Match the notes to the prompts', 'A student is preparing a talk about bánh xèo. Match each prompt with the right notes.', [
      ['what the dish is', 'crispy pancake · southern Vietnam · “sizzling cake”', 'Món gì, ở đâu, tên nghĩa là gì.'],
      ['how it is made', 'rice flour + turmeric · shrimp, pork, bean sprouts · fry · wrap in lettuce', 'Nguyên liệu + các bước nấu.'],
      ['when people eat it', 'rainy season · weekends · family gatherings', 'Thời điểm, dịp ăn.'],
      ['why you recommend it', 'tourists love it · cheap · fun to eat with hands · try in Mekong Delta', 'Lý do giới thiệu cho khách.'],
    ]),
    O('lang', 'Describe how it is made', 'Put the steps in order.', [
      ['How is bánh xèo made?', ['First, rice flour is mixed with water and turmeric.', 'Then the mixture is poured into a hot pan.', 'After that, shrimp, pork and bean sprouts are added.', 'Finally, the pancake is folded and served with herbs.'], 'First → Then → After that → Finally.'],
    ]),
    E('gram', 'It is made from…', 'Each sentence has ONE mistake. Rewrite the whole sentence with the passive.', [
      ['It make from rice flour.', 'It is made from rice flour.', 'Món ăn được làm → is made.', ["It's made from rice flour."]],
      ['It serve with herbs.', 'It is served with herbs.', 'được dọn kèm → is served.', ["It's served with herbs."]],
      ['Bánh chưng eat at Tet.', 'Bánh chưng is eaten at Tet.', 'eat → V3 eaten; bị động: is eaten.'],
      ['The noodles is cooked in a big pot.', 'The noodles are cooked in a big pot.', 'noodles số nhiều → are cooked.'],
    ]),
    M('gram', 'made from or made with?', 'Choose the correct preposition.', [
      ['Tofu is made ____ soybeans.', 'from', ['with', 'by'], 'Đậu nành biến đổi hoàn toàn → made from.'],
      ['This soup is made ____ pork and shrimp.', 'with', ['from', 'at'], 'Liệt kê thành phần còn nhìn thấy → made with.'],
      ['Rice noodles are made ____ rice.', 'from', ['with', 'in'], 'gạo → bún: nguyên liệu biến đổi.'],
      ['This salad is made ____ mango, peanuts and herbs.', 'with', ['from', 'on'], 'Liệt kê thành phần → with.'],
    ]),
    C('p3', 'Advantage or disadvantage?', 'Sort the ideas about eating out.', { adv: 'One advantage is that…', dis: 'On the other hand…' }, [
      ['it saves time after a long day', 'adv', 'Tiết kiệm thời gian → lợi.'], ['you can try many kinds of food', 'adv', 'Được thử nhiều món → lợi.'], ['people can meet and talk to friends', 'adv', 'Gặp gỡ bạn bè → lợi.'],
      ['it costs more than cooking at home', 'dis', 'Tốn tiền hơn → hại.'], ["you don't know if the food is clean", 'dis', 'Không biết có sạch không → hại.'], ['there is often too much oil and salt', 'dis', 'Nhiều dầu, muối → hại.'],
    ]),
  ],
  9: [
    O('lang', 'Choice → Reason → The other side', 'Put the answer in order.', [
      ['Do you prefer shopping alone or with friends?', ['I prefer shopping alone.', "Mainly because it's faster and I can take my time to choose.", "That said, it's more fun with friends when I need advice about clothes."], 'Chọn rõ → lý do → nhắc đến bên kia.'],
      ['Do you prefer markets or supermarkets?', ['Definitely supermarkets.', 'The prices are clear, so I never have to bargain.', 'But for fresh vegetables, I still go to the market near my house.'], 'Chọn → lý do → bên kia.'],
    ]),
    G('lang', 'Shopping phrases', 'Complete the sentences with the right phrases.', [
      ['I never buy jeans online because I need to ____ them ____ first.', ['try', 'on'], 'try on = mặc thử; đại từ “them” đứng giữa try và on.'],
      ['Ben Thanh Market has ____ of souvenirs, but the prices are not always ____ .', ['a wide selection', 'reasonable'], 'a wide selection of = nhiều lựa chọn; reasonable = phải chăng.'],
      ["I really wanted that phone, but I couldn't ____ it, so I waited until it was ____ .", ['afford', 'on sale'], "can't afford = không đủ tiền mua; on sale = giảm giá."],
      ["This jacket was only 200,000 dong and I've worn it for three years — it was really ____ .", ['good value for money'], 'good value for money = đáng đồng tiền.'],
    ]),
    E('gram', 'prefer and would rather', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I prefer go shopping online.', 'I prefer going shopping online.', 'prefer + V-ing / to V.', ['I prefer to go shopping online.', 'I prefer shopping online.']],
      ["I'd rather to buy online.", "I'd rather buy online.", 'would rather + V nguyên thể, không “to”.', ['I would rather buy online.']],
      ['I prefer markets than supermarkets.', 'I prefer markets to supermarkets.', 'prefer A TO B.'],
      ["I'd rather stay at home to go to a crowded mall.", "I'd rather stay at home than go to a crowded mall.", 'would rather … than …', ['I would rather stay at home than go to a crowded mall.']],
    ]),
    M('gram', 'to, than or nothing?', 'Choose the correct sentence.', [
      ['Bạn thích quần áo thoải mái hơn thời trang.', 'I prefer comfortable clothes to fashionable clothes.', ['I prefer comfortable clothes than fashionable clothes.', 'I rather comfortable clothes than fashionable clothes.'], 'prefer + N + to + N.'],
      ['Bạn thà mua một món đắt còn hơn nhiều món rẻ.', "I'd rather buy one expensive thing than lots of cheap things.", ["I'd rather buying one expensive thing than lots of cheap things.", "I'd rather buy one expensive thing to lots of cheap things."], "I'd rather + V … than …"],
      ['Bạn thích trả bằng thẻ hơn.', 'I prefer paying by card.', ['I prefer pay by card.', 'I prefer to paying by card.'], 'prefer + V-ing hoặc to + V.'],
    ]),
  ],
  10: [
    X('lang', 'Five Wh- questions, five branches', 'Match each question with the notes that answer it.', [
      ['WHAT?', 'a night market — clothes, snacks, phone cases', 'WHAT = nơi gì, bán gì.'],
      ['WHERE?', 'Hanh Thong Tay, Go Vap — 10 minutes from home', 'WHERE = ở đâu.'],
      ['WHEN?', 'Saturday evenings, twice a month', 'WHEN = khi nào, bao lâu một lần.'],
      ['HOW MUCH?', '50,000–150,000 dong — you can bargain', 'HOW MUCH = giá cả.'],
      ['WHY?', 'cheap, lively, fun with my sister', 'WHY = lý do bạn thích.'],
    ]),
    M('gram', '-ed or -ing?', 'Choose the correct adjective.', [
      ['I was really ____ when I found the last pair in my size.', 'excited', ['exciting'], 'Cảm xúc của người → -ed.'],
      ['Shopping at night markets is very ____ .', 'exciting', ['excited'], 'Tính chất của sự việc → -ing.'],
      ["I'm ____ because the queue is so long.", 'bored', ['boring'], 'I am boring = tôi là người nhàm chán.'],
      ['Waiting for two hours to pay was ____ .', 'tiring', ['tired'], 'Việc chờ làm người ta mệt → tiring.'],
      ['I was ____ by how cheap it was.', 'surprised', ['surprising'], 'Người bị bất ngờ → surprised.'],
    ]),
    E('gram', 'make + person + adjective / verb', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Shopping makes people to feel happy.', 'Shopping makes people feel happy.', 'make + người + V nguyên thể (không to).'],
      ['It makes me happily.', 'It makes me happy.', 'make + người + tính từ.'],
      ['Sales make customers buying more.', 'Sales make customers buy more.', 'make + người + V nguyên thể.'],
      ['Crowded malls makes me tired.', 'Crowded malls make me tired.', 'malls số nhiều → make.'],
    ]),
    M('pron', 'Compound nouns: stress the FIRST word', 'Choose the correct stress.', [
      ['shopping mall', 'SHOPping mall', ['shopping MALL'], 'Danh từ ghép nhấn từ đầu.'],
      ['night market', 'NIGHT market', ['night MARket'], 'NIGHT market.'],
      ['price tag', 'PRICE tag', ['price TAG'], 'PRICE tag.'],
      ['credit card', 'CREdit card', ['credit CARD'], 'CREdit card.'],
      ['convenience store', 'conVENience store', ['convenience STORE'], 'Nhấn từ đầu (convenience); trong từ đó âm -VEN- được nhấn.'],
    ]),
    C('p3', 'Two different angles', 'Why do young people like shopping online? Sort the reasons.', { p: 'Practical (time, money)', e: 'Emotional / social' }, [
      ['they can compare prices in seconds', 'p', 'So sánh giá → thực tế.'], ['it saves travelling time', 'p', 'Tiết kiệm thời gian → thực tế.'], ['there are vouchers and free delivery', 'p', 'Tiền → thực tế.'],
      ['opening a parcel feels like getting a gift', 'e', 'Cảm giác vui → cảm xúc.'], ['they want the same things as their friends', 'e', 'Theo bạn bè → xã hội.'], ['shopping helps them relax after a hard day', 'e', 'Thư giãn → cảm xúc.'],
    ]),
  ],
  11: [
    M('lang', 'Numbers beat “sometimes”', 'Choose the most specific answer.', [
      ['I sometimes play badminton.', 'I play badminton about twice a week with my dad, usually after dinner.', ['I play badminton sometimes, not always.', 'I often play badminton, sometimes with friends.'], 'Con số + khi nào + với ai.'],
      ['I rarely go to the gym.', 'I go to the gym maybe once a month, when my friend asks me.', ['I rarely go to the gym because I rarely have time.', "I don't really go to the gym often."], 'once a month cụ thể hơn rarely.'],
      ['I usually meet my friends.', 'I meet my friends every Saturday night at a café near school.', ['I usually meet my friends usually at night.', 'I meet my friends a lot of times.'], 'every Saturday night = tần suất rõ.'],
    ]),
    T('gram', 'play, do or go?', 'Type the correct form of play, do or go.', [
      ['My dad ____ jogging every morning before work.', ['goes'], 'go + V-ing; My dad → goes.'],
      ['Do you ____ any sport at school?', ['do|play'], 'do sport / play sport đều đúng.'],
      ['I want to ____ yoga because I sit at my desk all day.', ['do'], 'do + yoga, karate, exercise.'],
      ['We ____ camping in Da Lat last summer.', ['went'], 'go camping; last summer → went.'],
      ['My brother ____ video games for five hours on Sundays!', ['plays'], 'play + trò chơi; My brother → plays.'],
    ]),
    O('gram', 'Where does the adverb go?', 'Put the words in the correct order.', [
      ['usually', ['I', 'usually', 'play', 'badminton', 'on Sundays.'], 'Trạng từ tần suất đứng trước động từ thường.'],
      ['usually', ['I', 'am', 'usually', 'tired', 'after work.'], 'Đứng sau động từ be.'],
      ['often', ['I', "don't", 'often', 'go', 'to the gym.'], "Đứng sau trợ động từ don't."],
      ['twice a week', ['I', 'go', 'swimming', 'twice a week.'], 'Cụm tần suất đứng cuối câu.'],
    ]),
    E('gram', 'Frequency mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I usually am busy at weekends.', 'I am usually busy at weekends.', 'be + trạng từ tần suất.', ["I'm usually busy at weekends."]],
      ['I go usually jogging in the park.', 'I usually go jogging in the park.', 'Trạng từ trước động từ thường.'],
      ['I go swimming one time a week.', 'I go swimming once a week.', 'once a week, không “one time a week”.'],
      ['I have never try surfing.', 'I have never tried surfing.', 'have + never + V3.', ["I've never tried surfing."]],
    ]),
  ],
  12: [
    G('lang', 'Keep talking with linking words', 'Complete the talk with the linking words.', [
      ["I'd like to learn to swim ____ I've always been afraid of the water.", ['because'], 'because = lý do.'],
      ["All my friends can swim, ____ I can't.", ['but'], 'but = ý trái ngược.'],
      ['____ , last summer we went to the beach and I had to stay on the sand.', ['For example'], 'For example = đưa ví dụ.'],
      ["I felt quite embarrassed, ____ I've decided to take lessons.", ['so'], 'so = kết quả.'],
      ['Swimming is healthy, and it is ____ a useful skill.', ['also'], 'also = cũng, thêm ý.'],
      ["I'm really looking forward to it. ____ , I've already bought my goggles.", ['In fact'], 'In fact = thật ra, thậm chí — nhấn thêm một chi tiết.'],
    ]),
    M('gram', 'Talking about the future', 'Choose the correct form.', [
      ['I would like ____ the guitar.', 'to learn', ['learning', 'learn'], 'would like + to V.'],
      ["I'm going ____ a club next month.", 'to join', ['joining', 'join'], 'be going to + V.'],
      ['People will ____ more online games.', 'play', ['to play', 'playing'], 'will + V nguyên thể.'],
      ['I might ____ over a lot at first.', 'fall', ['to fall', 'falling'], 'might + V nguyên thể.'],
      ["Children probably ____ outside as much as before.", "won't play", ["don't will play", 'will not to play'], "won't + V."],
    ]),
    E('gram', 'Future mistakes', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I would like learning the piano.', 'I would like to learn the piano.', 'would like + to V.', ["I'd like to learn the piano."]],
      ['People will to play less sport.', 'People will play less sport.', 'will + V nguyên thể.'],
      ['I might to try yoga.', 'I might try yoga.', 'might + V nguyên thể.'],
      ["I'm going to joining a club.", "I'm going to join a club.", 'be going to + V nguyên thể.', ['I am going to join a club.']],
    ]),
    X('pron', 'Contractions', 'Match the full form with what people really say.', [
      ['I would like to', "I'd like to", "would → 'd."],
      ['I will need', "I'll need", "will → 'll."],
      ['it will be', "it'll be", "it will → it'll."],
      ['will not', "won't", "will not → won't /wəʊnt/, khác want /wɒnt/."],
    ]),
    O('p3', 'Build a FUTURE answer', 'Put the sentences in order: Prediction → Reason from today → Example.', [
      ['Will people spend more time at home in the future?', ['Yes, I think people will probably spend more time at home.', 'These days you can already watch films, order food and even work online.', 'For example, my sister used to go to the cinema every week, but now she just watches Netflix.'], 'Dự đoán → bằng chứng từ hiện tại → ví dụ.'],
    ]),
  ],
  13: [
    O('lang', 'The four-step mini-story', 'Put the story in order: Answer → When / Where → What happened → Feeling.', [
      ['Have you ever watched a film more than once?', ["Yes, I have. I've watched Titanic three times.", 'The last time was at home with my mum, during the summer holiday.', 'We started crying at the same scene, even though we knew the ending.', 'It was a bit silly, but I really enjoyed it.'], 'Trả lời → bối cảnh → chuyện xảy ra → cảm xúc.'],
      ['When was the last time you went to the cinema?', ['It was about two weeks ago.', 'I went to a cinema in District 7 with two friends.', 'We bought the wrong tickets and had to sit in the front row.', 'My neck hurt, but it was so funny.'], 'Bốn bước, tối đa 30 giây.'],
    ]),
    G('lang', 'TV, films and the internet', 'Complete the sentences with the right phrases.', [
      ["I ____ all eight episodes last Saturday — I didn't sleep until 3 a.m.!", ['binge-watched'], 'binge-watch = xem liền một mạch.'],
      ["I don't read newspapers, but I ____ the news on Facebook.", ['keep up with'], 'keep up with the news = theo kịp tin tức.'],
      ['That song is very ____ young people; you hear it in every café.', ['popular with'], 'popular WITH ai.'],
      ["I know I shouldn't ____ my phone in bed, but I do it every night.", ['scroll through'], 'scroll through = lướt.'],
      ['My mum thinks video games are ____ , but I think they help me relax.', ['a waste of time'], 'a waste of time = phí thời gian.'],
      ['A video of a cat playing the piano can ____ in just one day.', ['go viral'], 'go viral = lan truyền nhanh.'],
    ]),
    M('gram', 'Present perfect or past simple?', 'Choose the correct verb.', [
      ['____ you ever met a famous person?', 'Have', ['Did', 'Do'], 'Have you ever + V3?'],
      ['Yes, I ____ a singer at the airport last year.', 'met', ['have met', 'meet'], 'last year → past simple.'],
      ["I ____ this film twice.", "have seen", ['saw it', 'am seeing'], 'Số lần đến nay, không nói khi nào → present perfect.'],
      ['I ____ it for the first time in 2022.', 'watched', ['have watched', 'watch'], 'in 2022 → past simple.'],
      ["I've never ____ anything that went viral.", 'posted', ['post', 'posting'], 'have never + V3.'],
    ]),
    E('gram', 'Time words and tenses', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['I have met him last year.', 'I met him last year.', 'last year → past simple.'],
      ['Have you ever meet a famous person?', 'Have you ever met a famous person?', 'Have you ever + V3: met.'],
      ['I have watched it yesterday.', 'I watched it yesterday.', 'yesterday → past simple.'],
      ['I never have been to a concert.', 'I have never been to a concert.', 'have + never + V3.', ["I've never been to a concert."]],
    ]),
    C('pron', '/θ/ or /ð/?', 'Sort the words by the “th” sound.', { th: '/θ/ as in think', dh: '/ð/ as in this' }, [
      ['think', 'th', 'Vô thanh /θ/.'], ['three', 'th', '/θriː/, khác tree.'], ['bathroom', 'th', '/ˈbɑːθruːm/.'], ['earth', 'th', '/ɜːθ/.'],
      ['the', 'dh', 'Hữu thanh /ðə/.'], ['that', 'dh', '/ðæt/.'], ['they', 'dh', '/ðeɪ/.'], ['brother', 'dh', '/ˈbrʌðə/.'],
    ]),
  ],
  14: [
    E('lang', 'From simple to complex sentences', 'Join the two sentences with the word in brackets.', [
      ['Quang Hai is a footballer. He plays for the national team. (who)', 'Quang Hai is a footballer who plays for the national team.', 'who thay “He”.'],
      ['She posts a new video every Friday. My sister loves that. (which)', 'She posts a new video every Friday, which my sister loves.', ', which thay cho cả ý phía trước.'],
      ['I was in grade 9. I saw him on TV for the first time. (when)', 'I saw him on TV for the first time when I was in grade 9.', 'when nối thời điểm.', ['When I was in grade 9, I saw him on TV for the first time.', 'I was in grade 9 when I saw him on TV for the first time.']],
      ['He is very rich. He lives in a small, simple house. (although)', 'Although he is very rich, he lives in a small, simple house.', 'Although + mệnh đề, KHÔNG thêm but.', ['He lives in a small, simple house although he is very rich.']],
    ]),
    E('gram', 'Making suggestions', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Parents should to limit screen time.', 'Parents should limit screen time.', 'should + V nguyên thể.'],
      ['It might be a good idea limit screen time.', 'It might be a good idea to limit screen time.', 'It might be a good idea TO + V.'],
      ['Although he is famous, but he is friendly.', 'Although he is famous, he is friendly.', 'Đã có although thì bỏ but.', ['He is famous, but he is friendly.']],
      ['The best way is set a good example.', 'The best way is to set a good example.', 'The best way is TO + V.'],
    ]),
    C('p3', 'Six types of Part 3 question', 'Name the type of each question.', { op: 'OPINION', co: 'COMPARE', ad: 'ADVANTAGES / DISADVANTAGES', wh: 'WHY', fu: 'FUTURE', su: 'SUGGESTION' }, [
      ['Why do young people want to be famous?', 'wh', 'Bắt đầu bằng Why → nêu lý do.'],
      ['Are celebrities today different from celebrities in the past?', 'co', 'different from … → so sánh.'],
      ['What are the good and bad things about being famous?', 'ad', 'good and bad things = lợi / hại.'],
      ['How can parents stop children from spending too much time on social media?', 'su', 'How can…? → đề xuất.'],
      ['Do you think people are too interested in the lives of celebrities?', 'op', 'Do you think…? → ý kiến.'],
      ['Will people become famous in different ways in the future?', 'fu', 'Will … in the future? → dự đoán.'],
    ]),
    X('p3', 'Match the question type with its opening', 'Which opening sentence fits each type of question?', [
      ['OPINION', 'Personally, I think that…', 'Ý kiến ngay câu đầu.'],
      ['COMPARE', 'I think the biggest difference is that…', 'Nêu điểm khác lớn nhất.'],
      ['ADVANTAGES / DISADVANTAGES', 'One advantage is that… On the other hand,…', 'Nói cả hai mặt.'],
      ['WHY', 'I think there are two main reasons.', 'Báo trước hai lý do.'],
      ['FUTURE', 'I think people will probably…', 'will + probably.'],
      ['SUGGESTION', 'I think parents could…', 'should / could + V.'],
    ]),
  ],
  15: [
    M('lang', 'Which band is this answer?', 'Three students answer “Do you like animals?”. Choose the band.', [
      ['“Yes, I do. I like dogs and cats. Animals are cute and I like them very much.”', 'Band 4', ['Band 5', 'Band 6'], 'Ngắn, lý do chung chung (cute), lặp like, không có ví dụ.'],
      ["“Yes, I do, mainly because they make people happy. For example, my neighbour's cat visits our house every evening.”", 'Band 5', ['Band 4', 'Band 6'], 'Đủ O.R.E.: lý do + ví dụ cụ thể, nhưng chưa có chi tiết cá nhân hay ý đối lập.'],
      ["“Yes, I do, especially dogs. We've had a dog called Bông for six years, and she always waits for me at the gate when I come home. That said, I'm quite scared of big dogs I don't know.”", 'Band 6', ['Band 4', 'Band 5'], 'Có chi tiết cá nhân + ý đối lập (That said…) + present perfect đúng.'],
    ]),
    O('lang', 'Basic → Better → Best', 'Put the three versions in order from Band 4 to Band 6.', [
      ['Do you like rain?', ['I like rain. It is cool.', "Yes, I like rain because it's cool. For example, last night I slept really well.", "Yes, I love it, especially at night, because the sound helps me sleep. That said, I hate riding my motorbike in it."], 'Không thêm từ khó — thêm lý do, ví dụ, ý đối lập.'],
      ['Do you like going to the park?', ['I like going to the park. It is nice.', 'Yes, I do, because I can get some fresh air. For example, I walk there every Sunday.', "Yes, I go most Sundays with my dog, because it's the only green place near my house, although it gets crowded after 5 p.m."], 'Band càng cao càng nhiều chi tiết của riêng bạn.'],
    ]),
    E('gram', 'First conditional', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['If it will rain, I will stay at home.', "If it rains, I'll stay at home.", 'Sau if dùng hiện tại đơn.', ['If it rains, I will stay at home.']],
      ["If the weather is nice, I going to the beach.", "If the weather is nice, I'll go to the beach.", 'Mệnh đề chính: will + V (hoặc hiện tại đơn cho thói quen).', ['If the weather is nice, I will go to the beach.', 'If the weather is nice, I go to the beach.', "If the weather is nice, I'm going to the beach.", "If the weather is nice, I'm going to go to the beach."]],
      ['When it too hot, I go to a café.', "When it's too hot, I go to a café.", 'Thiếu động từ be: it is too hot.', ['When it is too hot, I go to a café.']],
      ['If I have a day off, I usually to go hiking.', 'If I have a day off, I usually go hiking.', 'usually + V, không “to”.'],
    ]),
    C('pron', 'Review: endings and “th”', 'Sort the words by their ending or “th” sound.', { iz: '-s = /ɪz/', id: '-ed = /ɪd/', t: '-ed = /t/', th: 'th = /θ/' }, [
      ['watches', 'iz', 'Sau /tʃ/ → /ɪz/.'], ['relaxes', 'iz', 'Sau /ks/ → /ɪz/.'],
      ['started', 'id', 'Sau /t/ → /ɪd/.'], ['decided', 'id', 'Sau /d/ → /ɪd/.'],
      ['walked', 't', 'Sau /k/ → /t/.'], ['helped', 't', 'Sau /p/ → /t/.'],
      ['think', 'th', '/θɪŋk/.'], ['three', 'th', '/θriː/.'],
    ]),
  ],
  16: [
    C('lang', 'Four rescue blocks', 'Describing an animal? Sort the notes into the four blocks.', { l: 'LOOK', e: 'EAT', i: 'LIVE', f: 'FEEL' }, [
      ['grey, huge, with a long trunk', 'l', 'Hình dáng → LOOK.'], ['big ears and small eyes', 'l', 'Hình dáng → LOOK.'],
      ['grass, leaves and fruit', 'e', 'Thức ăn → EAT.'], ['about 150 kilos of food a day', 'e', 'Lượng ăn → EAT.'],
      ['in forests in Dak Lak', 'i', 'Nơi sống → LIVE.'], ['in family groups', 'i', 'Cách sống → LIVE.'],
      ['amazed when I saw one at the zoo', 'f', 'Cảm xúc → FEEL.'], ['a bit sad because they are disappearing', 'f', 'Cảm xúc → FEEL.'],
    ]),
    E('gram', 'Talking about animals in general', 'Each sentence has ONE mistake. Rewrite the whole sentence correctly.', [
      ['Elephant is huge.', 'Elephants are huge.', 'Nói cả loài → danh từ số nhiều + are.'],
      ['The cats are more independent than the dogs.', 'Cats are more independent than dogs.', 'Nói chung thì không dùng the.'],
      ['Pet can make people less lonely.', 'Pets can make people less lonely.', 'Danh từ đếm được nói chung → số nhiều.'],
      ['Elephants eats grass and leaves.', 'Elephants eat grass and leaves.', 'Chủ ngữ số nhiều → eat.'],
    ]),
    C('p3', 'Name the question type', 'Six questions about animals, pets and zoos. Which type is each one?', { op: 'OPINION', co: 'COMPARE', ad: 'ADVANTAGES / DISADVANTAGES', wh: 'WHY', fu: 'FUTURE', su: 'SUGGESTION' }, [
      ['Do you think zoos are a good idea?', 'op', 'Do you think…? → ý kiến.'],
      ['Why do so many people keep pets?', 'wh', 'Why → lý do.'],
      ['What are the advantages and disadvantages of having a pet?', 'ad', 'Hỏi lợi và hại.'],
      ['How are zoos today different from zoos in the past?', 'co', 'different from → so sánh.'],
      ['How can we protect wild animals?', 'su', 'How can we…? → đề xuất.'],
      ['Will more people keep pets in the future?', 'fu', 'Will…? → dự đoán.'],
    ]),
  ],
};
