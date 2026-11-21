#!/usr/bin/env node
// Project Cockpit scanner: read-only. Collects git state, agent attribution,
// test/CI setup and heuristic red flags for every configured project.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getProjectSessions } from './agent-logs.mjs';
import { validateProjectSafeCommands } from './safe-commands.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const TEST_RE = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(py|go)$|(^|\/)test_[^/]*\.py$|Test\.java$/i;
const DOC_RE = /\.(md|txt|rst)$|(^|\/)docs?\//i;
const SECRET_RE = /(\.pem$|\.p12$|\.pfx$|\.key$|\.jks$|\.keystore$|service-account|credentials\.json$|(^|\/)\.env$|\.env\.(local|prod|production)$|(^|\/)id_rsa|google-cloud-key)/i;
const DEBUG_KEYSTORE_RE = /(^|\/)debug\.keystore$/i;
const AGENT_BRANCH_RE = /^(codex|claude|copilot|antigravity|gemini|cursor)\//i;

const AGENT_PATTERNS = [
  ['Claude', /co-authored-by:\s*(claude[^<\n]*)|generated with \[?claude code/i],
  ['Codex', /co-authored-by:\s*((?:codex|openai)[^<\n]*)|generated (?:with|by) (?:openai )?codex/i],
  ['Copilot', /co-authored-by:\s*(copilot[^<\n]*)|copilot-swe-agent|github-copilot/i],
  ['Gemini', /co-authored-by:\s*(gemini[^<\n]*)|antigravity/i],
  ['Cursor', /co-authored-by:\s*(cursor[^<\n]*)|cursoragent/i],
  ['Devin', /devin-ai|co-authored-by:\s*(devin[^<\n]*)/i],
];

function git(cwd, args, timeout = 20000) {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch { return null; }
}

const readText = (p, max = 200000) => { try { return fs.readFileSync(p, 'utf8').slice(0, max); } catch { return null; } };
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const sanitizeUrl = (u) => (u || '').replace(/\/\/[^@/\s]+@/, '//');

export function detectAgent(author, subject, body) {
  const text = `${author}\n${body}`;
  for (const [name, re] of AGENT_PATTERNS) {
    const m = text.match(re);
    if (m) {
      const model = (m.slice(1).find(Boolean) || '').trim().replace(/\s+/g, ' ');
      return { agent: name, model: model || null, via: 'trailer' };
    }
  }
  const mb = subject.match(/from [^\s]*?\/?((?:codex|claude|copilot|antigravity|gemini|cursor))\//i);
  if (mb) {
    const n = mb[1].toLowerCase();
    return { agent: n[0].toUpperCase() + n.slice(1), model: null, via: 'branch' };
  }
  return null;
}

// A deleted test only matters if the code it covered was NOT deleted in the same commit.
function stemOf(f) { return path.basename(f).replace(/\.(test|spec)(?=\.)/i, '').replace(/\.[^.]+$/, '').toLowerCase(); }
function orphanedDeletedTests(files) {
  const deletedSrcStems = new Set(files.filter((x) => x.s === 'D' && !TEST_RE.test(x.f)).map((x) => stemOf(x.f)));
  return files.filter((x) => x.s === 'D' && TEST_RE.test(x.f) && !deletedSrcStems.has(stemOf(x.f))).map((x) => x.f).slice(0, 5);
}

function parseLog(cwd, limit) {
  const SEP = '\x1f', REC = '\x1e';
  const out = git(cwd, ['log', '-n', String(limit), '--no-color', `--format=${REC}%H${SEP}%P${SEP}%cI${SEP}%an${SEP}%ae${SEP}%s${SEP}%b${SEP}`, '--name-status'], 45000);
  if (!out) return [];
  return out.split(REC).slice(1).map((rec) => {
    const [full, parents, date, author, authorEmail, subject, body, rest = ''] = rec.split(SEP);
    const files = rest.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const parts = l.split('\t'); return { s: parts[0][0], f: parts[parts.length - 1] };
    });
    const tests = files.filter((x) => TEST_RE.test(x.f));
    const src = files.filter((x) => !TEST_RE.test(x.f) && !DOC_RE.test(x.f));
    const a = detectAgent(author, subject, body || '');
    return {
      hash: full.slice(0, 8), full, date, author, authorEmail, subject: subject.slice(0, 200),
      merge: (parents || '').trim().split(/\s+/).filter(Boolean).length > 1,
      agent: a?.agent || null, model: a?.model || null, agentVia: a?.via || null,
      files: files.length, testFiles: tests.length, srcFiles: src.length,
      // A commit that deletes 15+ files is a bulk revert/cleanup, not a quietly dropped test.
      testsDeleted: files.filter((x) => x.s === 'D').length >= 15 ? [] : orphanedDeletedTests(files),
    };
  });
}

