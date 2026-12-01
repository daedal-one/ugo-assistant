import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { copyFile, cp, mkdir } from 'node:fs/promises';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const vad = dirname(require.resolve('@ricky0123/vad-web'));
const ort = dirname(createRequire(join(vad, 'index.js')).resolve('onnxruntime-web/wasm'));
const target = new URL('../web/public/vad/', import.meta.url);
await mkdir(target, { recursive: true });
for (const file of ['vad.worklet.bundle.min.js', 'silero_vad_v5.onnx']) {
  await copyFile(join(vad, file), new URL(file, target));
}
for (const file of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) {
  await copyFile(join(ort, file), new URL(file, target));
}

// pdf.js: mappe dei caratteri e font standard, serviti da /pdfjs/.
const pdfjs = dirname(require.resolve('pdfjs-dist/package.json'));
for (const folder of ['cmaps', 'standard_fonts']) {
  await cp(join(pdfjs, folder), new URL(`../web/public/pdfjs/${folder}/`, import.meta.url), { recursive: true });
}
