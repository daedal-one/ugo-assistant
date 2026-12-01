import { label, type View } from '../stage/cues';
import type { Part } from './transcript';

type Chip = Extract<Part, { chip: View }>;

/* The chips of a reply. Cues with no words in between yield a single chip, with the latest state;
   a chip equal to the one just before is not repeated, even if that one sits in the previous paragraph: the earlier
   chip takes the latest state. So a paragraph that restarts from the board the previous one ended on does not repeat
   it, while returning to the board after a file still shows.
   `also` keeps the absorbed views, so the chip lights up when the voice is on any of them too.
   `here` is the open paragraph, if any; `open` opens a paragraph when the chip is new. */
export function place(paragraphs: Part[][], here: Part[] | undefined, view: View, open: () => Part[]) {
  const last = here?.at(-1);
  if (last && 'chip' in last) here!.pop();
  const absorbed = last && 'chip' in last ? [...last.also, last.chip] : [];
  const where = paragraphs.findLast(p => p.some(part => 'chip' in part)), at = where?.findLastIndex(part => 'chip' in part) ?? -1;
  const previous = where?.[at] as Chip | undefined;
  if (previous && label(previous.chip) === label(view)) where![at] = { chip: view, also: [...previous.also, previous.chip, ...absorbed] };
  else open().push({ chip: view, also: absorbed });
}
