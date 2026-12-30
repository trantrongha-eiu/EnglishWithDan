const catchAsync = require('../middleware/catchAsync');
const shopService = require('../services/shopService');
const studyReminderService = require('../services/studyReminderService');

const MESSAGES = {
  not_found: [404, 'Không tìm thấy vật phẩm.'],
  forbidden: [403, 'Chỉ học viên và giáo viên mới mua được vật phẩm.'],
  not_enough: [400, 'Ví lửa chưa đủ — học thêm để kiếm 🔥 nhé!'],
  max_owned: [400, 'Vượt quá số lượng tối đa được giữ của vật phẩm này.'],
  invalid_qty: [400, 'Số lượng không hợp lệ.'],
  already_owned: [400, 'Bạn đã có linh thú này rồi.'],
  not_owned: [400, 'Bạn chưa sở hữu linh thú này.'],
  not_sellable: [400, 'Vật phẩm này không bán lại được.'],
  not_manual: [400, 'Vật phẩm này không dùng trực tiếp được.'],
  none_left: [400, 'Bạn không còn vật phẩm này — mua thêm ở cửa hàng nhé.'],
  already_active: [400, 'Hôm nay bạn đã đập Búa Hi Vọng rồi!'],
  invalid_target: [400, 'Không ném bánh vào chính mình được 😆'],
  already_caked: [400, 'Bạn này đang dính kem rồi — để mai ném tiếp nhé!'],
  cake_blocked: [403, 'Không ném bánh được vào bạn này (một trong hai đã chặn người kia).'],
  not_caked: [400, 'Ảnh đại diện của bạn đang sạch, chưa cần lau đâu ✨'],
  target_not_found: [404, 'Không tìm thấy bạn này.'],
  gift_self: [400, 'Không tự tặng quà cho chính mình được 😆'],
  gift_blocked: [403, 'Không tặng được cho bạn này (một trong hai đã chặn người kia).'],
  target_full: [400, 'Bạn ấy đã giữ (tính cả quà chờ nhận trong hộp thư) đủ số lượng tối đa của vật phẩm này rồi.'],
  target_has_pet: [400, 'Bạn ấy đã có (hoặc đang có quà chờ nhận) linh thú này rồi — chọn bé khác nhé!'],
  gift_failed: [500, 'Không gửi được quà — vật phẩm vẫn còn trong Kho đồ của bạn, thử lại sau nhé.'],
  gift_pending: [400, 'Bạn đang có quà là linh thú này trong Hộp thư — vào Hộp thư bấm "Nhận quà" là có, khỏi mua nhé!'],
  hope_too_late: [400, 'Hôm nay bạn đã kiếm gần hết 🔥 tối đa trong ngày — không còn đủ chỗ để đạt chỉ tiêu Búa Hi Vọng. Hãy đập búa vào đầu ngày mai, trước khi học nhé!'],
  no_pet: [400, 'Bạn chưa dắt linh thú nào đi dạo — vào Kho đồ chọn một bé nhé.'],
  walk_full: [400, 'Tối đa 3 linh thú đi dạo cùng lúc — cất bớt một bé về trước nhé.'],
  gift_claimed: [400, 'Hôm nay bạn đã mở quà linh thú rồi — mai quay lại nhé!'],
  gift_study: [400, 'Học 1 bài và kiếm ít nhất 1 🔥 hôm nay thì linh thú mới mang quà về nhé!'],
  invalid_lens_target: [400, 'Không tự soi chính mình được 😆'],
  not_hidden: [400, 'Bạn này không mặc Áo Tàng Hình (hoặc áo vừa hết hạn).'],
  already_owned_cosmetic: [400, 'Bạn đã có món trang trí này rồi — vào Kho đồ để đeo nhé.'],
  not_owned_cosmetic: [400, 'Bạn chưa có món trang trí này.'],
  no_reminder: [400, 'Hiện không có nhắc nhở nào cần bỏ qua.'],
  price_changed: [409, 'Giá bỏ qua vừa thay đổi — bấm lại để xem giá mới nhé.'],
  not_for_sale: [400, 'Món này hiện không bán (đã tắt hoặc chỉ bán trong sự kiện).'],
};

function send(res, result) {
  if (result.status === 'ok') {
    const rest = { ...result };
    delete rest.status;
    return res.json({ success: true, ...rest });
  }
  const [code, message] = MESSAGES[result.status] || [400, 'Không thực hiện được.'];
  return res.status(code).json({ success: false, code: result.status, message, ...result });
}

// ── GET /api/shop ─────────────────────────────────────────────
exports.getState = catchAsync(async (req, res) => {
  const state = await shopService.getState(req.user._id);
  if (!state) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  res.json({ success: true, ...state });
});

