const pool = require('../db');

async function hasNoteColumn(database) {
  const [columns] = await database.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expenses' AND COLUMN_NAME = 'note'`
  );
  return columns.length > 0;
}

async function up(database = pool) {
  if (!(await hasNoteColumn(database))) {
    await database.execute('ALTER TABLE expenses ADD COLUMN note VARCHAR(500) NULL AFTER description');
  }
}

async function down(database = pool) {
  if (await hasNoteColumn(database)) {
    await database.execute('ALTER TABLE expenses DROP COLUMN note');
  }
}

module.exports = { up, down };
