# 5-1: Verification and Test Runner (Truth Engine)

Goal:            Execute per-project safe verification commands on the Mac, compare results against agent claims, flag mismatches, and store historical run trends.
Done when:       
  - `agent/verification.mjs` executes allowlisted verification commands (rejecting forbidden release/packaging chains), captures real results, and appends to `data/verification.jsonl`.
  - Claim vs Reality comparison engine compares real execution with recent agent session claims:
    - Flags `agent-test-mismatch` (high) when agent claimed "tests pass" but verification fails.
    - Flags `agent-no-tests` (warn) when agent touched project code without running allowlisted tests.
  - History tracking identifies the last known good run and flags regressions since the last good run.
  - Endpoints exposed:
    - `POST /api/v1/verification/run`
    - `GET /api/v1/verification/history/:id`
  - Mobile client (`mobile/src/screens/ProjectDetailScreen.tsx`) displays:
    - Truth Engine card showing Agent Claim vs Reality.
    - Verification run trigger ("Verify Now").
    - History trend list with commit hashes and regression notice.
  - Full test suite passes including comprehensive tests in `test/verification-runner.test.mjs`.
Touches:         `agent/verification.mjs` (new), `agent/endpoints.mjs`, `server.mjs`, `mobile/src/types.ts`, `mobile/src/services/api.ts`, `mobile/src/screens/ProjectDetailScreen.tsx`, `test/verification-runner.test.mjs` (new).
Not touching:    Zero runtime dependencies invariant in Cockpit core. Production repos untouched directly (Hard Rule 2). Packaging and release commands remain barred.
Design:          
  - Allowlist Verification:
    - Checks `config.json` project `safeCommands`.
    - Validates command against `safe-commands.mjs`.
    - Specifically bars `maccleaner` packaging and `techcast-studio` release pipelines.
  - Claim vs Reality Comparison:
    - Reads latest agent session for project from `data/context/` or `agent-logs.mjs`.
    - Evaluates claimed outcome string and `commandsRun`.
  - Persistence:
    - Appends records to `data/verification.jsonl`:
      `{ timestamp, projectId, commitHash, command, success, exitCode, durationMs, agentClaim, mismatch, agentNoTests, lastGoodCommit }`.
Security:        Verification runs strictly gated behind HMAC-SHA256 authenticated requests with audit logging.
Steps:           
  1. Author `test/verification-runner.test.mjs` testing safe execution, allowlist enforcement, claim comparison, mismatch detection, and history tracking.
  2. Implement `agent/verification.mjs`.
  3. Integrate verification routes into `agent/endpoints.mjs` and `server.mjs`.
  4. Update mobile types, API services, and `ProjectDetailScreen.tsx`.
  5. Verify full test suite across the repository and push to `origin/main`.
Tests:           `node --test test/verification-runner.test.mjs` and `node --test test/*.test.mjs`.
Rollback:        `git revert`
Open questions:  None.
