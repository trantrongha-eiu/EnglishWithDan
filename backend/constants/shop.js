'use strict';

// Cửa hàng lửa — catalog. Everything here is paid from User.flameWallet (the
// separate "ví lửa"), never from learningStreak itself, so buying something
// never costs a student their streak or their leaderboard rank.
//
// `key` is also the field name under User.shopItems for consumables, unless
// the item sets `field` (a top-level User path it is counted in instead).
const ITEMS = [
  {
    key: 'hopeHammer', name: 'Búa Hi Vọng', emoji: '🔨', price: 25,
    description: 'Đập búa đặt cược cho hôm nay: mọi 🔥 kiếm được sau khi đập đều ×2. '
      + 'Nhưng nếu đến hết ngày chưa kiếm thêm đủ 3 🔥 thì bị trừ 10 🔥 khỏi chuỗi!',
    usage: 'manual',
  },
  {
    // Same inventory as the hammers earned from Paraphrase units / admin
    // gifts (User.streakHammers, not shopItems), used from the Kho đồ via
    // POST /api/user/streak/use-hammer. Can't be sold back — otherwise a
    // free earned hammer would turn into 🔥.
    key: 'danielHammer', name: 'Búa Daniel', emoji: '🔨', image: '/img/buaDaniel.jpg', price: 50,
    field: 'streakHammers', sellable: false,
    description: 'Lỡ mất chuỗi? Đập Búa Daniel trong vòng 3 ngày là khôi phục lại toàn bộ chuỗi 🔥 vừa mất.',
    usage: 'restore',
  },
  {
    key: 'iceShield', name: 'Khiên Băng', emoji: '🛡️', price: 20, maxOwned: 2,
    description: 'Tự động bật khi bạn lỡ nghỉ 1 ngày: chuỗi được giữ nguyên. Giữ tối đa 2 khiên.',
    usage: 'passive',
  },
  {
    key: 'cake', name: 'Bánh Kem Úp Mặt', emoji: '🎂', price: 10,
    description: 'Ném bánh vào ảnh đại diện một bạn trên BXH — dính kem suốt 24 giờ, kèm tên người ném 😆',
    usage: 'target',
  },
  {
    key: 'towel', name: 'Khăn Lau Diệu Kì', emoji: '🧽', price: 8,
    description: 'Bị úp bánh kem? Lau một cái là ảnh đại diện sạch bong ngay, không phải chờ 24 giờ ✨',
    usage: 'manual',
  },
  {
    key: 'cloak', name: 'Áo Tàng Hình', emoji: '👻', price: 15,
    description: 'Giấu số 🔥 của bạn trên BXH trong 24 giờ — đối thủ chỉ thấy "???" và không biết bạn sắp vượt.',
    usage: 'manual',
  },
  {
    key: 'crown', name: 'Vương Miện Lửa', emoji: '👑', price: 60,
    description: 'Đội vương miện, tên bạn phát sáng vàng rực trên BXH trong 7 ngày.',
    usage: 'manual',
  },
  {
    key: 'lens', name: 'Kính Soi', emoji: '🔍', price: 12,
    description: 'Ai đang mặc Áo Tàng Hình? Soi một cái là áo rách ngay — cả BXH lại thấy số 🔥 thật của bạn ấy.',
    usage: 'target',
  },
  {
    // Linh thú lên cấp (PET_LEVEL_XP): feeds the pet out walking.
    key: 'petTreat', name: 'Bánh Thưởng Linh Thú', emoji: '🍪', price: 15,
    description: 'Cho linh thú đang đi dạo ăn một chiếc bánh: +10 điểm kinh nghiệm (XP) để bé lên cấp nhanh hơn.',
    usage: 'manual',
  },
  // 🎒 Vật phẩm đấu trường — used inside an Đấu trường từ vựng room
  // (services/vocabBattleService.js useItem; rules: constants/vocabBattle.js).
  {
    key: 'bTime', name: 'Đồng Hồ Cát', emoji: '⏳', price: 12,
    description: 'Dùng trong Đấu trường từ vựng: thêm 10 giây cho câu đang làm (tối đa 2 lần mỗi trận).',
    usage: 'battle',
  },
  {
    key: 'bFifty', name: 'Bùa 50/50', emoji: '🪄', price: 15,
    description: 'Dùng trong Đấu trường từ vựng: xoá 2 đáp án sai của câu trắc nghiệm (tối đa 2 lần mỗi trận).',
    usage: 'battle',
  },
  {
    key: 'bLife', name: 'Tim Dự Phòng', emoji: '❤️', price: 20,
    description: 'Dùng trong Nối chữ: thêm 1 mạng giữa trận (1 lần mỗi trận).',
    usage: 'battle',
  },
];

