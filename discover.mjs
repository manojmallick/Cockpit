#!/usr/bin/env node
// Project Cockpit discovery: find git repos and project folders under the configured roots that are
// NOT tracked as active projects. Read-only. Groups copies/worktrees by remote, classifies the rest.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { detectAgent } from './scanner.mjs';

const run = promisify(execFile);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PRUNE = new Set(['node_modules', 'Library', 'Applications', 'Pictures', 'Music', 'Movies', 'Public', 'venv', 'dist', 'build', 'Pods', 'target', '__pycache__', 'vendor', 'coverage']);
const NONGIT_MARKERS = ['package.json', 'pom.xml', 'build.gradle', 'pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'Package.swift', 'Dockerfile'];
const SENSITIVE_NAME_RE = /cert|(^|[^a-z])env|secret|key|credential|firebase|token|keystore/i;

// Optional "real=local" mapping so the scan can run where the folders are mounted elsewhere.
const [REAL, LOCAL] = (process.env.COCKPIT_ROOT_MAP || '').split('=');
const toLocal = (p) => (REAL && LOCAL && p.startsWith(REAL) ? LOCAL + p.slice(REAL.length) : p);
const toReal = (p) => (REAL && LOCAL && p.startsWith(LOCAL) ? REAL + p.slice(LOCAL.length) : p);

const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
async function git(cwd, args, timeout = 15000) {
  try { return (await run('git', ['-c', 'core.quotepath=false', ...args], { cwd, timeout, maxBuffer: 32 * 1024 * 1024, env })).stdout; }
  catch { return null; }
}
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const sanitizeUrl = (u) => (u || '').replace(/\/\/[^@/\s]+@/, '//').trim();
function normRemote(u) {
  if (!u) return null;
  let s = sanitizeUrl(u).replace(/^git@([^:]+):/, '$1/').replace(/^[a-z+]+:\/\//i, '').replace(/\.git$/i, '').replace(/\/$/, '');
  return s.toLowerCase();
}
function ownerOf(u) {
  const az = (u || '').match(/dev\.azure\.com\/([^/]+)\//) || (u || '').match(/([^/.@]+)\.visualstudio\.com/);
  if (az) return az[1].toLowerCase();
  const m = (u || '').match(/[:/]([^/:]+)\/[^/]+?(?:\.git)?\/?$/); return m ? m[1].toLowerCase() : null;
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------- walk ----------
export function walk(roots, maxDepth, deadline = Infinity) {
  const repos = [], nonGit = [], seen = new Set(); let truncated = false;
  const stack = roots.map((r) => ({ dir: toLocal(r), depth: 0, inRepo: null }));
  while (stack.length) {
    if (Date.now() > deadline) { truncated = true; break; }
    const { dir, depth, inRepo } = stack.pop();
    if (seen.has(dir)) continue; seen.add(dir);
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    const hasGit = ents.find((e) => e.name === '.git');
    let nowIn = inRepo;
    if (hasGit) { repos.push({ local: dir, gitIsFile: !hasGit.isDirectory(), nestedIn: inRepo }); continue; } // repo boundary: never descend into a repo
    else if (!inRepo && depth >= 1) {
      const markers = NONGIT_MARKERS.filter((m) => ents.some((e) => e.name === m));
      if (markers.length) nonGit.push({ local: dir, markers });
    }
    if (depth >= maxDepth) continue;
    for (const e of ents) {
      if (!e.isDirectory() || e.name.startsWith('.') || PRUNE.has(e.name)) continue;
      stack.push({ dir: path.join(dir, e.name), depth: depth + 1, inRepo: nowIn });
    }
  }
  return { repos, nonGit, truncated };
}

// ---------- inspect ----------
async function inspect(r, ownSeed) {
  const cwd = r.local;
  const info = { local: cwd, path: toReal(cwd), name: path.basename(cwd), gitIsFile: r.gitIsFile, nestedIn: r.nestedIn ? toReal(r.nestedIn) : null };
  if (r.gitIsFile) {
    try { const m = fs.readFileSync(path.join(cwd, '.git'), 'utf8').match(/gitdir:\s*(.+)/); const mm = m && m[1].trim().match(/^(.*)\/\.git\/worktrees\//); info.worktreeOf = mm ? mm[1] : null; } catch {}
  }
  const [logOut, count, branch, remoteUrl] = await Promise.all([
    git(cwd, ['log', '-n', '40', '--format=%x1e%cI%x1f%an%x1f%s%x1f%b']),
    git(cwd, ['rev-list', '--count', 'HEAD']),
    git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']),
    git(cwd, ['remote', 'get-url', 'origin']).then(async (u) => u ?? (async () => { const n = (await git(cwd, ['remote']))?.split('\n')[0]; return n ? git(cwd, ['remote', 'get-url', n]) : null; })()),
  ]);
  // Uncommitted/unpushed work only matters for repos that are yours (or local-only), so skip the slow
  // status call for other people's clones.
  const owner0 = ownerOf(sanitizeUrl(remoteUrl || ''));
  const mine = !remoteUrl || (owner0 && ownSeed.has(owner0));
  const [status, ab] = mine ? await Promise.all([
    git(cwd, ['status', '--porcelain=v1', '--untracked-files=normal'], 25000),
    git(cwd, ['rev-list', '--left-right', '--count', '@{u}...HEAD']),
  ]) : [undefined, null];
  const commits = (logOut || '').split('\x1e').slice(1).map((x) => { const [date, author, subject, body = ''] = x.split('\x1f'); return { date, author, subject, agent: detectAgent(author, subject, body)?.agent || null }; });
  info.commitCount = Number((count || '0').trim()) || 0;
  info.branch = (branch || '').trim();
  info.remote = sanitizeUrl(remoteUrl || '');
  info.remoteKey = normRemote(info.remote);
  info.owner = ownerOf(info.remote);
  info.lastCommit = commits[0] ? { date: commits[0].date, author: commits[0].author, subject: commits[0].subject.slice(0, 160) } : null;
  const ageDays = info.lastCommit ? (Date.now() - Date.parse(info.lastCommit.date)) / 86400000 : null;
  info.daysIdle = ageDays == null ? null : Math.round(ageDays);
  const ags = {}; for (const c of commits) if (c.agent) ags[c.agent] = (ags[c.agent] || 0) + 1;
  info.agents = Object.entries(ags).map(([agent, n]) => ({ agent, commits: n })).sort((a, b) => b.commits - a.commits);
  info.inspectedAt = Date.now();
  info.statusSkipped = status === undefined;
  if (status == null) info.dirty = null;
  else {
    const dirs = {}; let total = 0;
    for (const line of status.split('\n')) { if (!line.trim()) continue; total++; const p = line.slice(3); const top = p.includes('/') ? p.split('/')[0] + '/' : '(root)'; dirs[top] = (dirs[top] || 0) + 1; }
    info.dirty = { total, topDirs: Object.entries(dirs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([d, n]) => `${d} ${n}`) };
  }
  const t = (ab || '').trim().split(/\s+/); info.ahead = t.length === 2 && /^\d+$/.test(t[1]) ? +t[1] : 0;
  return info;
}

async function pool(items, n, fn, deadline) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length && Date.now() < deadline) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

export async function discover({ configPath, dataDir, concurrency = 14, budgetMs = Infinity, resume = false }) {
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const dcfg = cfg.discover || { roots: [], maxDepth: 5 };
  const trackedPaths = new Set(cfg.projects.map((p) => path.resolve(p.path)));
  const t0 = Date.now();
  fs.mkdirSync(dataDir, { recursive: true });
  const walkFile = path.join(dataDir, 'discover-walk.json'), cacheFile = path.join(dataDir, 'discover-cache.json');
  const readJ = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  let walked = resume ? readJ(walkFile) : null;
  if (!walked) { walked = walk(dcfg.roots, dcfg.maxDepth || 3, t0 + Math.min(budgetMs, 100000)); fs.writeFileSync(walkFile, JSON.stringify(walked)); }
  const { repos, nonGit } = walked;
  const nested = repos.filter((r) => r.nestedIn && !r.gitIsFile);
  const cand = repos.filter((r) => !(r.nestedIn && !r.gitIsFile));
  const cache0 = (resume && readJ(cacheFile)) || {};
  const ttl = Number(process.env.COCKPIT_CACHE_TTL_MS) || 3600000;
  const cache = Object.fromEntries(Object.entries(cache0).filter(([, c]) => !c.inspectedAt || Date.now() - c.inspectedAt < ttl));
  const ownSeed = new Set((dcfg.ownOwners || []).map((x) => x.toLowerCase()));
  const todo = cand.filter((r) => !cache[r.local]);
  await pool(todo, concurrency, async (r) => { const i = await inspect(r, ownSeed); cache[r.local] = i; return i; }, t0 + budgetMs);
  fs.writeFileSync(cacheFile, JSON.stringify(cache));
  const remaining = cand.filter((r) => !cache[r.local]).length;
  if (walked.truncated || remaining > 0) return { complete: false, walkTruncated: !!walked.truncated, remaining, inspected: cand.length - remaining, total: cand.length, walked: { repos: repos.length, nonGit: nonGit.length } };
  const infos = cand.map((r) => cache[r.local]);

  // Owners of tracked projects count as "yours" (plus config.discover.ownOwners).
  const ownOwners = new Set((dcfg.ownOwners || []).map((x) => x.toLowerCase()));
  for (const i of infos) if (trackedPaths.has(path.resolve(i.path)) && i.owner) ownOwners.add(i.owner);

  // Group copies: same normalized remote, or worktrees attached to their main repo.
  const groups = new Map();
  const mains = infos.filter((i) => !i.worktreeOf);
  for (const i of mains) {
    const key = i.remoteKey || `local:${path.resolve(i.path)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  const wtOrphans = [];
  for (const w of infos.filter((i) => i.worktreeOf)) {
    const home = mains.find((m) => path.resolve(m.path) === path.resolve(w.worktreeOf));
    if (home) { (home._worktrees ||= []).push(w); } else wtOrphans.push(w);
  }
  for (const w of wtOrphans) groups.set(`wt:${w.path}`, [w]);

  const items = []; const trackedCopies = {};
  for (const [, members] of groups) {
    members.sort((a, b) => String(b.lastCommit?.date || '').localeCompare(String(a.lastCommit?.date || '')));
    const all = members.flatMap((m) => [m, ...(m._worktrees || [])]);
    const trackedHit = all.find((m) => trackedPaths.has(path.resolve(m.path)));
    if (trackedHit) {
      const proj = cfg.projects.find((p) => path.resolve(p.path) === path.resolve(trackedHit.path));
      const extra = all.filter((m) => m !== trackedHit).map((m) => ({ path: m.path, kind: m.worktreeOf ? 'worktree' : 'clone', branch: m.branch, dirty: m.dirty?.total ?? null }));
      if (extra.length) trackedCopies[proj.id] = extra;
      continue;
    }
    const p = members[0];
    const copies = all.filter((m) => m !== p).map((m) => ({ path: m.path, kind: m.worktreeOf ? 'worktree' : 'clone', lastCommit: m.lastCommit?.date || null, dirty: m.dirty?.total ?? null }));
    const dirtyAll = all.reduce((n, m) => n + (m.dirty?.total || 0), 0);
    const aheadAll = all.reduce((n, m) => n + (m.ahead || 0), 0);
    const origin = !p.remote ? 'local-only' : ownOwners.has(p.owner) ? 'own' : 'third-party';
    const band = p.daysIdle == null ? 'empty' : p.daysIdle <= 14 ? 'recent' : p.daysIdle <= 60 ? 'dormant' : p.daysIdle <= 180 ? 'idle' : 'old';
    const flags = [];
    if (dirtyAll > 0 && origin !== 'third-party') flags.push('uncommitted');
    if (aheadAll > 0 && origin !== 'third-party') flags.push('unpushed');
    if (origin === 'local-only' && p.commitCount > 0) flags.push('no-remote');
    items.push({
      id: `${slug(p.name)}-${crypto.createHash('sha1').update(p.path).digest('hex').slice(0, 5)}`,
      name: p.name, path: p.path, remote: p.remote || null, owner: p.owner, origin, branch: p.branch,
      commitCount: p.commitCount, lastCommit: p.lastCommit, daysIdle: p.daysIdle, band,
      dirty: p.dirty, dirtyAll, ahead: p.ahead, agents: p.agents, copies, flags,
    });
  }

  const trackedList = [...trackedPaths];
  const selfDir = path.resolve(toReal(HERE));
  const nonGitReal = nonGit.map((n) => ({ ...n, real: path.resolve(toReal(n.local)) }));
  const underTracked = (p) => trackedList.some((t) => p === t || p.startsWith(t + path.sep));
  const nestedUnderOther = (n) => nonGitReal.some((o) => o !== n && n.real.startsWith(o.real + path.sep));
  const nonGitItems = nonGitReal
    .filter((n) => !underTracked(n.real) && !nestedUnderOther(n) && !(n.real === selfDir || n.real.startsWith(selfDir + path.sep)))
    .map((n) => {
      let mtime = 0;
      for (const m of n.markers) { try { mtime = Math.max(mtime, fs.statSync(path.join(n.local, m)).mtimeMs); } catch {} }
      const name = path.basename(n.local);
      return { name, path: toReal(n.local), markers: n.markers, markerMtime: mtime ? new Date(mtime).toISOString() : null, sensitiveName: SENSITIVE_NAME_RE.test(name) };
    })
    .filter((n) => !/^(AUMBRAM_PRODUCTION|aumbram-project-status)/.test(n.name))
    .sort((a, b) => String(b.markerMtime).localeCompare(String(a.markerMtime)));

  const count = (f) => items.filter(f).length;
  const out = {
    complete: true, scannedAt: new Date().toISOString(), durationMs: Date.now() - t0, roots: dcfg.roots,
    stats: {
      reposFound: repos.length, nestedSkipped: nested.length, groups: items.length,
      byOrigin: { own: count((i) => i.origin === 'own'), thirdParty: count((i) => i.origin === 'third-party'), localOnly: count((i) => i.origin === 'local-only') },
      byBand: Object.fromEntries(['recent', 'dormant', 'idle', 'old', 'empty'].map((b) => [b, count((i) => i.band === b)])),
      atRisk: count((i) => i.flags.length > 0), trackedWithExtraCopies: Object.keys(trackedCopies).length,
    },
    ownOwners: [...ownOwners], items, nonGit: nonGitItems, trackedCopies,
  };
  fs.mkdirSync(dataDir, { recursive: true });
  const f = path.join(dataDir, 'discovered.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(out, null, 1)); fs.renameSync(f + '.tmp', f);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = await discover({ configPath: process.env.COCKPIT_CONFIG || path.join(HERE, 'config.json'), dataDir: process.env.COCKPIT_DATA || path.join(HERE, 'data'),
    budgetMs: Number(process.env.COCKPIT_BUDGET_MS) || Infinity, resume: process.env.COCKPIT_RESUME === '1' });
  if (!out.complete) { console.log(`PARTIAL: inspected ${out.inspected}/${out.total}, ${out.remaining} left. Run again with COCKPIT_RESUME=1.`); process.exit(0); }
  console.log(`Discovery: ${out.stats.reposFound} git folders -> ${out.stats.groups} untracked projects in ${out.durationMs} ms`);
  console.log(JSON.stringify(out.stats));
}
