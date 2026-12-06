import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const origem = path.resolve(__dirname, '../../../packages/sara-ia-propria/src');
const destino = path.resolve(__dirname, '../www/brain');

mkdirSync(destino, { recursive: true });
cpSync(origem, destino, { recursive: true, force: true });
console.log(`Motor sara-ia-propria sincronizado no Mobile em ${destino}`);
