import { useState } from 'react';
import { Search, X } from 'lucide-react';
import type { SourceFile } from '../types';
export function ChangeSetPicker({
  files,
  seeds,
  onChange,
}: {
  files: SourceFile[];
  seeds: string[];
  onChange: (files: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const chosen = new Set(seeds);
  const filtered = files.filter((f) => f.id.toLowerCase().includes(query.toLowerCase()));
  return (
    <section className="change-set" aria-label="Changed files">
      <div className="panel-title">
        <span>CHANGE SET</span>
        <button disabled={!seeds.length} onClick={() => onChange([])}>
          Clear all
        </button>
      </div>
      <p>Select files you plan to change. This does not edit repository contents.</p>
      <div className="search-box">
        <Search size={13} />
        <input
          aria-label="Find changed files"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a file…"
        />
      </div>
      <div className="change-chips">
        {seeds.map((id) => (
          <button key={id} title={id} onClick={() => onChange(seeds.filter((seed) => seed !== id))}>
            {id.split('/').pop()}
            <X size={10} />
          </button>
        ))}
      </div>
      <div className="change-options">
        {filtered.slice(0, 150).map((file) => (
          <label key={file.id} title={file.id}>
            <input
              type="checkbox"
              aria-label={`Change ${file.id}`}
              checked={chosen.has(file.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked ? [...seeds, file.id] : seeds.filter((seed) => seed !== file.id),
                )
              }
            />
            <span>{file.id}</span>
          </label>
        ))}
      </div>
      {filtered.length > 150 && (
        <p className="picker-limit">
          Showing 150 of {filtered.length} matches. Refine your search.
        </p>
      )}
      {!filtered.length && <p>No matching source files.</p>}
    </section>
  );
}
