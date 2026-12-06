import {
  ArrowUpRight,
  FileCode2,
  FolderOpen,
  GitBranch,
  Network,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
export function Welcome({
  busy,
  isDesktop,
  onOpen,
  onDemo,
}: {
  busy: boolean;
  isDesktop: boolean;
  onOpen: () => void;
  onDemo: () => void;
}) {
  return (
    <main className="welcome">
      <div className="welcome-orbit">
        <Network size={64} strokeWidth={1} />
        <span className="orbit-dot one" />
        <span className="orbit-dot two" />
        <span className="orbit-dot three" />
      </div>
      <h2>Open a project or explore the bundled example</h2>
      <p>
        Open a JavaScript, TypeScript, Python, or Rust project to explore its static dependencies.
      </p>
      <div className="welcome-actions">
        <button className="primary" disabled={busy || !isDesktop} onClick={onOpen}>
          <FolderOpen size={16} />
          Open a local folder
        </button>
        <button className="secondary" disabled={busy} onClick={onDemo}>
          <Sparkles size={16} />
          Explore an example <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="welcome-features">
        <span>
          <GitBranch size={17} /> Follow dependencies
        </span>
        <span>
          <FileCode2 size={17} /> Read source in context
        </span>
        <span>
          <ShieldCheck size={17} /> Code stays on your device
        </span>
      </div>
    </main>
  );
}
