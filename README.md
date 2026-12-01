# Dynamic Workflow Automation Builder

Dynamic Workflow Automation Builder is a web application for creating and visually editing workflow graphs. Users can register, sign in, manage their own workflows, add and configure trigger, action, and condition nodes, connect them, and save and reopen the graph. The graph is currently design data only: workflow nodes do not execute.

## Technology Stack

- **Frontend:** React 19, React Router 7, `@xyflow/react` (React Flow), Vite 8, and Oxlint; JavaScript ES modules and CSS.
- **Backend:** Node.js, Express 5, Mongoose, Zod, bcryptjs, JSON Web Tokens, cookie-parser, CORS, Helmet, and express-rate-limit.
- **Database:** MongoDB, accessed through Mongoose.
- **Backend tests:** Node's built-in test runner and Supertest.

## Project Structure

```text
client/
  src/
    components/       Shared component directories
    features/
      auth/           Authentication context, hooks, UI, and protected routes
      workflows/      Workflow canvas, node configuration, dialog, and styles
    pages/             Login, registration, dashboard, editor, and not-found pages
    services/          API client and auth/workflow API calls
server/
  src/
    config/            Environment and MongoDB connection
    controllers/       Authentication and workflow request handlers
    middleware/        Authentication, origin checks, body validation, and errors
    models/            Mongoose User and Workflow models
    routes/            Health, authentication, and workflow Express routes
    schemas/           Zod request-body schemas
    utils/             Shared HTTP error helper
  test/                API integration tests
```

`client/src/features/workflows/components/WorkflowCanvas.jsx` renders the graph; `WorkflowEditorPage.jsx` handles editor state, connections, loading, and saving. `NodeConfigurationPanel.jsx` edits node labels and configuration. Backend routes are mounted by `server/src/app.js`. The `client` and `server` directories have separate package manifests; run commands from the corresponding directory.

## Prerequisites

