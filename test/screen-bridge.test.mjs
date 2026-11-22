import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  parseRustDeskId,
  getScreenStatus,
  getPrimaryLanIp,
  resetScreenStatusCache
} from '../agent/screen.mjs';

test('parseRustDeskId extracts machine ID from different TOML styles', () => {
  assert.equal(parseRustDeskId('id = "123456789"\npassword = "test"'), '123456789');
  assert.equal(parseRustDeskId("id = '987654321'\n"), '987654321');
  assert.equal(parseRustDeskId('id = 55667788\nname = "Mac"'), '55667788');
  assert.equal(parseRustDeskId('id = "mac-mini-01"'), 'mac-mini-01');
  assert.equal(parseRustDeskId('random = 123'), null);
  assert.equal(parseRustDeskId(null), null);
});

test('getScreenStatus parses config file and generates valid deep link', () => {
  resetScreenStatusCache();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-screen-test-'));
  const mockApp = path.join(tmpDir, 'RustDesk.app');
  const mockConf = path.join(tmpDir, 'RustDesk.toml');

  fs.mkdirSync(mockApp);
  fs.writeFileSync(mockConf, 'id = "998877665"\n', 'utf8');

  try {
    const status = getScreenStatus({
      appPath: mockApp,
      configPath: mockConf
    });

    assert.equal(status.installed, true);
    assert.equal(status.rustdeskId, '998877665');
    assert.equal(status.screenUri, 'rustdesk://998877665');
    assert.equal(status.downloadUri, 'https://rustdesk.com/download');
    assert.equal(status.setupDoc, 'docs/screen-setup.md');
    assert.ok(status.directIp);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getScreenStatus respects config override', () => {
  resetScreenStatusCache();
  const status = getScreenStatus({
    config: {
      machine: {
        rustdeskId: 'override-123'
      }
    },
    appPath: '/non/existent/path'
  });

  assert.equal(status.installed, false);
  assert.equal(status.rustdeskId, 'override-123');
  assert.equal(status.screenUri, 'rustdesk://override-123');
});

test('getPrimaryLanIp returns valid IP string', () => {
  const ip = getPrimaryLanIp();
  assert.ok(typeof ip === 'string');
  assert.ok(ip.split('.').length === 4);
});
