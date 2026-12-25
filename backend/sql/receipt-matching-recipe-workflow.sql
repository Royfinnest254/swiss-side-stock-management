-- Swiss Side receipt matching, purchase-unit conversion and recipe workflow additions.
-- Select the correct database and take a backup before running manually.
-- Statements are additive; existing inventory rows and records are retained.

CREATE TABLE IF NOT EXISTS inventory_suppliers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(180) NOT NULL,
  normalized_name VARCHAR(180) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inventory_supplier_normalized_name (normalized_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS item_supplier_aliases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  supplier_id BIGINT UNSIGNED NULL,
  supplier_scope BIGINT UNSIGNED NOT NULL DEFAULT 0,
  raw_name VARCHAR(180) NOT NULL,
  normalized_name VARCHAR(180) NOT NULL,
  department VARCHAR(64) NOT NULL,
  purchase_unit VARCHAR(50) NULL,
  conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1,
  target_source_table VARCHAR(64) NOT NULL,
  target_item_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_supplier_alias_scope (supplier_scope, normalized_name, department),
  KEY ix_supplier_alias_raw_name (raw_name),
  KEY ix_supplier_alias_normalized_name (normalized_name),
  KEY ix_supplier_alias_target (target_source_table, target_item_id),
  CONSTRAINT fk_supplier_alias_supplier FOREIGN KEY (supplier_id) REFERENCES inventory_suppliers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE inventory_receipts
  ADD COLUMN IF NOT EXISTS supplier_id BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS payment_method VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS edited_count INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_edited_by BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS last_edited_at DATETIME NULL,
  ADD KEY IF NOT EXISTS ix_inventory_receipts_supplier_id (supplier_id);

ALTER TABLE inventory_receipt_lines
  ADD COLUMN IF NOT EXISTS match_status VARCHAR(24) NOT NULL DEFAULT 'MATCHED',
  ADD COLUMN IF NOT EXISTS raw_receipt_name VARCHAR(180) NULL,
  ADD COLUMN IF NOT EXISTS matched_department VARCHAR(64) NULL,
  ADD COLUMN IF NOT EXISTS suggested_department VARCHAR(64) NULL,
  ADD COLUMN IF NOT EXISTS matched_item_id BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS edited_count INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_edited_by BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS last_edited_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS converted_stock_quantity DECIMAL(14,4) NULL,
  ADD COLUMN IF NOT EXISTS is_posted TINYINT(1) NOT NULL DEFAULT 0,
  ADD KEY IF NOT EXISTS ix_receipt_line_match_status (match_status, is_posted);

ALTER TABLE kitchen_items
  ADD COLUMN IF NOT EXISTS base_unit VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS default_purchase_unit VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1;
ALTER TABLE shop_items
  ADD COLUMN IF NOT EXISTS base_unit VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS default_purchase_unit VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1;
ALTER TABLE laundry_items
  ADD COLUMN IF NOT EXISTS base_unit VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS default_purchase_unit VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1;
ALTER TABLE spa_items
  ADD COLUMN IF NOT EXISTS base_unit VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS default_purchase_unit VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1;
ALTER TABLE gym_inventory
  ADD COLUMN IF NOT EXISTS base_unit VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS default_purchase_unit VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1;
ALTER TABLE supplies_items
  ADD COLUMN IF NOT EXISTS base_unit VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS default_purchase_unit VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1;
ALTER TABLE general_supplies
  ADD COLUMN IF NOT EXISTS base_unit VARCHAR(30) NULL,
  ADD COLUMN IF NOT EXISTS default_purchase_unit VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS conversion_factor DECIMAL(14,4) NOT NULL DEFAULT 1;

-- Normalize existing rows without changing quantity or price. Existing units remain the base unit.
UPDATE kitchen_items SET base_unit = unit WHERE base_unit IS NULL OR base_unit = '';
UPDATE shop_items SET base_unit = unit WHERE base_unit IS NULL OR base_unit = '';
UPDATE laundry_items SET base_unit = unit WHERE base_unit IS NULL OR base_unit = '';
UPDATE spa_items SET base_unit = unit WHERE base_unit IS NULL OR base_unit = '';
UPDATE gym_inventory SET base_unit = unit WHERE base_unit IS NULL OR base_unit = '';
UPDATE supplies_items SET base_unit = unit WHERE base_unit IS NULL OR base_unit = '';
UPDATE general_supplies SET base_unit = unit WHERE base_unit IS NULL OR base_unit = '';

UPDATE inventory_receipt_lines
SET suggested_department = matched_department
WHERE suggested_department IS NULL AND matched_department IS NOT NULL;

CREATE TABLE IF NOT EXISTS recipes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(180) NOT NULL,
  normalized_name VARCHAR(180) NOT NULL,
  category VARCHAR(80) NULL,
  base_servings DECIMAL(12,3) NOT NULL DEFAULT 1,
  notes TEXT NULL,
  is_sub_recipe TINYINT(1) NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recipe_normalized_name (normalized_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  recipe_id BIGINT UNSIGNED NOT NULL,
  source_table VARCHAR(64) NOT NULL DEFAULT 'kitchen_items',
  inventory_item_id BIGINT UNSIGNED NOT NULL,
  quantity DECIMAL(14,4) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recipe_ingredient (recipe_id, source_table, inventory_item_id),
  CONSTRAINT fk_recipe_ingredient_recipe FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS menu_slots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workspace_menu_name VARCHAR(120) NOT NULL,
  menu_date DATE NULL,
  meal_type VARCHAR(20) NOT NULL,
  dish_index SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  recipe_id BIGINT UNSIGNED NULL,
  guest_group_id VARCHAR(80) NOT NULL DEFAULT 'Main Camp',
  guest_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  override_json LONGTEXT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_menu_slot (workspace_menu_name, menu_date, meal_type, dish_index, guest_group_id),
  KEY ix_menu_slot_recipe (recipe_id),
  CONSTRAINT fk_menu_slot_recipe FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS menu_week_templates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  guest_group_id VARCHAR(80) NOT NULL DEFAULT 'Main Camp',
  document LONGTEXT NOT NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_week_template_name_group (name, guest_group_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