// Búa Hi Vọng tuning.
const HOPE_MULTIPLIER = 2;
const HOPE_QUOTA = 3;      // base 🔥 (before ×2) to earn after activating
const HOPE_PENALTY = 10;   // 🔥 taken off learningStreak on a miss

const CAKE_HOURS = 24;
const CLOAK_HOURS = 24;
const CROWN_DAYS = 7;

// Linh thú — bought once, then one of them (activePet) walks around the
// student's non-exam pages and sits next to their name on the BXH. The
// art lives in frontend/js/shared/pets.js, keyed by the same ids.
const PETS = [
  { id: 'meo',   name: 'Mèo Quýt',      price: 30, description: 'Mèo cam lười biếng, thích nằm phơi nắng cạnh sổ từ vựng.' },
  { id: 'shiba', name: 'Shiba Lì Xì',   price: 30, description: 'Chú chó Shiba lúc nào cũng vẫy đuôi cổ vũ bạn học bài.' },
  { id: 'cut',   name: 'Cánh Cụt Bông', price: 30, description: 'Lạch bạch đi khắp màn hình, ngã cũng không khóc.' },
  { id: 'cao',   name: 'Cáo Lửa',       price: 30, description: 'Cáo một đuôi rực lửa — tinh ranh như người chủ.' },
  { id: 'rong',  name: 'Rồng Con',      price: 30, description: 'Linh thú huyền thoại, thỉnh thoảng phun ra một đốm lửa nhỏ.' },
  // Vĩ thú — chibi folklore beasts with 1..9 tails, priced 50 → 210 (+20 each).
  ...[
    ['vi1', 'Lửng Cát Nhất Vĩ', 'Chú lửng một đuôi đội lá trên đầu — bùa may mắn cho người mới.'],
    ['vi2', 'Mèo Lửa Nhị Vĩ',   'Mèo trắng hai đuôi cháy lửa xanh, mát lạnh mà rực rỡ.'],
    ['vi3', 'Rùa Tam Vĩ',       'Rùa con ba đuôi — chậm mà chắc, ngày nào cũng học.'],
    ['vi4', 'Khỉ Tứ Vĩ',        'Khỉ đỏ bốn đuôi lanh lợi, chuyền cành lên top.'],
    ['vi5', 'Ngựa Ngũ Vĩ',      'Ngựa trắng bờm hồng, năm dải đuôi bay trong gió.'],
    ['vi6', 'Sên Lục Vĩ',       'Sên mềm sáu đuôi, mắt dài nhìn xa trông rộng.'],
    ['vi7', 'Bọ Thất Vĩ',       'Bọ xanh có cánh trong suốt và bảy dải đuôi lấp lánh.'],
    ['vi8', 'Bò Bát Vĩ',        'Bò tím sừng cong với tám xúc tu — khỏe nhất bầy.'],
    ['vi9', 'Hồ Ly Cửu Vĩ',     'Hồ ly vàng chín đuôi — linh thú huyền thoại mạnh nhất.'],
  ].map(([id, name, description], i) => ({ id, name, description, price: 50 + 20 * i, tier: 'vi', tails: i + 1 })),
  // Huyền thoại — buying one, or an owner logging in, is announced to the
  // whole site with a fire-and-tails sweep (ShopAnnouncement → shop-feed.js).
  {
    id: 'vi10', name: 'Thập Vĩ', price: 300, tier: 'vi', tails: 10, legendary: true,
    description: 'Quái thú mười đuôi khổng lồ, tuy to lớn nhưng lại rất ham chơi và thích kết bạn.',
  },
  // Susano — spectral giant warriors wrapped in flame, each with its own
  // colour and weapon (art: pets.js SU). All huyền thoại, priced 310 → 360.
  ...[
    ['su1', 'Susano Huyết Hỏa',  310, 'Chiến thần lửa đỏ cầm kiếm và khiên gương — hộ thể cho chủ nhân trước mọi đề khó.'],
    ['su2', 'Susano Lục Ngọc',   320, 'Khổng lồ lửa xanh lục đeo chuỗi ngọc, bước tới đâu vòng lửa cháy tới đó.'],
    ['su3', 'Susano Tử Lôi',     335, 'Susano tím giương cung bắn mũi tên sét, chớp giật quanh thân không ngừng.'],
    ['su4', 'Susano Thiên Dực',  345, 'Susano hoàn thiện xanh lam với đôi cánh và thanh kiếm trời — bay thẳng lên band cao.'],
    ['su5', 'Susano Huyết Nguyệt', 360, 'Susano hồng tím trỗi dậy dưới trăng máu, sét đen bao quanh — mạnh nhất cửa hàng.'],
  ].map(([id, name, price, description]) => ({ id, name, price, description, tier: 'susano', legendary: true })),
  // Thú hot trend — original chibi takes on the animals students love online.
  ...[
    ['capy', 'Capybara Chill',    45, 'Capybara đội quả quýt trên đầu, chill nhất quả đất — nhưng học thì không chill đâu nha.'],
    ['axo',  'Kỳ Giông Hồng',     45, 'Bé axolotl hồng lúc nào cũng cười, mang mang cá xù như vương miện.'],
    ['panda', 'Gấu Trúc Đỏ',      50, 'Gấu trúc đỏ đuôi khoang tay nhanh như chớp — nhặt quà giỏi nhất bầy.'],
    ['duck', 'Vịt Vàng May Mắn',  40, 'Vịt cao su vàng ươm lắc lư theo bạn, thỉnh thoảng mang về lộc to.'],
  ].map(([id, name, price, description]) => ({ id, name, price, description, tier: 'trend' })),
  // Thần thú Việt — Vietnamese folklore. Huyền thoại (site-wide announcement).
  ...[
    ['kimquy', 'Rùa Thần Kim Quy',  220, 'Rùa vàng cõng thanh gươm thần nơi hồ Gươm — giữ chuỗi lửa vững như thành Cổ Loa.'],
    ['giong',  'Ngựa Sắt Gióng',    240, 'Ngựa sắt phun lửa của Thánh Gióng — vươn vai một cái là phi thẳng lên band cao.'],
    ['phuong', 'Phượng Hoàng Lửa',  260, 'Phượng hoàng tái sinh từ tro lửa — lông vũ của nó che chở chuỗi cho chủ nhân.'],
    ['kylan',  'Kỳ Lân Sư Tử',      280, 'Lân sư rồng múa giữa trống hội — mắt thần nhìn thấu, sừng ngọc đánh bật mọi bánh kem.'],
  ].map(([id, name, price, description]) => ({ id, name, price, description, tier: 'than', legendary: true })),
];

