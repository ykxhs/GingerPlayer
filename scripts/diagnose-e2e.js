import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const projectRoot = resolve(dirname(scriptPath), '..');

const defaultChromeProfileDirectory = process.env.CHROME_USER_DATA_DIR || defaultChromeUserDataDirectory();

const chromeCandidates = [
  process.env.CHROME_PATH,
  process.env.ProgramFiles && join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
  process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe'),
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/snap/bin/chromium'
].filter(Boolean);

function result(status, label, detail) {
  return { status, label, detail };
}

function readManifest(root) {
  const manifestPath = join(root, 'manifest.json');
  if (!existsSync(manifestPath)) return null;
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

export function checkManifestReferences(root = projectRoot) {
  const manifest = readManifest(root);
  if (!manifest) return [result('fail', 'manifest.json', 'missing')];

  const files = [
    manifest.action?.default_popup,
    manifest.background?.service_worker,
    ...((manifest.permissions || []).includes('offscreen') ? ['offscreen.html', 'src/offscreen.js'] : []),
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.content_scripts || []).flatMap((script) => script.js || []),
    ...(manifest.declarative_net_request?.rule_resources || []).map((ruleset) => ruleset.path)
  ].filter(Boolean);
  const uniqueFiles = [...new Set(files)];

  return uniqueFiles.map((file) =>
    result(existsSync(join(root, file)) ? 'pass' : 'fail', labelForManifestFile(file, manifest), file)
  );
}
export function checkManifestReadiness(root = projectRoot) {
  const manifest = readManifest(root);
  if (!manifest) return [result('fail', 'manifest readiness', 'manifest.json missing')];

  const permissions = manifest.permissions || [];
  const hosts = manifest.host_permissions || [];
  const hasPageInjection = Boolean((manifest.content_scripts || []).length || permissions.includes('scripting'));

  return [
    result(manifest.manifest_version === 3 ? 'pass' : 'fail', 'manifest_version', String(manifest.manifest_version || 'missing')),
    ...['storage', 'tabs', 'offscreen', 'declarativeNetRequestWithHostAccess'].map((permission) =>
      result(permissions.includes(permission) ? 'pass' : 'fail', `permission ${permission}`, permission)
    ),
    ...['https://api.bilibili.com/*', 'https://www.bilibili.com/*', 'https://*.bilivideo.com/*'].map((host) =>
      result(hosts.includes(host) ? 'pass' : 'fail', `host permission ${host}`, host)
    ),
    result(!hasPageInjection ? 'pass' : 'fail', 'page injection disabled', hasPageInjection ? 'remove scripting/content_scripts' : 'offscreen playback')
  ];
}

export function checkChromeCandidates(candidates = chromeCandidates) {
  const chromePath = candidates.find((candidate) => existsSync(candidate));
  return [
    chromePath
      ? result('pass', 'Chrome executable', chromePath)
      : result('warn', 'Chrome executable', 'not found; set CHROME_PATH or load the extension manually')
  ];
}

export function checkChromeProfileDirectory(profileDirectory = defaultChromeProfileDirectory, stat = statSync) {
  try {
    const profile = stat(profileDirectory);
    return [
      profile.isDirectory()
        ? result('pass', 'Chrome profile directory', profileDirectory)
        : result('warn', 'Chrome profile directory', profileDirectory + ' is not a directory')
    ];
  } catch (error) {
    const detail = error?.code === 'EACCES' || error?.code === 'EPERM'
      ? profileDirectory + ' is not readable; check permissions before manual E2E'
      : profileDirectory + ' missing; launch Chrome once before manual E2E';
    return [result('warn', 'Chrome profile directory', detail)];
  }
}

export function summarizeDiagnostics(results) {
  return results.reduce(
    (summary, item) => {
      summary[item.status] += 1;
      return summary;
    },
    { pass: 0, warn: 0, fail: 0 }
  );
}

function defaultChromeUserDataDirectory() {
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return join(process.env.LOCALAPPDATA, 'Google/Chrome/User Data');
  }
  if (process.platform === 'darwin' && process.env.HOME) {
    return join(process.env.HOME, 'Library/Application Support/Google/Chrome');
  }
  if (process.env.HOME) return join(process.env.HOME, '.config/google-chrome');
  return 'Chrome user data directory';
}

function labelForManifestFile(file, manifest) {
  if (file === manifest.action?.default_popup) return 'popup';
  if (file === manifest.background?.service_worker) return 'background service worker';
  if (file === 'offscreen.html') return 'offscreen document';
  if (file === 'src/offscreen.js') return 'offscreen player';
  if ((manifest.declarative_net_request?.rule_resources || []).some((ruleset) => ruleset.path === file)) {
    return `network rules ${file}`;
  }
  if ((manifest.content_scripts || []).some((script) => (script.js || []).includes(file))) {
    return `content script ${file}`;
  }
  return `asset ${file}`;
}

function printDiagnostics(results) {
  for (const item of results) {
    const marker = item.status === 'pass' ? 'PASS' : item.status === 'warn' ? 'WARN' : 'FAIL';
    console.log(`${marker} ${item.label}: ${item.detail}`);
  }

  const summary = summarizeDiagnostics(results);
  console.log(`Summary: ${summary.pass} pass, ${summary.warn} warn, ${summary.fail} fail`);
  if (summary.fail > 0) process.exitCode = 1;
}

if (process.argv[1] === scriptPath) {
  printDiagnostics([...checkManifestReferences(projectRoot), ...checkManifestReadiness(projectRoot), ...checkChromeCandidates(), ...checkChromeProfileDirectory()]);
}
