// Project Cockpit UI. All repo-derived strings are inserted as text nodes (never HTML).
const app = document.getElementById('app');
let snap = null;
let filter = 'all';

const api = async (p, opt = {}) => {
  const r = await fetch(p, { ...opt, headers: { 'content-type': 'application/json', 'x-cockpit': '1', ...(opt.headers || {}) } });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
};

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const chip = (text, cls = '') => h('span', { class: `chip ${cls}` }, text);

function ago(iso) {
  if (!iso) return 'never';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = s / 86400;
  if (d < 60) return `${Math.round(d)} d ago`;
  return `${Math.round(d / 30)} mo ago`;
}

const healthLabel = { attention: 'needs attention', watch: 'watch', ok: 'ok' };
const healthClass = { attention: 'high', watch: 'warn', ok: 'ok' };
const rank = { attention: 0, watch: 1, ok: 2 };
const FEATURE_RE = /^\s*[-*]\s*\[(idea|planned|building|built|verified)\]\s+(.+)$/i;
const STATES = ['idea', 'planned', 'building', 'built', 'verified'];

const lastActivity = (p) => p.git?.lastCommit?.date || p.workspace?.latestDocAt || null;
function isInactive(p) {
  if (p.group === 'parked') return true;
  const d = lastActivity(p);
  return !!d && (Date.now() - new Date(d).getTime()) / 86400000 > (snap.staleDays || 30);
}

function realDirty(p) {
  const d = p.git?.dirty;
  return d ? Math.max(0, d.total - (d.modeOnly || 0)) : 0;
}

function newSinceReviewed(p) {
  const recent = p.git?.recent || [];
  if (!p.reviewed) return { known: false, n: recent.length };
  const idx = recent.findIndex((c) => c.full === p.reviewed.head);
  return idx >= 0 ? { known: true, n: idx } : { known: true, n: recent.length, atLeast: true };
}

function agentChips(p, max = 4) {
  return (p.agents || []).slice(0, max).map((a) =>
    a.signalOnly ? chip(`${a.agent} (config only)`, 'plain') : chip(`${a.agent} ${a.commits}${a.last7d ? ` · ${a.last7d} this week` : ''}`));
}

function setNav(name) {
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === name));
}

