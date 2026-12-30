import { Fragment, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import PageLayout from './PageLayout';
import legal from '../content/legal.json';
import { LEGAL_PUBLISHED } from '../content/consentItems';

// The Zeckathon Legal Policies (31 December 2026), rendered from content/legal.json, which is
// generated from the policy document: Terms, Privacy Policy, Data Consent Form, Refund Policy
// and Payment Terms. Each has Part A (Zeckathon clauses) and Part B (Zetheta general clauses).

export type LegalKey = 'terms' | 'privacy' | 'consent' | 'refund' | 'payment';
type TextBlock = { t: 'h2' | 'h3' | 'p' | 'li'; x: string };
type Block = TextBlock | { t: 'table'; rows: string[][] };
const DOCS = legal as unknown as Record<LegalKey, { title: string; blocks: Block[] }>;

export const LEGAL_LINKS: { key: LegalKey; to: string; label: string }[] = [
  { key: 'terms', to: '/terms', label: 'Terms' },
  { key: 'privacy', to: '/privacy', label: 'Privacy Policy' },
  { key: 'consent', to: '/consent', label: 'Data Consent' },
  { key: 'refund', to: '/refund-policy', label: 'Refund Policy' },
  { key: 'payment', to: '/payment-terms', label: 'Payment Terms' },
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
/** Anchor of a numbered section ("3. Third-Party Data Sharing" → its id) in a document. */
export function sectionId(doc: LegalKey, n: number) {
  const h = DOCS[doc].blocks.find((b) => b.t === 'h2' && b.x.startsWith(`${n}. `));
  return h && h.t === 'h2' ? slug(h.x) : 'intro';
}
const isPart = (s: string) => /^Part [AB]:/.test(s);

/** Emails and web addresses become links; everything else stays text. */
function linkify(text: string): ReactNode {
  const re = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)|((?:https?:\/\/|www\.)[^\s,;)]+[^\s,;).:])/g;
  const out: ReactNode[] = [];
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const v = m[0];
    const href = m[1] ? `mailto:${v}` : v.startsWith('http') ? v : `https://${v}`;
    out.push(<a key={m.index} href={href} target={m[1] ? undefined : '_blank'} rel="noreferrer">{v}</a>);
    last = m.index + v.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length === 1 ? out[0] : out;
}

interface Section { id: string; head?: TextBlock; part: boolean; blocks: Block[] }

function sections(blocks: Block[]): Section[] {
  const out: Section[] = [{ id: 'intro', part: false, blocks: [] }];
  const used = new Set<string>();
  for (const b of blocks) {
    if (b.t === 'h2') {
      let id = slug(b.x) || 'section';
      while (used.has(id)) id += '-2';
      used.add(id);
      out.push({ id, head: b as TextBlock, part: isPart(b.x), blocks: [] });
    } else out[out.length - 1].blocks.push(b);
  }
  return out.filter((s) => s.head || s.blocks.length);
}

function Heading({ text }: { text: string }) {
  const m = text.match(/^(\d+)\.\s+(.*)$/);
  return m ? <h2><em>{m[1].padStart(2, '0')}</em>{m[2]}</h2> : <h2>{text}</h2>;
}

function Body({ blocks, prefix }: { blocks: Block[]; prefix: string }) {
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = (k: number) => {
    if (list.length) out.push(<ul key={`u${k}`}>{list.map((x, i) => <li key={i}>{linkify(x)}</li>)}</ul>);
    list = [];
  };
  blocks.forEach((b, i) => {
    if (b.t === 'li') { list.push(b.x); return; }
    flush(i);
    if (b.t === 'table') {
      const [head, ...rows] = b.rows;
      out.push(
        <div className="lg-tbl" key={i}><table>
          <thead><tr>{head.map((c, j) => <th key={j}>{c}</th>)}</tr></thead>
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{linkify(c)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
    } else if (b.t === 'h3') {
      out.push(<h3 key={i} id={`${prefix}-${slug(b.x)}`}>{b.x}</h3>);
    } else if (/^In short:/.test(b.x)) {
      out.push(<p key={i} className="lg-short"><b>In short</b>{linkify(b.x.replace(/^In short:\s*(\w)/, (_m, c: string) => c.toUpperCase()))}</p>);
    } else {
      out.push(<p key={i}>{linkify(b.x)}</p>);
    }
  });
  flush(blocks.length);
  return <>{out}</>;
}

/** The document body (sections and contents list), without the page shell. */
export function LegalBody({ doc, before, after }: { doc: LegalKey; before?: ReactNode; after?: ReactNode }) {
  const secs = sections(DOCS[doc].blocks);
  // Contents: every section, plus the numbered clauses of Part A (1.1, 1.2 ...).
  const toc: { id: string; label: string; sub?: boolean }[] = [];
  let inPartA = false;
  for (const s of secs) {
    if (s.head) { toc.push({ id: s.id, label: s.head.x.replace(/^\d+\.\s+/, '') }); inPartA = s.head.x.startsWith('Part A'); }
    if (inPartA) for (const b of s.blocks) if (b.t === 'h3' && /^\d+\.\d+\s/.test(b.x)) toc.push({ id: `${s.id}-${slug(b.x)}`, label: b.x, sub: true });
  }
  return (
    <div className="lg-grid">
      <nav className="pg-glass lg-toc lg-toc2" aria-label="Contents">
        <b>Contents</b>
        <ol>{toc.map((t) => <li key={t.id} className={t.sub ? 'sub' : undefined}><a href={`#${t.id}`}>{t.label}</a></li>)}</ol>
        <div className="lg-other">
          {LEGAL_LINKS.filter((l) => l.key !== doc).map((l) => <Link key={l.key} to={l.to}>{l.label}</Link>)}
        </div>
      </nav>
      <article className="pg-glass lg-doc">
        <div className="lg-meta"><span>Published: {LEGAL_PUBLISHED}</span><span>Operated by Zetheta Algorithms Private Limited</span><span>Applies worldwide</span></div>
        {before}
        {secs.map((s) => (
          <Fragment key={s.id}>
            {s.part && s.head ? (
              <div className="lg-part" id={s.id}><h2>{s.head.x}</h2>{s.blocks.length > 0 && <Body blocks={s.blocks} prefix={s.id} />}</div>
            ) : (
              <section className="lg-sec" id={s.id}>{s.head && <Heading text={s.head.x} />}<Body blocks={s.blocks} prefix={s.id} /></section>
            )}
          </Fragment>
        ))}
        {after}
      </article>
    </div>
  );
}

export default function LegalPage({ doc, title, sub, before, after }: { doc: LegalKey; title: string; sub: string; before?: ReactNode; after?: ReactNode }) {
  return (
    <PageLayout site>
      <div className="pg-hero"><div className="v2-wrap">
        <div className="pg-crumb"><Link to="/">Home</Link><span>/</span><b>{title}</b></div>
        <h1 className="pg-h1">{title}</h1><p className="pg-sub">{sub}</p><div className="pg-line"></div>
      </div></div>
      <div className="pg-main"><div className="v2-wrap">
        <LegalBody doc={doc} before={before} after={after} />
      </div></div>
    </PageLayout>
  );
}
