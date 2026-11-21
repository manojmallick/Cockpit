# 2-1: Multi-Machine Project Identity & Aggregator

Goal:            Enable cross-machine project identity matching, latest-work attribution, and divergence detection across Manoj's Macs.
Done when:       
  - `computeProjectIdentity` generates consistent `identityKey` using normalized git remote (`remote:<normalized>`) or machine-scoped id (`local:<machineFingerprint>:<pathSlug>`) for local-only repos.
  - Agent `/api/v1/projects` returns `identityKey`, `machine`, and git commit details for each project.
  - Multi-machine aggregation algorithm (`aggregateMachineProjects`) groups projects across all paired machines (e.g. Air, Pro, Mac mini) and answers "Which Mac has my latest work on X?".
  - Divergence detector flags branch head mismatches (same branch name with differing commit hashes), stale copies, and multi-machine dirty edits.
  - Mobile UI (`DashboardScreen` & `ProjectDetailScreen`) displays aggregated cross-machine view with divergence badges and machine copy comparisons.
  - Test suite passes with comprehensive unit tests in `test/multi-machine-identity.test.mjs`.
Touches:         `agent/identity.mjs` (new), `agent/multi-machine.mjs` (new), `agent/endpoints.mjs`, `mobile/src/types.ts`, `mobile/src/services/aggregator.ts` (new), `mobile/src/screens/DashboardScreen.tsx`, `mobile/src/screens/ProjectDetailScreen.tsx`, `mobile/App.tsx`, `test/multi-machine-identity.test.mjs` (new).
Not touching:    Zero runtime dependencies invariant in Cockpit core. Destructive git operations (pure read-only view).
Design:          
  - Identity Key:
    - Remotes: `remote:${normRemote(remoteUrl)}` e.g. `remote:github.com/manojmallick/Cockpit`
    - Local: `local:${machineFingerprint || hostname}:${slug(path)}`
  - Multi-Machine Aggregation:
    - Input: Array of `{ machine: MachineInfo, projects: ProjectSummary[] }` from paired machines.
    - Output: Array of `AggregatedProject` containing:
      - `identityKey`: string
      - `name`: string
      - `remote`: string | null
      - `latestCommit`: `{ hash, message, author, date, machineName, machineId }`
      - `latestMachine`: string (the machine holding the newest commit)
      - `copies`: `MachineCopy[]` (branch, commit hash, ahead, behind, dirty, machineName)
      - `divergenceFlags`: `DivergenceFlag[]`
  - Divergence Rules:
    - `branch-divergence`: Two copies on the same branch have different commit hashes.
    - `copy-behind`: A copy's branch is behind upstream or another machine's head.
    - `dirty-concurrent`: More than one machine has uncommitted changes on the same repo.
Security:        Read-only observation. No remote git fetch/pull executed without user authorization.
Steps:           
  1. Write tests in `test/multi-machine-identity.test.mjs` for identity calculation, aggregation, and divergence rules.
  2. Implement `agent/identity.mjs` and `agent/multi-machine.mjs`.
  3. Integrate identity keys and machine metadata into `agent/endpoints.mjs`.
  4. Implement `mobile/src/services/aggregator.ts` and update `mobile/src/types.ts`.
  5. Enhance mobile screens (`DashboardScreen`, `ProjectDetailScreen`, `App.tsx`) to support aggregated view.
  6. Verify full test suite and manual verification.
Tests:           `node --test test/multi-machine-identity.test.mjs` and `node --test test/*.test.mjs`.
Rollback:        `git revert`
Open questions:  None.
