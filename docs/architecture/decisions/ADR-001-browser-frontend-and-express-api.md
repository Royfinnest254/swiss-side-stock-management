# ADR-001: Browser frontend and Express API

- **Status:** Current architecture documented; original decision rationale not established.
- **Decision date:** Unknown. Reconstructed from the current source tree, not a historical meeting record.
- **Evidence:** `frontend/package.json`, `frontend/src/main.jsx`, `frontend/src/App.jsx`, `frontend/src/lib/api.js`, `backend/app.js`, `backend/package.json`, `.github/workflows/deploy.yml`.

## Decision

The repository contains a React single-page browser application and a separate Node.js/Express API. The browser calls relative `/api` URLs. The production workflow builds the browser app and copies the generated files into `backend/public`, where Express serves them alongside API routes.

## Context

The deployed system needs both an interactive staff interface and server-side operations that use MySQL, send email, and generate PDFs. Source and package manifests separate those responsibilities into `frontend/` and `backend/`.

## Reasoning and alternatives

The implementation and deployment arrangement are verified. The original reasons for choosing React/Vite, Express, or a same-origin deployment are not established by the current source evidence. No alternative architecture is claimed as historically considered.

## Consequences

- Frontend developers can work with Vite independently from the Express server.
- Deployment must build the frontend before it can update the static site served by Express.
- The browser API base path is relative (`/api`), so local development and production routing must send those requests to the intended backend.
- Frontend and backend package/dependency updates are separate.

## Dependencies and modification risks

Changing the API base URL, route mounts, build output location, or deploy workflow can break all browser data requests or serve stale/missing UI files. Review `frontend/src/lib/api.js`, `backend/app.js`, and the workflow together when changing this boundary.\n