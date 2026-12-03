// "6+" / "7+" badge of the IELTS 6+ / IELTS 7+ notebooks (backend
// utils/levelVocabBooks.js) — sidebar, book header, "Học hôm nay" card,
// vocab home reminder. size: '' | 'lg'
export default function LevelBadge({ book, size = '' }) {
  return (
    <span className={`lvl-badge lvl-${book.levelBook}${size ? ` lvl-badge--${size}` : ''}`} aria-hidden="true">
      {book.levelBadge || ''}
    </span>
  );
}
