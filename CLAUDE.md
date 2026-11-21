# CLAUDE.md: Project Cockpit (+ Mobile)

Instructions for any coding agent (Claude Code, Codex, Antigravity, Copilot) working on this repo.
Owner: Manoj. Sole user. Runs on his own machines (MacBook Air, MacBook Pro, Mac mini; Windows later).

## 1. Product and end goal

**Cockpit** tracks all of Manoj's projects (personal, other people's, parked) and verifies that coding agents
did their work properly. It is local-first and read-only toward project repos.

**End goal:** from an Android phone, see every machine and project, watch and approve coding-agent work,
send commands to the IDE, and open the full screen when needed. Everything is safe, logged and fast.

Current state: cockpit v0.2.0 (single Mac, localhost only). Mobile and multi-machine are not built yet.

## 2. Hard rules (never break)

1. **Zero runtime dependencies** in the cockpit core and the machine agent. Node 20+, plain ESM JavaScript. (The Android app may use Expo/React Native; it is a separate package.)
2. **Read-only toward project repos.** The scanner never writes inside a tracked project. Only `data/` and `config.json` are written.
3. **Nothing listens beyond 127.0.0.1 until pairing exists** (Phase 1). Even then: every request needs a paired device key.
4. **Anything that changes state** (run command, git push, deploy, start/stop a session) is gated:
   phone confirm with biometrics + audit log entry. View-only is the default.
5. **No secrets in the repo, logs or UI.** Show names of sensitive files, never contents.
6. **Render repo-derived strings as text only** (no HTML injection). Whitelist ids. Guard paths against traversal.
7. **Never delete in a tracked project folder.** If deletion is needed, ask; else move to `_to_delete/`.
8. Heuristic flags are evidence, not verdicts. Every flag shows why it fired.

## 3. SigMap-aware development (reduce tokens, stop guessing)

SigMap is Manoj's own codebase context engine (sigmap.io, zero-dependency, MCP server). Use it so agents read
signatures first and full files only when needed.

**Session start (every session):**
1. Refresh the signature map for this repo with SigMap (check `sigmap --help` for the exact command; do not invent flags).
2. Read the generated context file / use the SigMap MCP tools **before** opening source files.
3. Read this CLAUDE.md and the current phase file in `docs/plans/` (see section 5). Do not read the whole repo.

**While working:**
- **Locate by signature, then open narrowly.** Find the function or module in the signature map, then read only that file/range.
- **Before editing a shared module**, check blast radius (SigMap `get_impact`, file-level) and list the affected files in the plan.
- **After edits**, run `sigmap verify` (Hallucination Guard) on anything referencing APIs, functions or files, to catch invented symbols.
- **Long command or test output**: pipe through `sigmap squeeze` before reading or pasting it into context.
- **Do not paste whole files into the conversation** when a signature plus a 30-line range is enough.
- Re-run SigMap after structural changes (new files, renamed modules) so the map stays true.

**Token budget habits:**
- One phase task per session. Finish, commit, stop. Start fresh context for the next task.
- Prefer targeted greps and range reads over directory dumps. Never `cat` large files or `data/*.json`.
- Summarize decisions into `docs/plans/<phase>.md` instead of re-deriving them in later sessions.
- If SigMap is unavailable on a machine, say so in the plan and fall back to `grep` + small ranges. Do not skip planning.

## 4. Code plan rules (plan before you code)

Every task starts with a written plan in `docs/plans/<phase>-<task>.md`, **before any code**. Template:

```
# <Phase>-<Task>: <title>
Goal:            one sentence
Done when:       observable checks (commands that must pass, behavior seen on the phone/UI)
Touches:         files/modules (from SigMap signatures), plus blast radius from get_impact
Not touching:    explicit out-of-scope list
Design:          the approach, key types/endpoints, error cases
Security:        what is newly exposed, how it is gated (section 2)
Steps:           small ordered steps, each independently testable
Tests:           what is added or run; how failure looks
Rollback:        how to undo (git revert, config flag)
Open questions:  what only Manoj can decide
```

Rules:
- Steps are small (about 1 hour or less). Commit after each step with a clear message.
- Tests first for parsers, flag logic and the pairing/auth path. Those are where silent bugs hurt.
- **Verify, don't claim.** A step is "done" only with command output showing it (tests, scan result, manual check). Report what was not verified.
- If a plan changes mid-task, update the plan file first, then continue.
- Respect the existing health model: `attention` (any high), `watch` (any warn), `ok`.

## 5. Phase-by-phase implementation

Each phase has an exit check. Do not start phase N+1 until phase N's exit check passes on Manoj's real machine.

### Phase 0: Finish the single-Mac cockpit (about 1 week)
- Run v0.2.0 on the Mac; fix real-world failures (Parked discovery speed, cache TTL, the Azure DevOps `_git` owner parse with stale cache).
- Manoj rotates the exposed Google service-account key in techcast-studio (history purge only with his explicit go-ahead).
- **Agent session-log readers** (read-only): Claude Code (two accounts, distinguish by config dir), Codex, Antigravity/Gemini. Extract per session: project, start/end, files touched, commands run, claimed outcome. Attribute work to the right agent/account.
- Test runner design only (execution comes in Phase 5): per-project safe-commands list in `config.json`.
- **Exit:** daily use of Today view; flags trusted; session logs show per project which agent did what.

