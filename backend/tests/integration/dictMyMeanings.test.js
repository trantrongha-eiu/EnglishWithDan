'use strict';

// "Nghĩa của bạn" (dictionary popup, 2026-12-18): a student's own meanings
// are kept per account so they follow the student to any device.

const request = require('supertest');
const app = require('../../app');
const { createPremiumStudent, signTokenFor } = require('../factories/userFactory');
const DictMyMeaning = require('../../models/DictMyMeaning');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const list = (u) => request(app).get('/api/dictionary/my-meanings').set(H(u));
const save = (u, body) => request(app).post('/api/dictionary/my-meanings').set(H(u)).send(body);

describe('GET/POST /api/dictionary/my-meanings', () => {
  test('needs a login', async () => {
    expect((await request(app).get('/api/dictionary/my-meanings')).status).toBe(401);
    expect((await request(app).post('/api/dictionary/my-meanings').send({ meanings: { as: 'như' } })).status).toBe(401);
  });

  test('saves, edits and deletes; words are normalised; per student', async () => {
    const a = await createPremiumStudent({});
    const b = await createPremiumStudent({});

    const r1 = await save(a, { meanings: { '  As ': '  như   là ', box: 'cái hộp' } });
    expect(r1.status).toBe(200);
    expect(r1.body).toMatchObject({ success: true, saved: 2, removed: 0 });
    expect((await list(a)).body.meanings).toEqual({ as: 'như là', box: 'cái hộp' });
    expect((await list(b)).body.meanings).toEqual({});

    // Edit one, delete the other with "".
    const r2 = await save(a, { meanings: { as: 'vì', box: '' } });
    expect(r2.body).toMatchObject({ saved: 1, removed: 1 });
    expect((await list(a)).body.meanings).toEqual({ as: 'vì' });
    expect(await DictMyMeaning.countDocuments({ userId: a._id })).toBe(1);
  });

  test('onlyIfMissing adds new words without overwriting or deleting', async () => {
    const a = await createPremiumStudent({});
    await save(a, { meanings: { as: 'vì' } });
    const r = await save(a, { meanings: { as: 'bằng', run: 'chạy', box: '' }, onlyIfMissing: true });
    expect(r.body).toMatchObject({ saved: 1, removed: 0 });
    expect((await list(a)).body.meanings).toEqual({ as: 'vì', run: 'chạy' });
  });

  test('rejects bad bodies and caps lengths', async () => {
    const a = await createPremiumStudent({});
    expect((await save(a, {})).status).toBe(400);
    expect((await save(a, { meanings: ['x'] })).status).toBe(400);
    const many = {};
    for (let i = 0; i < 501; i++) many[`w${i}`] = 'x';
    expect((await save(a, { meanings: many })).status).toBe(400);

    await save(a, { meanings: { ['x'.repeat(61)]: 'quá dài', ok: 'y'.repeat(200) } });
    const m = (await list(a)).body.meanings;
    expect(Object.keys(m)).toEqual(['ok']);
    expect(m.ok).toHaveLength(120);
  });
});
