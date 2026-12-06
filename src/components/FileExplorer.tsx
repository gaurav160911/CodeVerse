import { ChevronRight, CircleDot, Layers, Search, X } from 'lucide-react';
import type { SourceFile } from '../types';
interface Props {
  files: SourceFile[];
  query: string;
  setQuery: (query: string) => void;
  selected: string | null;
  setSelected: (id: string) => void;
  demo: boolean;
}
export function FileExplorer({
  files: filteredFiles,
  query,
  setQuery,
  selected,
  setSelected,
  demo,
}: Props) {
  return (
    <section className="files-panel" aria-label="Repository files">
      <div className="panel-title">
        <span>
          <Layers size={14} /> EXPLORER
        </span>
        <small>{filteredFiles.length}</small>
      </div>
      <div className="search-box">
        <Search size={14} />
        <input
          aria-label="Search files"
          placeholder="Find a file…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button aria-label="Clear search" onClick={() => setQuery('')}>
            <X size={12} />
          </button>
        )}
      </div>
      <div className="file-list">
        {filteredFiles.map((file) => (
          <button
            key={file.id}
            className={`file-row ${selected === file.id ? 'selected' : ''}`}
            aria-pressed={selected === file.id}
            title={file.id}
            onClick={() => setSelected(file.id)}
          >
            <span className={`file-type ${file.language}`}>
              {file.language === 'tsx' || file.language === 'jsx'
                ? '✦'
                : file.language === 'py'
                  ? 'PY'
                  : file.language === 'rs'
                    ? 'RS'
                    : file.language.includes('ts')
                      ? 'TS'
                      : 'JS'}
            </span>
            <span>{file.id.replace(/^src\//, '')}</span>
            <ChevronRight size={12} />
          </button>
        ))}
        {filteredFiles.length === 0 && (
          <p className="muted empty-list">No matching source files.</p>
        )}
      </div>
      <div className="file-footer">
        <CircleDot size={12} /> {demo ? 'Sample project' : 'Read-only snapshot'}
      </div>
    </section>
  );
}
