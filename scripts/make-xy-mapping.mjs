/**
 * Random X/Y condition key for blind expert scoring, balanced within each category.
 *   node scripts/make-xy-mapping.mjs --seed 20261207 --out <key.json>
 * The key file is for the study administrator only; never give it to evaluators.
 */
import fs from 'node:fs';
import { QUESTION_SET } from '../src/lib/evaluationQuestions.js';
const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const seed = Number(arg('--seed')), out = arg('--out');
if (!Number.isInteger(seed) || !out) throw new Error('Use --seed <integer> --out <file>');
if (fs.existsSync(out)) throw new Error('Key file already exists; keep the original key');
let s = seed >>> 0;
const rand = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const mapping = [];
for (const cat of ['A', 'B', 'C', 'D']) {
  const ids = shuffle(QUESTION_SET.filter(q => q.category === cat).map(q => q.id));
  const ragFirst = Math.floor(ids.length / 2) + (ids.length % 2 && rand() < 0.5 ? 1 : 0);
  ids.forEach((id, i) => mapping.push(i < ragFirst ? { id, X: 'rag', Y: 'no-rag' } : { id, X: 'no-rag', Y: 'rag' }));
}
mapping.sort((a, b) => a.id.localeCompare(b.id));
const key = { createdAt: new Date().toISOString(), seed, method: 'mulberry32; per-category shuffle; half of each category shows RAG as X', mapping };
fs.writeFileSync(out, JSON.stringify(key, null, 2) + '\n');
console.log(`X=rag ${mapping.filter(m => m.X === 'rag').length}/60`, Object.fromEntries(['A','B','C','D'].map(c => [c, mapping.filter(m => m.id[0] === c && m.X === 'rag').length])));
