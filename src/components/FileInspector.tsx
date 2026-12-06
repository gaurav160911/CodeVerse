import { ArrowDownLeft, ArrowUpRight, Braces, FileCode2, Network, X } from 'lucide-react';
import type { RepositoryGraph } from '../types';
import { SourcePreview } from './SourcePreview';
import { impactOf } from '../intelligence';
interface Props {
  graph: RepositoryGraph;
  selected: string | null;
  focus: string | null;
  setSelected: (id: string | null) => void;
  setFocus: (id: string | null) => void;
  preview: { content: string; error: string; loading: boolean; stale?: boolean };
  jumpLine?: number | null;
  onRescan?: () => void;
}
export function FileInspector({
  graph,
  selected,
  focus,
  setSelected,
  setFocus,
  preview,
  jumpLine,
  onRescan,
}: Props) {
  const imports = graph.dependencies.filter((e) => e.source === selected);
  const importers = graph.dependencies.filter((e) => e.target === selected);
  const impact = selected ? impactOf(graph, selected) : null;
  const symbols = graph.symbols.filter((s) => s.file === selected);
  return (
    <section className="inspector" aria-label="File inspector">
      <div className="panel-title">
        <span>
          <Braces size={15} /> FILE INSPECTOR
        </span>
        {selected && (
          <button aria-label="Close file preview" onClick={() => setSelected(null)}>
            <X size={14} />
          </button>
        )}
      </div>
      {!selected ? (
        <div className="inspector-empty">
          <FileCode2 size={33} strokeWidth={1} />
          <h3>A closer look.</h3>
          <p>
            Select a file on the map or
            <br />
            in the explorer to see its source
            <br />
            and connections.
          </p>
        </div>
      ) : (
        <>
          <div className="file-heading">
            <span className="eyebrow">SOURCE FILE</span>
            <h3>{selected.split('/').pop()}</h3>
            <p>{selected}</p>
            <button
              className="secondary small"
              onClick={() => setFocus(focus === selected ? null : selected)}
            >
              {focus === selected ? 'Show full map' : 'Focus connections'}
              <Network size={13} />
            </button>
          </div>
          <div className="connection-summary">
            <span>
              <ArrowUpRight size={13} />
              {imports.length} imports
            </span>
            <span>
              <ArrowDownLeft size={13} />
              {importers.length} imported by
            </span>
          </div>
          <div className="connections">
            {imports.map((e) => (
              <div className="connection" key={e.specifier}>
                <ArrowUpRight size={12} />
                {e.target ? (
                  <button onClick={() => setSelected(e.target!)}>{e.target}</button>
                ) : (
                  <span>{e.specifier}</span>
                )}
                <small className={e.kind}>
                  {e.kind === 'external' ? 'package / alias' : e.kind}
                </small>
              </div>
            ))}
            {importers.map((e) => (
              <div className="connection" key={`${e.source}:${e.specifier}`}>
                <ArrowDownLeft size={12} />
                <button onClick={() => setSelected(e.source)}>{e.source}</button>
              </div>
            ))}
          </div>
          <div className="source-title">
            SOURCE PREVIEW <span>read-only</span>
          </div>
          {impact && (
            <details className="impact-panel">
              <summary>{impact.transitive.length} potentially affected files</summary>
              <p>
                Reverse static dependencies, including type-only imports. This does not predict
                runtime failures.
              </p>
              {impact.transitive.map((file) => (
                <button key={file} onClick={() => setSelected(file)}>
                  {file}
                  {impact.direct.includes(file) ? ' (direct)' : ''}
                </button>
              ))}
            </details>
          )}
          {symbols.length > 0 && (
            <details className="symbol-outline">
              <summary>
                {symbols.length} {symbols.length === 1 ? 'declaration' : 'declarations'} in this
                file
              </summary>
              <p>Symbol links are syntactic candidates.</p>
              {symbols.map((symbol) => (
                <button
                  key={symbol.id}
                  onClick={() =>
                    document
                      .querySelector(`[data-source-line="${symbol.line}"]`)
                      ?.scrollIntoView({ block: 'nearest' })
                  }
                >
                  {symbol.name}
                  <small>
                    {symbol.kind} L{symbol.line}
                  </small>
                </button>
              ))}
            </details>
          )}
          {preview.stale && (
            <div className="stale-preview" role="status">
              Source changed since this scan. Evidence lines may be stale.
              <button disabled={!onRescan} onClick={onRescan}>
                Rescan repository
              </button>
            </div>
          )}
          {preview.loading ? (
            <p role="status" className="preview-message">
              Loading source…
            </p>
          ) : preview.error ? (
            <p role="alert" className="preview-message">
              {preview.error}
            </p>
          ) : (
            <SourcePreview file={selected} content={preview.content} jumpLine={jumpLine} />
          )}
        </>
      )}
    </section>
  );
}
