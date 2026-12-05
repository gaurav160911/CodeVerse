import { ArrowUpRight, FileCode2 } from 'lucide-react';
import type { ImpactAnalysis, ImpactRow } from '../impact';
import type { RepositoryGraph } from '../types';
import { DependencyGraph } from './DependencyGraph';
const view = { mode: 'files' as const, cyclesOnly: false, impact: false };
export function ImpactEvidence({
  graph,
  analysis,
  row,
  onOpen,
}: {
  graph: RepositoryGraph;
  analysis: ImpactAnalysis;
  row: ImpactRow | undefined;
  onOpen: (file: string, line?: number) => void;
}) {
  if (!row)
    return (
      <section className="evidence-empty">
        <FileCode2 size={32} />
        <h3>The reason, not just the count.</h3>
        <p>
          Select changed files to trace their static importers. Choose an affected file to inspect
          an evidence chain.
        </p>
      </section>
    );
  const trace = analysis.trace(row.file);
  const files = new Set([row.file, ...trace.map((step) => step.target)]);
  const graphEdges = new Set(
    trace.map((step) => JSON.stringify([step.source, step.target, step.specifier])),
  );
  const pathGraph = {
    ...graph,
    files: graph.files.filter((f) => files.has(f.id)),
    dependencies: graph.dependencies.filter((e) =>
      graphEdges.has(JSON.stringify([e.source, e.target, e.specifier])),
    ),
  };
  return (
    <section className="evidence-details" aria-label="Impact evidence">
      <div className="evidence-heading">
        <span className="eyebrow">WHY THIS FILE IS INCLUDED</span>
        <h3>{row.file}</h3>
        <p>
          {row.distance} import {row.distance === 1 ? 'hop' : 'hops'} to <b>{row.root}</b>
        </p>
        <span className={`route-badge ${row.evidenceKind}`}>
          {row.evidenceKind === 'value-imports'
            ? 'Value-import route'
            : row.evidenceKind === 'type-mediated'
              ? 'Type-mediated route'
              : 'Unclassified route'}
        </span>
      </div>
      <div className="evidence-map">
        <DependencyGraph
          key={`${row.file}:${row.root}:${row.evidenceKind}:${row.distance}`}
          graph={pathGraph}
          query=""
          focus={null}
          selected={row.file}
          onSelect={(id) => onOpen(id)}
          options={view}
          onDrill={() => {}}
        />
      </div>
      <div className="evidence-steps">
        <p>Arrows follow imports from the affected file toward the change set.</p>
        {trace.slice(0, 40).map((step, index) => (
          <div className="evidence-step" key={`${step.source}:${step.specifier}`}>
            <span className="step-number">{index + 1}</span>
            <div>
              <button
                className="evidence-source"
                onClick={() => onOpen(step.source, step.evidence?.line)}
              >
                {step.source}
                {step.evidence ? `:${step.evidence.line}` : ''}
                <ArrowUpRight size={12} />
              </button>
              <span>
                imports <b>{step.target}</b>
              </span>
              <small>
                {step.typeOnly === true
                  ? 'Explicit type-only import'
                  : step.typeOnly === false
                    ? 'Value-import syntax'
                    : 'Legacy edge, import kind unavailable'}
                {step.evidence
                  ? ` · ${step.evidence.syntax} · line ${step.evidence.line}`
                  : ' · source location unavailable'}
                {step.occurrences > 1 ? ` · ${step.occurrences} occurrences` : ''}
              </small>
              <code>{step.specifier}</code>
            </div>
          </div>
        ))}
        {trace.length > 40 && <p>Showing the first 40 of {trace.length} evidence steps.</p>}
      </div>
    </section>
  );
}
