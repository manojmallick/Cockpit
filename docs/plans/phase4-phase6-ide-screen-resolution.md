# Phase 4 & Phase 6 Polish: IDE Bridge & Remote Screen Resolution

Goal:            Fix mobile IDE launch ("cant open the ide") and remote screen access ("screen access not working"), wire live agent session runner in mobile UI, and issue fresh pairing credentials.
Done when:       1. Tapping "Open in IDE" from mobile correctly resolves projects by id/identityKey/path/name and brings VS Code/Antigravity IDE to the front on Mac.
                 2. Remote screen query ensures RustDesk is alive, resolves machine ID (422969557), and opens deep link or guided connection with correct Play Store package (com.carriez.flutter_hbb).
                 3. ProjectDetailScreen provides interactive agent session control (start, view output, stop) alongside IDE & tests.
                 4. All 49 unit tests pass and mobile TypeScript typecheck passes with 0 errors.
Touches:         agent/endpoints.mjs, agent/ide-bridge.mjs, agent/screen.mjs, mobile/App.tsx, mobile/src/screens/ProjectDetailScreen.tsx
Not touching:    Project repository contents (Hard Rule 2), zero-runtime-dependency core constraint (Hard Rule 1).
Design:          - Flexible project resolution in endpoints: matches x.id, x.identityKey, x.path, or x.name.
                 - launchEditor: dual dispatch with `code <path>` and `open -a "Visual Studio Code" / "Antigravity IDE"` on macOS to ensure window focus.
                 - screen.mjs: auto-start RustDesk via `ensureRustDeskRunning()`, query unencrypted ID via `--get-id`, correct market URI package `com.carriez.flutter_hbb`.
                 - mobile: enhanced screen access dialog with machine ID `422969557`, direct LAN fallback, and deep link launcher.
Security:        All endpoints gated by HMAC-SHA256 request signatures with paired device key. Append-only audit logging.
Steps:           1. Update agent/ide-bridge.mjs to support dual CLI + macOS application window activation.
                 2. Update agent/endpoints.mjs with resilient project resolution across all IDE and verification endpoints.
                 3. Update agent/screen.mjs with accurate Google Play Store package id (com.carriez.flutter_hbb).
                 4. Update mobile/App.tsx and mobile/src/screens/ProjectDetailScreen.tsx with guided screen modal and agent session runner.
                 5. Re-run test suite and typechecks.
                 6. Restart server in pair mode to provide fresh pairing credentials and activate new code.
Tests:           node --test test/*.test.mjs (49 tests), npm run typecheck in mobile/ (0 errors).
Rollback:        git checkout HEAD~1
