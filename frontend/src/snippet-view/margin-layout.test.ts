import { describe, expect, it } from 'vitest';
import { layoutMargin, marginHeight } from './margin-layout.ts';

describe('layoutMargin', () => {
  it('places items at their line when there is room', () => {
    const tops = layoutMargin([
      { id: 1, anchorTop: 0, height: 30 },
      { id: 2, anchorTop: 100, height: 30 },
    ]);
    expect(tops.get(1)).toBe(0);
    expect(tops.get(2)).toBe(100);
  });

  it('pushes overlapping items down, in line order', () => {
    const tops = layoutMargin(
      [
        { id: 2, anchorTop: 20, height: 30 },
        { id: 1, anchorTop: 0, height: 30 },
        { id: 3, anchorTop: 20, height: 30 },
      ],
      6,
    );
    expect(tops.get(1)).toBe(0);
    expect(tops.get(2)).toBe(36); // below item 1 + gap
    expect(tops.get(3)).toBe(72); // same line as 2: stacked after it
  });

  it('makes room for an open card so following items are not covered', () => {
    const tops = layoutMargin(
      [
        { id: 1, anchorTop: 0, height: 400 }, // open card
        { id: 2, anchorTop: 40, height: 30 },
      ],
      6,
    );
    expect(tops.get(2)).toBe(406);
  });

  it('computes the height the margin needs', () => {
    const items = [
      { id: 1, anchorTop: 0, height: 30 },
      { id: 2, anchorTop: 200, height: 50 },
    ];
    expect(marginHeight(items, layoutMargin(items))).toBe(250);
  });
});
