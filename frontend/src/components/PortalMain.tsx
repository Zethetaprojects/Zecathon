import PageLayout from './PageLayout';

/** The signed-in page frame (judges' panel design) shared by every role's common pages. */
export default function PortalMain({
  kicker,
  title,
  sub,
  actions,
  className = '',
  children,
}: {
  kicker: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  actions?: React.ReactNode;
  /** Extra classes on <main>, e.g. "pp" for the participants' portal. */
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <PageLayout portal>
      <main className={`jx${className ? ` ${className}` : ''}`}>
        <div className="jx-w">
          {title && (
            <header className="jx-h px-hd">
              <div>
                <p className="jx-k">{kicker}</p>
                <h1>{title}</h1>
                {sub && <p className="jx-sub">{sub}</p>}
              </div>
              {actions && <div className="px-hda">{actions}</div>}
            </header>
          )}
          {children}
        </div>
      </main>
    </PageLayout>
  );
}

/** The kicker over each page title, by role. */
export function roleKicker(role?: string) {
  return (
    { superadmin: 'Superadmin', admin: 'Admin panel', organizer: "Organiser's desk", employer: 'Employer', judge: "Judges' panel" } as Record<string, string>
  )[role ?? ''] ?? 'Zeckathon';
}
