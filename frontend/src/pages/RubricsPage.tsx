import { Link } from 'react-router-dom';
import PageLayout from '../components/PageLayout';
import { sx } from '../utils/sx';

type Category = { name: string; max: number; desc: string; color: string };

// Default categories, kept in step with what the scorer actually uses:
// backend/app/services/scoring/constants.py (TECH_CATEGORIES / NON_TECH_CATEGORIES).
const TECH: Category[] = [
  { name: 'Problem Understanding', max: 150, color: '#ffd21f', desc: 'Does the code address the problem statement and use the right domain logic?' },
  { name: 'Implementation Completeness', max: 200, color: '#34e3b5', desc: 'Are required features implemented and working?' },
  { name: 'Code Quality & Architecture', max: 150, color: '#d59bff', desc: 'Clean structure, separation of concerns, and maintainability.' },
  { name: 'Innovation & Creativity', max: 150, color: '#6fd3f5', desc: 'Original features, creative solutions, and standout ideas.' },
  { name: 'Technical Feasibility', max: 100, color: '#ff9a3d', desc: 'Can the project realistically run and scale?' },
  { name: 'Documentation', max: 100, color: '#ff7ab8', desc: 'README, setup instructions, comments, and API docs.' },
  { name: 'Commit Authenticity / Effort', max: 100, color: '#9be15d', desc: 'Commit history showing genuine work over time.' },
  { name: 'Presentation / Demo', max: 50, color: '#a3a7d0', desc: 'Screenshots, demo links, and UI polish.' },
];

const NON_TECH: Category[] = [
  { name: 'Problem-Specific Grounding', max: 150, color: '#ffd21f', desc: 'Engagement with the specific problem context and friction.' },
  { name: 'Solution Effectiveness', max: 200, color: '#34e3b5', desc: 'Does the proposal actually solve the problem?' },
  { name: 'Research & Evidence', max: 150, color: '#d59bff', desc: 'Real, checkable research, evidence and data behind the claims.' },
  { name: 'Feasibility & Practicality', max: 150, color: '#6fd3f5', desc: 'Realistic implementation plan for the context.' },
  { name: 'Communication & Clarity', max: 100, color: '#ff9a3d', desc: 'Clear structure and clear thinking, not just polished prose.' },
  { name: 'Innovation & Creativity', max: 150, color: '#ff7ab8', desc: 'Original ideas, framing, and insights.' },
  { name: 'Presentation Quality', max: 100, color: '#9be15d', desc: 'How well the document or deck presents the work.' },
];

function Panel({ title, color, icon, cats }: { title: string; color: string; icon: React.ReactNode; cats: Category[] }) {
  const total = cats.reduce((sum, c) => sum + c.max, 0);
  return (
    <section className="pg-glass rb-panel" style={sx(`--c:${color}`)}>
      <div className="rb-ph">
        <h2>
          <span>{icon}</span>
          {title}
        </h2>
        <span className="rb-pts">{total} points</span>
      </div>
      <div className="rb-stack" aria-hidden="true">
        {cats.map((c) => (
          <i key={c.name} style={{ flex: c.max, background: c.color }}></i>
        ))}
      </div>
      <ul className="rb-list">
        {cats.map((c) => (
          <li key={c.name} className="rb-it">
            <h3>
              <i style={{ background: c.color, boxShadow: `0 0 8px ${c.color}` }}></i>
              {c.name}
            </h3>
            <p>{c.desc}</p>
            <b>
              {c.max}
              <small>points</small>
            </b>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function RubricsPage() {
  return (
    <PageLayout site>
      <div className="pg-hero">
        <div className="v2-wrap">
          <div className="pg-crumb">
            <Link to="/">Home</Link>
            <span>/</span>
            <b>Evaluator rubrics</b>
          </div>
          <h1 className="pg-h1">Evaluator rubrics</h1>
          <p className="pg-sub">These are the default categories. Organisers can override them when creating a hackathon.</p>
          <div className="pg-line"></div>
        </div>
      </div>
      <div className="pg-main">
        <div className="v2-wrap">
          <div className="rb-tabs">
            <Panel
              title="Tech projects"
              color="#6fd3f5"
              cats={TECH}
              icon={
                <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 6l-6 6 6 6M16 6l6 6-6 6" />
                </svg>
              }
            />
            <Panel
              title="Non-tech projects"
              color="#ff9a3d"
              cats={NON_TECH}
              icon={
                <svg className="pg-ic" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 2h9l5 5v15H6z" />
                  <path d="M14 2v6h6M9 13h8M9 17h8" />
                </svg>
              }
            />
          </div>
          <section className="pg-glass rb-bands">
            <div className="rb-bh">
              <h2>Verdict bands</h2>
            </div>
            <div className="rb-scale">
              <div className="rb-band" style={sx('--c:#ff5c8a')}>
                <b>Needs Work</b>
                <span>0-499</span>
              </div>
              <div className="rb-band" style={sx('--c:#ff9a3d')}>
                <b>Satisfactory</b>
                <span>500-699</span>
              </div>
              <div className="rb-band" style={sx('--c:#34e3b5')}>
                <b>Excellent</b>
                <span>700-849</span>
              </div>
              <div className="rb-band" style={sx('--c:#ffd21f')}>
                <b>Outstanding</b>
                <span>850-1000</span>
              </div>
            </div>
            <div className="rb-ticks" aria-hidden="true">
              <span style={{ left: 0 }}>0</span>
              <span style={{ left: '50%' }}>500</span>
              <span style={{ left: '70%' }}>700</span>
              <span style={{ left: '85%' }}>850</span>
              <span style={{ left: '100%' }}>1000</span>
            </div>
          </section>
        </div>
      </div>
    </PageLayout>
  );
}
