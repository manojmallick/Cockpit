// agent-logs.mjs: Read-only session log reader for AI coding agents.
// Supports Claude Code (two accounts / config dirs), Codex, and Antigravity/Gemini.
// Zero runtime dependencies. Node 20+. Plain ESM JavaScript.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const HOME = os.homedir();

// Helpers to sanitize and parse JSON safely
function safeJsonParse(str) {
  try { return JSON.parse(str); } catch { return null; }
}

function normalizePath(p) {
  if (!p) return '';
  return path.resolve(p).replace(/\\/g, '/').toLowerCase();
}

/**
 * Parses lines from a Claude Code session JSONL file.
 */
export function parseClaudeSession(lines, accountLabel = '') {
  let sessionId = null;
  let accountUuid = null;
  let projectPath = null;
  let start = null;
  let end = null;
  const filesTouched = new Set();
  const commandsRun = new Set();
  let claimedOutcome = null;

  for (const raw of lines) {
    if (!raw || !raw.trim()) continue;
    const obj = safeJsonParse(raw);
    if (!obj) continue;

    if (obj.type === 'session-owner') {
      if (obj.sessionId) sessionId = obj.sessionId;
      if (obj.accountUuid) accountUuid = obj.accountUuid;
    }

    if (obj.sessionId && !sessionId) sessionId = obj.sessionId;
    if (obj.cwd && !projectPath) projectPath = obj.cwd;

    const ts = obj.timestamp || obj.created_at;
    if (ts) {
      if (!start || ts < start) start = ts;
      if (!end || ts > end) end = ts;
    }

    // Tool use detection
    const tu = obj.tool_use || (obj.attachment && obj.attachment.tool_use);
    if (tu) {
      if (tu.name === 'Bash' && tu.command) {
        commandsRun.add(String(tu.command).trim());
      } else if ((tu.name === 'Edit' || tu.name === 'Write' || tu.name === 'Patch') && tu.file_path) {
        filesTouched.add(String(tu.file_path).trim());
      }
    }

    // Assistant response / outcome
    if (obj.renderedRole === 'assistant' && obj.content && typeof obj.content === 'string') {
      claimedOutcome = obj.content.trim().slice(0, 300);
    }
  }

  if (!sessionId && !projectPath && !start) return null;

  const account = accountLabel
    ? (accountUuid ? `${accountLabel} (${accountUuid})` : accountLabel)
    : (accountUuid || 'default');

  return {
    sessionId: sessionId || 'unknown',
    agent: 'Claude Code',
    account,
    projectPath: projectPath || '',
    start: start || null,
    end: end || start || null,
    commandsRun: [...commandsRun],
    filesTouched: [...filesTouched],
    claimedOutcome: claimedOutcome || null
  };
}

/**
 * Parses lines from a Codex session JSONL file.
 */
export function parseCodexSession(lines) {
  let sessionId = null;
  let account = null;
  let projectPath = null;
  let model = null;
  let start = null;
  let end = null;
  const filesTouched = new Set();
  const commandsRun = new Set();
  let claimedOutcome = null;

  for (const raw of lines) {
    if (!raw || !raw.trim()) continue;
    const obj = safeJsonParse(raw);
    if (!obj) continue;

    const ts = obj.timestamp || obj.created_at;
    if (ts) {
      if (!start || ts < start) start = ts;
      if (!end || ts > end) end = ts;
    }

    if (obj.type === 'session_meta' && obj.payload) {
      const p = obj.payload;
      sessionId = p.session_id || p.id || sessionId;
      projectPath = p.cwd || projectPath;
      account = p.creator_account_id || p.creator_user_id || account;
      if (p.model_provider) model = p.model_provider;
    }

    if (obj.type === 'turn_context' && obj.payload) {
      if (obj.payload.model) model = obj.payload.model;
      if (obj.payload.cwd && !projectPath) projectPath = obj.payload.cwd;
    }

    if (obj.type === 'call') {
      const name = obj.name;
      const args = obj.args || {};
      if ((name === 'exec' || name === 'bash') && args.command) {
        commandsRun.add(String(args.command).trim());
      } else if ((name === 'file_edit' || name === 'patch' || name === 'write') && (args.path || args.file_path)) {
        filesTouched.add(String(args.path || args.file_path).trim());
      }
    }

    if (obj.type === 'response' && typeof obj.content === 'string') {
      claimedOutcome = obj.content.trim().slice(0, 300);
    }
  }

  if (!sessionId && !projectPath && !start) return null;

  return {
    sessionId: sessionId || 'unknown',
    agent: 'Codex',
    account: account || 'default',
    model: model || null,
    projectPath: projectPath || '',
    start: start || null,
    end: end || start || null,
    commandsRun: [...commandsRun],
    filesTouched: [...filesTouched],
    claimedOutcome: claimedOutcome || null
  };
}

