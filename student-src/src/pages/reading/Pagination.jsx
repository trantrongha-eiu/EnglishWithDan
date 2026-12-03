// The old pages' pager (.pg-wrap): up to 5 numbers around the current page,
// first/last with "…", and "Trang x/y · n <unit>". pageCount: pages that
// aren't total/pageSize (Listening keeps a book's tests on one page).
export default function Pagination({ total, page, pageSize, pageCount, unit, onGo }) {
  const pages = pageCount ?? Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  let start = Math.max(1, page - 2);
  let end = Math.min(pages, page + 2);
  if (end - start < 4) {
    if (start === 1) end = Math.min(pages, 5);
    else start = Math.max(1, end - 4);
  }
  const nums = [];
  for (let i = start; i <= end; i++) nums.push(i);
  return (
    <div className="pg-wrap">
      <button className="pg-btn" onClick={() => onGo(page - 1)} disabled={page === 1}><i className="fas fa-chevron-left" /></button>
      {start > 1 && <button className="pg-btn" onClick={() => onGo(1)}>1</button>}
      {start > 2 && <span className="pg-ellipsis">…</span>}
      {nums.map((i) => (
        <button key={i} className={`pg-btn${i === page ? ' pg-active' : ''}`} onClick={() => onGo(i)}>{i}</button>
      ))}
      {end < pages - 1 && <span className="pg-ellipsis">…</span>}
      {end < pages && <button className="pg-btn" onClick={() => onGo(pages)}>{pages}</button>}
      <button className="pg-btn" onClick={() => onGo(page + 1)} disabled={page === pages}><i className="fas fa-chevron-right" /></button>
      <span className="pg-info">Trang {page}/{pages} · {total} {unit}</span>
    </div>
  );
}
