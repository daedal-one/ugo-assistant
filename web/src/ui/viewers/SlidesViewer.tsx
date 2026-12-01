import { fetchFile } from '../../stage/viewers';
import { Hosted, type ViewerProps } from './Hosted';

// Slides arrive converted to pdf, one page per slide.
export const SlidesViewer = ({ file }: ViewerProps) =>
  <Hosted file={file} build={async desk => (await import('../../stage/viewers/slides')).slidesView(await (await fetchFile(file.path, true)).arrayBuffer(), desk)} />;
