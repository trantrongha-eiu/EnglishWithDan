// Book orders — routes/books.js, routes/admin/bookOrders.js
const request = require('supertest');
const app = require('../../app');
const { createStudent, createAdmin, signTokenFor } = require('../factories/userFactory');
const BookOrder = require('../../models/BookOrder');
const BOOKS = require('../../constants/studentBooks.json');

const bearer = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const buyer = { name: 'Nguyễn Văn A', phone: '0912 345 678' };
const order = (body, headers = {}) => request(app).post('/api/books/orders').set(headers).send({ ...buyer, ...body });

test('prices: 110k a book, 130k for Band 6–7', () => {
  expect(BOOKS.map((b) => [b.id, b.price])).toEqual([
    ['writing-1', 110000], ['writing-2', 110000], ['writing-3', 130000],
    ['speaking-1', 110000], ['speaking-2', 110000], ['speaking-3', 130000],
  ]);
});

test('a visitor orders: the server prices it, a price from the client is ignored', async () => {
  const res = await order({ address: 'Bình Dương', items: [{ id: 'speaking-3', qty: 2, price: 1 }, { id: 'writing-1', qty: 1 }] });
  expect(res.status).toBe(201);
  expect(res.body.total).toBe(370000);
  const saved = await BookOrder.findOne({ code: res.body.code }).lean();
  expect(saved).toMatchObject({ name: 'Nguyễn Văn A', address: 'Bình Dương', status: 'new', userId: null, total: 370000 });
  expect(saved.items.map((i) => [i.bookId, i.qty])).toEqual([['writing-1', 1], ['speaking-3', 2]]);
});

test('pick up in class needs no address, shipping does', async () => {
  const items = [{ id: 'writing-1', qty: 1 }];
  const inClass = await order({ delivery: 'class', address: 'bỏ qua', items });
  expect(inClass.status).toBe(201);
  expect(await BookOrder.findOne({ code: inClass.body.code }).lean()).toMatchObject({ delivery: 'class', address: '' });
  expect((await order({ delivery: 'ship', address: ' ', items })).status).toBe(400);
  const shipped = await order({ delivery: 'ship', address: 'Dĩ An', items });
  expect(await BookOrder.findOne({ code: shipped.body.code }).lean()).toMatchObject({ delivery: 'ship', address: 'Dĩ An' });
});

test('bad orders are refused, a bot gets a fake success', async () => {
  for (const body of [{ items: [] }, { items: [{ id: 'nope', qty: 1 }] }, { items: [{ id: 'writing-1', qty: -1 }] }, { phone: '12', items: [{ id: 'writing-1', qty: 1 }] }]) {
    expect((await order(body)).status).toBe(400);
  }
  expect((await order({ hp_check: 'x', items: [{ id: 'writing-1', qty: 1 }] })).body.success).toBe(true);
  expect(await BookOrder.countDocuments()).toBe(0);
});

test('admin sees the order with its student, moves it on; students cannot', async () => {
  const student = await createStudent();
  const admin = await createAdmin();
  expect((await order({ items: [{ id: 'writing-2', qty: 1 }] }, bearer(student))).status).toBe(201);
  expect((await request(app).get('/api/admin/book-orders').set(bearer(student))).status).toBe(403);
  const list = await request(app).get('/api/admin/book-orders?status=new').set(bearer(admin));
  expect(list.body.total).toBe(1);
  expect(list.body.items[0].userId.username).toBe(student.username);
  expect((await request(app).get('/api/admin/sidebar-badges').set(bearer(admin))).body.newBookOrders).toBe(1);
  const put = (status) => request(app).put(`/api/admin/book-orders/${list.body.items[0]._id}`).set(bearer(admin)).send({ status });
  expect((await put('bogus')).status).toBe(400);
  expect((await put('confirmed')).body.order.status).toBe('confirmed');
  expect((await request(app).get('/api/admin/sidebar-badges').set(bearer(admin))).body.newBookOrders).toBe(0);
});
