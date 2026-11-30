# Search engines, link previews and crawler files

The canonical address is **https://www.zeckathon.com**. nginx 301-redirects `http://` and the bare domain there, except `/api/` and `/uploads/` (webhooks, OAuth callbacks and stored links keep working on either host).

## How pages reach crawlers

`npm run build` runs `vite build` and then `frontend/scripts/prerender.mjs`, which renders the public pages with React on the server (`src/entry-prerender.tsx`) and writes real HTML into `dist/`. Browsers load the app as before; it replaces the static markup when it starts.

| Path | File | Indexed |
|---|---|---|
| `/`, `/docs`, `/rubrics`, `/register`, `/support`, `/terms`, `/privacy` | `index.html`, `docs.html`, ... (full content) | yes |
| `/hackathons/<id>`, `/hackathons/<partner>/<number>` | `shell.html`; the page sets its title, description, canonical and an `Event` in JSON-LD once loaded | yes |
| login, dashboard, profile, admin, reports, play, public leaderboards, other hackathon screens | `app.html` + `X-Robots-Tag: noindex, nofollow` | no |
| anything else | the file if it exists, else `404.html` with HTTP 404 | no |

Routing lives in `gcp/nginx-site-routes.conf`; `gcp/update-vm.sh` includes it into the live nginx site and reloads nginx on every update. **When you add a route to `frontend/src/App.tsx`, add it there too**, or it will answer 404 on a fresh load.

## Adding or changing a public page

Edit `frontend/src/seo/pages.ts`: path, output file, title, description (150-160 characters, the build fails otherwise), one-line summary for `llms.txt`, and the source file whose last commit sets `<lastmod>`. Add the path to the prerendered-pages regex in `gcp/nginx-site-routes.conf`.

## Crawler files

| File | Source |
|---|---|
| `/robots.txt` | written at build time. Only `/api/` and `/uploads/` are disallowed: private pages say `noindex` in a header, which crawlers can only read if they may fetch the page. |
| `/sitemap.xml` | sitemap index, written at build time |
| `/sitemap-pages.xml` | public pages, `<lastmod>` from git |
| `/sitemap-hackathons.xml` | backend (`/api/seo/sitemap-hackathons.xml`), every hackathon, `<lastmod>` from `updated_at` |
| `/llms.txt` | written at build time from `pages.ts` |

Link previews use `/og-image.png` (1200x630). Icons: `favicon.ico`, `favicon-32x32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` (regenerate from `zeckathon-emblem.png` if the emblem changes).

## Search Console and Bing

1. Google Search Console → Add property → **Domain** → `zeckathon.com`; add the TXT record in Cloudflare DNS; Verify.
2. Sitemaps → submit `https://www.zeckathon.com/sitemap.xml`.
3. URL inspection → `https://www.zeckathon.com/` → Test live URL (check the rendered HTML) → Request indexing.
4. Bing Webmaster Tools → Import from Google Search Console (reuses the verification and sitemap).
