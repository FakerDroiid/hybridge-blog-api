'use strict';
const express = require('express');
const { createApp } = require('../app');
const { databaseFromEnv, migrate } = require('../scripts/migrate');

const safeNames = new Set([
  'Error', 'TypeError', 'SyntaxError', 'RangeError', 'AggregateError', 'MigrationError',
  'SequelizeConnectionError', 'SequelizeConnectionRefusedError', 'SequelizeAccessDeniedError',
  'SequelizeHostNotFoundError', 'SequelizeHostNotReachableError', 'SequelizeInvalidConnectionError',
  'SequelizeConnectionTimedOutError', 'SequelizeTimeoutError', 'SequelizeDatabaseError',
  'SequelizeUniqueConstraintError', 'SequelizeForeignKeyConstraintError', 'SequelizeValidationError'
]);
const safeSystemCodes = new Set([
  'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH',
  'ENETUNREACH', 'EPIPE', 'ERR_INVALID_URL', 'ERR_INVALID_ARG_TYPE', 'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_TLS_HANDSHAKE_TIMEOUT', 'ERR_SSL_WRONG_VERSION_NUMBER'
]);
function safeName(error) {
  return safeNames.has(error?.name) ? error.name : 'Error';
}
function safeCode(value) {
  // PostgreSQL SQLSTATE siempre tiene cinco caracteres. Los códigos de sistema
  // provienen de una lista cerrada; ningún texto libre de error se registra.
  return typeof value === 'string' && (/^[0-9A-Z]{5}$/.test(value) || safeSystemCodes.has(value)) ? value : undefined;
}
function connectionDiagnostic(error) {
  const diagnostic = { name: safeName(error) };
  for (const [key, value] of [
    ['code', error?.code], ['parentCode', error?.parent?.code],
    ['originalCode', error?.original?.code], ['causeCode', error?.cause?.code]
  ]) {
    const code = safeCode(value);
    if (code) diagnostic[key] = code;
  }
  return diagnostic;
}

function createServerlessHandler({
  databaseFactory = databaseFromEnv,
  runMigrations = migrate,
  buildApplication = createApp,
  readSecret = () => process.env.JWT_SECRET,
  reportFailure = (code, diagnostic) => console.error('No se pudo preparar la API:', code, JSON.stringify(diagnostic))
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
        : (!process.env.JWT_SECRET ? 'JWT_CONFIGURATION_MISSING' : safeName(error));
      reportFailure(code, connectionDiagnostic(error));
      return res.status(503).json({ error: 'Servicio temporalmente no disponible.', code });
    }
  });
  return handler;
}

module.exports = { createServerlessHandler };
