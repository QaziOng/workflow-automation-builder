# Architecture Decisions

## Project architecture

The project uses a modular monolith architecture with a separate frontend and backend.

- **Frontend:** React, Vite, and JavaScript.
- **Backend:** Node.js ES modules, Express, Mongoose, and MongoDB.
- **Workflow editor:** `@xyflow/react` (React Flow).
- The frontend and backend communicate through a REST API.
- The backend is responsible for authentication, authorization, validation, persistence, and business logic.
- The frontend handles authentication state, workflow management, and visual workflow construction.

This architecture keeps the seven-day project straightforward to develop and explain while maintaining clear separation of responsibilities.

## Day 1 scope — Backend foundation

The initial backend foundation established:

- Express server configuration and MongoDB connectivity.
- User and Workflow Mongoose models.
- Registration, login, and logout endpoints, plus a current-user endpoint.
- JWT-based authentication using HTTP-only cookies.
- Authentication middleware.
- Workflow ownership protection.

## Day 2 scope — Frontend integration and workflow editor

Day 2 introduced the React frontend and connected it to the existing backend.

The following functionality is implemented:

- Frontend project setup using React and Vite.
- Shared API client for communication with the backend.
- Authentication context for managing the current user's session.
- Registration and login interfaces.
- Protected frontend routes.
- Session restoration through the `/api/auth/me` endpoint when the application loads or refreshes.
- Dashboard for listing, creating, updating, and deleting workflows.
- Visual workflow editor using React Flow.
- Trigger, Action, and Condition node types, with editable node labels and configuration values.
- Constrained connection and branching rules.
- Saving and reopening workflows with their nodes and edges persisted in MongoDB.

The editor supports workflow construction and persistence, not execution. Trigger, action, and condition settings are configuration data; their associated behaviors are not implemented.

## Persistence

- Users and workflows use separate Mongoose models.
- `ownerId` is the consistent ownership field and references a User.
- Workflow nodes and edges are embedded flexible values so React Flow data can be stored without prematurely fixing node configuration schemas.
- Workflow list and detail queries always scope by the authenticated `ownerId`.
- User emails are trimmed and lowercased before persistence; MongoDB enforces uniqueness.
- `passwordHash` is excluded by default from queries and removed from JSON/object serialization.
- Workflow updates and deletions also enforce ownership at the backend level.
- Workflow graph changes are explicitly saved to MongoDB and restored when reopening the editor.

## Authentication

- Passwords are hashed with bcryptjs and never stored in plaintext.
- A one-hour JWT is stored in an HTTP-only cookie.
- The cookie uses `SameSite=Lax`; it is marked `Secure` in production.
- Requests with an `Origin` header on state-changing methods are restricted to `CLIENT_ORIGIN`.
- Logout clears the cookie in the browser. It does not revoke a copied JWT before its expiry.
- `JWT_SECRET` is required at startup and must contain at least 32 bytes.
- Registration and login are rate limited.
- The frontend uses a shared credentialed API client so authentication cookies are included in requests.
- Authentication state is managed through a shared Auth Context.
- Protected routes wait for session restoration before rendering protected content.
- Registration creates an unverified account and immediately establishes the authenticated session using the existing JWT cookie.
- Unverified users can sign in with email and password. Verified users must complete a fresh email OTP challenge on each login before the JWT cookie is issued.
- Login OTP challenges use the existing OTP collection with a distinct `login` purpose, a SHA-256-hashed 256-bit challenge reference, and an OTP HMAC scoped to the user and challenge. Challenge consumption and attempt increments are atomic; email-verification challenges remain purpose-isolated.

## API and errors

- Request bodies are validated using Zod.
- API errors use a consistent JSON `error` object.
- Unauthenticated requests receive 401. A workflow not owned by the current user is returned as 404 to avoid disclosing its existence.
- JSON request bodies are limited to 1 MB; Helmet and credentialed CORS are enabled.
- Workflow CRUD operations use authenticated REST endpoints and backend ownership checks.

