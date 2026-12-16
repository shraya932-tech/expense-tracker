const pool = require('./db');
const expenseNoteMigration = require('./migrations/20261216_add_note_to_expenses');

async function ensurePaymentSchema(database = pool) {
  const [columns] = await database.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_premium'`
  );
  if (columns.length === 0) {
    await database.execute(
      'ALTER TABLE users ADD COLUMN is_premium TINYINT(1) NOT NULL DEFAULT 0'
    );
  }

  const [expenseCategoryColumns] = await database.execute(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'expenses' AND COLUMN_NAME = 'category'`
  );
  if (expenseCategoryColumns.length === 0) {
    await database.execute(
      "ALTER TABLE expenses ADD COLUMN category VARCHAR(32) NOT NULL DEFAULT 'Other'"
    );
  }

  await expenseNoteMigration.up(database);

  await database.execute(`
    CREATE TABLE IF NOT EXISTS orders (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      order_id VARCHAR(50) NOT NULL,
      user_id INT UNSIGNED NOT NULL,
      amount DECIMAL(10, 2) NOT NULL,
      status ENUM('PENDING', 'SUCCESSFUL', 'FAILED') NOT NULL DEFAULT 'PENDING',
      payment_session_id VARCHAR(255) NULL,
      cashfree_payment_id VARCHAR(64) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_orders_order_id (order_id),
      KEY ix_orders_user_status (user_id, status),
      CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )
  `);

  await database.execute(`
    CREATE TABLE IF NOT EXISTS ForgotPasswordRequests (
      id CHAR(36) NOT NULL,
      userId INT UNSIGNED NOT NULL,
      isActive BOOLEAN NOT NULL DEFAULT TRUE,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY ix_forgot_password_requests_user_active (userId, isActive),
      CONSTRAINT fk_forgot_password_requests_user
        FOREIGN KEY (userId) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB
  `);

  const [indexes] = await database.execute(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'expenses'
       AND INDEX_NAME = 'ix_expenses_user_amount'`
  );
  if (indexes.length === 0) {
    await database.execute(
      'CREATE INDEX ix_expenses_user_amount ON expenses (userId, amount)'
    );
  }
}

module.exports = { ensurePaymentSchema };
