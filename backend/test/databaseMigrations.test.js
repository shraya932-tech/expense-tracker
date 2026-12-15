const assert = require('node:assert/strict');
const test = require('node:test');
const { ensurePaymentSchema } = require('../databaseMigrations');

function createDatabase({ indexExists }) {
  const queries = [];
  return {
    queries,
    async execute(sql) {
      queries.push(sql);
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [[]];
      if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [indexExists ? [{ INDEX_NAME: 'ix_expenses_user_amount' }] : []];
      }
      return [[]];
    }
  };
}

test('payment schema migration creates the covering leaderboard index when missing', async () => {
  const database = createDatabase({ indexExists: false });
  await ensurePaymentSchema(database);
  assert.ok(database.queries.some((sql) =>
    sql === 'CREATE INDEX ix_expenses_user_amount ON expenses (userId, amount)'
  ));
});

test('payment schema migration does not recreate an existing leaderboard index', async () => {
  const database = createDatabase({ indexExists: true });
  await ensurePaymentSchema(database);
  assert.equal(database.queries.some((sql) => sql.startsWith('CREATE INDEX ix_expenses_user_amount')), false);
});
