import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-rust';

export function SourcePreview({
  file,
  content,
  jumpLine,
}: {
  file: string;
  content: string;
  jumpLine?: number | null;
}) {
  const preview = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (jumpLine)
      preview.current
        ?.querySelector(`[data-source-line="${jumpLine}"]`)
        ?.scrollIntoView?.({ block: 'nearest' });
  }, [file, content, jumpLine]);
  const large = content.length > 65_536 || content.split('\n').length > 2_000;
  const lines = useMemo(() => {
    if (large) return content.split('\n').map((line) => [line] as ReactNode[]);
    const extension = file.split('.').pop();
    const grammar =
      Prism.languages[
        extension === 'py'
          ? 'python'
          : extension === 'rs'
            ? 'rust'
            : extension === 'tsx'
              ? 'tsx'
              : extension === 'jsx'
                ? 'jsx'
                : ['ts', 'mts', 'cts'].includes(extension ?? '')
                  ? 'typescript'
                  : 'javascript'
      ];
    const output: ReactNode[][] = [[]];
    let key = 0;
    function append(tokens: (string | Prism.Token)[], classes: string[] = []) {
      for (const token of tokens) {
        if (typeof token === 'string')
          token.split('\n').forEach((piece, index) => {
            if (index) output.push([]);
            output.at(-1)!.push(
              classes.length ? (
                <span key={key++} className={classes.join(' ')}>
                  {piece}
                </span>
              ) : (
                piece
              ),
            );
          });
        else
          append(Array.isArray(token.content) ? token.content : [token.content], [
            ...classes,
            `syntax-${token.type}`,
          ]);
      }
    }
    append(Prism.tokenize(content, grammar));
    return output;
  }, [file, content, large]);
  return (
    <>
      {large && (
        <p className="highlight-notice">
          Large file: plain-text preview to keep navigation responsive.
        </p>
      )}
      <pre ref={preview} aria-label={`Source of ${file}`} className="source-code">
        <code>
          {lines.map((line, index) => (
            <span
              className={`code-line ${jumpLine === index + 1 ? 'evidence-line' : ''}`}
              data-source-line={index + 1}
              key={index}
            >
              <span className="line-number" aria-hidden="true">
                {index + 1}
              </span>
              <span>{line.length ? line : ' '}</span>
            </span>
          ))}
        </code>
      </pre>
    </>
  );
}
