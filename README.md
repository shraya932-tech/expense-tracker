# Ledgerly Expense Tracker

A responsive expense tracker with MySQL-backed signup/login and per-user expense management. Passwords are hashed with bcrypt. Login returns a signed JWT; expense APIs verify its Bearer token and scope every query to the authenticated user.

## Requirements

- Node.js 18 or newer and npm
- MySQL 8 (or a compatible MySQL server)

## Setup

1. Install the project dependencies:

   ```powershell
   npm install
   ```

2. Create the database, users table, and expenses table:

   ```powershell
   mysql -u root -p -e "source database.sql"
   ```

   Alternatively, open [database.sql](./database.sql) in MySQL Workbench and execute it. The script uses `IF NOT EXISTS`, so it can also add the expenses table to an existing `expense_tracker` database.

3. Create `.env` in the project root (copy `.env.example`) and configure MySQL. Generate a JWT secret with:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
   ```

   Example `.env`:

   ```dotenv
   DB_HOST=localhost
   DB_USER=root
   DB_PASSWORD=your_local_mysql_password
   DB_NAME=expense_tracker
   PORT=5000
   DB_ALLOW_PUBLIC_KEY_RETRIEVAL=false
   JWT_SECRET=paste_the_generated_random_value_here
   JWT_EXPIRES_IN=1h
   BREVO_API_KEY=
   BREVO_SENDER_EMAIL=your_verified_sender@example.com
   BREVO_SENDER_NAME=Expense Tracker
   NODE_ENV=development
   ```

   Keep `.env` private; it is excluded by `.gitignore`. For a trusted local MySQL server using `caching_sha2_password` without TLS, set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`; keep it `false` for remote databases unless their connection is otherwise secured.

   To enable password reset email, set the Brevo values above in `.env` and verify the sender address in Brevo. Reset links are single-use and expire after one hour. With `NODE_ENV=development`, the reset URL is logged if email delivery fails.

4. Start the server from the project directory:

   ```powershell
   npm start
   ```

5. Open **http://localhost:5000**. Express serves the frontend and API on the same origin. Do not double-click the HTML files; use the local server.

Check database connectivity at **http://localhost:5000/api/health**. It should return `200` and `{"message":"API and database are ready"}`.

## Authentication and API

- `POST /api/auth/signup` creates a user and stores only a bcrypt password hash.
- `POST /api/auth/login` verifies the password and returns a JWT in the JSON response.
- `GET /api/auth/me` requires a Bearer token and returns the signed-in user's safe profile.
- `POST /api/auth/logout` returns a logout confirmation; the frontend clears its session token.
- `POST /password/forgotpassword` validates an email address and creates a single-use reset request for an existing account. It sends a reset link through Brevo and returns a generic response to avoid disclosing whether an account exists.
- `GET /password/resetpassword/:id` serves the reset page; the page validates the UUID through `GET /password/resetpassword/:id/validate`.
- `POST /password/resetpassword/:id` accepts `password` and `confirmPassword`; the password hash update and reset-token deactivation occur in one MySQL transaction.
- `GET /api/expenses?page=1&limit=10` requires a Bearer token and returns the authenticated user's expenses, ordered newest first, with `pagination` metadata and the user's total expense amount. Supported limits are 5, 10, 25, 50, and 100 (default 10). Invalid page or limit values return `400`; page numbers past the last page resolve to the last page, and an empty account returns an empty list with zero total pages. The dashboard saves the selected page size in browser local storage.
- `GET /api/expenses/report?start=<unix-seconds>&end=<unix-seconds>` requires a Bearer token and returns only that user's expenses in the selected report interval. The dashboard uses this date-filtered endpoint to preserve financial reports while the recent-expenses list is paginated.
- `POST /api/expenses` requires a Bearer token and accepts `amount`, `description`, `category`, and an optional `note` (up to 500 characters).
- `PATCH /api/expenses/:id` requires a Bearer token and updates the optional `note` only when the expense belongs to the authenticated user.
- `DELETE /api/expenses/:id` requires a Bearer token and deletes only when both the expense ID and authenticated user ID match. Expense creation and deletion use MySQL transactions, and a failed write is rolled back.

Expense request example:

```http
POST /api/expenses
Authorization: Bearer <JWT returned by login>
Content-Type: application/json

{
  "amount": "18.75",
  "description": "Lunch",
  "category": "Food",
  "note": "Bought on the way home"
}
```

Allowed categories: `Food`, `Petrol`, `Salary`, `Shopping`, `Travel`, `Entertainment`, `Bills`, `Healthcare`, `Education`, and `Other`. Do not send `userId`; the backend takes it only from the verified JWT claim. Missing, invalid, or expired tokens return `401`; invalid expense data returns `400`; adding returns `201`; fetching, updating, and successful deletion return `200`; an expense not owned by the caller returns `404`.

The JWT is kept in `sessionStorage` and sent in the `Authorization: Bearer ...` header for profile, fetch, add, and delete requests. A `401` clears the token and redirects to login.

Forgot-password request example:

```http
POST /password/forgotpassword
Content-Type: application/json

{
  "email": "registered@example.com"
}
```

The forgot-password endpoint returns `202` for both known and unknown emails. A registered user's reset request is saved before attempting delivery. A Brevo failure does not invalidate the request; in development, its URL is logged for manual testing. A successful Brevo response confirms provider acceptance, not inbox delivery.

Reset-password request example:

```http
POST /password/resetpassword/018f47a0-7b6c-4c8f-8f20-8dbcf01751b1
Content-Type: application/json

{
  "password": "a-new-secure-password",
  "confirmPassword": "a-new-secure-password"
}
```

