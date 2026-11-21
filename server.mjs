#!/usr/bin/env node
// Project Cockpit server: local only (127.0.0.1), zero dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4317);
const HOST = '127.0.0.1';
const CONFIG = process.env.COCKPIT_CONFIG || path.join(HERE, 'config.json');
const DATA = process.env.COCKPIT_DATA || path.join(HERE, 'data');
const PUBLIC = path.join(HERE, 'public');
const CTX = path.join(DATA, 'context');
const STATE = path.join(DATA, 'state.json');
fs.mkdirSync(CTX, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml' };
const FEATURE_RE = /^\s*[-*]\s*\[(idea|planned|building|built|verified)\]\s+(.+)$/i;

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const loadConfig = () => readJson(CONFIG, { projects: [] });
const projectIds = () => new Set(loadConfig().projects.map((p) => p.id));
const validCtxId = (id) => id === '_patterns' || projectIds().has(id);

function template(p) {
  return `# ${p.name}

## Purpose
(what this is, who it is for, what "done" means)

## Status
(current phase, in progress, blocked, next)

## Features
Use one line per feature: - [state] name: acceptance criteria
States: idea, planned, building, built, verified. "verified" means you saw evidence (tests, demo), not just an agent's word.
- [planned] Example feature: user can do X and sees Y

## Architecture and how to run
(components, run/test commands, where it deploys)

## Decisions
(date: decision, and why)

## Learnings

## Patterns
(what worked or failed that applies to other projects too)
`;
}

function featureCounts(text) {
  const c = { idea: 0, planned: 0, building: 0, built: 0, verified: 0 };
  for (const line of (text || '').split('\n')) { const m = line.match(FEATURE_RE); if (m) c[m[1].toLowerCase()]++; }
  return c;
}

function ctxFile(id) { return path.join(CTX, `${id}.md`); }

function snapshot() {
  const snap = readJson(path.join(DATA, 'snapshot.json'), null) || { scannedAt: null, needsScan: true, projects: [] };
  // New projects in config.json that the saved snapshot does not have yet: ask the UI to scan.
  if (!snap.needsScan && loadConfig().projects.some((p) => !snap.projects.some((x) => x.id === p.id))) snap.needsScan = true;
  const state = readJson(STATE, { reviewed: {} });
  for (const p of snap.projects) {
    const f = ctxFile(p.id);
    let text = null, mtime = null;
    try { text = fs.readFileSync(f, 'utf8'); mtime = fs.statSync(f).mtime.toISOString(); } catch {}
    p.context = { exists: text != null, updatedAt: mtime, features: featureCounts(text) };
    p.reviewed = state.reviewed[p.id] || null;
  }
  return snap;
}

let scanning = null;
function rescan(only) {
  if (!scanning) {
    scanning = new Promise((resolve, reject) => {
      const c = spawn(process.execPath, [path.join(HERE, 'scanner.mjs')], { env: { ...process.env, COCKPIT_CONFIG: CONFIG, COCKPIT_DATA: DATA, ...(only && only.length ? { COCKPIT_ONLY: only.join(',') } : {}) }, stdio: 'ignore' });
      c.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`scan failed (exit ${code})`))));
      c.on('error', reject);
    }).finally(() => { scanning = null; });
  }
  return scanning;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
function saveConfig(cfg) { fs.writeFileSync(CONFIG + '.tmp', JSON.stringify(cfg, null, 2)); fs.renameSync(CONFIG + '.tmp', CONFIG); }

