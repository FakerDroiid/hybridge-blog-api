'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { mkdtempSync, unlinkSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const jwt = require('jsonwebtoken');
const { createDatabase } = require('../models');
const { createApp } = require('../app');
const { migrate, migrator } = require('../scripts/migrate');

test('Hybridge Blog: peticiones HTTP reales, Passport y base SQLite persistente', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'hybridge-blog-'));
  const storage = join(temp, 'integration.sqlite');
  const secret = randomBytes(32).toString('hex');
  const password = randomBytes(18).toString('hex');
  const db = createDatabase({ storage });
  await migrate(db.sequelize);
  const app = createApp(db, { jwtSecret: secret });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await db.sequelize.close();
    unlinkSync(storage);
    rmdirSync(temp);
  });
  const request = async (path, { method = 'GET', body, token } = {}) => {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, text, headers: response.headers, json: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : undefined };
  };
  let token, userId, authorId, postId;

  await t.test('migración versionada es idempotente y crea las tres tablas', async () => {
    assert.equal((await migrate(db.sequelize)).length, 0);
    assert.deepEqual((await migrator(db.sequelize).executed()).map(item => item.name), ['001-initial']);
    const tables = await db.sequelize.getQueryInterface().showAllTables();
    for (const table of ['Authors', 'Posts', 'Users']) assert.ok(tables.includes(table));
  });
  await t.test('GET base y health responden 200; lecturas son públicas', async () => {
    assert.equal((await request('/')).status, 200);
    assert.equal((await request('/health')).json.status, 'ok');
    assert.deepEqual((await request('/api/posts')).json, []);
    assert.deepEqual((await request('/api/authors')).json, []);
  });
  await t.test('los seis endpoints mutantes y DELETE con body rechazan sin token: 401', async () => {
    const endpoints = [['POST', '/api/authors'], ['PATCH', '/api/authors/1'], ['DELETE', '/api/authors/1'], ['POST', '/api/posts'], ['PATCH', '/api/posts/1'], ['DELETE', '/api/posts/1'], ['DELETE', '/api/posts']];
    for (const [method, path] of endpoints) assert.equal((await request(path, { method, body: {} })).status, 401, `${method} ${path}`);
  });
  await t.test('registro: 201, email normalizado, hash bcrypt y ninguna contraseña expuesta', async () => {
    const response = await request('/api/signup', { method: 'POST', body: { name: 'Usuario de prueba', email: 'BLOG@EXAMPLE.TEST', password } });
    assert.equal(response.status, 201);
    assert.equal(response.json.email, 'blog@example.test');
    assert.ok(!Object.hasOwn(response.json, 'password'));
    userId = response.json.id;
    const stored = await db.User.scope('withPassword').findByPk(userId);
    assert.notEqual(stored.password, password);
    assert.match(stored.password, /^\$2[ab]\$10\$/);
    assert.ok(!Object.hasOwn((await db.User.findByPk(userId)).toJSON(), 'password'));
  });
  await t.test('registro valida datos y evita emails duplicados', async () => {
    assert.equal((await request('/api/signup', { method: 'POST', body: { name: 'X', email: 'bad', password } })).status, 400);
    assert.equal((await request('/api/signup', { method: 'POST', body: { name: 'X', email: 'x@example.test', password: 'short' } })).status, 400);
    assert.equal((await request('/api/signup', { method: 'POST', body: { name: 'X', email: 'blog@example.test', password } })).status, 409);
  });
  await t.test('Passport local rechaza credenciales incorrectas y emite JWT válido', async () => {
    assert.equal((await request('/api/login', { method: 'POST', body: { email: 'blog@example.test', password: 'incorrecta' } })).status, 401);
    assert.equal((await request('/api/login', { method: 'POST', body: {} })).status, 400);
    const response = await request('/api/login', { method: 'POST', body: { email: 'blog@example.test', password } });
    assert.equal(response.status, 200);
    assert.equal(response.json.token_type, 'Bearer');
    token = response.json.token;
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'hybridge-blog-api', audience: 'hybridge-blog-client' });
    assert.equal(payload.id, userId);
    assert.equal(payload.exp - payload.iat, 3600);
    assert.ok(!Object.hasOwn(payload, 'password'));
  });
  await t.test('perfil exige JWT y no expone el hash', async () => {
    assert.equal((await request('/api/profile')).status, 401);
    const profile = await request('/api/profile', { token });
    assert.equal(profile.status, 200);
    assert.equal(profile.json.id, userId);
    assert.ok(!Object.hasOwn(profile.json, 'password'));
  });
  await t.test('JWT inválido, expirado, firmado con otra clave y de usuario inexistente: 401', async () => {
    const opts = { algorithm: 'HS256', issuer: 'hybridge-blog-api', audience: 'hybridge-blog-client' };
    const invalid = [
      'invalid.token', jwt.sign({ id: userId }, secret, { ...opts, expiresIn: -1 }),
      jwt.sign({ id: userId }, randomBytes(32).toString('hex'), opts), jwt.sign({ id: 99999 }, secret, opts)
    ];
    for (const invalidToken of invalid) assert.equal((await request('/api/profile', { token: invalidToken })).status, 401);
  });
  await t.test('CRUD autores: crear, listar, leer, editar y validaciones', async () => {
    assert.equal((await request('/api/authors', { method: 'POST', token, body: { name: '  ' } })).status, 400);
    const created = await request('/api/authors', { method: 'POST', token, body: { name: 'Autora inicial' } });
    assert.equal(created.status, 201);
    authorId = created.json.id;
    assert.equal((await request(`/api/authors/${authorId}`)).json.name, 'Autora inicial');
    assert.equal((await request('/api/authors')).json.length, 1);
    const updated = await request(`/api/authors/${authorId}`, { method: 'PATCH', token, body: { name: 'Autora revisada' } });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.name, 'Autora revisada');
    assert.equal((await request(`/api/authors/${authorId}`, { method: 'PATCH', token, body: { name: null } })).status, 400);
  });
  await t.test('crear publicaciones valida campos, autor y relación; devuelve 201', async () => {
    assert.equal((await request('/api/posts', { method: 'POST', token, body: {} })).status, 400);
    assert.equal((await request('/api/posts', { method: 'POST', token, body: { title: '', content: 'X', authorId } })).status, 400);
    assert.equal((await request('/api/posts', { method: 'POST', token, body: { title: 'X', content: 'X', authorId: 99999 } })).status, 404);
    const created = await request('/api/posts', { method: 'POST', token, body: { title: 'Primer post', content: 'Contenido inicial', authorId } });
    assert.equal(created.status, 201);
    postId = created.json.id;
    const post = await db.Post.findByPk(postId, { include: [{ model: db.Author, as: 'author' }] });
    assert.equal(post.author.id, authorId);
    assert.equal((await db.Author.findByPk(authorId, { include: ['posts'] })).posts.length, 1);
    await assert.rejects(db.Post.create({ title: 'Huérfano', content: 'X', authorId: 88888 }), error => error.name === 'SequelizeForeignKeyConstraintError');
  });
  await t.test('lectura colección y recurso; PATCH conserva campos no enviados', async () => {
    const list = await request('/api/posts');
    assert.equal(list.status, 200);
    assert.equal(list.json[0].author.name, 'Autora revisada');
    assert.equal((await request(`/api/posts/${postId}`)).json.content, 'Contenido inicial');
    const updated = await request(`/api/posts/${postId}`, { method: 'PATCH', token, body: { title: 'Título actualizado' } });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.content, 'Contenido inicial');
    assert.equal((await request(`/api/posts/${postId}`, { method: 'PATCH', token, body: {} })).status, 400);
    assert.equal((await request(`/api/posts/${postId}`, { method: 'PATCH', token, body: { authorId: 99999 } })).status, 404);
    assert.equal((await request(`/api/posts/${postId}`, { method: 'PATCH', token, body: { id: 99 } })).status, 400);
  });
  await t.test('404 para recursos ausentes; 400 para identificadores inválidos', async () => {
    for (const path of ['/api/posts/99999', '/api/authors/99999']) {
      assert.equal((await request(path)).status, 404);
      assert.equal((await request(path, { method: 'PATCH', token, body: { name: 'X' } })).status, 404);
      assert.equal((await request(path, { method: 'DELETE', token })).status, 404);
    }
    for (const id of ['abc', '1.2', '-1', '9007199254740992']) assert.equal((await request(`/api/posts/${id}`)).status, 400);
  });
  await t.test('la persistencia se comprueba desde otra conexión SQLite al mismo archivo', async () => {
    const reopened = createDatabase({ storage });
    try {
      await reopened.sequelize.authenticate();
      assert.equal((await reopened.Post.findByPk(postId)).title, 'Título actualizado');
      assert.equal((await reopened.Author.findByPk(authorId)).name, 'Autora revisada');
    } finally { await reopened.sequelize.close(); }
  });
  await t.test('autor con publicaciones activas no se elimina: 409', async () => {
    assert.equal((await request(`/api/authors/${authorId}`, { method: 'DELETE', token })).status, 409);
  });
  await t.test('CP3 DELETE id en BODY: sin id=400, ausente=404, existente=204 VACÍO', async () => {
    assert.equal((await request('/api/posts', { method: 'DELETE', token })).status, 400);
    for (const id of [null, [], {}, 0, -1, 'abc']) assert.equal((await request('/api/posts', { method: 'DELETE', token, body: { id } })).status, 400);
    assert.equal((await request('/api/posts', { method: 'DELETE', token, body: { id: 99999 } })).status, 404);
    const removed = await request('/api/posts', { method: 'DELETE', token, body: { id: postId } });
    assert.equal(removed.status, 204);
    assert.equal(removed.text, '');
    assert.equal((await request(`/api/posts/${postId}`)).status, 404);
    assert.equal((await request('/api/posts', { method: 'DELETE', token, body: { id: postId } })).status, 404);
    assert.ok((await db.Post.findByPk(postId, { paranoid: false })).deletedAt);
  });
  await t.test('DELETE /posts/:id y /authors/:id devuelven 204 vacío y borrado lógico', async () => {
    const created = await request('/api/posts', { method: 'POST', token, body: { title: 'Otro post', content: 'Contenido', authorId } });
    const removed = await request(`/api/posts/${created.json.id}`, { method: 'DELETE', token });
    assert.equal(removed.status, 204);
    assert.equal(removed.text, '');
    const removedAuthor = await request(`/api/authors/${authorId}`, { method: 'DELETE', token });
    assert.equal(removedAuthor.status, 204);
    assert.equal(removedAuthor.text, '');
    assert.equal((await request(`/api/authors/${authorId}`)).status, 404);
    assert.ok((await db.Author.findByPk(authorId, { paranoid: false })).deletedAt);
  });
  await t.test('un usuario eliminado ya no puede usar su JWT', async () => {
    await (await db.User.findByPk(userId)).destroy();
    assert.equal((await request('/api/profile', { token })).status, 401);
  });
  await t.test('JSON mal formado y ruta desconocida se manejan sin revelar detalles', async () => {
    const response = await fetch(base + '/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{invalid' });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'Datos inválidos.' });
    assert.equal((await request('/no-existe')).status, 404);
  });
});

test('configuración rechaza producción sin PostgreSQL y secretos débiles', () => {
  assert.throws(() => createDatabase({ production: true }), /DATABASE_URL/);
  assert.throws(() => createApp({}, { jwtSecret: 'weak' }), /JWT_SECRET/);
});
