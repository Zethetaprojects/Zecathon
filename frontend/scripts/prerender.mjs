// Runs after `vite build` (see package.json). Turns the public pages into real
// HTML so search engines, link previews and no-JavaScript visitors see content,
// and writes the crawler files. The app still takes over in the browser.
//
// Writes into dist/:
//   index.html, docs.html, rubrics.html, ...  prerendered public pages (src/seo/pages.ts)
//   shell.html     app shell for public hackathon pages (indexable; the page sets its own tags)
//   app.html       app shell for private pages (noindex)
//   404.html       page for unknown paths (served with HTTP 404 by nginx)
//   robots.txt, sitemap.xml, sitemap-pages.xml, llms.txt
// nginx (gcp/nginx-site-routes.conf) decides which file answers which path.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const ssrOut = join(root, 'dist-ssr');

await build({
  root,
  logLevel: 'warn',
  build: { ssr: 'src/entry-prerender.tsx', outDir: ssrOut, emptyOutDir: true, copyPublicDir: false },
});
const ssr = await import(pathToFileURL(join(ssrOut, 'entry-prerender.js')).href);
const { render, PUBLIC_PAGES, SITE_URL, OG_IMAGE, APP_TITLE, APP_DESCRIPTION, siteJsonLd } = ssr;

const template = readFileSync(join(dist, 'index.html'), 'utf8');
const HEAD = /<!-- seo:head[\s\S]*?<!-- \/seo:head -->/;
const BODY = /<!-- app-html -->[\s\S]*?<!-- \/app-html -->/;
if (!HEAD.test(template) || !BODY.test(template)) throw new Error('index.html is missing the seo:head or app-html markers');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const errors = [];

function head({ title, description, path, robots = 'index, follow', jsonLd = siteJsonLd() }) {
  const url = path ? `${SITE_URL}${path}` : null;
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="${robots}" />`,
    url && `<link rel="canonical" href="${url}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    url && `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${OG_IMAGE}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="Zeckathon by Zetheta" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${OG_IMAGE}" />`,
    // JSON in a <script>: escape "<" so text can never close the tag.
    `<script type="application/ld+json" id="ld-json">${jsonLd.replace(/</g, '\\u003c')}</script>`,
  ]
    .filter(Boolean)
    .join('\n    ');
}

function page(headHtml, bodyHtml) {
  return template.replace(HEAD, () => headHtml).replace(BODY, () => (bodyHtml === null ? template.match(BODY)[0] : bodyHtml));
}

function words(html) {
  return html.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').split(/\s+/).filter((w) => /[a-z]/i.test(w)).length;
}

// 1. Public pages, fully rendered.
for (const p of PUBLIC_PAGES) {
  const len = p.description.length;
  if (len < 150 || len > 160) errors.push(`${p.path}: description is ${len} characters (need 150-160)`);
  const html = render(p.path);
  if (!/<h1[\s>]/.test(html)) errors.push(`${p.path}: rendered page has no <h1>`);
  const n = words(html);
  if (p.path === '/' && n < 300) errors.push(`/: only ${n} words of text (need 300+)`);
  writeFileSync(join(dist, p.file), page(head({ title: p.title, description: p.description, path: p.path }), html));
  console.log(`prerendered ${p.path.padEnd(10)} -> ${p.file.padEnd(14)} ${n} words`);
}

// 2. App shells: the splash stays; the app renders the page in the browser.
const shellHead = { title: APP_TITLE, description: APP_DESCRIPTION };
writeFileSync(join(dist, 'shell.html'), page(head(shellHead), null));
writeFileSync(join(dist, 'app.html'), page(head({ ...shellHead, robots: 'noindex, nofollow' }), null));

// 3. Not found.
writeFileSync(
  join(dist, '404.html'),
  page(
    head({ title: 'Page not found | Zeckathon', description: 'This page does not exist on Zeckathon.', robots: 'noindex, follow' }),
    render('/__not-found__'),
  ),
);

// 4. Crawler files.
function lastmod(files) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI', '--', ...files], { cwd: root, encoding: 'utf8' }).trim();
    if (out) return out;
  } catch {
    /* not a git checkout: fall back to the build time */
  }
  return new Date().toISOString();
}

const pagesXml = PUBLIC_PAGES.map(
  (p) =>
    `  <url>\n    <loc>${SITE_URL}${p.path}</loc>\n    <lastmod>${lastmod(p.sources)}</lastmod>\n` +
    `    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority.toFixed(1)}</priority>\n  </url>`,
).join('\n');
writeFileSync(
  join(dist, 'sitemap-pages.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pagesXml}\n</urlset>\n`,
);
const now = new Date().toISOString();
writeFileSync(
  join(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `  <sitemap>\n    <loc>${SITE_URL}/sitemap-pages.xml</loc>\n    <lastmod>${now}</lastmod>\n  </sitemap>\n` +
    // Generated by the backend from the database (/api/seo/sitemap-hackathons.xml).
    `  <sitemap>\n    <loc>${SITE_URL}/sitemap-hackathons.xml</loc>\n  </sitemap>\n</sitemapindex>\n`,
);

// Private pages are not disallowed here on purpose: they answer with
// "X-Robots-Tag: noindex", which crawlers can only see if they may fetch them.
writeFileSync(
  join(dist, 'robots.txt'),
  `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /uploads/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
);

writeFileSync(
  join(dist, 'llms.txt'),
  `# Zeckathon\n\n` +
    `> Zeckathon is the online contest platform of Zetheta Algorithms Private Limited. It hosts hackathons, ideathons, ` +
    `datathons, pitch contests and other formats for tech and non-tech participants. Organisers publish problem statements, ` +
    `teams submit GitHub repositories or documents, ZeTheta WorkLens (an AI engine with a human in the loop) scores every ` +
    `submission against a published rubric, and judges review the results. Short assessment games can screen the first round.\n\n` +
    `Operated by Zetheta: https://www.zetheta.com\nContact: contactus@zetheta.com\n\n` +
    `## Pages\n\n` +
    PUBLIC_PAGES.map((p) => `- [${p.title.split(' | ')[0]}](${SITE_URL}${p.path}): ${p.summary}`).join('\n') +
    `\n\n## Hackathons\n\n` +
    `- Every hackathon has a public page at ${SITE_URL}/hackathons/<partner>/<number> or ${SITE_URL}/hackathons/<id>. ` +
    `The current list is in ${SITE_URL}/sitemap-hackathons.xml.\n\n` +
    `## For crawlers\n\n- Sitemap: ${SITE_URL}/sitemap.xml\n- robots.txt: ${SITE_URL}/robots.txt\n`,
);

rmSync(ssrOut, { recursive: true, force: true });
if (errors.length) {
  console.error(`\nprerender: ${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('prerender: wrote shell.html, app.html, 404.html, robots.txt, sitemap.xml, sitemap-pages.xml, llms.txt');
