// Buduje dane wyszukiwarki: data/docs.json, data/emb.bin, data/meta.json
// + kopiuje model (onnx pocięty na części <50 MB) i pliki runtime do app/.
// Użycie: node tools/build-data.mjs --records zatwierdzone-notatki.json (lub starsze --kb ../kb).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { pipeline, env } from '@huggingface/transformers';

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(here, '../web');
const args = process.argv.slice(2);
const INCLUDE_SENSITIVE = args.includes('--include-sensitive');
const kbIdx = args.indexOf('--kb');
const KB = kbIdx >= 0 ? path.resolve(args[kbIdx + 1]) : path.resolve(APP, '../../kb');
const recordsArg = args.indexOf('--records');
if (recordsArg >= 0 && !args[recordsArg + 1]) throw new Error('Podaj plik rekordów po --records.');
const recordsFile = recordsArg >= 0 ? path.resolve(args[recordsArg + 1]) : null;
const MODEL = 'Xenova/multilingual-e5-small';
const bundledModel = path.join(APP, 'models', MODEL);
const MODEL_CACHE = path.join(here, '.cache-models');
const PART_SIZE = 45 * 1024 * 1024;

// ---------- 1. model download (once) ----------
const mdir = path.join(MODEL_CACHE, MODEL);
const files = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'onnx/model_quantized.onnx'];
for (const f of files) {
  const p = path.join(mdir, f);
  if (fs.existsSync(p)) continue;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const local = path.join(bundledModel, f);
  if (fs.existsSync(local)) { fs.copyFileSync(local, p); continue; }
  const partsPath = path.join(bundledModel, 'onnx/parts.json');
  if (f.endsWith('.onnx') && fs.existsSync(partsPath)) {
    const { parts } = JSON.parse(fs.readFileSync(partsPath, 'utf8'));
    for (const part of parts) fs.appendFileSync(p, fs.readFileSync(path.join(bundledModel, 'onnx', part)));
    continue;
  }
  console.log('pobieram', f);
  const r = await fetch(`https://huggingface.co/${MODEL}/resolve/main/${f}`);
  if (!r.ok) throw new Error('download failed ' + f);
  fs.writeFileSync(p, Buffer.from(await r.arrayBuffer()));
}

// ---------- 2. documents ----------
const chunks = recordsFile ? [] : JSON.parse(fs.readFileSync(path.join(KB, 'chunks.json'), 'utf8'));
const links = recordsFile ? [] : JSON.parse(fs.readFileSync(path.join(KB, 'links.json'), 'utf8'));
const kept = chunks.filter(c => INCLUDE_SENSITIVE || !c.sensitive);

