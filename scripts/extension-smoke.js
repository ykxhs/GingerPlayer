import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const projectRoot = resolve(dirname(scriptPath), '..');
const chromeExtensionPath = projectRoot.replaceAll('\\', '/');
const chromePath = findChromePath();

function findChromePath() {
  return [
    process.env.CHROME_PATH,
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
    process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/snap/bin/chromium'
  ].filter(Boolean).find((candidate) => existsSync(candidate));
}

function launchChrome(userDataDir) {
  if (!chromePath) throw new Error('Chrome executable not found; set CHROME_PATH to run extension smoke verification.');

  const chromeArgs = [
    ...(process.env.GINGER_CHROME_HEADLESS === '1' ? ['--headless=new'] : []),
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=DisableLoadExtensionCommandLineSwitch',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `--disable-extensions-except=${chromeExtensionPath}`,
    `--load-extension=${chromeExtensionPath}`,
    'about:blank'
  ];

  return spawn(chromePath, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
}

async function waitForDevToolsPort(userDataDir, timeoutMs = 10000) {
  const activePortPath = join(userDataDir, 'DevToolsActivePort');
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    if (existsSync(activePortPath)) {
      const [port] = readFileSync(activePortPath, 'utf8').trim().split(/\r?\n/);
      if (port) return Number(port);
    }
    await delay(100);
  }

  throw new Error('Chrome did not expose DevToolsActivePort');
}

async function readJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`DevTools request failed: ${response.status}`);
  return response.json();
}
async function waitForExtensionId(userDataDir, timeoutMs = 10000) {
  const preferencesPath = join(userDataDir, 'Default', 'Preferences');
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    if (existsSync(preferencesPath)) {
      const preferences = JSON.parse(readFileSync(preferencesPath, 'utf8'));
      const settings = preferences.extensions?.settings || {};
      const match = Object.entries(settings).find(([, value]) => value?.manifest?.name === 'GingerPlayer');
      if (match) return match[0];
    }
    await delay(250);
  }

  throw new Error('GingerPlayer extension was not registered in the Chrome profile');
}

async function waitForExtensionTargets(port, timeoutMs = 10000) {
  const start = Date.now();
  let latest = [];
  let latestDiagnostics = [];

  while (Date.now() - start < timeoutMs) {
    latest = await readJson(`http://127.0.0.1:${port}/json/list`);
    latestDiagnostics = [];
    const target = await validateExtensionTarget(latest, latestDiagnostics);
    if (target) return { target, targets: latest };
    await delay(250);
  }

  const urls = latestDiagnostics.length ? latestDiagnostics.join(', ') : latest.map((target) => `${target.type}:${target.url || target.title}`).join(', ');
  throw new Error(`GingerPlayer extension background target not found. Targets: ${urls}`);
}

export async function validateExtensionTarget(targets, diagnostics = []) {
  const candidates = targets.filter((target) => target.url?.startsWith('chrome-extension://') && target.webSocketDebuggerUrl);
  for (const target of candidates) {
    try {
      const name = await evaluateCdp(target.webSocketDebuggerUrl, 'globalThis.chrome?.runtime?.getManifest ? chrome.runtime.getManifest().name : null');
      diagnostics.push(`${target.type}:${target.url}:${name || 'no manifest'}`);
      if (name === 'GingerPlayer') return target;
    } catch (error) {
      diagnostics.push(`${target.type}:${target.url}:${error.message}`);
    }
  }
  return null;
}

function evaluateCdp(webSocketDebuggerUrl, expression) {
  return new Promise((resolveEvaluate, rejectEvaluate) => {
    const socket = new WebSocket(webSocketDebuggerUrl);
    const id = 1;
    const timeout = setTimeout(() => {
      socket.close();
      rejectEvaluate(new Error('CDP evaluation timed out'));
    }, 8000);

    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, awaitPromise: true, returnByValue: true }
      }));
    });
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      clearTimeout(timeout);
      socket.close();
      if (message.error) rejectEvaluate(new Error(message.error.message));
      else if (message.result?.exceptionDetails) rejectEvaluate(new Error(message.result.exceptionDetails.text || 'CDP exception'));
      else resolveEvaluate(message.result?.result?.value);
    });
    socket.addEventListener('error', () => {
      clearTimeout(timeout);
      rejectEvaluate(new Error('CDP WebSocket failed'));
    });
  });
}


function isLoadExtensionBlocked(output) {
  return /--load-extension is not allowed in Google Chrome/i.test(output || '');
}

function loadExtensionBlockedMessage() {
  return 'This Google Chrome build rejects --load-extension; set CHROME_PATH to a Chromium or Chrome for Testing executable, then rerun this smoke check.';
}
function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), 'ginger-extension-smoke-'));
  const chrome = launchChrome(userDataDir);
  let stderr = '';
  chrome.stderr.on('data', (chunk) => {
    stderr += chunk;
  });

  try {
    await waitForDevToolsPort(userDataDir);
    const extensionId = await waitForExtensionId(userDataDir);
    console.log(`PASS extension smoke: chrome-extension://${extensionId}/popup.html`);
    console.log(`PASS isolated profile: ${userDataDir}`);
  } catch (error) {
    if (isLoadExtensionBlocked(stderr) || /extension was not registered/i.test(error.message)) throw new Error(loadExtensionBlockedMessage());
    if (stderr.trim()) console.error(stderr.trim());
    throw error;
  } finally {
    chrome.kill();
    setTimeout(() => rmSync(userDataDir, { recursive: true, force: true }), 500).unref?.();
  }
}

if (process.argv[1] === scriptPath) {
  main().catch((error) => {
    console.error(`FAIL extension smoke: ${error.message}`);
    process.exitCode = 1;
  });
}