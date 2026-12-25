-- Swiss Side shopping-list receiving update.
-- Select the correct database and take a verified backup first.
-- Run once. This is additive and preserves existing shopping-list records.

ALTER TABLE `shopping_list_items`
  ADD COLUMN `received_quantity` DECIMAL(14,3) NOT NULL DEFAULT 0,
  ADD COLUMN `actual_total_paid` DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE `inventory_receipt_lines`
  ADD COLUMN `posting_key` CHAR(36) NULL,
  ADD COLUMN `shopping_list_item_id` BIGINT UNSIGNED NULL,
  ADD UNIQUE KEY `uq_inventory_receipt_line_posting_key` (`posting_key`);

-- Existing fully purchased lines were previously posted using their planned quantity.
-- Carry that recorded quantity forward so the new partial-receiving display starts accurately.
UPDATE `shopping_list_items`
SET `received_quantity` = COALESCE(`suggested_quantity`, `quantity`, 0),
    `actual_total_paid` = COALESCE(`actual_price_paid`, 0) * COALESCE(`suggested_quantity`, `quantity`, 0)
WHERE `purchased` = 1 AND `received_quantity` = 0;