// Ids of the legendary linh thú (see ShopAnnouncement).
const LEGEND_PETS = PETS.filter(p => p.legendary).map(p => p.id);

// ── Kỹ năng linh thú ─────────────────────────────────────────────────
// Only the pet out walking (User.activePet) uses its powers, so which one
// a student walks is a choice. Every pet brings a daily gift (🎁 Quà linh
// thú: `gift` 🔥 into the ví lửa, `drop` chance of a bonus item) once the
// student has earned at least 1 🔥 from studying that day; the rest are
// perks read by shopService:
//   hopeQuota — Búa Hi Vọng wins with this many 🔥 instead of HOPE_QUOTA
//   shieldMax — Khiên Băng cap instead of the item's maxOwned
//   seeHidden — sees through Áo Tàng Hình on the BXH
//   cakeHours — a cake thrown at the owner melts after this many hours
//   guard     — cakes blocked per VN day; reflect: a blocked cake lands on
//               the thrower instead
const BASIC_GIFT = { gift: [1, 2], drop: 0.08 };
const LEGEND_GIFT = { gift: [4, 6], drop: 0.25 };
const PET_POWERS = {
  meo:   { gift: [2, 4] },
  shiba: { hopeQuota: 2 },
  cut:   { shieldMax: 3 },
  cao:   { seeHidden: true },
  rong:  { cakeHours: 6 },
  vi10:  { gift: [5, 8], drop: 0.3, guard: 1 },
  su1:   { ...LEGEND_GIFT, guard: 1 },
  su2:   { ...LEGEND_GIFT, guard: 1 },
  su3:   { ...LEGEND_GIFT, guard: 1, reflect: true },
  su4:   { ...LEGEND_GIFT, guard: 1, reflect: true },
  su5:   { ...LEGEND_GIFT, guard: 2, reflect: true },
  // Thú hot trend
  capy:  { xpBoost: 1.5 },
  axo:   { cakeHours: 3 },
  panda: { drop: 0.3 },
  duck:  { gift: [1, 6] },
  // Thần thú Việt
  kimquy: { ...LEGEND_GIFT, shieldMax: 4, guard: 1 },
  giong:  { ...LEGEND_GIFT, hopeQuota: 2, guard: 1 },
  phuong: { ...LEGEND_GIFT, drop: 0.4, dropKey: 'iceShield', guard: 1 },
  kylan:  { ...LEGEND_GIFT, seeHidden: true, guard: 2, reflect: true },
};
// Vĩ thú: the more tails, the bigger the gift; Hồ Ly Cửu Vĩ also has Mắt Cáo.
for (let n = 1; n <= 9; n++) {
  PET_POWERS[`vi${n}`] = { gift: [1 + Math.ceil(n / 3), 2 + Math.ceil(n / 2)], drop: 0.08 + 0.02 * n };
}
PET_POWERS.vi9.seeHidden = true;

