'use strict';
// Adaptador HTTP para Vercel: conserva rutas, modelos y Passport del proyecto.
const { createServerlessHandler } = require('../lib/serverless-handler');
module.exports = createServerlessHandler();