### Phase 1: Machine agent and pairing (1-2 weeks)
- Refactor `server.mjs` into a core API plus a network layer. Add `agent` mode: advertises on LAN (mDNS/Bonjour, using only built-in means or a small vendored implementation; keep zero dependencies).
- **Pairing:** Mac shows a QR (host, port, one-time code, fingerprint). Phone completes pairing, gets a per-device key. Store hashed keys in `data/devices.json`. Revocation command. Rate-limit pairing attempts.
- Auth on every non-pairing request (HMAC-signed requests or token with replay protection). Keep the Host-header and `x-cockpit` CSRF checks for the browser UI.
- Read-only endpoints for the phone: machine info, projects, flags, snapshot, scan status.
- Android app skeleton (Expo, TypeScript): discover or enter host, pair, list machines and projects.
- **Exit:** the phone lists the Air, Pro and Mac mini with live project status; unpaired devices get nothing; revoked device is cut off immediately.

### Phase 2: Multi-machine project identity (about 1 week)
- Project identity = normalized git remote (reuse the existing copy-grouping). Local-only repos get a machine-scoped id.
- Phone view: per project, which machines have a copy, branch, ahead/behind, dirty, last commit. Flag divergence (the same branch with different heads, a copy behind its upstream).
- Machines report to one another via the phone (the phone is the aggregator) at first; the Mac mini hub is optional later.
- **Exit:** "Which Mac has my latest work on X?" is answered in one glance, including for repos cloned on several Macs.

### Phase 3: Agent sessions and approvals (core, 2-3 weeks)
- Managed sessions: the agent starts Claude Code / Codex / Antigravity CLI in a PTY (terminal session) per project, streams output over the paired channel, and can stop it.
- **Approval flow:** detect an agent waiting for permission (use each tool's hook or permission-prompt mechanism where available, otherwise parse the prompt). Send an Android push with project, command and diff summary; Approve/Reject behind biometrics; the decision goes back to the session. Timeouts default to reject.
- Audit log (append-only `data/audit.jsonl`): who, what, when, which device, decision.
- Policy file per project: auto-allow (read-only commands), ask (writes, installs), deny (push to deployment branches, destructive commands, anything touching secrets).
- **Exit:** with three agents running on different Macs, Manoj approves/rejects from the phone away from the desk; every decision is in the audit log.

### Phase 4: IDE bridge (about 2 weeks)
- One VS Code-compatible extension (works in VS Code and Antigravity): connects to the local agent, exposes commands: open file/diff, run task, list diagnostics/errors, current branch.
- Codex is handled as a managed terminal session (Phase 3), not window automation.
- Phone UI: pick a project, open a file or diff, run a named task, see the result.
- **Exit:** "run the tests in project X" from the phone returns the real output (squeezed for display).

### Phase 5: Verification and test runner (about 2 weeks)
- Run per-project safe commands (tests, lint, build) on the chosen Mac. Never run commands not on the project's allowlist; release/packaging chains (flagged in maccleaner and techcast-studio) stay excluded until Manoj approves them one by one.
- Compare agent claims ("tests pass") with the real run; flag mismatches and "agent-no-tests".
- Store results per project and per commit; show trends in the project page.
- **Exit:** the cockpit says whether an agent's work really passes, and what changed since the last good run.

### Phase 6: Remote screen (about 1 week)
- Integrate RustDesk (do not build streaming). One tap on the phone opens RustDesk for the chosen Mac.
- Document the Mac permissions to grant (Accessibility, Screen Recording, Input Monitoring) per machine in `docs/screen-setup.md`.
- **Exit:** view and control any Mac screen from the phone in a few taps.

### Phase 7: Windows and outside the home Wi-Fi (about 2 weeks)
- Port the agent to Windows (paths, process handling, shell differences); same pairing and gates.
- Remote access through an encrypted private network (Tailscale or equivalent). Do not open router ports. Same auth, same confirmations.
- **Exit:** all machines reachable from anywhere; Windows behaves like a Mac in the app.

### Phase 8: Deploy and harden (ongoing)
- Run the agent as a background service on every machine (launchd on macOS, service on Windows); Mac mini as the always-on hub.
- Backups of `config.json`, notes and audit logs; versioned updates; security review (auth, replay, logging, rate limits).
- **Exit:** reboot-proof, documented setup, a security checklist passed.

## 6. Repo conventions

- Layout: `scanner.mjs`, `discover.mjs`, `server.mjs`, `public/`, `data/` (runtime, ignored), `docs/plans/`.
- Planned additions: `agent/` (network + pairing), `mobile/` (Android app), `extension/` (IDE bridge), `docs/`.
- Commits: small, imperative, one logical change. Run the tests before committing.
- Config: `config.json` groups are `personal`, `others`, `parked`; optional `client`, `kind`, `statusHub`.
- Data files are generated; never hand-edit `data/snapshot.json`.

## 7. Open decisions (Manoj only)

- Rotate the techcast-studio key; approve or decline a git history purge.
- Safe-commands allowlist per project (needed for Phase 5).
- Whether the Mac mini becomes the hub (Phase 8) or the phone stays the aggregator.
- Confirm remaining repo owners (`mmallick1990`, `10587931`) and whether to track `~/desi-bazar`.
