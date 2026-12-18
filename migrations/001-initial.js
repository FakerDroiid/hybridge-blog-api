'use strict';
const { DataTypes } = require('sequelize');
const id = () => ({ type: DataTypes.INTEGER, allowNull: false, primaryKey: true, autoIncrement: true });
const dates = () => ({
  createdAt: { type: DataTypes.DATE, allowNull: false },
  updatedAt: { type: DataTypes.DATE, allowNull: false },
  deletedAt: { type: DataTypes.DATE, allowNull: true }
});
module.exports = {
  async up({ context: queryInterface }) {
    await queryInterface.sequelize.transaction(async transaction => {
      const opts = { transaction };
      await queryInterface.createTable('Authors', {
        id: id(), name: { type: DataTypes.STRING(150), allowNull: false }, ...dates()
      }, opts);
      await queryInterface.createTable('Posts', {
        id: id(), title: { type: DataTypes.STRING(200), allowNull: false },
        content: { type: DataTypes.TEXT, allowNull: false },
        authorId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'Authors', key: 'id' }, onDelete: 'RESTRICT', onUpdate: 'CASCADE' },
        ...dates()
      }, opts);
      await queryInterface.addIndex('Posts', ['authorId'], { ...opts, name: 'posts_author_id' });
      await queryInterface.createTable('Users', {
        id: id(), name: { type: DataTypes.STRING(150), allowNull: false },
        email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
        password: { type: DataTypes.STRING, allowNull: false }, ...dates()
      }, opts);
    });
  },
  async down({ context: queryInterface }) {
    await queryInterface.sequelize.transaction(async transaction => {
      for (const table of ['Posts', 'Authors', 'Users']) await queryInterface.dropTable(table, { transaction });
    });
  }
};
