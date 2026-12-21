-- Swiss Side stock planning tables (standalone schema, not an application migration).
-- Run this manually against the correct MySQL database after taking a verified backup.
-- This creates planning tables and adds planning-only fields; it does not alter
-- existing department inventory tables.

CREATE TABLE IF NOT EXISTS inventory_planning_policies (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  source_table VARCHAR(64) NOT NULL,
  inventory_item_id BIGINT UNSIGNED NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  minimum_quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  target_quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  pack_size DECIMAL(14,3) NOT NULL DEFAULT 1,
  pack_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  guest_driven TINYINT(1) NOT NULL DEFAULT 0,
  quantity_at_max_occupancy DECIMAL(14,3) NULL,
  use_per_guest_night DECIMAL(14,5) NOT NULL DEFAULT 0,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_planning_policy_item (source_table, inventory_item_id),
  KEY ix_planning_policy_enabled (enabled, source_table)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Upgrade an existing planning table without changing inventory item records.
-- Select the Swiss Side database before running this script.
SET @weekly_quantity_column_exists := (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'inventory_planning_policies'
    AND COLUMN_NAME = 'quantity_at_max_occupancy'
);
SET @weekly_quantity_upgrade_sql := IF(
  @weekly_quantity_column_exists = 0,
  'ALTER TABLE inventory_planning_policies ADD COLUMN quantity_at_max_occupancy DECIMAL(14,3) NULL AFTER guest_driven',
  'SELECT 1'
);
PREPARE weekly_quantity_upgrade FROM @weekly_quantity_upgrade_sql;
EXECUTE weekly_quantity_upgrade;
DEALLOCATE PREPARE weekly_quantity_upgrade;

CREATE TABLE IF NOT EXISTS inventory_planning_periods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  period_key VARCHAR(40) NOT NULL,
  period_label VARCHAR(120) NOT NULL,
  expected_guests TINYINT UNSIGNED NULL,
  guest_nights DECIMAL(14,2) NOT NULL DEFAULT 0,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_planning_period_key (period_key),
  KEY ix_planning_period_dates (starts_on, ends_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Add the weekly guest field to an already-created planning periods table.
SET @expected_guests_column_exists := (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'inventory_planning_periods'
    AND COLUMN_NAME = 'expected_guests'
);
SET @expected_guests_upgrade_sql := IF(
  @expected_guests_column_exists = 0,
  'ALTER TABLE inventory_planning_periods ADD COLUMN expected_guests TINYINT UNSIGNED NULL AFTER period_label',
  'SELECT 1'
);
PREPARE expected_guests_upgrade FROM @expected_guests_upgrade_sql;
EXECUTE expected_guests_upgrade;
DEALLOCATE PREPARE expected_guests_upgrade;

-- Each named weekly shopping folder keeps its own inputs and department selection.
CREATE TABLE IF NOT EXISTS inventory_shopping_plan_settings (
  shopping_list_id BIGINT UNSIGNED NOT NULL,
  period_label VARCHAR(120) NOT NULL DEFAULT 'Next week',
  expected_guests TINYINT UNSIGNED NOT NULL DEFAULT 0,
  selected_departments TEXT NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (shopping_list_id),
  KEY ix_shopping_plan_guest_week (expected_guests, period_label)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_planning_incoming (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  source_table VARCHAR(64) NOT NULL,
  inventory_item_id BIGINT UNSIGNED NOT NULL,
  quantity_base_unit DECIMAL(14,3) NOT NULL,
  expected_on DATE NULL,
  reference_label VARCHAR(180) NULL,
  status ENUM('confirmed','received','cancelled') NOT NULL DEFAULT 'confirmed',
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_planning_incoming_item_status (source_table, inventory_item_id, status),
  KEY ix_planning_incoming_expected (expected_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_purchase_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  period_label VARCHAR(120) NOT NULL,
  guest_nights DECIMAL(14,2) NOT NULL DEFAULT 0,
  status ENUM('draft','approved','ordered','partially_received','received','cancelled') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NULL,
  approved_by BIGINT UNSIGNED NULL,
  approved_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_purchase_plan_status_created (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_purchase_plan_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plan_id BIGINT UNSIGNED NOT NULL,
  source_table VARCHAR(64) NULL,
  inventory_item_id BIGINT UNSIGNED NULL,
  item_name_snapshot VARCHAR(255) NOT NULL,
  department_snapshot VARCHAR(80) NOT NULL,
  unit_snapshot VARCHAR(30) NOT NULL,
  quantity_snapshot DECIMAL(14,3) NOT NULL DEFAULT 0,
  incoming_snapshot DECIMAL(14,3) NOT NULL DEFAULT 0,
  status_snapshot VARCHAR(32) NOT NULL,
  forecast_use DECIMAL(14,3) NOT NULL DEFAULT 0,
  projected_quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  suggested_packs DECIMAL(14,3) NOT NULL DEFAULT 0,
  suggested_quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  estimated_cost DECIMAL(14,2) NOT NULL DEFAULT 0,
  actual_quantity_received DECIMAL(14,3) NULL,
  actual_total_paid DECIMAL(14,2) NULL,
  line_status ENUM('proposed','included','excluded','ordered','partially_received','received','cancelled') NOT NULL DEFAULT 'proposed',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_purchase_plan_line_plan (plan_id),
  KEY ix_purchase_plan_line_item (source_table, inventory_item_id),
  CONSTRAINT fk_purchase_plan_line_header FOREIGN KEY (plan_id) REFERENCES inventory_purchase_plans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Persisted, human-reviewed receipt drafts. Receipt images are not stored.
-- A receipt can change stock only after its lines are matched and an admin posts it.
CREATE TABLE IF NOT EXISTS inventory_receipts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  supplier_name VARCHAR(180) NULL,
  receipt_number VARCHAR(120) NULL,
  receipt_title VARCHAR(120) NULL,
  folder_name VARCHAR(80) NULL,
  purchase_date DATE NULL,
  currency VARCHAR(12) NULL,
  subtotal DECIMAL(14,2) NULL,
  tax DECIMAL(14,2) NULL,
  total DECIMAL(14,2) NULL,
  status ENUM('draft','posted','cancelled') NOT NULL DEFAULT 'draft',
  extraction_model VARCHAR(100) NULL,
  created_by BIGINT UNSIGNED NULL,
  posted_by BIGINT UNSIGNED NULL,
  posted_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_inventory_receipts_supplier_ref (supplier_name, receipt_number),
  KEY ix_inventory_receipts_folder_created (folder_name, created_at),
  KEY ix_inventory_receipts_status_date (status, purchase_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_receipt_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  receipt_id BIGINT UNSIGNED NOT NULL,
  extracted_name VARCHAR(180) NOT NULL,
  extracted_quantity DECIMAL(14,3) NULL,
  extracted_unit VARCHAR(50) NULL,
  unit_price DECIMAL(14,2) NULL,
  line_total DECIMAL(14,2) NULL,
  raw_text VARCHAR(250) NULL,
  confidence DECIMAL(5,4) NOT NULL DEFAULT 0,
  source_table VARCHAR(64) NULL,
  inventory_item_id BIGINT UNSIGNED NULL,
  accepted_quantity DECIMAL(14,3) NULL,
  accepted_unit VARCHAR(30) NULL,
  is_excluded TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_inventory_receipt_line_parent (receipt_id),
  KEY ix_inventory_receipt_line_match (source_table, inventory_item_id),
  CONSTRAINT fk_inventory_receipt_line_header FOREIGN KEY (receipt_id) REFERENCES inventory_receipts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory_receipt_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  receipt_id BIGINT UNSIGNED NOT NULL,
  reviewed_by BIGINT UNSIGNED NOT NULL,
  reviewed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inventory_receipt_review (receipt_id),
  CONSTRAINT fk_inventory_receipt_review_header FOREIGN KEY (receipt_id) REFERENCES inventory_receipts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