// ── Linh thú lên cấp ─────────────────────────────────────────────────
// Every pet keeps its own XP (User.petXp[id]). The pet out walking earns
// 1 XP per base 🔥 its owner earns from studying (utils/petXp.js, ×xpBoost
// for Capybara), plus 🍪 Bánh Thưởng. PET_LEVEL_XP[i] = total XP for level
// i + 1. Every 3 levels the daily gift grows by 1 🔥 at both ends, and
// each level adds PET_LEVEL_DROP to the drop chance. The look changes at
// Lv 3 "Lấp lánh", 5 "Tiến hóa", 7 "Mọc cánh", 10 "Thức tỉnh" (pets.js
// LV_TIERS) and the walker grows a little every level.
const PET_LEVEL_XP = [0, 15, 35, 60, 100, 150, 210, 280, 360, 450];
const PET_MAX_LEVEL = PET_LEVEL_XP.length;
const PET_LEVEL_DROP = 0.015;
const TREAT_XP = 10;

function petLevel(xp) {
  const x = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (level < PET_MAX_LEVEL && x >= PET_LEVEL_XP[level]) level++;
  return {
    level, xp: x,
    from: PET_LEVEL_XP[level - 1],
    next: level < PET_MAX_LEVEL ? PET_LEVEL_XP[level] : null,
  };
}
function levelGiftBonus(level) { return Math.floor((Math.max(1, level) - 1) / 3); }

// A pet's full powers (gift defaults filled in, level perks added), or
// null for no/unknown pet. `level` defaults to 1 (no perks).
function petPower(id, level = 1) {
  if (!id || !PETS.some(p => p.id === id)) return null;
  const p = { ...BASIC_GIFT, ...(PET_POWERS[id] || {}) };
  const lv = Math.min(PET_MAX_LEVEL, Math.max(1, level || 1));
  if (lv > 1) {
    const g = levelGiftBonus(lv);
    p.gift = [p.gift[0] + g, p.gift[1] + g];
    p.drop = Math.min(0.9, p.drop + PET_LEVEL_DROP * (lv - 1));
  }
  return p;
}

