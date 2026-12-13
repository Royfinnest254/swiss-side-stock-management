# Authentication and account lifecycle

## 1. Overview

Authentication is the process of confirming who a user is. Authorization is the separate check for what that user may do. The app uses email/password sign-in, a signed JWT bearer token for later API requests, and an `admin` or `staff` role for selected controls.

## 2. Business purpose

Staff need personal accounts for inventory actions, and administrators need to invite users and manage access. Users can reset or change their password and update profile information.

## 3. Technical location

- API: `backend/src/routes/auth.js`, `backend/src/routes/users.js`
- Shared checks: `backend/src/middleware/auth.js`
- Browser route gates: `frontend/src/App.jsx`
- Sign-in UI: `frontend/src/pages/Login.jsx`
- Initial-admin UI: `frontend/src/pages/Initialize.jsx`
- Account settings: `frontend/src/pages/Settings.jsx`
- Browser token storage/API header: `frontend/src/lib/api.js`
- Email templates and SMTP: `backend/src/services/email.js`
- User data: MySQL `users` table

## 4. Internal architecture

`auth.js` contains both public routes (initialization, login, password recovery, invitation acceptance) and routes guarded with `requireAuth`. `users.js` applies `router.use(requireAuth, requireAdmin)`, so its directory operations require an authenticated administrator. The browser uses `ProtectedRoute` for presentation/navigation, but the backend middleware is the API permission authority.

## 5. Main flows

### First administrator

1. Frontend checks `/api/auth/is-empty`.
2. If no user row exists, the initialization screen can submit first/last name, email, and password to `/api/auth/initialize`.
3. The route rechecks that the users table is empty, hashes the password with bcryptjs, and inserts the first user with role `admin`.
4. It returns a success message; the person must then sign in.

The route's protection is based on whether the users table contains any row, rather than an authentication token. Its exposure and initialization race behavior should be part of a focused security review.

### Sign in and later requests

1. `/api/auth/login` normalizes the email and checks the user's active/lock state.
2. It compares the supplied password to the bcrypt hash.
3. Failed attempts increment a database counter. At five failed attempts, a 15-minute lock timestamp is written. The route also has an IP-based rate limit of 10 requests per 15 minutes.
4. Success clears the lock counters and signs a JWT containing user id, email, role, and issuer.
5. `Login.jsx` stores the returned session token and selected user details in browser local storage.
6. Axios attaches the token as `Authorization: Bearer ...` for API requests.
7. Protected routers use `requireAuth`, which verifies the token/issuer, loads the user from a short-lived cache or MySQL, and rejects inactive/missing users.
8. `requireAdmin`/`requireStaff` check role where route code applies them.

Login currently signs tokens with an explicit eight-hour expiry. `app.js` also sets `JWT_EXPIRES_IN`, but this login call does not read that variable.

### Password reset

1. A user submits an email to `/api/auth/request-reset`.
2. The route is rate limited, returns a generic response for unknown accounts, and adds a 60-second per-account resend delay.
3. For a known user, it creates a random token and a 30-minute expiry, saves both in MySQL, and asks `sendMagicLink()` to send a URL.
4. The public GET validates the token and shows a reset form; the POST verifies matching passwords and expiry, hashes the new password, and clears reset state.
5. A password-change notice is submitted asynchronously.

### Invitation

1. An administrator calls `/api/users/invite`; `users.js` creates a pending inactive staff row with a random invitation token and 24-hour expiry.
2. `sendInvitation()` submits the email.
3. `/api/auth/accept-invite` validates the token and inactive pending account, sets display name/password, activates the account, and clears invite values.
4. A welcome email is attempted asynchronously.

### Profile and profile photo

Profile fields are updated by authenticated `/api/auth/me` routes. Avatar uploads use Multer disk storage under `backend/public/uploads/avatars`, with a 2 MB size limit and MIME allowlist for JPEG, PNG, and WebP. The database stores a web path; removing a photo clears that path and attempts to delete the file after checking that its resolved path remains inside the avatar directory.

