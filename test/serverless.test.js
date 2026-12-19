'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const express = require('express');
const { createDatabase } = require('../models');
const { migrate } = require('../scripts/migrate');
const { createServerlessHandler } = require('../lib/serverless-handler');

test('HTTP serverless: un fallo inicial cierra el pool y la siguiente petición se recupera; el arranque concurrente se comparte', async t => {
  const databases = [];
  const failures = [];
  const secret = randomBytes(32).toString('hex');
  let attempts = 0;
  let closedFailedPool = 0;
  const handler = createServerlessHandler({
    databaseFactory() {
      const database = createDatabase({ storage: ':memory:' });
      databases.push(database);
      if (databases.length === 1) {
        const close = database.sequelize.close.bind(database.sequelize);
        database.sequelize.close = async () => { closedFailedPool += 1; return close(); };
      }
      return database;
    },
    async runMigrations(sequelize) {
      attempts += 1;
      if (attempts === 1) throw new Error('Fallo transitorio simulado; este texto no debe publicarse.');
      return migrate(sequelize);
    },
    readSecret: () => secret,
    reportFailure: code => failures.push(code)
  });
  const server = handler.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    for (const database of databases.slice(1)) await database.sequelize.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  const failed = await fetch(base + '/health');
  assert.equal(failed.status, 503);
  assert.equal((await failed.json()).error, 'Servicio temporalmente no disponible.');
  assert.equal(closedFailedPool, 1);
  assert.equal(failures.length, 1);
  assert.ok(!failures[0].includes('Fallo transitorio'));

  const recovered = await Promise.all([fetch(base + '/health'), fetch(base + '/health')]);
  for (const response of recovered) {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
  }
  assert.equal(attempts, 2, 'las dos peticiones de recuperación comparten una inicialización');
  assert.equal(databases.length, 2);
  const posts = await fetch(base + '/api/posts');
  assert.equal(posts.status, 200);
  assert.deepEqual(await posts.json(), []);
  assert.equal(attempts, 2, 'la aplicación válida se reutiliza sin nuevas migraciones');
});

test('HTTP serverless: un error durante limpieza no oculta el fallo inicial ni bloquea el reintento', async t => {
  let attempts = 0;
  let closeCalls = 0;
  const handler = createServerlessHandler({
    databaseFactory: () => ({ sequelize: { close: async () => { closeCalls += 1; throw new Error('Error de cierre simulado.'); } } }),
    runMigrations: async () => { attempts += 1; if (attempts === 1) throw new Error('Error de arranque simulado.'); },
    buildApplication: () => { const app = express(); app.get('/', (req, res) => res.json({ status: 'ok' })); return app; },
    readSecret: () => randomBytes(32).toString('hex'),
    reportFailure: () => {}
  });
  const server = handler.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const failed = await fetch(url);
  assert.equal(failed.status, 503);
  await failed.text();
  assert.equal(closeCalls, 1);
  const recovered = await fetch(url);
  assert.equal(recovered.status, 200);
  assert.deepEqual(await recovered.json(), { status: 'ok' });
  assert.equal(attempts, 2);
});