// The skill line shown on the shop / Kho đồ cards, built from the powers so
// the text can never drift from what the server does.
const SKILL_HEAD = {
  meo: ['🍀', 'Thần Tài'], shiba: ['📣', 'Cổ Vũ'], cut: ['🧊', 'Băng Giá'], cao: ['👁️', 'Mắt Cáo'], rong: ['🔥', 'Lửa Rồng'],
  vi9: ['👁️', 'Vĩ Lực ×9 + Mắt Cáo'], vi10: ['🌑', 'Hấp Thụ'],
  su1: ['🛡️', 'Hộ Thể'], su2: ['🛡️', 'Hộ Thể'], su3: ['⚡', 'Phản Đòn'], su4: ['⚡', 'Phản Đòn'], su5: ['🌕', 'Huyết Nguyệt'],
  capy: ['🍊', 'Chill Mà Chăm'], axo: ['💗', 'Tái Tạo'], panda: ['🐾', 'Tay Nhanh'], duck: ['🍀', 'Vịt May Mắn'],
  kimquy: ['🗡️', 'Gươm Thần'], giong: ['🔥', 'Vươn Vai'], phuong: ['🪶', 'Lông Phượng'], kylan: ['🦁', 'Lân Thần'],
};
function petSkill(pet) {
  const p = petPower(pet.id);
  const head = SKILL_HEAD[pet.id] || (pet.tails ? ['🌀', `Vĩ Lực ×${pet.tails}`] : ['🎁', 'Lộc Linh Thú']);
  const parts = [];
  if (p.hopeQuota) parts.push(`Búa Hi Vọng chỉ cần ${p.hopeQuota} 🔥 (thay vì ${HOPE_QUOTA}) là thắng cược`);
  if (p.shieldMax) parts.push(`giữ được tối đa ${p.shieldMax} Khiên Băng`);
  if (p.seeHidden) parts.push('nhìn xuyên Áo Tàng Hình trên BXH');
  if (p.cakeHours) parts.push(`bánh kem úp lên bạn tan sau ${p.cakeHours} giờ thay vì ${CAKE_HOURS} giờ`);
  if (p.guard) parts.push(`tự chặn ${p.guard} bánh kem ném vào bạn mỗi ngày${p.reflect ? ' và úp ngược vào mặt người ném' : ''}`);
  if (p.xpBoost) parts.push(`lên cấp nhanh gấp ${String(p.xpBoost).replace('.', ',')} lần`);
  const dropWhat = p.dropKey === 'iceShield' ? 'rơi thêm 🛡️ Khiên Băng' : 'rơi thêm vật phẩm';
  parts.push(`quà mỗi ngày ${p.gift[0]}–${p.gift[1]} 🔥, ${Math.round(p.drop * 100)}% ${dropWhat}`);
  const text = parts.join(' · ');
  return { icon: head[0], name: head[1], text: text.charAt(0).toUpperCase() + text.slice(1) + '.' };
}
for (const pet of PETS) pet.skill = petSkill(pet);

// What a 🎁 Quà linh thú can drop on top of its 🔥 ([key, weight]). A Khiên
// Băng already at the cap turns into a cake.
const GIFT_DROPS = [['cake', 3], ['towel', 2], ['cloak', 2], ['lens', 2], ['petTreat', 2], ['bTime', 1], ['bFifty', 1], ['hopeHammer', 1], ['iceShield', 1]];

