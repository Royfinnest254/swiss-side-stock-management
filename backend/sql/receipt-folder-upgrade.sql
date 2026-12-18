-- Swiss Side receipt naming and folder support.
-- Run once against the same database used by the live Node.js app.
-- Back up the database first. This adds two nullable columns and a lookup index;
-- it does not modify existing receipt rows.

ALTER TABLE inventory_receipts
  ADD COLUMN receipt_title VARCHAR(120) NULL AFTER receipt_number,
  ADD COLUMN folder_name VARCHAR(80) NULL AFTER receipt_title,
  ADD KEY ix_inventory_receipts_folder_created (folder_name, created_at);
