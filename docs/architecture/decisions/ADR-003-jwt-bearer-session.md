# ADR-003: JWT bearer session

- **Status:** Current behavior documented; original decision rationale not established.
- **Decision date:** Unknown. Reconstructed from the current source tree, not a historical meeting record.
- **Evidence:** `backend/src/routes/auth.js`, `backend/src/middleware/auth.js`, `frontend/src/lib/api.js`, `frontend/src/App.jsx`.

## Decision

After sign-in, the API issues a signed JSON Web Token. The frontend stores the session token in browser local storage and Axios attaches it as an `Authorization: Bearer` header. Protected API routers verify the token and reload/cache the user's current database record.

## Context

The browser and API communicate through HTTP requests, and the server needs to identify the signed-in user on later requests.

## Reasoning and alternatives

The active mechanism is verified in code. The historical reason for choosing bearer tokens stored in local storage rather than another session mechanism is not established. This record does not describe that choice as a security recommendation.

## Consequences

- API requests can authenticate without a server-side session cookie.
- A token is available to JavaScript in the browser; cross-site scripting protections therefore matter.
- The frontend clears several local storage keys when the API returns 401.
- The backend checks issuer, expiry/signature, account existence, and active status. A short user cache can delay recognition of some database changes.
- Role enforcement is split between route middleware and frontend route presentation; the frontend is not the authority for API permissions.

## Dependencies and modification risks

Changing token format, issuer, storage key, or request header requires coordinated updates to login, Axios, middleware, and every protected route. Review password reset, invitation, logout, and account deactivation flows as well.\n