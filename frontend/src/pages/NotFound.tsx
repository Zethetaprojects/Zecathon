import { Link } from 'react-router-dom';
import PageLayout from '../components/PageLayout';

// Shown for unknown paths. The server also answers them with HTTP 404 (gcp/nginx-site-routes.conf).
export default function NotFound() {
  return (
    <PageLayout site>
      <div className="pg-hero">
        <div className="v2-wrap">
          <div className="pg-crumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <b>Page not found</b>
          </div>
          <h1 className="pg-h1">Page not found</h1>
          <p className="pg-sub">This page doesn't exist or has moved. These are good places to start:</p>
          <div className="pg-line"></div>
          <div className="v2-btns" style={{ marginTop: 24 }}>
            <Link className="v2-bp" to="/">Home</Link>
            <Link className="v2-bs" to="/docs">How it works</Link>
            <Link className="v2-bs" to="/support">Support</Link>
          </div>
        </div>
      </div>
    </PageLayout>
  );
}
