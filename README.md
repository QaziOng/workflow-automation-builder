# Dynamic Workflow Automation Builder

Dynamic Workflow Automation Builder is a web application for creating and visually editing workflow graphs. Users can register, sign in, manage their own workflows, add and configure trigger, action, and condition nodes, connect them, and save and reopen the graph. The backend synchronously executes reachable nodes for manual runs and authenticated webhook triggers.

[Open the standalone user guide](docs/user-guide.html) for step-by-step instructions and practical workflow examples.

## Technology Stack

- **Frontend:** React 19, React Router 7, `@xyflow/react` (React Flow), Vite 8, Tailwind CSS 4, and Oxlint; JavaScript ES modules with Tailwind utilities in JSX.
- **Backend:** Node.js, Express 5, Mongoose, Zod, bcryptjs, JSON Web Tokens, Nodemailer, cookie-parser, CORS, Helmet, and express-rate-limit.
- **Database:** MongoDB, accessed through Mongoose.
- **Backend tests:** Node's built-in test runner and Supertest.

## Project Structure

```text
client/
  src/
    components/       Shared component directories
    features/
      auth/           Authentication context, hooks, UI, and protected routes
      workflows/      Workflow canvas, node configuration, and dialog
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

Frontend styles use Tailwind utility classes in JSX. `client/src/index.css` is the Tailwind entrypoint, and `WorkflowCanvas.jsx` imports React Flow's package stylesheet for its canvas controls.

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
| `OTP_SECRET` | Optional dedicated HMAC secret for OTP hashes. Falls back to `JWT_SECRET` when omitted. |
| `MONGODB_TEST_URI` | Optional MongoDB URI for backend tests; defaults to `mongodb://127.0.0.1:27017/workflow_automation_test`. |
| `WORKFLOW_EXECUTION_TIMEOUT_MS` | Maximum wall-clock time for one synchronous workflow run in milliseconds; defaults to `30000`. |
| `SCHEDULER_POLL_INTERVAL_MS` | Fixed interval scheduler polling period in milliseconds; defaults to `1000`. |
| `SCHEDULER_LEASE_MS` | Scheduled execution lease duration in milliseconds; defaults to `30000`. |
| `SCHEDULER_RENEW_INTERVAL_MS` | Lease renewal interval in milliseconds; defaults to `5000`. |
| `SCHEDULER_BATCH_SIZE` | Maximum due schedules claimed per poll; defaults to `20`. |
| `SCHEDULER_SHUTDOWN_GRACE_MS` | Bounded shutdown grace period for active scheduled executions; defaults to `5000`. |
| `SMTP_HOST` | Gmail SMTP host; defaults to `smtp.gmail.com`. |
| `SMTP_PORT` | Gmail SMTP port; defaults to `465`. |
| `SMTP_SECURE` | Set to `true` for implicit TLS; defaults to `true`. |
| `SMTP_USER` | Gmail address used for SMTP authentication. |
| `SMTP_PASS` | Google App Password, not the normal account password. |
| `SMTP_FROM` | Optional From address; defaults to `SMTP_USER`. |

Scheduler leases must outlive the database/worker start delay and be renewed
throughout execution. `SCHEDULER_RENEW_INTERVAL_MS` must be strictly shorter
than `SCHEDULER_LEASE_MS`. `WORKFLOW_EXECUTION_TIMEOUT_MS` should fit within
the lease renewal cycle; shutdown grace gives active executions time to finish
before unresolved scheduled executions are marked uncertain.

### Frontend

In a separate terminal:

```powershell
cd client
npm install
Copy-Item .env.example .env
```

`VITE_API_BASE_URL` sets the API base URL used by the frontend and defaults to `http://localhost:5000/api`.

For email verification, enable two-step verification on the Gmail account, create a Google App Password, and set `SMTP_USER` and `SMTP_PASS` in `server/.env`. SMTP is optional for startup; verification requests report a configuration error when credentials are missing.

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

