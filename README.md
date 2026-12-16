# Dynamic Workflow Automation Builder

Dynamic Workflow Automation Builder is a web application for creating, scheduling, and visually editing workflow graphs. Users can register, manage their own workflows, configure manual, webhook, and scheduled triggers, and inspect persisted execution history. The backend executes reachable nodes through a shared execution engine.

[Open the quick user guide](docs/user-guide.html) or the [detailed workflow cookbook](docs/complete-user-guide.html) for setup walkthroughs, node configuration, schedules, test inputs, and real-world examples.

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
    controllers/       Authentication, workflow, schedule, and execution handlers
    middleware/        Authentication, origin checks, body validation, and errors
    models/            User, Workflow, Schedule, Execution, occurrence, and lock models
    routes/            Health, authentication, workflow, and execution routes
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
| `SCHEDULER_SHUTDOWN_GRACE_MS` | Bounded shutdown grace period for active scheduled executions; defaults to `30000`. |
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

This implementation uses atomic updates rather than transactions. MongoDB
replica-set or sharded-cluster deployment and transaction support are not
assumed. Distributed safety has not been proven without live topology
verification and multi-instance testing.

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
- Login defaults to an email magic link for verified accounts. Unknown emails return `404 USER_NOT_FOUND`, and unverified accounts receive `403 EMAIL_NOT_VERIFIED`. This intentionally reveals account existence, like password reset. Links expire after 15 minutes, can be used once, and requesting a replacement invalidates the previous link. Password sign-in remains available as a fallback; verified accounts using it complete a six-digit email-code challenge.
- Passwords are hashed with bcryptjs. The cookie uses `SameSite=Lax` and is `Secure` in production.
- Forgot password reports when an email has no account and offers account creation; known accounts receive a one-hour, one-use reset link. Reset tokens are stored only as SHA-256 hashes. A successful reset revokes existing sessions, and the user is redirected back to login. This intentionally reveals whether an email is registered.
- Logout clears the cookie in the browser. Password reset revokes existing sessions; otherwise JWTs remain valid until expiry.
- On page load, the frontend calls the current-user endpoint to restore the session from the cookie. Unauthenticated users are redirected away from the protected dashboard and workflow editor to login.
- Frontend API requests include credentials. The backend checks the configured client origin on state-changing requests that include an `Origin` header.

### Super Admin access

New accounts receive the regular `user` role. To grant Super Admin access, first create and verify the account, then run this command from `server` in PowerShell:

```powershell
$env:SUPER_ADMIN_EMAIL = "admin@example.com"
npm run promote-super-admin
Remove-Item Env:SUPER_ADMIN_EMAIL
```

The command promotes only an existing verified account and increments its authentication version, invalidating its current sessions. Sign in again after promotion. Admin API routes enforce the role on the server; the dashboard provides read-only user/company directories and company detail views alongside application review, company status controls, and audit history. Do not add Super Admin privileges through public registration or client-side profile updates.

## Email Verification

New accounts are created as unverified. The dashboard reminder and Account page allow unverified users to request a six-digit email verification code without blocking workflow access. The modal accepts the current email or a replacement; the replacement is not saved until confirmation succeeds. Codes expire after ten minutes, allow five incorrect attempts, support resend after a sixty-second cooldown, and are hashed on the server. Verification endpoints always derive identity from the authenticated cookie.

## Company Registration

Applicants can submit a company name, contact name, and email from the company registration link on the sign-in and registration pages. A Super Admin reviews requests at `/admin` and can approve, deny, resend, or revoke an invitation. Approval emails a one-time invitation link that expires after seven days. The applicant uses that link to create the company and initial Company Admin membership. Existing users must sign in with the invited email and reopen the invitation link; their personal workflows remain separate.

Company application and member-invitation routes are rate limited. Invitation tokens are stored as hashes, and company memberships are stored separately from global user roles. Company Admins can create teams, invite Company Admins, Team Leads, and Workers, and update or remove company memberships; Team Leads and Workers must be assigned to a team. A company must retain at least one Company Admin. Removing a member revokes their sessions and removes their direct assignments to company workflows, but preserves their user account and personal workflows. Membership changes and privileged company actions are recorded in the audit log, which Super Admins can view through the latest-100 endpoint and dashboard section. Existing users must accept an invitation while signed in with the invited email. Team Leads only see their assigned team's membership, Workers only see their own membership, and only Company Admins can manage teams and memberships.

Workflows remain personal unless created with explicit company ownership. Company Admins can manage all company workflows, Team Leads can manage their assigned team's workflows, and Workers can view/run workflows assigned to them or their team without editing them. Company executions and schedules retain company ownership for history and authorization while existing personal workflows remain user-owned. Suspending a company blocks new webhook and manual executions and pauses its active schedules; executions already accepted continue, and reactivated companies' schedules remain paused until resumed by a Company Admin or Team Lead.

