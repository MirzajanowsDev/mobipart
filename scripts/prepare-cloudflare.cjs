const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.cloudflare', 'output', 'v0');
const worker = path.join(output, 'workers', 'default');
fs.mkdirSync(path.join(worker, 'bundle'), { recursive: true });
fs.cpSync(path.join(root, 'dist-web'), path.join(worker, 'assets'), { recursive: true });
fs.copyFileSync(path.join(__dirname, 'cloudflare-worker.mjs'), path.join(worker, 'bundle', 'worker.mjs'));
fs.writeFileSync(path.join(output, 'config.json'), JSON.stringify({ buildContext: { isPreview: false } }));
fs.writeFileSync(path.join(worker, 'worker.config.json'), JSON.stringify({
  name: process.env.MOBIPART_WORKER_NAME||'mobipart', compatibilityDate: '2026-11-06', workersDev: true,
  env: { ASSETS: { type: 'assets' } },
  assets: { notFoundHandling: 'single-page-application', runWorkerFirst: ['/assets/assets/*.mp4'] },
  observability: { enabled: true, traces: { enabled: true } },
  manifest: { type: 'complete', mainModule: 'worker.mjs', modules: { 'worker.mjs': { type: 'esm' } } },
}));
