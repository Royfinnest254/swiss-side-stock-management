# Manual database schemas

Back up and select the Swiss Side database before running any SQL.

- kitchen-planning-schema.sql creates the four Weekly Shopping and count tables.
- manual-purchases-schema.sql creates the receipt header and line tables used by
  manual purchases and spending reports.
- shopping-list-receiving-update.sql adds actual received quantities and safe
  retry keys for recording receipts from a Shopping List. Run it once before
  using the updated receive flow.
- needs-unit-upgrade.sql adds the request unit column if absent on MariaDB.

Both scripts use CREATE TABLE IF NOT EXISTS. Existing tables are not altered.
If receipt tables were created by an older release, check their columns first.
The legacy receipt-folder-upgrade.sql adds folder and title columns; run it
only if those columns and its index are absent.

The older stock-planning-schema.sql and database-check script are retained
for reference to historical installations. The retired planning and photo
scanning screens do not require them. Existing historical data is preserved.

See docs/kitchen-planning.md for the current workflow and deployment checks.
