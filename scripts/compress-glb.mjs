/**
 * Draco-compresses GLB models in place: node scripts/compress-glb.mjs public/models/<name>.glb ...
 * The scripts that build models do it by themselves.
 */
import fs from 'node:fs';
import { compressGlb } from './lib/dracoGlb.mjs';

for (const file of process.argv.slice(2)) {
  const before = fs.readFileSync(file);
  const after = await compressGlb(before);
  if (after.length < before.length) fs.writeFileSync(file, after);
  console.log(`${file}: ${Math.round(before.length / 1024)} -> ${Math.round(Math.min(after.length, before.length) / 1024)} kB`);
}
