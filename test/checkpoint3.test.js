'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createCheckpoint3App } = require('../examples/checkpoint3');

test('ejemplo autónomo CP3 respeta el contrato literal de DELETE', async t => {
  const posts = [{ id: 1, title: 'Dato de prueba' }];
  const server = createCheckpoint3App(posts).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const endpoint = `http://127.0.0.1:${server.address().port}/api/posts`;
  const remove = body => fetch(endpoint, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  await t.test('sin id: 400', async () => { assert.equal((await remove({})).status, 400); });
  await t.test('id inexistente: 404', async () => { assert.equal((await remove({ id: 99 })).status, 404); });
  await t.test('id existente: 204 sin cuerpo y registro eliminado', async () => {
    const response = await remove({ id: 1 });
    assert.equal(response.status, 204);
    assert.equal(await response.text(), '');
    assert.equal(posts.length, 0);
  });
});