// ── 🎨 Đồ trang trí ──────────────────────────────────────────────────
// Bought once, kept forever, one equipped per slot (User.cosmetics,
// User.equipped). Purely cosmetic — shown on the BXH rows, the peer
// profile and (petAcc) on the walking linh thú. The look lives in
// frontend/css/pets.css (.cos-frame--<key>, .cos-name--<key>, .cos-title)
// and pets.js ACC (petAcc art), keyed by the same keys. Not sellable.
const COSMETIC_SLOTS = {
  frame:  { name: 'Khung avatar',      emoji: '🖼️' },
  nameFx: { name: 'Hiệu ứng tên',      emoji: '✨' },
  title:  { name: 'Danh hiệu',         emoji: '🏷️' },
  petAcc: { name: 'Phụ kiện linh thú', emoji: '🎀' },
};
const COSMETICS = [
  // Khung avatar
  { key: 'fr_leaf',    slot: 'frame', name: 'Khung Lá Tre',      price: 30,  description: 'Vòng lá tre xanh mát quanh ảnh đại diện.' },
  { key: 'fr_ice',     slot: 'frame', name: 'Khung Băng Giá',    price: 45,  description: 'Viền băng xanh lấp lánh, lạnh như cái đầu khi làm Reading.' },
  { key: 'fr_sakura',  slot: 'frame', name: 'Khung Hoa Anh Đào', price: 55,  description: 'Viền hồng phấn với những cánh hoa anh đào.' },
  { key: 'fr_fire',    slot: 'frame', name: 'Khung Lửa Rực',     price: 70,  description: 'Vòng lửa cam đỏ bập bùng — đúng chất chiến thần 🔥.' },
  { key: 'fr_thunder', slot: 'frame', name: 'Khung Sấm Sét',     price: 85,  description: 'Tia sét tím chạy quanh avatar, ai nhìn cũng sợ.' },
  { key: 'fr_gold',    slot: 'frame', name: 'Khung Hoàng Kim',   price: 100, description: 'Hai vòng vàng ròng lấp lánh của bậc học bá.' },
  { key: 'fr_rainbow', slot: 'frame', name: 'Khung Cầu Vồng',    price: 120, description: 'Vòng cầu vồng xoay tròn không ngừng.' },
  { key: 'fr_galaxy',  slot: 'frame', name: 'Khung Ngân Hà',     price: 150, description: 'Cả dải ngân hà tím xanh với những ngôi sao lấp lánh quanh bạn.' },
  // Hiệu ứng tên
  { key: 'nm_ocean',   slot: 'nameFx', name: 'Tên Đại Dương',    price: 40,  description: 'Tên chuyển màu xanh biển dịu dàng.' },
  { key: 'nm_sakura',  slot: 'nameFx', name: 'Tên Anh Đào',      price: 50,  description: 'Tên hồng phấn ngọt ngào.' },
  { key: 'nm_fire',    slot: 'nameFx', name: 'Tên Rực Lửa',      price: 70,  description: 'Tên cháy rực cam đỏ, lửa chạy dọc từng chữ.' },
  { key: 'nm_neon',    slot: 'nameFx', name: 'Tên Neon',         price: 90,  description: 'Tên phát sáng neon xanh lá giữa BXH.' },
  { key: 'nm_galaxy',  slot: 'nameFx', name: 'Tên Ngân Hà',      price: 110, description: 'Tên lung linh tím xanh như bầu trời sao.' },
  { key: 'nm_rainbow', slot: 'nameFx', name: 'Tên Cầu Vồng',     price: 140, description: 'Tên chạy bảy sắc cầu vồng — không lẫn vào đâu được.' },
  // Danh hiệu (text = the tag shown next to the name)
  { key: 'tt_bee',     slot: 'title', name: 'Chăm Như Ong',       text: '🐝 Chăm Như Ong',       price: 25, description: 'Danh hiệu cho người ngày nào cũng học.' },
  { key: 'tt_owl',     slot: 'title', name: 'Cú Đêm',             text: '🦉 Cú Đêm',             price: 25, description: 'Học khuya nhất lớp là bạn chứ ai.' },
  { key: 'tt_book',    slot: 'title', name: 'Mọt Sách',           text: '📚 Mọt Sách',           price: 30, description: 'Đọc hết Cambridge từ Quýt 10 tới Quýt 21.' },
  { key: 'tt_para',    slot: 'title', name: 'Thánh Paraphrase',   text: '🔁 Thánh Paraphrase',   price: 40, description: 'Một ý nói được mười kiểu.' },
  { key: 'tt_vocab',   slot: 'title', name: 'Chiến Thần Từ Vựng', text: '⚔️ Chiến Thần Từ Vựng', price: 50, description: 'Đấu trường từ vựng là nhà của bạn.' },
  { key: 'tt_speak',   slot: 'title', name: 'Nói Như Gió',        text: '🎤 Nói Như Gió',        price: 50, description: 'Speaking Part 2 hai phút là chuyện nhỏ.' },
  { key: 'tt_band9',   slot: 'title', name: 'Band 9 Tương Lai',   text: '🎯 Band 9 Tương Lai',   price: 60, description: 'Tuyên bố mục tiêu cho cả BXH cùng biết.' },
  { key: 'tt_master',  slot: 'title', name: 'Học Bá',             text: '👑 Học Bá',             price: 80, description: 'Danh hiệu cao quý nhất cửa hàng.' },
  // Phụ kiện linh thú (drawn on the pet's head — pets.js ACC)
  { key: 'ac_bow',     slot: 'petAcc', name: 'Nơ Hồng',          price: 30, description: 'Chiếc nơ hồng xinh xắn cài trên đầu bé.' },
  { key: 'ac_flower',  slot: 'petAcc', name: 'Vòng Hoa',         price: 35, description: 'Vòng hoa cúc nhỏ đội đầu — bé thành hoàng tử đồng cỏ.' },
  { key: 'ac_nonla',   slot: 'petAcc', name: 'Nón Lá',           price: 40, description: 'Nón lá Việt Nam che nắng cho bé đi dạo.' },
  { key: 'ac_horns',   slot: 'petAcc', name: 'Sừng Quỷ Nhỏ',     price: 45, description: 'Hai chiếc sừng đỏ tinh nghịch 😈.' },
  { key: 'ac_grad',    slot: 'petAcc', name: 'Mũ Tốt Nghiệp',    price: 55, description: 'Mũ cử nhân — bé đã sẵn sàng nhận bằng IELTS cùng bạn 🎓.' },
  { key: 'ac_tophat',  slot: 'petAcc', name: 'Mũ Ảo Thuật',      price: 60, description: 'Mũ chóp cao lịch lãm của nhà ảo thuật.' },
  { key: 'ac_halo',    slot: 'petAcc', name: 'Hào Quang',        price: 75, description: 'Vòng hào quang thiên thần lơ lửng trên đầu.' },
  { key: 'ac_crown',   slot: 'petAcc', name: 'Vương Miện Ngọc',  price: 90, description: 'Vương miện vàng nạm ngọc cho linh thú quý tộc.' },
  // Chỉ bán trong sự kiện (eventOnly): buyable only while an active shop
  // event lists the key in its `featured` (services/shopConfig.js). Owned
  // ones keep working forever.
  { key: 'ac_santa',  slot: 'petAcc', name: 'Mũ Noel',           price: 50, eventOnly: true, description: 'Mũ Noel đỏ chóp bông — chỉ bán mùa Giáng Sinh 🎄.' },
  { key: 'tt_xmas',   slot: 'title',  name: 'Tuần Lộc Chăm Học', text: '🦌 Tuần Lộc Chăm Học', price: 40, eventOnly: true, description: 'Danh hiệu mùa Giáng Sinh — chỉ bán trong sự kiện.' },
  { key: 'fr_tet',    slot: 'frame',  name: 'Khung Hoa Mai',     price: 80, eventOnly: true, description: 'Viền vàng hoa mai ngày Tết — chỉ bán dịp Tết 🧧.' },
  { key: 'nm_tet',    slot: 'nameFx', name: 'Tên Lì Xì',         price: 80, eventOnly: true, description: 'Tên đỏ vàng may mắn như phong bao lì xì — chỉ bán dịp Tết.' },
];
for (const c of COSMETICS) c.emoji = c.emoji || COSMETIC_SLOTS[c.slot].emoji;

