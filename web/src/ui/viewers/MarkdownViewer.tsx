import { fetchFile } from '../../stage/viewers';
import { markdownView } from '../../stage/viewers/markdown';
import { Hosted, type ViewerProps } from './Hosted';

export const MarkdownViewer = ({ file }: ViewerProps) =>
  <Hosted file={file} build={async desk => markdownView(await (await fetchFile(file.path)).text(), desk)} />;
