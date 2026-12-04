import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_JDK_HOME = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'SmartLabTools', 'jdk17', 'jdk-17.0.21.1+2')
  : '';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const webDir = path.join(rootDir, 'apps', 'web');
const androidDir = path.join(webDir, 'android');

/**
 * Executa um comando de build de forma sincrona e interrompe o processo em caso de falha.
 */
function runStep(command, args, cwd, env) {
  const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(command);
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio: 'inherit',
    shell: isWinCmd,
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function resolveBuildEnv() {
  const env = { ...process.env };
  if (!env.JAVA_HOME && DEFAULT_JDK_HOME && existsSync(DEFAULT_JDK_HOME)) {
    env.JAVA_HOME = DEFAULT_JDK_HOME;
  }
  if (env.JAVA_HOME) {
    const javaBin = path.join(env.JAVA_HOME, 'bin');
    const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
    env[pathKey] = `${javaBin}${path.delimiter}${env[pathKey] ?? ''}`;
  }
  return env;
}

const webPkg = JSON.parse(readFileSync(path.join(webDir, 'package.json'), 'utf8'));
const version = String(webPkg.version ?? '').trim();
if (!version) {
  throw new Error('Campo "version" ausente em apps/web/package.json.');
}

const allowOverwrite = process.argv.includes('--overwrite');
const apkName = `SmartLab-v${version}-Central.apk`;
const targetApk = path.join(rootDir, apkName);

if (existsSync(targetApk) && !allowOverwrite) {
  console.error(
    `Erro: ${apkName} ja existe em ${rootDir}. Atualize a versao em apps/web/package.json (e build.gradle) ou use --overwrite.`
  );
  process.exit(1);
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const gradleCmd = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const buildEnv = resolveBuildEnv();

runStep(npmCmd, ['run', 'build:shared'], rootDir, buildEnv);
runStep(npmCmd, ['run', 'build', '-w', 'apps/web'], rootDir, buildEnv);
runStep(npxCmd, ['cap', 'sync', 'android'], webDir, buildEnv);
runStep(gradleCmd, ['assembleDebug', '--no-daemon'], androidDir, buildEnv);

const builtApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!existsSync(builtApk)) {
  throw new Error(`APK gerado nao encontrado em ${builtApk}`);
}

copyFileSync(builtApk, targetApk);
const sizeBytes = statSync(targetApk).size;
console.log(`APK gerado com sucesso: ${targetApk} (${sizeBytes} bytes)`);
