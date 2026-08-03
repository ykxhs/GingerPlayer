import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const projectRoot = resolve(dirname(scriptPath), '..');
const artifactsDir = join(projectRoot, 'artifacts');
const screenshotPath = join(artifactsDir, 'ginger-preview.png');
const chromePath = findChromePath();

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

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

function createStaticServer(root) {
  return createServer((request, response) => {
    const requestUrl = new URL(request.url || '/', 'http://127.0.0.1');
    const pathname = requestUrl.pathname === '/' ? '/preview.html' : requestUrl.pathname;
    const filePath = resolve(root, `.${decodeURIComponent(pathname)}`);

    if (!filePath.startsWith(root)) {
      response.writeHead(403);
      response.end('Forbidden');
      return;
    }

    try {
      const body = readFileSync(filePath);
      response.writeHead(200, { 'Content-Type': contentTypes[extname(filePath)] || 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end('Not found');
    }
  });
}

function listen(server) {
  return new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => resolveListen(server.address().port));
  });
}

function runChrome(url) {
  if (!chromePath) throw new Error('Chrome executable not found; set CHROME_PATH to run visual smoke verification.');
  mkdirSync(artifactsDir, { recursive: true });

  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--virtual-time-budget=5000',
    `--screenshot=${screenshotPath}`,
    '--window-size=390,700',
    url
  ];

  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(chromePath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill();
      rejectRun(new Error('Chrome visual smoke timed out'));
    }, 20000);

    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', rejectRun);
    child.on('exit', (code) => {
      clearTimeout(timeout);
      if (code === 0) resolveRun();
      else rejectRun(new Error(`Chrome exited with ${code}: ${stderr.trim()}`));
    });
  });
}

export function validateScreenshot(path = screenshotPath) {
  const bytes = readFileSync(path);
  const signature = bytes.subarray(0, 8).toString('hex');
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const size = statSync(path).size;

  if (signature !== '89504e470d0a1a0a') throw new Error('visual smoke screenshot is not a PNG');
  if (width !== 390 || height !== 700) throw new Error(`visual smoke screenshot size is ${width}x${height}, expected 390x700`);
  if (size < 30000) throw new Error(`visual smoke screenshot is too small (${size} bytes), likely blank or incomplete`);

  return { path, width, height, size };
}

async function main() {
  const server = createStaticServer(projectRoot);
  const port = await listen(server);
  const url = `http://127.0.0.1:${port}/preview.html`;

  try {
    await runChrome(url);
    const result = validateScreenshot();
    console.log(`PASS visual smoke: ${result.path}`);
    console.log(`PASS screenshot: ${result.width}x${result.height}, ${result.size} bytes`);
  } finally {
    server.close();
  }
}

if (process.argv[1] === scriptPath) {
  main().catch((error) => {
    console.error(`FAIL visual smoke: ${error.message}`);
    process.exitCode = 1;
  });
}
