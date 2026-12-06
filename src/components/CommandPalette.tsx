import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export interface StudioCommand {
  id: string;
  title: string;
  detail?: string;
  run: () => void;
}

export function CommandPalette({
  commands,
  onClose,
}: {
  commands: StudioCommand[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const matches = commands.filter((item) =>
    terms.every((term) => (item.title + ' ' + (item.detail ?? '')).toLowerCase().includes(term)),
  );
  const visible = matches.slice(0, 20);
  const active = Math.min(selected, visible.length - 1);
  useEffect(() => {
    const node = dialog.current;
    const previous = document.activeElement;
    node?.showModal?.();
    input.current?.focus({ preventScroll: true });
    return () => {
      node?.close?.();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  function open(command: StudioCommand) {
    onClose();
    command.run();
  }
  return (
    <dialog
      ref={dialog}
      className="command-palette"
      aria-labelledby="palette-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="palette-title">Search and navigate</h2>
        <button aria-label="Close search and navigate" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="command-query">
        <Search size={17} aria-hidden="true" />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label="Search commands, files, symbols, and findings"
          aria-expanded="true"
          aria-controls="studio-command-results"
          aria-activedescendant={active >= 0 ? 'studio-command-' + active : undefined}
          value={query}
          placeholder="Search workspaces, files, symbols, and audit findings"
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const next = e.key === 'ArrowDown' ? active + 1 : active - 1;
              setSelected(Math.max(0, Math.min(next, visible.length - 1)));
            }
            if (e.key === 'Enter' && active >= 0) {
              e.preventDefault();
              open(visible[active]);
            }
          }}
        />
      </div>
      <div
        id="studio-command-results"
        className="command-results"
        aria-label="Matching commands"
        role="listbox"
        ref={list}
      >
        {visible.map((item, index) => (
          <div
            id={'studio-command-' + index}
            key={item.id}
            role="option"
            aria-selected={active === index}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => open(item)}
          >
            <strong>{item.title}</strong>
            {item.detail && <span>{item.detail}</span>}
          </div>
        ))}
      </div>
      <footer>
        <span role="status">
          {matches.length
            ? `${visible.length} of ${matches.length} results`
            : 'No matching commands.'}
        </span>
        <span>↑ ↓ Select · Enter Open · Esc Close</span>
      </footer>
    </dialog>
  );
}