function renderToday() {
  setNav('today');
  const active = snap.projects.filter((p) => p.group !== 'parked');
  let shown = active;
  if (filter === 'personal' || filter === 'others') shown = active.filter((p) => p.group === filter);
  if (filter === 'inactive') shown = snap.projects.filter(isInactive);
  const rankSort = (a, b) => rank[a.health] - rank[b.health] || String(lastActivity(b) || '').localeCompare(String(lastActivity(a) || ''));
  const attention = active.filter((p) => p.health === 'attention').length;
  const dirtyTotal = active.reduce((n, p) => n + realDirty(p), 0);
  const agent7 = active.reduce((n, p) => n + (p.agents || []).reduce((m, a) => m + a.last7d, 0), 0);
  const groups = new Map();
  for (const p of shown) {
    const key = filter === 'inactive' ? 'Not actively working' : p.group === 'personal' ? 'Personal' : (p.client || 'Other people’s');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const order = [...groups.entries()].sort(([ka], [kb]) => (ka === 'Personal' ? -1 : kb === 'Personal' ? 1 : ka.localeCompare(kb)));
  app.replaceChildren(
    h('div', { class: 'tiles' },
      tile(active.length, 'active projects'),
      tile(attention, 'need attention'),
      tile(dirtyTotal, 'uncommitted files'),
      tile(agent7, 'agent commits, 7 days')),
    h('div', { class: 'filters' },
      ...[['all', 'All active'], ['personal', 'Personal'], ['others', 'Other people’s'], ['inactive', 'Not active']].map(([k, l]) =>
        h('button', { class: `chipbtn ${filter === k ? 'on' : ''}`, onclick: () => { filter = k; renderToday(); } }, l))),
    ...order.map(([title, list]) => {
      list.sort(rankSort);
      const att = list.filter((p) => p.health === 'attention').length;
      return h('div', {}, h('h2', { class: 'sec' }, title, h('span', { class: 'muted small' }, ` ${list.length} project${list.length === 1 ? '' : 's'}${att ? ` · ${att} need attention` : ''}`)),
        h('div', { class: 'grid' }, list.map(card)));
    }),
    shown.length === 0 && h('p', { class: 'muted' }, 'Nothing here.'));
}
const tile = (n, l) => h('div', { class: 'tile' }, h('div', { class: 'n' }, n), h('div', { class: 'l' }, l));

function card(p) {
  const g = p.git || {};
  const lc = g.lastCommit;
  const ns = newSinceReviewed(p);
  const f = p.context?.features || {};
  const fTotal = STATES.reduce((n, s) => n + (f[s] || 0), 0);
  const topFlags = (p.flags || []).filter((x) => x.level !== 'info').slice(0, 3);
  return h('a', { class: 'card', href: `#/p/${encodeURIComponent(p.id)}` },
    h('h3', {}, p.name, chip(healthLabel[p.health], healthClass[p.health]), chip(p.group === 'personal' ? 'personal' : 'other people', 'plain')),
    p.workspace
      ? h('div', { class: 'row muted small' }, p.workspace.hub
        ? `hub activity log: ${p.workspace.hub.entries7d} entries this week, latest ${ago(p.workspace.hub.latestEntryAt)} · ${p.workspace.docCount} docs · ${p.workspace.siblings.length} non-git folders`
        : `${p.workspace.docCount} planning docs, latest ${ago(p.workspace.latestDocAt)} · ${p.workspace.siblings.length} non-git folders`)
      : h('div', { class: 'row muted small' },
        g.isRepo ? [h('span', { class: 'mono' }, g.branch), ` · ${g.commitCount} commits · `] : 'not a git repo · ',
        lc ? `last commit ${ago(lc.date)}` : 'no commits'),
    lc && h('div', { class: 'subj' }, lc.subject),
    h('div', { class: 'row' }, agentChips(p)),
    h('div', { class: 'row' },
      realDirty(p) > 0 && chip(`${realDirty(p)} uncommitted`, realDirty(p) >= 50 ? 'warn' : 'info'),
      g.ahead > 0 && chip(`${g.ahead} unpushed`, 'info'),
      isInactive(p) && chip('not active', 'plain'),
      p.setup?.workflows?.length ? chip(`CI ${p.setup.workflows.length}`, 'ok') : (g.isRepo ? chip('no CI', 'plain') : null),
      fTotal > 0 && chip(`features: ${f.verified || 0}/${fTotal} verified`, (f.verified || 0) === fTotal ? 'ok' : 'info'),
      p.context?.exists ? null : chip('no notes yet', 'plain')),
    topFlags.length > 0 && h('div', { class: 'row' }, topFlags.map((x) => chip(x.code, x.level))),
    h('div', { class: 'muted small' }, ns.known
      ? `${ns.n}${ns.atLeast ? '+' : ''} new commit(s) since you reviewed it ${ago(p.reviewed.at)}`
      : 'never reviewed here'));
}

function workspaceSections(p) {
  const w = p.workspace;
  return h('div', {},
    w.hub && section(`Status hub activity (${w.hub.dir}/ACTIVITY-LOG.md): ${w.hub.entries7d} entries in 7 days, ${w.hub.entries30d} in 30 days`,
      h('p', { class: 'muted small' }, 'This log is written by the agents and people working in the workspace, often before the repo pages catch up. Local commits understate this project because the work happens on GitHub and in worktrees.'),
      h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Type', 'Entry'].map((x) => h('th', {}, x)))),
        h('tbody', {}, w.hub.recent.map((e) => h('tr', {}, h('td', { class: 'muted' }, ago(e.at)), h('td', {}, chip(e.tag, 'plain')), h('td', {}, e.text)))))),
    section(`Planning docs and status files (${w.docCount})`,
      h('table', {}, h('thead', {}, h('tr', {}, ['Modified', 'File', 'Size'].map((x) => h('th', {}, x)))),
        h('tbody', {}, w.docs.slice(0, 40).map((d) => h('tr', {}, h('td', { class: 'muted' }, ago(d.mtime)), h('td', {}, d.name), h('td', { class: 'muted' }, `${Math.max(1, Math.round(d.size / 1024))} KB`)))))),
    section('Folders here that are not git repos (names only; contents were not read)',
      h('div', { class: 'row' }, w.siblings.map((n) => chip(n, w.sensitive.includes(n) ? 'warn' : 'plain')))),
    section('Agent instructions at workspace level', h('p', { class: 'muted' }, (p.setup?.contextFiles || []).join(', ') || 'none')));
}

