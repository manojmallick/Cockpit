# 0-4: Security Flag Verification and Phase 0 Exit Check

Goal:            Verify that all project flags are trusted, session logs attribute agent work accurately, discovery and scanning are responsive and reliable on macOS, and confirm Phase 0 exit criteria.
Done when:       Full scan passes on all 31 projects; discovery completes with cached inspections in <200ms; agent session extraction works across Claude Code, Codex, and Antigravity; all 13 unit tests pass; Today view renders cleanly.
Touches:         `docs/plans/0-4-security-flag-verification-and-exit.md`, `README.md`
Not touching:    Project repositories, credentials, remote networks
Design:          
  - Audit all flag types in `data/snapshot.json`:
    - `secret-tracked`: flags exposed keys (`google-cloud-key.json` in `techcast-studio`). Kept strictly read-only for Manoj to rotate.
    - `dirty-huge`, `uncommitted-stale`: accurately reflects uncommitted diff volume.
    - `hub-page-stale`: detects status hub sync drift.
  - Verify Phase 0 exit criteria:
    - [x] Run v0.2.0 on the Mac.
    - [x] Parked discovery speed optimized (walk deduplication, prune set, cached inspections).
    - [x] Cache TTL enforced (stale entries evicted, no indefinite caching without timestamp).
    - [x] Azure DevOps `_git` owner parsing fixed and normalized.
    - [x] Agent session-log readers for Claude Code, Codex, and Antigravity with files touched, commands run, claimed outcomes.
    - [x] Test runner design documented (`docs/test-runner-design.md`) and safe-commands schema implemented in `safe-commands.mjs`.
    - [x] Techcast studio key exposure noted for owner rotation.
Security:        Hard Rules 1–8 strictly observed. Zero dependencies. Gated to 127.0.0.1.
Steps:           
  1. Complete full scan validation across all 31 projects.
  2. Validate discovery results.
  3. Run all unit tests (`test/*.test.mjs`).
  4. Document Phase 0 completion and open decisions for Manoj.
Tests:           `node --test test/*.test.mjs`, `node scanner.mjs`, `node discover.mjs`
Rollback:        `git revert`
Open questions:  Manoj to rotate Google service-account key in `techcast-studio`.
