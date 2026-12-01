import { extension, fetchFile } from '../../stage/viewers';
import { Hosted, type ViewerProps } from './Hosted';

export const SheetViewer = ({ file }: ViewerProps) =>
  <Hosted file={file} build={async desk => (await import('../../stage/viewers/sheet')).sheetView(await fetchFile(file.path), extension(file.path), desk)} />;
