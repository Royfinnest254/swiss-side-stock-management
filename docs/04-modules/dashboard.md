# Dashboard module

## 1. Overview

The dashboard is the signed-in user's landing page. It combines an inventory search box, headline counts, per-department status cards, recent stock movements, low-stock alerts, pending maintenance, and open requisitions.

## 2. Business purpose

It gives staff a quick way to find an item and see selected current operational signals without opening every department. The dashboard is a summary screen; its numbers are assembled from several independent API/report queries.

## 3. Technical location

- Screen: `frontend/src/pages/Dashboard.jsx`
- API: `backend/src/routes/dashboard.js`
- Other endpoints requested by the screen: `/api/reports/low-stock`, `/api/reports/maintenance`, `/api/needs`
- API client: `frontend/src/lib/api.js`
- Route protection: `frontend/src/App.jsx` and `backend/src/middleware/auth.js`

## 4. Internal architecture

The React page calls several endpoints in parallel for the initial overview. A separate React effect runs inventory search while the query changes. The search effect waits 250 ms after typing before calling the server and ignores stale responses after the query changes.

The Express dashboard router supplies summary metrics and search results. The Reports and Needs routers provide the other panels. This means one visible dashboard is not backed by one atomic database snapshot.

## 5. Components and endpoints

| Frontend element | Data source | Purpose |
| --- | --- | --- |
| Search Inventory | `GET /api/dashboard/inventory-search?q=...` | Substring search across eligible item tables; returns up to 50 results. |
| Camp Overview cards | `GET /api/dashboard`, `GET /api/dashboard/metrics` | Counts, pending requests, maintenance, recent transactions, and per-module data. |
| Critical Alerts | `GET /api/reports/low-stock` | Current items below their reorder minimum. |
| Pending Maintenance | `GET /api/reports/maintenance` | Maintenance records, with the page showing up to five pending entries. |
| Open Requisitions | `GET /api/needs?status=pending` | The page takes the first five records returned by the needs endpoint. The needs route's filter behavior should be checked before assuming the query parameter is enforced. |

## 6. Execution sequence

### Initial dashboard load

1. `Dashboard.jsx` starts its `fetchData()` effect.
2. It runs five requests concurrently using `Promise.all`.
3. On success, it maps response values into component state and slices pending maintenance/needs to five records.
4. The page renders cards and activity panels from that combined state.
5. If any of those requests rejects, the whole `Promise.all` fails, a single toast is shown, and the rest of the new dashboard state is not applied.

### Search

1. The user enters a query; the browser waits 250 ms after the latest keystroke.
2. The browser URL-encodes the query and requests `/dashboard/inventory-search`.
3. The route trims the query; an empty query returns an empty array.
4. The SQL unions active rows from Kitchen, Spa, Shop, Supplies, Laundry, Gym, and General Supplies.
5. The query converts item names/units and module labels to `utf8mb4_general_ci`, excludes folders, applies `name LIKE '%query%'`, sorts by name, and limits output to 50 rows.
6. The UI shows a loading, error, no-results, or result state. Clicking a result navigates to a department route.

## 7. Data flow

```mermaid
flowchart LR
    User[Signed-in user] --> Search[Dashboard search field]
    Search -->|q parameter| SearchAPI[/api/dashboard/inventory-search]
    SearchAPI --> Union[UNION ALL across seven item tables]
    Union --> MySQL[(MySQL)]
    MySQL --> Results[Up to 50 name matches]
    Results --> UI[Search result list]
    UI --> Department[Department page]
    UI2[Dashboard panels] --> SummaryAPI[/api/dashboard and /metrics]
    UI2 --> ReportAPI[/api/reports low stock and maintenance]
    UI2 --> NeedsAPI[/api/needs]
```

The inventory-search route uses a case-insensitive collation for item names, so text case does not need to match the stored capitalization. This route searches by item name only; it does not search folder names or folder paths.

## 8. Dependencies and integrations

