# 0-3: Test runner design and safe-commands schema

Goal:            Define the schema for per-project safe-commands allowlists in `config.json`, document the verification design (execution reserved for Phase 5), and surface configured commands in the project view.
Done when:       `docs/test-runner-design.md` specifies the architecture and security gates; `config.json` schema supports `safeCommands`; scanner surfaces them on project detail; `node --test test/test-runner-design.test.mjs` verifies validation logic.
Touches:         `docs/test-runner-design.md`, `docs/plans/0-3-test-runner-design.md`, `scanner.mjs`, `public/app.js`, `test/test-runner-design.test.mjs`
Not touching:    Command execution (strictly view-only; execution comes in Phase 5 per hard rules)
Design:          
  - Schema in `config.json` per project:
    ```json
    "safeCommands": [
      {
        "id": "test",
        "name": "Unit Tests",
        "command": "npm test",
        "timeoutMs": 60000,
        "env": {}
      }
    ]
    ```
  - Validation rules:
    - Whitelisted binary/executable (`npm`, `pnpm`, `yarn`, `cargo`, `pytest`, `python3 -m unittest`, `go test`, `vitest`).
    - Exclude destructive commands (`rm`, `git push`, release/deploy targets).
    - Release/packaging chains in `maccleaner` and `techcast-studio` explicitly barred from auto-run.
  - In `scanner.mjs`:
    - Read `proj.safeCommands || []`, validate against safety heuristics, attach `setup.safeCommands` with validation status.
  - In `public/app.js`:
    - Display "Safe commands (allowlist for verification runner)" in project detail under Repository/Setup.
Security:        View-only. No child process execution of user commands in Phase 0. Gated behind Hard Rule 4.
Steps:           
  1. Write `test/test-runner-design.test.mjs` validating safe-command schema and forbidden pattern detection.
  2. Implement validation in `scanner.mjs` / `safe-commands.mjs`.
  3. Author `docs/test-runner-design.md` with complete Phase 5 integration specs.
  4. Render safe commands in `public/app.js`.
  5. Run unit tests and verify.
Tests:           `node --test test/test-runner-design.test.mjs`
Rollback:        `git revert`
Open questions:  Manoj to curate specific commands for projects in Phase 5.
