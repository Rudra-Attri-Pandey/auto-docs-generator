const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = 'local-test-only-not-a-production-secret';
process.env.ADMIN_PASSWORD = 'local-test-only';
for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OMNIROUTE_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','NVIDIA_API_KEY']) delete process.env[key];
test('HTTP validation and application startup', async () => {
  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const health = await fetch(base + '/health'); assert.equal(health.status, 200); assert.equal((await health.json()).ok, true);
    const response = await fetch(base + '/api/generate-docs', {method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(response.status,400);
    assert.ok((await response.json()).error);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-powered-by'), null);
    

    const unavailable = await fetch(base + '/api/generate-docs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'const total = 2;', format: 'readme' })
    });
    assert.equal(unavailable.status, 503);
    const body = await unavailable.json();
    assert.match(body.error, /unavailable/i);
    assert.deepEqual(Object.keys(body), ['error']);

  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test('generation sends the configured Gemini credential only to Google', async (t) => {
  process.env.GEMINI_API_KEY = 'synthetic-gemini-config';
  const realFetch = globalThis.fetch;
  const server = require('../server').listen(0, '127.0.0.1');
  let request;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    request = { headers: options.headers, body: JSON.parse(options.body) };
    return Response.json({ choices: [{ message: { content: '# Usage\nCall totalPrice.' } }] });
  });

  try {
    await once(server, 'listening');
    const response = await realFetch('http://127.0.0.1:' + server.address().port + '/api/generate-docs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'export const totalPrice = () => 2;' })
    });
    assert.equal(response.status, 200);
    assert.equal(request.headers.Authorization, 'Bearer synthetic-gemini-config');
    assert.match(request.body.model, /^gemini-/);
    assert.match(request.body.messages[1].content, /totalPrice/);
    assert.match(request.body.messages[0].content, /only the requested README/);
    assert.doesNotMatch(request.body.messages[0].content, /Summarize only changes/);
    assert.equal((await response.json()).generatedDoc, '# Usage\nCall totalPrice.');
  } finally {
    delete process.env.GEMINI_API_KEY;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});


test('Account toolbar is global and optional keys are page-memory only', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  assert.equal((html.match(/id="vr-account"/g) || []).length, 1);
  assert.ok(html.indexOf('id="vr-account"') < html.indexOf('id="view-dashboard-container"'));
  assert.doesNotMatch(js, /localStorage\.(getItem|setItem)\(['"]docuforge-(apikey|username)['"]/);
  assert.match(js, /let pageApiKey = ''/);
  assert.match(js, /const userKey = pageApiKey/);
  assert.doesNotMatch(html, /JWT Token Validated:|WASM SQLite Storage:|stored safely in local browser storage/);
  assert.doesNotThrow(() => new (require('node:vm').Script)(js));
});
