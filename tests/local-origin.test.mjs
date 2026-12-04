import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLocalHandler} from '../scripts/local-handler.mjs';
import {createHandler} from '../server/handler.mjs';

function settings(origin = 'http://localhost:5173') {
  return {
    APP_ORIGIN: origin,
    WORKER_API_URL: 'https://worker.test',
    WORKER_API_SECRET: 'test-worker-secret-'.repeat(3),
    SESSION_SECRET: 'test-session-secret-'.repeat(3),
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD_HASH: 'scrypt:' + '0'.repeat(32) + ':' + '0'.repeat(128),
  };
}

function request(origin) {
  return new Request('http://127.0.0.1:8788/api/logout', {
    method: 'POST',
    headers: origin === undefined ? {} : {Origin: origin},
  });
}

test('local API accepts either loopback hostname on the configured port', async () => {
  for (const configured of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
    const handler = createLocalHandler({env: settings(configured)});
    for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173']) {
      assert.equal((await handler(request(origin))).status, 200);
    }
  }
});

test('local API rejects other ports, protocols, hosts, and missing origins', async () => {
  const handler = createLocalHandler({env: settings()});
  for (const origin of [
    'http://127.0.0.1:5174', 'http://localhost:8788', 'https://127.0.0.1:5173',
    'http://evil.test:5173', 'http://localhost.evil.test:5173',
    'http://127.0.0.1:5173/path', 'null', undefined,
  ]) {
    assert.equal((await handler(request(origin))).status, 403, String(origin));
  }
});

test('production API still rejects loopback aliases', async () => {
  const handler = createHandler({env: settings()});
  assert.equal((await handler(request('http://localhost:5173'))).status, 200);
  assert.equal((await handler(request('http://127.0.0.1:5173'))).status, 403);
});

test('local wrapper keeps nonlocal configured origins strict', async () => {
  const handler = createLocalHandler({env: settings('https://hotel.test')});
  assert.equal((await handler(request('https://hotel.test'))).status, 200);
  assert.equal((await handler(request('http://127.0.0.1:5173'))).status, 403);
  assert.equal((await handler(request('https://evil.test'))).status, 403);
});
