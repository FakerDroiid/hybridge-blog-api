'use strict';
const { Umzug, SequelizeStorage } = require('umzug');
const { createDatabase } = require('../models');
const initial = require('../migrations/001-initial');

function migrator(sequelize) {
  return new Umzug({
    migrations: [{ name: '001-initial', ...initial }],
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize }), logger: undefined
  });
}
async function migrate(sequelize) {
  await sequelize.authenticate();
  return migrator(sequelize).up();
}
function databaseFromEnv() {
  return createDatabase({
    url: process.env.DATABASE_URL || undefined,
    storage: process.env.SQLITE_STORAGE || './data/hybridge-blog.sqlite',
    ssl: process.env.DATABASE_SSL === 'true', production: process.env.NODE_ENV === 'production'
  });
}
if (require.main === module) {
  require('dotenv').config({ quiet: true });
  const db = databaseFromEnv();
  migrate(db.sequelize)
    .then(changes => console.log(`Migraciones aplicadas: ${changes.length}`))
    .catch(error => { console.error('Falló la migración:', error.name); process.exitCode = 1; })
    .finally(() => db.sequelize.close());
}
module.exports = { migrator, migrate, databaseFromEnv };