## 6. Data flow

```mermaid
sequenceDiagram
    actor User
    participant Browser as Login.jsx / Axios
    participant Auth as auth.js
    participant DB as MySQL users
    participant Guard as requireAuth middleware
    User->>Browser: Email and password
    Browser->>Auth: POST /api/auth/login
    Auth->>DB: Find user and read hash/status
    Auth-->>Browser: Signed JWT and user summary
    Browser->>Browser: Save token in localStorage
    Browser->>Guard: Later API request with bearer token
    Guard->>DB: Load user on cache miss
    Guard-->>Browser: Continue or return 401/403
```

## 7. Security and account rules

- Passwords are hashed using bcryptjs with cost factor 10.
- Reset/invitation tokens are random 32-byte values rendered as hex and stored with expiration timestamps.
- Login and reset routes have rate limits; failed login counters add an account lock.
- Admin user directory routes apply both authentication and admin checks at router level.
- Admin-only UI checks in the browser are a convenience. The API must also enforce the permission.
- The JWT token is stored in local storage and can be read by same-origin JavaScript.
- `requireAuth` also accepts a token in the query string if no bearer header exists; this deserves security review because URLs can be logged or retained.
- The logout API clears the current process's user cache, while the browser removes its local token. There is no obvious JWT denylist in this source, so a copied token may remain usable until expiry unless another check invalidates it.
- Password changes clear the user cache but do not appear to rotate all active JWT tokens.
- Password values are sliced to 100 characters in some flows; document and UX should agree on the effective password length.
- Invitation failure paths log/return SMTP error details in `users.js`; ensure errors do not disclose secrets or account-provider internals.
- `/api/auth/clear-demo-data` is destructive. It truncates a list of configured tables after an admin role check. Its current table list does not include every newer table family; the meaning of “demo data” and intended production availability require owner confirmation.

See [security observations](../09-security/security-observations.md) for the credential and SMTP findings.

## 8. Errors and recovery

- Missing/invalid credentials return client errors; missing, invalid, or expired session tokens return 401.
- Inactive accounts are rejected.
- Reset requests deliberately return a generic message to reduce account discovery.
- Email reset failure is logged while the generic reset response is preserved; the user may not receive a link.
- Invite email failure attempts to remove the pending user row, then returns an error.
- Avatar file validation errors may reach the global error handler; exact browser response handling needs route-level verification.
- The API response interceptor clears local session fields and redirects to login on 401.

## 9. Testing guidance

No dedicated auth test runner is declared. Use a development database and test mail account. Verify first-admin initialization only on an empty disposable schema; valid/invalid sign-in; lock/rate limits; reset expiry and single-use behavior; invite expiry and acceptance; staff/admin API access; profile upload/remove; deactivation; and logout behavior. Do not run initialization, clear-demo-data, or migration flows against production for testing.

These checks are recommendations and were not executed for this documentation change.

## 10. Beginner explanation

When someone signs in, the server checks their password and gives the browser a signed pass. The browser sends that pass with later requests. The server checks the pass and the user's current account before returning protected information. An administrator's role is checked separately for management actions.

## 11. Cross-module relationships

Inventory and operational APIs rely on `requireAuth` to establish `req.user`, and use the user id/name to record stock movements and request approvals. User management uses the email service for invitations. Reports use the signed-in display name as the requester label. Settings changes affect the same `users` row used by the auth middleware.

## 12. Known limitations and work outstanding

- No automated auth tests are declared in package scripts.
- Original rationale for JWT/local-storage sessions is not recoverable from the checked-in implementation.
- Token revocation, multi-process cache invalidation, query-token usage, and password change invalidation need focused review.
- Account initialization race behavior and reset-token storage/consumption need deeper security analysis.
- Profile upload content-signature validation and SMTP error disclosure deserve review.
- The exact meaning and permitted use of the destructive clear-demo-data endpoint need owner confirmation.\n