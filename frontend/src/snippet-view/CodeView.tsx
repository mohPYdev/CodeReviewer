import { Highlight, type PrismTheme } from 'prism-react-renderer';
import { useMemo } from 'react';
import type { Finding } from '../api/reviews.ts';
import { Prism, grammarFor } from '../snippets/highlight/prism.ts';
import { findingsByStartLine, lineElementId, mostSevere, plural } from './finding-display.ts';

// No inline colors: tokens keep their `token <type>` classes and are styled in CSS (light + dark).
const CLASS_ONLY_THEME: PrismTheme = { plain: {}, styles: [] };

type Props = {
  code: string;
  language: string;
  findings: Finding[];
  selectedFindingId?: number;
  onSelectFinding: (id: number) => void;
};

/**
 * Syntax-highlighted code rendered line by line as React elements (never as HTML strings).
 * Lines with findings get a gutter marker; the selected finding's lines are highlighted.
 */
export function CodeView({ code, language, findings, selectedFindingId, onSelectFinding }: Props) {
  const byLine = useMemo(() => findingsByStartLine(findings), [findings]);
  const covered = useMemo(() => {
    const lines = new Set<number>();
    for (const f of findings) for (let n = f.lineStart; n <= f.lineEnd; n++) lines.add(n);
    return lines;
  }, [findings]);
  const selected = findings.find((f) => f.id === selectedFindingId);

  return (
    <Highlight prism={Prism} theme={CLASS_ONLY_THEME} code={code} language={grammarFor(language) ?? 'plain'}>
      {({ tokens, getTokenProps }) => (
        <pre className="code-view" aria-label="Code">
          <code>
            {tokens.map((line, index) => {
              const lineNumber = index + 1;
              const lineFindings = byLine.get(lineNumber);
              const isSelected =
                selected !== undefined &&
                lineNumber >= selected.lineStart &&
                lineNumber <= selected.lineEnd;
              const classes = ['code-line', covered.has(lineNumber) && 'has-finding', isSelected && 'is-selected']
                .filter(Boolean)
                .join(' ');
              return (
                <span key={lineNumber} id={lineElementId(lineNumber)} className={classes} data-line={lineNumber}>
                  <span className="line-number" aria-hidden="true">
                    {lineNumber}
                  </span>
                  <span className="line-gutter">
                    {lineFindings && <LineMarker line={lineNumber} findings={lineFindings} onSelect={onSelectFinding} />}
                  </span>
                  <span className="line-content">
                    {line.map((token, tokenIndex) => {
                      const { key: _key, ...props } = getTokenProps({ token }) as ReturnType<typeof getTokenProps> & {
                        key?: unknown;
                      };
                      return <span key={tokenIndex} {...props} />;
                    })}
                    {'\n'}
                  </span>
                </span>
              );
            })}
          </code>
        </pre>
      )}
    </Highlight>
  );
}

function LineMarker({
  line,
  findings,
  onSelect,
}: {
  line: number;
  findings: Finding[];
  onSelect: (id: number) => void;
}) {
  const comments = findings.reduce((sum, f) => sum + f.commentCount, 0);
  const label = `${plural(findings.length, 'finding')} on line ${line}${comments ? `, ${plural(comments, 'comment')}` : ''}`;
  return (
    <button
      type="button"
      className={`line-marker severity-${mostSevere(findings)}`}
      aria-label={label}
      title={label}
      onClick={() => onSelect(findings[0].id)}
    >
      {findings.length}
      {comments > 0 && <span className="marker-comments">💬{comments}</span>}
    </button>
  );
}
