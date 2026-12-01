import { moving } from '../../ui/motion';
import type { Board, BoardLang } from '../blocks';
import type { Desk, Viewer } from '../viewers';
import { chart } from './chart';
import { gestures, isGesture } from './gestures';
import { onStage, uncover, type Drawn, type Kind, type Scene } from './kit';
import { latex } from './latex';
import { scena } from './scena';
import { schema } from './schema';
import { space } from './space';
import { table } from './table';
import { timeline } from './timeline';

/* A board on the dossier: picks the type, draws it and hands it the direction gestures.
   The drawing comes from the approved mock (design/ugo-composizione.html); timing and composition belong to the Director. */

const KINDS: Record<BoardLang, Kind> = { latex, mermaid: schema, timeline, spazio: space, grafico: chart, tabella: table, scena };

// The parts a whole board shows right away.
const PARTS = '.step, .node, .group, .edge, .pt, .ev, tbody tr, .scena [data-part]';

export function boardView(board: Board, desk: Desk, lookup: (id: string) => Board | undefined): Viewer {
  const box = document.createElement('div');
  box.className = `board board-${board.lang}`;
  box.dataset.board = board.id;
  let still = false, drawn: Drawn | null = null, act: ReturnType<typeof gestures> | null = null;
  const scene: Scene = { desk, lookup, still: () => still, repin: () => act?.repin() };
  const begin = (made: Drawn) => {
    drawn = made;
    act = gestures(box, made, scene);
    if (board.reveal !== 'all') return;
    box.classList.add('still');
    box.querySelectorAll(PARTS).forEach(part => uncover(part));
    made.whole?.();
  };
  // The board is ready once drawn: immediately, or when a schema with containers has been laid out.
  const made = onStage(() => KINDS[board.lang](box, board, scene, { w: desk.paper.clientWidth, h: desk.paper.clientHeight }));
  let ready: Promise<void> | undefined;
  if (made instanceof Promise) ready = made.then(begin); else begin(made);
  const resize = () => { drawn?.resize?.(); act?.repin(); };
  const observer = new ResizeObserver(resize);
  observer.observe(desk.paper);
  // still: reopened from a chip, the board returns to how it was, without animations.
  const run = (verb: string, address: string, staticView = false) => {
    still = staticView;
    box.classList.toggle('still', still || !moving());
    if (act && isGesture(verb)) act.verbs[verb](address);
    resize();
  };
  return {
    el: box, ready, get label() { return drawn?.label; }, focus: () => undefined,
    mark: address => run('mark', address), note: address => run('note', address),
    cue: (verb, address, staticView) => run(verb, address, staticView),
    leave: () => { observer.disconnect(); drawn?.leave?.(); },
  };
}
