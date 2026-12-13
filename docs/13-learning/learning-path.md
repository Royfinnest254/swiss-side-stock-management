# Learn software development through Swiss Side

This path uses real files in this repository. Read the linked documentation first, then follow code in the suggested order. Exercises are for a local/dev copy only.

## Before beginning

- Read the [plain-language guide](../guide.md), [repository map](../03-codebase-reference/repository-map.md), and [local setup](../development.md).
- Use Node.js 22 and a disposable development database. Do not use production credentials or records.
- A **request** is a message from a browser to the server. A **response** is what the server sends back. An **API endpoint** is one named server operation, such as `GET /api/dashboard`.

## Progression

| Step | Concept | Project files | Practice and how to check it |
| --- | --- | --- | --- |
| 1 | Repository and runtime | `README.md`, `frontend/package.json`, `backend/package.json` | Point out which package starts the browser and which starts the server. Explain one difference between them. |
| 2 | HTML, React and JSX | `frontend/src/main.jsx`, `frontend/src/App.jsx` | Find the JSX that renders the dashboard route. Explain what `<Dashboard />` represents. |
| 3 | Components and props | `frontend/src/components/Layout.jsx`, `Sidebar.jsx` | Trace `sidebarOpen` from its state declaration into the child component. Explain which file owns the state. |
| 4 | State and effects | `frontend/src/pages/Dashboard.jsx` | Trace `inventoryQuery` from the input to the search request. Identify where loading/error/results state changes. |
| 5 | Browser-to-server API call | `frontend/src/lib/api.js`, `backend/app.js`, `backend/src/routes/dashboard.js` | Follow a Dashboard search from Axios through the Express route to the response. Draw the path in your own words. |
| 6 | SQL and data | `backend/src/routes/dashboard.js`, `backend/src/db.js` | Locate the inventory-search query. Explain the `UNION ALL`, `LIKE`, and `LIMIT 50` in plain language. |
| 7 | Authentication | `frontend/src/App.jsx`, `backend/src/middleware/auth.js`, `backend/src/routes/auth.js` | Identify where the browser sends the token and where the server checks it. Do not print or share a real token. |
| 8 | Business rule | `backend/src/routes/reports.js`, `frontend/src/components/InventoryBehaviorFields.jsx` | Trace how reorder minimum/target settings control eligibility for the generated reorder draft. Verify the actual current condition before proposing a change. |
| 9 | PDF and email | `backend/src/services/reportPdf.js`, `backend/src/services/email.js`, `backend/src/routes/reports.js` | Mark the trigger, data query, PDF buffer creation, and SMTP submission for one statement flow. Distinguish “submitted to SMTP” from “arrived in inbox.” |
| 10 | Error handling | `frontend/src/lib/api.js`, `backend/app.js`, a route's `catch` block | Find how an API error is returned, surfaced in the browser, and logged. Identify what information is intentionally hidden from the user. |
| 11 | Database migrations | `backend/src/db-migrations.js`, `docs/05-data-and-database/database-architecture.md` | Explain why starting the server can change the database. Never run migration learning exercises on production. |
| 12 | Deployment | `.github/workflows/deploy.yml`, `docs/architecture.md` | Explain how a frontend build becomes files under `backend/public` and how those files reach hosting. Identify the GitHub secrets by name only. |
| 13 | Safe change planning | A small page and its API route | Before changing code, list affected page, endpoint, table, report, and docs. Then ask a reviewer to challenge the list. |

## Suggested first small exercises

1. Change a local copy of a label in one UI component, run the frontend lint/build commands, and identify the exact changed screen.
2. Add a short explanatory comment in a local branch for one confusing SQL condition; ask someone to verify it matches the query.
3. Trace one stock restock from a modal submit handler to its backend route, transaction insert, and returned response.
4. Find a module's report query and compare which inventory table columns are selected with the page's item form.

Do not perform exercises that alter database structure or delete data without a disposable database and reviewed recovery plan.

## How to confirm understanding

You understand a flow when you can explain it without copying code: what starts it, what data enters, which checks run, where the data goes, what the user sees on success, what happens on failure, and which other features depend on it.\n