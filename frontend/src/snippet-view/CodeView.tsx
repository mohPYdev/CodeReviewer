import { Highlight, type PrismTheme } from 'prism-react-renderer';
import { useMemo } from 'react';
import type { Finding, Severity } from '../api/reviews.ts';
import { Prism, grammarFor } from '../snippets/highlight/prism.ts';
import { lineElementId, mostSevere } from './finding-display.ts';

// No inline colors: tokens keep their `token <type>` classes and are styled in CSS (light + dark).
const CLASS_ONLY_THEME: PrismTheme = { plain: {}, styles: [] };

type Props = {
  code: string;
  language: string;
  findings: Finding[];
  /** Finding whose line range is emphasised (open, or its chip hovered). */
  highlightedFindingId?: number;
};

/**
 * Read-only code, one table row per line so the margin can align findings with lines.
 * Lines are React elements, never HTML strings. Open findings flag their lines with a
 * severity stripe; nothing is inserted between lines, so the code stays easy to read.
 */
export function CodeView({ code, language, findings, highlightedFindingId }: Props) {
  const severityByLine = useMemo(() => {
    const byLine = new Map<number, Finding[]>();
    for (const finding of findings) {
      if (finding.resolution !== 'open') continue; // resolved findings no longer flag lines
      for (let line = finding.lineStart; line <= finding.lineEnd; line++) {
        byLine.set(line, [...(byLine.get(line) ?? []), finding]);
      }
    }
    const severity = new Map<number, Severity>();
    for (const [line, lineFindings] of byLine) severity.set(line, mostSevere(lineFindings));
    return severity;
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
              const classes = ['code-line', severity && `flagged flag-${severity}`, inRange && 'in-range']
                .filter(Boolean)
                .join(' ');
              return (
                <tr key={lineNumber} id={lineElementId(lineNumber)} className={classes}>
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
              );
            })}
          </tbody>
        </table>
      )}
    </Highlight>
  );
}
