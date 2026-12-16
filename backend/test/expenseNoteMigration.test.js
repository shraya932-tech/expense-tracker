const assert = require('node:assert/strict');
const test = require('node:test');
const migration = require('../migrations/20261216_add_note_to_expenses');

function createDatabase(initiallyHasNote = false) {
  let noteExists = initiallyHasNote;
  const queries = [];
  return {
    queries,
    get noteExists() {
      return noteExists;
    },
    async execute(sql) {
      queries.push(sql);
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS') && sql.includes("COLUMN_NAME = 'note'")) {
        return [noteExists ? [{ COLUMN_NAME: 'note' }] : []];
      }
      if (sql.startsWith('ALTER TABLE expenses ADD COLUMN note')) noteExists = true;
      if (sql.startsWith('ALTER TABLE expenses DROP COLUMN note')) noteExists = false;
      return [[]];
    }
  };
}

test('expense note migration adds an optional column without rewriting expense records', async () => {
  const database = createDatabase();
  await migration.up(database);
  assert.equal(database.noteExists, true);
  assert.ok(database.queries.includes(
    'ALTER TABLE expenses ADD COLUMN note VARCHAR(500) NULL AFTER description'
  ));
  assert.equal(database.queries.some((sql) => /\b(?:UPDATE|DELETE)\s+expenses\b/i.test(sql)), false);
});

test('expense note migration is idempotent and can be rolled back and reapplied', async () => {
  const database = createDatabase(true);
  await migration.up(database);
  assert.equal(database.queries.some((sql) => sql.startsWith('ALTER TABLE expenses ADD COLUMN note')), false);

  await migration.down(database);
  assert.equal(database.noteExists, false);
  assert.ok(database.queries.includes('ALTER TABLE expenses DROP COLUMN note'));

  await migration.up(database);
  assert.equal(database.noteExists, true);
  assert.equal(database.queries.filter((sql) => sql.startsWith('ALTER TABLE expenses ADD COLUMN note')).length, 1);
});
