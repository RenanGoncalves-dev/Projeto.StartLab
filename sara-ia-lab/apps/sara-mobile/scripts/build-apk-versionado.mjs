/**
 * Build versionado obrigatorio de APK Android para a S.A.R.A Mobile.
 * Nunca sobrescreve um APK existente: sempre incrementa SemVer + versionCode no build.gradle.
 *
 * Uso:
 *   node scripts/build-apk-versionado.mjs              (usa versao atual se ainda nao existe)
 *   node scripts/build-apk-versionado.mjs --bump patch (incrementa patch + versionCode)
 *   node scripts/build-apk-versionado.mjs --bump minor (incrementa minor + versionCode)
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(__dirname, '..');
const pkgPath = path.join(appDir, 'package.json');
const androidDir = path.join(appDir, 'android');
const gradlePath = path.join(androidDir, 'app', 'build.gradle');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
const releasesDir = path.resolve(appDir, '../../releases/apk');

function resolveAndroidEnv() {
  const env = { ...process.env };
  if (!env.ANDROID_HOME) {
    const candidatos = [
      path.join(os.homedir(), 'android-sdk'),
      path.join(os.homedir(), 'Android', 'Sdk'),
      '/usr/lib/android-sdk',
    ];
    for (const dir of candidatos) {
      if (existsSync(path.join(dir, 'platforms'))) {
        env.ANDROID_HOME = dir;
        env.ANDROID_SDK_ROOT = dir;
        break;
      }
    }
  }
  return env;
}

const buildEnv = resolveAndroidEnv();

function runStep(cmd, args, cwd) {
  const isWin = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  const res = spawnSync(cmd, args, { cwd, env: buildEnv, stdio: 'inherit', shell: isWin });
  if (res.error) throw res.error;
  if (res.status !== 0) process.exit(res.status ?? 1);
}

function bumpSemver(version, tipo) {
  const [maj, min, pat] = version.split('.').map((n) => Number(n) || 0);
  if (tipo === 'major') return `${maj + 1}.0.0`;
  if (tipo === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

const bumpIdx = process.argv.indexOf('--bump');
const bumpType = bumpIdx !== -1 ? process.argv[bumpIdx + 1] : null;

const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
if (bumpType) {
  pkg.version = bumpSemver(pkg.version, bumpType);
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  console.log(`Versao atualizada em package.json -> v${pkg.version}`);
}

const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const gradleCmd = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';

runStep(npmCmd, ['run', 'sync:brain'], appDir);

if (!existsSync(androidDir)) {
  runStep(npxCmd, ['cap', 'add', 'android'], appDir);
}

// Garante permissao de microfone no AndroidManifest.xml
if (existsSync(manifestPath)) {
  let manifest = readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('android.permission.RECORD_AUDIO')) {
    manifest = manifest.replace(
      '<uses-permission android:name="android.permission.INTERNET" />',
      '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.RECORD_AUDIO" />'
    );
    writeFileSync(manifestPath, manifest, 'utf8');
  }
}

// Atualiza versionCode e versionName no build.gradle
let versionCode = 1;
if (existsSync(gradlePath)) {
  let gradle = readFileSync(gradlePath, 'utf8');
  const matchCode = gradle.match(/versionCode\s+(\d+)/);
  versionCode = matchCode ? Number(matchCode[1]) + (bumpType ? 1 : 0) : 1;
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${pkg.version}"`);
  writeFileSync(gradlePath, gradle, 'utf8');
}

const hoje = new Date().toISOString().slice(0, 10).replaceAll('-', '');
const buildTag = String(versionCode).padStart(3, '0');
const apkName = `SARA-Mobile-v${pkg.version}-b${buildTag}-${hoje}.apk`;
mkdirSync(releasesDir, { recursive: true });
const targetApk = path.join(releasesDir, apkName);

if (existsSync(targetApk)) {
  console.error(`Erro: ${apkName} ja existe! Use --bump patch ou --bump minor para gerar uma nova versao.`);
  process.exit(1);
}

runStep(npxCmd, ['cap', 'sync', 'android'], appDir);
runStep(gradleCmd, ['assembleDebug', '--no-daemon'], androidDir);

const builtApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!existsSync(builtApk)) {
  throw new Error(`APK nao encontrado em ${builtApk}`);
}

copyFileSync(builtApk, targetApk);
console.log(`APK versionado gerado com sucesso: ${targetApk} (${statSync(targetApk).size} bytes)`);