## Frontend and routing

- The frontend uses React with Vite and JavaScript.
- Authentication state is shared through Auth Context rather than duplicated across individual components.
- API communication is centralized in a shared API client.
- Protected application pages require an authenticated session.
- The workflow editor is loaded lazily through a protected route.
- Dashboard and editor responsibilities remain separate.

## Visual workflow editor

- React Flow (`@xyflow/react`) is used as the visual graph editor.
- The supported node types are Trigger, Action, and Condition.
- Nodes can be added, configured, connected, and removed.
- A node can have at most one incoming connection; Trigger nodes cannot be targets.
- Non-Condition nodes can have one outgoing connection. Condition nodes can have one connection from each of their True and False branches.
- Cycles are rejected. Converging branches are not supported.
- Workflow nodes and edges are persisted as part of the Workflow document; reopening a workflow restores its saved graph.
- The editor constructs and stores graphs only; it does not execute workflows.

## Database and health

- The server connects to MongoDB before it starts accepting HTTP requests.
- Initial database connection failures stop startup with a safe configuration-oriented error.
- The health endpoint pings MongoDB and returns 503 when it is unavailable.

## Email verification

- Users have an `isEmailVerified` boolean that defaults to false.
- Email verification uses a separate `EmailVerification` collection and the existing authenticated JWT cookie.
- OTPs are six-digit, expire after ten minutes, allow five incorrect attempts, and are HMAC-hashed with `OTP_SECRET` or `JWT_SECRET`.
- A new request or resend invalidates the user's previous active challenge. Resends have a sixty-second cooldown.
- Confirmation atomically consumes the challenge before updating the user email and verification status. The backend rechecks email availability during confirmation.
- Nodemailer sends plaintext and HTML verification emails through Gmail SMTP. Missing SMTP credentials do not prevent server startup.

## Additional milestone — Authentication security and account verification

Day 3 adds email ownership and stronger login verification without changing the workflow execution scope.

- `isEmailVerified` is stored on the User model and defaults to false.
- Registration creates an unverified account and establishes the normal authenticated cookie immediately.
- Login is password-first: unverified accounts receive the session immediately, while verified accounts receive a separate one-time login challenge.
- Login challenge references are 256-bit random values stored only as SHA-256 hashes.
- OTP HMAC values include purpose-specific context: login hashes bind the user and challenge, while email-verification hashes remain purpose-isolated.
- A login challenge is consumed atomically on successful verification and consumes or expires after five incorrect attempts.
- Email verification and login verification run through Nodemailer using Gmail SMTP configuration. Delivery configuration is optional at startup but required for a code request.
- The Account page supports verification and email change; the new email is committed only after successful OTP confirmation and an availability recheck.
- The dashboard moved account actions out of workflow management and provides a verification reminder for unverified users.
- MongoDB maintains TTL expiry, login challenge uniqueness, and a one-active-login-challenge-per-user partial index.

## Testing and verification

- The backend includes 14 MongoDB-backed integration tests covering authentication, OTP login and verification, origin checks, health, workflow ownership, CRUD, and graph persistence.
- The frontend provides lint and production-build scripts; it has no automated test suite.

## Not included yet

The following functionality remains outside the completed Day 1 and Day 2 scope:

- Workflow execution engine.
- Workflow activation.
- Graph traversal and execution ordering.
- Trigger handlers and event processing.
- Action handlers and condition evaluation.
- Execution snapshots and run history.
- Execution logs and detailed error reporting.
- Webhook processing.
- Socket.io and real-time execution updates.
- Dynamic variable resolution.
- Credential management and encrypted secret storage.
- Execution cancellation, retries, and recovery.

These features will be introduced in subsequent development milestones without prematurely complicating the current authentication, persistence, and editor foundations.

## Day 3 scope — Workflow execution architecture

