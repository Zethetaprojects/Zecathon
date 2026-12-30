// The consent declaration from the Zeckathon Data Consent Form (Zeckathon Legal Policies,
// 31 December 2026). Keys match backend/app/services/consent.py; change CONSENT_VERSION
// there and here together whenever the wording changes.
export const CONSENT_VERSION = '2026-12-31';
export const LEGAL_PUBLISHED = '31 December 2026';

export interface ConsentItem {
  key: string;
  required: boolean;
  text: string;
  /** Section of the consent form the item points to. */
  section?: number;
}

export const CONSENT_ITEMS: ConsentItem[] = [
  { key: 'policies', required: true, text: 'I have carefully read all the Terms, Privacy Policy, Refund Policy & Payment Terms on the website www.zeckathon.com and consent to all of them.' },
  { key: 'age', required: true, section: 7, text: 'I confirm that I am 18 years of age or older, and that the date of birth I have given is true.' },
  { key: 'processing', required: true, section: 1, text: 'I consent to the collection and processing of my personal data (identity, contact, educational, professional, game and assessment data) to receive Zeckathon’s services, including contests, skill assessments and certification.' },
  { key: 'ai', required: true, section: 3, text: 'I consent to the processing of my CV, submissions and related data by Large Language Models (LLMs) and AI services for CV parsing, content analysis, assessment, automated feedback, plagiarism detection and personalised recommendations.' },
  { key: 'profiling', required: true, section: 2, text: 'I consent to behavioural profiling and risk profiling of me through games and assessments.' },
  { key: 'results', required: true, section: 3, text: 'I consent to sharing my rubric-based results, including domain knowledge, risk profile, behavioural attribute, skill and prompt efficiency scores, with employers, colleges, schools, industry partners and others.' },
  { key: 'public', required: true, section: 3, text: 'I understand and consent that my personal data, including my profile, submissions, scores, behavioural and risk profiles and recordings, may be shared publicly and is treated as made publicly available by me.' },
  { key: 'transfer', required: true, section: 4, text: 'I consent to the transfer of my personal data to any country including countries outside my country of residence to any person whatsoever for any purposes including for commercial consideration. This does not include my password, government ID numbers or documents, or bank and payment details.' },
  { key: 'institution', required: true, section: 3, text: 'I consent to sharing my enrolment status, progress, assessment results and certificates with my affiliated educational or training institution(s) for academic credit, verification, reporting or assessment.' },
  { key: 'employers', required: true, section: 3, text: 'I consent to sharing my profile and CV with potential employers and project partners who are recruiting or seeking talent.' },
  { key: 'contest', required: true, section: 3, text: 'I consent to sharing my profile, submissions, scores and reports with the organiser, sponsors, knowledge partners and judges of each contest I join.' },
  { key: 'ip', required: true, text: 'I agree that my submissions, contest data and the intellectual property in them belong to Zetheta, as set out in the Terms, unless a third-party organiser’s Contest Rules say otherwise.' },
  { key: 'awards', required: true, section: 9, text: 'I understand and agree that Zetheta gives no guarantee that the awards in any contest run by a third-party organiser will be granted.' },
  { key: 'read', required: true, section: 6, text: 'I have read and understood this Consent Form. I understand that I can withdraw a consent by writing to contactus@zetheta.in, that withdrawing a required consent may close my account, and that withdrawal does not affect earlier processing.' },
  { key: 'marketing', required: false, text: 'I consent to receiving marketing communications, newsletters and promotional materials from Zetheta. (You can unsubscribe at any time.)' },
  { key: 'cookies', required: false, section: 1, text: 'I consent to the use of cookies and analytics tools to track my platform usage to improve services, personalise content and develop new features.' },
];

/** The "In short" panel at the top of the consent page. */
export const CONSENT_SUMMARY: [string, string][] = [
  ['What we take', 'Who you are, your education and CV, what you submit, how you play our games, and behavioural and risk profiles built from that.'],
  ['Who sees it', 'Anyone. Your data may be made public, or transferred or sold to any person in any country for any purpose.'],
  ['Who can join', 'Only people aged 18 or above.'],
  ['Changing your mind', 'Marketing and cookies are optional. You may withdraw any consent later; withdrawing a required one may close your account.'],
];
