import { describe, expect, it } from 'vitest';
import { bestSpot, type Bounds, type Spot } from './kit';

/* Where a note goes: next to its part, where it covers least; on a tie, on the usual side for the board type.
   Sizes are in pixels, relative to the board. */

const room = { w: 440, h: 700 }, note = { w: 150, h: 28 };
const box = (left: number, top: number, right: number, bottom: number): Bounds => ({ left, top, right, bottom });
const covers = ({ x, y }: Spot, solids: Bounds[]) =>
  solids.filter(s => s.left < x + note.w && s.right > x && s.top < y + note.h && s.bottom > y);
const asBox = ({ x, y }: Spot) => box(x, y, x + note.w, y + note.h);

describe('the place of a note', () => {
  it('stays on the preferred side, centered on its part, when that side is free', () => {
    expect(bestSpot(box(100, 300, 200, 340), note, room, [], [], 'below')).toEqual({ side: 'below', x: 75, y: 352 });
  });

  // The schema from the screenshot: x → Q, K, V, with nodes stacked 16 px apart and arrow labels on the left.
  it('in the stack of the screenshot, the note of Q goes above instead of covering K', () => {
    const q = box(257, 252, 380, 318), k = box(243, 337, 393, 403), v = box(243, 422, 393, 488);
    const others = [k, v, box(0, 338, 67, 400), box(86, 320, 232, 336), box(80, 362, 232, 378), box(80, 405, 232, 421)];
    const spot = bestSpot(q, note, room, others, [], 'below');
    expect(spot.side).toBe('above');
    expect(covers(spot, others)).toEqual([]);
  });

  it('with room between stacked nodes each note stays below its own node, clear of the note before', () => {
    const q = box(257, 252, 380, 310), k = box(243, 363, 393, 421), v = box(243, 474, 393, 532);
    const first = bestSpot(q, note, room, [k, v], [], 'below');
    expect(first.side).toBe('below');
    const second = bestSpot(k, note, room, [q, v, asBox(first)], [], 'below');
    expect(second.side).toBe('below');
    expect(covers(second, [q, v, asBox(first)])).toEqual([]);
  });

  it('avoids a note that is already there', () => {
    const spot = bestSpot(box(100, 300, 200, 340), note, room, [box(100, 352, 300, 380)], [], 'below');
    expect(spot.side).toBe('above');
  });

  it('prefers a free side to one that crosses a line', () => {
    const line = Array.from({ length: 8 }, (_, i) => ({ x: 150, y: 345 + i * 8 }));
    expect(bestSpot(box(100, 300, 200, 340), note, room, [], line, 'below').side).toBe('above');
  });

  it('does not leave the board', () => {
    const spot = bestSpot(box(380, 300, 430, 340), note, room, [], [], 'right');
    expect(spot.side).not.toBe('right');
    expect(spot.x).toBeGreaterThanOrEqual(0);
    expect(spot.x + note.w).toBeLessThanOrEqual(room.w);
  });

  it('covers as little as possible when nothing is free', () => {
    const graze = box(0, 280, 440, 285), blocked = [box(0, 350, 440, 400), box(0, 290, 195, 350), box(305, 290, 440, 350)];
    expect(bestSpot(box(200, 300, 300, 340), note, room, [graze, ...blocked], [], 'below').side).toBe('above');
  });

  it('goes to the left when only the left is free', () => {
    const solids = [box(250, 345, 440, 420), box(250, 220, 440, 295)];
    expect(bestSpot(box(300, 300, 400, 340), note, room, solids, [], 'below')).toEqual({ side: 'left', x: 136, y: 306 });
  });
});
