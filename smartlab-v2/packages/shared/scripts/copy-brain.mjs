import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const srcBrainDir = path.join(pkgRoot, 'src', 'brain');
const distBrainDir = path.join(pkgRoot, 'dist', 'brain');

mkdirSync(distBrainDir, { recursive: true });

for (const file of readdirSync(srcBrainDir)) {
  if (file.endsWith('.mjs') || file.endsWith('.d.mts') || file.endsWith('.d.ts')) {
    copyFileSync(path.join(srcBrainDir, file), path.join(distBrainDir, file));
  }
}
