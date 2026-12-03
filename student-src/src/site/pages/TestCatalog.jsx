import { Fragment } from 'react';
import Header, { ConsultButton, LoginCta } from '../components/Header';
import Footer from '../components/Footer';
import ConsultModal from '../components/ConsultModal';
import { siteLinks, siteMobile } from '../lib/links';
import { catalogFacts } from '../lib/testCatalog';

// /de-thi-ielts (de-thi-ielts.html): the public, indexable list of every full
// Reading / Listening test, so search engines see the bank behind the login.
// Data: data/test-catalog.json (backend/scripts/seo/buildTestCatalog.js);
// head tags: lib/testCatalogHead.js; styles: site/de-thi-ielts.html.

function Intro({ g }) {
  if (g.vol) {
    const parts = [g.reading.length && `${g.reading.length} đề Reading`, g.listening.length && `${g.listening.length} đề Listening`].filter(Boolean).join(' và ');
    return <p>Bộ đề <strong>IELTS Vol {g.vol}</strong> (Original Exams): {parts} thi thử trên máy, có giải thích đáp án tiếng Việt.</p>;
  }
  if (g.id === 'recent-actual-tests') {
    return <p><strong>IELTS Recent Actual Tests</strong> — đề sưu tầm từ các kỳ thi gần đây: {g.reading.length} đề Reading (Actual Mocktest) và {g.listening.length} đề Listening (Actual Test).</p>;
  }
  return <p><strong>{g.label}</strong>: {g.reading.length ? `${g.reading.length} đề Reading, ` : ''}{g.listening.length} đề Listening có transcript và giải thích.</p>;
}

function Tests({ g, label, tests }) {
  if (!tests.length) return null;
  return (
    <>
      <h3>{g.label} {label}</h3>
      <ul className="tc-list">
        {tests.map((t, i) => (
          <li className="tc-test" key={i}>
            <span className="tc-name">{t.name}</span>
            {t.items.length > 0 && <span className="tc-items">{t.items.join(' · ')}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

export default function TestCatalog() {
  const { list, maxVol, nR, nL, volRange, camRange, faq } = catalogFacts();
  return (
    <>
      <Header home="/" links={siteLinks(null, { deThi: true, clean: true })} mobile={siteMobile(null, { deThi: true, consult: false, clean: true })}
        cta={<><LoginCta href="/login" /><ConsultButton /></>} />

      <main className="tc-wrap">
        <h1>Đề thi IELTS {volRange} &amp; Recent Actual Tests – luyện Reading, Listening online</h1>
        <p className="tc-lead">Kho đề luyện thi IELTS trên máy của thầy Daniel Hà: trọn bộ <strong>đề IELTS {volRange}</strong> (Original Exams),{' '}
          <strong>IELTS Recent Actual Tests</strong> và <strong>{camRange}</strong>. Mỗi đề Reading, Listening được chấm điểm tự động, quy đổi
          band và có <strong>giải thích đáp án chi tiết bằng tiếng Việt</strong> — dịch nghĩa, vị trí thông tin, câu trích trong bài và phân tích.
          Listening có transcript chạy theo audio, chép chính tả và luyện điền từ.</p>
        <div className="tc-stats">
          <div className="tc-stat"><b>{nR}</b>đề Reading full</div>
          <div className="tc-stat"><b>{nL}</b>đề Listening full</div>
          <div className="tc-stat"><b>{maxVol}</b>bộ đề Vol</div>
        </div>
        <p><a className="btn btn-primary" href="/login"><i className="fas fa-play"></i> Bắt đầu luyện đề miễn phí</a></p>
        <nav className="tc-toc" aria-label="Danh sách bộ đề">
          {list.map((g) => <a key={g.id} href={'#' + g.id}>{g.label}</a>)}
        </nav>

        {list.map((g) => (
          <section className="tc-series" id={g.id} key={g.id}>
            <h2>{g.label}{g.vol ? ' – Reading & Listening' : ''}</h2>
            <Intro g={g} />
            <Tests g={g} label="Reading" tests={g.reading} />
            <Tests g={g} label="Listening" tests={g.listening} />
            <p className="tc-cta"><a className="btn btn-primary" href="/login"><i className="fas fa-play"></i> Luyện {g.label} ngay</a></p>
          </section>
        ))}

        <section className="tc-series tc-faq" id="hoi-dap">
          <h2>Câu hỏi thường gặp</h2>
          {faq.map(([q, a]) => (
            <Fragment key={q}>
              <h3>{q}</h3>
              <p>{a}</p>
            </Fragment>
          ))}
        </section>
      </main>

      <Footer variant="simple" />
      <ConsultModal />
    </>
  );
}
