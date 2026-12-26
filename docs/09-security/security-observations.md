# Security observations from repository review

This is an implementation inventory, not a full penetration test or certification. Findings below are grounded in checked-in source. Severity and production exposure need confirmation by the system owner.

## Historical credential exposure

An earlier revision of `backend/scripts/backup.sh` contained hard-coded fallback database credentials. The current script no longer contains those defaults and reads credentials from the private cPanel `$HOME/.my.cnf` file. Older Git commits may still contain the exposed value.

**Action:** Rotate the affected database password, update the app's `DB_PASSWORD` and the private cPanel credentials file, then check access/logs for unexpected use. Removing the value from the current file does not erase it from Git history. Coordinate any history rewrite separately; rotation is the immediate control.

This repository change does not verify whether the old credential is still valid or whether the old script was used in production.

## Other areas needing focused review

| Observation | Source evidence | Why it matters | Current documentation status |
| --- | --- | --- | --- |
| SMTP TLS certificate validation is disabled | `backend/src/services/email.js` sets `tls.rejectUnauthorized` to `false` | A transport may accept an untrusted certificate; SMTP confidentiality/authentication assumptions need review. | Observed; not changed. |
| JWT can be accepted in a query parameter | `backend/src/middleware/auth.js` reads `req.query.token` when no bearer header exists | URLs can be recorded in browser history, access logs, analytics, or referrer paths. Confirm whether any clients still depend on it before changing. | Observed; not changed. |
| JWT is stored in local storage | `frontend/src/lib/api.js` reads `swiss_side_session` from `localStorage` | Script injection may expose it, so frontend injection defenses and dependency hygiene matter. | Observed; not a recommendation about session strategy. |
| Content Security Policy permits inline scripts and eval | `backend/app.js` sets `script-src` with `'unsafe-inline'` and `'unsafe-eval'` | These allowances weaken CSP protection. Validate whether the app still requires them before tightening. | Observed; not changed. |
| File upload MIME filtering trusts the declared MIME type | `backend/src/routes/auth.js` limits avatar uploads to 2 MB and checks `file.mimetype` | MIME headers can be spoofed; inspect file signatures and static-serving/access expectations in a focused upload review. | Observed; not changed. |
| Detailed report email references an apparently unimported function | `backend/src/routes/reports.js` imports `sendCustomEmail` but calls `sendDetailedReportWithAttachment` | The detailed report branch can throw a `ReferenceError`; confirm and fix in an application-code change with focused validation. | High-confidence source finding; not changed in this docs-only phase. |

## Verified controls observed

- `backend/app.js` checks required DB and JWT variables at boot and requires a JWT secret of at least 32 characters.
- Express sets several security headers and redirects to HTTPS when `NODE_ENV` is production and the request is not secure.
- Most domain routers apply `requireAuth`; user management and recycle-bin routers apply router-level administrator checks. Several sensitive operations also have role checks. A route-by-route authorization matrix remains necessary.
- Passwords are handled through `bcryptjs`; reset/invitation flows use generated tokens and expiry columns in the database.
- Login and selected reset/invitation endpoints have request rate limits.
- The API error handler returns generic 500 text rather than a stack trace to the caller.

## Scope boundary

No live host, GitHub secret store, SMTP account, production database, access log, or real user account was inspected. Do not interpret these observations as evidence that a production system has or has not been compromised.\n