function section(title, ...kids) { return h('div', { class: 'panel' }, h('h2', {}, title), ...kids); }

function renderProject(id) {
  setNav('');
  const p = snap.projects.find((x) => x.id === id);
  if (!p) { app.replaceChildren(h('p', {}, 'Unknown project.'), h('a', { href: '#/' }, 'Back')); return; }
  const g = p.git || {};
  const ns = newSinceReviewed(p);
  const kv = (rows) => h('div', { class: 'kv' }, rows.filter(Boolean).map(([k, v]) => [h('div', {}, k), h('div', {}, v)]));
  const dirty = g.dirty || {};
  const content = [
    h('a', { class: 'back', href: '#/' }, '← All projects'),
    h('div', { class: 'row', style: 'justify-content:space-between' },
      h('div', {}, h('h1', {}, p.name), h('div', { class: 'muted' }, p.summary || 'No README summary found.')),
      h('div', { class: 'row' },
        chip(healthLabel[p.health], healthClass[p.health]),
        h('select', { class: 'btn', title: 'Move this project between groups', onchange: async (e) => { await api(`/api/group/${encodeURIComponent(p.id)}`, { method: 'POST', body: JSON.stringify({ group: e.target.value }) }); await load(); } },
          [['personal', 'Personal'], ['others', 'Other people’s'], ['parked', 'Parked (not active)']].map(([v, l]) => h('option', { value: v, selected: p.group === v }, l))),
        h('button', { class: 'btn primary', onclick: async (e) => { e.target.disabled = true; await api(`/api/reviewed/${encodeURIComponent(p.id)}`, { method: 'POST', body: '{}' }); await load(); } }, 'Mark as reviewed'))),
    h('p', { class: 'muted small' }, ns.known
      ? `${ns.n}${ns.atLeast ? '+' : ''} commit(s) since you last reviewed (${ago(p.reviewed.at)}).`
      : 'You have not marked this project as reviewed yet, so all recent commits count as new.'),
    p.sincePrevScan && (p.sincePrevScan.newCommits || p.sincePrevScan.newFlags.length || p.sincePrevScan.resolvedFlags.length || p.sincePrevScan.dirtyDelta) &&
      h('p', { class: 'muted small' }, `Since previous scan (${ago(p.sincePrevScan.at)}): ${p.sincePrevScan.newCommits} new commits, uncommitted files ${p.sincePrevScan.dirtyDelta >= 0 ? '+' : ''}${p.sincePrevScan.dirtyDelta}` +
        (p.sincePrevScan.newFlags.length ? `, new flags: ${p.sincePrevScan.newFlags.join(', ')}` : '') +
        (p.sincePrevScan.resolvedFlags.length ? `, resolved: ${p.sincePrevScan.resolvedFlags.join(', ')}` : '')),

    section('Checks and red flags',
      p.flags.length === 0 ? h('p', { class: 'muted' }, 'Nothing flagged by the automatic checks. This does not prove the work is correct: it only means none of the heuristics fired.') : null,
      p.flags.map((f) => h('div', { class: `flag ${f.level}` }, h('strong', {}, `${f.level.toUpperCase()} · ${f.code}`), h('div', {}, f.message),
        f.evidence && f.evidence.length ? h('ul', { class: 'mono' }, f.evidence.map((e) => h('li', {}, e))) : null))),

    p.hubPage && section('Status-hub page for this repo',
      h('div', { class: 'kv' }, h('div', {}, 'Page'), h('div', { class: 'mono' }, p.hubPage.file), h('div', {}, 'Facts refreshed'), h('div', {}, `${(p.hubPage.factsRefreshed || '–').slice(0, 10)} (${ago(p.hubPage.factsRefreshed)})`), h('div', {}, 'Narrative reviewed'), h('div', {}, p.hubPage.narrativeReviewed || '–'), h('div', {}, 'Page file edited'), h('div', {}, ago(p.hubPage.mtime))),
      p.hubPage.status && h('p', {}, h('strong', {}, 'Status line: '), p.hubPage.status),
      h('div', { class: 'row' }, p.hubPage.headings.map((x) => chip(x, 'plain')))),
    p.workspace ? workspaceSections(p) : h('div', { class: 'cols' },
      section('Agents (last 60 commits)',
        (p.agents || []).length === 0 ? h('p', { class: 'muted' }, 'No agent activity detected in commits or branches.') :
          h('table', {}, h('thead', {}, h('tr', {}, ['Agent', 'Commits', '7 d', '30 d', 'Touched tests', 'Last seen'].map((x) => h('th', {}, x)))),
            h('tbody', {}, p.agents.map((a) => h('tr', {},
              h('td', {}, a.agent, a.signalOnly ? h('div', { class: 'muted small' }, 'config files or branches only, no attributed commits') : null,
                Object.keys(a.models || {}).length ? h('div', { class: 'muted small' }, Object.keys(a.models).join(', ')) : null),
              h('td', {}, a.commits), h('td', {}, a.last7d), h('td', {}, a.last30d),
              h('td', {}, a.commits ? `${a.withTests}/${a.commits}` : '–'), h('td', {}, ago(a.lastSeen))))))),
      section('Repository',
        kv([
          ['Path', h('span', { class: 'mono' }, p.path)],
          g.isRepo && ['Remote', h('span', { class: 'mono' }, g.remote || 'none')],
          g.isRepo && ['Branch', `${g.branch}${g.ahead ? ` (${g.ahead} ahead)` : ''}${g.behind ? ` (${g.behind} behind)` : ''}${g.noUpstream ? ' (no upstream)' : ''}`],
          g.isRepo && ['Git identity', `${g.identity.name || '–'} <${g.identity.email || '–'}> (${g.identity.scope})`],
          g.isRepo && ['Uncommitted', dirty.total ? `${dirty.total} files (${dirty.modified} modified, ${dirty.untracked} new, ${dirty.deleted} deleted) +${dirty.added}/-${dirty.removed} lines${dirty.binary ? `, ${dirty.binary} binary` : ''}` : 'clean'],
          dirty.topDirs?.length ? ['Where', dirty.topDirs.map((x) => `${x.dir} ${x.count}`).join(' · ')] : null,
          ['Stack', (p.setup?.stack || []).join(', ') || '–'],
          ['Verify scripts', Object.keys(p.setup?.verifyScripts || {}).join(', ') || 'none'],
          ['CI workflows', (p.setup?.workflows || []).join(', ') || 'none'],
          ['Agent instructions', (p.setup?.contextFiles || []).join(', ') || 'none'],
          ['Safe commands (Phase 5 runner)', p.setup?.safeCommands?.safe?.length ? p.setup.safeCommands.safe.map((c) => c.command).join(', ') : 'none configured (allowlist in config.json)'],
        ]))),

    section('Agent Sessions (logs: Claude Code, Codex, Antigravity)',
      (!p.agentSessions || p.agentSessions.length === 0) ? h('p', { class: 'muted' }, 'No local agent session logs found for this project.') :
        h('table', {},
          h('thead', {}, h('tr', {}, ['When', 'Agent & Account', 'Commands', 'Touched Files', 'Claimed Outcome'].map((x) => h('th', {}, x)))),
          h('tbody', {}, p.agentSessions.map((s) => h('tr', {},
            h('td', { class: 'muted small', style: 'white-space:nowrap' }, ago(s.start || s.end)),
            h('td', {},
              chip(s.agent, 'ok'),
              s.account ? h('div', { class: 'muted small' }, s.account) : null,
              s.model ? h('div', { class: 'muted small mono' }, s.model) : null),
            h('td', {},
              s.commandsRun && s.commandsRun.length ?
                h('div', { class: 'mono small', style: 'max-width:260px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap' }, s.commandsRun.slice(0, 3).join('; ')) :
                h('span', { class: 'muted' }, '–')),
            h('td', {},
              s.filesTouched && s.filesTouched.length ?
                h('div', { class: 'mono small', style: 'max-width:220px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap' }, s.filesTouched.slice(0, 3).map((f) => f.split('/').pop()).join(', ')) :
                h('span', { class: 'muted' }, '–')),
            h('td', { class: 'small', style: 'max-width:280px' }, s.claimedOutcome || h('span', { class: 'muted' }, '–'))
          ))))),

    p.workspace ? null : section('Recent commits',
      !g.isRepo ? h('p', { class: 'muted' }, 'No git history.') :
        h('table', {}, h('thead', {}, h('tr', {}, ['When', 'Hash', 'By', 'Subject', 'Files', 'Tests'].map((x) => h('th', {}, x)))),
          h('tbody', {}, (g.recent || []).slice(0, 25).map((c, i) => h('tr', {},
            h('td', { class: 'muted' }, ago(c.date)), h('td', { class: 'mono' }, c.hash),
            h('td', {}, c.agent ? chip(c.agent + (c.agentVia === 'branch' ? ' (branch)' : '')) : h('span', { class: 'muted' }, c.author)),
            h('td', {}, c.merge ? chip('merge', 'plain') : null, ' ', c.subject, ns.known && i < ns.n ? chip('new', 'warn') : null),
            h('td', {}, c.files || '–'), h('td', {}, c.testFiles ? chip(`${c.testFiles}`, 'ok') : '–')))))),
    ...(p.hints || []).map((x) => section(`From ${x.file} (top)`, h('pre', { class: 'ex' }, x.text))),
    h('div', { class: 'panel' }, h('h2', {}, 'Project notes: status, features, decisions, learnings, patterns'), h('div', { id: 'ctx' }, 'Loading notes…')),
  ];
  app.replaceChildren(...content.filter(Boolean));
  mountEditor(p.id, document.getElementById('ctx'));
}

