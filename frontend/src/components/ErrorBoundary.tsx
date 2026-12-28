import { Component, ReactNode } from 'react';

/** "Failed to fetch dynamically imported module" and friends: the page's code is from an older deploy. */
export function isStaleChunk(error: unknown): boolean {
  const msg = String((error as Error)?.message ?? error ?? '');
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError/i.test(msg);
}

/** Reload the page, at most once a minute, so a real outage can't cause a reload loop. */
export function reloadOnce(): boolean {
  const key = 'zk-chunk-reload';
  const last = Number(sessionStorage.getItem(key) || 0);
  if (Date.now() - last < 60_000) return false;
  sessionStorage.setItem(key, String(Date.now()));
  window.location.reload();
  return true;
}

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
    // A new version was deployed while this page was open: reload once to pick it up.
    if (isStaleChunk(error) && reloadOnce()) return;
  }

  render() {
    if (this.state.hasError && isStaleChunk(this.state.error)) {
      return (
        <div className="min-h-[60vh] flex items-center justify-center p-8">
          <div className="glass-panel p-8 max-w-md text-center">
            <h2 className="font-pixel text-sm text-neon-cyan mb-3">ZECKATHON WAS UPDATED</h2>
            <p className="text-slate-300 text-sm mb-5">Loading the latest version…</p>
            <button type="button" className="neon-btn neon-btn-primary px-5 py-2" onClick={() => window.location.reload()}>Reload</button>
          </div>
        </div>
      );
    }
    if (this.state.hasError) {
      return (
        this.props.fallback || (
          <div className="min-h-screen flex items-center justify-center px-4">
            <div className="glass-panel max-w-lg w-full p-8 text-center">
              <h2 className="font-pixel text-lg text-neon-pink mb-4">SYSTEM FAILURE</h2>
              <p className="text-slate-300 mb-4 text-sm">
                Something crashed in the ZECKATHON interface. The error has been logged to the console.
              </p>
              {this.state.error && (
                <pre className="text-left text-xs text-slate-400 bg-black/30 rounded p-3 mb-6 overflow-auto max-h-40">
                  {this.state.error.toString()}
                </pre>
              )}
              <button
                onClick={() => window.location.reload()}
                className="px-6 py-3 rounded neon-btn neon-btn-cyan text-sm"
              >
                Reboot
              </button>
            </div>
          </div>
        )
      );
    }
    return this.props.children;
  }
}
