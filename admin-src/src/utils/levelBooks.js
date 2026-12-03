// The 3 IELTS level vocab books (backend utils/levelVocabBooks.js). A class
// picks the one its students must study in the daily vocab session
// (ClassGroup.vocabLevelKey); '' = the class asks for none.
export const LEVEL_BOOK_OPTIONS = [
  { key: '', label: 'Không bắt buộc', name: '' },
  { key: 'ielts4', label: '🌱 IELTS 0–4.0', name: 'IELTS 0–4.0' },
  { key: 'ielts6', label: '🎯 IELTS 4–6+', name: 'IELTS 4–6+' },
  { key: 'ielts7', label: '🏆 IELTS 6–7+', name: 'IELTS 6–7+' },
];

const find = (key) => LEVEL_BOOK_OPTIONS.find((o) => o.key === (key || ''));
export const levelBookLabel = (key) => find(key)?.label || key;
export const levelBookName = (key) => find(key)?.name || key;
