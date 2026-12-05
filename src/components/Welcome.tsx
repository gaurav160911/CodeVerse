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
      <span className="pill">YOUR NEXT PERSPECTIVE</span>
      <h2>Meet the shape of your code.</h2>
      <p>
        Open a JavaScript or TypeScript project to turn its
        <br />
        static imports into a map you can explore.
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
