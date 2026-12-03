import { inferNodeKeyFromRole } from './protocol.js';
import { SmartLabBleTransport } from './bleTransport.js';
import { SmartLabWifiTransport } from './wifiTransport.js';

const MODE_STORAGE_KEY = 'smartlab_transport_mode';

export class SmartLabClient {
  constructor() {
    this.ble = new SmartLabBleTransport();
    this.wifi = new SmartLabWifiTransport();
    this.mode = this.loadMode();
    this.peerMacByNode = {};
  }

  loadMode() {
    const saved = localStorage.getItem(MODE_STORAGE_KEY);
    return saved === 'wifi' ? 'wifi' : 'ble';
  }

  setMode(mode) {
    this.mode = mode === 'wifi' ? 'wifi' : 'ble';
    localStorage.setItem(MODE_STORAGE_KEY, this.mode);
    return this.mode;
  }

  updateKnownPeers(meshData) {
    if (!meshData) return;
    if (meshData.self?.mac && meshData.self?.role) {
      const selfKey = inferNodeKeyFromRole(meshData.self.role);
      if (selfKey) this.peerMacByNode[selfKey] = meshData.self.mac;
    }
    if (Array.isArray(meshData.peers)) {
      for (const peer of meshData.peers) {
        const key = inferNodeKeyFromRole(peer.role);
        if (key && peer.mac) {
          this.peerMacByNode[key] = peer.mac;
        }
      }
    }
  }

  getFirstBleHub() {
    const connected = Object.keys(this.ble.getConnectedNodes());
    return connected.length > 0 ? connected[0] : null;
  }

  async sendBleOrMesh(nodeKey, bleCmd, missingMessage) {
    if (this.ble.isConnected(nodeKey)) {
      return this.ble.sendCommand(nodeKey, bleCmd);
    }

    // Fallback via ESP-NOW caso outro ESP da rede SmartLab esteja conectado por BLE
    const hubKey = this.getFirstBleHub();
    const targetMac = this.peerMacByNode[nodeKey];
    if (hubKey && targetMac) {
      return this.ble.sendCommand(hubKey, `mesh:send:${targetMac}:${bleCmd}`);
    }

    throw new Error(missingMessage);
  }

  async sendUnified(nodeKey, bleCmd, wifiPath, wifiMethod = 'GET') {
    if (this.mode === 'wifi') {
      return this.wifi.request(nodeKey, wifiPath, wifiMethod);
    }
    return this.sendBleOrMesh(
      nodeKey,
      bleCmd,
      `Conecte o nó "${nodeKey}" por BLE (ou descubra o MAC dele no ESP-NOW).`
    );
  }

  async sendViaBle(nodeKey, bleCmd) {
    return this.sendBleOrMesh(
      nodeKey,
      bleCmd,
      `Conecte "${nodeKey}" por Bluetooth (BLE) para a SARA controlar.`
    );
  }

  tvStatus() {
    return this.sendUnified('tv', 'status', '/api/status', 'GET');
  }

  tvCommand(btn) {
    return this.sendUnified('tv', `tv:${btn}`, `/api/command?btn=${encodeURIComponent(btn)}`, 'POST');
  }

  tvType(text, delayMs) {
    return this.sendUnified(
      'tv',
      `tv:type:${delayMs}:${text}`,
      `/api/type?text=${encodeURIComponent(text)}&delay=${delayMs}`,
      'POST'
    );
  }

  tvTypeStop() {
    return this.sendUnified('tv', 'tv:type_stop', '/api/type-stop', 'POST');
  }

  buzzerSongs() {
    return this.sendUnified('tv', 'buzzer:songs', '/api/buzzer/songs', 'GET');
  }

  buzzerPlay(id) {
    return this.sendUnified('tv', `buzzer:play:${id}`, `/api/buzzer/play?id=${encodeURIComponent(id)}`, 'POST');
  }

  buzzerStop() {
    return this.sendUnified('tv', 'buzzer:stop', '/api/buzzer/stop', 'POST');
  }

  buzzerStatus() {
    return this.sendUnified('tv', 'buzzer:status', '/api/buzzer/status', 'GET');
  }

  tomadaStatus() {
    return this.sendUnified('tomada', 'status', '/status', 'GET');
  }

  tomadaOn() {
    return this.sendUnified('tomada', 'on', '/on', 'POST');
  }

  tomadaOff() {
    return this.sendUnified('tomada', 'off', '/off', 'POST');
  }

  tomadaToggle() {
    return this.sendUnified('tomada', 'toggle', '/toggle', 'POST');
  }

  tomadaStart(printSec, marginSec, postCalibSec, cooldownSec) {
    return this.sendUnified(
      'tomada',
      `start:${printSec},${marginSec},${postCalibSec},${cooldownSec}`,
      `/start?printSec=${printSec}&marginSec=${marginSec}&postCalibSec=${postCalibSec}&cooldownSec=${cooldownSec}`,
      'POST'
    );
  }

  tomadaNext() {
    return this.sendUnified('tomada', 'next', '/simulate_finish', 'POST');
  }

  tomadaAddTime(sec = 15) {
    return this.sendUnified('tomada', `add:${sec}`, `/add_time?sec=${sec}`, 'POST');
  }

  bocalStatus() {
    return this.sendUnified('bocal', 'status', '/status', 'GET');
  }

  bocalOn() {
    return this.sendUnified('bocal', 'on', '/on', 'POST');
  }

  bocalOff() {
    return this.sendUnified('bocal', 'off', '/off', 'POST');
  }

  bocalToggle() {
    return this.sendUnified('bocal', 'toggle', '/toggle', 'POST');
  }

  bocalTimer(sec) {
    return this.sendUnified('bocal', `timer:${sec}`, `/timer?sec=${sec}`, 'POST');
  }

  async meshDiscover(nodeKey) {
    const target = nodeKey || this.getFirstBleHub() || 'tv';
    const data = this.mode === 'wifi'
      ? await this.wifi.request(target, '/api/mesh/discover', 'POST')
      : await this.ble.sendCommand(target, 'mesh:discover');
    this.updateKnownPeers(data);
    return data;
  }

  async meshPeers(nodeKey) {
    const target = nodeKey || this.getFirstBleHub() || 'tv';
    const data = this.mode === 'wifi'
      ? await this.wifi.request(target, '/api/mesh/peers', 'GET')
      : await this.ble.sendCommand(target, 'mesh:peers');
    this.updateKnownPeers(data);
    return data;
  }

  async meshSend(viaNodeKey, mac, cmd) {
    const target = viaNodeKey || this.getFirstBleHub() || 'tv';
    if (this.mode === 'wifi') {
      return this.wifi.request(
        target,
        `/api/mesh/send?mac=${encodeURIComponent(mac)}&cmd=${encodeURIComponent(cmd)}`,
        'POST'
      );
    }
    return this.ble.sendCommand(target, `mesh:send:${mac}:${cmd}`);
  }
}
