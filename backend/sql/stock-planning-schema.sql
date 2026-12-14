-- Swiss Side stock count and operational purchase planning
-- Safe to run more than once. This creates storage only; it does not insert demo data
-- or change existing inventory quantities.

CREATE TABLE IF NOT EXISTS stocktake_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(160) NOT NULL,
  count_date DATE NOT NULL,
  scope_department VARCHAR(100) NOT NULL DEFAULT 'all',
  status ENUM('draft', 'counting', 'review', 'posted', 'cancelled') NOT NULL DEFAULT 'draft',
  notes TEXT NULL,
  started_by BIGINT UNSIGNED NULL,
  posted_by BIGINT UNSIGNED NULL,
  posted_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_stocktake_date_status (count_date, status),
  KEY idx_stocktake_department (scope_department)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stocktake_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  stocktake_id BIGINT UNSIGNED NOT NULL,
  source_table VARCHAR(64) NOT NULL,
  inventory_item_id BIGINT UNSIGNED NOT NULL,
  item_name_snapshot VARCHAR(255) NOT NULL,
  department_snapshot VARCHAR(100) NOT NULL,
  unit_snapshot VARCHAR(80) NULL,
  book_quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  counted_quantity DECIMAL(14,3) NULL,
  variance_quantity DECIMAL(14,3) NULL,
  status ENUM('pending', 'counted', 'reviewed') NOT NULL DEFAULT 'pending',
  counted_by BIGINT UNSIGNED NULL,
  counted_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stocktake_inventory_item (stocktake_id, source_table, inventory_item_id),
  KEY idx_stocktake_line_item (source_table, inventory_item_id),
  KEY idx_stocktake_line_status (stocktake_id, status),
  CONSTRAINT fk_stocktake_lines_session FOREIGN KEY (stocktake_id)
    REFERENCES stocktake_sessions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS operational_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  stocktake_id BIGINT UNSIGNED NULL,
  name VARCHAR(160) NOT NULL,
  scope_department VARCHAR(100) NOT NULL DEFAULT 'all',
  status ENUM('draft', 'review', 'approved', 'closed', 'cancelled') NOT NULL DEFAULT 'draft',
  started_on DATE NOT NULL,
  need_by_date DATE NULL,
  notes TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  approved_by BIGINT UNSIGNED NULL,
  approved_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_operational_plans_status_date (status, started_on),
  KEY idx_operational_plans_department (scope_department),
  CONSTRAINT fk_operational_plans_stocktake FOREIGN KEY (stocktake_id)
    REFERENCES stocktake_sessions (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS operational_plan_sources (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plan_id BIGINT UNSIGNED NOT NULL,
  source_type ENUM('routine', 'guest_bookings', 'event_group', 'manual_request', 'low_stock', 'other') NOT NULL,
  source_label VARCHAR(160) NULL,
  period_start DATE NULL,
  period_end DATE NULL,
  people_count INT UNSIGNED NULL,
  service_count INT UNSIGNED NULL,
  source_reference VARCHAR(190) NULL,
  notes TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_operational_sources_plan (plan_id),
  KEY idx_operational_sources_type (source_type),
  CONSTRAINT fk_operational_sources_plan FOREIGN KEY (plan_id)
    REFERENCES operational_plans (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS operational_plan_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plan_id BIGINT UNSIGNED NOT NULL,
  line_origin ENUM('inventory', 'one_time') NOT NULL DEFAULT 'inventory',
  source_table VARCHAR(64) NULL,
  inventory_item_id BIGINT UNSIGNED NULL,
  item_name_snapshot VARCHAR(255) NOT NULL,
  department_snapshot VARCHAR(100) NULL,
  unit_snapshot VARCHAR(80) NULL,
  on_hand_snapshot DECIMAL(14,3) NOT NULL DEFAULT 0,
  incoming_quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  minimum_snapshot DECIMAL(14,3) NULL,
  target_snapshot DECIMAL(14,3) NULL,
  suggested_quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  approved_quantity DECIMAL(14,3) NULL,
  decision ENUM('pending', 'buy', 'hold', 'skip') NOT NULL DEFAULT 'pending',
  reason TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_operational_lines_plan (plan_id, decision),
  KEY idx_operational_lines_inventory (source_table, inventory_item_id),
  CONSTRAINT fk_operational_lines_plan FOREIGN KEY (plan_id)
    REFERENCES operational_plans (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS operational_plan_line_needs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plan_line_id BIGINT UNSIGNED NOT NULL,
  source_id BIGINT UNSIGNED NOT NULL,
  demand_quantity DECIMAL(14,3) NOT NULL DEFAULT 0,
  unit_snapshot VARCHAR(80) NULL,
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_plan_line_need_source (plan_line_id, source_id),
  KEY idx_plan_line_needs_source (source_id),
  CONSTRAINT fk_plan_line_needs_line FOREIGN KEY (plan_line_id)
    REFERENCES operational_plan_lines (id) ON DELETE CASCADE,
  CONSTRAINT fk_plan_line_needs_source FOREIGN KEY (source_id)
    REFERENCES operational_plan_sources (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