- Node.js **20.19 or newer in the 20.x line, or 22.12 or newer** (the installed Vite version's supported Node range).
- npm.
- A MongoDB instance reachable by the backend, either local or hosted. Tests also need a separate reachable test database.

## Installation and Setup

### Backend

From the repository root, in a terminal:

```powershell
cd server
npm install
Copy-Item .env.example .env
```

Edit `server/.env` and set `MONGODB_URI` to your MongoDB connection string and `JWT_SECRET` to a private random secret of at least 32 bytes. The example file lists the available variables:

| Variable | Purpose |
| --- | --- |
| `PORT` | Backend listening port; defaults to `5000`. |
| `NODE_ENV` | Runtime environment; production mode enables the cookie's `Secure` flag. |
| `MONGODB_URI` | MongoDB connection string used by the running API. Required. |
| `CLIENT_ORIGIN` | Allowed frontend origin for credentialed CORS and state-changing request origin checks; defaults to `http://localhost:5173`. |
| `JWT_SECRET` | Secret used to sign and verify authentication JWTs. Required; must be at least 32 bytes. |
| `MONGODB_TEST_URI` | Optional MongoDB URI for backend tests; defaults to `mongodb://127.0.0.1:27017/workflow_automation_test`. |

### Frontend

In a separate terminal:

```powershell
cd client
npm install
Copy-Item .env.example .env
```

`VITE_API_BASE_URL` sets the API base URL used by the frontend and defaults to `http://localhost:5000/api`.

## Running the Application

Start MongoDB first. In one terminal, from `server`:

```powershell
npm run dev
```

In another terminal, from `client`:

```powershell
npm run dev
```

By default, the frontend is at `http://localhost:5173` and the API is at `http://localhost:5000`; the health endpoint is `http://localhost:5000/api/health`. The backend also has a production start script, `npm start`, to run from `server`.

## Authentication

- Registration validates and creates a user; it does not sign the user in automatically. The frontend directs the user to the login page afterward.
- Login verifies the password and sets a one-hour JWT in an HTTP-only `authToken` cookie. Passwords are hashed with bcryptjs. The cookie uses `SameSite=Lax` and is `Secure` in production.
- Logout clears the cookie in the browser. The JWT is not otherwise revoked before expiry.
- On page load, the frontend calls the current-user endpoint to restore the session from the cookie. Unauthenticated users are redirected away from the protected dashboard and workflow editor to login.
- Frontend API requests include credentials. The backend checks the configured client origin on state-changing requests that include an `Origin` header.

## Dashboard and Workflow Management

The protected dashboard lists the signed-in user's workflows, showing their names, descriptions, update dates, node counts, and draft/active status. Users can create workflows, edit their name and description, open the editor, and delete workflows after confirmation. The active status is currently informational; there is no activation control or workflow execution.

The backend scopes workflow list, read, update, and delete operations to the authenticated owner. Requests for another user's workflow return `404`, avoiding disclosure of whether that workflow exists.

## Visual Workflow Editor

The editor uses `@xyflow/react` to display and manipulate a graph. Users can add nodes from the palette by clicking or dragging them onto the canvas, reposition and select nodes, edit their labels and configuration, and delete nodes.

- **Trigger nodes** have a configurable label and a trigger type (`manual`, `webhook`, or `schedule`).
- **Action nodes** have a configurable label, action type (`email`, `apiRequest`, or `delay`), and notes.
- **Condition nodes** have a configurable label, field, operator, and value, with true and false output handles.
- Edges connect nodes. A condition can have one outgoing connection per true/false branch; other nodes can have one outgoing connection. A node can have only one incoming connection. Cycles and converging branches are disallowed.

These settings describe the graph only; selecting a webhook, schedule, action, or condition does not process or execute it. The editor loads a saved workflow from the backend and saves changes explicitly with **Save workflow**. It sends node and edge arrays to the workflow update endpoint; React Flow's transient selection and layout measurements are stripped before saving. MongoDB persists these arrays as flexible embedded values on the workflow document, and reopening the workflow loads them back into the editor.

## API Documentation

All paths are relative to the API base URL (`http://localhost:5000/api` by default). Protected endpoints require the `authToken` cookie.

| Method | Path | Purpose | Authentication |
| --- | --- | --- | --- |
| `GET` | `/health` | Check API and MongoDB availability; returns `503` if the database is unavailable. | No |
| `POST` | `/auth/register` | Validate and create a user account. | No |
| `POST` | `/auth/login` | Verify credentials and set the authentication cookie. | No |
| `POST` | `/auth/logout` | Clear the authentication cookie. | No |
| `GET` | `/auth/me` | Return the current authenticated user's public profile. | Yes |
| `POST` | `/workflows` | Create an empty workflow owned by the current user. | Yes |
| `GET` | `/workflows` | List the current user's workflows, most recently updated first. | Yes |
| `GET` | `/workflows/:id` | Retrieve one workflow belonging to the current user. | Yes |
| `PATCH` | `/workflows/:id` | Update a workflow's name, description, nodes, and/or edges. | Yes |
| `DELETE` | `/workflows/:id` | Delete a workflow belonging to the current user. | Yes |

## Testing and Validation

Run backend integration tests from `server`:

```powershell
npm test
```

Run frontend lint and production build from `client`:

```powershell
npm run lint
npm run build
```

Backend tests load `server/.env`, use `MONGODB_TEST_URI` when set (otherwise the local test URI listed above), and clear the `User` and `Workflow` collections before each test. **Use a dedicated test database; do not point `MONGODB_TEST_URI` at development or production data.**

## Current Project Status

### Implemented in Day 1

- Express/Mongoose backend foundation, MongoDB connection, health check, request validation, and error handling.
- User registration, password hashing, login/logout, cookie-based JWT authentication, and authenticated current-user lookup.
- Workflow persistence and authenticated, owner-scoped workflow CRUD API.

### Implemented in Day 2

- React application with login and registration pages, session restoration, protected routes, and a workflow dashboard.
- Dashboard workflow creation, metadata editing, listing, opening, and deletion.
- React Flow editor with trigger, action, and condition nodes; node configuration, connection rules, and graph save/reopen through the backend.

### Not yet implemented / planned for Day 3

- Workflow execution engine and graph traversal.
- Actual trigger processing (including webhook and scheduled triggers).
- Action execution and condition evaluation.
- Execution history, run status, and logs.

## Known Limitations

Workflows can currently be designed, configured, saved, and reopened, but their nodes do not execute yet. Trigger and action selections and condition settings are stored as graph configuration only. There is no workflow activation, execution history, or run logging.

## Future Development Roadmap

1. Implement the Day 3 execution engine, trigger processing, action handlers, condition evaluation, and execution records/logging.
2. Add workflow activation and practical trigger integrations, then test end-to-end runs.
3. Consider further integrations and operational features such as credential management and real-time execution updates after the core engine is working.
