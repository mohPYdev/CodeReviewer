import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Finding } from '../api/reviews.ts';
import { FindingCard } from './FindingCard.tsx';
import { FindingChip } from './FindingChip.tsx';
import { findingChipId, lineElementId } from './finding-display.ts';
import { layoutMargin, marginHeight } from './margin-layout.ts';

/** Collapsed chip height (px); matches .margin-chip in CSS. */
const CHIP_HEIGHT = 30;

type Props = {
  findings: Finding[];
  /** The code table, used to align each finding with its first line. */
  codeRef: RefObject<HTMLElement | null>;
  openFindingId?: number;
  onOpen: (findingId: number) => void;
  onClose: () => void;
  onHighlight: (findingId: number | undefined) => void;
};

function observeSize(element: Element, callback: () => void): () => void {
  // ResizeObserver is missing in some environments (e.g. jsdom); positions still work without it.
  if (typeof ResizeObserver === 'undefined') return () => {};
  const observer = new ResizeObserver(callback);
  observer.observe(element);
  return () => observer.disconnect();
}

/**
 * Findings in a margin beside the code, like comments in a document: collapsed chips aligned
 * with their lines; one opens at a time into a card that pushes the chips below it down.
 */
export function ReviewMargin({ findings, codeRef, openFindingId, onOpen, onClose, onHighlight }: Props) {
  const marginRef = useRef<HTMLOListElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const [anchors, setAnchors] = useState<Map<number, number>>(new Map());
  const [cardHeight, setCardHeight] = useState(0);
  const returnFocusTo = useRef<number>(undefined);

  // Where each finding's first line sits, relative to the margin.
  useLayoutEffect(() => {
    const margin = marginRef.current;
    const code = codeRef.current;
    if (!margin || !code) return;
    const measure = () => {
      const base = margin.getBoundingClientRect().top;
      const next = new Map<number, number>();
      for (const finding of findings) {
        const row = code.querySelector(`#${lineElementId(finding.lineStart)}`);
        next.set(finding.id, row ? row.getBoundingClientRect().top - base : 0);
      }
      setAnchors(next);
    };
    measure();
    window.addEventListener('resize', measure);
    const stopObserving = observeSize(code, measure);
    return () => {
      window.removeEventListener('resize', measure);
      stopObserving();
    };
  }, [findings, codeRef]);

  // The open card's height, so following chips move below it (it grows as replies load).
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) {
      setCardHeight(0);
      return;
    }
    const update = () => setCardHeight(card.offsetHeight);
    update();
    return observeSize(card, update);
  }, [openFindingId]);

  const ordered = [...findings].sort((a, b) => a.lineStart - b.lineStart || a.id - b.id);
  const items = ordered.map((finding) => ({
    id: finding.id,
    anchorTop: anchors.get(finding.id) ?? 0,
    height: finding.id === openFindingId ? Math.max(cardHeight, CHIP_HEIGHT) : CHIP_HEIGHT,
  }));
  const tops = layoutMargin(items);

  function close(findingId: number) {
    returnFocusTo.current = findingId;
    onClose();
  }

  // After a card closes, return focus to its chip. Done in an effect right after that render
  // (not on a timer), so it can't steal focus from a card opened in the meantime.
  useEffect(() => {
    if (openFindingId !== undefined || returnFocusTo.current === undefined) return;
    document.getElementById(findingChipId(returnFocusTo.current))?.focus();
    returnFocusTo.current = undefined;
  }, [openFindingId]);

  return (
    <ol ref={marginRef} className="review-margin" aria-label="Findings" style={{ minHeight: marginHeight(items, tops) }}>
      {ordered.map((finding) => (
        <li
          key={finding.id}
          className={`margin-item${finding.id === openFindingId ? ' is-open' : ''}`}
          style={{ top: tops.get(finding.id) }}
        >
          {finding.id === openFindingId ? (
            <FindingCard finding={finding} cardRef={cardRef} onClose={() => close(finding.id)} />
          ) : (
            <FindingChip finding={finding} onOpen={() => onOpen(finding.id)} onHighlight={onHighlight} />
          )}
        </li>
      ))}
    </ol>
  );
}
