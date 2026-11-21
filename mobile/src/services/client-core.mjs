// mobile/src/services/client-core.mjs: Mobile client network and HMAC protocol implementation.
// Zero runtime dependencies. Node 20+ and React Native compatible.

import crypto from 'node:crypto';

export function clientSignRequest({
  deviceId,
  deviceSecret,
  method = 'GET',
  path: reqPath = '/',
  body = '',
  timestamp = Date.now()
}) {
  const ts = String(timestamp);
  const bodyHash = crypto.createHash('sha256').update(body || '').digest('hex');
  const canonical = `${method.toUpperCase()}\n${reqPath}\n${ts}\n${bodyHash}`;
  const signature = crypto.createHmac('sha256', deviceSecret).update(canonical).digest('hex');

  return {
    'content-type': 'application/json',
    'x-cockpit-device': deviceId,
    'x-cockpit-timestamp': ts,
    'x-cockpit-token': deviceSecret,
    'x-cockpit-signature': signature
  };
}

export class CockpitClient {
  constructor({ host, port = 4317, deviceId, deviceName = 'Android Mobile' }) {
    this.host = host;
    this.port = port;
    this.deviceId = deviceId || `android-${crypto.randomBytes(4).toString('hex')}`;
    this.deviceName = deviceName;
    this.deviceSecret = null;
    this.fingerprint = null;
    this.machineName = null;
  }

  baseUrl() {
    return `http://${this.host}:${this.port}`;
  }

  async pair(code) {
    const url = `${this.baseUrl()}/api/v1/pair`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        code,
        deviceId: this.deviceId,
        deviceName: this.deviceName
      })
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Pairing failed with status ${res.status}`);
    }

    this.deviceSecret = data.deviceSecret;
    this.fingerprint = data.fingerprint;
    this.machineName = data.machineName;

    return {
      success: true,
      deviceId: this.deviceId,
      deviceSecret: this.deviceSecret,
      fingerprint: this.fingerprint,
      machineName: this.machineName
    };
  }

  async request(method, path, body = null) {
    if (!this.deviceSecret) throw new Error('Client is not paired');

    const bodyStr = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : '';
    const headers = clientSignRequest({
      deviceId: this.deviceId,
      deviceSecret: this.deviceSecret,
      method,
      path,
      body: bodyStr,
      timestamp: Date.now()
    });

    const res = await fetch(`${this.baseUrl()}${path}`, {
      method,
      headers,
      body: bodyStr || undefined
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Request failed with status ${res.status}`);
    }
    return data;
  }

  async getMachine() {
    return this.request('GET', '/api/v1/machine');
  }

  async getProjects() {
    const res = await this.request('GET', '/api/v1/projects');
    return res.projects || [];
  }

  async getProject(id) {
    const res = await this.request('GET', `/api/v1/projects/${id}`);
    return res.project;
  }

  async getSnapshot() {
    return this.request('GET', '/api/v1/snapshot');
  }

  async getScanStatus() {
    return this.request('GET', '/api/v1/scan-status');
  }
}
