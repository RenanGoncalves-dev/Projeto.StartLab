import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain } from 'electron';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { SaraBrain } from './brain/saraBrain.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const brain = new SaraBrain({ nomeUsuario: 'Renan' });
const audioCache = new Map();
let falaAtiva = null;

const VOZES_NEURAIS = new Set([
  'pt-BR-FranciscaNeural',
  'pt-BR-ThalitaMultilingualNeural',
  'pt-BR-AntonioNeural',
]);

async function sintetizarNeural(texto, vozSolicitada) {
  const voz = VOZES_NEURAIS.has(vozSolicitada) ? vozSolicitada : 'pt-BR-ThalitaMultilingualNeural';
  const cacheKey = `${voz}::${texto}`;
  if (audioCache.has(cacheKey)) {
    return { ok: true, audioBase64: audioCache.get(cacheKey), mime: 'audio/mpeg', engine: 'neural-cache', voz };
  }

  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voz, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(texto);
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    if (!buffer.length) {
      return { ok: false, engine: 'empty' };
    }
    const audioBase64 = buffer.toString('base64');
    if (audioCache.size > 60) {
      const oldest = audioCache.keys().next().value;
      audioCache.delete(oldest);
    }
    audioCache.set(cacheKey, audioBase64);
    return { ok: true, audioBase64, mime: 'audio/mpeg', engine: 'neural', voz };
  } catch (err) {
    return { ok: false, engine: 'error', message: String(err?.message ?? err) };
  }
}

function falarLinuxFallback(texto) {
  if (falaAtiva) {
    try {
      falaAtiva.kill();
    } catch {
      // ignora
    }
    falaAtiva = null;
  }
  try {
    falaAtiva = spawn('spd-say', ['-l', 'pt-BR', '-r', '10', texto], {
      stdio: 'ignore',
      detached: false,
    });
    falaAtiva.on('error', () => {
      falaAtiva = null;
    });
    falaAtiva.on('exit', () => {
      falaAtiva = null;
    });
    return { ok: true, engine: 'spd-say' };
  } catch {
    return { ok: false, engine: 'none' };
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 660,
    backgroundColor: '#030712',
    title: 'S.A.R.A 2.0 — Núcleo de Voz (IA Própria + Voz Neural)',
    icon: path.resolve(__dirname, '../build/icon.png'),
    webPreferences: {
      preload: path.resolve(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setMenuBarVisibility(false);
  win.loadFile(path.resolve(__dirname, 'index.html'));
}

ipcMain.handle('sara:conversar', (_event, texto) => {
  return brain.conversar(String(texto ?? ''));
});

ipcMain.handle('sara:estado', () => {
  return {
    estadoCasa: brain.obterEstadoCasa(),
    intents: brain.listarIntents(),
  };
});

ipcMain.handle('sara:aprender', (_event, payload) => {
  const { frase, intentId } = payload ?? {};
  const ok = brain.aprenderFrase(String(frase ?? ''), String(intentId ?? ''));
  return { ok, intents: brain.listarIntents() };
});

ipcMain.handle('sara:falar-neural', async (_event, payload) => {
  const { texto, voz } = payload ?? {};
  return sintetizarNeural(String(texto ?? ''), String(voz ?? ''));
});

ipcMain.handle('sara:falar-sistema', (_event, texto) => {
  return falarLinuxFallback(String(texto ?? ''));
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