## Dashboard and Workflow Management

The protected dashboard lists the signed-in user's personal workflows and company workflows they can access, showing names, descriptions, update dates, node counts, and draft/active status. Users can create personal workflows; authorized Company Admins and Team Leads can manage company workflows. The editor supports synchronous manual runs, webhook credential provisioning/rotation/revocation, and webhook activation/deactivation according to the user's role.

The backend scopes workflow list, read, update, and delete operations to the authenticated owner. Requests for another user's workflow return `404`, avoiding disclosure of whether that workflow exists.

## Visual Workflow Editor

The editor uses `@xyflow/react` to display and manipulate a graph. Users can add nodes from the palette by clicking or dragging them onto the canvas, reposition and select nodes, edit their labels and configuration, and delete nodes.

- **Trigger nodes** have a configurable label and a trigger type (`manual`, `webhook`, or `schedule`).
- **Action nodes** have a configurable label, action type (`email`, `apiRequest`, or `delay`), and notes.
- **Condition nodes** have a configurable label, field, operator, and value, with true and false output handles.
- Edges connect nodes. A condition can have one outgoing connection per true/false branch; other nodes can have one outgoing connection. A node can have only one incoming connection. Cycles and converging branches are disallowed.

The editor loads a saved workflow from the backend and saves changes explicitly with **Save workflow**. Graph and schedule edits are staged until saved; schedule changes are committed through the existing schedule APIs after the workflow graph is saved. **Run Workflow** accepts an optional JSON object and runs the saved Manual-trigger graph synchronously. The editor displays the latest synchronous result and has a paginated execution-history view with details and node logs. Trigger configuration supports Manual, Webhook, and Schedule; schedule recurrence options include one-time, interval, daily, weekly, and monthly schedules with IANA timezones. Webhook activation is separate from schedule lifecycle state.

## API Documentation

All paths are relative to the API base URL (`http://localhost:5000/api` by default). Protected endpoints require the `authToken` cookie.