/**
 * Parses lines from an Antigravity transcript JSONL file.
 */
export function parseAntigravitySession(lines, conversationId = 'unknown', targetProjectPath = '') {
  let projectPath = targetProjectPath;
  let model = null;
  let start = null;
  let end = null;
  const filesTouched = new Set();
  const commandsRun = new Set();
  let claimedOutcome = null;

  for (const raw of lines) {
    if (!raw || !raw.trim()) continue;
    const obj = safeJsonParse(raw);
    if (!obj) continue;

    const ts = obj.created_at || obj.timestamp;
    if (ts) {
      if (!start || ts < start) start = ts;
      if (!end || ts > end) end = ts;
    }

    if (obj.model && !model) model = obj.model;

    // Detect workspace path if not already found
    if (!projectPath && obj.content && typeof obj.content === 'string') {
      const m = obj.content.match(/Active Workspaces:\s*\n-\s*([^\n\r]+)/);
      if (m) projectPath = m[1].trim();
    }

    if (Array.isArray(obj.tool_calls)) {
      for (const call of obj.tool_calls) {
        const name = call.name;
        const args = typeof call.args === 'string' ? safeJsonParse(call.args) || {} : (call.args || {});
        if (name === 'run_command' && args.CommandLine) {
          commandsRun.add(String(args.CommandLine).replace(/^"|"$/g, '').trim());
        } else if ((name === 'write_file' || name === 'edit_file') && args.Path) {
          filesTouched.add(String(args.Path).replace(/^"|"$/g, '').trim());
        }
      }
    }

    if (obj.type !== 'USER_INPUT' && obj.source !== 'USER_EXPLICIT' && typeof obj.content === 'string' && obj.content.trim()) {
      claimedOutcome = obj.content.trim().slice(0, 300);
    }
  }

  if (!start && !claimedOutcome && commandsRun.size === 0) return null;

  return {
    sessionId: conversationId,
    agent: 'Antigravity',
    account: 'Google Deepmind',
    model: model || 'gemini',
    projectPath: projectPath || '',
    start: start || null,
    end: end || start || null,
    commandsRun: [...commandsRun],
    filesTouched: [...filesTouched],
    claimedOutcome: claimedOutcome || null
  };
}

let antigravityCache = null;
let antigravityCacheTime = 0;
let codexCache = null;
let codexCacheTime = 0;

function getAllCodexSessions(baseDir) {
  const now = Date.now();
  if (codexCache && now - codexCacheTime < 30000) return codexCache;
  const byProject = new Map();
  if (!fs.existsSync(baseDir)) {
    codexCache = byProject;
    codexCacheTime = now;
    return byProject;
  }
  const candidateFiles = [];
  try {
    const years = fs.readdirSync(baseDir).filter((y) => /^\d{4}$/.test(y));
    for (const y of years.slice(-1)) {
      const yDir = path.join(baseDir, y);
      const months = fs.readdirSync(yDir).filter((m) => /^\d{2}$/.test(m));
      for (const m of months.slice(-1)) {
        const mDir = path.join(yDir, m);
        const days = fs.readdirSync(mDir).filter((d) => /^\d{2}$/.test(d));
        for (const d of days.slice(-3)) {
          const dDir = path.join(mDir, d);
          const fList = fs.readdirSync(dDir).filter((f) => f.endsWith('.jsonl'));
          for (const f of fList.slice(-5)) candidateFiles.push(path.join(dDir, f));
        }
      }
    }
  } catch {}

  for (const file of candidateFiles.slice(-15)) {
    try {
      const content = fs.readFileSync(file, 'utf8');
      const lines = content.split('\n');
      const s = parseCodexSession(lines);
      if (s && s.projectPath) {
        const norm = normalizePath(s.projectPath);
        if (!byProject.has(norm)) byProject.set(norm, []);
        byProject.get(norm).push(s);
      }
    } catch {}
  }
  codexCache = byProject;
  codexCacheTime = now;
  return byProject;
}

