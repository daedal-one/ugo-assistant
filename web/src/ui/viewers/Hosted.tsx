import { useEffect, useRef } from 'react';
import { session } from '../../core/session';
import type { OpenFile } from '../../core/store';
import { missing, type Desk, type Viewer } from '../../stage/viewers';

export type ViewerProps = { file: OpenFile };

/* The viewer draws on its own (pdf canvases, iframes, highlighted rows): React only gives it a slot and a lifecycle.
   Once drawn, it hands its verbs to the dossier; when unmounted, it releases what it took. */
export function Hosted({ file, build }: ViewerProps & { build: (desk: Desk) => Viewer | Promise<Viewer> }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { director } = session;
    let viewer: Viewer | null = null, gone = false;
    void (async () => {
      try { viewer = await build(director.desk(file.key)); } catch (error) { viewer = missing(error); }
      if (gone) { viewer.leave?.(); return; }
      host.current!.replaceChildren(viewer.el);
      await viewer.ready;
      if (!gone) director.ready(file.key, viewer);
    })();
    return () => { gone = true; viewer?.leave?.(); };
  }, [file.key]);
  return <div className="hosted" ref={host} />;
}