function parseStatus(cwd) {
  const st = git(cwd, ['status', '--porcelain=v1', '--untracked-files=normal'], 40000);
  const res = { total: 0, modified: 0, untracked: 0, deleted: 0, staged: 0, modeOnly: 0, binary: 0, added: 0, removed: 0, topDirs: [] };
  if (st == null) return { ...res, error: true };
  const dirs = {};
  for (const line of st.split('\n')) {
    if (!line.trim()) continue;
    const x = line[0], y = line[1], p = line.slice(3).replace(/^"|"$/g, '');
    res.total++;
    if (x === '?' && y === '?') res.untracked++;
    else if (x === 'D' || y === 'D') res.deleted++;
    else res.modified++;
    if (x !== ' ' && x !== '?') res.staged++;
    const top = p.includes('/') ? p.split('/')[0] + '/' : '(root)';
    dirs[top] = (dirs[top] || 0) + 1;
  }
  res.topDirs = Object.entries(dirs).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([d, n]) => ({ dir: d, count: n }));
  const ns = git(cwd, ['diff', '--numstat'], 40000);
  if (ns) for (const line of ns.split('\n')) {
    const [a, d] = line.split('\t');
    if (a === undefined || d === undefined) continue;
    if (a === '-' && d === '-') res.binary++;
    else if (a === '0' && d === '0') res.modeOnly++;
    else { if (/^\d+$/.test(a)) res.added += +a; if (/^\d+$/.test(d)) res.removed += +d; }
  }
  return res;
}