async function mountEditor(id, host) {
  const data = await api(`/api/context/${encodeURIComponent(id)}`);
  const ta = h('textarea', { spellcheck: 'false' }); ta.value = data.text;
  const status = h('span', { class: 'muted small' }, data.saved ? `Saved ${ago(data.updatedAt)}` : 'Template, not saved yet');
  const counts = h('div', { class: 'row' });
  const refresh = () => {
    const c = Object.fromEntries(STATES.map((s) => [s, 0]));
    for (const line of ta.value.split('\n')) { const m = line.match(FEATURE_RE); if (m) c[m[1].toLowerCase()]++; }
    counts.replaceChildren(...STATES.map((s) => chip(`${s} ${c[s]}`, s === 'verified' ? 'ok' : 'plain')));
  };
  ta.addEventListener('input', refresh); refresh();
  const save = h('button', { class: 'btn primary', onclick: async () => {
    save.disabled = true;
    try { await api(`/api/context/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ text: ta.value }) }); status.textContent = 'Saved just now'; }
    catch (e) { status.textContent = `Save failed: ${e.message}`; }
    save.disabled = false;
  } }, 'Save notes');
  host.replaceChildren(counts, h('p', { class: 'muted small' }, 'Feature lines like "- [verified] name: acceptance criteria" feed the counters on the Today view.'), ta, h('div', { class: 'row', style: 'margin-top:8px' }, save, status));
}

async function renderPatterns() {
  setNav('patterns');
  app.replaceChildren(h('div', { class: 'panel' }, h('h2', {}, 'Cross-project patterns and learnings'), h('div', { id: 'ctx' }, 'Loading…')));
  await mountEditor('_patterns', document.getElementById('ctx'));
}

// ---------------- Parked: discovered projects that are not actively tracked ----------------
let disc = null;
const pk = { view: 'own', band: 'all', q: '', limit: 120 };
const shortPath = (p) => p.replace(/^\/Users\/[^/]+\//, '~/');
const remoteName = (r) => (r || '').replace(/^[a-z+]+:\/\/[^/]+\//i, '').replace(/^git@[^:]+:/, '').replace(/\.git$/, '');
const bandLabel = { recent: 'active in last 14 d', dormant: '15–60 d', idle: '2–6 months', old: 'over 6 months', empty: 'no commits' };

function discoverBtn(label, recompute) {
  return h('button', { class: 'btn', onclick: async (e) => {
    const b = e.target; b.disabled = true; b.textContent = 'Working…';
    try { disc = await api('/api/discover', { method: 'POST', body: JSON.stringify({ recompute: !!recompute }) }); paintParked(); }
    catch (err) { alert(`Discovery failed: ${err.message}`); b.disabled = false; b.textContent = label; }
  } }, label);
}

async function renderParked() {
  setNav('parked');
  app.replaceChildren(h('p', { class: 'muted' }, 'Loading discovered projects…'));
  disc = await api('/api/discovered');
  paintParked();
}

const viewFilters = {
  recent: (i) => i.band === 'recent',
  risk: (i) => i.flags.length > 0,
  own: (i) => i.origin !== 'third-party',
  third: (i) => i.origin === 'third-party',
  all: () => true,
};

function paintParked() {
  if (!disc.complete) {
    app.replaceChildren(h('div', { class: 'panel' }, h('h2', {}, 'Parked projects'),
      h('p', { class: 'muted' }, 'Discovery has not run yet. It looks through your home, Documents and Downloads folders for git repos and project folders that are not tracked as active, groups copies together, and flags work at risk. It only reads.'),
      discoverBtn('Run discovery', false)));
    return;
  }
  const items = disc.items;
  const count = (f) => items.filter(f).length;
  const views = [['own', 'Yours'], ['recent', 'Active recently, not tracked'], ['risk', 'Work at risk'], ['third', 'Other people’s repos'], ['all', 'Everything']];
  const tableHost = h('div', { id: 'pktable' });
  const search = h('input', { type: 'search', placeholder: 'Search name, path, remote…', class: 'btn', style: 'min-width:240px', value: pk.q, oninput: (e) => { pk.q = e.target.value; pk.limit = 120; paintTable(tableHost); } });
  const bandSel = h('select', { class: 'btn', onchange: (e) => { pk.band = e.target.value; pk.limit = 120; paintTable(tableHost); } },
    [['all', 'Any activity'], ...Object.entries(bandLabel)].map(([v, l]) => h('option', { value: v, selected: pk.band === v }, l)));
  const thirdOwners = {};
  for (const i of items.filter((x) => x.origin === 'third-party')) thirdOwners[i.owner || '?'] = (thirdOwners[i.owner || '?'] || 0) + 1;
  const copies = Object.entries(disc.trackedCopies || {});
  const copyRows = copies.map(([id, list]) => ({ p: snap.projects.find((x) => x.id === id), list })).filter((x) => x.p);

  app.replaceChildren(
    h('div', { class: 'tiles' },
      tile(disc.stats.reposFound, 'git folders found'),
      tile(items.length, 'untracked projects (copies merged)'),
      tile(count(viewFilters.recent), 'active in last 14 days'),
      tile(count(viewFilters.risk), 'with work at risk')),
    h('p', { class: 'muted small' }, `Looked in ${disc.roots.map(shortPath).join(', ')} up to ${disc.roots.length ? 3 : 0} levels deep; scanned ${ago(disc.scannedAt)}. Nothing is changed in these folders. "Track" adds a project to the active list.`),
    h('div', { class: 'filters' }, ...views.map(([k, l]) => h('button', { class: `chipbtn ${pk.view === k ? 'on' : ''}`, onclick: () => { pk.view = k; pk.limit = 120; paintParked(); } }, `${l} · ${count(viewFilters[k])}`)), h('span', { style: 'flex:1' }), bandSel, search, discoverBtn('Rediscover', false)),
    tableHost,
    Object.keys(thirdOwners).length > 0 && section('Whose repos are these? (owners I treated as not yours)',
      h('p', { class: 'muted small' }, 'Remotes owned by these GitHub accounts or orgs are classified as other people’s, so they are skipped for uncommitted-work checks. If one is another account of yours, mark it.'),
      h('div', { class: 'row' }, Object.entries(thirdOwners).sort((a, b) => b[1] - a[1]).map(([o, n]) => h('span', { class: 'row' }, chip(`${o} · ${n}`, 'plain'),
        o !== '?' && h('button', { class: 'btn small', onclick: async () => { await api('/api/own-owner', { method: 'POST', body: JSON.stringify({ owner: o }) }); disc = await api('/api/discover', { method: 'POST', body: JSON.stringify({ recompute: true }) }); paintParked(); } }, 'Mine'))))),
    copyRows.length > 0 && section(`Extra copies of projects you track (${copyRows.length})`,
      h('p', { class: 'muted small' }, 'Worktrees and duplicate clones. Worth knowing about: work can hide in a copy, and the cockpit only scans the main folder.'),
      h('table', {}, h('thead', {}, h('tr', {}, ['Project', 'Copies'].map((x) => h('th', {}, x)))),
        h('tbody', {}, copyRows.map(({ p, list }) => h('tr', {}, h('td', {}, p.name),
          h('td', {}, h('div', { class: 'row' }, list.map((c) => chip(`${c.kind}: ${shortPath(c.path).replace(/^.*\//, '')}${c.dirty ? ` (${c.dirty} uncommitted)` : ''}`, c.dirty ? 'warn' : 'plain'))))))))),
    (disc.nonGit || []).length > 0 && section(`Project folders without git (${disc.nonGit.length})`,
      h('p', { class: 'muted small' }, 'Folders with package.json, Dockerfile, requirements.txt and similar, but no git history. Names and paths only; contents are not read.'),
      h('table', {}, h('thead', {}, h('tr', {}, ['Folder', 'Looks like', 'Marker file changed'].map((x) => h('th', {}, x)))),
        h('tbody', {}, disc.nonGit.map((n) => h('tr', {}, h('td', {}, n.name, h('div', { class: 'mono muted small' }, shortPath(n.path)), n.sensitiveName ? chip('name suggests credentials', 'warn') : null), h('td', { class: 'muted' }, n.markers.join(', ')), h('td', { class: 'muted' }, ago(n.markerMtime))))))));
  paintTable(tableHost);
}

function paintTable(host) {
  const q = pk.q.trim().toLowerCase();
  let list = disc.items.filter(viewFilters[pk.view]).filter((i) => pk.band === 'all' || i.band === pk.band)
    .filter((i) => !q || `${i.name} ${i.path} ${i.remote || ''} ${i.lastCommit?.subject || ''}`.toLowerCase().includes(q));
  list.sort((a, b) => (b.flags.length > 0) - (a.flags.length > 0) || String(b.lastCommit?.date || '').localeCompare(String(a.lastCommit?.date || '')));
  const total = list.length; list = list.slice(0, pk.limit);
  host.replaceChildren(
    h('div', { class: 'muted small', style: 'margin:6px 0' }, `${total} project${total === 1 ? '' : 's'}${total > list.length ? `, showing ${list.length}` : ''}. Sorted with work at risk first, then newest.`),
    h('div', { class: 'panel', style: 'padding:6px 10px;overflow:auto' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Project', 'Whose', 'Last commit', 'At risk', 'Agents', 'Copies', ''].map((x) => h('th', {}, x)))),
      h('tbody', {}, list.map((i) => h('tr', {},
        h('td', {}, h('strong', {}, i.name), h('div', { class: 'mono muted small' }, shortPath(i.path)), i.remote ? h('div', { class: 'muted small' }, remoteName(i.remote)) : null),
        h('td', {}, chip(i.origin === 'own' ? 'yours' : i.origin === 'local-only' ? 'local only' : 'other people’s', i.origin === 'third-party' ? 'plain' : i.origin === 'local-only' ? 'warn' : '')),
        h('td', {}, i.lastCommit ? [h('div', {}, ago(i.lastCommit.date), ' ', chip(i.band, i.band === 'recent' ? 'ok' : 'plain')), h('div', { class: 'subj small', style: 'max-width:260px' }, i.lastCommit.subject)] : h('span', { class: 'muted' }, 'no commits')),
        h('td', {}, h('div', { class: 'row' }, i.flags.includes('uncommitted') && chip(`${i.dirtyAll} uncommitted`, 'warn'), i.flags.includes('unpushed') && chip('unpushed', 'warn'), i.flags.includes('no-remote') && chip('no remote backup', 'warn'))),
        h('td', {}, h('div', { class: 'row' }, (i.agents || []).slice(0, 3).map((a) => chip(`${a.agent} ${a.commits}`)))),
        h('td', { class: 'muted' }, i.copies.length ? `${i.copies.length}` : '–'),
        h('td', {}, h('div', { class: 'row', style: 'flex-wrap:nowrap' }, ['personal', 'others'].map((grp) => h('button', { class: 'btn small', onclick: (e) => trackItem(i, grp, e.target) }, grp === 'personal' ? 'Track: mine' : 'Track: other people’s')))))))),
    total > list.length && h('button', { class: 'btn', onclick: () => { pk.limit += 200; paintTable(host); } }, 'Show more')));
}

async function trackItem(i, group, btn) {
  btn.disabled = true; btn.textContent = 'Adding…';
  try {
    const r = await api('/api/promote', { method: 'POST', body: JSON.stringify({ path: i.path, group }) });
    disc.items = disc.items.filter((x) => x.path !== i.path);
    snap = await api('/api/rescan', { method: 'POST', body: JSON.stringify({ only: [r.id] }) });
    paintParked();
  } catch (e) { alert(`Could not add: ${e.message}`); btn.disabled = false; }
}

function route() {
  if (!snap) return;
  const m = location.hash.match(/^#\/p\/(.+)$/);
  if (m) return renderProject(decodeURIComponent(m[1]));
  if (location.hash === '#/patterns') return renderPatterns();
  if (location.hash === '#/parked') return renderParked();
  renderToday();
}

async function load() {
  snap = await api('/api/snapshot');
  if (snap.needsScan) {
    app.replaceChildren(h('p', { class: 'muted' }, 'First scan running. This can take a minute or two…'));
    snap = await api('/api/rescan', { method: 'POST', body: '{}' });
  }
  document.getElementById('scanned').textContent = `scanned ${ago(snap.scannedAt)}`;
  route();
}

document.getElementById('rescan').addEventListener('click', async (e) => {
  const b = e.target; b.disabled = true; b.textContent = 'Scanning…';
  try { snap = await api('/api/rescan', { method: 'POST', body: '{}' }); document.getElementById('scanned').textContent = `scanned ${ago(snap.scannedAt)}`; route(); }
  catch (err) { alert(`Scan failed: ${err.message}`); }
  b.disabled = false; b.textContent = 'Rescan';
});
window.addEventListener('hashchange', route);
load().catch((e) => { app.replaceChildren(h('p', {}, `Could not load: ${e.message}`)); });
