# Project Cockpit

Local-first tracker for your projects and the AI agents working on them.
Read-only on your repos and folders. Zero dependencies. Node 20+.

    cd ~/project-cockpit
    node server.mjs          # then open http://127.0.0.1:4317

## What is in it
- **Today**: active projects grouped by Personal and by client, with agent activity, uncommitted work and red flags.
  Filters: All active, Personal, Other people's, Not active.
- **Project page**: flags with evidence, agents, recent commits, repo setup, and an editable notes file
  (status, features, decisions, learnings, patterns). Move a project between Personal / Other people's / Parked.
- **Parked**: git repos and project folders found under your home, Documents and Downloads that are not tracked.
  Copies and worktrees are merged by remote. Shows work at risk (uncommitted, unpushed, no remote), repos that were
  active recently but are untracked, other people's repos, extra copies of tracked projects, and folders without git.
  "Track" adds one to the active list.
- **Patterns**: one notes file for learnings that apply across projects.

## Files
- `config.json`: tracked projects (path, group, client, kind) and `discover` settings (roots, maxDepth, ownOwners).
  `kind: "workspace"` marks a folder of docs next to repos; `statusHub` points at a status-hub folder inside it.
- `data/`: snapshot.json, scans.jsonl (history), discovered.json, state.json (reviewed markers), context/*.md (your notes).
- `scanner.mjs`, `discover.mjs`, `server.mjs`, `public/`.

## Command line
    node scanner.mjs                         # scan all tracked projects
    COCKPIT_ONLY=sigmap,kids node scanner.mjs  # scan only some
    node discover.mjs                        # look for untracked projects

The server listens on 127.0.0.1 only and rejects cross-site writes.
Scans never fetch, checkout, stash or write in your repos.