function readme(cwd) {
  const t = readText(path.join(cwd, 'README.md'), 20000);
  if (!t) return null;
  for (const block of t.split(/\n\s*\n/)) {
    const b = block.trim();
    if (!b || /^(#|!\[|\[!\[|<|---|```|\|)/.test(b)) continue;
    return b.replace(/\s+/g, ' ').slice(0, 400);
  }
  return null;
}

function excerpt(cwd, file, lines = 25) {
  const t = readText(path.join(cwd, file), 30000);
  if (!t) return null;
  return { file, text: t.split('\n').filter((l) => l.trim()).slice(0, lines).join('\n').slice(0, 2500) };
}

function repoSetup(cwd) {
  const pkgText = readText(path.join(cwd, 'package.json'));
  let pkg = null; try { pkg = pkgText ? JSON.parse(pkgText) : null; } catch {}
  const scripts = pkg?.scripts || {};
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const stack = [];
  if (pkg) stack.push('node');
  for (const d of ['next', 'expo', 'react', 'electron', 'vite', 'vitest', 'typescript']) if (deps[d]) stack.push(d);
  if (exists(path.join(cwd, 'turbo.json'))) stack.push('turbo');
  if (exists(path.join(cwd, 'pnpm-workspace.yaml'))) stack.push('pnpm-workspace');
  for (const [f, n] of [['pom.xml', 'java'], ['build.gradle', 'gradle'], ['pyproject.toml', 'python'], ['Cargo.toml', 'rust'], ['Package.swift', 'swift'], ['android', 'android'], ['ios', 'ios'], ['Dockerfile', 'docker'], ['supabase', 'supabase']]) if (exists(path.join(cwd, f))) stack.push(n);
  const verifyScripts = {};
  for (const k of ['test', 'lint', 'typecheck', 'build', 'e2e']) if (scripts[k]) verifyScripts[k] = scripts[k].slice(0, 160);
  let workflows = [];
  try { workflows = fs.readdirSync(path.join(cwd, '.github', 'workflows')).filter((f) => /\.ya?ml$/.test(f)); } catch {}
  const contextFiles = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.github/copilot-instructions.md', 'PROJECT_CONTEXT.md', 'gen-context.config.json', 'PROJECT_MAP.md']
    .filter((f) => exists(path.join(cwd, f)));
  let topMd = [];
  try { topMd = fs.readdirSync(cwd).filter((f) => /\.md$/i.test(f)).slice(0, 40); } catch {}
  let docsCount = 0;
  try { docsCount = fs.readdirSync(path.join(cwd, 'docs')).length; } catch {}
  const inheritedContext = [];
  { let dir = path.dirname(cwd);
    for (let i = 0; i < 3; i++) {
      for (const f of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) if (exists(path.join(dir, f))) inheritedContext.push({ file: f, dir: path.basename(dir) || dir });
      const up = path.dirname(dir); if (up === dir) break; dir = up;
    } }
  const agentDirs = ['.claude', '.codex', '.cursor', '.gemini', '.antigravity'].filter((f) => exists(path.join(cwd, f)));
  return { stack, verifyScripts, workflows, contextFiles, inheritedContext, topMd, docsCount, agentDirs, hasTestScript: !!scripts.test, isNode: !!pkg };
}

function daysSince(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 86400000 : null; }

function computeFlags(p, cfg) {
  const f = [];
  const add = (level, code, message, evidence) => f.push({ level, code, message, ...(evidence ? { evidence } : {}) });
  if (!p.git.isRepo) {
    add('high', 'no-git', 'Not a git repository: no history, no diffs, no way to verify what any agent changed. Run git init and commit a baseline.');
    return f;
  }
  const g = p.git, s = p.setup, d = g.dirty;
  if (d.error) add('warn', 'scan-error', 'git status failed or timed out: dirty-file numbers are unavailable for this project.');
  if (g.trackedSecrets.length) add('high', 'secret-tracked', 'Credential-like file is tracked by git. Treat it as exposed: rotate it and purge it from history.', g.trackedSecrets.slice(0, 5));
  if (g.trackedDebugKeystores?.length) add('info', 'debug-keystore', 'A debug.keystore is tracked. That is normal for Android/React Native debug builds; just make sure the release keystore is never committed.', g.trackedDebugKeystores);
  const real = Math.max(0, d.total - d.modeOnly);
  const mostlyBinary = d.modified > 0 && d.binary >= 0.7 * d.modified;
  if (mostlyBinary && real >= 50) add('warn', 'dirty-binary', `${real} uncommitted files, ${d.binary} of them binary asset changes (images/audio/etc.), so line-level review is not possible. Confirm they were intended.`, d.topDirs.map((x) => `${x.dir} (${x.count})`));
  else if (real >= 200) add('high', 'dirty-huge', `${real} files have uncommitted changes. Agent work this large cannot be verified until committed in reviewable pieces.`, d.topDirs.map((x) => `${x.dir} (${x.count})`));
  else if (!mostlyBinary && real >= 50) add('warn', 'dirty-large', `${real} files have uncommitted changes.`, d.topDirs.map((x) => `${x.dir} (${x.count})`));
  if (d.modeOnly >= 20 && d.modeOnly >= 0.5 * d.total) add('info', 'dirty-mode-only', `${d.modeOnly} of ${d.total} changed files are file-mode-only changes (likely noise; consider core.fileMode=false).`);
  const ds = daysSince(g.lastCommit?.date);
  if (real >= 10 && ds != null && ds >= 7) add('warn', 'uncommitted-stale', `${real} uncommitted files while the last commit is ${Math.round(ds)} days old.`);
  if (s.isNode && !s.hasTestScript) add('warn', 'no-test-script', 'No "test" script in package.json: nothing to run to prove the work is correct.');
  if (s.hasTestScript && s.workflows.length === 0) add('warn', 'no-ci', 'Has tests but no CI workflow, so "passing" is only what an agent or you ran locally.');
  if (!g.identity.name && !g.identity.email) add('info', 'identity-unresolved', 'The scan could not resolve git user.email for this repo (no repo-level setting, and no global one visible to the scanner). Check `git config user.email` before the next commit.');
  else {
    const lastHuman = g.recent.find((c) => !c.merge);
    if (lastHuman && g.identity.email && lastHuman.authorEmail && lastHuman.authorEmail.toLowerCase() !== g.identity.email.toLowerCase())
      add('info', 'identity-differs', `Next commit here would be authored as ${g.identity.email}, but the last commit was authored as ${lastHuman.authorEmail}. Fine if intended; a risk when you juggle several GitHub accounts.`);
  }
  if (!s.contextFiles.some((x) => /CLAUDE|AGENTS|GEMINI|copilot/i.test(x)) && !(s.inheritedContext || []).length) add('info', 'no-agent-instructions', 'No CLAUDE.md / AGENTS.md / GEMINI.md / copilot-instructions.md: agents start each session without project rules.');
  if (AGENT_BRANCH_RE.test(g.branch || '')) add('info', 'on-agent-branch', `Checked out on an agent branch (${g.branch}); the work may not be on main yet.`);
  if (g.ahead > 0) add('info', 'unpushed', `${g.ahead} commit(s) not pushed to upstream.`);
  if (g.hasRemote && g.noUpstream) add('info', 'no-upstream', 'Current branch has no upstream tracking branch.');
  if (ds != null && ds > cfg.staleDays) add('info', 'stale-repo', `No commits for ${Math.round(ds)} days.`);
  const rc = g.recent.filter((c) => !c.merge);
  const removed = rc.filter((c) => c.testsDeleted.length);
  if (removed.length) add('warn', 'tests-removed', `${removed.length} recent commit(s) deleted test files: check these were intended.`, removed.slice(0, 4).map((c) => `${c.hash} ${c.testsDeleted[0]}`));
  const agentFeat = rc.filter((c) => c.agent && /^(feat|fix|perf|refactor)(\(|:|!)/i.test(c.subject) && c.srcFiles > 0);
  const noTests = agentFeat.filter((c) => c.testFiles === 0);
  if (agentFeat.length >= 5 && noTests.length / agentFeat.length >= 0.8) add('warn', 'agent-no-tests', `Heuristic: ${noTests.length} of ${agentFeat.length} agent feat/fix commits changed no test files.`, noTests.slice(0, 3).map((c) => `${c.hash} ${c.subject.slice(0, 60)}`));
  const empty = rc.filter((c) => c.files === 0);
  if (empty.length) add('info', 'empty-commits', `${empty.length} recent non-merge commit(s) changed no files.`, empty.slice(0, 3).map((c) => `${c.hash} ${c.subject.slice(0, 60)}`));
  return f;
}

function agentSummary(recent, signals) {
  const m = {};
  const now = Date.now();
  for (const c of recent) {
    if (!c.agent) continue;
    const a = (m[c.agent] ||= { agent: c.agent, commits: 0, last7d: 0, last30d: 0, withTests: 0, models: {}, lastSeen: c.date });
    a.commits++;
    const age = (now - new Date(c.date).getTime()) / 86400000;
    if (age <= 7) a.last7d++;
    if (age <= 30) a.last30d++;
    if (c.testFiles > 0) a.withTests++;
    if (c.model) a.models[c.model] = (a.models[c.model] || 0) + 1;
    if (c.date > a.lastSeen) a.lastSeen = c.date;
  }
  for (const s of signals) if (!m[s]) m[s] = { agent: s, commits: 0, last7d: 0, last30d: 0, withTests: 0, models: {}, lastSeen: null, signalOnly: true };
  return Object.values(m).sort((a, b) => b.commits - a.commits);
}

const SENSITIVE_NAME_RE = /cert|env|secret|key|credential|firebase|token|keystore/i;
function scanWorkspace(proj, base) {
  let entries = [];
  try { entries = fs.readdirSync(proj.path, { withFileTypes: true }); } catch {}
  const docs = [], siblings = [];
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(proj.path, e.name);
    try {
      if (e.isFile() && /\.(md|pdf|docx?|txt)$/i.test(e.name)) { const st = fs.statSync(full); docs.push({ name: e.name, size: st.size, mtime: st.mtime.toISOString() }); }
      else if (e.isDirectory() && !exists(path.join(full, '.git'))) siblings.push(e.name);
    } catch {}
  }
  docs.sort((a, b) => b.mtime.localeCompare(a.mtime));
  const setup = repoSetup(proj.path);
  setup.safeCommands = validateProjectSafeCommands(proj.safeCommands || []);
  const sensitive = siblings.filter((n) => SENSITIVE_NAME_RE.test(n));
  const flags = [];
  if (sensitive.length) flags.push({ level: 'warn', code: 'sensitive-folders', message: 'Folders with certificate / environment / key-like names sit next to the repos. Contents were not inspected. Keep them out of git and out of agents\' reach.', evidence: sensitive });
  if (!setup.contextFiles.some((x) => /CLAUDE|AGENTS|GEMINI/i.test(x))) flags.push({ level: 'info', code: 'no-agent-instructions', message: 'No workspace-level CLAUDE.md / AGENTS.md.' });
  return { ...base, summary: `Workspace folder that holds ${docs.length} planning/status documents and sits next to the project repos.`, setup: { ...setup, stack: [] }, git: { isRepo: false, dirty: { total: 0, modeOnly: 0, topDirs: [] } },
    workspace: { docs: docs.slice(0, 60), docCount: docs.length, latestDocAt: docs[0]?.mtime || null, siblings, sensitive }, agents: [], agentSessions: getProjectSessions(proj.path, { limit: 10 }), hints: [], flags, health: flags.some((f) => f.level === 'warn') ? 'watch' : 'ok' };
}

function scanProject(proj, cfg) {
  const base = { id: proj.id, name: proj.name, group: proj.group, path: proj.path, client: proj.client || null, kind: proj.kind || 'repo' };
  if (!exists(proj.path)) return { ...base, missing: true, flags: [{ level: 'high', code: 'missing', message: 'Folder not found on this machine.' }], health: 'attention' };
  if (proj.kind === 'workspace') return scanWorkspace(proj, base);
  const inRepo = git(proj.path, ['rev-parse', '--show-toplevel'])?.trim();
  const isRepo = !!inRepo && path.resolve(inRepo) === path.resolve(proj.path);
  const setup = repoSetup(proj.path);
  setup.safeCommands = validateProjectSafeCommands(proj.safeCommands || []);
  const out = { ...base, summary: readme(proj.path), setup, hints: [excerpt(proj.path, 'CHANGELOG.md'), excerpt(proj.path, 'WORK_LOG.md')].filter(Boolean), git: { isRepo } };
  if (isRepo) {
    const remotes = (git(proj.path, ['remote', '-v']) || '').split('\n').filter((l) => l.includes('(fetch)'));
    const origin = remotes.find((l) => l.startsWith('origin')) || remotes[0] || '';
    const recent = parseLog(proj.path, cfg.recentCommits);
    const lastCommit = recent[0] || null;
    const ab = (git(proj.path, ['rev-list', '--left-right', '--count', '@{u}...HEAD']) || '').trim().split(/\s+/);
    const branches = (git(proj.path, ['branch', '-a', '--format=%(refname:short)']) || '').split('\n').map((b) => b.trim().replace(/^origin\//, '')).filter(Boolean);
    const branchAgents = [...new Set(branches.map((b) => (b.match(AGENT_BRANCH_RE) || [])[1]).filter(Boolean).map((n) => n[0].toUpperCase() + n.slice(1).toLowerCase()))];
    const signals = [...new Set([
      ...branchAgents,
      ...(setup.contextFiles.includes('CLAUDE.md') || setup.agentDirs.includes('.claude') ? ['Claude'] : []),
      ...(setup.contextFiles.includes('AGENTS.md') || setup.agentDirs.includes('.codex') ? ['Codex'] : []),
      ...(setup.contextFiles.includes('.github/copilot-instructions.md') ? ['Copilot'] : []),
      ...(setup.contextFiles.includes('GEMINI.md') ? ['Gemini'] : []),
    ])];
    out.git = {
      isRepo,
      remote: sanitizeUrl(origin.split(/\s+/)[1] || ''),
      hasRemote: !!origin,
      branch: (git(proj.path, ['rev-parse', '--abbrev-ref', 'HEAD']) || '').trim(),
      commitCount: Number((git(proj.path, ['rev-list', '--count', 'HEAD']) || '0').trim()),
      identity: {
        name: (git(proj.path, ['config', 'user.name']) || '').trim(),
        email: (git(proj.path, ['config', 'user.email']) || '').trim(),
        scope: (git(proj.path, ['config', '--local', 'user.email']) || '').trim() ? 'repo' : ((git(proj.path, ['config', 'user.email']) || '').trim() ? 'global' : 'none'),
      },
      noUpstream: ab.length < 2 || ab.some((x) => !/^\d+$/.test(x)),
      behind: ab.length === 2 && /^\d+$/.test(ab[0]) ? +ab[0] : 0,
      ahead: ab.length === 2 && /^\d+$/.test(ab[1]) ? +ab[1] : 0,
      lastCommit, recent,
      dirty: parseStatus(proj.path),
      trackedSecrets: (git(proj.path, ['ls-files']) || '').split('\n').filter((x) => x && SECRET_RE.test(x) && !DEBUG_KEYSTORE_RE.test(x)),
      trackedDebugKeystores: (git(proj.path, ['ls-files']) || '').split('\n').filter((x) => x && DEBUG_KEYSTORE_RE.test(x)),
      agentSignals: signals,
    };
    out.agents = agentSummary(recent, signals);
  } else {
    out.agents = [];
    out.git.dirty = { total: 0, modified: 0, untracked: 0, deleted: 0, staged: 0, modeOnly: 0, binary: 0, added: 0, removed: 0, topDirs: [] };
  }
  out.agentSessions = getProjectSessions(proj.path, { limit: 10 });
  out.flags = computeFlags(out, cfg);
  out.health = out.flags.some((x) => x.level === 'high') ? 'attention' : out.flags.some((x) => x.level === 'warn') ? 'watch' : 'ok';
  return out;
}

// ---- Status hub integration (a workspace that keeps its own per-repo status pages + activity log) ----
function readTail(file, bytes = 120000) {
  try {
    const st = fs.statSync(file); const fd = fs.openSync(file, 'r');
    const len = Math.min(bytes, st.size); const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
    return { text: buf.toString('utf8'), mtime: st.mtime.toISOString() };
  } catch { return null; }
}
function frontMatter(text) {
  if (!text.startsWith('---')) return {};
  const end = text.indexOf('\n---', 3); if (end < 0) return {};
  const o = {};
  for (const line of text.slice(3, end).split('\n')) { const m = line.match(/^([\w_]+):\s*(.*)$/); if (m) o[m[1]] = m[2].trim(); }
  return o;
}
function applyHub(projects, cfgProjects) {
  const wsCfg = cfgProjects.find((p) => p.kind === 'workspace' && p.statusHub);
  const ws = wsCfg && projects.find((p) => p.id === wsCfg.id);
  if (!ws?.workspace) return;
  const hubDir = path.join(wsCfg.path, wsCfg.statusHub);
  const tail = readTail(path.join(hubDir, 'ACTIVITY-LOG.md'));
  const entries = [];
  if (tail) for (const line of tail.text.split('\n')) {
    const m = line.match(/^- `(\d{4}-\d\d-\d\dT[\d:]+Z)`\s+\*\*\[([A-Z-]+)\]\*\*\s+(.*)$/);
    if (m) entries.push({ at: m[1], tag: m[2], text: m[3].slice(0, 260) });
  }
  const now = Date.now();
  const latestEntryAt = entries.length ? entries[entries.length - 1].at : null;
  ws.workspace.hub = {
    dir: wsCfg.statusHub, logMtime: tail?.mtime || null, latestEntryAt,
    entries7d: entries.filter((e) => now - Date.parse(e.at) < 7 * 86400000).length,
    entries30d: entries.filter((e) => now - Date.parse(e.at) < 30 * 86400000).length,
    recent: entries.slice(-8).reverse(),
  };
  const newest = [ws.workspace.latestDocAt, latestEntryAt, tail?.mtime].filter(Boolean).sort().pop();
  ws.workspace.latestDocAt = newest;
  for (const p of projects) {
    if (p === ws || p.kind === 'workspace' || path.dirname(p.path) !== path.resolve(wsCfg.path)) continue;
    const file = path.join(hubDir, 'repos', path.basename(p.path) + '.md');
    let text = null, mtime = null;
    try { text = fs.readFileSync(file, 'utf8').slice(0, 400000); mtime = fs.statSync(file).mtime.toISOString(); } catch {}
    if (text == null) continue;
    const fm = frontMatter(text);
    p.hubPage = {
      file: `${wsCfg.statusHub}/repos/${path.basename(p.path)}.md`, mtime,
      factsRefreshed: fm.facts_refreshed || null, narrativeReviewed: fm.narrative_reviewed || null,
      status: (fm.status || '').slice(0, 420), kind: fm.kind || null,
      headings: text.split('\n').filter((l) => /^##\s/.test(l)).slice(0, 20).map((l) => l.replace(/^##\s+/, '').slice(0, 90)),
    };
    const fr = fm.facts_refreshed ? Date.parse(fm.facts_refreshed) : null;
    const latest = latestEntryAt ? Date.parse(latestEntryAt) : null;
    if (fr && latest && (latest - fr) / 86400000 > 7)
      p.flags.push({ level: 'warn', code: 'hub-page-stale', message: `Status-hub page facts were last refreshed ${fm.facts_refreshed.slice(0, 10)}, but the hub activity log continues to ${latestEntryAt.slice(0, 10)} (${Math.round((latest - fr) / 86400000)} days later). The page may be out of date; the hub's own rule is that undated status is not evidence.` });
    const lc = p.git?.lastCommit?.date ? Date.parse(p.git.lastCommit.date) : null;
    if (lc && latest && (latest - lc) / 86400000 > 7)
      p.flags.push({ level: 'info', code: 'local-clone-behind-hub', message: `This local clone's newest commit is ${p.git.lastCommit.date.slice(0, 10)}, but the hub shows work through ${latestEntryAt.slice(0, 10)}. Work is likely happening on GitHub or in worktrees, so the clone is probably behind origin. The scanner does not fetch.` });
    p.health = p.flags.some((f) => f.level === 'high') ? 'attention' : p.flags.some((f) => f.level === 'warn') ? 'watch' : 'ok';
  }
}

export function scan({ configPath, dataDir, only: onlyIds }) {
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  cfg.staleDays ||= 30; cfg.recentCommits ||= 60;
  fs.mkdirSync(dataDir, { recursive: true });
  const snapFile = path.join(dataDir, 'snapshot.json');
  let prev = null; try { prev = JSON.parse(fs.readFileSync(snapFile, 'utf8')); } catch {}
  const t0 = Date.now();
  const only = onlyIds && onlyIds.length ? new Set(onlyIds) : null;
  const scannedIds = new Set();
  const projects = cfg.projects.map((p) => {
    if (only && !only.has(p.id)) {
      const old = prev?.projects?.find((x) => x.id === p.id);
      if (old) return { ...old, group: p.group, client: p.client || null, name: p.name };
      return null;
    }
    const t = Date.now();
    scannedIds.add(p.id);
    try { const r = scanProject(p, cfg); r.scanMs = Date.now() - t; return r; }
    catch (e) { return { id: p.id, name: p.name, group: p.group, path: p.path, error: String(e.message || e), flags: [], health: 'watch' }; }
  }).filter(Boolean);
  applyHub(projects, cfg.projects);
  for (const p of projects) {
    if (!scannedIds.has(p.id)) continue;
    const before = prev?.projects?.find((x) => x.id === p.id);
    if (!before) continue;
    const seen = new Set((before.git?.recent || []).map((c) => c.full));
    p.sincePrevScan = {
      at: prev.scannedAt,
      newCommits: (p.git?.recent || []).filter((c) => !seen.has(c.full)).length,
      dirtyDelta: (p.git?.dirty?.total || 0) - (before.git?.dirty?.total || 0),
      newFlags: p.flags.filter((f) => !before.flags.some((b) => b.code === f.code)).map((f) => f.code),
      resolvedFlags: before.flags.filter((b) => !p.flags.some((f) => f.code === b.code)).map((f) => f.code),
    };
  }
  const snap = { scannedAt: new Date().toISOString(), durationMs: Date.now() - t0, staleDays: cfg.staleDays, projects };
  const tmp = snapFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(snap, null, 1));
  fs.renameSync(tmp, snapFile);
  const line = projects.filter((p) => scannedIds.has(p.id)).map((p) => JSON.stringify({ at: snap.scannedAt, id: p.id, head: p.git?.lastCommit?.hash || null, dirty: p.git?.dirty?.total ?? null, flags: p.flags.map((f) => f.code) })).join('\n') + '\n';
  fs.appendFileSync(path.join(dataDir, 'scans.jsonl'), line);
  return snap;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const configPath = process.env.COCKPIT_CONFIG || path.join(HERE, 'config.json');
  const dataDir = process.env.COCKPIT_DATA || path.join(HERE, 'data');
  const only = (process.env.COCKPIT_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
  const snap = scan({ configPath, dataDir, only });
  console.log(`Scanned ${snap.projects.length} projects in ${snap.durationMs} ms`);
  for (const p of snap.projects) {
    const c = { high: 0, warn: 0, info: 0 }; p.flags.forEach((f) => c[f.level]++);
    console.log(`${p.health.padEnd(9)} ${p.name.padEnd(46)} high:${c.high} warn:${c.warn} info:${c.info}  ${p.scanMs != null ? p.scanMs + ' ms' : '(kept)'}`);
  }
}
