import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Browser, setup, type Env } from './helpers.ts';

// Scripts and style sheets carry a version (hash of their content) in their address, so browsers fetch a new file after
// an update without Ctrl+F5; versioned addresses are cached for good, unversioned ones for an hour.
let env: Env;
before(async () => { env = await setup(); });
after(async () => { await env?.close(); });

test('pages link rpx.js and the style sheets with a content version; versioned files are immutable', async () => {
   const b = new Browser(env);
   const login = await b.open(`${env.base}/login`);
   const v = (name: string) => createHash('sha256').update(readFileSync(new URL(`../src/client/${name}`, import.meta.url))).digest('hex').slice(0, 10);
   for (const f of ['rpx.js', 'components.css', 'tokens.css', 'fonts.css']) {
      assert.match(login.body, new RegExp(`"/static/${f.replace('.', '\\.')}\\?v=${v(f)}"`), f);
   }
   const dev = await b.get('/builder/login');
   assert.match(dev.body, new RegExp(`/static/rpx\\.js\\?v=${v('rpx.js')}`));
   const pinned = await b.get(`/static/rpx.js?v=${v('rpx.js')}`);
   assert.equal(pinned.statusCode, 200);
   assert.equal(pinned.headers['cache-control'], 'public, max-age=31536000, immutable');
   assert.equal((await b.get('/static/rpx.js')).headers['cache-control'], 'public, max-age=3600');
});