- Registration validates and creates an unverified user, then signs them in immediately with the existing one-hour JWT in an HTTP-only `authToken` cookie.
- Login verifies the password. Unverified users receive the JWT cookie immediately; verified users receive a fresh six-digit email code and must complete the challenge before the cookie is issued. Login codes expire after ten minutes, allow five incorrect attempts, and can be resent after sixty seconds.
- Passwords are hashed with bcryptjs. The cookie uses `SameSite=Lax` and is `Secure` in production.
- Logout clears the cookie in the browser. The JWT is not otherwise revoked before expiry.
- On page load, the frontend calls the current-user endpoint to restore the session from the cookie. Unauthenticated users are redirected away from the protected dashboard and workflow editor to login.
- Frontend API requests include credentials. The backend checks the configured client origin on state-changing requests that include an `Origin` header.

## Email Verification

New accounts are created as unverified. The dashboard reminder and Account page allow unverified users to request a six-digit email verification code without blocking workflow access. The modal accepts the current email or a replacement; the replacement is not saved until confirmation succeeds. Codes expire after ten minutes, allow five incorrect attempts, support resend after a sixty-second cooldown, and are hashed on the server. Verification endpoints always derive identity from the authenticated cookie.

## Dashboard and Workflow Management

The protected dashboard lists the signed-in user's workflows, showing their names, descriptions, update dates, node counts, and draft/active status. Users can create workflows, edit their name and description, open the editor, and delete workflows after confirmation. The editor supports synchronous manual runs, webhook credential provisioning/rotation/revocation, and webhook activation/deactivation.

The backend scopes workflow list, read, update, and delete operations to the authenticated owner. Requests for another user's workflow return `404`, avoiding disclosure of whether that workflow exists.

## Visual Workflow Editor

The editor uses `@xyflow/react` to display and manipulate a graph. Users can add nodes from the palette by clicking or dragging them onto the canvas, reposition and select nodes, edit their labels and configuration, and delete nodes.

- **Trigger nodes** have a configurable label and a trigger type (`manual`, `webhook`, or `schedule`).
- **Action nodes** have a configurable label, action type (`email`, `apiRequest`, or `delay`), and notes.
- **Condition nodes** have a configurable label, field, operator, and value, with true and false output handles.
- Edges connect nodes. A condition can have one outgoing connection per true/false branch; other nodes can have one outgoing connection. A node can have only one incoming connection. Cycles and converging branches are disallowed.

The editor loads a saved workflow from the backend and saves changes explicitly with **Save workflow**. It sends node and edge arrays to the workflow update endpoint; React Flow's transient selection and layout measurements are stripped before saving. MongoDB persists these arrays as flexible embedded values on the workflow document, and reopening the workflow loads them back into the editor. **Run Workflow** validates an optional JSON object and saves unsaved edits before executing; results, errors, node logs, timestamps, duration, and warnings are shown in the editor. Webhook controls in the Trigger configuration can generate or rotate credentials, copy the endpoint, activate/deactivate, and revoke. Scheduling implementation is deferred until after the finalized Day 4 architecture; schedule activation is independent of webhook activation.

## API Documentation

All paths are relative to the API base URL (`http://localhost:5000/api` by default). Protected endpoints require the `authToken` cookie.