// ⚔️ Thách đấu: two players stake the same 🔥 from their ví lửa; from the
// moment it's accepted until the end of the next VN day, whoever earns more
// 🔥 from studying (the daily-capped tally, VocabActivity.streakBonusEarned,
// before any Búa Hi Vọng ×2) takes the whole pot. A tie refunds both. An
// unanswered challenge lapses after DUEL_PENDING_HOURS, stake refunded.
const DUEL_MIN_STAKE = 5;
const DUEL_MAX_STAKE = 100;
const DUEL_PENDING_HOURS = 24;
const DUEL_MAX_OPEN = 3;   // pending + running duels one player can be in

// ── 🎁 Đổi quà thật (services/shopConfig.js) ───────────────────────
// What 🔥 can buy outside the game. Shipped switched OFF: an admin turns
// each one on and sets its price in Admin → Cửa hàng lửa → Đổi quà, since
// they cost the centre real teaching time / money. A redemption takes the
// 🔥 at once and waits in the admin queue (models/RewardRedemption.js);
// "Từ chối" gives the 🔥 back. perMonth = per student per 30 days (0 = no
// limit), stock = total ever (null = no limit).
const REWARDS = [
  { key: 'writing_review', name: 'Chữa 1 bài Writing cùng giáo viên', emoji: '✍️', price: 300, enabled: false, perMonth: 1, stock: null,
    description: 'Giáo viên chữa chi tiết 1 bài Writing Task 1 hoặc Task 2 bạn nộp — ghi chú rõ đề / link bài khi đổi.' },
  { key: 'speaking_1on1', name: 'Buổi Speaking 1-1 (15 phút)', emoji: '🎤', price: 400, enabled: false, perMonth: 1, stock: null,
    description: 'Luyện nói 1-1 với giáo viên 15 phút — trung tâm sẽ nhắn hẹn lịch.' },
  { key: 'tuition_50k', name: 'Voucher giảm 50.000đ học phí', emoji: '🎟️', price: 500, enabled: false, perMonth: 1, stock: null,
    description: 'Trừ 50.000đ vào kỳ học phí tiếp theo của bạn.' },
  { key: 'merch_sticker', name: 'Bộ sticker linh thú', emoji: '🧷', price: 150, enabled: false, perMonth: 2, stock: 50,
    description: 'Bộ sticker linh thú — nhận tại lớp.' },
];

