import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function runNpmSync(args) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'npm';
  const fullArgs = isWin ? ['/d', '/s', '/c', 'npm', ...args] : args;
  const res = spawnSync(cmd, fullArgs, { cwd: rootDir, stdio: 'inherit' });
  if (res.error) throw res.error;
  if (res.status !== 0) process.exit(res.status ?? 1);
}

function spawnNpm(args, env) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'npm';
  const fullArgs = isWin ? ['/d', '/s', '/c', 'npm', ...args] : args;
  return spawn(cmd, fullArgs, { cwd: rootDir, env, stdio: ['ignore', 'inherit', 'inherit'] });
}

runNpmSync(['run', 'build:shared']);

const apiEnv = {
  ...process.env,
  PORT: process.env.PORT || '3333',
  HOST: process.env.HOST || '0.0.0.0',
};
const webEnv = { ...process.env };

const apiProc = spawnNpm(['run', 'dev', '-w', 'apps/api'], apiEnv);
const webProc = spawnNpm(['run', 'dev', '-w', 'apps/web'], webEnv);

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (apiProc.pid) apiProc.kill();
  if (webProc.pid) webProc.kill();
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

apiProc.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 1);
});
webProc.on('exit', (code) => {
  if (!shuttingDown) shutdown(code ?? 1);
});
