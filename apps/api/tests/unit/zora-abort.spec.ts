import http from 'node:http';
import { describe, expect, it } from 'vitest';

describe('Zora AI HTTP disconnect cancellation (Node 18+/26+)', () => {
  it('does NOT abort on normal completed POST and DOES abort on true client disconnect', async () => {
    const events = { normalAborted: false, clientAborted: false };
    let reqNum = 0;

    const server = http.createServer((req, res) => {
      reqNum += 1;
      const isFirst = reqNum === 1;
      const controller = new AbortController();
      req.resume();
      req.on('end', async () => {
        const onClose = () => {
          if (!res.writableEnded) {
            controller.abort();
            if (isFirst) events.normalAborted = true;
            else events.clientAborted = true;
          }
        };
        res.on('close', onClose);
        await new Promise((r) => setTimeout(r, 120));
        if (!res.writableEnded && !res.destroyed) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        }
        res.off('close', onClose);
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const url = `http://127.0.0.1:${addr.port}/`;

    // 1. Normal request completes cleanly WITHOUT aborting
    const okRes = await fetch(url, { method: 'POST', body: JSON.stringify({ prompt: 'hello' }) });
    expect(okRes.status).toBe(200);
    expect(events.normalAborted).toBe(false);

    // 2. Prematurely aborted client request triggers res 'close' with !writableEnded -> ABORTS
    const ac = new AbortController();
    const aborted = fetch(url, { method: 'POST', body: JSON.stringify({ prompt: 'cancel me' }), signal: ac.signal })
      .catch((e: Error) => e.name);
    setTimeout(() => ac.abort(), 30);
    expect(await aborted).toBe('AbortError');
    await new Promise((r) => setTimeout(r, 150));
    expect(events.clientAborted).toBe(true);

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