| Method | Path | Purpose | Authentication |
| --- | --- | --- | --- |
| `GET` | `/health` | Check API and MongoDB availability; returns `503` if the database is unavailable. | No |
| `POST` | `/auth/register` | Validate and create a user account. | No |
| `POST` | `/auth/login` | Password fallback; verified accounts receive an OTP challenge. | No |
| `POST` | `/auth/magic-link/request` | Email a one-use sign-in link to a verified account; returns `404 USER_NOT_FOUND` for unknown emails and `403 EMAIL_NOT_VERIFIED` otherwise. | No |
| `POST` | `/auth/magic-link/consume` | Consume a valid sign-in link and set the authentication cookie. | No |
| `POST` | `/auth/password-reset/request` | Email a one-hour, one-use reset link for an existing account; returns `404 USER_NOT_FOUND` otherwise. | No |
| `POST` | `/auth/password-reset/confirm` | Consume a valid reset token, update the password, and revoke existing sessions. | No |
| `POST` | `/auth/verify-login-otp` | Verify a login challenge and then set the authentication cookie. | No |
| `POST` | `/auth/verify-login-otp/resend` | Resend the code for the same login challenge after the cooldown. | No |
| `POST` | `/auth/logout` | Clear the authentication cookie. | No |
| `GET` | `/auth/me` | Return the current authenticated user's public profile. | Yes |
| `POST` | `/auth/verify-email/request` | Send a new email verification OTP to the selected address. | Yes |
| `POST` | `/auth/verify-email/resend` | Resend the active OTP after the cooldown. | Yes |
| `POST` | `/auth/verify-email/confirm` | Consume the OTP and verify or update the account email. | Yes |
| `POST` | `/company/applications` | Submit a rate-limited company registration request for manual review. | No |
| `POST` | `/company/invitations/accept` | Accept an approved one-time company invitation; existing users must be signed in with the invited email, while new users create an account through the invitation. | Optional |
| `POST` | `/company/invitations/members/accept` | Accept a company member invitation; existing users must be signed in with the invited email, while new users create a verified account through the invitation. | Optional |
| `GET` | `/company/mine` | List the signed-in user's company memberships. | Yes |
| `GET` | `/company/:companyId/workspace` | View the company and membership data visible to the signed-in member's role. | Company member |
| `POST` | `/company/:companyId/teams` | Create a company team. | Company Admin |
| `POST` | `/company/:companyId/invitations` | Email a one-time invitation for a Company Admin, Team Lead, or Worker. | Company Admin |
| `PATCH` | `/company/:companyId/members/:membershipId` | Change a member's role and/or team; preserves at least one Company Admin and revokes the member's sessions after an access change. | Company Admin |
| `DELETE` | `/company/:companyId/members/:membershipId` | Remove a membership, revoke the member's sessions, and clear direct company workflow assignments without deleting their account or personal workflows. | Company Admin |
| `GET` | `/workflows?companyId=:companyId` | List workflows visible to the current member in that company. Without `companyId`, lists personal workflows and accessible company workflows. | Yes |
| `POST` | `/workflows` | Create a personal workflow, or a company workflow using `companyId` and optional `teamId` / `assignedUserIds`. | Yes; company role required for company ownership |
| `GET` | `/admin/users` | Search and paginate users, showing only public account fields and company memberships. Supports `search`, `role`, `verified`, `page`, and `limit`. | Super Admin |
| `GET` | `/admin/companies` | Search and paginate companies with member, admin, team, and workflow counts. Supports `search`, `status`, `page`, and `limit`. | Super Admin |
| `GET` | `/admin/companies/:companyId` | View a company's application contact, resource counts, and teams. | Super Admin |
| `GET` | `/admin/companies/:companyId/members` | Filter company membership records by role and paginate public account details. Supports `role`, `page`, and `limit`. | Super Admin |
| `GET` | `/admin/audit-log` | List up to the 100 most recent privileged company and membership events. | Super Admin |
| `PATCH` | `/admin/companies/:companyId/status` | Suspend or reactivate a company. Suspensions pause active schedules; reactivation does not resume them. | Super Admin |
| `GET` | `/admin/me` | Return the current Super Admin's public identity. | Super Admin |
| `GET` | `/admin/company-applications` | List the latest 100 company applications. | Super Admin |
| `POST` | `/admin/company-applications/:applicationId/approve` | Approve a request and email a one-time company setup link that expires after seven days. Repeating approval rotates and resends the link. | Super Admin |
| `POST` | `/admin/company-applications/:applicationId/deny` | Deny a request with an optional private note and email a generic notification. | Super Admin |
| `POST` | `/admin/company-applications/:applicationId/notify-denial` | Retry a failed denial notification. | Super Admin |
| `POST` | `/admin/company-applications/:applicationId/revoke-invitation` | Revoke an approved invitation and return the request to pending review. | Super Admin |
| `POST` | `/workflows` | Create an empty workflow owned by the current user. | Yes |
| `GET` | `/workflows` | List the current user's workflows, most recently updated first. | Yes |
| `GET` | `/workflows/:id` | Retrieve one workflow belonging to the current user. | Yes |
| `PATCH` | `/workflows/:id` | Update a workflow's name, description, nodes, and/or edges. | Yes |
| `PATCH` | `/workflows/:id/activation` | Set `{ "active": true }` to activate or `{ "active": false }` to deactivate. Activation requires a webhook credential; returns `409` if none exists. | Yes |
| `POST` | `/workflows/:id/webhook` | Generate or rotate a webhook credential. Returns the raw credential once in `data.credential`; only its SHA-256 hash is stored. | Yes |
| `DELETE` | `/workflows/:id/webhook` | Revoke the webhook credential and deactivate the workflow. Returns `204`. | Yes |
| `DELETE` | `/workflows/:id` | Delete a workflow belonging to the current user. | Yes |
| `POST` | `/workflows/:id/execute` | Run an owned workflow synchronously with an optional JSON object as the manual trigger payload. The response includes status, result, safe error details, node logs, and warnings. | Yes |
| `GET` | `/workflows/:id/schedules?page=1&limit=3` | List a workflow's schedules, newest first, with pagination. | Yes |
| `POST` | `/workflows/:id/schedules` | Create a schedule for a valid Schedule-trigger workflow. | Yes |
| `GET` | `/workflows/:id/schedules/:scheduleId` | Retrieve an owned schedule. | Yes |
| `PATCH` | `/workflows/:id/schedules/:scheduleId` | Edit supported recurrence settings. | Yes |
| `POST` | `/workflows/:id/schedules/:scheduleId/pause` | Pause an active schedule. | Yes |
| `POST` | `/workflows/:id/schedules/:scheduleId/resume` | Resume a paused schedule. | Yes |
| `POST` | `/workflows/:id/schedules/:scheduleId/cancel` | Cancel a schedule as a lifecycle transition. | Yes |
| `GET` | `/workflows/:id/executions?page=1&limit=20` | List workflow executions, newest first, with pagination. | Yes |
| `GET` | `/executions/:executionId` | Retrieve owned execution details. | Yes |
| `GET` | `/executions/:executionId/logs` | Retrieve node-level logs for an owned execution. | Yes |
| `POST` | `/webhooks/:workflowId` | Run an active workflow with a valid webhook trigger, using the JSON request body as trigger input. | Bearer credential |

