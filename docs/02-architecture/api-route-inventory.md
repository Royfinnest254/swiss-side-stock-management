# API route inventory

This is a mechanically collected route-path index from the Express router declarations and mounts. It identifies paths, not complete API contracts: request fields, validation, response bodies, side effects, and every permission rule still need source-level documentation. Paths are shown as `method /api/...`; `:id` means a path parameter.

## Authentication notes

- `backend/src/middleware/auth.js` defines bearer-JWT verification plus staff/admin role checks.
- Many route files install authentication with `router.use(...)`; some apply auth per route. This index does not infer authorization from a path name. See each route source before relying on access assumptions.
- `auth.js` intentionally mixes public reset/invitation/initialization routes with signed-in account routes.

## Route paths

### `/api/accommodation` — `backend/src/routes/accommodation.js`

| Method | Local path |
| --- | --- |
| `GET` | `/properties` |
| `POST` | `/properties` |
| `PUT` | `/properties/:id` |
| `DELETE` | `/properties/:id` |
| `GET` | `/houses` |
| `GET` | `/houses/:id` |
| `POST` | `/houses` |
| `PUT` | `/houses/:id` |
| `DELETE` | `/houses/:id` |
| `GET` | `/houses/:id/items` |
| `POST` | `/houses/:id/items` |
| `PUT` | `/houses/:houseId/items/:itemId` |
| `DELETE` | `/items/:id` |
| `GET` | `/houses/:id/notes` |
| `POST` | `/houses/:id/notes` |
| `GET` | `/rooms` |
| `POST` | `/rooms` |
| `PUT` | `/rooms/:id` |
| `POST` | `/rooms/:id/assign` |
| `POST` | `/rooms/:id/checkout` |
| `PUT` | `/rooms/:id/resident` |
| `DELETE` | `/rooms/:id` |

### `/api/auth` — `backend/src/routes/auth.js`

| Method | Local path |
| --- | --- |
| `POST` | `/initialize` |
| `GET` | `/is-empty` |
| `POST` | `/login` |
| `POST` | `/request-reset` |
| `GET` | `/magic-reset` |
| `POST` | `/magic-reset` |
| `GET` | `/accept-invite` |
| `POST` | `/accept-invite` |
| `POST` | `/request-password-change` |
| `POST` | `/logout` |
| `PATCH` | `/me` |
| `PATCH` | `/display-name` |
| `POST` | `/change-password` |
| `POST` | `/clear-demo-data` |
| `GET` | `/me` |
| `DELETE` | `/me/photo` |
| `POST` | `/me/photo` |

### `/api/dashboard` — `backend/src/routes/dashboard.js`

| Method | Local path |
| --- | --- |
| `GET` | `/inventory-search` |
| `GET` | `/` |
| `GET` | `/metrics` |
| `GET` | `/analytics` |

### `/api/general-supplies` — `backend/src/routes/generalSupplies.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `GET` | `/transactions` |
| `POST` | `/` |
| `PUT` | `/:id` |
| `DELETE` | `/:id` |
| `POST` | `/withdraw` |
| `POST` | `/restock` |

### `/api/gym` — `backend/src/routes/gym.js`

| Method | Local path |
| --- | --- |
| `GET` | `/inventory` |
| `POST` | `/inventory` |
| `PUT` | `/inventory/:id` |
| `DELETE` | `/inventory/:id` |
| `POST` | `/inventory/transaction` |
| `POST` | `/maintenance` |
| `GET` | `/maintenance` |
| `PATCH` | `/maintenance/:id/resolve` |
| `PATCH` | `/maintenance/:id/dismiss` |
| `GET` | `/transactions` |

### `/api/gym-items` — `backend/src/routes/gymItems.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `POST` | `/` |
| `PATCH` | `/:id` |
| `DELETE` | `/:id` |

### `/api/items` — `backend/src/routes/items.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `POST` | `/` |
| `PATCH` | `/:id` |
| `DELETE` | `/:id` |

### `/api/kitchen` — `backend/src/routes/kitchen.js`

| Method | Local path |
| --- | --- |
| `GET` | `/items` |
| `POST` | `/items` |
| `PUT` | `/items/:id` |
| `DELETE` | `/items/:id` |
| `POST` | `/withdraw` |
| `POST` | `/restock` |
| `POST` | `/maintenance` |
| `GET` | `/maintenance` |
| `PATCH` | `/maintenance/:id/resolve` |
| `PATCH` | `/maintenance/:id/dismiss` |
| `GET` | `/transactions` |

### `/api/laundry` — `backend/src/routes/laundry.js`

| Method | Local path |
| --- | --- |
| `GET` | `/items` |
| `POST` | `/items` |
| `PUT` | `/items/:id` |
| `DELETE` | `/items/:id` |
| `POST` | `/withdraw` |
| `POST` | `/restock` |
| `GET` | `/transactions` |

