// Search-engine metadata for every public page. One source for:
//  - the static HTML written at build time (scripts/prerender.mjs),
//  - the head tags the app sets when you navigate between pages (RouteHead),
//  - sitemap-pages.xml, robots.txt and llms.txt.
// Keep each description 150-160 characters; the build fails otherwise.

export const SITE_URL = 'https://www.zeckathon.com';
export const OG_IMAGE = `${SITE_URL}/og-image.png`;

export const ORGANIZATION = {
  '@type': 'Organization',
  '@id': `${SITE_URL}/#org`,
  name: 'Zetheta Algorithms Private Limited',
  url: 'https://www.zetheta.com',
  logo: `${SITE_URL}/zeckathon-emblem.png`,
  email: 'contactus@zetheta.com',
};

export const WEBSITE = {
  '@type': 'WebSite',
  '@id': `${SITE_URL}/#website`,
  name: 'Zeckathon',
  alternateName: 'Zeckathon by Zetheta',
  url: `${SITE_URL}/`,
  publisher: { '@id': `${SITE_URL}/#org` },
};

export interface PageSeo {
  path: string;
  /** File name in dist/ that holds the prerendered page. */
  file: string;
  title: string;
  description: string;
  /** One line for llms.txt. */
  summary: string;
  changefreq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  priority: number;
  /** Source files whose last git commit gives the page's <lastmod>. */
  sources: string[];
}

export const PUBLIC_PAGES: PageSeo[] = [
  {
    path: '/',
    file: 'index.html',
    title: 'Zeckathon | Hackathon Platform for Tech and Non-Tech Builders',
    description:
      'Zeckathon by Zetheta hosts online hackathons, ideathons, datathons and pitch contests for tech and non-tech builders, with AI-assisted, judge-reviewed scoring.',
    summary: 'Home: contest formats, open and past contests, Zetheta awards, ZeTheta WorkLens evaluation and assessment games.',
    changefreq: 'weekly',
    priority: 1.0,
    sources: ['src/pages/LandingPage.tsx'],
  },
  {
    path: '/docs',
    file: 'docs.html',
    title: 'How Zeckathon Works | Guide for Organisers, Teams and Judges',
    description:
      'How Zeckathon works: organisers post problem statements, teams submit GitHub repos or documents, AI scores each project and judges review it before results.',
    summary: 'How it works for organisers, participants and judges, including submissions and live leaderboards.',
    changefreq: 'monthly',
    priority: 0.8,
    sources: ['src/pages/DocsPage.tsx'],
  },
  {
    path: '/rubrics',
    file: 'rubrics.html',
    title: 'Evaluator Rubrics | Zeckathon Scoring for Tech and Non-Tech',
    description:
      "Zeckathon's default 1000-point rubrics for tech and non-tech projects: problem understanding, implementation, code quality, research, feasibility and more.",
    summary: 'The default 1000-point scoring rubrics for tech and non-tech projects, and the verdict bands.',
    changefreq: 'monthly',
    priority: 0.7,
    sources: ['src/pages/RubricsPage.tsx'],
  },
  {
    path: '/register',
    file: 'register.html',
    title: 'Create Your Account | Join Hackathons on Zeckathon',
    description:
      'Sign up free with your ZeTheta account to join hackathons, ideathons and other online contests on Zeckathon, form a team, submit your project and follow scores.',
    summary: 'Sign up with ZeTheta: one account for Zeckathon, ZeTheta and its assessment games.',
    changefreq: 'monthly',
    priority: 0.6,
    sources: ['src/pages/Register.tsx'],
  },
  {
    path: '/support',
    file: 'support.html',
    title: 'Support | Zeckathon Help for Organisers and Participants',
    description:
      'Get help with Zeckathon: email contactus@zetheta.com, read answers on hosting a hackathon, file types for non-tech teams and scoring, or send us a message.',
    summary: 'Contact details, common questions and a message form.',
    changefreq: 'monthly',
    priority: 0.5,
    sources: ['src/pages/SupportPage.tsx'],
  },
  {
    path: '/terms',
    file: 'terms.html',
    title: 'Terms and Conditions | Zeckathon by Zetheta',
    description:
      'Zeckathon Terms and Conditions: eligibility at 18+, accounts, contest rules, ownership of submissions and IP, AI-assisted judging, prizes, conduct and disputes.',
    summary: 'Terms and Conditions for the platform and its contests.',
    changefreq: 'yearly',
    priority: 0.3,
    sources: ['src/pages/TermsPage.tsx', 'src/content/legal.json'],
  },
  {
    path: '/privacy',
    file: 'privacy.html',
    title: 'Privacy Policy | Zeckathon by Zetheta',
    description:
      "How Zetheta collects, uses, shares and protects personal data on Zeckathon under India's DPDP Act, the GDPR and other laws, and how you can use your rights.",
    summary: 'How personal data is collected, used, shared and protected.',
    changefreq: 'yearly',
    priority: 0.3,
    sources: ['src/pages/PrivacyPage.tsx', 'src/content/legal.json'],
  },
  {
    path: '/consent',
    file: 'consent.html',
    title: 'Consent for Personal Data | Zeckathon by Zetheta',
    description:
      'Zeckathon data consent form: what personal data is collected, who it is shared with, how long it is kept, your rights, and the consents you give or withhold.',
    summary: 'The data consent form participants agree to.',
    changefreq: 'yearly',
    priority: 0.3,
    sources: ['src/pages/ConsentPage.tsx', 'src/content/legal.json', 'src/content/consentItems.ts'],
  },
  {
    path: '/refund-policy',
    file: 'refund-policy.html',
    title: 'Refund Policy | Zeckathon by Zetheta',
    description:
      'Zeckathon Refund Policy: when contest fees are refunded in full, when they are not, how to claim within 15 days, and what applies to third-party organisers.',
    summary: 'When contest fees are refunded and how to claim.',
    changefreq: 'yearly',
    priority: 0.3,
    sources: ['src/pages/RefundPolicyPage.tsx', 'src/content/legal.json'],
  },
  {
    path: '/payment-terms',
    file: 'payment-terms.html',
    title: 'Payment Terms | Zeckathon by Zetheta',
    description:
      'Zeckathon Payment Terms: contest fees, payment gateways, taxes, failed and duplicate payments, and how Zetheta pays prizes to winners and their teams.',
    summary: 'Fees, gateways, taxes and prize payments.',
    changefreq: 'yearly',
    priority: 0.3,
    sources: ['src/pages/PaymentTermsPage.tsx', 'src/content/legal.json'],
  },
];

/** Generic head for app pages that have no entry above (dashboard, login, ...). */
export const APP_TITLE = 'Zeckathon | Hackathon Platform by Zetheta';
export const APP_DESCRIPTION = PUBLIC_PAGES[0].description;

export function pageFor(pathname: string): PageSeo | undefined {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PUBLIC_PAGES.find((p) => p.path === clean);
}

export function siteJsonLd(extra: object[] = []): string {
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': [ORGANIZATION, WEBSITE, ...extra] });
}