### Scheduling and execution history

Schedule creation and editing are available from the Schedule Trigger configuration in the workflow editor. Select an IANA timezone; one-time and optional interval start values are entered as local wall-clock date/time and converted to UTC before submission. The UI rejects nonexistent local times during DST changes and uses the earlier instant for ambiguous times. Daily and weekly recurrence skips nonexistent local times; monthly recurrences skip months that do not contain the configured day (for example, day 31 is skipped in shorter months).

Schedule cards show lifecycle status, recurrence, timezone, next run when applicable, and last-run time when available. Create/edit changes are staged until **Save workflow**; pause, resume, and cancel use dedicated backend lifecycle endpoints. A completed one-time schedule and a cancelled schedule are terminal. Schedule runs reuse the workflow execution engine and are persisted in the same execution history as manual and webhook runs.

The execution-history view is available from the workflow editor. It lists 20 records per page, newest first, distinguishes Manual, Webhook, and Scheduled triggers, and exposes safe details and node logs. Persisted statuses are `Running`, `Success`, `Failed`, and `Uncertain`. An uncertain run means the scheduler cannot confirm its outcome; the app does not automatically retry it or offer recovery actions.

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

Run focused frontend tests from `client`:

```powershell
node --test test/*.test.js
```

The backend suite includes MongoDB-backed integration and execution tests. It loads `server/.env`, uses `MONGODB_TEST_URI` when set (otherwise the local test URI listed above), and clears the `User`, `Workflow`, `Execution`, and email-verification collections before each test. **Use a dedicated test database; do not point `MONGODB_TEST_URI` at development or production data.**
The backend test script runs test files serially because they share and reset the configured test database.

Before production deployment, explicitly ensure the unique sparse `webhookTokenHash` index exists. Check for duplicate hashes and conflicting explicit null values before creating the index.

## Current Project Status

The Day 4 roadmap and evidence-based verification notes are in [docs/day4-milestones.md](docs/day4-milestones.md). Scheduling and execution-history features are implemented. Authenticated browser sign-off for 5A-5C, genuine multi-instance scheduler verification, and production topology verification remain outstanding; do not treat automated test success as production or browser verification.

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
- Verified-account passwordless login through one-use 15-minute magic links; password fallback still uses OTP challenges with resend, expiry, attempt limits, and purpose isolation.
- Account page for verification, email status, and logout.
- Dashboard verification reminder, magic-link sign-in route, and password-login OTP route.
- TTL and active-challenge MongoDB indexes for email/login challenges.

### Implemented in Day 3

- Shared graph validation and synchronous execution engine for manual workflow runs.
- Email, API Request, and bounded Delay action handlers, plus condition evaluation.
- Owner-scoped `POST /api/workflows/:id/execute` with persisted execution snapshots, status, results, errors, and node logs.
- Sensitive-value redaction and storage limits for execution data.
- Owner-scoped workflow activation/deactivation and webhook credential generation, rotation, and revocation. Raw credentials are returned only once; workflow responses expose neither credentials nor their hashes.
- Public `POST /api/webhooks/:workflowId` receiver with bearer credential verification, activation/configuration checks, synchronous execution, and persisted outcomes.

### Implemented in Day 4

- One-time, interval, daily, weekly, and monthly schedule recurrence with IANA timezones and UTC storage.
- Database-backed scheduler with stable occurrence identity, workflow-level locks, renewable leases, recovery, overlap protection, and uncertain-outcome handling.
- Owner-scoped schedule lifecycle APIs and frontend schedule creation, editing, listing, pause, resume, and cancellation.
- Owner-scoped paginated execution history, detail and node-log APIs, with a workflow editor history view.
- Expanded scheduling and execution regression tests. The uncertainty policy is manual: uncertain executions are not automatically retried.

## Known Limitations

Manual and webhook execution are synchronous and share the same engine-wide deadline, configurable with `WORKFLOW_EXECUTION_TIMEOUT_MS` (default 30 seconds). Scheduled execution uses database polling, stable occurrences, renewable leases, and workflow locks; startup recovery preserves uncertain outcomes rather than retrying them. External side effects are not guaranteed exactly once. Live multi-instance behavior requires deployment-level verification and is not proven by a standalone MongoDB test deployment. The existing UI does not provide automatic or manual retry controls for uncertain executions, real-time execution updates, or user-configurable timezone preferences.

## Future Development Roadmap

1. Complete authenticated browser verification when an approved test session is available.
2. Verify multi-instance scheduling against a supported deployment topology.
3. Consider operational features such as real-time execution updates.
