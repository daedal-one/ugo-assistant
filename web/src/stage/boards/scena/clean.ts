import DOMPurify from 'dompurify';

/* A scene's HTML and SVG are written by the model, which may have read any file or page: only what is needed
   to draw gets into Ugo's page. No scripts or handlers, no links, images or global styles,
   nothing loaded from the network; controls are buttons and sliders. Ids are made unique per scene. */

const TAGS = [
  'div', 'span', 'p', 'b', 'strong', 'i', 'em', 'small', 'sub', 'sup', 'br', 'hr', 'ul', 'ol', 'li', 'h3', 'h4', 'h5',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'figure', 'figcaption', 'section', 'header', 'footer',
  'code', 'pre', 'kbd', 'mark', 'label', 'button', 'input',
  'svg', 'g', 'path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse', 'text', 'tspan', 'defs', 'marker', 'title',
];
// Lowercase names: that is how DOMPurify compares viewBox, refX and the other SVG attributes too.
const ATTRS = [
  'class', 'style', 'id', 'role', 'aria-label', 'title', 'colspan', 'rowspan', 'type', 'min', 'max', 'step', 'value',
  'viewbox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'dx', 'dy',
  'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity',
  'stroke-opacity', 'transform', 'text-anchor', 'dominant-baseline', 'font-size', 'font-weight', 'marker-start',
  'marker-end', 'marker-mid', 'markerwidth', 'markerheight', 'refx', 'refy', 'orient', 'markerunits', 'preserveaspectratio',
];

// An attribute that can load something: url( pointing outside, in any attribute; in a style also image-set, image(,
// cross-fade, element(, src(, @ and CSS escapes, which can spell url without writing it.
const LOCAL = /url\(\s*#[\w-]+\s*\)/gi;
const external = (value: string) => /url\s*\(/i.test(value.replace(LOCAL, ''));
const loads = (name: string, value: string) => external(value)
  || name === 'style' && /image|cross-fade|element\s*\(|src\s*\(|@|\\|expression/i.test(value.replace(LOCAL, ''));

let purify: ReturnType<typeof DOMPurify> | null = null;
function sanitizer() {
  if (purify) return purify;
  purify = DOMPurify(window);
  purify.addHook('uponSanitizeAttribute', (_, data) => {
    if (loads(data.attrName, data.attrValue)) data.keepAttr = false;
  });
  return purify;
}

let scenes = 0;

export function clean(src: string): DocumentFragment {
  const fragment = sanitizer().sanitize(src, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS, ALLOW_DATA_ATTR: true, RETURN_DOM_FRAGMENT: true });
  // Controls are fixed up afterwards: removing a node while DOMPurify visits it makes it skip the following ones.
  fragment.querySelectorAll('input:not([type="range"])').forEach(input => input.remove());
  fragment.querySelectorAll('button').forEach(button => button.setAttribute('type', 'button'));
  const prefix = `scena${++scenes}-`;
  fragment.querySelectorAll('[id]').forEach(el => { el.id = prefix + el.id; });
  fragment.querySelectorAll('*').forEach(el => [...el.attributes].forEach(a => {
    const value = a.value.replace(LOCAL, ref => ref.replace(/#\s*/, '#' + prefix));
    if (value !== a.value) a.value = value;
  }));
  return fragment;
}
