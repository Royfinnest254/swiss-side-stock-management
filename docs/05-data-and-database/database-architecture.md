# Database architecture: verified evidence so far

## How the application connects

`backend/src/db.js` creates one `mysql2/promise` pool using `DB_HOST`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME`. The pool sets `utf8mb4`, a six-connection limit, queue and idle limits, keep-alive options, a 20-second connection timeout, and UTC timezone handling. It attempts a connection at module load and logs success or failure.

Route modules import this pool and execute SQL. Most query values use `?` placeholders; some dynamic table/column identifiers are interpolated from code-controlled allowlists. Do not put user text into SQL identifiers.

```mermaid
flowchart LR
    Page[React page] --> Client[Axios /api client]
    Client --> Route[Express route]
    Route --> Pool[mysql2 promise pool]
    Pool --> DB[(Existing MySQL database)]
    Route -->|JSON or PDF| Client
```

## Known entity families

This is a source-derived entity map, not a complete schema. Table existence can vary because startup migration only creates some tables and assumes other base tables already exist.

| Entity family | Tables or names referenced by source | Relationships and notes confirmed in code |
| --- | --- | --- |
| Accounts | `users` | User id is referenced by request, audit, transaction, invite, reset and attribution queries. Full FK constraints are not established by the checked-in incremental migration. |
| Department inventory | `kitchen_items`, `spa_items`, `shop_items`, `gym_inventory`, `supplies_items`, `laundry_items`, `general_supplies` | Module-specific tables store inventory; most department modules also have their own transaction table. `parent_id` and `is_folder` were added to several tables by historical migration V34. |
| Department transactions | `kitchen_transactions`, `spa_transactions`, `shop_transactions`, `gym_transactions`, `supplies_transactions`, `laundry_transactions` | Movement records connect to item records in route queries by `item_id`; migrations backfill unit/staff display fields when possible. Exact constraints and all columns require schema confirmation. |
| Shared transactions | `transactions` | Used by General Supplies and shared transaction/report paths; migration adds `staff_member_name` and `recorded_by_user_id` when missing. |
| Maintenance | `kitchen_maintenance`, `spa_maintenance`, `gym_maintenance`, `room_maintenance` | Maintenance routes link issues to inventory/room entities. V34/current alignment adds selected bulk-item and resolution fields when tables exist. |
| Requests | `needs` | Includes request details, status, requester and resolution fields in route/migration code. A needs route also runs an asynchronous self-alignment check at module load. |
| Shopping and reorder | `shopping_lists`, `shopping_list_items` | Current startup migration can create these. The create path defines `shopping_list_items.list_id -> shopping_lists.id` with cascade delete; an existing table is only column-aligned, so that FK may not exist in older installations. Reorder drafts are a `list_type` on shopping lists. |
| Usage measurements | `usage_trackers`, `usage_entries` | Startup migration creates both with indexes. `usage_entries.tracker_id` references `usage_trackers.id` with cascade delete. Entry mode is `meter` or `period`. |
| Accommodation | `accommodation_properties`, `accommodation_houses`, `accommodation_house_items`, `accommodation_house_notes`, `accommodation_transactions`, `rooms`, `room_items`, `room_templates`, `accommodation_room_items` | Table names appear across route and migration code. Exact ownership and relationship structure must be verified from schema/data before documentation is treated as complete. |
| Administration | `audit_logs` and soft-delete fields on selected tables | Routes refer to audit history and restore paths. The exact soft-delete coverage differs by entity and is not fully established yet. |

## Schema changes made by current startup alignment

`backend/app.js` schedules `runAutoMigrations()` five seconds after server startup. The module:

- Checks whether tables exist and adds selected columns to existing tables.
- Modifies selected data types, including inventory quantities and reorder levels to `DECIMAL(12,3)`.
- Adds item behavior, reorder target, open-package remainder, kg reference, timestamp, folder, and classification fields where applicable.
- Backfills transaction unit/staff fields in some cases.
- Aligns some category/status values and normalizes item name whitespace.
- Creates/aligns shopping list tables and usage-tracker tables.

This is an incremental alignment routine, not a canonical schema definition. Many errors are logged and then swallowed, so a server can continue starting after an individual migration step fails. The migration code itself does not provide a full rollback strategy. Use an isolated development database and a verified backup before migration-related work.

Separate scripts `migrate_v18.js`, `migrate_v20.js`, `migrate_v21.js`, and `migrate_v34.js` perform older direct DDL steps. They are not called by `app.js` in the current source. Review each script before manual execution; some use multi-column ALTER statements and do not wrap changes in a transaction.

## Reorder-list relationship

```mermaid
erDiagram
    SHOPPING_LISTS ||--o{ SHOPPING_LIST_ITEMS : contains
    SHOPPING_LISTS {
        int id PK
        string name
        string status
        string list_type
        datetime last_synced_at
    }
    SHOPPING_LIST_ITEMS {
        int id PK
        int list_id FK
        string name
        string department
        decimal suggested_quantity
        string source_table
        int inventory_item_id
        boolean purchased
        boolean is_included
    }
```

This diagram describes the relation declared in the migration's create-table branch. It does not prove that every existing database has the same foreign key or indexes.

## Known gaps before publishing a complete schema reference

- No complete initial schema SQL file is checked in.
- Production database structure has not been queried; this review must not include live user data.
- Base columns, indexes, nullability, and constraints for long-lived tables cannot be reconstructed from additive migrations alone.
- Cross-department item IDs can overlap. Shopping list references therefore include `source_table` alongside `inventory_item_id` in newer logic.
- Foreign keys beyond the two migration declarations noted above need verification against actual schema.
- Retention, anonymization, backup restore, and deletion policies need owner confirmation.\n