// mobile/src/services/api.ts: Typed API client for Cockpit server using WebCrypto HMAC signing.
// Compatible with React Native (Expo) and Node 20+.

import type {
  MachineInfo,
  ProjectSummary,
  ProjectDetail,
  PairedMachine,
  SnapshotResponse,
  ApprovalRequest,
  SessionSummary,
  AuditLogEntry,
  IdeStatus,
  DiagnosticItem,
  TaskRunResult,
  VerificationRunResponse,
  VerificationHistoryResponse,
  ScreenStatus
} from '../types';

let expoCrypto: any = null;
function getExpoCrypto(): any {
  if (globalThis.crypto && (globalThis.crypto as any).subtle) {
    return null;
  }
  if (expoCrypto === null) {
    try {
      // Lazy load expo-crypto in React Native environments where subtle is absent
      expoCrypto = require('expo-crypto');
    } catch {
      expoCrypto = false;
    }
  }
  return expoCrypto || null;
}

async function digestRaw(data: Uint8Array): Promise<Uint8Array> {
  const ec = getExpoCrypto();
  if (ec && typeof ec.digest === 'function') {
    const ab = await ec.digest(ec.CryptoDigestAlgorithm.SHA256, data);
    return new Uint8Array(ab);
  }
  if (globalThis.crypto && (globalThis.crypto as any).subtle && typeof (globalThis.crypto as any).subtle.digest === 'function') {
    const ab = await (globalThis.crypto as any).subtle.digest('SHA-256', data);
    return new Uint8Array(ab);
  }
  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    try {
      const nodeCrypto = require('node:crypto');
      const hash = nodeCrypto.createHash('sha256').update(Buffer.from(data)).digest();
      return new Uint8Array(hash);
    } catch {}
  }
  throw new Error('No cryptographic SHA-256 implementation available in this environment');
}

