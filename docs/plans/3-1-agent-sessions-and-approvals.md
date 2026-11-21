# 3-1: Managed Agent Sessions, Policy Engine, and Mobile Approvals

Goal:            Manage AI coding agent CLI sessions (Claude Code, Codex, Antigravity) with permission prompt detection, remote mobile approvals, policy gating, and append-only audit logging.
Done when:       
  - `agent/policy.mjs` evaluates commands against per-project or global policy rules (`auto-allow`, `ask`, `deny`).
  - `agent/audit.mjs` appends all approval decisions and command executions to `data/audit.jsonl` (who, what, when, which device, decision).
  - `agent/sessions.mjs` manages agent child processes in project working directories, capturing terminal output, detecting permission prompts, creating pending approvals with timeouts defaulting to reject, and delivering user decisions back to the process stdin.
  - Server exposes authenticated endpoints:
    - `POST /api/v1/sessions/start`
    - `GET /api/v1/sessions`
    - `GET /api/v1/sessions/:id`
    - `POST /api/v1/sessions/:id/stop`
    - `GET /api/v1/approvals`
    - `POST /api/v1/approvals/:id/decide`
    - `GET /api/v1/audit`
  - Mobile client (`mobile/`) provides approval notifications/banners, command/diff inspect view, and Approve/Reject controls.
  - Comprehensive unit tests verify policy rules, audit persistence, session lifecycle, and approval resolution.
Touches:         `agent/policy.mjs` (new), `agent/audit.mjs` (new), `agent/sessions.mjs` (new), `agent/endpoints.mjs`, `mobile/src/types.ts`, `mobile/src/services/api.ts`, `mobile/src/screens/DashboardScreen.tsx`, `mobile/src/screens/ApprovalsScreen.tsx` (new), `test/policy-audit.test.mjs` (new), `test/agent-sessions.test.mjs` (new).
Not touching:    Zero runtime dependencies in Cockpit core. Production git repositories untouched directly (Hard Rule 2).
Design:          
  - Policy File (`data/policy.json`):
    - `auto-allow`: read-only commands (e.g. `git status`, `git diff`, `npm test`, `cargo test`, `cat`, `ls`)
    - `ask`: writes, installs, builds, git commits
    - `deny`: destructive commands (`rm -rf`, `git push --force`, `drop database`, commands touching credentials/secrets)
  - Approval Flow:
    1. Agent tool execution or permission prompt is detected in stream or received via hook.
    2. Policy evaluates the command:
       - `deny` -> automatically rejected, session notified, recorded in audit log.
       - `auto-allow` -> immediately approved, recorded in audit log.
       - `ask` -> creates pending approval with countdown timer (default 300s).
    3. Mobile app polls / streams pending approvals.
    4. User taps Approve or Reject (with optional biometric gate indication).
    5. Session delivers response to stdin (`y\n` or `n\n` or custom input) or terminates command.
    6. Decision recorded in append-only `data/audit.jsonl`. If timer expires, automatically rejected.
Security:        All session control and approval endpoints require valid HMAC-SHA256 device authentication within the 60s replay window. State transitions are strictly verified.
Steps:           
  1. Author `test/policy-audit.test.mjs` for policy evaluation and append-only audit logging.
  2. Implement `agent/policy.mjs` and `agent/audit.mjs`.
  3. Author `test/agent-sessions.test.mjs` for session spawning, prompt detection, timeout-to-reject, and approval resolution.
  4. Implement `agent/sessions.mjs` and integrate with `agent/endpoints.mjs`.
  5. Update mobile types, API services, and screens (`ApprovalsScreen.tsx`, `DashboardScreen.tsx`).
  6. Run test suite, verify end-to-end, commit and push to `origin/main`.
Tests:           `node --test test/policy-audit.test.mjs` and `node --test test/agent-sessions.test.mjs`.
Rollback:        `git revert`
Open questions:  None.
