'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { once } = require('node:events');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const spkiPem = publicKey.export({ type: 'spki', format: 'pem' });
function makeToken(sub) {
  const now = Math.floor(Date.now() / 1000);
  const enc = v => Buffer.from(JSON.stringify(v)).toString('base64url');
  const inp = enc({ alg: 'RS256', kid: 'df-03r3' }) + '.' + enc({
    iss: 'https://securetoken.google.com/void-reformer-auth',
    aud: 'void-reformer-auth',
    sub, iat: now - 5, exp: now + 3600, auth_time: now - 5,
    email_verified: true, firebase: { sign_in_provider: 'google.com' }
  });
  return inp + '.' + crypto.sign('RSA-SHA256', Buffer.from(inp), privateKey).toString('base64url');
}

process.env.APP_AUTH_MODE = 'firebase';
process.env.APP_AUTH_ORIGIN = 'https://preview.example.com';
process.env.FIREBASE_WEB_API_KEY = 'synthetic_public_firebase_key_000';
process.env.FIREBASE_WEB_APP_ID = '1:12345:web:abcdef';
process.env.SUPABASE_URL = 'https://mock.supabase.local';
process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_synthetic_test_key_000';

test('signed RS256 two-account E2E isolates docs, vectors, deletion, and logout', async (t) => {
  const store = {};
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('http://127.0.0.1:')) return realFetch(url, opts);
    if (u === 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com') {
      return Response.json({ 'df-03r3': spkiPem }, { headers: { 'cache-control': 'max-age=3600' } });
    }
    if (u.includes('mock.supabase.local/rest/v1/')) {
      const parsed = new URL(u);
      const table = parsed.pathname.split('/').pop();
      const method = (opts.method || 'GET').toUpperCase();
      const body = opts.body ? JSON.parse(opts.body) : undefined;
      if (!store[table]) store[table] = [];
      const match = row => {
        for (const [k, v] of parsed.searchParams.entries()) {
          if (k === 'order' || k === 'limit') continue;
          if (v.startsWith('eq.') && String(row[k]) !== v.slice(3)) return false;
        }
        return true;
      };
      if (method === 'GET') return Response.json(store[table].filter(match));
      if (method === 'POST') {
        const row = { id: 'row-' + (store[table].length + 1), created_at: new Date().toISOString(), ...body };
        store[table].push(row);
        return Response.json([row], { status: 201 });
      }
      if (method === 'DELETE') {
        const matched = store[table].filter(match);
        store[table] = store[table].filter(r => !match(r));
        return Response.json(matched);
      }
    }
    throw new Error('Unexpected fetch URL: ' + u);
  });

  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const exchange = async (sub) => {
      const r = await realFetch(base + '/auth/firebase/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://preview.example.com' },
        body: JSON.stringify({ token: makeToken(sub) })
      });
      assert.equal(r.status, 200);
      return (r.headers.get('set-cookie') || '').split(';')[0];
    };
    const ckA = await exchange('uid-alice');
    const ckB = await exchange('uid-bob');
    const hA = { Cookie: ckA, Origin: 'https://preview.example.com', 'Content-Type': 'application/json' };
    const hB = { Cookie: ckB, Origin: 'https://preview.example.com', 'Content-Type': 'application/json' };

    store.docuai_docs_firebase_accounts = [
      { id: 'doc-a', owner_id: 'uid-alice', title: 'Alice Doc', format: 'readme', raw_code: 'const a = 1;', generated_doc: '# Alice' },
      { id: 'doc-b', owner_id: 'uid-bob', title: 'Bob Doc', format: 'readme', raw_code: 'const b = 2;', generated_doc: '# Bob' }
    ];
    await realFetch(base + '/api/rag/index-code', { method: 'POST', headers: hA, body: JSON.stringify({ code_text: 'function aliceSecret() { return 123456; }', title: 'a.js' }) });
    await realFetch(base + '/api/rag/index-code', { method: 'POST', headers: hB, body: JSON.stringify({ code_text: 'function bobSecret() { return 654321; }', title: 'b.js' }) });

    const histA = await (await realFetch(base + '/api/history', { headers: { Cookie: ckA } })).json();
    assert.deepEqual(histA.map(d => d.id), ['doc-a']);
    await realFetch(base + '/api/history/doc-b', { method: 'DELETE', headers: hA });
    assert.equal(store.docuai_docs_firebase_accounts.some(d => d.id === 'doc-b'), true);
    await realFetch(base + '/api/rag/clear', { method: 'POST', headers: hA });
    assert.deepEqual(store.docuai_vectors_firebase_accounts.map(v => v.owner_id), ['uid-bob']);
    await realFetch(base + '/api/history/doc-a', { method: 'DELETE', headers: hA });
    assert.equal(store.docuai_docs_firebase_accounts.some(d => d.id === 'doc-a'), false);

    const logout = await realFetch(base + '/auth/logout', { method: 'POST', headers: hA });
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('set-cookie') || '', /Expires=Thu, 01 Jan 1970/);
    assert.equal((await realFetch(base + '/api/history')).status, 401);
  } finally {
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  }
});
