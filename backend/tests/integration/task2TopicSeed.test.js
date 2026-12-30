// scripts/seedTask2Exercises.js runs on every server start: it must add
// missing topics without touching the ones already in the DB.
const Task2Topic = require('../../models/Task2Topic');
const { runSeed, topics } = require('../../scripts/seedTask2Exercises');

describe('Task 2 weekly topics — startup seed', () => {
  beforeAll(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterAll(() => console.log.mockRestore());

  test('a restart keeps edited topics, moved topics and retired questions; adds back a missing one', async () => {
    await runSeed();
    expect(await Task2Topic.countDocuments()).toBe(topics.length);

    const [edited, moved, gone] = await Task2Topic.find().sort({ week: 1, orderIndex: 1 }).limit(3);
    edited.promptVi = 'Đề đã dịch';
    edited.questions[0].isActive = false;
    edited.questions.push({ questionId: 'x_d01', level: 'intermediate', type: 'translation', questionText: 'MỞ BÀI', correctAnswer: 'A.' });
    await edited.save();
    moved.orderIndex = 99;
    await moved.save();
    await Task2Topic.deleteOne({ _id: gone._id });

    await runSeed();
    expect(await Task2Topic.countDocuments()).toBe(topics.length);
    const after = await Task2Topic.findById(edited._id).lean();
    expect(after.promptVi).toBe('Đề đã dịch');
    expect(after.questions[0].isActive).toBe(false);
    expect(after.questions.at(-1).questionId).toBe('x_d01');
    expect(await Task2Topic.countDocuments({ prompt: moved.prompt })).toBe(1);
    expect(await Task2Topic.countDocuments({ prompt: gone.prompt })).toBe(1);
  });
});
