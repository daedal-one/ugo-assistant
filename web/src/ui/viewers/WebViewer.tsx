import { webView } from '../../stage/viewers/web';
import { Hosted, type ViewerProps } from './Hosted';

// The real page in a script-less iframe, served by Ugo.
export const WebViewer = ({ file }: ViewerProps) => <Hosted file={file} build={desk => webView(file.path, desk)} />;
