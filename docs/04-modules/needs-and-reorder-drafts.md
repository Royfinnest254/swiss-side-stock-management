# Needs, shopping lists, and reorder drafts

## What this page covers

The Needs page contains three separate work areas: requisitions, ordinary/manual shopping lists, and saved reorder drafts. A reorder draft is a named list that can be refreshed from inventory. It is not the same thing as the regular shopping-list collection. This guide follows the current implementation in `frontend/src/pages/Needs.jsx` and `backend/src/routes/reports.js`.

## Plain-language flow

```mermaid
flowchart LR
  A[Active leaf inventory items] --> B{Eligible for automatic reorder?}
  B -->|Yes: quantity below minimum, automatic reorder on, target above minimum| C[Refresh a named reorder draft]
  B -->|No| D[Not suggested automatically]
  C --> E[Review, edit, include or remove lines]
  F[Inventory picker or custom one-time line] --> E
  E --> G[Share included, unpurchased lines as PDF or WhatsApp text]
  E --> H[Record received purchase]
  H --> I[Mark line purchased and replenish linked inventory]
```

## What qualifies for automatic suggestions

The backend gathers candidates from seven inventory tables: Kitchen, Spa, Shop, Supplies, Laundry, Gym, and General Supplies. A record must satisfy **all** of these conditions:

- It is active and is not a folder (`is_active = 1`, `is_folder = 0`).
- Its item type is `stocked`.
- Automatic reorder is enabled (`auto_reorder_enabled = 1`).
- Its minimum (`reorder_level`) is positive.
- Its restock target is set and greater than the minimum.
- Its current quantity is strictly below the minimum. Quantity equal to the minimum does not qualify.

For eligible items the suggested purchase quantity is `reorder_target - quantity`, which aims to bring stock back to the target. The picker can find active leaf items whether or not they meet these automatic-reorder rules; selecting one adds it manually. A custom one-time line can also be entered without linking it to registered inventory.

## Refresh behavior

“Sync inventory” calls the refresh endpoint for the currently open saved draft. The backend recalculates current candidates inside a database transaction, then:

1. Adds eligible inventory items that do not already have an unpurchased line in that draft.
2. Updates the suggested quantity, unit, price, and estimate on existing automatic lines that have not been edited.
3. Removes an unedited, included automatic line if its inventory item no longer qualifies.
4. Preserves manually added lines, purchased lines, edited lines, and excluded lines.
5. Saves the draft's last-synced time.

The success message's “new suggestions added” count is the number of new lines, not the total number of eligible items. A successful refresh can therefore report zero additions when the draft already contains all candidates. It does not mean every low-quantity item qualifies: the configuration rules above still apply. SQL changes to inventory settings are read on the next refresh; the app does not continuously monitor the database.

## Human review and editing

- Drafts are named and saved independently; a draft can be opened from the draft library.
- Department filtering and text search only change which lines are visible; they do not change the saved list.
- “Remove” on a reorder draft excludes the line (`is_included = 0`) instead of deleting it. The line is retained so the user's decision survives a refresh. The UI can show excluded lines again.
- Editing a line changes its name, department, quantity, unit, price, and notes and marks it as edited. A later sync will not overwrite that line's values.
- The inventory picker selects registered items and prevents adding the same linked inventory record twice while an unpurchased line exists.
- A custom line is a free-text, one-time shopping entry; it is not a new inventory record.

The filter/search interface is in the reorder-draft view in `Needs.jsx`; the corresponding list operations use `/api/reports/reorder-drafts...` and `/api/reports/shopping-lists/:id/items...` routes. The reports router applies authentication middleware to these endpoints.

## Sharing and receiving

The draft PDF and WhatsApp share text include lines that are included and not yet purchased. WhatsApp opens a prefilled message; the user still chooses a recipient and sends it. Recording a received purchase marks the list line purchased and invokes the linked department's replenishment path when the line is linked to inventory. A custom line has no inventory link to replenish. The purchase action also records actual price and purchase date/notes through the shopping-list purchase endpoint.

## Database fields and dependency

The workflow uses `shopping_lists` (`list_type = 'reorder'` distinguishes these lists) and `shopping_list_items`. Linked lines use `source_table` and `inventory_item_id`; `is_manual`, `is_edited`, `is_included`, and `purchased` control synchronization and review behavior. Each inventory table must have the reorder fields the query expects. The repository does not include a complete authoritative production schema, so confirm required columns against a safe schema snapshot before making database changes.

## Known implementation boundaries

- Automatic candidates cover the seven listed modules, not Accommodation or Usage Tracking.
- The inventory picker returns at most 200 matching records across those sources.
- The ordinary shopping-list tab remains separate from reorder drafts.
- Refresh uses a transaction, but this source review has not run concurrency or live-database tests.
- This is a code reading guide; it does not establish what is currently configured in the production database.

## Source map

- Frontend tabs, draft library, filtering, editing, manual additions, sharing, and receive UI: `frontend/src/pages/Needs.jsx`.
- Eligibility query, picker, draft synchronization, and route handlers: `backend/src/routes/reports.js` (`getReorderCandidates`, `getInventoryPickerItems`, `syncReorderDraft`, and `/reorder-drafts` routes).
- Shopping-list item edits, exclusion, and purchase handling: `backend/src/routes/reports.js` (`/shopping-lists/:id/items` routes).\n