const docs = [];
if (recordsFile) {
  const records = JSON.parse(fs.readFileSync(recordsFile, 'utf8'));
  if (!Array.isArray(records) || !records.length) throw new Error('Plik musi zawierać co najmniej jedną zatwierdzoną notatkę.');
  const used = new Set();
  for (const record of records) {
    const { title, text, prompt, url, src } = record;
    if (typeof title !== 'string' || !title.trim() || typeof text !== 'string' || !text.trim())
      throw new Error('Każda notatka musi mieć tytuł i treść.');
    const key = title.trim().toLowerCase().replace(/\s+/g, ' ');
    const id = 'notatka-' + createHash('sha256').update(key).digest('hex').slice(0, 20);
    if (used.has(id)) throw new Error('Powtórzony tytuł: ' + title);
    used.add(id);
    if (url) {
      const target = new URL(url);
      if (target.protocol !== 'https:' || target.username || target.password ||
          ['docs.google.com', 'drive.google.com'].includes(target.hostname))
        throw new Error('Podaj publiczny adres źródła dla: ' + title);
    }
    if ([text, prompt].some(value => /https?:\/\/(?:docs|drive)\.google\.com(?:[/:?#]|$)/i.test(value || '')))
      throw new Error('Usuń prywatny adres dokumentu z notatki: ' + title);
    docs.push({ id, k: 'c', title: title.trim(), text: text.trim(), summary: text.trim().split('\n')[0],
      ...(src ? { src } : {}), ...(prompt ? { prompt } : {}), ...(url ? { url } : {}) });
  }
}

for (const c of kept) {
  docs.push({
    id: c.id, k: 'c', title: c.title, summary: c.summary, text: c.text, type: c.type,
    tags: c.tags || [], src: c.source_file, url: c.webViewLink, section: c.section || '',
    also: (c.also_in || []).map(a => ({ src: a.source_file, url: a.webViewLink })), words: c.words,
  });
}
for (const l of links) {
  const strip = t => String(t || '').replace(/https?:\/\/\S+/gi, '').replace(/\s{2,}/g, ' ').trim();
  const ctx = strip(l.context && l.context !== l.url ? l.context : '');
  const title = strip(l.title);
  const what = strip(l.what || '');
  const tags = [];
  if (l.category) tags.push(l.category);
  for (const t of (l.lists || [])) if (t && !tags.includes(t)) tags.push(t);
  const listLine = (l.lists || []).map(x => 'Z listy: ' + x).join('\n');
  docs.push({
    id: l.id, k: 'l', title, summary: ctx || (what ? what : `Strona ${l.domain}`),
    text: [what, ctx, listLine, l.section ? 'Znaleziony w: ' + l.section : ''].filter(Boolean).join('\n'), type: 'link',
    tags, src: l.source_file, url: l.url, section: l.section || '',
    docUrl: l.webViewLink, domain: l.domain, what, also: [],
  });
}

const passage = d => d.k === 'l'
  ? `passage: ${d.title}. ${d.what ? d.what + '. ' : ''}${d.tags.join(', ')}. ${d.summary}. ${d.section}`
  : `passage: ${d.title}. ${d.section ? d.section.split(' › ').slice(-1)[0] + '. ' : ''}${d.text}${d.prompt ? ' Prompt do skopiowania: ' + d.prompt : ''}`;

// ---------- 3. embeddings ----------
env.allowRemoteModels = false;
env.localModelPath = MODEL_CACHE + '/';
const extractor = await pipeline('feature-extraction', MODEL, { dtype: 'q8' });
const DIM = 384;
const emb = new Int8Array(docs.length * DIM);
const scales = new Float32Array(docs.length);
const B = 16;
for (let i = 0; i < docs.length; i += B) {
  const batch = docs.slice(i, i + B).map(passage);
  const out = await extractor(batch, { pooling: 'mean', normalize: true });
  const data = out.data;
  for (let j = 0; j < batch.length; j++) {
    const v = data.subarray(j * DIM, (j + 1) * DIM);
    let m = 0; for (const x of v) m = Math.max(m, Math.abs(x));
    const s = m / 127; scales[i + j] = s;
    for (let k = 0; k < DIM; k++) emb[(i + j) * DIM + k] = Math.round(v[k] / s);
  }
  process.stdout.write(`\rembedding ${Math.min(i + B, docs.length)}/${docs.length}`);
}
console.log();

// ---------- 4. write data ----------
const D = path.join(APP, 'data');
fs.mkdirSync(D, { recursive: true });
// binary: [Float32 scales * N][Int8 emb * N*DIM]
const buf = Buffer.concat([Buffer.from(scales.buffer), Buffer.from(emb.buffer)]);
fs.writeFileSync(path.join(D, 'emb.bin'), buf);
fs.writeFileSync(path.join(D, 'docs.json'), JSON.stringify(docs, null, 2) + '\n');
const version = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
fs.writeFileSync(path.join(D, 'meta.json'), JSON.stringify({
  version, model: MODEL, dim: DIM, count: docs.length, chunks: recordsFile ? docs.length : kept.length, links: links.length,
  includeSensitive: INCLUDE_SENSITIVE, queryPrefix: 'query: ',
}, null, 1) + '\n');

// ---------- 5. model files into app/models (onnx split) ----------
if (!recordsFile) {
const outM = path.join(APP, 'models', MODEL);
fs.rmSync(outM, { recursive: true, force: true });
fs.mkdirSync(path.join(outM, 'onnx'), { recursive: true });
for (const f of files.slice(0, 4)) fs.copyFileSync(path.join(mdir, f), path.join(outM, f));
const onnx = fs.readFileSync(path.join(mdir, 'onnx/model_quantized.onnx'));
const parts = [];
for (let off = 0, n = 0; off < onnx.length; off += PART_SIZE, n++) {
  const name = `model_quantized.onnx.part${n}`;
  fs.writeFileSync(path.join(outM, 'onnx', name), onnx.subarray(off, off + PART_SIZE));
  parts.push(name);
}
fs.writeFileSync(path.join(outM, 'onnx', 'parts.json'), JSON.stringify({ size: onnx.length, parts }));

// ---------- 6. runtime (transformers.js + onnxruntime wasm) ----------
const V = path.join(APP, 'vendor');
fs.mkdirSync(V, { recursive: true });
const dist = path.join(here, 'node_modules/@huggingface/transformers/dist');
for (const f of ['transformers.min.js', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'])
  fs.copyFileSync(path.join(dist, f), path.join(V, f));

}

// ---------- 7. bump service worker version (so phones fetch the new data/app) ----------
const swPath = path.join(APP, 'sw.js');
fs.writeFileSync(swPath, fs.readFileSync(swPath, 'utf8').replace(/const VERSION = '[^']*';/, `const VERSION = 'v4-${version}';`));

console.log(`OK: ${docs.length} dokumentów, emb.bin ${(buf.length / 1024).toFixed(0)} KB, wersja ${version}`);
