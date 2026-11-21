# 0-2: Agent session-log readers (read-only)

Goal:            Read local session logs for Claude Code (2 accounts/config dirs), Codex, and Antigravity/Gemini to extract project sessions with timing, files touched, commands run, and claimed outcome.
Done when:       `node --test test/agent-logs.test.mjs` passes, scanner attaches `agentSessions` to projects, and the project UI displays agent sessions with their attributed accounts, commands, touched files, and claimed outcomes.
Touches:         `agent-logs.mjs` (new), `scanner.mjs`, `public/app.js`, `test/agent-logs.test.mjs`
Not touching:    Agent config files (strictly read-only), external network, tracked project repositories
Design:          
  - Create zero-dependency ESM module `agent-logs.mjs`:
    - `readClaudeSessions({ projectPath, configDirs, limit = 50 })`:
      - Discovers sessions in `~/.claude/projects/` and project-local `.claude/` (and optional secondary config dir).
      - Distinguishes accounts by config directory and `accountUuid` in `session-owner` events.
      - Extracts: `sessionId`, `agent: 'Claude Code'`, `account`, `projectPath`, `start`, `end`, `filesTouched` (from Edit/Write tools), `commandsRun` (from Bash tool), `claimedOutcome` (from final assistant summary).
    - `readCodexSessions({ projectPath, sessionsDir, limit = 50 })`:
      - Reads uncompressed `.jsonl` session rollouts in `~/.codex/sessions/` matching the project `cwd`.
      - Extracts: `sessionId`, `agent: 'Codex'`, `account`, `projectPath`, `start`, `end`, `filesTouched`, `commandsRun`, `claimedOutcome`.
    - `readAntigravitySessions({ projectPath, brainDir, limit = 50 })`:
      - Reads `transcript.jsonl` from `~/.gemini/antigravity/brain/*/` matching project path in tool calls or initial turn.
      - Extracts: `sessionId`, `agent: 'Antigravity'`, `model`, `projectPath`, `start`, `end`, `filesTouched`, `commandsRun`, `claimedOutcome`.
    - Aggregator `getProjectSessions(projectPath, options)` returning sorted, deduplicated sessions.
  - In `scanner.mjs`:
    - In `scanProject(proj, cfg)`, call `getProjectSessions(proj.path)` and attach `sessions: [...]` (most recent 10 sessions).
    - Attribute agent activity to the project even when uncommitted.
  - In `public/app.js`:
    - In `renderProject`, display a "Recent Agent Sessions" section with account badge, timing, files touched, commands run, and claimed outcome summary.
Security:        Zero runtime dependencies. Read-only toward agent logs and repos. Paths validated against directory traversal. No secrets or credentials logged or exposed.
Steps:           
  1. Write tests in `test/agent-logs.test.mjs` with fixture session log samples for Claude Code, Codex, and Antigravity.
  2. Implement `agent-logs.mjs` to parse Claude Code, Codex, and Antigravity logs.
  3. Wire `agent-logs.mjs` into `scanner.mjs`.
  4. Render sessions table/cards in `public/app.js`.
  5. Run unit tests and run `node scanner.mjs` to verify real session extraction across projects.
Tests:           `node --test test/agent-logs.test.mjs`, `node scanner.mjs`
Rollback:        `git revert`
Open questions:  None
