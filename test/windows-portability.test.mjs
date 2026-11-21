import test from 'node:test';
import assert from 'node:assert/strict';
import { computeProjectIdentity } from '../agent/identity.mjs';
import { validateSafeCommand } from '../safe-commands.mjs';

test('computeProjectIdentity normalizes Windows drive letters and slashes consistently', () => {
  const winPath1 = 'C:\\Users\\manoj\\Projects\\cockpit';
  const winPath2 = 'c:/users/manoj/projects/cockpit';
  const winPath3 = 'C:/Users/manoj/Projects/cockpit';

  const key1 = computeProjectIdentity({ path: winPath1, machineId: 'windows-box' });
  const key2 = computeProjectIdentity({ path: winPath2, machineId: 'windows-box' });
  const key3 = computeProjectIdentity({ path: winPath3, machineId: 'windows-box' });

  assert.equal(key1, key2);
  assert.equal(key2, key3);
  assert.ok(key1.startsWith('local:windows-box:'));
});

test('validateSafeCommand accepts Windows executables with .exe, .cmd, and .bat extensions', () => {
  assert.equal(validateSafeCommand({ command: 'node.exe test.js' }).valid, true);
  assert.equal(validateSafeCommand({ command: 'npm.cmd test' }).valid, true);
  assert.equal(validateSafeCommand({ command: 'cargo.exe test' }).valid, true);
  assert.equal(validateSafeCommand({ command: 'pytest.exe' }).valid, true);
  assert.equal(validateSafeCommand({ command: 'python.exe -m unittest' }).valid, true);

  // Still rejects forbidden patterns on Windows
  assert.equal(validateSafeCommand({ command: 'del /f /s *.*' }).valid, false);
  assert.equal(validateSafeCommand({ command: 'node.exe && rm file' }).valid, false);
  assert.equal(validateSafeCommand({ command: 'npm.cmd run publish' }).valid, false);
});
