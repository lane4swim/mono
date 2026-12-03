// Startet die echte API als Kindprozess des Lasttests (siehe harness.ts).
// Der Server hat damit einen eigenen Prozess und eine eigene Event-Loop —
// die Arbeit des Lastgenerators verfälscht seine Latenzen nicht.
//
// Verwendet dasselbe buildApp() und denselben PrismaSyncGateway wie in
// Produktion. Nur der Sync-Service wird hier gebaut, damit die Wartezeit
// des Pulls (LOAD_PULL_SETTLE_MS) verkürzt werden kann, statt der 60
// Sekunden aus Produktion abzuwarten.
//
// IPC: sendet { type: 'listening', port }, sobald er bereit ist, und
// beantwortet { type: 'stats' } mit Event-Loop-Verzögerung und Speicher.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { loadEnv } from '../src/config/env.js';
import { buildApp } from '../src/app.js';
import { getPrisma } from '../src/db/prisma.js';
import { PrismaSyncGateway } from '../src/modules/sync/sync.gateway.js';
import { createSyncService } from '../src/modules/sync/sync.service.js';

async function main() {
  const env = loadEnv();
  const pullSettleMs = Number(process.env.LOAD_PULL_SETTLE_MS ?? '0');
  const syncService = createSyncService({ gateway: new PrismaSyncGateway(getPrisma()), pullSettleMs });
  const app = await buildApp(env, { syncService });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  const loopDelay = monitorEventLoopDelay({ resolution: 10 });
  loopDelay.enable();
  let peakRss = process.memoryUsage().rss;
  const rssSampler = setInterval(() => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
  }, 250);
  rssSampler.unref();

  process.on('message', (msg: { type?: string }) => {
    if (msg?.type === 'stats') {
      const toMs = (ns: number) => Math.round(ns / 1e4) / 100;
      process.send?.({
        type: 'stats',
        eventLoopDelayP50Ms: toMs(loopDelay.percentile(50)),
        eventLoopDelayP99Ms: toMs(loopDelay.percentile(99)),
        eventLoopDelayMaxMs: toMs(loopDelay.max),
        rssMb: Math.round(process.memoryUsage().rss / 1048576),
        peakRssMb: Math.round(peakRss / 1048576),
      });
      loopDelay.reset();
      peakRss = process.memoryUsage().rss;
    } else if (msg?.type === 'shutdown') {
      void app.close().then(() => getPrisma().$disconnect()).finally(() => process.exit(0));
    }
  });

  process.send?.({ type: 'listening', port });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
