'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');

test('static blocklist returns 404 for private, URL-encoded, and root doc paths', async () => {
  delete process.env.APP_AUTH_MODE;
  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const blocked = [
      '/server.js', '/%73erver.js', '/%2573erver.js',
      '/supabase.js', '/db.js', '/firebase-auth.js', '/firebase-token.js',
      '/account-schema.sql', '/FIREBASE-AUTH-ROLLOUT.md', '/FIREBASE-AUTH-ROLLOUT%2Emd',
      '/test/api.test.cjs', '/%74est/api.test.cjs', '/docs/foo',
      '/AGENTS.md', '/ROOM.md', '/SKILL.md', '/llms.txt',
      '/package.json', '/package-lock.json', '/.env', '/vercel.json'
    ];
    for (const target of blocked) {
      assert.equal((await fetch(base + target)).status, 404, `Expected 404 for ${target}`);
    }
    for (const pub of ['/app.js', '/styles.css', '/index.html', '/health']) {
      assert.equal((await fetch(base + pub)).status, 200, `Expected 200 for ${pub}`);
    }
  } finally {
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  }
});

test('DocuForge UI regression guards: overlay, Escape, RAG mobile width, profile, badge, loadHistoryItem', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

  // Overlay visible inside <=1024px media query and hidden on desktop
  const mobileBlock = css.slice(css.indexOf('@media (max-width: 1024px)'));
  assert.match(mobileBlock, /\.mobile-nav-overlay\s*\{[^}]*display:\s*block/s);
  assert.match(css.slice(0, css.indexOf('@media (max-width: 1024px)')), /\.mobile-nav-overlay\s*\{[^}]*display:\s*none/s);

  // Escape-key dismissal and idempotent close helper
  assert.match(js, /function closeMobileNav/);
  assert.match(js, /e\.key === 'Escape'/);

  // Mobile profile trigger wired to profile modal
  assert.match(html, /id="mobile-profile-trigger"/);
  assert.match(js, /mobileProfileTrigger/);

  // RAG mobile overflow guards (no grid-column: span 3 forcing 3 tracks)
  assert.doesNotMatch(html, /grid-column:\s*span\s*3/);
  assert.doesNotMatch(js, /grid-column:\s*span\s*3/);
  assert.match(html, /class="rag-search-row"/);
  assert.match(css, /\.rag-search-row/);

  // Unconfigured status badge must not glow lime unless .live is applied
  const baseBadge = /\.status-badge\s*\{[^}]*\}/.exec(css)[0];
  assert.doesNotMatch(baseBadge, /--neon-lime/);
  const baseDot = /\.status-badge::before\s*\{[^}]*\}/.exec(css)[0];
  assert.doesNotMatch(baseDot, /--neon-lime/);
  assert.match(css, /\.status-badge\.live\s*\{[^}]*--neon-lime/s);

  // loadHistoryItem implemented without inline onclick and checks res.ok
  assert.match(js, /function loadHistoryItem\s*\(/);
  assert.match(js, /window\.loadHistoryItem = loadHistoryItem/);
  assert.doesNotMatch(js, /onclick="loadHistoryItem/);
  assert.match(js, /fetch\('\/api\/history'\);\s*if\s*\(!res\.ok\)/);
  assert.doesNotThrow(() => new (require('node:vm').Script)(js));
});

test('account-schema.sql is idempotent, restores RLS policies, and omits mismatched doc_id FK', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'account-schema.sql'), 'utf8');
  assert.doesNotMatch(sql, /default\s*\(\s*\(\s*select/i);
  assert.doesNotMatch(sql, /add\s+foreign\s+key/i);
  assert.match(sql, /create\s+index\s+if\s+not\s+exists/i);
  assert.match(sql, /check\s*\(\s*length\(owner_id\)\s+between\s+1\s+and\s+128\s*\)/i);
  for (const policy of ['owner_select', 'owner_insert', 'owner_update', 'owner_delete']) {
    assert.match(sql, new RegExp(policy), `Missing RLS policy ${policy}`);
  }
  assert.match(sql, /void-reformer-auth/);
  assert.match(sql, /email_verified/);
  assert.match(sql, /sign_in_provider/);
});
