// Measures the built page as a visitor meets it (docs/phase-7-plan.md, unit 0): how much it
// downloads and how long until it can be used, at set network speeds; how long from choosing a
// place to the first new route on screen and to the finished run; and how many times the
// globe is drawn while the clock is paused and nothing is touched.
//
// Run by hand after `npm run build`, not in CI: times on a shared machine are too noisy to
// pass or fail on. The page is served from dist/ by a small server that compresses as GitHub
// Pages does (gzip) and gives the same cache time.
//
// Usage, in dashboard/:  node scripts/measure-page.ts [--dist dist] [--only load|route|paused]

import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, type Browser, type Page } from '@playwright/test';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.csv': 'text/csv',
};
/** Name, megabits a second down, round trip in ms, how many times slower the processor. */
const NETWORKS: readonly { name: string; mbit?: number; latency?: number; cpu?: number }[] = [
  { name: 'no limit' },
  { name: '30 Mb/s', mbit: 30, latency: 25 },
  { name: '4G, 9 Mb/s', mbit: 9, latency: 85 },
  { name: '4G, 9 Mb/s, processor 4x slower', mbit: 9, latency: 85, cpu: 4 },
];
const PARTS = ['load', 'route', 'paused'] as const;
const STORIES = ['explore', 'why', 'broken-satellite', 'changing-path', 'one-network', 'many-failures', 'failure', 'route', 'constellation', 'resilience'];

function argument(flag: string, fallback: string): string {
  const i = process.argv.indexOf(flag);
  return i < 0 ? fallback : (process.argv[i + 1] ?? fallback);
}

function serve(root: string): Promise<{ server: Server; url: string }> {
  const packed = new Map<string, Buffer>();
  const server = createServer((request, response) => {
    const path = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/');
    const file = resolve(root, `.${path === '/' ? '/index.html' : path}`);
    if (!file.startsWith(root + sep) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    let body = packed.get(file);
    if (body === undefined) {
      body = gzipSync(readFileSync(file), { level: 6 });
      packed.set(file, body);
    }
    response
      .writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'content-encoding': 'gzip',
        'content-length': body.length,
        'cache-control': 'max-age=600',
      })
      .end(body);
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('the server has no port');
      done({ server, url: `http://127.0.0.1:${address.port}/` });
    });
  });
}

const usable = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => document.body.dataset.ready === 'true', null, { timeout: 120_000 });
};

async function load(browser: Browser, url: string): Promise<void> {
  console.log('landing page: download and time until usable');
  for (const n of NETWORKS) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    if (n.mbit !== undefined) {
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: n.latency ?? 0, downloadThroughput: (n.mbit * 1e6) / 8, uploadThroughput: 1e6 / 8 });
    }
    if (n.cpu !== undefined) await cdp.send('Emulation.setCPUThrottlingRate', { rate: n.cpu });
    let bytes = 0;
    let requests = 0;
    cdp.on('Network.loadingFinished', (e) => {
      bytes += e.encodedDataLength;
      requests++;
    });
    const began = Date.now();
    await page.goto(url, { waitUntil: 'commit' });
    await usable(page);
    console.log(`  ${n.name}: usable after ${((Date.now() - began) / 1000).toFixed(1)} s, ${(bytes / 1e6).toFixed(2)} MB in ${requests} requests`);
    await context.close();
  }
}

/** From choosing a place in the sentence to the first change of the route shown, and to the
 * end of the run. The engine is downloaded and compiled before the first of the two runs. */
async function route(browser: Browser, url: string): Promise<void> {
  console.log('a new place chosen, no network limit');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(url);
  await usable(page);
  for (const [label, name] of [
    ['first run', 'Lagos'],
    ['second run', 'Sydney'],
  ] as const) {
    const box = page.locator('.sentence .place-input').nth(1);
    await box.click();
    await box.pressSequentially(name);
    await page.locator('.sentence [role="option"]').first().waitFor();
    await page.keyboard.press('ArrowDown');
    // Enter chooses the place, and the clock starts with it.
    await page.evaluate(() => {
      const w = window as unknown as { times: Promise<{ first: number; done: number }> };
      w.times = new Promise((resolve, reject) => {
        document.addEventListener(
          'keydown',
          () => {
            const home = document.querySelector('.home') as HTMLElement;
            const began = performance.now();
            let first: number | null = null;
            home.dataset.runState = 'measuring';
            const look = (): void => {
              const state = home.dataset.runState;
              const now = performance.now() - began;
              if (first === null && (state === 'partial' || state === 'done')) first = now;
              if (state === 'done') resolve({ first: first ?? now, done: now });
              else if (state === 'error' || now > 90_000) reject(new Error(`the run ended as ${state ?? ''}`));
              else setTimeout(look, 20);
            };
            setTimeout(look, 0);
          },
          { capture: true, once: true },
        );
      });
    });
    await page.keyboard.press('Enter');
    const times = await page.evaluate(() => (window as unknown as { times: Promise<{ first: number; done: number }> }).times);
    console.log(`  ${label}: first route after ${(times.first / 1000).toFixed(1)} s, finished after ${(times.done / 1000).toFixed(1)} s`);
  }
  await page.close();
}

/** WebGL clears in 2 s of pause: every drawn frame of the globe clears its canvas once. */
async function paused(browser: Browser, url: string): Promise<void> {
  console.log('globe drawn while paused and untouched, in 2 s');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    const w = window as unknown as { draws: number };
    w.draws = 0;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
    const clear = WebGL2RenderingContext.prototype.clear;
    WebGL2RenderingContext.prototype.clear = function (mask: number) {
      w.draws++;
      clear.call(this, mask);
    };
  });
  for (const story of STORIES) {
    await page.goto('about:blank');
    await page.goto(`${url}#${story}`);
    await usable(page);
    // A full page's clock is a pressed button while it plays; the other pages' button says
    // "Pause" then.
    await page.waitForTimeout(500);
    const playing = page.locator('.clock-play[aria-pressed="true"]').or(page.locator('.home-pause, .tour-pause').filter({ hasText: 'Pause' }));
    if ((await playing.count()) > 0) await playing.click();
    // The camera of a tour glides to its first step.
    await page.waitForTimeout(6000);
    const before = await page.evaluate(() => (window as unknown as { draws: number }).draws);
    await page.waitForTimeout(2000);
    const after = await page.evaluate(() => (window as unknown as { draws: number }).draws);
    console.log(`  ${story}: ${after - before} frames`);
  }
  await page.close();
}

const dist = resolve(argument('--dist', 'dist'));
if (!existsSync(resolve(dist, 'data/manifest.json'))) {
  console.error(`measure-page: ${dist} holds no built page with data (npm run build after the export)`);
  process.exit(2);
}
const only = argument('--only', '');
const { server, url } = await serve(dist);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const parts = { load, route, paused };
  for (const part of PARTS) if (only === '' || only === part) await parts[part](browser, url);
} finally {
  await browser.close();
  server.close();
}