function getAllAntigravitySessions(brainDir) {
  const now = Date.now();
  if (antigravityCache && now - antigravityCacheTime < 30000) return antigravityCache;
  const byProject = new Map();
  if (!fs.existsSync(brainDir)) {
    antigravityCache = byProject;
    antigravityCacheTime = now;
    return byProject;
  }
  let convDirs = [];
  try {
    convDirs = fs.readdirSync(brainDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name);
  } catch { return byProject; }

  for (const convId of convDirs.slice(-15)) {
    const transcriptPath = path.join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl');
    if (!fs.existsSync(transcriptPath)) continue;
    try {
      const content = fs.readFileSync(transcriptPath, 'utf8');
      const lines = content.split('\n');
      const s = parseAntigravitySession(lines, convId);
      if (s && s.projectPath) {
        const norm = normalizePath(s.projectPath);
        if (!byProject.has(norm)) byProject.set(norm, []);
        byProject.get(norm).push(s);
      }
    } catch {}
  }
  antigravityCache = byProject;
  antigravityCacheTime = now;
  return byProject;
}

/**
 * Scans Claude Code project directories for a given project path.
 */
function getClaudeSessionsForProject(targetPath, searchDirs = []) {
  const normTarget = normalizePath(targetPath);
  const sessions = [];
  const expectedDirName = normTarget.replace(/\//g, '-');

  for (const { dir, label } of searchDirs) {
    if (!fs.existsSync(dir)) continue;

    const candidates = [
      expectedDirName,
      expectedDirName.replace(/^-/, ''),
      '-' + expectedDirName.replace(/^-/, '')
    ];

    let fullPDir = null;
    for (const c of candidates) {
      const p = path.join(dir, c);
      if (fs.existsSync(p)) { fullPDir = p; break; }
    }

    if (!fullPDir) {
      let projectDirs = [];
      try {
        projectDirs = fs.readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory())
          .map((e) => e.name);
      } catch { continue; }
      for (const pName of projectDirs) {
        if (pName.endsWith(expectedDirName) || pName.includes(path.basename(targetPath))) {
          fullPDir = path.join(dir, pName);
          break;
        }
      }
    }

    if (!fullPDir || !fs.existsSync(fullPDir)) continue;

    let files = [];
    try {
      files = fs.readdirSync(fullPDir).filter((f) => f.endsWith('.jsonl'));
    } catch { continue; }

    for (const f of files.slice(-5)) {
      try {
        const content = fs.readFileSync(path.join(fullPDir, f), 'utf8');
        const lines = content.split('\n');
        const s = parseClaudeSession(lines, label);
        if (s) {
          s.projectPath = targetPath;
          sessions.push(s);
        }
      } catch {}
    }
  }
  return sessions;
}

/**
 * Scans Codex sessions for a given project path.
 */
function getCodexSessionsForProject(targetPath, baseDir) {
  const normTarget = normalizePath(targetPath);
  const byProject = getAllCodexSessions(baseDir);
  return byProject.get(normTarget) || [];
}

/**
 * Scans Antigravity brain sessions for a given project path.
 */
function getAntigravitySessionsForProject(targetPath, brainDir) {
  const normTarget = normalizePath(targetPath);
  const byProject = getAllAntigravitySessions(brainDir);
  return byProject.get(normTarget) || [];
}

/**
 * Aggregates all agent sessions for a project across Claude Code, Codex, and Antigravity.
 */
export function getProjectSessions(projectPath, options = {}) {
  const normPath = path.resolve(projectPath);

  // Claude Code directories to inspect
  const claudeDirs = options.claudeProjectsDirs
    ? options.claudeProjectsDirs.map((d, i) => ({ dir: d, label: `claude-${i + 1}` }))
    : [
        { dir: path.join(HOME, '.claude', 'projects'), label: 'personal' },
        { dir: path.join(HOME, '.claude-work', 'projects'), label: 'work' },
        { dir: path.join(normPath, '.claude', 'projects'), label: 'project-local' }
      ];

  const codexDir = options.codexSessionsDir || path.join(HOME, '.codex', 'sessions');
  const antigravityDir = options.antigravityBrainDir || path.join(HOME, '.gemini', 'antigravity', 'brain');

  const claudeSessions = getClaudeSessionsForProject(normPath, claudeDirs);
  const codexSessions = getCodexSessionsForProject(normPath, codexDir);
  const antigravitySessions = getAntigravitySessionsForProject(normPath, antigravityDir);

  const all = [...claudeSessions, ...codexSessions, ...antigravitySessions];
  all.sort((a, b) => String(b.start || '').localeCompare(String(a.start || '')));

  return all.slice(0, options.limit || 20);
}
