// Keeps <head> in step with the page when the app navigates without a reload.
// The first load already has the right tags from the prerendered HTML.
import { APP_DESCRIPTION, APP_TITLE, OG_IMAGE, SITE_URL, siteJsonLd } from './pages';

export interface HeadTags {
  title: string;
  description: string;
  /** Path such as /docs; omit for pages that should not declare one. */
  path?: string;
  image?: string;
  noindex?: boolean;
  /** Extra JSON-LD nodes (for example an Event) added to the site graph. */
  jsonLd?: object[];
}

function meta(attr: 'name' | 'property', key: string, value: string | null) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (value === null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = value;
}

export function setHead(tags: HeadTags) {
  const url = tags.path ? `${SITE_URL}${tags.path}` : null;
  document.title = tags.title;
  meta('name', 'description', tags.description);
  meta('name', 'robots', tags.noindex ? 'noindex, nofollow' : 'index, follow');
  meta('property', 'og:title', tags.title);
  meta('property', 'og:description', tags.description);
  meta('property', 'og:url', url);
  meta('property', 'og:image', tags.image ?? OG_IMAGE);
  meta('name', 'twitter:title', tags.title);
  meta('name', 'twitter:description', tags.description);
  meta('name', 'twitter:image', tags.image ?? OG_IMAGE);

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (url && !tags.noindex) {
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = url;
  } else {
    canonical?.remove();
  }

  let ld = document.getElementById('ld-json') as HTMLScriptElement | null;
  if (!ld) {
    ld = document.createElement('script');
    ld.type = 'application/ld+json';
    ld.id = 'ld-json';
    document.head.appendChild(ld);
  }
  ld.textContent = siteJsonLd(tags.jsonLd);
}

export const appHead = (): HeadTags => ({ title: APP_TITLE, description: APP_DESCRIPTION, noindex: true });
