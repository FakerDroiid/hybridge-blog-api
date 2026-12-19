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

test('HTTP serverless: el log interno conserva códigos útiles sin filtrar mensajes, URL, contraseña ni JWT', async t => {
  const privateMarker = 'postgresql://example:PRIVATE_TEST_PASSWORD@db.invalid/db?token=PRIVATE_TEST_JWT';
  const errors = [
    Object.assign(new Error(privateMarker), {
      name: 'SequelizeConnectionError', code: 'ETIMEDOUT',
      parent: { code: '28P01', message: privateMarker, detail: privateMarker },
      original: { code: 'ENOTFOUND', message: privateMarker },
      cause: { code: privateMarker, message: privateMarker }
    }),
    Object.assign(new Error(privateMarker), {
      name: privateMarker,
      parent: { code: privateMarker, message: privateMarker },
      original: { code: 'XX000', message: privateMarker }
    })
  ];
  const logs = [];
  let attempt = 0;
  const handler = createServerlessHandler({
    databaseFactory: () => ({ sequelize: { close: async () => {} } }),
    runMigrations: async () => { throw errors[attempt++]; },
    reportFailure: (code, diagnostic) => logs.push({ code, diagnostic })
  });
  const server = handler.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const url = `http://127.0.0.1:${server.address().port}/health`;
  for (let i = 0; i < errors.length; i += 1) {
    const response = await fetch(url);
    assert.equal(response.status, 503);
    const body = await response.text();
    assert.ok(!body.includes(privateMarker));
    assert.ok(!body.includes('28P01'));
    assert.ok(!body.includes('ENOTFOUND'));
    assert.ok(!body.includes('XX000'));
  }
  assert.deepEqual(logs[0].diagnostic, {
    name: 'SequelizeConnectionError', code: 'ETIMEDOUT', parentCode: '28P01', originalCode: 'ENOTFOUND'
  });
  assert.deepEqual(logs[1].diagnostic, { name: 'Error', originalCode: 'XX000' });
  const serialized = JSON.stringify(logs);
  for (const fragment of ['postgresql://', 'PRIVATE_TEST_PASSWORD', 'PRIVATE_TEST_JWT', 'db.invalid', 'message', 'detail']) {
    assert.ok(!serialized.includes(fragment));
  }
});
