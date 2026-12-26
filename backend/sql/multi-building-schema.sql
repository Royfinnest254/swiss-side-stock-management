-- Multi-building inventory schema.
-- Central Store is separate from buildings; existing stock without a confirmed location stays unassigned.
-- Staff add and name actual buildings in the app.
-- Run only after selecting the Swiss Side database in phpMyAdmin.

CREATE TABLE IF NOT EXISTS locations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  type ENUM('central','building') NOT NULL DEFAULT 'building',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_locations_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO locations (name,type)
SELECT 'Central Store','central'
FROM (SELECT COUNT(*) AS central_count FROM locations WHERE type='central') AS existing_central
WHERE existing_central.central_count=0;

CREATE TABLE IF NOT EXISTS inventory_location_balances (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source_table VARCHAR(64) NOT NULL,
  inventory_item_id BIGINT UNSIGNED NOT NULL,
  location_id BIGINT UNSIGNED NOT NULL,
  quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_inventory_location_balance (source_table,inventory_item_id,location_id),
  KEY ix_inventory_location_location (location_id,source_table),
  CONSTRAINT fk_inventory_location_balance_location FOREIGN KEY (location_id) REFERENCES locations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_transfers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  department VARCHAR(64) NOT NULL,
  source_table VARCHAR(64) NOT NULL,
  item_id BIGINT UNSIGNED NOT NULL,
  from_location_id BIGINT UNSIGNED NULL,
  to_location_id BIGINT UNSIGNED NOT NULL,
  quantity DECIMAL(14,3) NOT NULL,
  unit VARCHAR(50) NOT NULL,
  note VARCHAR(500) NULL,
  transferred_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_stock_transfer_date (created_at),
  KEY ix_stock_transfer_item (source_table,item_id),
  CONSTRAINT fk_stock_transfer_from FOREIGN KEY (from_location_id) REFERENCES locations(id),
  CONSTRAINT fk_stock_transfer_to FOREIGN KEY (to_location_id) REFERENCES locations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE kitchen_items ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE supplies_items ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE general_supplies ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE laundry_items ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE spa_items ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE gym_inventory ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE accommodation_house_items ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE kitchen_items ADD COLUMN IF NOT EXISTS deleted_at DATETIME NULL;
ALTER TABLE kitchen_items ADD COLUMN IF NOT EXISTS deleted_by INT NULL;
ALTER TABLE supplies_items ADD COLUMN IF NOT EXISTS deleted_at DATETIME NULL;
ALTER TABLE supplies_items ADD COLUMN IF NOT EXISTS deleted_by INT NULL;
ALTER TABLE general_supplies ADD COLUMN IF NOT EXISTS deleted_at DATETIME NULL;
ALTER TABLE general_supplies ADD COLUMN IF NOT EXISTS deleted_by INT NULL;
ALTER TABLE laundry_items ADD COLUMN IF NOT EXISTS deleted_at DATETIME NULL;
ALTER TABLE laundry_items ADD COLUMN IF NOT EXISTS deleted_by INT NULL;
ALTER TABLE spa_items ADD COLUMN IF NOT EXISTS deleted_at DATETIME NULL;
ALTER TABLE spa_items ADD COLUMN IF NOT EXISTS deleted_by INT NULL;
ALTER TABLE gym_inventory ADD COLUMN IF NOT EXISTS deleted_at DATETIME NULL;
ALTER TABLE gym_inventory ADD COLUMN IF NOT EXISTS deleted_by INT NULL;
ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS deleted_at DATETIME NULL;
ALTER TABLE shop_items ADD COLUMN IF NOT EXISTS deleted_by INT NULL;
ALTER TABLE inventory_receipts ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE needs ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE stock_count_sessions ADD COLUMN IF NOT EXISTS location_id BIGINT UNSIGNED NULL;
ALTER TABLE needs ADD COLUMN IF NOT EXISTS deleted_by INT NULL;
ALTER TABLE stock_transfers MODIFY COLUMN from_location_id BIGINT UNSIGNED NULL;



INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity)
SELECT 'kitchen_items',id,location_id,COALESCE(quantity,0) FROM kitchen_items WHERE location_id IS NOT NULL AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')<>'tracked';
INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity)
SELECT 'supplies_items',id,location_id,COALESCE(quantity,0) FROM supplies_items WHERE location_id IS NOT NULL AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')<>'tracked';
INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity)
SELECT 'general_supplies',id,location_id,COALESCE(quantity,0) FROM general_supplies WHERE location_id IS NOT NULL AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')<>'tracked';
INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity)
SELECT 'laundry_items',id,location_id,COALESCE(quantity,0) FROM laundry_items WHERE location_id IS NOT NULL AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')<>'tracked';
INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity)
SELECT 'spa_items',id,location_id,COALESCE(quantity,0) FROM spa_items WHERE location_id IS NOT NULL AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')<>'tracked';
INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity)
SELECT 'gym_inventory',id,location_id,COALESCE(quantity,0) FROM gym_inventory WHERE location_id IS NOT NULL AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')<>'tracked';
INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity)
SELECT 'shop_items',id,location_id,COALESCE(quantity,0) FROM shop_items WHERE location_id IS NOT NULL AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')<>'tracked';
