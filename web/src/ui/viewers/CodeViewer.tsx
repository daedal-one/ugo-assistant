import { languageOf } from '../../stage/highlight';
import { fetchFile } from '../../stage/viewers';
import { codeView } from '../../stage/viewers/code';
import { Hosted, type ViewerProps } from './Hosted';

export const CodeViewer = ({ file }: ViewerProps) =>
  <Hosted file={file} build={async desk => codeView(await (await fetchFile(file.path)).text(), desk, languageOf(file.path))} />;
