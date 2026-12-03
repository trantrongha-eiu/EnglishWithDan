import Header, { LoginCta } from '../components/Header';
import Footer from '../components/Footer';
import { siteLinks, siteMobile } from '../lib/links';

// 404.html: Render serves it for any unknown address; clean-url-router.js in its
// head forwards the known clean paths first. No consult form here (as before).
export default function NotFound() {
  return (
    <>
      <Header links={siteLinks()} mobile={siteMobile(null, { consult: false })} cta={<LoginCta />} />

      <main className="notfound-wrap">
        <div className="notfound-code">Lỗi 404</div>
        <h1 className="notfound-title">Không tìm thấy trang này</h1>
        <p className="notfound-msg">
          Đường dẫn bạn vừa mở không tồn tại hoặc đã được thay đổi — có thể bài học/đề thi này đã bị xoá,
          hoặc liên kết đã hết hạn. Kiểm tra lại đường dẫn, hoặc quay về trang chủ để tiếp tục.
        </p>
        <div className="notfound-actions">
          <a href="/index.html" className="btn btn-primary"><i className="fas fa-house"></i> Về trang chủ</a>{' '}
          <a href="/dashboard.html" className="btn btn-outline"><i className="fas fa-layer-group"></i> Vào học ngay</a>
        </div>
      </main>

      <Footer variant="simple" />
    </>
  );
}
