import mammoth from 'mammoth';
import { docView, sectionize } from './markdown';
import type { Desk, Viewer } from '.';

// docx: the sheet on a desk. Mammoth turns it into HTML, sections come from the headings.
export async function docxView(data: ArrayBuffer, desk: Desk): Promise<Viewer> {
  const { value } = await mammoth.convertToHtml({ arrayBuffer: data });
  const box = document.createElement('article');
  box.className = 'md';
  box.innerHTML = value;
  return docView(sectionize(box), desk);
}
