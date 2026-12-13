# Deployment and operations

## Current deployment flow

The checked-in workflow is `.github/workflows/deploy.yml`:

1. A push to `main` triggers GitHub Actions.
2. The workflow checks out the repository and selects Node.js 22.
3. It runs `npm ci` and `npm run build` in `frontend/`.
4. It deletes the contents of `backend/public/` and copies `frontend/dist/` there.
5. It writes a timestamp into `backend/tmp/restart.txt` as a Passenger restart marker.
6. It transfers the `backend/` directory with `SamKirkland/FTP-Deploy-Action` to the configured server directory using port 21 and `security: loose`.

The workflow needs GitHub secrets named `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD`, and `FTP_TARGET_DIR`. Secret values must stay in GitHub's secret store; do not print them in Actions logs or write them to docs.

```mermaid
flowchart TD
    Merge[Change reaches main] --> CI[GitHub Actions]
    CI --> Build[Build frontend with Node 22]
    Build --> Copy[Replace backend/public with build output]
    Copy --> Restart[Write Passenger restart marker]
    Restart --> Transfer[FTP transfer backend folder]
    Transfer --> Host[cPanel / Passenger hosting]
```

## What the workflow does not prove

- It does not verify that the remote app restarted successfully. A `restart.txt` write is a trigger/marker, not proof of Passenger activation.
- It does not check live routes, database connectivity, SMTP delivery, or report/PDF behavior after deploy.
- It does not install backend npm dependencies in the workflow. How dependencies are provisioned on the host is external and remains unverified.
- No rollback/release approval step is visible in this workflow.
- Port 21 and `security: loose` are current implementation details and deserve a transport-security review with the hosting provider; do not assume they guarantee secure file transfer.
- The active production host's Node/Passenger settings, FTP target and environment values are outside this checkout.

## Environment variables

The values below are names only. Use the checked-in example files for placeholders and configure real values privately on the host.

| Variable | Required by app startup? | Use |
| --- | --- | --- |
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Yes | MySQL connection pool. |
| `JWT_SECRET` | Yes; startup requires at least 32 characters | Signs and verifies session tokens. |
| `PORT` | No; defaults to 3000 | Express listener. |
| `JWT_EXPIRES_IN` | Set to `8h` by startup when absent; login route currently signs its own 8h duration | Intended token lifetime setting; confirm current usage before relying on changes. |
| `ALLOWED_ORIGIN` | No | Comma-separated origins for CORS. |
| `APP_URL` | No; code has a site URL fallback | Base URL in invitation/reset links. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Needed for SMTP operations | Nodemailer transport. |

The root and backend `.env.example` files do not have identical defaults/names; compare them before onboarding a developer. Never commit a real `.env` file.

## Database backup and restore

`backend/scripts/backup.sh` uses `mysqldump`, compresses the output, and deletes matching backups older than 30 days. It includes hard-coded fallback DB credentials in the checked-in source; treat the credential as exposed and rotate it before further use. Do not run the script until the credential defaults are removed in a separately reviewed code change.

The script does not document or implement a restore procedure, encryption, off-site storage, backup verification, or a tested recovery exercise. Those are operational gaps, not promises supplied by the backup command. The repo has no verified production restore process.

## Safe production change procedure

1. Review the diff and identify affected routes, tables, reports, email, and deployment behavior.
2. Use a development/staging database and check current migration SQL before startup.
3. Confirm backup recency and that a restore procedure is available before any schema/data change.
4. Merge only an approved PR to `main`; that branch triggers deployment.
5. Watch GitHub Actions result and hosting logs. A green FTP workflow does not prove the app restarted or every DB request works.
6. Verify one signed-in dashboard flow and any changed operation on the live service without exposing private data.
7. Record release/rollback observations in the changelog and incident notes.

## Logging and incident response gaps

The app logs to standard output/error. This repository does not define a centralized monitoring or alerting service, retention period, log access procedure, production health check, or incident escalation contact. Confirm those with the service owner/host before relying on the system for incident response.\n