### `/api/needs` — `backend/src/routes/needs.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `POST` | `/` |
| `PATCH` | `/:id/status` |
| `PATCH` | `/:id/resolve` |
| `PUT` | `/:id` |
| `DELETE` | `/:id` |

### `/api/recycle-bin` — `backend/src/routes/recycleBin.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `POST` | `/restore` |

### `/api/reports` — `backend/src/routes/reports.js`

| Method | Local path |
| --- | --- |
| `PUT` | `/inventory-settings/:sourceTable/:itemId` |
| `GET` | `/statement-download` |
| `GET` | `/summary` |
| `GET` | `/analytics` |
| `GET` | `/movements` |
| `GET` | `/low-stock` |
| `GET` | `/maintenance` |
| `POST` | `/email` |
| `GET` | `/reorder-drafts` |
| `POST` | `/reorder-drafts` |
| `GET` | `/reorder-drafts/inventory-picker` |
| `GET` | `/reorder-drafts/:id` |
| `POST` | `/reorder-drafts/:id/refresh` |
| `GET` | `/reorder-drafts/:id/pdf` |
| `GET` | `/reorder-draft` |
| `POST` | `/reorder-draft/refresh` |
| `GET` | `/reorder-draft/pdf` |
| `GET` | `/shopping-lists` |
| `POST` | `/shopping-lists` |
| `GET` | `/shopping-lists/:id` |
| `PUT` | `/shopping-lists/:id` |
| `DELETE` | `/shopping-lists/:id` |
| `POST` | `/shopping-lists/:id/items` |
| `DELETE` | `/shopping-lists/:id/items/:itemId` |
| `PUT` | `/shopping-lists/:id/items/:itemId` |
| `PATCH` | `/shopping-lists/:id/items/:itemId/purchase` |
| `GET` | `/shopping-lists/:id/pdf` |

### `/api/room-items` — `backend/src/routes/roomItems.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `POST` | `/` |
| `PATCH` | `/:id` |
| `DELETE` | `/:id` |

### `/api/rooms` — `backend/src/routes/rooms.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `GET` | `/:id` |
| `POST` | `/` |
| `PATCH` | `/:id` |
| `DELETE` | `/:id` |

### `/api/room-templates` — `backend/src/routes/roomTemplates.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `POST` | `/` |
| `DELETE` | `/:id` |

### `/api/shop` — `backend/src/routes/shop.js`

| Method | Local path |
| --- | --- |
| `GET` | `/items` |
| `POST` | `/items` |
| `PUT` | `/items/:id` |
| `DELETE` | `/items/:id` |
| `POST` | `/withdraw` |
| `POST` | `/restock` |
| `GET` | `/transactions` |

### `/api/spa` — `backend/src/routes/spa.js`

| Method | Local path |
| --- | --- |
| `GET` | `/items` |
| `POST` | `/items` |
| `PUT` | `/items/:id` |
| `DELETE` | `/items/:id` |
| `POST` | `/withdraw` |
| `POST` | `/restock` |
| `POST` | `/maintenance` |
| `GET` | `/maintenance` |
| `PATCH` | `/maintenance/:id/resolve` |
| `PATCH` | `/maintenance/:id/dismiss` |
| `GET` | `/transactions` |

### `/api/supplies` — `backend/src/routes/supplies.js`

| Method | Local path |
| --- | --- |
| `GET` | `/items` |
| `POST` | `/items` |
| `PUT` | `/items/:id` |
| `DELETE` | `/items/:id` |
| `POST` | `/withdraw` |
| `POST` | `/restock` |
| `GET` | `/transactions` |

### `/api/transactions` — `backend/src/routes/transactions.js`

| Method | Local path |
| --- | --- |
| `GET` | `/` |
| `GET` | `/export` |
| `POST` | `/withdraw` |
| `POST` | `/restock` |

### `/api/usage-tracking` — `backend/src/routes/usageTracking.js`

| Method | Local path |
| --- | --- |
| `GET` | `/report` |
| `GET` | `/` |
| `POST` | `/` |
| `DELETE` | `/:id` |
| `GET` | `/:id/entries` |
| `DELETE` | `/:id/entries/:entryId` |
| `POST` | `/:id/entries` |

### `/api/users` — `backend/src/routes/users.js`

| Method | Local path |
| --- | --- |
| `POST` | `/invite` |
| `GET` | `/` |
| `POST` | `/` |
| `DELETE` | `/:id` |
| `PUT` | `/:id` |
| `PATCH` | `/:id/promote` |
| `GET` | `/admin-logs` |
| `GET` | `/db-integrity` |
| `GET` | `/metrics` |

## Limitations

- The inventory only finds literal Express route declarations. Any route assembled dynamically or served outside these routers would need a separate search.
- One URL may have route-level middleware in addition to router-level middleware.
- This list is a discovery artifact. Detailed API reference work must record authentication, authorization, input validation, database writes, email/PDF effects, status codes, response shape, and possible errors for each endpoint.\n