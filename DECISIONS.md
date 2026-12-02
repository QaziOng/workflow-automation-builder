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

## Day 3 scope — Authentication security and account verification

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
