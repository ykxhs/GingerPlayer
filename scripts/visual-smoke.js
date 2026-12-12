import { runExtensionSmoke } from './extension-smoke.js';

runExtensionSmoke({ screenshots: true }).catch((error) => {
  console.error('FAIL visual smoke: ' + error.message);
  process.exitCode = 1;
});
