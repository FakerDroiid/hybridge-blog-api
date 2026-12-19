'use strict';
const express = require('express');
const { createApp } = require('../app');
const { databaseFromEnv, migrate } = require('../scripts/migrate');

function createServerlessHandler({
  databaseFactory = databaseFromEnv,
  runMigrations = migrate,
  buildApplication = createApp,
  readSecret = () => process.env.JWT_SECRET,
  reportFailure = code => console.error('No se pudo preparar la API:', code)
} = {}) {
  let readiness;

  async function initialize() {
    let database;
    try {
      database = databaseFactory();
      await runMigrations(database.sequelize);
      return buildApplication(database, { jwtSecret: readSecret() });
    } catch (error) {
      // No se conserva un pool de un arranque fallido. Un fallo al cerrarlo no
      // sustituye la causa original ni impide que la siguiente petición reintente.
      if (database) {
        try { await database.sequelize.close(); } catch {}
      }
      throw error;
    }
  }

  function readyApp() {
    if (!readiness) {
      // Peticiones concurrentes comparten el mismo arranque. Solo el rechazo
      // elimina la promesa; una aplicación ya inicializada se sigue reutilizando.
      readiness = initialize().catch(error => {
        readiness = undefined;
        throw error;
      });
    }
    return readiness;
  }

  const handler = express();
  handler.use(async (req, res, next) => {
    try {
      const app = await readyApp();
      return app(req, res, next);
    } catch (error) {
      const code = !process.env.DATABASE_URL ? 'DATABASE_CONFIGURATION_MISSING'
        : (!process.env.JWT_SECRET ? 'JWT_CONFIGURATION_MISSING' : error.name);
      reportFailure(code);
      return res.status(503).json({ error: 'Servicio temporalmente no disponible.', code });
    }
  });
  return handler;
}

module.exports = { createServerlessHandler };