| Method | Path | Purpose | Authentication |
| --- | --- | --- | --- |
| `GET` | `/health` | Check API and MongoDB availability; returns `503` if the database is unavailable. | No |
| `POST` | `/auth/register` | Validate and create a user account. | No |
| `POST` | `/auth/login` | Verify credentials; sign in unverified users or start OTP verification for verified users. | No |
| `POST` | `/auth/verify-login-otp` | Verify a login challenge and then set the authentication cookie. | No |
| `POST` | `/auth/verify-login-otp/resend` | Resend the code for the same login challenge after the cooldown. | No |
| `POST` | `/auth/logout` | Clear the authentication cookie. | No |
| `GET` | `/auth/me` | Return the current authenticated user's public profile. | Yes |
| `POST` | `/auth/verify-email/request` | Send a new email verification OTP to the selected address. | Yes |
| `POST` | `/auth/verify-email/resend` | Resend the active OTP after the cooldown. | Yes |
| `POST` | `/auth/verify-email/confirm` | Consume the OTP and verify or update the account email. | Yes |
| `POST` | `/workflows` | Create an empty workflow owned by the current user. | Yes |
| `GET` | `/workflows` | List the current user's workflows, most recently updated first. | Yes |
| `GET` | `/workflows/:id` | Retrieve one workflow belonging to the current user. | Yes |
| `PATCH` | `/workflows/:id` | Update a workflow's name, description, nodes, and/or edges. | Yes |
| `PATCH` | `/workflows/:id/activation` | Set `{ "active": true }` to activate or `{ "active": false }` to deactivate. Activation requires a webhook credential; returns `409` if none exists. | Yes |
| `POST` | `/workflows/:id/webhook` | Generate or rotate a webhook credential. Returns the raw credential once in `data.credential`; only its SHA-256 hash is stored. | Yes |
| `DELETE` | `/workflows/:id/webhook` | Revoke the webhook credential and deactivate the workflow. Returns `204`. | Yes |
| `DELETE` | `/workflows/:id` | Delete a workflow belonging to the current user. | Yes |
| `POST` | `/workflows/:id/execute` | Run an owned workflow synchronously with an optional JSON object as the manual trigger payload. The response includes status, result, safe error details, node logs, and warnings. | Yes |
| `POST` | `/webhooks/:workflowId` | Run an active workflow with a valid webhook trigger, using the JSON request body as trigger input. | Bearer credential |

### Triggering a webhook

Generate or rotate a credential with the authenticated `POST /api/workflows/:id/webhook` endpoint; the raw credential is returned once in `data.credential`. Activate the workflow with `PATCH /api/workflows/:id/activation` and `{ "active": true }`. Rotation invalidates the previous credential, and revocation also deactivates the workflow.

Send the credential only in the Authorization header. Do not put it in a URL or query parameter:

```http
POST /api/webhooks/64f1a2b3c4d5e6f789012345
Authorization: Bearer <credential>
Content-Type: application/json

{"customer":{"name":"Riley","email":"riley@example.com"}}
```

Successful requests return `200` with `data.executionId`, `data.status` (`Success` or `Failed`), the result, safe error details, node logs, timing information, and warnings. Execution failures still return `200`: the request was valid and the synchronous run completed, while `data.status` reports its outcome. Example:

```json
{
  "data": {
    "executionId": "665012345678901234567890",
    "workflowId": "64f1a2b3c4d5e6f789012345",
    "triggerType": "webhook",
    "status": "Success",
    "result": { "trigger": { "customer": { "name": "Riley" } } },
    "error": null,
    "nodeLogs": [
      {
        "nodeId": "trigger",
        "type": "trigger",
        "status": "success",
        "input": { "payload": { "customer": { "name": "Riley" } } },
        "output": { "customer": { "name": "Riley" } },
        "error": null,
        "startedAt": "2026-12-03T10:00:00.000Z",
        "completedAt": "2026-12-03T10:00:00.000Z",
        "durationMs": 0
      }
    ],
    "startedAt": "2026-12-03T10:00:00.000Z",
    "completedAt": "2026-12-03T10:00:00.010Z",
    "durationMs": 10,
    "warnings": []
  }
}
```

For an execution-level failure, the synchronous request still returns `200`, with `data.status` set to `Failed` and a safe error summary:

```json
{
  "data": {
    "executionId": "665012345678901234567891",
    "workflowId": "64f1a2b3c4d5e6f789012345",
    "triggerType": "webhook",
    "status": "Failed",
    "result": { "trigger": {} },
    "error": {
      "code": "EXECUTION_TIMEOUT",
      "message": "Workflow execution exceeded the maximum duration"
    },
    "nodeLogs": [
      {
        "nodeId": "trigger",
        "type": "trigger",
        "status": "success",
        "input": { "payload": {} },
        "output": {},
        "error": null,
        "startedAt": "2026-12-03T10:00:00.000Z",
        "completedAt": "2026-12-03T10:00:00.000Z",
        "durationMs": 0
      },
      {
        "nodeId": "delay",
        "type": "action",
        "status": "failed",
        "input": { "previousNodeId": "trigger", "previousOutput": {} },
        "error": {
          "code": "EXECUTION_TIMEOUT",
          "message": "Workflow execution exceeded the maximum duration"
        },
        "startedAt": "2026-12-03T10:00:00.000Z",
        "completedAt": "2026-12-03T10:00:30.000Z",
        "durationMs": 30000
      }
    ],
    "startedAt": "2026-12-03T10:00:00.000Z",
    "completedAt": "2026-12-03T10:00:30.000Z",
    "durationMs": 30000,
    "warnings": []
  }
}
```

