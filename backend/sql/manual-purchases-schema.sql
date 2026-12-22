-- Select the Swiss Side database and back up before running.
-- Existing tables are left unchanged.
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

\n