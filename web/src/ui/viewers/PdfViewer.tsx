import { extension, fetchFile } from '../../stage/viewers';
import { Hosted, type ViewerProps } from './Hosted';

// Also .doc/.odt, which Ugo converts to pdf: real pages with the text layer.
export function PdfViewer({ file }: ViewerProps) {
  const ext = extension(file.path);
  return <Hosted file={file} build={async desk => (await import('../../stage/viewers/pdf')).pdfView(await (await fetchFile(file.path, ext !== 'pdf')).arrayBuffer(), ext, desk)} />;
}