Day 3 adds synchronous manual and webhook workflow execution, a generic execution engine, and execution history. This remains a modular monolith using the existing React, Express, MongoDB, Mongoose, and React Flow architecture.

### Execution engine and triggers

- A generic workflow execution engine traverses and executes the workflow graph using this shared execution context to pass trigger input and node outputs between nodes:

  ```js
  {
    trigger: {
      type: "manual", // or "webhook"
      payload: {}
    },
    nodes: {}
  }
  ```

  `trigger.type` identifies the initiating trigger. `trigger.payload` contains input received from the manual request or webhook. `nodes` stores outputs produced by previously executed nodes, indexed by node ID.
- Field paths use the shared context, for example `trigger.payload.customer.email`. Condition evaluation and future action handlers must resolve values against this context rather than inventing separate data-access conventions.
- Trigger initiation is separate from workflow execution. Manual and Webhook triggers provide trigger type and input to the same generic engine; they must not implement separate execution paths.
- Action behavior is provided by a modular handler registry so action types can be added without embedding each action's implementation in the engine.
- At Day 3 completion, every workflow contained exactly one Trigger node. Manual and Webhook were executable, while Schedule remained frontend-configurable but could not execute. Day 4 specifies Schedule execution.
- Schedule execution is specified in the Day 4 architecture below. It uses a database-backed scheduler and does not introduce cron jobs, in-memory-only scheduling, Redis, message brokers, or distributed workers for the initial release.
- Execution statuses are `Running`, `Success`, and `Failed`. Execution is synchronous and has a shared engine-wide wall-clock deadline, configurable with `WORKFLOW_EXECUTION_TIMEOUT_MS` (default 30 seconds), in addition to node and storage limits.

### Graph traversal and validation

- Execute only nodes reachable from the selected trigger. Pass execution context between nodes, and resolve condition field paths against that context.
- Reject malformed edges, missing node references, cycles, and ambiguous or invalid trigger configurations. Validate condition branch handles against the React Flow `true` and `false` handles.
- Unreachable nodes are reported as warnings and do not by themselves invalidate an otherwise valid workflow.
- A condition's result selects its corresponding True or False branch.
- If an action or condition handler fails, stop execution immediately, record the failed node and error, preserve outputs from earlier successful nodes, mark remaining applicable nodes as skipped, and mark the execution `Failed`. Execution must not silently continue after a failure.

### Action handlers and conditions

Implement the existing action types through registered handlers:

- **Email:** configuration includes recipient, subject, and body. Reuse existing email infrastructure where appropriate, without coupling workflow email delivery to OTP-specific logic.
- **API Request:** configuration includes URL, method, headers, and body. Restrict protocols to HTTP and HTTPS and apply strict SSRF protections, including blocking localhost, private, and link-local addresses.
- **Delay:** configuration includes duration and unit. Delay is awaited synchronously and subject to a strict maximum duration; it does not use a background scheduler.

Condition evaluation supports the existing `equals`, `notEquals`, `contains`, `greaterThan`, `lessThan`, and `exists` operators. Evaluation handles appropriate value types and resolves field paths against the shared execution context.

### Manual execution API

`POST /api/workflows/:id/execute` starts a manual execution. It uses existing JWT cookie authentication, validates optional JSON input, verifies workflow ownership, creates an execution record, invokes the generic execution engine, persists results and errors, and returns the final execution summary.

### Webhook integration

