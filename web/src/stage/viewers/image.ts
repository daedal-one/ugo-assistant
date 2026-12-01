import { spot } from '../address';
import { zone } from '../marks';
import type { Desk, Viewer } from '.';

// Images and scans: no text to search, a zone is pointed at instead.
export function imageView(blob: Blob, alt: string, desk: Desk): Viewer {
  const url = URL.createObjectURL(blob), box = document.createElement('div'), shot = document.createElement('figure'), img = new Image();
  box.className = 'shot-wrap';
  shot.className = 'shot';
  img.src = url;
  img.alt = alt;
  shot.append(img);
  box.append(shot);
  return {
    el: box,
    ready: img.decode().catch(() => undefined),   // a broken image shows as broken
    // [[mark zona x,y,width,height]]
    mark(arg) {
      const z = spot(arg);
      if (!z) return;
      desk.bring(zone(shot, z));
      desk.where('dettaglio');
    },
    leave: () => URL.revokeObjectURL(url),
  };
}
