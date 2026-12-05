const userMessageService = require('../../../services/userMessageService');
const Message = require('../../../models/Message');
const { createStudent, createTeacher } = require('../../factories/userFactory');

describe('userMessageService.replyToMessage', () => {
  test('student can reply to a personal message addressed to them', async () => {
    const teacher = await createTeacher();
    const student = await createStudent();
    const original = await Message.create({
      fromId: teacher._id, fromName: teacher.username, toId: student._id,
      subject: 'Nhắc nhở', body: 'Em nhớ nộp bài Task 2 nhé', isBroadcast: false
    });

    const result = await userMessageService.replyToMessage(student._id, student.username, original._id, 'Dạ em nộp rồi ạ');

    expect(result.status).toBe('ok');
    expect(result.message.toId.toString()).toBe(teacher._id.toString());
    expect(result.message.fromId.toString()).toBe(student._id.toString());
    expect(result.message.parentId.toString()).toBe(original._id.toString());
    expect(result.message.subject).toBe('Re: Nhắc nhở');
    expect(result.message.body).toBe('Dạ em nộp rồi ạ');

    // Reply must be visible to the teacher via the "received" query pattern.
    const received = await Message.find({ toId: teacher._id });
    expect(received).toHaveLength(1);
    expect(received[0]._id.toString()).toBe(result.message._id.toString());
  });

  test('student can reply to a broadcast — reply routes back to the broadcaster', async () => {
    const teacher = await createTeacher();
    const student = await createStudent();
    const broadcast = await Message.create({
      fromId: teacher._id, fromName: teacher.username, toId: null,
      subject: 'Thông báo nghỉ lễ', body: 'Lớp nghỉ ngày mai', isBroadcast: true
    });

    const result = await userMessageService.replyToMessage(student._id, student.username, broadcast._id, 'Dạ em cảm ơn thầy');

    expect(result.status).toBe('ok');
    expect(result.message.toId.toString()).toBe(teacher._id.toString());
  });

  test('rejects a reply to a message not addressed to this student (not broadcast, different toId)', async () => {
    const teacher = await createTeacher();
    const student = await createStudent();
    const otherStudent = await createStudent();
    const original = await Message.create({
      fromId: teacher._id, fromName: teacher.username, toId: otherStudent._id,
      subject: 'Riêng tư', body: 'Chỉ dành cho bạn kia', isBroadcast: false
    });

    const result = await userMessageService.replyToMessage(student._id, student.username, original._id, 'Em muốn xem trộm');

    expect(result.status).toBe('forbidden');
    expect(await Message.countDocuments({ fromId: student._id })).toBe(0);
  });

  test('rejects an empty or whitespace-only reply', async () => {
    const teacher = await createTeacher();
    const student = await createStudent();
    const original = await Message.create({
      fromId: teacher._id, fromName: teacher.username, toId: student._id,
      body: 'Hi', isBroadcast: false
    });

    const result = await userMessageService.replyToMessage(student._id, student.username, original._id, '   ');
    expect(result.status).toBe('empty');
  });

  test('returns not_found for a non-existent message id', async () => {
    const student = await createStudent();
    const fakeId = new (require('mongoose').Types.ObjectId)();
    const result = await userMessageService.replyToMessage(student._id, student.username, fakeId, 'Xin chào');
    expect(result.status).toBe('not_found');
  });
});

