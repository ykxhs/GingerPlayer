import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  checkChromeCandidates,
  checkChromeProfileDirectory,
  checkManifestReadiness,
  checkManifestReferences,
  summarizeDiagnostics
} from '../scripts/diagnose-e2e.js';

test('diagnostics fail when the extension manifest references a missing file', () => {
  const root = mkdtempSync(join(tmpdir(), 'ginger-diagnostics-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'popup.html'), '');
  writeFileSync(join(root, 'src/background.js'), '');
  writeFileSync(
    join(root, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      action: { default_popup: 'popup.html' },
      background: { service_worker: 'src/background.js' },
      content_scripts: [{ js: ['src/missing-bridge.js'] }]
    })
  );

  const results = checkManifestReferences(root);

  assert.deepEqual(
    results.filter((result) => result.status === 'fail').map((result) => result.label),
    ['content script src/missing-bridge.js']
  );
});
test('diagnostics report duplicated manifest file references once', () => {
  const root = mkdtempSync(join(tmpdir(), 'ginger-diagnostics-'));
  writeFileSync(join(root, 'popup.html'), '');
  writeFileSync(join(root, 'icon.png'), '');
  writeFileSync(
    join(root, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      action: {
        default_popup: 'popup.html',
        default_icon: { 16: 'icon.png' }
      },
      icons: { 16: 'icon.png' }
    })
  );

  const labels = checkManifestReferences(root).map((result) => result.label);

  assert.deepEqual(labels, ['popup', 'asset icon.png']);
});
test('diagnostics include declarative network rule resources', () => {
  const root = mkdtempSync(join(tmpdir(), 'ginger-diagnostics-'));
  writeFileSync(
    join(root, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      declarative_net_request: {
        rule_resources: [{ id: 'media', enabled: true, path: 'rules/missing.json' }]
      }
    })
  );

  assert.deepEqual(checkManifestReferences(root), [{
    status: 'fail',
    label: 'network rules rules/missing.json',
    detail: 'rules/missing.json'
  }]);
});
test('diagnostics fail when required playback manifest settings are missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'ginger-diagnostics-'));
  writeFileSync(
    join(root, 'manifest.json'),
    JSON.stringify({
      manifest_version: 2,
      permissions: ['storage'],
      host_permissions: ['https://api.bilibili.com/*'],
      content_scripts: []
    })
  );

  const failures = checkManifestReadiness(root)
    .filter((result) => result.status === 'fail')
    .map((result) => result.label);

  assert.deepEqual(failures, [
    'manifest_version',
    'permission tabs',
    'permission offscreen',
    'permission declarativeNetRequestWithHostAccess',
    'host permission https://www.bilibili.com/*',
    'host permission https://*.bilivideo.com/*'
  ]);
});test('diagnostics pass when a Chrome candidate exists', () => {
  const root = mkdtempSync(join(tmpdir(), 'ginger-diagnostics-'));
  const chromePath = join(root, 'chrome.exe');
  writeFileSync(chromePath, '');

  assert.deepEqual(checkChromeCandidates([chromePath]), [
    {
      status: 'pass',
      label: 'Chrome executable',
      detail: chromePath
    }
  ]);
});
test('diagnostics warn when the Chrome profile directory is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'ginger-diagnostics-'));
  const missingProfile = join(root, 'Missing User Data');

  assert.deepEqual(checkChromeProfileDirectory(missingProfile), [
    {
      status: 'warn',
      label: 'Chrome profile directory',
      detail: `${missingProfile} missing; launch Chrome once before manual E2E`
    }
  ]);
});
test('diagnostics warn when the Chrome profile directory is not readable', () => {
  const profile = 'C:/Users/example/AppData/Local/Google/Chrome/User Data';
  const stat = () => {
    const error = new Error('access denied');
    error.code = 'EACCES';
    throw error;
  };

  assert.deepEqual(checkChromeProfileDirectory(profile, stat), [
    {
      status: 'warn',
      label: 'Chrome profile directory',
      detail: `${profile} is not readable; check permissions before manual E2E`
    }
  ]);
});test('diagnostics summary counts pass warn and fail states', () => {
  assert.deepEqual(
    summarizeDiagnostics([
      { status: 'pass', label: 'manifest' },
      { status: 'warn', label: 'Chrome' },
      { status: 'fail', label: 'popup' },
      { status: 'pass', label: 'icons' }
    ]),
    { pass: 2, warn: 1, fail: 1 }
  );
});
