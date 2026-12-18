'use strict';
const { Sequelize, DataTypes } = require('sequelize');
// Referencia explícita para que el trazador serverless incluya el driver.
const pg = require('pg');
const { mkdirSync } = require('node:fs');
const { dirname } = require('node:path');

function createDatabase({ url, storage = './data/hybridge-blog.sqlite', ssl = false, production = false } = {}) {
  if (production && !url) throw new Error('DATABASE_URL es obligatoria en producción.');
  if (!url && storage !== ':memory:') mkdirSync(dirname(storage), { recursive: true });
  const sequelize = url
    ? new Sequelize(url, {
        dialect: 'postgres', dialectModule: pg, logging: false,
        dialectOptions: ssl ? { ssl: { require: true, rejectUnauthorized: true } } : {},
        pool: { max: 5, min: 0, idle: 10000, acquire: 30000 }
      })
    : new Sequelize({ dialect: 'sqlite', storage, logging: false });
  const common = { timestamps: true, paranoid: true };
  const Author = sequelize.define('Author', {
    name: { type: DataTypes.STRING(150), allowNull: false, validate: { notEmpty: true, len: [1, 150] } }
  }, { ...common, tableName: 'Authors' });
  const Post = sequelize.define('Post', {
    title: { type: DataTypes.STRING(200), allowNull: false, validate: { notEmpty: true, len: [1, 200] } },
    content: { type: DataTypes.TEXT, allowNull: false, validate: { notEmpty: true, len: [1, 20000] } },
    authorId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'Authors', key: 'id' } }
  }, { ...common, tableName: 'Posts' });
  const User = sequelize.define('User', {
    name: { type: DataTypes.STRING(150), allowNull: false, validate: { notEmpty: true, len: [1, 150] } },
    email: { type: DataTypes.STRING(254), allowNull: false, unique: true, validate: { isEmail: true } },
    password: { type: DataTypes.STRING, allowNull: false }
  }, { ...common, tableName: 'Users', defaultScope: { attributes: { exclude: ['password'] } }, scopes: { withPassword: {} } });
  Author.hasMany(Post, { foreignKey: 'authorId', as: 'posts', onDelete: 'RESTRICT' });
  Post.belongsTo(Author, { foreignKey: 'authorId', as: 'author', onDelete: 'RESTRICT' });
  return { sequelize, Author, Post, User };
}
module.exports = { createDatabase };
