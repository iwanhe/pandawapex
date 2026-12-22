import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { connectUserCode, registerUserLogins, scramVerifier } from '../src/engine/db.ts';
import { Browser, setup, type Env } from './helpers.ts';

// BUG-015: developer code runs on a connection that logs in as the workspace role, so RESET ROLE (or
// set_config('role', 'none', ...)) cannot take it back to the server's login role.
const PROBE = `
  - page: 20
    name: Uji role
    regions:
      - static_id: probe
        title: Probe
        type: dynamic_content
        source:
          plpgsql: |
            declare
               l text;
               n int;
            begin
               reset role;
               perform set_config('role', 'none', true);
               l := current_user || '/' || session_user;
               begin
                  select count(*) into n from rpx.app_users;
                  l := l || ' baca:ya';
               exception when insufficient_privilege then l := l || ' baca:ditolak';
               end;
               begin
                  execute 'set role postgres';
                  l := l || ' setrole:ya';
               exception when insufficient_privilege then l := l || ' setrole:ditolak';
               end;
               begin
                  execute 'set session authorization postgres';
                  l := l || ' sessauth:ya';
               exception when insufficient_privilege then l := l || ' sessauth:ditolak';
               end;
               return '<p id="hasil">' || rpx_rt.esc(l) || '</p>';
            end;
      - static_id: sqlprobe
        title: SQL
        type: classic_report
        source:
          sql: |
            with x as materialized (select set_config('role', 'none', true) as r)
            select (select r from x) as r, current_user::text as u, session_user::text as s
        columns:
          - { name: R, label: R }
          - { name: U, label: U }
          - { name: S, label: S }
`;

let env: Env;
before(async () => {
   const emp = readFileSync(new URL('../examples/emp/app.yaml', import.meta.url), 'utf8');
   env = await setup(`${emp}${PROBE}`);
});
after(async () => { await env?.close(); });

describe('developer code logs in as the workspace role (BUG-015)', () => {
   test('RESET ROLE, set_config(role) and SET ROLE do not leave the workspace role; rpx.* stays out of reach', async () => {
      const b = new Browser(env);
      await b.login('iwan');
      const p = await b.open(`${env.base}/20`);
      assert.equal(p.statusCode, 200, p.body.slice(0, 400));
      const out = /<p id="hasil">([^<]*)<\/p>/.exec(p.body)?.[1];
      const role = `ws_${env.ws}`;
      assert.equal(out, `${role}/${role} baca:ditolak setrole:ditolak sessauth:ditolak`);
      // a plain report query: the same
      const cells = [...p.body.slice(p.body.indexOf('id="sqlprobe"')).matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map(m => m[1]);
      assert.deepEqual(cells.slice(1, 3), [role, role]);
   });

   const role = () => `ws_${env.ws}`;
   const stored = async () => (await env.pool.query('select db_password from rpx.workspaces where db_role = $1', [role()])).rows[0].db_password as string | null;
   const otherPool = () => new pg.Pool({ connectionString: (env.pool as unknown as { options: { connectionString: string } }).options.connectionString, max: 2 });
   async function loginAs(password: string) {
      const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost/postgres');
      const db = (await env.pool.query('select current_database() as d')).rows[0].d;
      const c = new pg.Client({ host: url.hostname, port: Number(url.port || 5432), database: db, user: role(), password });
      await c.connect();
      const u = (await c.query('select session_user::text as u')).rows[0].u;
      await c.end();
      return u;
   }

   test('ws create gives the role LOGIN with a random password kept in rpx.workspaces; the server stores only a SCRAM verifier', async () => {
      const r = (await env.pool.query('select rolcanlogin, rolpassword from pg_authid where rolname = $1', [role()])).rows[0];
      assert.equal(r.rolcanlogin, true);
      assert.match(r.rolpassword, /^SCRAM-SHA-256\$4096:/);
      const pw = await stored();
      assert.match(pw ?? '', /^[0-9a-f]{48,64}$/);
      assert.ok(!r.rolpassword.includes(pw!));
      assert.equal(await loginAs(pw!), role());
   });

   test('a wrong or missing password is renewed by an engine that may alter roles; migration 0015 sets one for old workspaces', async () => {
      // a server that trusts local connections (pg_hba "trust") accepts any password: nothing to renew there
      const checksPasswords = await loginAs('bukan-kata-sandinya').then(() => false, () => true);
      const other = otherPool();
      try {
         registerUserLogins(other, {});
         await env.pool.query("update rpx.workspaces set db_password = 'salah' where db_role = $1", [role()]);
         const c = await connectUserCode(other, role());
         assert.equal((await c.query('select session_user::text as u')).rows[0].u, role());
         c.release();
         const renewed = await stored();
         if (checksPasswords) assert.notEqual(renewed, 'salah');
         assert.equal(await loginAs(renewed!), role());
      } finally {
         await other.end();
      }
      // an install from before 0015: the role cannot log in and no password is kept
      await env.pool.query(`alter role ${role()} with nologin`);
      await env.pool.query('update rpx.workspaces set db_password = null where db_role = $1', [role()]);
      await env.pool.query(readFileSync(new URL('../db/migrations/0015_workspace_login.sql', import.meta.url), 'utf8'));
      assert.equal(await loginAs((await stored())!), role());
      // the running server's pool opened with the old password: it reconnects with the new one
      const b = new Browser(env);
      await b.login('iwan');
      assert.equal((await b.open(`${env.base}/20`)).statusCode, 200);
   });

   test('only workspace roles; RPX_WS_LOGIN=off is the old (unsafe) connection of the server', async () => {
      await assert.rejects(connectUserCode(env.pool, 'postgres'), /Not a workspace role/);
      const other = new pg.Pool({ connectionString: (env.pool as unknown as { options: { connectionString: string } }).options.connectionString, max: 1 });
      try {
         assert.equal(registerUserLogins(other, { RPX_WS_LOGIN: 'off' }).legacy, true);
         const c = await connectUserCode(other, `ws_${env.ws}`);
         assert.notEqual((await c.query('select session_user::text as u')).rows[0].u, `ws_${env.ws}`);
         c.release();
      } finally {
         await other.end();
      }
   });

   test('scramVerifier has the shape PostgreSQL stores', () => {
      const v = scramVerifier('pencil', Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64'));
      assert.match(v, /^SCRAM-SHA-256\$4096:W22ZaJ0SNY7soEsUEjb6gQ==\$[A-Za-z0-9+/]{43}=:[A-Za-z0-9+/]{43}=$/);
   });
});
