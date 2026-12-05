// One-off 2026-12-05: class mock "Assignment 04/12" was given Reading
// "Vol 4 - Test 9", whose Passage 3 (Temperament) is hidden as incomplete —
// /reading/start refused it and students were stuck after Listening.
// Swap the bundle (assignment item + open runs still on Reading) to
// "Vol 4 - Test 8", clear the strikes the stuck page caused, hide Test 9.
// Prints the before-values so it can be undone. Usage: node scripts/fixMockVol4Test9.js [--apply]
require('dotenv').config();
const mongoose = require('mongoose');
const APPLY = process.argv.includes('--apply');
const oid = (s) => new mongoose.Types.ObjectId(s);
const ASG = oid('6b12855835198af9420da679');
const BAD = oid('6adc457faa356a634e7e53b1');   // Vol 4 - Test 9
const GOOD = oid('6adc457faa356a634e7e53b0');  // Vol 4 - Test 8
(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const good = await db.collection('readingtests').findOne({ _id: GOOD });
  const nActive = await db.collection('passages').countDocuments({ _id: { $in: good.passageIds }, isActive: true });
  if (!good.isActive || nActive !== 3) throw new Error('replacement test not startable');
  const asg = await db.collection('assignments').findOne({ _id: ASG });
  const idx = asg.resources.findIndex(r => r.mockBundle && String(r.mockBundle.readingTestId) === String(BAD));
  console.log('assignment item', idx, asg.resources[idx] && asg.resources[idx].mockBundle.readingTestName);
  const runs = await db.collection('mocktestattempts').find({ assignmentId: ASG, status: 'in-progress', 'bundle.readingTestId': BAD }).toArray();
  for (const r of runs) console.log('run', String(r._id), r.progress, 'viol', r.proctor && r.proctor.violationCount, JSON.stringify(r.proctor && r.proctor.events));
  if (!APPLY) { console.log('dry run — pass --apply'); process.exit(0); }
  if (idx >= 0) {
    await db.collection('assignments').updateOne({ _id: ASG }, { $set: {
      [`resources.${idx}.mockBundle.readingTestId`]: GOOD, [`resources.${idx}.mockBundle.readingTestName`]: good.name } });
  }
  for (const r of runs) {
    const set = { 'bundle.readingTestId': GOOD, 'bundle.readingTestName': good.name };
    // Every strike so far was on the Reading page that could not open.
    if (r.progress === 'reading' && (r.proctor.events || []).every(e => e.skill === 'reading')) {
      Object.assign(set, { 'proctor.violationCount': 0, 'proctor.violated': false, 'proctor.events': [] });
    }
    await db.collection('mocktestattempts').updateOne({ _id: r._id }, { $set: set });
  }
  await db.collection('readingtests').updateOne({ _id: BAD }, { $set: { isActive: false } });
  console.log('applied');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
