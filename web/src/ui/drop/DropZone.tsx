import { useEffect, useState } from 'react';
import { attach } from '../../core/attachments';
import './drop.css';

const carriesFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

/** Files dropped on the window are attached to the next message.
    Mouse only: the keyboard path is «Allega» in the composer. */
export function DropZone() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;   // dragenter/dragleave fire for every element crossed
    const enter = (e: DragEvent) => { if (carriesFiles(e)) { e.preventDefault(); depth += 1; setOver(true); } };
    const move = (e: DragEvent) => { if (carriesFiles(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; } };
    const leave = (e: DragEvent) => { if (carriesFiles(e) && --depth <= 0) { depth = 0; setOver(false); } };
    const drop = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth = 0; setOver(false);
      attach([...e.dataTransfer!.files]);
    };
    const off = new AbortController(), { signal } = off;
    window.addEventListener('dragenter', enter, { signal });
    window.addEventListener('dragover', move, { signal });
    window.addEventListener('dragleave', leave, { signal });
    window.addEventListener('drop', drop, { signal });
    return () => off.abort();
  }, []);
  return (
    <div className={over ? 'drop on' : 'drop'} aria-hidden="true">
      <div className="drop-frame">
        <span className="face" />
        <p className="drop-title">Lasci qui i file: li passo a Codex.</p>
        <p className="mono">immagini e documenti · fino a 200 mb ciascuno</p>
      </div>
    </div>
  );
}
