import { fetchFile } from '../../stage/viewers';
import { imageView } from '../../stage/viewers/image';
import { Hosted, type ViewerProps } from './Hosted';

export const ImageViewer = ({ file }: ViewerProps) =>
  <Hosted file={file} build={async desk => imageView(await (await fetchFile(file.path)).blob(), file.path.split('/').at(-1) ?? '', desk)} />;