let discovering = null;
function rediscover(recompute) {
  if (!discovering) {
    discovering = new Promise((resolve, reject) => {
      const c = spawn(process.execPath, [path.join(HERE, 'discover.mjs')], { env: { ...process.env, COCKPIT_CONFIG: CONFIG, COCKPIT_DATA: DATA, ...(recompute ? { COCKPIT_RESUME: '1' } : {}) }, stdio: 'ignore' });
      c.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`discovery failed (exit ${code})`))));
      c.on('error', reject);
    }).finally(() => { discovering = null; });
  }
  return discovering;
}
function discovered() {
  const d = readJson(path.join(DATA, 'discovered.json'), null);
  if (!d || !d.complete) return { complete: false, items: [], nonGit: [], trackedCopies: {}, stats: null, ownOwners: [] };
  const tracked = new Set(loadConfig().projects.map((p) => path.resolve(p.path)));
  return { ...d, items: d.items.filter((i) => !tracked.has(path.resolve(i.path))) };
}

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', (c) => { n += c.length; if (n > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    // DNS-rebinding guard: only answer to loopback host names.
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) return send(res, 403, { error: 'forbidden host' });
    const url = new URL(req.url, `http://${HOST}`);
    const mutating = req.method !== 'GET' && req.method !== 'HEAD';
    // Custom header forces a CORS preflight for cross-site pages, which we never approve.
    if (mutating && req.headers['x-cockpit'] !== '1') return send(res, 403, { error: 'missing x-cockpit header' });

    if (url.pathname === '/api/snapshot' && req.method === 'GET') return send(res, 200, snapshot());
    if (url.pathname === '/api/rescan' && req.method === 'POST') {
      let only = []; try { only = (JSON.parse((await readBody(req)) || '{}').only || []).filter((x) => projectIds().has(x)); } catch {}
      await rescan(only); return send(res, 200, snapshot());
    }
    if (url.pathname === '/api/discovered' && req.method === 'GET') return send(res, 200, discovered());
    if (url.pathname === '/api/discover' && req.method === 'POST') {
      let recompute = false; try { recompute = !!JSON.parse((await readBody(req)) || '{}').recompute; } catch {}
      await rediscover(recompute); return send(res, 200, discovered());
    }
    if (url.pathname === '/api/promote' && req.method === 'POST') {
      const b = JSON.parse(await readBody(req));
      if (!['personal', 'others'].includes(b.group)) return send(res, 400, { error: 'group must be personal or others' });
      const item = discovered().items.find((i) => i.path === b.path);
      if (!item) return send(res, 404, { error: 'not a discovered project' });
      const cfg = loadConfig();
      let id = slug(item.name); const ids = new Set(cfg.projects.map((p) => p.id));
      for (let n = 2; ids.has(id); n++) id = `${slug(item.name)}-${n}`;
      const proj = { id, name: item.name, group: b.group, path: item.path };
      if (typeof b.client === 'string' && b.client.trim()) proj.client = b.client.trim().slice(0, 60);
      cfg.projects.push(proj); saveConfig(cfg);
      return send(res, 200, { id });
    }
    if (url.pathname === '/api/own-owner' && req.method === 'POST') {
      const b = JSON.parse(await readBody(req));
      if (!/^[\w.-]{1,60}$/.test(b.owner || '')) return send(res, 400, { error: 'bad owner' });
      const cfg = loadConfig(); cfg.discover ||= { roots: [], maxDepth: 3 };
      cfg.discover.ownOwners = [...new Set([...(cfg.discover.ownOwners || []), b.owner.toLowerCase()])]; saveConfig(cfg);
      return send(res, 200, { ok: true });
    }
    let g = url.pathname.match(/^\/api\/group\/([\w.-]+)$/);
    if (g && req.method === 'POST') {
      const b = JSON.parse(await readBody(req));
      if (!['personal', 'others', 'parked'].includes(b.group)) return send(res, 400, { error: 'bad group' });
      const cfg = loadConfig(); const p = cfg.projects.find((x) => x.id === g[1]);
      if (!p) return send(res, 404, { error: 'unknown project' });
      p.group = b.group; saveConfig(cfg); return send(res, 200, { ok: true });
    }

    let m = url.pathname.match(/^\/api\/context\/([\w.-]+)$/);
    if (m) {
      const id = m[1];
      if (!validCtxId(id)) return send(res, 404, { error: 'unknown project' });
      const f = ctxFile(id);
      if (req.method === 'GET') {
        let text = null, updatedAt = null;
        try { text = fs.readFileSync(f, 'utf8'); updatedAt = fs.statSync(f).mtime.toISOString(); } catch {}
        if (text == null) {
          const p = loadConfig().projects.find((x) => x.id === id);
          text = id === '_patterns'
            ? '# Cross-project patterns\n\nThings that worked or failed in more than one project. Newest first.\n\n- \n'
            : template(p);
        }
        return send(res, 200, { id, text, updatedAt, saved: updatedAt != null });
      }
      if (req.method === 'PUT') {
        const body = JSON.parse(await readBody(req));
        if (typeof body.text !== 'string') return send(res, 400, { error: 'text required' });
        fs.writeFileSync(f + '.tmp', body.text); fs.renameSync(f + '.tmp', f);
        return send(res, 200, { ok: true, updatedAt: new Date().toISOString(), features: featureCounts(body.text) });
      }
    }

    m = url.pathname.match(/^\/api\/reviewed\/([\w.-]+)$/);
    if (m && req.method === 'POST') {
      const id = m[1];
      if (!projectIds().has(id)) return send(res, 404, { error: 'unknown project' });
      const p = snapshot().projects.find((x) => x.id === id);
      const state = readJson(STATE, { reviewed: {} });
      state.reviewed[id] = { at: new Date().toISOString(), head: p?.git?.lastCommit?.full || null };
      fs.writeFileSync(STATE + '.tmp', JSON.stringify(state, null, 1)); fs.renameSync(STATE + '.tmp', STATE);
      return send(res, 200, state.reviewed[id]);
    }

    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.resolve(PUBLIC, rel);
      if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, { error: 'forbidden' });
      try { return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream'); }
      catch { return send(res, 404, { error: 'not found' }); }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 500, { error: String(e.message || e) });
  }
});

server.listen(PORT, HOST, () => console.log(`Project Cockpit running at http://${HOST}:${PORT}  (data: ${DATA})`));
