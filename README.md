# Ledgerly Expense Tracker

A responsive expense tracker with MySQL-backed signup/login and per-user expense management. Passwords are hashed with bcrypt. Authenticated requests use a signed, HttpOnly session cookie; expenses are persisted in MySQL and scoped to the signed-in user.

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

3. Create `.env` in the project root (copy `.env.example`) and configure MySQL. Generate a session secret with:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   Example `.env`:

   ```dotenv
   DB_HOST=localhost
   DB_USER=root
   DB_PASSWORD=your_local_mysql_password
   DB_NAME=expense_tracker
   PORT=5000
   DB_ALLOW_PUBLIC_KEY_RETRIEVAL=false
   SESSION_SECRET=paste_the_generated_random_value_here
   ```

   Keep `.env` private; it is excluded by `.gitignore`. For a trusted local MySQL server using `caching_sha2_password` without TLS, set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`; keep it `false` for remote databases unless their connection is otherwise secured. If `SESSION_SECRET` is omitted, the server generates a temporary one and sessions are invalidated after a restart.

4. Start the server from the project directory:

   ```powershell
   npm start
   ```

5. Open **http://localhost:5000**. Express serves the frontend and API on the same origin. Do not double-click the HTML files; use the local server.

Check database connectivity at **http://localhost:5000/api/health**. It should return `200` and `{"message":"API and database are ready"}`.

## API

Signup and login remain available at `POST /api/auth/signup` and `POST /api/auth/login`. A successful login sets the signed HttpOnly session cookie and returns a safe user object. `GET /api/auth/me` validates the cookie and returns the signed-in user; `POST /api/auth/logout` clears the cookie. The dashboard page redirects to login when there is no valid session.

All expense endpoints require the session cookie:

- `GET /api/expenses` — `200`, returns only the authenticated user's expenses.
- `POST /api/expenses` — accepts `amount`, `description`, and `category`; returns `201`.
- `DELETE /api/expenses/:id` — deletes only the selected expense belonging to the authenticated user; returns `200`, or `404` when it does not exist for that user.

Allowed categories: `Food`, `Petrol`, `Salary`, `Shopping`, `Travel`, `Entertainment`, `Bills`, `Healthcare`, `Education`, and `Other`.

Example expense request after logging in through the browser:

```json
{
  "amount": "18.75",
  "description": "Lunch",
  "category": "Food"
}
```

An unauthenticated request returns `401`. Invalid expense data returns `400`. Expense SQL always derives `userId` from the validated session, never from request data.

## Manual verification

1. Create a new account, then log in. The dashboard should show the user's name.
2. Add an expense and confirm it appears in the table and total.
3. Refresh the dashboard; the expense should still appear because it is stored in MySQL.
4. Delete the expense and confirm it disappears. Cancel the confirmation once to verify it remains.
5. Log in with a second account; it must not see the first account's expenses. A delete request for another user's expense returns `404`.
6. Log out, then open `/dashboard.html` or call `/api/expenses`; the page redirects to login and the API returns `401`.
7. Check rows with:

   ```sql
   USE expense_tracker;
   SELECT id, amount, description, category, userId, createdAt FROM expenses;
   ```

## Tests

Run the focused controller and session tests:

```powershell
npm test
```

The tests cover signup/login hashing and status codes, session signature checks, expense validation, parameterized SQL, and user scoping. End-to-end MySQL checks also require a working local MySQL server and the `.env` credentials above.

## GitHub

This repository already has an `origin` remote. To commit and push on the current branch:

```powershell
git add .
git commit -m "Implement Daily Expense Management with Add Fetch and Delete Features"
git push origin (git branch --show-current)
git rev-parse HEAD
```

`git rev-parse HEAD` prints the full commit ID. Never force-push over existing history.
