import React from 'react';
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import '../../src/styles.css';
import { DependencyGraph } from '../../src/components/DependencyGraph';
import type { RepositoryGraph } from '../../src/types';

const fixture = new URLSearchParams(location.search).get('fixture') ?? '';
if (!/^(100|500|1000|2000|2001)-(1|8)$/.test(fixture)) throw Error('Invalid fixture');
const graph: RepositoryGraph = await fetch(`/tests/artifacts/benchmarks/${fixture}.json`).then(
  (r) => {
    if (!r.ok) throw Error('Run npm run benchmark first');
    return r.json();
  },
);
const options = { mode: 'files' as const, cyclesOnly: false, impact: false };
function Harness() {
  const [selected, select] = React.useState<string | null>(null);
  return (
    <div style={{ height: 900 }}>
      <output aria-label="Selection">{selected ?? 'none'}</output>
      <DependencyGraph
        graph={graph}
        query=""
        focus={null}
        selected={selected}
        onSelect={select}
        options={options}
        onDrill={() => {}}
      />
    </div>
  );
}
performance.mark('graph-render-start');
createRoot(document.getElementById('root')!).render(<Harness />);
