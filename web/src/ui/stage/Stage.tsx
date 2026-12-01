import { useLayoutEffect, type ComponentType } from 'react';
import { session } from '../../core/session';
import { useStore } from '../../core/store';
import { isWeb } from '../../stage/cues';
import { BOARD } from '../../stage/blocks';
import type { StagePane } from '../../stage/director';
import { kindOf, paperOf, type Kind } from '../../stage/viewers';
import { Icon } from '../Icons';
import { CodeViewer } from '../viewers/CodeViewer';
import { DocxViewer } from '../viewers/DocxViewer';
import { Hosted, type ViewerProps } from '../viewers/Hosted';
import { ImageViewer } from '../viewers/ImageViewer';
import { MarkdownViewer } from '../viewers/MarkdownViewer';
import { PdfViewer } from '../viewers/PdfViewer';
import { SheetViewer } from '../viewers/SheetViewer';
import { SlidesViewer } from '../viewers/SlidesViewer';
import { WebViewer } from '../viewers/WebViewer';
import 'katex/dist/katex.min.css';
import '../viewers/viewers.css';
import './stage.css';
import './boards.css';
import './scena.css';

const VIEWERS: Record<Kind, ComponentType<ViewerProps>> = { code: CodeViewer, markdown: MarkdownViewer, docx: DocxViewer, pdf: PdfViewer, sheet: SheetViewer, slides: SlidesViewer, image: ImageViewer, web: WebViewer };
const KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];
export const iconOf = (path: string) => path.startsWith(BOARD) ? session.director.board(path.slice(BOARD.length))?.lang === 'grafico' ? 'i-chart' : 'i-board' : kindOf(path) === 'slides' ? 'i-slides' : 'i-doc';

function Sheet({ pane, active, lead, folded }: { pane: StagePane; active: boolean; lead: boolean; folded: boolean }) {
  const { director } = session, { file } = pane, isBoard = file.path.startsWith(BOARD), board = isBoard ? director.board(file.path.slice(BOARD.length)) : null;
  const Viewer = VIEWERS[kindOf(file.path)], cut = file.path.lastIndexOf('/') + 1;
  const [dir, name] = board ? [board.lang === 'grafico' ? 'grafico · ' : 'lavagna · ', board.title] : isWeb(file.path) ? [new URL(file.path).host, new URL(file.path).pathname] : [file.path.slice(0, cut), file.path.slice(cut)];
  const desk = director.desk(file.key);
  useLayoutEffect(() => {
    if (active) desk.aim();
  }, [active, desk]);
  return <section className={`pane${active ? ' active' : ''}${lead ? ' lead' : ''}${folded ? ' folded' : ''}`} aria-label={name}>
    <div className="stage-bar">
      <span className="file"><Icon name={iconOf(file.path)} /><span><span className="dir">{dir}</span><span className="name">{name}</span></span></span>
      <span className="kind mono">{pane.label}</span><span className="where mono" aria-live="polite">{pane.where}</span>
      {isWeb(file.path) && <a className="icon-btn" href={file.path} target="_blank" rel="noopener" aria-label="Apra la pagina originale"><Icon name="i-out" /></a>}
      <button className="icon-btn close" aria-label={`Chiuda ${name}`} onClick={() => director.dismiss(pane.name)}><Icon name="i-x" /></button>
    </div>
    <div className={(isBoard ? `paper is-board lang-${board?.lang}` : paperOf(file.path)) + (pane.focusing ? ' focusing' : '')} ref={node => { if (node) desk.paper = node; }} tabIndex={0} aria-label={`Contenuto di ${name}`} onWheel={desk.drift} onTouchMove={desk.drift} onKeyDown={e => { if (KEYS.includes(e.key)) desk.drift(); }}>
      {board ? <Hosted file={file} build={async d => (await import('../../stage/boards')).boardView(board, d, id => director.board(id))} /> : <Viewer file={file} />}
    </div>
  </section>;
}

export function Stage() {
  const stage = useStore(s => s.stage), { director } = session;
  const big = [...stage.panes].sort((a, b) => b.touched - a.touched).slice(0, 2), open = stage.panes.filter(p => big.includes(p)), folded = stage.panes.filter(p => !big.includes(p));
  // The large slot goes to the lead, which changes calmly (lead.ts); if the lead is on the shelf, to the active one.
  const lead = open.some(p => p.name === stage.lead) ? stage.lead : stage.active;
  return <section className="stage" id="stage" aria-label="I riquadri che Ugo sta mostrando">
    <div className="panes" data-count={open.length} data-lead={Math.max(0, open.findIndex(p => p.name === lead))}>
      {stage.panes.map(p => <Sheet key={p.file.key} pane={p} active={p.name === stage.active} lead={p.name === lead} folded={!big.includes(p)} />)}
    </div>
    <div className="shelf" hidden={!folded.length}>{folded.map(p => <button key={p.name} className="fold" onClick={() => director.promote(p.name)}><Icon name={iconOf(p.file.path)} /><span><b>{p.name}</b><small className="mono">{p.label}</small></span></button>)}</div>
    <button className="follow" hidden={stage.follow} onClick={() => director.follow()}><span className="face" aria-hidden="true" />Torni dove leggo</button>
  </section>;
}