// The standalone "Thông báo" bell (getRecentNotifications) was merged into
// "Hộp thư" — it was listMessages() page 1 with an identical filter. These
// checks moved onto listMessages(), which had no direct coverage before.
describe('userMessageService.listMessages', () => {
  test('includes personal messages addressed to the user and site-wide broadcasts', async () => {
    const teacher = await createTeacher();
    const student = await createStudent();
    await Message.create({ fromId: teacher._id, fromName: teacher.username, toId: student._id, body: 'Riêng', type: 'reminder' });
    await Message.create({ fromId: teacher._id, fromName: teacher.username, toId: null, isBroadcast: true, body: 'Thông báo chung', type: 'broadcast' });

    const { messages, total } = await userMessageService.listMessages(student._id, 1, 30);

    expect(messages).toHaveLength(2);
    expect(total).toBe(2);
    expect(messages.map(n => n.type).sort()).toEqual(['broadcast', 'reminder']);
  });

  test('excludes peer (student-to-student) chat messages', async () => {
    const studentA = await createStudent();
    const studentB = await createStudent();
    await Message.create({ fromId: studentB._id, fromName: studentB.username, toId: studentA._id, body: 'Chào bạn', isPeer: true });

    const { messages } = await userMessageService.listMessages(studentA._id, 1, 30);
    expect(messages).toHaveLength(0);
  });

  test('excludes a message this user has soft-deleted', async () => {
    const teacher = await createTeacher();
    const student = await createStudent();
    const msg = await Message.create({ fromId: teacher._id, fromName: teacher.username, toId: student._id, body: 'Xoá đi' });
    await Message.updateOne({ _id: msg._id }, { $addToSet: { deletedBy: student._id } });

    const { messages } = await userMessageService.listMessages(student._id, 1, 30);
    expect(messages).toHaveLength(0);
  });

  test('does not leak another student\'s personal message', async () => {
    const teacher = await createTeacher();
    const studentA = await createStudent();
    const studentB = await createStudent();
    await Message.create({ fromId: teacher._id, fromName: teacher.username, toId: studentB._id, body: 'Chỉ cho B' });

    const { messages } = await userMessageService.listMessages(studentA._id, 1, 30);
    expect(messages).toHaveLength(0);
  });

  test('paginates and sorts newest first', async () => {
    const teacher = await createTeacher();
    const student = await createStudent();
    for (let i = 0; i < 5; i++) {
      await Message.create({ fromId: teacher._id, fromName: teacher.username, toId: student._id, body: `msg${i}` });
    }

    const { messages, total } = await userMessageService.listMessages(student._id, 1, 3);
    expect(messages).toHaveLength(3);
    expect(total).toBe(5);
    expect(messages[0].createdAt.getTime()).toBeGreaterThanOrEqual(messages[2].createdAt.getTime());
  });

  test('a broadcast is read / claimed per student, and other students\' ids are not sent', async () => {
    const teacher = await createTeacher();
    const me = await createStudent();
    const other = await createStudent();
    await Message.create({
      fromId: teacher._id, fromName: teacher.username, toId: null, isBroadcast: true, body: 'Quà', giftHammers: 1,
      readBy: [other._id, me._id], claimedBy: [other._id], deletedBy: [],
    });

    const [m] = (await userMessageService.listMessages(me._id, 1, 30)).messages;
    expect(m.isRead).toBe(true);
    expect(m.giftClaimed).toBe(false);
    expect(m).not.toHaveProperty('readBy');
    expect(m).not.toHaveProperty('claimedBy');
    expect(m).not.toHaveProperty('deletedBy');
    expect(m).not.toHaveProperty('readByMe');

    const [o] = (await userMessageService.listMessages(String(other._id), 1, 30)).messages;
    expect(o.giftClaimed).toBe(true);
  });
});

describe('userMessageService.getBadgeCounts', () => {
  test('counts unread personal + peer + broadcast, and must-read on its own', async () => {
    const teacher = await createTeacher();
    const me = await createStudent();
    const peer = await createStudent();
    const base = { fromId: teacher._id, fromName: teacher.username };
    await Message.create([
      { ...base, toId: me._id, body: 'riêng, chưa đọc' },
      { ...base, toId: me._id, body: 'phải đọc', mustRead: true },
      { ...base, toId: me._id, body: 'đã đọc', mustRead: true, isRead: true },
      { ...base, toId: me._id, body: 'đã xoá', deletedBy: [me._id] },
      { fromId: peer._id, fromName: peer.username, toId: me._id, body: 'chat', isPeer: true },
      { ...base, toId: null, isBroadcast: true, body: 'chung, chưa đọc' },
      { ...base, toId: null, isBroadcast: true, body: 'chung, đã đọc', readBy: [me._id] },
      { ...base, toId: peer._id, body: 'của bạn khác' },
    ]);

    expect(await userMessageService.getBadgeCounts(me._id)).toEqual({ count: 4, mustReadCount: 1 });
    expect(await userMessageService.getUnreadCount(String(me._id))).toBe(4);
  });
});
