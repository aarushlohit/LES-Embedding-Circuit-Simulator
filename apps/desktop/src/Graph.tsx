// T02: graph panels are isolated. A failure while loading the plotting library (e.g. T01) or rendering one panel
// shows an error inside that panel; the application shell, attribution and other panels keep working. Created by AarushLohit.
import { Component, Suspense, lazy, useState, type ReactNode, type ComponentType } from 'react';
import type { Props } from './GraphPanel.tsx';

const load = () => lazy(() => import('./GraphPanel.tsx').then((m) => ({ default: m.GraphPanel as ComponentType<Props> })));

class Boundary extends Component<{ title: string; onRetry: () => void; children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { error: String((e as Error)?.message ?? e).slice(0, 400) }; }
  componentDidCatch(e: unknown) { console.error('graph panel failed', e); }
  render() {
    if (this.state.error == null) return this.props.children;
    return (
      <section className="graph" aria-label={`Graph: ${this.props.title}`} data-graph-error="">
        <header><h4>{this.props.title}</h4></header>
        <p role="alert" className="note">This graph could not be displayed: {this.state.error}. No data is shown instead of possibly wrong data. Other panels are unaffected.</p>
        <button className="pill" onClick={() => { this.setState({ error: null }); this.props.onRetry(); }}>Retry</button>
      </section>
    );
  }
}

export function Graph(props: Props) {
  const [Lazy, setLazy] = useState(load);
  return (
    <Boundary title={props.title} onRetry={() => setLazy(load)}>
      <Suspense fallback={<section className="graph" aria-busy="true"><header><h4>{props.title}</h4></header><p className="note">Loading graph…</p></section>}>
        <Lazy {...props} />
      </Suspense>
    </Boundary>
  );
}
