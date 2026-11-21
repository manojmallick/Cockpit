# Test Runner & Verification Architecture (Phase 5 Design)

## 1. Goal and Overview
The test runner enables Cockpit to verify whether coding-agent claims (e.g. "tests pass", "lint clean") are truthful by independently executing allowable verification commands on the host machine and comparing results with agent-reported outcomes.

Per **Hard Rule 1 & 4** (CLAUDE.md):
- **Phase 0 scope**: Schema, policy validation, and view-only configuration in `config.json`.
- **Phase 5 scope**: Remote execution triggered with biometric phone confirmation, rate limiting, and audit logging.

---

## 2. Configuration Schema (`config.json`)

Projects configure an explicit allowlist of safe commands:

```json
{
  "projects": [
    {
      "id": "my-project",
      "name": "My Project",
      "path": "/Users/manojmallick/my-project",
      "safeCommands": [
        {
          "id": "unit-tests",
          "name": "Unit Tests",
          "command": "npm test",
          "timeoutMs": 60000,
          "env": { "CI": "1" }
        },
        {
          "id": "lint",
          "name": "Linter",
          "command": "npm run lint",
          "timeoutMs": 30000
        }
      ]
    }
  ]
}
```

---

## 3. Allowlist & Safety Invariants

1. **Permitted Executables**:
   Only standard verification runners are allowed:
   `npm`, `pnpm`, `yarn`, `cargo`, `pytest`, `python3`, `node`, `go`, `vitest`, `jest`, `make`, `sigmap`.

2. **Strictly Forbidden Patterns**:
   Any command matching the following is rejected immediately by `safe-commands.mjs`:
   - Destructive operations: `rm`, `del`, `format`, `git clean`, `git reset`
   - Remote writes: `git push`
   - Release and packaging pipelines: `deploy`, `publish`, `release`, `notarize`, `build:dmg`, `build:pkg`
   - Network pipes and downloads: `curl ... | sh`, `wget`
   - Privileged escalations: `sudo`

3. **Explicit Packaging/Release Exclusions**:
   - `maccleaner`: release and packaging commands (`build:dmg`, packaging scripts) stay barred from auto-execution.
   - `techcast-studio`: release chains stay barred until Manoj approves them individually.

---

## 4. Execution Architecture (Phase 5)

```
[Phone / UI]
     │
     ▼ (HMAC-signed request + Biometric Confirmation)
[Cockpit Machine Agent (server.mjs / agent)]
     │
     ├── 1. Check Allowlist: Is command ID explicitly listed in config.json.safeCommands?
     ├── 2. Validate Safety: Passes safe-commands.mjs filter?
     ├── 3. Write Audit Entry: data/audit.jsonl (who, what, when, device, decision)
     ▼
[Subprocess Runner (execFile with timeout)]
     │
     ├── cwd: project.path
     ├── env: sanitized environment (no secrets leaked)
     ├── timeout: capped per command (default 60s, max 120s)
     ▼
[Result Collector & Comparison]
     │
     ├── Store in data/test-runs/<project-id>.jsonl
     └── Compare with recent agent claims:
           - Agent claimed "tests pass" + Runner PASSED -> Verified OK
           - Agent claimed "tests pass" + Runner FAILED -> Flag `agent-test-mismatch` (high)
           - Agent committed changes without running tests -> Flag `agent-no-tests` (warn)
```

---

## 5. Audit Logging (`data/audit.jsonl`)

Every execution request writes an append-only JSONL record:
```json
{
  "timestamp": "2026-11-21T14:30:00.000Z",
  "action": "run_safe_command",
  "projectId": "sigmap",
  "commandId": "unit-tests",
  "command": "npm test",
  "device": "android-pixel-7",
  "authenticated": true,
  "exitCode": 0,
  "durationMs": 4200
}
```
