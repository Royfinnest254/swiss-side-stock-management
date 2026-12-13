# Swiss Side technical glossary

| Term | Plain-language meaning | Example in this project |
| --- | --- | --- |
| API | A set of operations that lets the browser and server communicate. | `/api/dashboard/inventory-search`. |
| Endpoint | One address and method for a particular API operation. | `GET /api/reports/summary`. |
| Backend/server | The Node.js program that validates requests, runs business logic and talks to MySQL. | `backend/app.js` and `backend/src/routes/`. |
| Frontend/browser app | The screens and interactions shown to the person using the product. | React pages under `frontend/src/pages/`. |
| Request / response | A request asks the server to do/read something; the response is the result or error. | Axios sends a query and receives JSON or PDF bytes. |
| Route/router | Code that maps an HTTP method and path to a handler. | `backend/src/routes/kitchen.js`. |
| Middleware | Code that runs before or after a route handler to apply common checks or work. | `requireAuth` checks the signed-in user. |
| Authentication | Checking which account a person is using. | JWT verification in `backend/src/middleware/auth.js`. |
| Authorization | Checking whether that account may perform an action. | `requireAdmin` limits selected endpoints. |
| JWT | A signed token containing identity information used on later requests. | Stored as `swiss_side_session` in browser local storage. |
| Role | A user category that grants access to selected functions. | `admin` or `staff`. |
| React component | A reusable UI building block. | `FolderBreadcrumb` or `StockHistoryModal`. |
| JSX | Syntax that lets a JavaScript file describe HTML-like screen elements. | Most files ending in `.jsx`. |
| Props | Values one React component passes to another component. | `Layout` passes sidebar controls to `Sidebar`. |
| State | Data a React component keeps while it is in use; changing it can redraw the screen. | Current inventory search text. |
| Hook | A React function that shares behavior or stateful logic. | `useFolderNavigation`. |
| Promise / async | A way to represent work that finishes later, such as a network or database call. | `await pool.query(...)`. |
| SQL | The language used to query or change relational database records. | Queries in `backend/src/routes/`. |
| MySQL | The relational database that stores the app's structured data. | Connected via the pool in `backend/src/db.js`. |
| Connection pool | A reusable set of database connections that avoids opening one from scratch for each query. | `mysql2/promise` pool. |
| Migration | A controlled database schema/data change. | `runAutoMigrations()` in `db-migrations.js`. |
| Schema | The structure of a database: tables, columns, types, indexes and constraints. | The repo has incremental migrations, not one complete base schema. |
| Foreign key | A database rule that points from a row in one table to a row in another. | `usage_entries.tracker_id` references `usage_trackers.id` in the create-table migration. |
| Transaction (database) | A group of database operations committed together or rolled back together. | The destructive clear-demo-data route opens a transaction. |
| Collation | Database rules for comparing/sorting text, including whether uppercase and lowercase count as equal. | `utf8mb4_general_ci` in inventory search. |
| `UNION ALL` | SQL that appends rows from multiple compatible queries without removing duplicates. | Dashboard combines department inventory rows. |
| `LIKE` | SQL pattern matching, often with `%` for any number of characters. | Search uses `%typed text%`. |
| PDF buffer | A PDF held in memory as bytes before the server sends or attaches it. | `generateActivityPDFBuffer()`. |
| SMTP | A common protocol servers use to submit outgoing email. | Nodemailer transport in `services/email.js`. |
| Changelog | A dated record of what changed and why. | Root `CHANGELOG.md`. |
| ADR | Architecture Decision Record: a note preserving a technical decision and its context. | `docs/architecture/decisions/`. |
| CI / workflow | Automated tasks run by a hosted build system. | GitHub Actions builds and deploys on `main`. |
| Deployment | Putting a code version on a server so users can access it. | Workflow uploads the backend directory to cPanel. |
| Environment variable | A setting provided outside source code, often used for passwords/URLs. | `DB_HOST`, `JWT_SECRET`, `SMTP_HOST`. |
| Generated asset | A build output created from source files. | Hashed files under `backend/public/assets/`. |
| Idempotent | Safe to run more than once without repeating an unwanted effect. | `addColumnIfMissing` aims to avoid re-adding an existing column. |
| Soft delete | Marking a record as deleted instead of immediately removing it. | Some user/item tables have `deleted_at`; coverage varies. |\n