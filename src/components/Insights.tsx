import { GitBranch, Layers, ScanLine, TriangleAlert } from 'lucide-react';
import type { RepositoryGraph } from '../types';
export function Insights({
  graph,
  onSelect,
}: {
  graph: RepositoryGraph;
  onSelect: (file: string) => void;
}) {
  const unresolved = graph.dependencies.filter((e) => e.kind === 'unresolved').length;
  return (
    <>
      <div className="intelligence-strip" aria-label="Architecture overview">
        <div>
          <Layers size={18} />
          <span>
            <b>
              {
                new Set(
                  graph.files.map((f) =>
                    f.id.includes('/') ? f.id.slice(0, f.id.lastIndexOf('/')) : '.',
                  ),
                ).size
              }
            </b>
            <small>directory clusters</small>
          </span>
        </div>
        <div className={graph.cycles.length ? 'warning-stat' : ''}>
          <GitBranch size={18} />
          <span>
            <b>{graph.cycles.length}</b>
            <small>circular groups</small>
          </span>
        </div>
        <div>
          <ScanLine size={18} />
          <span>
            <b>{graph.symbols.length}</b>
            <small>code declarations</small>
          </span>
        </div>
        <div className={unresolved ? 'warning-stat' : ''}>
          <TriangleAlert size={18} />
          <span>
            <b>{unresolved}</b>
            <small>unresolved imports</small>
          </span>
        </div>
      </div>
      {graph.cycles.length > 0 && (
        <details className="cycle-diagnostics">
          <summary>{graph.cycles.length} circular dependency groups detected</summary>
          <p>
            Each group contains mutually reachable files; it may contain several individual cycles.
          </p>
          {graph.cycles.map((c) => (
            <div className="cycle-members" key={c.id}>
              {c.files.map((file) => (
                <button key={file} onClick={() => onSelect(file)}>
                  {file}
                </button>
              ))}
            </div>
          ))}
        </details>
      )}
    </>
  );
}