Expected errors: `404 WEBHOOK_NOT_FOUND` for missing, malformed, or invalid credentials and unknown/inactive workflows; `400 INVALID_WEBHOOK_CONFIGURATION` for an invalid graph or non-webhook trigger; `400 INVALID_JSON_BODY` or `400 INVALID_WEBHOOK_BODY` for malformed or non-object JSON; `415 UNSUPPORTED_MEDIA_TYPE` for requests without JSON content type; `413 REQUEST_BODY_TOO_LARGE` for bodies over 1 MB; `429 RATE_LIMITED` after 60 requests per IP in 15 minutes; and `500 INTERNAL_SERVER_ERROR` for unexpected server errors. Credentials are SHA-256 hashed for matching, never returned by this endpoint or written to execution records, and are not logged. Use HTTPS in production. Deactivation and revocation stop new executions but do not cancel requests already accepted. The default in-memory rate-limit store is per server process; use a shared store if deploying multiple instances.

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

The backend suite includes MongoDB-backed integration and execution tests. It loads `server/.env`, uses `MONGODB_TEST_URI` when set (otherwise the local test URI listed above), and clears the `User`, `Workflow`, `Execution`, and email-verification collections before each test. **Use a dedicated test database; do not point `MONGODB_TEST_URI` at development or production data.**

Before production deployment, explicitly ensure the unique sparse `webhookTokenHash` index exists. Check for duplicate hashes and conflicting explicit null values before creating the index.

## Current Project Status

### Implemented in Day 1

- Express/Mongoose backend foundation, MongoDB connection, health check, request validation, and error handling.
- User registration, password hashing, login/logout, cookie-based JWT authentication, and authenticated current-user lookup.
- Workflow persistence and authenticated, owner-scoped workflow CRUD API.

### Implemented in Day 2

- React application with login and registration pages, session restoration, protected routes, and a workflow dashboard.
- Dashboard workflow creation, metadata editing, listing, opening, and deletion.
- React Flow editor with trigger, action, and condition nodes; node configuration, connection rules, and graph save/reopen through the backend.

### Implemented after Day 2

- Email verification and account email-change flow with six-digit Nodemailer codes.
- Verified-account login OTP challenges with resend, expiry, attempt limits, and purpose isolation.
- Account page for verification, email status, and logout.
- Dashboard verification reminder and login OTP route.
- TTL and active-challenge MongoDB indexes for email/login challenges.

### Implemented in Day 3

- Shared graph validation and synchronous execution engine for manual workflow runs.
- Email, API Request, and bounded Delay action handlers, plus condition evaluation.
- Owner-scoped `POST /api/workflows/:id/execute` with persisted execution snapshots, status, results, errors, and node logs.
- Sensitive-value redaction and storage limits for execution data.
- Owner-scoped workflow activation/deactivation and webhook credential generation, rotation, and revocation. Raw credentials are returned only once; workflow responses expose neither credentials nor their hashes.
- Public `POST /api/webhooks/:workflowId` receiver with bearer credential verification, activation/configuration checks, synchronous execution, and persisted outcomes.

### Not yet implemented

- Scheduled execution implementation. The finalized architecture is documented in `DECISIONS.md`.
- Execution history and detail/log retrieval endpoints and UI. The editor shows the latest synchronous manual run only while it remains open.

## Known Limitations

Manual and webhook execution are synchronous and share the same engine-wide deadline, configurable with `WORKFLOW_EXECUTION_TIMEOUT_MS` (default 30 seconds). The webhook receiver validates the active workflow and credential before creating an execution. There is no cancellation, retry, scheduling, or execution-history read API/UI yet. If the server process stops after an execution is saved as `Running`, or the database cannot persist its terminal state, that record may remain `Running`; automatic recovery is not implemented.

## Future Development Roadmap

1. Add owner-scoped execution-history endpoints and UI.
2. Consider operational features such as real-time execution updates.
