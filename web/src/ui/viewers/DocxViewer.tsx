import { fetchFile } from '../../stage/viewers';
import { Hosted, type ViewerProps } from './Hosted';

export const DocxViewer = ({ file }: ViewerProps) =>
  <Hosted file={file} build={async desk => (await import('../../stage/viewers/docx')).docxView(await (await fetchFile(file.path)).arrayBuffer(), desk)} />;
