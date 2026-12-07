// Search for the Reading / Listening lists (Full đề + Bài lẻ): SearchMatch
// with its fallbacks — typos ("enviroment") and, when no card has every
// word, the cards with most of them. <SearchNote> (components) tells the
// student which one they are looking at (2026-12-07).
import SearchMatch from './searchMatch';

// → { items, mode: 'exact' | 'typo' | 'partial' | 'none' }
export function searchList(list, q, text) {
  if (!String(q || '').trim()) return { items: list, mode: 'exact' };
  return SearchMatch.search(list, q, text);
}

// Did the query match `text` (shows which passage/part made a card match)
export const hitIn = (text, q) => !!q && SearchMatch.search([text], q, null, { loose: false }).items.length > 0;
