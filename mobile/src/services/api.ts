// mobile/src/services/api.ts: Typed API client for Cockpit server using WebCrypto HMAC signing.
// Compatible with React Native (Expo) and Node 20+.

import type { MachineInfo, ProjectSummary, ProjectDetail, PairedMachine, SnapshotResponse } from '../types';

async function sha256Hex(data: string): Promise<string> {
  const enc = new TextEncoder();
  const buf = await globalThis.crypto.subtle.digest('SHA-256', enc.encode(data || ''));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256Hex(secret: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createSignedHeaders(
  machine: PairedMachine,
  method: string,
  reqPath: string,
  body: string = '',
  timestamp: number = Date.now()
): Promise<Record<string, string>> {
  const ts = String(timestamp);
  const bodyHash = await sha256Hex(body);
  const canonical = `${method.toUpperCase()}\n${reqPath}\n${ts}\n${bodyHash}`;
  const signature = await hmacSha256Hex(machine.deviceSecret, canonical);

  return {
    'content-type': 'application/json',
    'x-cockpit-device': machine.deviceId,
    'x-cockpit-timestamp': ts,
    'x-cockpit-token': machine.deviceSecret,
    'x-cockpit-signature': signature
  };
}

export async function pairMachine({
  host,
  port = 4317,
  code,
  deviceId,
  deviceName = 'Android Mobile'
}: {
  host: string;
  port?: number;
  code: string;
  deviceId?: string;
  deviceName?: string;
}): Promise<PairedMachine> {
  const effectiveDeviceId = deviceId || `android-${Math.random().toString(36).substring(2, 10)}`;
  const cleanCode = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const url = `http://${host}:${port}/api/v1/pair`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      code: cleanCode,
      deviceId: effectiveDeviceId,
      deviceName
    })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Pairing failed: ${res.status}`);
  }

  return {
    id: `${host}:${port}`,
    name: data.machineName || host,
    host,
    port,
    deviceId: effectiveDeviceId,
    deviceSecret: data.deviceSecret,
    fingerprint: data.fingerprint,
    lastConnectedAt: new Date().toISOString()
  };
}

export async function signedFetch<T>(
  machine: PairedMachine,
  method: string,
  reqPath: string,
  body?: any
): Promise<T> {
  const bodyStr = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : '';
  const headers = await createSignedHeaders(machine, method, reqPath, bodyStr);
  const url = `http://${machine.host}:${machine.port}${reqPath}`;

  const res = await fetch(url, {
    method,
    headers,
    body: bodyStr || undefined
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request ${method} ${reqPath} failed: ${res.status}`);
  }
  return data as T;
}

export async function fetchMachineInfo(machine: PairedMachine): Promise<MachineInfo> {
  return signedFetch<MachineInfo>(machine, 'GET', '/api/v1/machine');
}

export async function fetchProjects(machine: PairedMachine): Promise<ProjectSummary[]> {
  const res = await signedFetch<{ count: number; projects: ProjectSummary[] }>(machine, 'GET', '/api/v1/projects');
  return res.projects || [];
}

export async function fetchProjectDetail(machine: PairedMachine, projectId: string): Promise<ProjectDetail> {
  const res = await signedFetch<{ project: ProjectDetail }>(machine, 'GET', `/api/v1/projects/${encodeURIComponent(projectId)}`);
  return res.project;
}

export async function fetchSnapshot(machine: PairedMachine): Promise<SnapshotResponse> {
  return signedFetch<SnapshotResponse>(machine, 'GET', '/api/v1/snapshot');
}

export async function triggerRescan(machine: PairedMachine): Promise<{ ok: boolean; message: string }> {
  return signedFetch<{ ok: boolean; message: string }>(machine, 'POST', '/api/v1/rescan');
}
