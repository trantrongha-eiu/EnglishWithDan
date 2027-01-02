import { useState } from 'react';
import { createPortal } from 'react-dom';
import { BOOKS, priceVnd } from './catalog';
import OrderDialog from './OrderDialog';
import './books.css';

// The printed Student's Books on sale: cover, price, what is inside, "Đặt mua".
// Home page (both sets) and the Writing / Speaking home screens (their own
// set + a link to the same book as an online course).
//   skill: 'Writing' | 'Speaking' | undefined (both)
//   courses: show "Học online" (signed-in app only)
const SKILLS = ['Writing', 'Speaking'];

function Book({ b, courses, onOrder }) {
  return (
    <li className={`bks-book bks-${b.id}`}>
      <img className="bks-cover" src={`/img/books/${b.id}.webp`} width="480" height="679" loading="lazy" decoding="async"
        alt={`Bìa sách IELTS ${b.skill} Quyển ${b.n}, Band ${b.band}`} />
      <div className="bks-info">
        <h4>Quyển {b.n} <span className="bks-band">Band {b.band}</span></h4>
        <p className="bks-goal">{b.goal}</p>
        <ul className="bks-points">{b.points.map((p) => <li key={p}>{p}</li>)}</ul>
        <div className="bks-buy">
          <p className="bks-price"><strong>{priceVnd(b.price)}</strong> <span>{b.pages} trang</span></p>
          <button type="button" className="bks-btn" onClick={() => onOrder({ [b.id]: 1 })}
            aria-label={`Đặt mua IELTS ${b.skill} Quyển ${b.n}, Band ${b.band}`}>Đặt mua</button>
        </div>
        {courses && <a className="bks-online" href={`/app/${b.id}`}>Học quyển này online</a>}
      </div>
    </li>
  );
}

export default function BookShelf({ skill, courses = false }) {
  const [order, setOrder] = useState(null); // { bookId: qty } the dialog opens with
  return (
    <div className={'bks' + (skill ? ' bks-one' : '')}>
      {SKILLS.filter((s) => !skill || s === skill).map((s) => {
        const set = BOOKS.filter((b) => b.skill === s);
        return (
          <section className="bks-set" key={s} aria-label={`Bộ sách IELTS ${s}`}>
            <div className="bks-head">
              <h3>{skill ? `Bộ sách IELTS ${s}` : `IELTS ${s}`}</h3>
              <button type="button" className="bks-all" onClick={() => setOrder(Object.fromEntries(set.map((b) => [b.id, 1])))}>
                Đặt cả 3 quyển · {priceVnd(set.reduce((sum, b) => sum + b.price, 0))}
              </button>
            </div>
            <ul className="bks-row">{set.map((b) => <Book key={b.id} b={b} courses={courses} onOrder={setOrder} />)}</ul>
          </section>
        );
      })}
      {order && createPortal(<OrderDialog initial={order} onClose={() => setOrder(null)} />, document.body)}
    </div>
  );
}
