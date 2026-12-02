// Shared by ReviewGradeModal (and its test) — kept out of the .jsx so the
// component file only exports components (react-refresh lint rule).

export const SCORE_LABELS = {
  taskAchievement: 'Task Achievement', coherence: 'Coherence & Cohesion', lexical: 'Lexical Resource', grammar: 'Grammar',
  fluency: 'Fluency & Coherence', vocabulary: 'Lexical Resource', pronunciation: 'Pronunciation',
};

// Pronunciation can't be judged from a transcript alone (no recording →
// the outside AI returns band null), so a speaking grade without it is the
// mean of the other three — same as the in-app grader.
const OPTIONAL = new Set(['pronunciation']);
const empty = (v) => v === '' || v == null;

// IELTS rounding of the criterion mean: .25 → up to .5, .75 → up to the
// next whole band. null until every required criterion has a band.
export function overallFromScores(scores, keys) {
  const need = keys.filter(k => !(OPTIONAL.has(k) && empty(scores[k])));
  const vals = need.map(k => scores[k]).filter(v => !empty(v)).map(Number);
  if (!need.length || vals.length !== need.length) return null;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 2) / 2;
}
