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
   ```

   Keep `.env` private; it is excluded by `.gitignore`. For a trusted local MySQL server using `caching_sha2_password` without TLS, set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`; keep it `false` for remote databases unless their connection is otherwise secured.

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
- `GET /api/expenses` requires a Bearer token and returns only the authenticated user's expenses.
- `POST /api/expenses` requires a Bearer token and accepts `amount`, `description`, and `category`.
- `DELETE /api/expenses/:id` requires a Bearer token and deletes only when both the expense ID and authenticated user ID match.

Expense request example:

```http
POST /api/expenses
Authorization: Bearer <JWT returned by login>
Content-Type: application/json

{
  "amount": "18.75",
  "description": "Lunch",
  "category": "Food"
}
```

Allowed categories: `Food`, `Petrol`, `Salary`, `Shopping`, `Travel`, `Entertainment`, `Bills`, `Healthcare`, `Education`, and `Other`. Do not send `userId`; the backend takes it only from the verified JWT claim. Missing, invalid, or expired tokens return `401`; invalid expense data returns `400`; adding returns `201`; fetching and successful deletion return `200`; an expense not owned by the caller returns `404`.

The JWT is kept in `sessionStorage` and sent in the `Authorization: Bearer ...` header for profile, fetch, add, and delete requests. A `401` clears the token and redirects to login.

## Manual verification

1. Register and log in; verify the dashboard welcomes the user.
2. Add an expense and confirm it appears in the table and total.
3. Refresh the dashboard; the expense should remain because it is stored in MySQL.
4. Delete the expense and confirm it disappears. Cancel the confirmation once to verify it remains.
5. Log in with a second account; it must not see the first account's expenses. A delete request for another user's expense returns `404`.
6. Log out, then open `/dashboard.html` or call `/api/expenses`; the page redirects to login and the API returns `401`.
7. Check rows with:

   ```sql
   USE expense_tracker;
   SELECT id, amount, description, category, userId, createdAt FROM expenses;
   ```

## Tests

Run the syntax/build gate and test suite:

```powershell
npm run build
npm test
```

The tests cover signup/login hashing and token claims, missing/invalid/expired JWTs, expense validation, parameterized SQL, and user scoping. End-to-end MySQL checks also require a working local MySQL server and the `.env` credentials above.

## GitHub

This repository already has an `origin` remote. To commit and push on the current branch:

```powershell
git add .
git commit -m "Implement JWT Authentication and User-Specific Expense Management"
git push origin (git branch --show-current)
git rev-parse HEAD
```

`git rev-parse HEAD` prints the full commit ID. Never force-push over existing history.
