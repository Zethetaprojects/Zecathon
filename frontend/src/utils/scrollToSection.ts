/**
 * Smooth-scroll to a home-page section, leaving room for the sticky nav
 * (same offsets as the mockup's site.js). Returns false if the section is not
 * on the current page.
 */
export function scrollToSection(id: string): boolean {
  const sec = document.getElementById(id);
  if (!sec) return false;
  const target = (sec.querySelector('.v2-half, .v2-head') as HTMLElement | null) || sec;
  const y = target.getBoundingClientRect().top + window.scrollY - 140;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: Math.max(0, y), behavior: reduce ? 'auto' : 'smooth' });
  return true;
}