// Sự kiện: at most this discount (half price), so nothing bought on sale can
// be sold back (sellPrice = half the current price) for more than it cost.
const MAX_EVENT_DISCOUNT = 50;
// Quick-fill templates for the admin "Sự kiện" form.
const EVENT_TEMPLATES = [
  { name: 'Giáng Sinh', emoji: '🎄', days: 7, discountPct: 20, scope: 'all', featured: ['ac_santa', 'tt_xmas'] },
  { name: 'Tết Nguyên Đán', emoji: '🧧', days: 10, discountPct: 25, scope: 'all', featured: ['fr_tet', 'nm_tet'] },
  { name: 'Mùa thi', emoji: '📚', days: 7, discountPct: 30, scope: 'items', featured: [] },
  { name: 'Ngày hội linh thú', emoji: '🐾', days: 3, discountPct: 20, scope: 'pets', featured: [] },
];

// Most of one item a student can buy in a single purchase.
const MAX_BUY_QTY = 99;

// Who plays the 🔥 game: earns 🔥/streak from practice, shops in the Cửa
// hàng lửa and races on the BXH. Teachers join the students; admins,
// guests and parents stay out.
const FLAME_ROLES = ['student', 'teacher'];
function isFlameRole(role) { return FLAME_ROLES.includes(role); }

module.exports = {
  ITEMS, PETS, LEGEND_PETS, HOPE_MULTIPLIER, HOPE_QUOTA, HOPE_PENALTY,
  CAKE_HOURS, CLOAK_HOURS, CROWN_DAYS, MAX_BUY_QTY, FLAME_ROLES, isFlameRole,
  PET_POWERS, petPower, GIFT_DROPS,
  PET_LEVEL_XP, PET_MAX_LEVEL, PET_LEVEL_DROP, TREAT_XP, petLevel, levelGiftBonus,
  COSMETICS, COSMETIC_SLOTS, REWARDS, MAX_EVENT_DISCOUNT, EVENT_TEMPLATES,
  DUEL_MIN_STAKE, DUEL_MAX_STAKE, DUEL_PENDING_HOURS, DUEL_MAX_OPEN,
};
