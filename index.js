'use strict';
require('dotenv').config({ quiet: true });
const { createApp } = require('./app');
const { migrate, databaseFromEnv } = require('./scripts/migrate');

async function main() {
  const db = databaseFromEnv();
  try {
    const app = createApp(db, { jwtSecret: process.env.JWT_SECRET });
    await migrate(db.sequelize);
    const port = Number(process.env.PORT || 3000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválido.');
    const server = app.listen(port, '0.0.0.0', () => console.log(`Hybridge Blog API escuchando en puerto ${port}`));
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      const timer = setTimeout(() => { process.exitCode = 1; server.closeAllConnections(); }, 10000);
      timer.unref();
      server.close(async () => { await db.sequelize.close(); clearTimeout(timer); });
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    server.on('error', async () => { console.error('No se pudo escuchar en el puerto configurado.'); await db.sequelize.close(); process.exitCode = 1; });
  } catch (error) { await db.sequelize.close(); throw error; }
}
main().catch(error => { console.error('No se pudo iniciar Hybridge Blog API:', error.name); process.exitCode = 1; });
