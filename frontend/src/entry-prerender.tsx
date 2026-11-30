// Server entry used only at build time (scripts/prerender.mjs) to turn public
// pages into static HTML that search engines and no-JavaScript visitors can read.
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import App from './App';

export function render(url: string): string {
  return renderToString(
    <StaticRouter location={url}>
      <App />
    </StaticRouter>
  );
}

export { PUBLIC_PAGES, SITE_URL, OG_IMAGE, APP_TITLE, APP_DESCRIPTION, siteJsonLd } from './seo/pages';
