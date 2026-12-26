# Technology stack inventory

This page records technologies confirmed from package manifests, source files, and the deployment workflow. It does not claim every declared dependency is used or that every transitive dependency is important.

## Languages and file formats

| Language/format | Where it appears | Purpose |
| --- | --- | --- |
| JavaScript | `frontend/src/`, `backend/` | Browser interaction and server-side application logic. The frontend uses ES modules; the backend package is CommonJS. |
| JSX | `frontend/src/**/*.jsx` | React screen and component markup written inside JavaScript modules. |
| SQL | Query strings in `backend/src/` and migration scripts | Reads and changes MySQL records and schema. There is no complete initial schema file. |
| CSS | `frontend/src/index.css`, Tailwind-generated styles | Visual appearance and shared styles. |
| HTML | Frontend entry HTML and generated/static page shells | Browser document structure. |
| YAML | `.github/workflows/deploy.yml` | GitHub Actions deployment workflow. |
| JSON | `package.json`, lock files, app data/config | Dependency manifests, resolved dependency versions, and API data. |
| Bash | `backend/scripts/backup.sh` | A MySQL backup helper. It reads credentials from a private cPanel file and writes a compressed backup outside the public web folder. |
| SVG | Favicon and icon files | Vector interface and browser icons. |

There is no TypeScript source in the inspected application tree. The repository does not declare a client-side state-management library such as Redux; individual screens use React state/hooks.

## Runtime and framework versions declared by the repository

| Technology | Declared/current configuration | Confirmed use |
| --- | --- | --- |
| Node.js | Frontend requires `>=22.12.0`; deployment workflow selects Node 22 | Runs Vite builds and the Express API. Backend `package.json` does not declare an `engines` range. |
| React | `^19.2.4` | UI and page components. |
| React DOM | `^19.2.4` | Mounts React in `frontend/src/main.jsx`. |
| Vite | `^8.0.4` | Frontend development server and production build. |
| Express | `4.22.2` | Backend HTTP server and API routing. |
| MySQL | Application expects an existing MySQL database | Persistent data store, accessed with `mysql2`. |

Package manifests show declared ranges/versions, not necessarily the exact production runtime or installed host state. Lock files pin npm dependency resolutions; production environment versions still require confirmation.

## Frontend libraries

| Library | Declared package | Verified role |
| --- | --- | --- |
| React Router | `react-router-dom` `^7.14.1` | Browser URL routing in `App.jsx`. |
| Axios | `^1.15.2` | `/api` requests, bearer-token attachment, response/error handling in `lib/api.js`. |
| Lucide React | `^1.8.0` | Interface icons. |
| React Hot Toast | `^2.6.0` | Success/error toast messages in `main.jsx` and pages. |
| Tailwind CSS | `^3.4.19` | Utility-class styling. |
| Vite React plugin | `@vitejs/plugin-react` `^6.0.1` | JSX/React support in Vite. |
| ESLint | `^9.39.4` plus React hooks/refresh plugins | Static linting through `npm run lint`. |
| PostCSS and Autoprefixer | `^8.5.10`, `^10.5.0` | CSS transformation and browser prefixing in the frontend build. |

## Backend libraries

| Library | Declared package | Verified role |
| --- | --- | --- |
| `mysql2` | `3.11.0` | Promise-based MySQL pool and SQL calls. |
| `bcryptjs` | `3.0.3` | Password hashing/checking in account routes. |
| `jsonwebtoken` | `9.0.3` | Signs/verifies JWT session tokens. |
| `express-rate-limit` | `6.11.2` | Limits repeated requests on selected sensitive endpoints. |
| `multer` | `1.4.5-lts.1` | Multipart profile-photo upload handling. |
| `node-cache` | `5.1.2` | Short-lived user lookup cache in auth middleware. |
| `pdfkit` | `^0.18.0` | Generates report PDF buffers in `services/reportPdf.js`. |
| `nodemailer` | `9.0.1` | Sends email through SMTP in `services/email.js`. |
| `dotenv` | `16.4.5` | Loads backend `.env` values. |
| `cors` | `2.8.5` | Applies configured browser-origin restrictions. |
| `compression` | `1.8.1` | Optional Express response compression; startup tolerates it being unavailable. |

## Build, test, and deployment commands found

| Working directory | Command | What it does |
| --- | --- | --- |
| `frontend/` | `npm run dev` | Starts Vite for local browser development. |
| `frontend/` | `npm run build` | Creates optimized frontend output under `frontend/dist`. |
| `frontend/` | `npm run lint` | Runs ESLint. |
| `frontend/` | `npm run preview` | Serves the built frontend locally for preview. |
| `backend/` | `npm run dev` | Starts Node watch mode on `app.js`. |
| `backend/` | `npm start` | Starts the Express app. |
| `backend/` | `npm run migrate` | Runs `scripts/migrate.js`; this is a CSV data import script, not the startup schema migration module. |
| `backend/` | `node scripts/database_integrity_test.js` | Runs database integrity checks against configured DB; requires careful environment selection. |

No dedicated frontend test script or backend test runner is declared in the package manifests. This is a discovery fact, not a claim that no external/manual test process exists.\n