- `POST /api/webhooks/:workflowId` accepts JSON webhook requests. Authenticate exclusively with `Authorization: Bearer <credential>`; never put the credential in the URL or query string. Tokens are cryptographically random opaque values; only SHA-256 token hashes are stored.
- Hash the supplied credential and compare it with the workflow hash using constant-time comparison. Accept only workflows that are active and whose stored token hash matches; return the same `404 WEBHOOK_NOT_FOUND` response for missing/malformed credentials, mismatches, and unknown or inactive workflows.
- Require a valid webhook trigger graph and an object JSON payload, limited to 1 MB. Pass the JSON object as `trigger.payload` to the same execution service used for manual runs; do not create an alternate execution path.
- Apply a per-IP rate limit before authentication and execution; the initial in-memory limiter allows 60 requests per 15 minutes in production. Use a shared limiter store for multiple server instances.
- Return `200` with the persisted execution summary for both `Success` and `Failed` outcomes. Invalid JSON returns `400`, unsupported content type `415`, oversized input `413`, invalid webhook configuration `400`, and unexpected errors `500`.
- Never log the `Authorization` header. Serve webhook requests over HTTPS in production.
- Deactivation and revocation prevent new webhook runs; they do not cancel runs already accepted.
- The receiver executes synchronously and shares `WORKFLOW_EXECUTION_TIMEOUT_MS` (default 30 seconds) with manual runs.
- Authenticated workflow owners can create or regenerate a webhook with `POST /api/workflows/:id/webhook` and revoke it with `DELETE /api/workflows/:id/webhook`.
- Regeneration invalidates the previous token. The raw credential is returned only in the create/regenerate response and is never included in ordinary workflow responses.
- `PATCH /api/workflows/:id/activation` accepts `{ "active": true }` or `{ "active": false }`. Workflows are inactive by default, activation requires a configured webhook credential, and revocation deactivates the workflow.
- Subsequent retrieval responses must not expose sensitive secrets.
- HMAC signature verification is deferred.

### Execution history and snapshots

- Store each run in a separate Mongoose `Execution` model with workflow and owner references, trigger type, execution status, input, result, error details, node-level logs and outputs, start and completion timestamps, duration, and a workflow graph snapshot.
- Snapshot the relevant nodes, edges, and configurations when execution begins. History must remain understandable after the workflow is edited or deleted.
- Execution history survives workflow deletion. Use owner-scoped indexes and paginated listing, and enforce ownership for every authenticated history endpoint.
- Redact sensitive values and bound stored payloads and outputs. Record failed-node details and skipped-node status in the execution logs.

### Execution and webhook API endpoints

