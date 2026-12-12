/** Boot real hospital nodes on temporary databases, for HTTP tests. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { boot, buildApp, type NodeContext } from '../src/index.js';
import { closeDb } from '../src/db/client.js';
import { registerPeers } from '../src/core/peers.js';
import { seedDemoData } from '../src/seed/demo-data.js';
import { DEMO_PASSWORD } from '../src/seed/fixtures.js';

export interface TestNode {
  ctx: NodeContext;
  url: string;
  call: (method: string, path: string, options?: { token?: string; body?: unknown; headers?: Record<string, string> }) => Promise<{ status: number; body: any }>;
  login: (username: string, password?: string) => Promise<string>;
  close: () => Promise<void>;
}

export async function startNode(options: { orgId?: string; orgName?: string; demo?: boolean } = {}): Promise<TestNode> {
  const dir = mkdtempSync(join(tmpdir(), 'sijil-test-'));
  const ctx = await boot({
    orgId: options.orgId ?? 'org-hospital-a',
    orgName: options.orgName ?? 'Hospital A',
    dbPath: join(dir, 'node.db'),
    keysDir: join(dir, 'keys'),
    peerToken: 'test-peer-token',
    peers: '',
  });
  if (options.demo ?? true) await seedDemoData(ctx);
  const server: Server = await new Promise((resolve) => {
    const s = buildApp(ctx).listen(0, '127.0.0.1', () => resolve(s));
  });
  ctx.bus.start();
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const call: TestNode['call'] = async (method, path, { token, body, headers } = {}) => {
    const res = await fetch(`${url}/api/v1${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* non-JSON error page */ }
    return { status: res.status, body: parsed };
  };

  return {
    ctx,
    url,
    call,
    login: async (username, password = DEMO_PASSWORD) => {
      const r = await call('POST', '/auth/login', { body: { username, password } });
      if (r.status !== 200) throw new Error(`login ${username}: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body.token as string;
    },
    close: async () => {
      ctx.bus.stop();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      closeDb(ctx.db);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Point two running nodes at each other. */
export function pair(a: TestNode, b: TestNode): void {
  registerPeers(a.ctx.db, [{ orgId: b.ctx.orgId, url: b.url }]);
  registerPeers(b.ctx.db, [{ orgId: a.ctx.orgId, url: a.url }]);
}
