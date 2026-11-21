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

export async function fetchSessions(machine: PairedMachine): Promise<SessionSummary[]> {
  const res = await signedFetch<{ sessions: SessionSummary[] }>(machine, 'GET', '/api/v1/sessions');
  return res.sessions || [];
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


