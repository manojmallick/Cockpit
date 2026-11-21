// mobile/src/types.ts: Type definitions for the Cockpit mobile Android client.

export type HealthStatus = 'attention' | 'watch' | 'ok';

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
  name: string;
  path: string;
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
