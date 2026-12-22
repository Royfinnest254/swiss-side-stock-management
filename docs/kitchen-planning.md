# Kitchen planning and weekly shopping

## Setup

Back up the database and select the Swiss Side database in phpMyAdmin. Run
`backend/sql/kitchen-planning-schema.sql` manually. The script creates four
tables and leaves existing inventory records unchanged.

The existing shopping list and receipt workflows must also be installed.
For installations missing those tables, review `backend/sql/README.md` and
`backend/sql/stock-planning-schema.sql` before deployment. The application
also expects the existing department inventory and shopping list columns
aligned by the application's existing startup process.

Restart the backend after updating the application. The new signed-in page
is Weekly Shopping, at `/kitchen-planning`.

## First setup

1. Open Menu calendar. Import a December example, create a blank week,
   copy an existing week, or upload a Date, Meal, Dish CSV. Review the
   imported spelling and save the library.
2. Open Recipes. Choose each dish, enter its batch yield and ingredient
   quantities in the existing Kitchen item's stock unit. Have the chef
   verify the recipe and save the library. Editing a recipe clears approval.
3. Open Weekly budget. Select the menu and its Monday start date. Enter daily
   guests up to 30. Full board uses the daily counts for all three meals.
   Turn it off to enter meal exceptions.
4. Review the serving shares. The initial 100% is an assumption. Set a dish
   to 0% for items that are not offered as servings, or to a suitable share
   for buffet options. Confirm the shares after review.
5. Add extra items or low-stock suggestions for other departments as needed.
   Calculate, inspect ingredient sources and stock, then adjust purchase
   quantities and prices. Recalculate after edits.
6. Save a draft or confirm review and send to Needs. The sent list is created
   once and linked to its saved budget. If stock, prices or the library change
   before sending, calculate and review again.

## Counts and receipts

Stock counts provides PDF and CSV downloads. Enter counts directly or upload
the completed CSV, review and confirm posting. Blank counts leave stock
unchanged. A count is rejected if the recorded stock changed since the
download or screen load. Count sessions retain the old and new balances.

Receipts accepts mixed departments. Enter the number of packs, stock units
per pack and printed line total. Save a draft and review it in Stock tools.
An administrator posts the reviewed receipt. Photo upload remains in
Stock tools. No camera capture is added.

## Spending

Open a saved budget's Spend report and link relevant receipts. Posted KES
receipt totals contribute to the comparison. A receipt can be linked to only
one budget. Link only receipts belonging to that budget. Mixed receipts
include their full totals, so use a separate receipt for unrelated purchases
when a precise comparison is needed.

## Calculation limits

Recipes use quantities in the inventory item's stock unit. Enter raw purchase
quantities for a batch, including any measured preparation losses. The
calculator does not estimate trimming yields, supplier packs or shelf life.
Suggested purchases subtract current stock and confirmed incoming entries
due by the end of the week. It does not predict intervening stock use before
the week starts. Review stock freshness and quantities before approval.
Prices come from the inventory unit price unless overridden for the budget.
Missing recipes, unconfirmed serving shares and missing purchase prices prevent
sending a budget to Needs.