async function sha256Hex(data: string): Promise<string> {
  const ec = getExpoCrypto();
  if (ec && typeof ec.digestStringAsync === 'function') {
    return await ec.digestStringAsync(ec.CryptoDigestAlgorithm.SHA256, data || '');
  }
  const enc = new TextEncoder();
  const raw = await digestRaw(enc.encode(data || ''));
  return Array.from(raw).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256Hex(secret: string, data: string): Promise<string> {
  // 1. Try WebCrypto if available
  if (globalThis.crypto && (globalThis.crypto as any).subtle?.importKey && (globalThis.crypto as any).subtle?.sign) {
    try {
      const enc = new TextEncoder();
      const key = await (globalThis.crypto as any).subtle.importKey(
        'raw',
        enc.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const sigBuf = await (globalThis.crypto as any).subtle.sign('HMAC', key, enc.encode(data));
      return Array.from(new Uint8Array(sigBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fall through to RFC 2104
    }
  }

  // 2. Try Node crypto if available
  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    try {
      const nodeCrypto = require('node:crypto');
      return nodeCrypto.createHmac('sha256', secret).update(data).digest('hex');
    } catch {}
  }

  // 3. RFC 2104 HMAC-SHA256 via digestRaw (Expo Crypto on React Native)
  const enc = new TextEncoder();
  let keyBytes: any = enc.encode(secret);
  if (keyBytes.length > 64) {
    keyBytes = await digestRaw(keyBytes);
  }
  const kPad = new Uint8Array(64);
  kPad.set(keyBytes);

  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    ipad[i] = kPad[i] ^ 0x36;
    opad[i] = kPad[i] ^ 0x5c;
  }

  const msgBytes = enc.encode(data);
  const inner = new Uint8Array(64 + msgBytes.length);
  inner.set(ipad, 0);
  inner.set(msgBytes, 64);
  const innerHash = await digestRaw(inner);

  const outer = new Uint8Array(64 + 32);
  outer.set(opad, 0);
  outer.set(innerHash, 64);
  const outerHash = await digestRaw(outer);

  return Array.from(outerHash)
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
  const canonical = `${String(method || 'GET').toUpperCase()}\n${reqPath}\n${ts}\n${bodyHash}`;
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
  const cleanCode = String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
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

export async function fetchSessions(machine: PairedMachine): Promise<SessionSummary[]> {
  const res = await signedFetch<{ sessions: SessionSummary[] }>(machine, 'GET', '/api/v1/sessions');
  return res.sessions || [];
}

export async function startAgentSession(
  machine: PairedMachine,
  {
    projectId,
    agent = 'claude',
    command,
    args = []
  }: {
    projectId: string;
    agent?: string;
    command?: string;
    args?: string[];
  }
): Promise<{ success: boolean; session: any }> {
  return signedFetch<{ success: boolean; session: any }>(machine, 'POST', '/api/v1/sessions/start', {
    projectId,
    agent,
    command,
    args
  });
}

export async function stopAgentSession(
  machine: PairedMachine,
  sessionId: string
): Promise<{ success: boolean; reason?: string }> {
  return signedFetch<{ success: boolean; reason?: string }>(
    machine,
    'POST',
    `/api/v1/sessions/${encodeURIComponent(sessionId)}/stop`
  );
}

export async function fetchSessionOutput(
  machine: PairedMachine,
  sessionId: string
): Promise<{ session: any }> {
  return signedFetch<{ session: any }>(
    machine,
    'GET',
    `/api/v1/sessions/${encodeURIComponent(sessionId)}`
  );
}

export async function fetchApprovals(machine: PairedMachine): Promise<ApprovalRequest[]> {
  const res = await signedFetch<{ approvals: ApprovalRequest[] }>(machine, 'GET', '/api/v1/approvals');
  return (res.approvals || []).map((a) => ({
    ...a,
    machineId: machine.id,
    machineName: machine.name
  }));
}

export async function decideApproval(
  machine: PairedMachine,
  approvalId: string,
  decision: 'approve' | 'reject',
  reason?: string
): Promise<{ success: boolean; decision: string }> {
  return signedFetch<{ success: boolean; decision: string }>(
    machine,
    'POST',
    `/api/v1/approvals/${encodeURIComponent(approvalId)}/decide`,
    { decision, reason }
  );
}

export async function fetchAuditLog(
  machine: PairedMachine,
  limit: number = 50,
  projectId?: string
): Promise<AuditLogEntry[]> {
  const q = new URLSearchParams();
  if (limit) q.set('limit', String(limit));
  if (projectId) q.set('projectId', projectId);
  const path = `/api/v1/audit?${q.toString()}`;
  const res = await signedFetch<{ count: number; audit: AuditLogEntry[] }>(machine, 'GET', path);
  return res.audit || [];
}

export async function fetchIdeStatus(machine: PairedMachine): Promise<IdeStatus> {
  const res = await signedFetch<{ ide: IdeStatus }>(machine, 'GET', '/api/v1/ide/status');
  return res.ide;
}

export async function fetchDiagnostics(
  machine: PairedMachine,
  workspacePath?: string
): Promise<DiagnosticItem[]> {
  const q = workspacePath ? `?workspacePath=${encodeURIComponent(workspacePath)}` : '';
  const res = await signedFetch<{ diagnostics: DiagnosticItem[] }>(machine, 'GET', `/api/v1/ide/diagnostics${q}`);
  return res.diagnostics || [];
}

export async function openInIde(
  machine: PairedMachine,
  projectId: string,
  file: string,
  line: number = 1,
  col: number = 1
): Promise<{ success: boolean; commandId: string }> {
  return signedFetch<{ success: boolean; commandId: string }>(machine, 'POST', '/api/v1/ide/open-file', {
    projectId,
    file,
    line,
    col
  });
}

export async function openDiffInIde(
  machine: PairedMachine,
  projectId: string,
  file: string,
  left: string,
  right: string
): Promise<{ success: boolean; commandId: string }> {
  return signedFetch<{ success: boolean; commandId: string }>(machine, 'POST', '/api/v1/ide/open-diff', {
    projectId,
    file,
    left,
    right
  });
}

export async function runProjectTask(
  machine: PairedMachine,
  projectId: string,
  task: string = 'test',
  command: string | null = null,
  args: string[] = []
): Promise<TaskRunResult> {
  const res = await signedFetch<{ ok: boolean; result: TaskRunResult }>(machine, 'POST', '/api/v1/ide/run-task', {
    projectId,
    task,
    command,
    args
  });
  return res.result;
}

export async function runVerification(
  machine: PairedMachine,
  projectId: string,
  commandId?: string
): Promise<VerificationRunResponse> {
  return signedFetch<VerificationRunResponse>(machine, 'POST', '/api/v1/verification/run', {
    projectId,
    commandId
  });
}

export async function fetchVerificationHistory(
  machine: PairedMachine,
  projectId: string
): Promise<VerificationHistoryResponse> {
  return signedFetch<VerificationHistoryResponse>(
    machine,
    'GET',
    `/api/v1/verification/history/${encodeURIComponent(projectId)}`
  );
}

export async function fetchScreenStatus(machine: PairedMachine): Promise<ScreenStatus> {
  const res = await signedFetch<{ ok: boolean; screen: ScreenStatus }>(machine, 'GET', '/api/v1/screen/status');
  return res.screen;
}


