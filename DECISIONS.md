# Backend Architecture Decisions

## Day 1 scope

The backend is a modular monolith using Node.js ES modules, Express, Mongoose, and MongoDB. This keeps the seven-day project straightforward to run and explain while separating routes, controllers, models, validation, configuration, and middleware.

The frontend is unchanged. Workflow execution, node handlers, webhooks, Socket.io, dynamic variables, and credentials are intentionally deferred.

## Persistence

- Users and workflows use separate Mongoose models.
- `ownerId` is the consistent ownership field and references a User.
- Workflow nodes and edges are embedded flexible values so React Flow data can be stored without prematurely fixing node configuration schemas.
- Workflow list and detail queries always scope by the authenticated `ownerId`.
- User emails are trimmed and lowercased before persistence; MongoDB enforces uniqueness.
- `passwordHash` is excluded by default from queries and removed from JSON/object serialization.

## Authentication

- Passwords are hashed with bcryptjs and never stored in plaintext.
- A one-hour JWT is stored in an HTTP-only cookie.
- The cookie uses `SameSite=Lax`; it is marked `Secure` in production.
- Requests with an `Origin` header on state-changing methods are restricted to `CLIENT_ORIGIN`.
- Logout clears the cookie in the browser. It does not revoke a copied JWT before its expiry.
- `JWT_SECRET` is required at startup and must contain at least 32 bytes.
- Registration and login are rate limited.

## API and errors

- Request bodies are validated using Zod.
- API errors use a consistent JSON `error` object.
- Unauthenticated requests receive 401. A workflow not owned by the current user is returned as 404 to avoid disclosing its existence.
- JSON request bodies are limited to 1 MB; Helmet and credentialed CORS are enabled.

## Database and health

- The server connects to MongoDB before it starts accepting HTTP requests.
- Initial database connection failures stop startup with a safe configuration-oriented error.
- The health endpoint pings MongoDB and returns 503 when it is unavailable.

## Not included yet

Workflow editing/activation, execution snapshots, graph traversal, run history, webhooks, real-time events, secret storage, and node-specific behavior will be added in later milestones.
