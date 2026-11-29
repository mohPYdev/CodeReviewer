import { Highlight, type PrismTheme } from 'prism-react-renderer';
import { Fragment, useMemo, type ReactNode } from 'react';
import type { Finding, Severity } from '../api/reviews.ts';
import { Prism, grammarFor } from '../snippets/highlight/prism.ts';
import { lineElementId, mostSevere } from './finding-display.ts';

// No inline colors: tokens keep their `token <type>` classes and are styled in CSS (light + dark).
const CLASS_ONLY_THEME: PrismTheme = { plain: {}, styles: [] };

type Props = {
  code: string;
  language: string;
  findings: Finding[];
  /** Finding whose line range is emphasised (e.g. its thread is hovered or focused). */
  highlightedFindingId?: number;
  /** Renders the review threads anchored below a line (GitHub-style inline comments). */
  renderThreads: (findings: Finding[]) => ReactNode;
};

/**
 * Code as a table, one row per line, so review threads can sit between lines like GitHub's
 * inline comments. Lines are React elements, never HTML strings. Each finding's thread is
 * placed under the last line it refers to; flagged lines get a severity stripe.
 */
export function CodeView({ code, language, findings, highlightedFindingId, renderThreads }: Props) {
  const { threadsByEndLine, severityByLine } = useMemo(() => {
    const threads = new Map<number, Finding[]>();
    const byLine = new Map<number, Finding[]>();
    for (const finding of findings) {
      threads.set(finding.lineEnd, [...(threads.get(finding.lineEnd) ?? []), finding]);
      // Resolved findings no longer flag their lines.
      if (finding.resolution !== 'open') continue;
      for (let line = finding.lineStart; line <= finding.lineEnd; line++) {
        byLine.set(line, [...(byLine.get(line) ?? []), finding]);
      }
    }
    const severity = new Map<number, Severity>();
    for (const [line, lineFindings] of byLine) severity.set(line, mostSevere(lineFindings));
    return { threadsByEndLine: threads, severityByLine: severity };
  }, [findings]);

  const highlighted = findings.find((f) => f.id === highlightedFindingId);

  return (
    <Highlight prism={Prism} theme={CLASS_ONLY_THEME} code={code} language={grammarFor(language) ?? 'plain'}>
      {({ tokens, getTokenProps }) => (
        <table className="code-table" aria-label="Code">
          <tbody>
            {tokens.map((line, index) => {
              const lineNumber = index + 1;
              const severity = severityByLine.get(lineNumber);
              const inRange =
                highlighted !== undefined &&
                lineNumber >= highlighted.lineStart &&
                lineNumber <= highlighted.lineEnd;
              const threads = threadsByEndLine.get(lineNumber);
              const classes = ['code-line', severity && `flagged flag-${severity}`, inRange && 'in-range']
                .filter(Boolean)
                .join(' ');
              return (
                <Fragment key={lineNumber}>
                  <tr id={lineElementId(lineNumber)} className={classes}>
                    {/* Number via CSS ::before so copying code doesn't copy line numbers. */}
                    <td className="line-number" data-line-number={lineNumber} aria-hidden="true" />
                    <td className="line-content">
                      {line.map((token, tokenIndex) => {
                        const { key: _key, ...props } = getTokenProps({ token }) as ReturnType<
                          typeof getTokenProps
                        > & { key?: unknown };
                        return <span key={tokenIndex} {...props} />;
                      })}
                    </td>
                  </tr>
                  {threads && (
                    <tr className="thread-row">
                      <td colSpan={2}>{renderThreads(threads)}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </Highlight>
  );
}
