'use strict';
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { configurePassport } = require('./auth/passport');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function parseId(value) {
  if (typeof value !== 'number' && typeof value !== 'string') throw new HttpError(400, 'El id debe ser un entero positivo.');
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new HttpError(400, 'El id debe ser un entero positivo.');
  return Number(value);
}
function text(value, field, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new HttpError(400, `${field} es obligatorio y debe tener entre 1 y ${max} caracteres.`);
  return value.trim();
}
function fields(body, allowed, required = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Se requiere un objeto JSON.');
  if (Object.keys(body).some(key => !allowed.includes(key))) throw new HttpError(400, 'Hay campos no permitidos.');
  if (required.some(key => !Object.hasOwn(body, key))) throw new HttpError(400, 'Faltan campos obligatorios.');
}
async function find(Model, id, label) {
  const result = await Model.findByPk(parseId(id));
  if (!result) throw new HttpError(404, `${label} no encontrado.`);
  return result;
}
function createApp(db, { jwtSecret } = {}) {
  if (typeof jwtSecret !== 'string' || jwtSecret.length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres.');
  const app = express();
  const passport = configurePassport(db, jwtSecret);
  const protectedRoute = passport.authenticate('jwt', { session: false });
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use(passport.initialize());
  app.get('/', (req, res) => res.json({ message: 'Bienvenido a la API de Hybridge Blog Posts' }));
  app.get('/health', async (req, res) => { await db.sequelize.authenticate(); res.json({ status: 'ok' }); });

  app.post('/api/signup', async (req, res) => {
    fields(req.body, ['name', 'email', 'password'], ['name', 'email', 'password']);
    const name = text(req.body.name, 'name', 150);
    const email = text(req.body.email, 'email', 254).toLowerCase();
    const password = req.body.password;
    if (typeof password !== 'string' || password.length < 10 || Buffer.byteLength(password, 'utf8') > 72) throw new HttpError(400, 'La contraseña debe tener al menos 10 caracteres y como máximo 72 bytes.');
    const user = await db.User.create({ name, email, password: await bcrypt.hash(password, 10) });
    res.status(201).json({ id: user.id, name: user.name, email: user.email });
  });
  app.post('/api/login', (req, res, next) => {
    try {
      fields(req.body, ['email', 'password'], ['email', 'password']);
      text(req.body.email, 'email', 254);
      if (typeof req.body.password !== 'string' || !req.body.password || Buffer.byteLength(req.body.password, 'utf8') > 72) throw new HttpError(400, 'Contraseña inválida.');
      next();
    } catch (error) { next(error); }
  }, passport.authenticate('local', { session: false }), (req, res) => {
    const token = jwt.sign({ id: req.user.id }, jwtSecret, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hybridge-blog-api', audience: 'hybridge-blog-client' });
    res.json({ token, token_type: 'Bearer', expires_in: 3600 });
  });
  app.get('/api/profile', protectedRoute, (req, res) => res.json({ id: req.user.id, email: req.user.email, name: req.user.name }));

  // Autores: GET públicos; POST, PATCH y DELETE protegidos con Passport JWT.
  app.get('/api/authors', async (req, res) => res.json(await db.Author.findAll({ order: [['id', 'ASC']], limit: 100 })));
  app.get('/api/authors/:id', async (req, res) => res.json(await find(db.Author, req.params.id, 'Autor')));
  app.post('/api/authors', protectedRoute, async (req, res) => {
    fields(req.body, ['name'], ['name']);
    const author = await db.Author.create({ name: text(req.body.name, 'name', 150) });
    res.status(201).json(author);
  });
  app.patch('/api/authors/:id', protectedRoute, async (req, res) => {
    const author = await find(db.Author, req.params.id, 'Autor');
    fields(req.body, ['name'], ['name']);
    await author.update({ name: text(req.body.name, 'name', 150) });
    res.json(author);
  });
  app.delete('/api/authors/:id', protectedRoute, async (req, res) => {
    const author = await find(db.Author, req.params.id, 'Autor');
    if (await db.Post.count({ where: { authorId: author.id } })) throw new HttpError(409, 'El autor aún tiene publicaciones activas.');
    await author.destroy();
    res.status(204).end();
  });

  // Publicaciones: CRUD del CP5. Una publicación debe apuntar a un autor existente.
  app.get('/api/posts', async (req, res) => res.json(await db.Post.findAll({ order: [['id', 'ASC']], limit: 100, include: [{ model: db.Author, as: 'author' }] })));
  app.get('/api/posts/:id', async (req, res) => res.json(await find(db.Post, req.params.id, 'Publicación')));
  app.post('/api/posts', protectedRoute, async (req, res) => {
    fields(req.body, ['title', 'content', 'authorId'], ['title', 'content', 'authorId']);
    const title = text(req.body.title, 'title', 200);
    const content = text(req.body.content, 'content', 20000);
    const author = await find(db.Author, req.body.authorId, 'Autor');
    const post = await db.Post.create({ title, content, authorId: author.id });
    res.status(201).json(post);
  });
  app.patch('/api/posts/:id', protectedRoute, async (req, res) => {
    const post = await find(db.Post, req.params.id, 'Publicación');
    fields(req.body, ['title', 'content', 'authorId']);
    if (!Object.keys(req.body).length) throw new HttpError(400, 'Envía al menos un campo para actualizar.');
    const changes = {};
    if (Object.hasOwn(req.body, 'title')) changes.title = text(req.body.title, 'title', 200);
    if (Object.hasOwn(req.body, 'content')) changes.content = text(req.body.content, 'content', 20000);
    if (Object.hasOwn(req.body, 'authorId')) changes.authorId = (await find(db.Author, req.body.authorId, 'Autor')).id;
    await post.update(changes);
    res.json(post);
  });
  app.delete('/api/posts/:id', protectedRoute, async (req, res) => {
    const post = await find(db.Post, req.params.id, 'Publicación');
    await post.destroy();
    res.status(204).end();
  });
  // Contrato literal del CP3: el id llega en el BODY; 204 no lleva JSON ni texto.
  app.delete('/api/posts', protectedRoute, async (req, res) => {
    fields(req.body, ['id'], ['id']);
    const post = await find(db.Post, req.body.id, 'Publicación');
    await post.destroy();
    res.status(204).end();
  });

  app.use((req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    if (error.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ error: 'El registro ya existe.' });
    if (error.name === 'SequelizeValidationError' || error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Datos inválidos.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Cuerpo de solicitud demasiado grande.' });
    if (error.name === 'SequelizeForeignKeyConstraintError') return res.status(409).json({ error: 'La operación entra en conflicto con una relación existente.' });
    return res.status(500).json({ error: 'Error interno del servidor.' });
  });
  return app;
}
module.exports = { createApp };
