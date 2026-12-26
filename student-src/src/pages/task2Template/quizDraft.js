// A guide quiz left halfway: its questions, the answers so far and the
// question on screen, kept on this device per account + type + section (the
// guide is the same for both levels). Dropped once the result is on the
// server, or when the guide / question bank changed since.
import { hashText, MAX_AGE, userId } from './runDraft';
import { BANK, PROMPTS } from './guideQuizBank';

const key = (typeId, section) => `tpl_gq:${userId()}:${typeId}:${section}`;
const signature = (typeId, section, g) => hashText(JSON.stringify([(BANK[typeId] || {})[section], PROMPTS, g]));

export function saveQuizDraft(typeId, section, g, { id, items, answers, i }) {
  try {
    localStorage.setItem(key(typeId, section), JSON.stringify({ id, items, answers, i, sig: signature(typeId, section, g), at: Date.now() }));
  } catch { /* full / private mode */ }
}

export function loadQuizDraft(typeId, section, g) {
  try {
    const d = JSON.parse(localStorage.getItem(key(typeId, section)) || 'null');
    if (!d || Date.now() - d.at > MAX_AGE || d.sig !== signature(typeId, section, g)) return null;
    if (!d.answers.length || !d.items[d.i] || d.answers.length < d.i || d.answers.length > d.i + 1) return null;
    return d;
  } catch { return null; }
}

// `id`: only that run's draft — a newer run started meanwhile is left alone
export function clearQuizDraft(typeId, section, id) {
  try {
    const k = key(typeId, section);
    if (id != null && (JSON.parse(localStorage.getItem(k) || 'null') || {}).id !== id) return;
    localStorage.removeItem(k);
  } catch { /* private mode */ }
}
