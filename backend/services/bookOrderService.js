'use strict';

// Orders for the printed Writing / Speaking Student's Books. Prices come from
// constants/studentBooks.json only (the pages read the same file at build
// time); whatever price a client sends is ignored.
const crypto = require('crypto');
const config = require('../config');
const BookOrder = require('../models/BookOrder');
const { escapeHtml } = require('../utils/escapeHtml');
const BOOKS = require('../constants/studentBooks.json');

const MAX_QTY = 50;
const STATUSES = ['new', 'confirmed', 'done', 'cancelled'];
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const vnd = (n) => `${n.toLocaleString('vi-VN')}đ`;
const titleOf = (b) => `IELTS ${b.skill} Quyển ${b.n} (Band ${b.band})`;

// [{ id, qty }] → order lines; the same book twice is added up
function buildItems(raw) {
  const qtyOf = new Map();
  for (const it of Array.isArray(raw) ? raw.slice(0, 50) : []) {
    const qty = Number(it?.qty);
    if (!BOOKS.some((b) => b.id === it?.id) || !Number.isInteger(qty) || qty < 1) throw bad('Sách hoặc số lượng không hợp lệ');
    qtyOf.set(it.id, (qtyOf.get(it.id) || 0) + qty);
  }
  if (!qtyOf.size) throw bad('Bạn chưa chọn quyển nào');
  if ([...qtyOf.values()].some((q) => q > MAX_QTY)) throw bad(`Tối đa ${MAX_QTY} cuốn mỗi loại, cần nhiều hơn hãy nhắn Zalo cho thầy`);
  return BOOKS.filter((b) => qtyOf.has(b.id)).map((b) => ({ bookId: b.id, title: titleOf(b), price: b.price, qty: qtyOf.get(b.id) }));
}

async function createOrder(body, userId = null) {
  const name = text(body.name, 100);
  const phone = text(body.phone, 30);
  if (!name || !phone) throw bad('Vui lòng điền họ tên và số điện thoại');
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) throw bad('Số điện thoại chưa đúng');
  const items = buildItems(body.items);
  // No choice = a page cached from before it existed: keep the order, ask by phone
  const delivery = ['class', 'ship'].includes(body.delivery) ? body.delivery : '';
  const address = delivery === 'class' ? '' : text(body.address, 300);
  if (delivery === 'ship' && !address) throw bad('Vui lòng điền địa chỉ nhận sách');
  const order = await BookOrder.create({
    code: 'S' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    userId, name, phone, delivery, address, note: text(body.note, 500),
    items, total: items.reduce((sum, i) => sum + i.price * i.qty, 0),
  });
  // The order is saved: a mail problem must not fail it (it shows in admin).
  notify(order).catch((err) => console.error('[BookOrder] Mail error:', err.message));
  return order;
}

async function notify(order) {
  if (!config.email.resendApiKey) return;
  const { Resend } = require('resend');
  const row = (k, v) => `<p style="margin:6px 0"><b>${k}:</b> ${escapeHtml(v)}</p>`;
  await new Resend(config.email.resendApiKey).emails.send({
    from: 'EnglishWithDan <onboarding@resend.dev>',
    to: 'tranhaforwork@gmail.com',
    subject: `[Đặt sách ${order.code}] ${order.name} – ${vnd(order.total)}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px">
      <h2>Đơn đặt sách ${order.code}</h2>
      ${row('Họ tên', order.name)}${row('Điện thoại', order.phone)}${row('Nhận sách', order.delivery === 'class' ? 'Tại lớp' : `Giao tới: ${order.address || '(chưa ghi)'}`)}${row('Ghi chú', order.note || '–')}
      <ul>${order.items.map((i) => `<li>${escapeHtml(i.title)} × ${i.qty} = ${vnd(i.price * i.qty)}</li>`).join('')}</ul>
      <p><b>Tổng tiền sách: ${vnd(order.total)}</b></p></div>`,
  });
}

async function listOrders({ status, page } = {}) {
  const filter = STATUSES.includes(status) ? { status } : {};
  const limit = 30;
  const skip = (Math.max(1, parseInt(page, 10) || 1) - 1) * limit;
  const [items, total] = await Promise.all([
    BookOrder.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('userId', 'username firstName lastName').lean(),
    BookOrder.countDocuments(filter),
  ]);
  return { items, total };
}

async function setStatus(id, status, admin) {
  if (!STATUSES.includes(status)) throw bad('Trạng thái không hợp lệ');
  if (!/^[a-f0-9]{24}$/i.test(id)) throw bad('Không tìm thấy đơn', 404);
  const order = await BookOrder.findByIdAndUpdate(id, { $set: { status, handledBy: admin._id } }, { returnDocument: 'after' });
  if (!order) throw bad('Không tìm thấy đơn', 404);
  return order;
}

const countNew = () => BookOrder.countDocuments({ status: 'new' });

module.exports = { createOrder, listOrders, setStatus, countNew };
