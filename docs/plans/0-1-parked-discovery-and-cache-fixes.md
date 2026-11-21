# 0-1: Parked discovery speed, cache TTL, and Azure DevOps _git owner parse

Goal:            Fix Parked discovery performance, enforce cache TTL, correctly parse Azure DevOps repository owners (avoiding `_git`), and invalidate/sanitize stale cache.
Done when:       `node --test test/discover.test.mjs` passes with tests covering Azure DevOps URLs, cache TTL eviction, and walk deduplication; running `node discover.mjs` completes quickly and accurately.
Touches:         `discover.mjs`, `server.mjs`, `test/discover.test.mjs`
Not touching:    `scanner.mjs`, `public/app.js`, tracked project folders outside Cockpit
Design:          
  - In `discover.mjs`:
    - Extend `ownerOf` to support all Azure DevOps remote formats (HTTPS with dev.azure.com and visualstudio.com, SSH with ssh.dev.azure.com:v3), explicitly preventing `_git` from ever being extracted as the owner.
    - Normalize Azure DevOps remotes in `normRemote` so SSH and HTTPS clones of the same Azure DevOps repo group together.
    - Enforce cache TTL: entries without `inspectedAt` or older than TTL are evicted.
    - Sanitize loaded cache: purge or repair any cached entry with `owner === '_git'`.
    - Optimize `walk`: deduplicate overlapping roots (e.g. `/Users/x` and `/Users/x/Documents`), expand PRUNE set with macOS system/hidden dirs (`.Trash`, `.npm`, `.cache`, `.cargo`, `Library`, etc.), and handle permission errors gracefully.
    - Always maintain a persistent cache between discovery runs instead of re-inspecting from scratch on every run, using git HEAD mtime check when available.
  - In `server.mjs`:
    - Ensure `/api/discover` handles both quick cache refresh and full recompute cleanly.
Security:        No newly exposed endpoints. Read-only on local repositories. Gated to 127.0.0.1.
Steps:           
  1. Write unit tests in `test/discover.test.mjs` testing `ownerOf`, `normRemote`, cache TTL, and stale cache sanitization.
  2. Implement `ownerOf` and `normRemote` fixes in `discover.mjs`.
  3. Implement cache TTL and stale cache repair in `discover.mjs`.
  4. Optimize root walk in `discover.mjs`.
  5. Run unit tests and run `node discover.mjs` to verify.
Tests:           `node --test test/discover.test.mjs`, `node discover.mjs`
Rollback:        `git revert`
Open questions:  None