For a new database, `database.sql` creates the `ForgotPasswordRequests` table and the optional `expenses.note` column. Existing databases receive the note column through `backend/migrations/20261216_add_note_to_expenses.js`, called by the existing `ensurePaymentSchema` startup migration runner. That migration exports idempotent `up(database)` and `down(database)` methods. The project uses `mysql2/promise` and this custom SQL migration runner; Sequelize CLI and Sequelize models are not configured.

## Manual verification

1. Register and log in; verify the dashboard welcomes the user.
2. Add an expense and confirm it appears in the table and total.
3. Add an expense with and without a note; confirm notes display in the expense list and can be edited with **Edit note**.
4. Refresh the dashboard; expenses and notes should remain because they are stored in MySQL.
5. Delete the expense and confirm it disappears. Cancel the confirmation once to verify it remains.
6. Select 5, 10, 25, 50, or 100 expenses per page and use the page controls to navigate. The selected page size persists after refresh; controls disable at the first and last pages, and the list loading and empty states are shown as appropriate.
7. Log in with a second account; it must not see the first account's expenses. A delete request for another user's expense returns `404`.
8. Log out, then open `/dashboard.html` or call `/api/expenses`; the page redirects to login and the API returns `401`.
9. Check expense rows with:

   ```sql
   USE expense_tracker;
   SELECT id, amount, description, note, category, userId, createdAt FROM expenses;
   ```

## Premium membership (Cashfree TEST)

Cashfree checkout is sandbox-only. Add these values to the ignored root `.env` file:

```dotenv
CASHFREE_APP_ID=your_cashfree_test_app_id
CASHFREE_SECRET_KEY=your_cashfree_test_secret_key
PREMIUM_AMOUNT=your_fixed_amount
APP_BASE_URL=http://localhost:5000
```

Set `PREMIUM_AMOUNT` to the amount you have chosen, using up to two decimal places. There is intentionally no application default; the backend rejects payment-order creation until a valid amount and Cashfree TEST credentials are configured. The amount is never accepted from the browser. Do not use production credentials or commit `.env`.

At startup the server adds `users.is_premium` to an existing database if absent and creates the `orders` table if needed. The equivalent table definitions are in `database.sql`; existing users and expense rows are preserved.

- `POST /api/payments/orders` requires a JWT Bearer token. It creates a unique PENDING order for the authenticated user and returns the Cashfree payment session ID.
- `POST /api/payments/orders/:orderId/verify` requires the same user's JWT. It fetches payment details using `PGOrderFetchPayments(orderId)` and does not trust a browser success signal.

The dashboard opens Cashfree's sandbox checkout. A verified successful payment marks the order `SUCCESSFUL` and activates `users.is_premium` in one database transaction. A provider-confirmed failure or a cancelled checkout with no payment attempt marks the order `FAILED`; it never activates membership. Retrying creates a new order. Repeated verification of a successful order is idempotent.

Before trying checkout, configure valid Cashfree sandbox keys and a `PREMIUM_AMOUNT` in `.env`, then restart the backend. A local database plus mocked SDK tests can validate the application without creating transactions; actual sandbox checkout requires valid Cashfree test credentials.

## Premium status and leaderboard

Premium status remains in the existing `users.is_premium` MySQL column. Each dashboard load calls `GET /api/auth/me`; the authenticated middleware reads the current value from MySQL, so premium visibility does not depend on browser storage and persists across refreshes and new logins.

`GET /api/premium/leaderboard` requires a JWT and a premium account. The backend checks the membership value loaded from the database, then returns names, ranks, and totals from one `LEFT JOIN` / `GROUP BY` / `ORDER BY` aggregate over `users` and `expenses`. Users with no expenses appear with a zero total; the response also indicates whether any expense data exists. The browser renders the already sorted result and fetches it again whenever the leaderboard is opened, and after add/delete while it is open. Non-premium and unauthenticated callers receive `403` and `401`, respectively.

The aggregate reads only the user name, calculated total, and expense count; ranking is assigned while iterating the grouped result rows, not individual expenses. The `ix_expenses_user_amount (userId, amount)` covering index lets MySQL resolve the join, sum, and count from the expense index without fetching full expense rows. Startup adds this index to existing databases if it is missing; new databases get it from `database.sql`. The separate `(userId, createdAt)` index remains for the expense-list endpoint's per-user date ordering.

Expense totals are derived from expense records rather than stored as a duplicate balance on the user row: the dashboard totals the signed-in user's loaded expenses, and the leaderboard uses `SUM(expenses.amount)`. Therefore a committed expense deletion updates both views from the source records without a separately maintained total that could drift. This project uses `mysql2/promise` (not Sequelize); its transaction helper uses a single checked-out MySQL connection for each transaction.

To confirm the schema:

```sql
USE expense_tracker;
SHOW COLUMNS FROM users;
SHOW CREATE TABLE orders;
```

## Tests

Run the syntax/build gate and test suite:

```powershell
npm run build
npm test
```

The tests cover signup/login hashing and token claims, missing/invalid/expired JWTs, expense validation and scoping, payment amount configuration, order ownership, server-verified payment results, failed-payment handling, idempotent membership activation, premium authorization, and leaderboard aggregation. End-to-end Cashfree sandbox checkout also requires valid test credentials and `PREMIUM_AMOUNT` in `.env`.

## GitHub

This repository already has an `origin` remote. To commit and push on the current branch:

```powershell
git add .
git commit -m "Implement persistent premium status and expense leaderboard"
git push origin (git branch --show-current)
git rev-parse HEAD
```

`git rev-parse HEAD` prints the full commit ID. Never force-push over existing history.
