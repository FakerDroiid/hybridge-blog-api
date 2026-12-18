'use strict';
const express = require('express');

// Versión de la lección 3: almacenamiento en memoria, antes de Sequelize/Passport.
function createCheckpoint3App(posts = []) {
  const app = express();
  app.use(express.json());
  app.delete('/api/posts', (req, res) => {
    const id = req.body?.id;
    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Se requiere un id entero positivo en el body.' });
    }
    const index = posts.findIndex(post => post.id === id);
    if (index === -1) return res.status(404).json({ error: 'Publicación no encontrada.' });
    posts.splice(index, 1);
    return res.status(204).end();
  });
  return app;
}

if (require.main === module) {
  const posts = [{ id: 1, title: 'Ejemplo académico', content: 'Dato de prueba', author: 'Demo' }];
  createCheckpoint3App(posts).listen(3000, '127.0.0.1');
}
module.exports = { createCheckpoint3App };