The implemented workflow endpoints and planned history endpoints are:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/workflows/:id/execute` | Start a manual execution |
| `POST` | `/api/webhooks/:workflowId` | Synchronously execute an active webhook workflow using an Authorization bearer credential |
| `POST` | `/api/workflows/:id/webhook` | Create or regenerate a webhook |
| `DELETE` | `/api/workflows/:id/webhook` | Revoke a webhook |
| `GET` | `/api/workflows/:id/executions` | List a workflow's executions with pagination |
| `GET` | `/api/executions/:executionId` | Retrieve execution details |
| `GET` | `/api/executions/:executionId/logs` | Retrieve node-level execution logs |

All authenticated endpoints enforce workflow or execution ownership. The webhook endpoint authenticates using its opaque bearer token and does not disclose workflow ownership.

Before production deployment, explicitly ensure the unique sparse `webhookTokenHash` index exists. Check for duplicate hashes and conflicting explicit null values before creating the index.

### Frontend

- Preserve the existing React Flow editor and frontend/backend separation.
- Continue using Tailwind CSS utility classes for frontend styling.
- Add manual execution controls, webhook configuration and management UI, and execution history and detail views.

## Day 4 scope — Scheduling workflows

Day 4 adds database-backed scheduling for workflows that contain a valid Schedule trigger. This is a documented architecture milestone; implementation starts only after this design is approved.

### Scheduling decisions

- Scheduled executions reuse `executeWorkflow()` and its existing graph traversal, action-handler registry, execution timeout, storage limits, redaction, snapshot, and node-log behavior.
- Scheduling supports one-time, fixed interval, daily, weekly, and monthly recurrence. Arbitrary cron expressions are deferred.
- Custom interval recurrence accepts integer minutes greater than or equal to 15.
- A workflow may have multiple independent schedules. A schedule has its own identity, status, recurrence configuration, and execution history.
- `Workflow.active` remains the existing webhook activation state. It does not activate, pause, or deactivate schedules. Webhook credential and activation behavior remain independent of schedule behavior.
- Schedule execution timestamps are stored in UTC. Schedule display and calendar recurrence use the IANA timezone stored on the schedule.
- The initial overlap policy skips an occurrence when the same schedule already has a running execution.
- The initial release prefers one execution attempt per stable scheduled occurrence. It does not promise exactly-once external side effects.

### User timezone

The existing `User` model gains a proposed `timezone` preference containing a valid IANA timezone identifier, with `UTC` as the default.

The schedule model stores an independent `timezone` copy when the schedule is created. Updating a user's profile timezone does not rewrite existing schedule timezone values or silently move existing schedules. Editing a schedule may explicitly change its stored timezone and must explicitly recompute `nextRunAt`.

Verified UTC values such as `nextRunAt`, `scheduledFor`, `startedAt`, `completedAt`, and `lastRunAt` are used for database ordering and scheduling. Calendar recurrence components use the schedule's IANA timezone.

### Schedule schema

The proposed dedicated `Schedule` Mongoose model is:

```js
{
  workflowId: ObjectId,
  ownerId: ObjectId,
  name: String,
  status: "active" | "paused" | "completed" | "cancelled",
  type: "oneTime" | "interval" | "daily" | "weekly" | "monthly",
  timezone: String,
  oneTimeAt: Date,
  intervalMinutes: Number,
  localTime: { hour: Number, minute: Number },
  weekdays: [Number],
  dayOfMonth: Number,
  nextRunAt: Date,
  lastRunAt: Date,
  version: Number,
  overlapPolicy: "skip",
  missedPolicy: "skip",
  runningOccurrenceId: ObjectId,
  claimedBy: String,
  claimToken: String,
  claimedAt: Date,
  leaseExpiresAt: Date,
  timestamps: true
}
```

No unique `{ ownerId, workflowId }` index is allowed: schedules are independent one-to-many records owned by a workflow.

Recommended Schedule indexes are:

- `{ status: 1, nextRunAt: 1, leaseExpiresAt: 1 }`
- `{ ownerId: 1, status: 1, nextRunAt: 1 }`
- `{ workflowId: 1, status: 1 }`
- `{ claimedBy: 1, leaseExpiresAt: 1 }`

Schedule status is independent of `Workflow.active`.

### Recurrence rules

- **One-time:** execute once at `oneTimeAt`, then set status to `completed`.
- **Interval:** execute every integer number of minutes where `intervalMinutes >= 15`, measured in elapsed UTC time. DST does not alter interval elapsed time.
- **Daily:** execute at the selected local wall-clock time every day.
- **Weekly:** execute at the selected local wall-clock time on the selected weekdays.
- **Monthly:** execute at the selected local wall-clock time on `dayOfMonth`. Invalid calendar dates are skipped for that month.
- **DST nonexistent local time:** skip the occurrence.
- **Ambiguous DST local time:** execute once at the earlier UTC occurrence.
- **Missed occurrences:** the initial policy is `skip`, not catch-up. A missed due occurrence is advanced to the next valid future occurrence.

The initial implementation does not parse or store arbitrary cron expressions.

### Execution and occurrence identity

The existing `Execution` collection remains the scheduled execution history collection. The proposed additions are:

```js
triggerType: "schedule",
scheduleId: ObjectId,
occurrenceId: ObjectId,
scheduledFor: Date,
scheduleTimezone: String,
scheduleVersion: Number,
status: "Running" | "Success" | "Failed" | "Uncertain",
```

`triggerType` must become `"schedule"`-aware, and `createExecutionContext()` must accept `"schedule"` so scheduled runs use the existing engine unchanged.
The existing `Uncertain` execution outcome is added only for schedule recovery: it means the process/lease expired and terminal success could not be confirmed. It must not be used by manual or webhook execution.
The scheduled execution indexes must include a unique partial index on `occurrenceId` so one Execution is created for one ScheduledOccurrence.

The recommended stable identity is a dedicated `ScheduledOccurrence` collection or embedded occurrence ledger, with a unique key:

```text
uniqueKey = scheduleId + ":" + scheduledFor.toISOString()
```

A unique database index on `{ scheduleId: 1, intendedAt: 1 }` or `{ uniqueKey: 1 }` is required. No occurrence may execute without first creating or finding that occurrence. It records at least:

- `scheduleId`
- `ownerId`
- `workflowId`
- `intendedAt`
- `uniqueKey`
- `scheduleVersion`
- `status: "pending" | "claimed" | "running" | "completed" | "failed" | "uncertain" | "skipped"`
- `executionId`
- `claimToken`
- `leaseExpiresAt`

This gives every scheduled occurrence an identity independent of scheduler instance, process restart, or execution retry.

### MongoDB transaction assumptions

The repository does not contain a deployment manifest or topology setting that proves whether MongoDB is deployed as a replica set or Atlas cluster, and read-only review must not access a database. Standalone MongoDB deployments do not support the transactions assumed by the transaction plan. Therefore transaction support is an unresolved deployment prerequisite, not an assumption.

The implementation may use transactions only after verifying the deployment runs a supported replica-set or sharded-cluster topology. Under that verified condition, one transaction may atomically:

1. claim a due schedule,
2. create or find the `ScheduledOccurrence`,
3. create the `Execution` in `Running` state,
4. advance or recompute `nextRunAt`,
5. fence stale schedule edits.

If transactions are unavailable, the initial safe alternative is:

1. atomically claim and fence the schedule,
2. atomically insert/find the unique `ScheduledOccurrence`,
3. duplicate claims stop at the occurrence unique key,
4. atomically find/create the `Execution` using `occurrenceId`,
5. advance `nextRunAt` only through a matching schedule version and claim token.

There is a deliberately recorded uncertain state where separate operations may crash between claim, occurrence creation, Execution creation, and completion. The implementation must not assume exactly-once external side effects.

### Atomic claiming and leases

The scheduler poll interval, lease duration, lease renewal interval, and batch size are configurable server settings. The lease duration must exceed the maximum expected database and execution-start delay and must always be renewed while execution is active. A fixed 90–120 second lease with no renewal is not acceptable.

Every claim uses a cryptographically random, unique claim/fencing token. The claim update atomically verifies:

- schedule status is `active`,
- `nextRunAt <= now`,
- `runningOccurrenceId` is empty for the overlap policy,
- the prior lease is absent or expired.

A successful claim sets `claimedBy`, `claimToken`, `claimedAt`, and `leaseExpiresAt`.

Before schedule advancement or execution outcome persistence, workers verify the schedule version and claim token. A stale worker may return but may not:

- clear `runningOccurrenceId`,
- advance `nextRunAt`,
- complete or reclassify another claim,
- update an occurrence created under a new schedule configuration.

Schedule edits increment `version` and invalidate any existing lease. An old claimed occurrence cannot overwrite the edited schedule's next-run state. The snapshot is allowed to finish for history, but no old worker may advance the new schedule.

### Lease renewal and recovery

- Lease renewal occurs continuously at the configured renewal interval.
- Renewal is atomic and compares `scheduleId`, `claimToken`, `claimedBy`, and expected `scheduleVersion`.
- If renewal succeeds, the worker may continue and update the active execution.
- If renewal fails or the lease expires, the worker becomes stale and must stop schedule state updates.
- An active execution that lost its lease is represented as `uncertain` or `Failed` in the execution record and occurrence ledger; it is not blindly re-executed.
- On restart, the scheduler rescans due schedules and expired or orphaned occurrences.
- An occurrence in `claimed` or `running` with an expired lease is recovered based on its Execution state:
  - no Execution: the occurrence may become `claimed` or `uncertain`, and recovery creates at most one attempt;
  - `Running` after a process crash: mark it `uncertain` if completion cannot be confirmed, not `pending`;
  - terminal `Success` or `Failed`: preserve that outcome and advance no schedule from stale workers.

This initial design records one execution attempt per occurrence. If an outcome becomes uncertain after a crash, operators may inspect it and explicitly choose a manual retry. Automatic blind retry is prohibited because external actions may already have completed.

### Overlapping executions

The schedule has an atomic `runningOccurrenceId` field. A claim cannot succeed while it names a running occurrence. Under the initial skip policy:

1. the scheduler sees an overlapping due occurrence,
2. it creates or finds the stable occurrence identity,
3. it records the occurrence status as `skipped`,
4. it does not create an Execution,
5. it advances to the next valid occurrence.

No in-memory lock is used for overlap protection. If `runningOccurrenceId` is stale after a crash, recovery clears it only when an atomic token/version check proves its Execution is terminal or uncertain and no valid active lease remains.

### Schedule lifecycle

- **Creation:** validate workflow ownership, graph, recurrence, timezone, and first `nextRunAt`; status may start `active` or `paused` according to API semantics.
- **Editing:** increment `schedule.version`, recompute `nextRunAt`, invalidate the active lease, and require explicit timezone changes. An already started execution retains its existing snapshot.
- **Deletion:** set status `cancelled` and stop new claims atomically. Already created/running executions continue and their snapshot remains in Execution history.
- **Pause:** set status `paused` and stop new claims. Do not cancel running executions.
- **Resume:** set status `active` and recompute `nextRunAt` according to the missed-occurrence skip policy.
- **Workflow deletion:** cancel associated schedules. Existing Execution records survive through their snapshots and owner references.
- **Workflow deactivation:** does not stop schedules or change schedule status because `Workflow.active` is webhook-only.
- **Workflow graph edit:** future schedule claims validate the current graph before execution. An active occurrence snapshots the graph when execution begins, so later edits do not alter that run.
- **Server shutdown:** stop accepting new claims, stop renewals, and wait a bounded grace period for active executions to reach a terminal state or lose their lease. On restart, leases and orphaned occurrences are recovered.

### Schedule APIs

The proposed owner-authenticated endpoints are:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/workflows/:id/schedules` | List workflow schedules |
| `POST` | `/api/workflows/:id/schedules` | Create a schedule |
| `GET` | `/api/workflows/:id/schedules/:scheduleId` | Retrieve a schedule |
| `PATCH` | `/api/workflows/:id/schedules/:scheduleId` | Edit a schedule |
| `POST` | `/api/workflows/:id/schedules/:scheduleId/pause` | Pause a schedule |
| `POST` | `/api/workflows/:id/schedules/:scheduleId/resume` | Resume a schedule |
| `DELETE` | `/api/workflows/:id/schedules/:scheduleId` | Cancel a schedule |

Each endpoint validates workflow and schedule ownership. Missing or unauthorized schedules return the same non-disclosing 404 pattern. Zod validates recurrence combinations, integer intervals, IANA timezone names, local times, weekday numbers, and monthly day numbers.

### Scheduling frontend

Schedule controls belong in the existing NodeConfigurationPanel Trigger configuration and should be backed by workflow schedule API wrappers. The dashboard should show schedule status and next-run time. The existing editor execution dialog remains the execution feedback surface, and it should display scheduled Execution results, including `scheduledFor`, `scheduleId`, and uncertain outcome if the UI later exposes it.

### Remaining unresolved decisions

- Whether production MongoDB is replica-set or sharded-cluster topology remains to be verified before transactions are enabled.
- Initial poll, lease, renewal, and batch-size defaults remain implementation parameters.
- The exact account-settings UI for a user timezone preference is not yet selected beyond IANA validation and profile persistence.
- Operator/manual retry UI for `Uncertain` occurrences remains future scope; the initial release records uncertainty but does not automatically retry it.
