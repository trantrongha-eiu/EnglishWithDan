// "Kết quả gần đúng" note above a Reading / Listening list search
// (utils/listSearch.js searchList → mode).
export default function SearchNote({ mode, q }) {
  if (mode !== 'typo' && mode !== 'partial') return null;
  return (
    <div className="list-search-note" role="status"
      style={{ margin: '0 0 12px', padding: '8px 12px', borderRadius: 10, background: '#fff7e6', border: '1px solid #fcd9a0', color: '#8a5a00', fontSize: 13 }}>
      <i className="fas fa-lightbulb" style={{ marginRight: 6 }} />
      {mode === 'typo'
        ? <>Không có bài khớp đúng &quot;<strong>{q}</strong>&quot; — đang hiện bài có tên gần giống (có thể gõ sai chính tả).</>
        : <>Không có bài khớp hết các từ &quot;<strong>{q}</strong>&quot; — đang hiện bài khớp gần đúng nhất.</>}
    </div>
  );
}
