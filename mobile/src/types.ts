// mobile/src/types.ts: Type definitions for the Cockpit mobile Android client.

export type HealthStatus = 'attention' | 'watch' | 'ok';

export interface ScreenStatus {
  installed: boolean;
  rustdeskId: string | null;
  directIp: string;
  directPort: number;
  screenUri: string | null;
  downloadUri: string;
  marketUri: string;
  setupDoc: string;
}

export interface MachineInfo {
  hostname: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  uptime: number;
  projectsCount: number;
  agentMode: boolean;
  pairedDevicesCount: number;
  timestamp: string;
  screen?: ScreenStatus;
}

export interface Flag {
  key: string;
  severity: 'high' | 'warn' | 'info';
  label: string;
  evidence?: string;
}

export interface AgentSession {
  agent: 'claude' | 'codex' | 'antigravity';
  account?: string;
  sessionFile?: string;
  startTime: string;
  endTime?: string;
  durationMs?: number;
  filesTouched: string[];
  commandsRun: string[];
  claimedOutcome?: string;
}

export interface ProjectSummary {
  id: string;
  identityKey?: string;
  name: string;
  path: string;
  remote?: string | null;
  owner?: string;
  health: HealthStatus;
  branch?: string;
  uncommittedCount: number;
  uncommittedFiles?: string[];
  flagsCount: number;
  flags?: Flag[];
  sessionsCount: number;
  lastActive?: string;
}

export interface MachineCopy {
  machineId: string;
  machineName: string;
  projectId: string;
  path: string;
  branch: string | null;
  ahead: number;
  behind: number;
  dirtyCount: number;
  lastCommit?: {
    hash?: string;
    message?: string;
    author?: string;
    date?: string;
  } | null;
  health: HealthStatus;
  flags?: Flag[];
}

export interface DivergenceFlag {
  level: 'high' | 'warn' | 'info';
  code: string;
  label: string;
  evidence?: string;
}

export interface AggregatedProject {
  identityKey: string;
  name: string;
  remote?: string | null;
  copiesCount: number;
  latestMachine: { id: string; name: string } | null;
  latestCommit?: {
    hash?: string;
    message?: string;
    author?: string;
    date?: string;
  } | null;
  health: HealthStatus;
  divergenceFlags: DivergenceFlag[];
  copies: MachineCopy[];
}

export interface ProjectDetail extends ProjectSummary {
  remoteUrl?: string;
  ahead?: number;
  behind?: number;
  lastCommit?: {
    hash: string;
    message: string;
    author: string;
    date: string;
  };
  sessions: AgentSession[];
  safeCommands?: string[];
}

export interface PairedMachine {
  id: string;
  name: string;
  host: string;
  port: number;
  deviceId: string;
  deviceSecret: string;
  fingerprint: string;
  lastConnectedAt?: string;
}

export interface PairingPayload {
  host: string;
  port: number;
  code: string;
  fingerprint?: string;
}

export interface SnapshotResponse {
  scannedAt: string;
  projects: ProjectSummary[];
  machine?: MachineInfo;
}

export interface ApprovalRequest {
  id: string;
  sessionId: string;
  projectId: string;
  agent: string;
  command: string;
  diff?: string | null;
  createdAt: string;
  expiresAt: string;
  machineId?: string;
  machineName?: string;
}

export interface SessionSummary {
  id: string;
  projectId: string;
  agent: string;
  status: 'running' | 'waiting_approval' | 'completed' | 'stopped' | 'failed';
  startTime: string;
  endTime?: string | null;
  hasPendingApproval: boolean;
}

export interface AuditLogEntry {
  timestamp: string;
  approvalId?: string | null;
  projectId: string;
  agent: string;
  command: string;
  decision: 'auto_allow' | 'approved' | 'rejected' | 'deny_policy' | 'timed_out';
  deviceId?: string | null;
  reason?: string | null;
}

export interface IdeStatus {
  connected: boolean;
  id?: string | null;
  name?: string | null;
  version?: string | null;
  activeFile?: string | null;
  lastHeartbeat?: string | null;
}

export interface DiagnosticItem {
  file: string;
  line: number;
  col?: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface TaskRunResult {
  success: boolean;
  exitCode: number;
  task: string;
  command: string;
  rawOutput: string;
  squeezedOutput: string;
  durationMs: number;
}

export interface VerificationFlag {
  level: 'high' | 'warn' | 'info';
  code: string;
  label: string;
  evidence?: string;
}

export interface VerificationResult {
  success: boolean;
  exitCode: number;
  status: 'verified' | 'failed' | 'mismatch';
  flags: VerificationFlag[];
  command: string;
  durationMs: number;
  squeezedOutput: string;
  rawOutput?: string;
}

export interface VerificationHistoryEntry {
  timestamp: string;
  projectId: string;
  commitHash?: string | null;
  command: string;
  success: boolean;
  exitCode: number;
  durationMs: number;
  agentClaim?: string | null;
  status: string;
  flags?: VerificationFlag[];
}

export interface VerificationTrend {
  totalRuns: number;
  lastRunSuccess?: boolean | null;
  lastGoodRun?: VerificationHistoryEntry | null;
  regressionNotice?: string | null;
}

export interface VerificationRunResponse {
  ok: boolean;
  result: VerificationResult;
  flags: VerificationFlag[];
  trend: VerificationTrend;
}

export interface VerificationHistoryResponse {
  projectId: string;
  history: VerificationHistoryEntry[];
  trend: VerificationTrend;
}

