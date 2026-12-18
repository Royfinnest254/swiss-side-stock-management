# Stock planning schema

`stock-planning-schema.sql` is a manually applied schema file. It is intentionally not imported by `db-migrations.js` and is not run automatically at startup.

To inspect the current database without changing it, select the target database in phpMyAdmin and run `stock-planning-database-check.sql`. It reports whether the planning tables and department inventory columns used by Stock Planning and the Needs inventory picker are present.

Before applying it to any database:

1. Take a backup and verify that it can be restored.
2. Confirm you are connected to the correct Swiss Side database.
3. Review and run `stock-planning-schema.sql` in your MySQL client.
4. Deploy the matching application code only after the tables exist.

The script creates eight new planning and receipt-review tables and does not alter existing department inventory tables. It stores planning settings, manual incoming quantities, receipt drafts, and reviewed receipt lines. Existing item and transaction tables remain the source of inventory balances and movements. It expects the app's stock-item fields (including `is_active`, `is_folder`, `item_type`, `auto_reorder_enabled`, `reorder_level`, and `reorder_target`) to already be present. The app's existing startup alignment may add legacy columns; the new planning schema itself is not an application migration.

The browser path `/preview/reorder` uses sample data only and needs no account or database. The signed-in `/stock-planning` page calls the new API and needs the schema plus a working backend/database configuration. Creating a reorder draft sends suggested lines to the existing Needs reorder-draft library and does not change stock. Expected deliveries count toward projected stock only when they have a date from today through the end of the saved planning period. Overdue, undated, or out-of-period entries remain visible but are excluded until staff close or correct them. Close an entry as received only after its actual receipt has been posted; cancellation only removes it from expected stock and does not change the balance. Receipt scans are saved as drafts, can be reopened after leaving the page, and require staff to match or exclude every line. Only an administrator can post a reviewed receipt; posting updates matched department balances and transaction ledgers in one database transaction. Up to four photos may be submitted as pages or angles of one receipt; photos are processed in memory and not retained. Receipt drafts have an editable short title and a manually chosen folder label; the folder list is grouped from saved receipt labels, not a separate folder table.

Existing deployments that already created `inventory_receipts` must run `receipt-folder-upgrade.sql` manually once to add `receipt_title` and `folder_name`. The main stock-planning schema includes these fields for new installations. No application migration runs this change automatically.

## Local DeepSeek receipt draft

The signed-in Stock Planning page includes optional receipt-photo extraction. The backend sends the selected JPEG, PNG, or WebP image to DeepSeek's `deepseek-flash` model. The extracted fields are only candidates: staff must search the registered item catalog, explicitly choose the matching department item, confirm the accepted quantity in that item's stock unit, or exclude the line. An administrator then posts the reviewed receipt. The app updates stock and the department transaction ledger atomically; it does not create new catalog items or infer unit conversions. The image is held in backend memory for the request and is not saved; extracted receipt fields are stored until the draft is posted. Receipt contents are transmitted to DeepSeek when extraction is requested, so use company-approved receipts and provider terms.

For local testing, copy `backend/.env.example` to `backend/.env`, replace the placeholder with the private API key, then restart the backend. `.env` is ignored by Git. Never put the key in frontend environment variables or commit it. The same three values can be configured in cPanel's Node.js app environment settings. If no key is configured, the page reports that setup is needed. The provider call is server-side and requires Node.js with built-in `fetch` support (Node 18+).

## Running the pilot locally

Use a disposable local MySQL database or a staging database restored from a backup. Do not point this pilot at production: the existing backend runs its own database-alignment routines at startup. Create a staff test login and use synthetic or approved test receipts.

1. Copy `backend/.env.example` to `backend/.env`; fill in DB settings for the disposable test DB and a random `JWT_SECRET` of at least 32 characters. Keep DeepSeek settings there too. Never share or commit this file.
2. Apply the app's existing base schema/data to the test DB, then run `stock-planning-schema.sql` manually (it uses `CREATE TABLE IF NOT EXISTS`; running it again creates newly added receipt tables but does not alter existing tables). This feature's new tables are not auto-migrated.
3. In `backend/`, run `npm install` then `npm run dev` (API on port 3000).
4. In `frontend/`, run `npm install` then `npm run dev -- --host 127.0.0.1` (UI on port 5173). Vite's dev-only `/api` proxy forwards requests to the local backend.
5. Sign in with the test staff account and open `/stock-planning`. Use a synthetic receipt: review lines, match inventory items, confirm stock units, save each line, then sign in as an administrator to post. Check stock balances and department movement history in the test DB. Never test receipt posting against production.

The workspace's frontend preview can run without any DB. It intentionally disables receipt upload; use the signed-in live route for the end-to-end local test.
