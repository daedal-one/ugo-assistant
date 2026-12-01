import { byPart, uncover, type Kind } from '../kit';
import { clean } from './clean';
import { sceneState } from './state';

/* A scene: the model draws the mechanism with HTML and SVG and the classes of Ugo's kit (ui/stage/scena.css), with the
   numbers inside. Every element with data-part is a part for the voice gestures; controls and bindings are in state.ts.
   The drawing comes in sanitized (clean.ts) and stays inside its pane. */

export const scena: Kind = (box, board, scene) => {
  const content = document.createElement('div');
  content.className = 'scena';
  content.append(clean(board.src));
  box.append(content);
  const parts = () => [...content.querySelectorAll<HTMLElement>('[data-part]')];
  parts().forEach(p => { p.dataset.label ??= p.dataset.part; });
  const state = sceneState(content);

  // Like the other boards: fills the pane, up to double and down to half.
  const fit = () => {
    const paper = scene.desk.paper;
    if (!paper.clientWidth) return;
    content.style.zoom = '1';
    const k = Math.max(.5, Math.min(2, (paper.clientWidth - 40) / content.offsetWidth, (paper.clientHeight - 40) / content.offsetHeight));
    content.style.zoom = String(Math.round(k * 100) / 100);
  };
  fit();
  state.onChange(() => { fit(); scene.repin(); });

  // A part and the parts containing it: revealing it reveals them, focusing it leaves them at full strength.
  const lineage = (el: HTMLElement) => {
    const out: HTMLElement[] = [];
    for (let p: HTMLElement | null = el; p && content.contains(p); p = p.parentElement?.closest<HTMLElement>('[data-part]') ?? null) out.push(p);
    return out;
  };

  return {
    label: board.title,
    parts: address => byPart(content, address),
    reveal: el => lineage(el).forEach(p => uncover(p)),
    steps: parts,
    // The other revealed parts dim, as in the schema; those containing it and those inside stay at full strength.
    focus(address) {
      content.querySelectorAll('.in, .in-via').forEach(p => p.classList.remove('in', 'in-via'));
      content.classList.toggle('focusing', !!address);
      for (const el of byPart(content, address)) {
        el.classList.add('in');
        lineage(el).slice(1).forEach(p => p.classList.add('in-via'));
      }
    },
    side: () => 'below',
    set: assignments => state.set(assignments),
    resize: fit,
  };
};
