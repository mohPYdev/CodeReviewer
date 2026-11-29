export type MarginItem = {
  id: number;
  /** Desired top (px): the top of the line the finding starts on. */
  anchorTop: number;
  height: number;
};

export const MARGIN_GAP = 6;

/**
 * Places margin items (like comments in a document margin) as close to their line as
 * possible without overlapping: in line order, each item starts at its anchor or just below
 * the previous item, whichever is lower.
 */
export function layoutMargin(items: MarginItem[], gap = MARGIN_GAP): Map<number, number> {
  const tops = new Map<number, number>();
  let nextFree = -Infinity;
  const ordered = [...items].sort((a, b) => a.anchorTop - b.anchorTop || a.id - b.id);
  for (const item of ordered) {
    const top = Math.max(item.anchorTop, nextFree);
    tops.set(item.id, top);
    nextFree = top + item.height + gap;
  }
  return tops;
}

/** Height the margin needs so absolutely positioned items aren't clipped. */
export function marginHeight(items: MarginItem[], tops: Map<number, number>): number {
  return items.reduce((max, item) => Math.max(max, (tops.get(item.id) ?? 0) + item.height), 0);
}
