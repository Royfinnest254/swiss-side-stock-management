# Weekly Shopping and Daily Entry

## Database setup

Back up the database and select the Swiss Side database in phpMyAdmin.
Run kitchen-planning-schema.sql from backend/sql manually. It creates the four
planning tables. For manual purchases and spending reports, also run
manual-purchases-schema.sql. Both scripts leave existing tables unchanged.
Run needs-unit-upgrade.sql once on MariaDB to preserve request units in Needs.
Existing receipt tables must already contain the columns shown in that script.
Check their structure before deployment if they were created by an older version.

The existing inventory, transaction, needs and shopping-list tables and their
application-aligned columns are required. No new AI key is needed.

## Workflow

1. In Weekly Shopping, open Menu calendar. Download a day, week or month CSV
   template. Enter one dish per date and meal. Import, review, name and save.
   Monthly files are stored as separate Monday–Sunday weeks.
2. In Recipes, download the recipe template or enter batch quantities against
   existing Kitchen inventory. Have the chef verify each recipe and save.
3. Select the menu in Weekly budget. Enter daily guests up to 30. Adjust meal
   covers and serving shares where needed. Confirm the serving shares.
4. Add low-stock suggestions for other departments and match any open requests
   to stock items. Enter only quantities additional to the calculated need.
5. Calculate and review. Adjust buy quantities and prices, or download and
   reimport the shopping CSV. Recalculate after changes. Save a draft or
   confirm review and send to Needs.
6. Open the linked list in Needs to print or manage purchasing. Avoid recording
   the same stock increase twice through Needs and Daily Entry.

## Daily Entry

Stock counts offers count sheets in PDF and CSV. Fill Actual, upload and review,
or enter counts directly. Blank counts do not change stock. Posting fails if
stock changed since the count was prepared.

Purchases records manually entered mixed-department purchases. Enter packs,
stock units per pack and the printed line total. Review the calculated unit
price and optional printed grand total. An administrator posts the purchase.
Unusual prices are flagged for explicit confirmation. The last three posted
purchase prices are averaged for the inventory unit price. No receipt images
are accepted or sent to an AI provider.

Master items provides an administrator CSV import for new items and opening
balances. Existing names are rejected. Review spelling, units and department
before confirming. Existing duplicates must be reviewed and reconciled manually.

Requests opens the Needs request form. Open requests can be included explicitly
in a budget after matching the correct item and reviewing the additional quantity.

## Reports and limitations

The dashboard shows an upcoming saved budget and the most recent count session.
A recent session does not guarantee every item was counted. Verify stock freshness
before approving a budget. Current stock is subtracted from menu demand. Future
stock use and unrecorded deliveries are not predicted. Adjust quantities during
review. A budget can link posted manual receipts for the spending comparison.
A mixed receipt contributes its full total. Keep unrelated purchases separate.

Historical reorder lists and receipt records remain in the database. The old
Reorder Draft and photo scanning routes are retired. Existing records are not
automatically merged or deleted. Verify the full workflow on a staging database
before deploying to production.
