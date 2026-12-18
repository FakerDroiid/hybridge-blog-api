'use strict';
// Adaptador HTTP para Vercel: conserva rutas, modelos y Passport del proyecto.
const express = require('express');
const { createApp } = require('../app');
const { databaseFromEnv, migrate } = require('../scripts/migrate');

let readiness;
function readyApp() {
  if (!readiness) readiness = (async () => {
    const database = databaseFromEnv();
    await migrate(database.sequelize);
    return createApp(database, { jwtSecret: process.env.JWT_SECRET });
  })();
  return readiness;
}
const handler = express();
handler.use(async (req, res, next) => {
  try { const app = await readyApp(); return app(req, res, next); }
  catch (error) {
    const code = !process.env.DATABASE_URL ? 'DATABASE_CONFIGURATION_MISSING'
      : (!process.env.JWT_SECRET ? 'JWT_CONFIGURATION_MISSING' : error.name);
    console.error('No se pudo preparar la API:', code);
    return res.status(503).json({ error: 'Servicio temporalmente no disponible.', code });
  }
});
module.exports = handler;
