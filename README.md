# Dynamic Workflow Automation Builder

The project requirements are in `../workflow-automation-requirements.html`. The backend is a Node.js/Express ES-module application using MongoDB and Mongoose.

## Backend setup

1. Install Node.js and run MongoDB locally, or prepare a MongoDB database.
2. Open a terminal in `server`.
3. Copy `.env.example` to `.env`.
4. Set `MONGODB_URI` and generate a private `JWT_SECRET` of at least 32 bytes. For example:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

5. Install the dependencies listed in `package.json` if they are not already installed:

   ```powershell
   npm install
   ```

6. Start the development server:

   ```powershell
   npm run dev
   ```

The API listens on port `5000` by default. `GET /api/health` checks the MongoDB connection as well as the API process.

## Current API

Authentication uses an HTTP-only JWT cookie:

- `POST /api/auth/register` — create a user
- `POST /api/auth/login` — authenticate and set the cookie
- `POST /api/auth/logout` — clear the browser cookie
- `GET /api/auth/me` — return the authenticated user
- `POST /api/workflows` — create an empty workflow for the authenticated user
- `GET /api/workflows` — list only the authenticated user's workflows
- `GET /api/workflows/:id` — retrieve an owned workflow
- `PATCH /api/workflows/:id` — update an owned workflow's name, description, nodes, or edges
- `DELETE /api/workflows/:id` — delete an owned workflow

The frontend origin is configured with `CLIENT_ORIGIN`. Browser requests that use cookies should send credentials. State-changing requests with an `Origin` header are checked against the configured origin.

## Tests

Run the API integration tests from `server`:

```powershell
npm test
```

Tests use `MONGODB_TEST_URI` if set, otherwise they connect to `mongodb://127.0.0.1:27017/workflow_automation_test`. This must be a dedicated test database because the test suite clears its User and Workflow collections.

## Current scope

The Day 1 backend foundation includes authentication, basic workflow ownership, health checks, and persistence. The workflow editor, workflow graph saving/editing, execution engine, node handlers, webhook triggers, Socket.io updates, dynamic variables, and credentials are not implemented yet.