- React state/effects and React Router navigation.
- Axios wrapper and local bearer-token session.
- Express route modules and MySQL tables.
- No external search service or search index is used.

## 9. Business rules

- In inventory search, only active non-folder items are returned.
- Search is a substring match, case-insensitive under `utf8mb4_general_ci`, with a hard limit of 50.
- Backend stock summary currently unions six inventory modules for the headline stock totals; General Supplies and accommodation are not included in that stock union. The search route does include General Supplies.
- Backend recent-movement summary includes six department transaction tables; General Supplies' shared transaction table is not included there.
- `/api/reports/low-stock` currently unions six modules (Kitchen, Spa, Shop, Gym, Supplies, Laundry), excluding General Supplies and accommodation.
- The metrics endpoint also returns accommodation and requests, but the page's department status grid displays only Kitchen, Spa, Gym, Shop, Supplies, and Laundry.
- “Low stock” is computed as quantity below a positive reorder level in these endpoints. Different endpoint queries may have different folder or item-type exclusions; verify each SQL query before comparing totals.

## 10. Failure scenarios and handling

- Search API failure clears displayed results and shows an inline retry message; a new query will issue another request.
- A failed initial request shows a toast. Since requests are parallel, a single failed dependency prevents this page from applying the complete new set of data.
- Some backend metric queries catch SQL errors and substitute zero/empty values. As a result, a route can respond successfully while one panel's data is unavailable and displayed as zero/empty.
- An unavailable/missing column or table can cause report/search SQL to fail; inspect server logs and active database schema before changing collation or report queries.
- Search navigation currently derives the target route by lowercasing the module label. The `General Supplies` label becomes `/general supplies`, while the registered route is `/general-supplies`; selecting a General Supplies result may therefore navigate to a path that is not registered. This is a source-verified behavior to address in an application fix.

## 11. Security

The `/api/dashboard` router uses `requireAuth` on its endpoints. The Axios client attaches the session token. Search parameters are passed as SQL values rather than interpolated SQL fragments. The route's table names are fixed in source. Review token storage and query-token fallback separately in [security observations](../09-security/security-observations.md).

## 12. Testing and verification guidance

No dedicated Dashboard UI test or backend test runner is declared. A safe manual check should use a development database and a signed-in test user:

1. Search for an item with mixed-case stored and typed letters and confirm all case variants match.
2. Search for a folder name and confirm the current behavior is name-only rather than folder-path search.
3. Check that folder rows are excluded and no more than 50 results appear.
4. Click results from each department, including General Supplies, and verify the route.
5. Compare dashboard totals with the tables/modules included by each endpoint.
6. Temporarily simulate a failed dashboard dependency in a controlled dev environment and confirm the error state.

These are proposed checks; they were not executed during this documentation work.

## 13. Maintenance guidance

If changing search modules, update the SQL union, allowed module labels, `Dashboard.jsx` navigation mapping, result shape, and this document together. If adding a new inventory module, check search, total counts, recent movement, low-stock, reports, and exports separately; they do not automatically include every table.

## 14. Beginner explanation

The dashboard asks the server for several summaries. Its search box asks a different question: “Which active inventory item names contain these letters?” The server checks the relevant department tables and sends back matching items. The dashboard does not directly open the database from the browser.

## 15. Cross-module relationships

The page depends on Dashboard, Reports, and Needs APIs and links to department pages. Report and dashboard SQL are duplicated across routes, so a department can appear in search but be missing from a count or report until each relevant query is updated.

## 16. Known limitations

- Dashboard data is not a single consistent snapshot because it comes from concurrent requests and separate queries.
- Search only searches item names and caps output at 50.
- Current “all departments” wording overstates the scope of some totals/recent activity queries.
- General Supplies result navigation appears to use a space instead of the route's hyphen.
- `Needs` request query filtering behavior should be verified; the current frontend passes `status=pending`, while the route source's GET handler visibly applies a department filter.
- General Supplies and accommodation do not contribute consistently to the headline stock, low-stock, and recent movement panels.\n