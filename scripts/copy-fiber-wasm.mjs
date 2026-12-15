import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'node_modules', '@nervosnetwork', 'fiber-js', 'dist', 'index.js');
const target = join(root, 'public', 'vendor', 'fiber-js.mjs');

if (!existsSync(source)) {
  throw new Error(`Missing ${source}. Run npm install first.`);
}

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log(`Copied Fiber WASM runtime to ${target}`);