// ── GET /api/shop/feed?since=ISO — "X vừa mua Y" ticker (shop-feed.js) ──
// Also carries `caked` — the cake on the viewer's own avatar, if any — and
// `announce`, the huyền thoại announcements newer than ?asince=ISO
// (Thập Vĩ bought / its owner logged in).
exports.getFeed = catchAsync(async (req, res) => {
  const [feed, caked, announce] = await Promise.all([
    shopService.getFeed(req.user._id, req.query.since),
    shopService.getCakeNotice(req.user._id),
    shopService.getAnnouncements(req.user._id, req.query.asince),
  ]);
  res.json({ success: true, feed, caked, announce });
});

// ── GET /api/shop/pet — the walking linh thú (+ its 🎁 status), for js/shared/pets.js ──
exports.getPet = catchAsync(async (req, res) => {
  res.json({ success: true, ...(await shopService.getPetState(req.user._id)) });
});

// ── POST /api/shop/pet-gift — open today's 🎁 Quà linh thú ──────
exports.claimPetGift = catchAsync(async (req, res) => {
  send(res, await shopService.claimPetGift(req.user._id));
});

// ── POST /api/shop/lens { targetId } — 🔍 Kính Soi ─────────────
exports.useLens = catchAsync(async (req, res) => {
  send(res, await shopService.useLens(req.user._id, String((req.body || {}).targetId || '')));
});

// ── GET /api/shop/reminder-skip — price + wallet for the banner's dialog ──
exports.getReminderSkip = catchAsync(async (req, res) => {
  send(res, await studyReminderService.getSkipState(req.user._id));
});

// ── POST /api/shop/reminder-skip { price } — hide the reminder banner for 🔥 ──
// price = what the student saw and agreed to; a different price now is refused.
exports.skipReminder = catchAsync(async (req, res) => {
  send(res, await studyReminderService.skip(req.user._id, (req.body || {}).price));
});

// ── POST /api/shop/buy { kind: 'item'|'pet'|'cosmetic', key, qty? } ──
// qty (items only, default 1) — linh thú and 🎨 are one of each.
exports.buy = catchAsync(async (req, res) => {
  const { kind, key, qty } = req.body || {};
  let result;
  if (kind === 'pet') result = await shopService.buyPet(req.user._id, String(key || ''));
  else if (kind === 'cosmetic') result = await shopService.buyCosmetic(req.user._id, String(key || ''));
  else result = await shopService.buyItem(req.user._id, String(key || ''), qty === undefined ? 1 : qty);
  send(res, result);
});

// ── POST /api/shop/equip { slot, key, petId? } ('' = tháo) — 🎨 Đồ trang trí ──
exports.equip = catchAsync(async (req, res) => {
  const { slot, key, petId } = req.body || {};
  // petId (🎀 petAcc only): which linh thú wears it — default the leader
  send(res, await shopService.equipCosmetic(req.user._id, String(slot || ''), String(key || ''), petId ? String(petId) : ''));
});

// ── POST /api/shop/sell { kind: 'item'|'pet', key } — half price back ──
exports.sell = catchAsync(async (req, res) => {
  const { kind, key } = req.body || {};
  const result = kind === 'pet'
    ? await shopService.sellPet(req.user._id, String(key || ''))
    : await shopService.sellItem(req.user._id, String(key || ''));
  send(res, result);
});

// ── POST /api/shop/use { key } ────────────────────────────────
exports.use = catchAsync(async (req, res) => {
  const b = req.body || {};
  // petId: which walking pet gets a 🍪 Bánh Thưởng (default: the leader)
  send(res, await shopService.useItem(req.user._id, String(b.key || ''), { petId: b.petId ? String(b.petId) : '' }));
});

// ── POST /api/shop/cake { targetId } ──────────────────────────
exports.throwCake = catchAsync(async (req, res) => {
  send(res, await shopService.throwCake(req.user._id, String((req.body || {}).targetId || '')));
});

// ── PUT /api/shop/pet { petId } ('' = cất linh thú) ───────────
exports.setPet = catchAsync(async (req, res) => {
  send(res, await shopService.setActivePet(req.user._id, String((req.body || {}).petId || '')));
});

// ── PUT /api/shop/pet/walk { petId, on } — one more linh thú out walking / one home ──
exports.setPetWalk = catchAsync(async (req, res) => {
  const b = req.body || {};
  send(res, await shopService.setPetWalking(req.user._id, String(b.petId || ''), b.on !== false));
});

// ── GET /api/shop/gift-recipients?q= — who the 🎁 Tặng dialog can pick ──
exports.giftRecipients = catchAsync(async (req, res) => {
  res.json({ success: true, users: await shopService.searchGiftRecipients(req.user._id, req.query.q) });
});

// ── POST /api/shop/gift { kind: 'item'|'pet', key, toId, qty? } ──
exports.gift = catchAsync(async (req, res) => {
  const { kind, key, toId, qty } = req.body || {};
  const result = kind === 'pet'
    ? await shopService.giftPet(req.user._id, String(key || ''), String(toId || ''))
    : await shopService.giftItem(req.user._id, String(key || ''), String(toId || ''), qty === undefined ? 1 : qty);
  send(res, result);
});
