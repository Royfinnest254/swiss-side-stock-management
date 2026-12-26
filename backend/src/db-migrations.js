const pool = require('./db');

async function tableExists(table) {
  try {
    const [rows] = await pool.query('SHOW TABLES LIKE ?', [table]);
    return rows.length > 0;
  } catch (err) {
    console.error(`Error checking if table ${table} exists:`, err.message);
    return false;
  }
}

async function getExistingColumns(table) {
  try {
    const [rows] = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
    return rows.map(r => r.Field.toLowerCase());
  } catch (err) {
    console.error(`Error getting columns for ${table}:`, err.message);
    return [];
  }
}

async function addColumnIfMissing(table, column, definition, afterColumn = null) {
  const existingCols = await getExistingColumns(table);
  if (existingCols.includes(column.toLowerCase())) {
    return;
  }

  let sql = `ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`;
  if (afterColumn) {
    sql += ` AFTER \`${afterColumn}\``;
  }

  try {
    await pool.query(sql);
    console.log(`[AutoMigration] Added column "${column}" to table "${table}".`);
  } catch (err) {
    console.error(`[AutoMigration ERROR] Failed to add column "${column}" to table "${table}":`, err.message);
  }
}

async function ensureDecimalColumn(table, column) {
  const [rows] = await pool.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
  if (!rows.length || /^decimal\(12,3\)/i.test(rows[0].Type)) return;

  const col = rows[0];
  const nullable = col.Null === 'YES' ? 'NULL' : 'NOT NULL';
  const defaultValue = col.Default == null
    ? ''
    : ` DEFAULT ${Number.isFinite(Number(col.Default)) ? Number(col.Default).toFixed(3) : `'${String(col.Default).replace(/'/g, "''")}'`}`;
  try {
    await pool.query(`ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` DECIMAL(12,3) ${nullable}${defaultValue}`);
    console.log(`[AutoMigration] Changed ${table}.${column} to DECIMAL(12,3).`);
  } catch (err) {
    console.error(`[AutoMigration ERROR] Failed to adjust ${table}.${column}:`, err.message);
  }
}

async function runAutoMigrations() {
  console.log('[AutoMigration] Checking database schema health...');

  try {
    // Multi-building inventory: keep the catalogue item ID stable and store
    // physical quantities per location in a separate balance table.
    await pool.query(`CREATE TABLE IF NOT EXISTS locations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      type ENUM('central','building') NOT NULL DEFAULT 'building',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_locations_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    // Central Store is the only predefined place. Staff create actual buildings
    // from the UI because the property may have any number and naming scheme.
    const [[centralLocation]]=await pool.query("SELECT id FROM locations WHERE type='central' LIMIT 1");
    if(!centralLocation)await pool.query("INSERT INTO locations (name,type) VALUES ('Central Store','central')");
    await pool.query(`CREATE TABLE IF NOT EXISTS inventory_location_balances (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await pool.query(`CREATE TABLE IF NOT EXISTS stock_transfers (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      department VARCHAR(64) NOT NULL,
      source_table VARCHAR(64) NOT NULL,
      item_id BIGINT UNSIGNED NOT NULL,
      from_location_id BIGINT UNSIGNED NOT NULL,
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [transferFromColumn]=await pool.query("SHOW COLUMNS FROM stock_transfers LIKE 'from_location_id'");
    if(transferFromColumn[0]?.Null!=='YES')await pool.query('ALTER TABLE stock_transfers MODIFY COLUMN from_location_id BIGINT UNSIGNED NULL');
    const locationTables = ['kitchen_items','supplies_items','general_supplies','laundry_items','spa_items','gym_inventory','accommodation_house_items','shop_items','gym_items','room_items'];
    const balanceTables = ['kitchen_items','supplies_items','general_supplies','laundry_items','spa_items','gym_inventory','shop_items'];
    for (const table of locationTables) {
      if (!(await tableExists(table))) continue;
      await addColumnIfMissing(table, 'location_id', 'BIGINT UNSIGNED NULL');
      await addColumnIfMissing(table, 'deleted_at', 'DATETIME NULL');
      await addColumnIfMissing(table, 'deleted_by', 'INT NULL');
      try {
        // Leave legacy stock without a physical location unassigned. Staff will
        // create the correct buildings and assign it from the inventory screen.
        if (!balanceTables.includes(table)) continue;
        await pool.query(`INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity)
          SELECT ?,i.id,i.location_id,COALESCE(i.quantity,0) FROM \`${table}\` i
          WHERE COALESCE(i.is_folder,0)=0 AND COALESCE(i.item_type,'stocked')<>'tracked' AND i.location_id IS NOT NULL`, [table]);
      } catch (err) { console.error(`[AutoMigration ERROR] Failed to seed location balances for ${table}:`, err.message); }
    }
    if (await tableExists('inventory_receipts')) {
      await addColumnIfMissing('inventory_receipts', 'location_id', 'BIGINT UNSIGNED NULL');
    }
    if (await tableExists('needs')) {
      await addColumnIfMissing('needs', 'location_id', 'BIGINT UNSIGNED NULL');
      await addColumnIfMissing('needs', 'deleted_by', 'INT NULL');
    }
    if (await tableExists('transactions')) {
      await addColumnIfMissing('transactions', 'location_id', 'BIGINT UNSIGNED NULL');
    }
    if (await tableExists('stock_count_sessions')) await addColumnIfMissing('stock_count_sessions', 'location_id', 'BIGINT UNSIGNED NULL');

    // 1. Align Users table
    if (await tableExists('users')) {
      await addColumnIfMissing('users', 'display_name', 'VARCHAR(100) DEFAULT NULL');
      await addColumnIfMissing('users', 'profile_photo', 'VARCHAR(255) DEFAULT NULL');
      await addColumnIfMissing('users', 'phone', 'VARCHAR(30) DEFAULT NULL');
      await addColumnIfMissing('users', 'job_title', 'VARCHAR(100) DEFAULT NULL');
      await addColumnIfMissing('users', 'reset_token', 'VARCHAR(128) DEFAULT NULL');
      await addColumnIfMissing('users', 'reset_token_expiry', 'DATETIME DEFAULT NULL');
      await addColumnIfMissing('users', 'invite_token', 'VARCHAR(255) DEFAULT NULL');
      await addColumnIfMissing('users', 'invite_token_expiry', 'DATETIME DEFAULT NULL');
      await addColumnIfMissing('users', 'is_active', 'TINYINT(1) DEFAULT 1');
      await addColumnIfMissing('users', 'invited_at', 'DATETIME DEFAULT NULL');
      await addColumnIfMissing('users', 'deleted_at', 'DATETIME DEFAULT NULL');
      await addColumnIfMissing('users', 'deleted_by', 'INT DEFAULT NULL');
      await addColumnIfMissing('users', 'failed_attempts', 'INT DEFAULT 0');
      await addColumnIfMissing('users', 'lock_until', 'BIGINT DEFAULT NULL');
    }

    // 2. Align Needs table
    if (await tableExists('needs')) {
      try {
        await pool.query(
          "ALTER TABLE `needs` MODIFY COLUMN `status` ENUM('pending', 'approved', 'ordered', 'fulfilled', 'dismissed') DEFAULT 'pending'"
        );
      } catch (err) {
        // Enums might fail if duplicate or values incompatible, but modify is safe to try
      }
      await addColumnIfMissing('needs', 'request_type', 'VARCHAR(100) NULL');
      await addColumnIfMissing('needs', 'urgency', 'VARCHAR(100) NULL');
      await addColumnIfMissing('needs', 'requestor_user_id', 'INT NULL');
      await addColumnIfMissing('needs', 'estimated_price', 'DECIMAL(10,2) NULL');
      await addColumnIfMissing('needs', 'currency', "VARCHAR(10) DEFAULT 'KSH'");
      await addColumnIfMissing('needs', 'approved_by', 'INT NULL');
      await addColumnIfMissing('needs', 'approved_at', 'DATETIME NULL');
      await addColumnIfMissing('needs', 'is_active', 'TINYINT(1) DEFAULT 1');
      await addColumnIfMissing('needs', 'deleted_at', 'DATETIME NULL');
    }

    // 3. Align other Inventory Tables
    if (await tableExists('kitchen_items')) {
      await addColumnIfMissing('kitchen_items', 'notes', 'TEXT NULL');
      await addColumnIfMissing('kitchen_items', 'status', "VARCHAR(50) DEFAULT 'ok'");
      await addColumnIfMissing('kitchen_items', 'storage_area', 'VARCHAR(120) NULL');
    }
    if (await tableExists('spa_items')) {
      await addColumnIfMissing('spa_items', 'notes', 'TEXT NULL');
      await addColumnIfMissing('spa_items', 'status', "VARCHAR(50) DEFAULT 'ok'");
    }
    if (await tableExists('shop_items')) {
      await addColumnIfMissing('shop_items', 'notes', 'TEXT NULL');
      try {
        // 1. Modify category column to VARCHAR(100) first to support the new categories
        await pool.query(
          "ALTER TABLE `shop_items` MODIFY COLUMN `category` VARCHAR(100) NOT NULL DEFAULT 'Office Supplies'"
        );
        console.log('[AutoMigration] Converted shop_items category to VARCHAR(100).');

        // 2. Set default category to 'Office Supplies' for empty/invalid categories
        await pool.query(
          "UPDATE `shop_items` SET `category` = 'Office Supplies' WHERE `category` = '' OR `category` IS NULL"
        );

        // 3. Update categories based on item names (Merchandise)
        await pool.query(`
          UPDATE \`shop_items\` 
          SET \`category\` = 'Merchandise' 
          WHERE \`name\` LIKE '%shirt%' 
             OR \`name\` LIKE '%logo%' 
             OR \`name\` LIKE '%shoe%' 
             OR \`name\` LIKE '%helmet%' 
             OR \`name\` LIKE '%pedal%'
        `);

        // 4. Update categories based on item names (Office Supplies)
        await pool.query(`
          UPDATE \`shop_items\` 
          SET \`category\` = 'Office Supplies' 
          WHERE \`name\` LIKE '%desk%' 
             OR \`name\` LIKE '%chair%' 
             OR \`name\` LIKE '%bench%' 
             OR \`name\` LIKE '%table%' 
             OR \`name\` LIKE '%hanger%' 
             OR \`name\` LIKE '%toolbox%' 
             OR \`name\` LIKE '%oil%' 
             OR \`name\` LIKE '%grease%' 
             OR \`name\` LIKE '%lock%' 
             OR \`name\` LIKE '%bike%' 
             OR \`name\` LIKE '%rondo%' 
             OR \`name\` LIKE '%scott%' 
             OR \`name\` LIKE '%giant%' 
             OR \`name\` LIKE '%talon%' 
             OR \`name\` LIKE '%asylum%' 
             OR \`name\` LIKE '%washing%' 
             OR \`name\` LIKE '%bicycle%'
        `);

        // 5. Align notes/legacy descriptions
        await pool.query(
          "UPDATE `shop_items` SET `notes` = 'Office Supplies' WHERE `notes` IN ('Shop supplies', 'Shop/Bike supplies')"
        );
        await pool.query(
          "UPDATE `shop_items` SET `notes` = 'Office Supplies / Maintenance tools' WHERE `notes` = 'Shop supplies / Maintenance tools'"
        );
        await pool.query(
          "UPDATE `shop_items` SET `notes` = 'Merchandise' WHERE `notes` IN ('Shop Merchandise', 'Shop merchandise', 'Shop merchendise')"
        );
        console.log('[AutoMigration] Aligned categories and notes in "shop_items".');
      } catch (err) {
        console.error('[AutoMigration ERROR] Failed to align categories in "shop_items":', err.message);
      }
    }

    // Clean up whitespaces from all item names across tables
    const tablesToTrim = ['kitchen_items', 'spa_items', 'shop_items', 'laundry_items', 'gym_inventory', 'supplies_items'];
    for (const table of tablesToTrim) {
      if (await tableExists(table)) {
        try {
          await pool.query(`UPDATE \`${table}\` SET \`name\` = TRIM(\`name\`) WHERE \`name\` != TRIM(\`name\`)`);
          console.log(`[AutoMigration] Trimmed trailing/leading whitespaces from "${table}".`);
        } catch (err) {
          console.error(`[AutoMigration ERROR] Failed to trim "${table}":`, err.message);
        }
      }
    }
    if (await tableExists('supplies_items')) {
      await addColumnIfMissing('supplies_items', 'category', "VARCHAR(100) DEFAULT 'Other'");
      await addColumnIfMissing('supplies_items', 'notes', 'TEXT NULL');
    }

    // Keep measured inventory quantities to three decimal places and retain
    // the optional amount left in one opened package for each stock item.
    const quantityTables = [
      ['kitchen_items', 'kitchen_transactions'],
      ['spa_items', 'spa_transactions'],
      ['shop_items', 'shop_transactions'],
      ['laundry_items', 'laundry_transactions'],
      ['gym_inventory', 'gym_transactions'],
      ['supplies_items', 'supplies_transactions'],
      ['general_supplies', null],
    ];
    for (const [itemTable] of quantityTables) {
      if (await tableExists(itemTable)) {
        await addColumnIfMissing(itemTable, 'item_type', "VARCHAR(30) NOT NULL DEFAULT 'stocked'");
        await addColumnIfMissing(itemTable, 'auto_reorder_enabled', 'TINYINT(1) NOT NULL DEFAULT 0');
        await addColumnIfMissing(itemTable, 'reorder_target', 'DECIMAL(12,3) NULL DEFAULT NULL');
      }
    }
    for (const [itemTable, transactionTable] of quantityTables) {
      if (await tableExists(itemTable)) {
        await addColumnIfMissing(itemTable, 'opened_quantity_remaining', 'DECIMAL(12,3) NULL DEFAULT NULL');
        await addColumnIfMissing(itemTable, 'kg_on_hand', 'DECIMAL(12,3) NULL DEFAULT NULL');
        // Stock adjustment routes update these timestamps across inventory modules.
        await addColumnIfMissing(itemTable, 'last_withdrawn_at', 'DATETIME NULL');
        await addColumnIfMissing(itemTable, 'last_restocked_at', 'DATETIME NULL');
        await ensureDecimalColumn(itemTable, 'quantity');
        await ensureDecimalColumn(itemTable, 'reorder_level');
      }
      if (transactionTable && await tableExists(transactionTable)) {
        await ensureDecimalColumn(transactionTable, 'quantity');
        await addColumnIfMissing(transactionTable, 'unit', 'VARCHAR(50) DEFAULT NULL');
        await addColumnIfMissing(transactionTable, 'unit_price_paid', 'DECIMAL(10,2) NULL');
        await addColumnIfMissing(transactionTable, 'staff_member_name', 'VARCHAR(100) NULL');
        try {
          await pool.query(
            `UPDATE \`${transactionTable}\` t JOIN \`${itemTable}\` i ON i.id = t.item_id SET t.unit = i.unit WHERE t.unit IS NULL OR t.unit = ''`
          );
          await pool.query(
            `UPDATE \`${transactionTable}\` t JOIN users u ON u.id = t.action_by SET t.staff_member_name = COALESCE(NULLIF(u.display_name, ''), u.email) WHERE t.staff_member_name IS NULL OR t.staff_member_name = ''`
          );
        } catch (err) {
          console.error(`[AutoMigration ERROR] Failed to backfill ${transactionTable} transaction details:`, err.message);
        }
      }
    }
    if (await tableExists('transactions')) {
      await ensureDecimalColumn('transactions', 'quantity');
      await addColumnIfMissing('transactions', 'staff_member_name', 'VARCHAR(100) NULL');
      await addColumnIfMissing('transactions', 'recorded_by_user_id', 'INT NULL');
      try {
        await pool.query(
          "UPDATE transactions SET staff_member_name = person WHERE (staff_member_name IS NULL OR staff_member_name = '') AND item_source = 'general_supplies' AND person IS NOT NULL"
        );
      } catch (err) {
        console.error('[AutoMigration ERROR] Failed to backfill generic transaction staff names:', err.message);
      }
    }
    if (await tableExists('laundry_items')) {
      await addColumnIfMissing('laundry_items', 'notes', 'TEXT NULL');
      try {
        await pool.query(
          "ALTER TABLE `laundry_items` MODIFY COLUMN `category` VARCHAR(100) NOT NULL DEFAULT 'other'"
        );
        console.log('[AutoMigration] Converted laundry_items category to VARCHAR(100).');
      } catch (err) {
        console.error('[AutoMigration ERROR] Failed to modify laundry_items category:', err.message);
      }
    }

    // 3.5 Align Maintenance Tables (Kitchen, Spa, Gym, Room)
    const maintTables = ['kitchen_maintenance', 'gym_maintenance', 'spa_maintenance', 'room_maintenance'];
    for (const table of maintTables) {
      if (await tableExists(table)) {
        await addColumnIfMissing(table, 'resolution_notes', 'TEXT NULL');
        await addColumnIfMissing(table, 'technician_name', 'VARCHAR(150) DEFAULT NULL');
        await addColumnIfMissing(table, 'resolved_at', 'DATETIME DEFAULT NULL');
        await addColumnIfMissing(table, 'item_ids', 'JSON DEFAULT NULL');
      }
    }

    if (await tableExists('shop_transactions')) {
      try {
        await pool.query(
          "ALTER TABLE `shop_transactions` MODIFY COLUMN `action` ENUM('withdraw', 'restock', 'added', 'edited', 'condition_update') NOT NULL"
        );
        console.log('[AutoMigration] Aligned ENUM values for "shop_transactions".');
      } catch (err) {
        console.error('[AutoMigration ERROR] Failed to align ENUM for "shop_transactions":', err.message);
      }
    }

    // 4. Create and align shopping_lists table
    if (!(await tableExists('shopping_lists'))) {
      try {
        await pool.query(`
          CREATE TABLE \`shopping_lists\` (
            \`id\` INT AUTO_INCREMENT PRIMARY KEY,
            \`name\` VARCHAR(255) NOT NULL,
            \`status\` ENUM('Draft', 'Ordered', 'Completed', 'Archived') NOT NULL DEFAULT 'Draft',
            \`completed_at\` DATETIME DEFAULT NULL,
            \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        console.log('[AutoMigration] Created table "shopping_lists".');
      } catch (err) {
        console.error('[AutoMigration ERROR] Failed to create table "shopping_lists":', err.message);
      }
    } else {
      await addColumnIfMissing('shopping_lists', 'completed_at', 'DATETIME DEFAULT NULL');
    }
    await addColumnIfMissing('shopping_lists', 'list_type', "VARCHAR(30) NOT NULL DEFAULT 'manual'");
    await addColumnIfMissing('shopping_lists', 'last_synced_at', 'DATETIME DEFAULT NULL');

    // 5. Create and align shopping_list_items table
    if (!(await tableExists('shopping_list_items'))) {
      try {
        await pool.query(`
          CREATE TABLE \`shopping_list_items\` (
            \`id\` INT AUTO_INCREMENT PRIMARY KEY,
            \`list_id\` INT DEFAULT NULL,
            \`name\` VARCHAR(255) NOT NULL,
            \`department\` VARCHAR(100) DEFAULT NULL,
            \`suggested_quantity\` DECIMAL(10,2) DEFAULT NULL,
            \`unit\` VARCHAR(50) DEFAULT NULL,
            \`price_per_unit\` DECIMAL(10,2) DEFAULT NULL,
            \`total_cost\` DECIMAL(10,2) DEFAULT NULL,
            \`is_manual\` TINYINT(1) DEFAULT 1,
            \`notes\` TEXT DEFAULT NULL,
            \`purchased\` TINYINT(1) DEFAULT 0,
            \`purchased_by\` INT DEFAULT NULL,
            \`purchased_at\` DATETIME DEFAULT NULL,
            \`actual_price_paid\` DECIMAL(10,2) DEFAULT NULL,
            \`module\` VARCHAR(50) DEFAULT NULL,
            \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (\`list_id\`) REFERENCES \`shopping_lists\`(\`id\`) ON DELETE CASCADE
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        console.log('[AutoMigration] Created table "shopping_list_items".');
      } catch (err) {
        console.error('[AutoMigration ERROR] Failed to create table "shopping_list_items":', err.message);
      }
    } else {
      await addColumnIfMissing('shopping_list_items', 'list_id', 'INT DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'department', 'VARCHAR(100) DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'suggested_quantity', 'DECIMAL(10,2) DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'price_per_unit', 'DECIMAL(10,2) DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'total_cost', 'DECIMAL(10,2) DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'is_manual', 'TINYINT(1) DEFAULT 1');
      await addColumnIfMissing('shopping_list_items', 'notes', 'TEXT DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'purchased', 'TINYINT(1) DEFAULT 0');
      await addColumnIfMissing('shopping_list_items', 'purchased_by', 'INT DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'purchased_at', 'DATETIME DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'actual_price_paid', 'DECIMAL(10,2) DEFAULT NULL');
      await addColumnIfMissing('shopping_list_items', 'module', 'VARCHAR(50) DEFAULT NULL');
    }
    await addColumnIfMissing('shopping_list_items', 'inventory_item_id', 'INT DEFAULT NULL');
    await addColumnIfMissing('shopping_list_items', 'source_table', 'VARCHAR(50) DEFAULT NULL');
    await addColumnIfMissing('shopping_list_items', 'is_edited', 'TINYINT(1) NOT NULL DEFAULT 0');
    await addColumnIfMissing('shopping_list_items', 'is_included', 'TINYINT(1) NOT NULL DEFAULT 1');
    if (await tableExists('shopping_list_items')) {
      await ensureDecimalColumn('shopping_list_items', 'suggested_quantity');
    }

    await pool.query(`CREATE TABLE IF NOT EXISTS usage_trackers (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      category VARCHAR(100) DEFAULT NULL,
      location VARCHAR(120) DEFAULT NULL,
      unit VARCHAR(30) NOT NULL,
      entry_mode ENUM('meter', 'period') NOT NULL DEFAULT 'meter',
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_by INT DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_usage_trackers_active (is_active),
      INDEX idx_usage_trackers_name (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await pool.query(`CREATE TABLE IF NOT EXISTS usage_entries (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tracker_id INT NOT NULL,
      recorded_on DATE NOT NULL,
      value DECIMAL(14,3) NOT NULL,
      note TEXT DEFAULT NULL,
      entered_by INT DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_usage_entries_tracker_date (tracker_id, recorded_on),
      CONSTRAINT fk_usage_entries_tracker FOREIGN KEY (tracker_id) REFERENCES usage_trackers(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    // Receipt matching, canonical stock units and the relational recipe model.
    // These additions are deliberately additive so existing stock and workspace data remain valid.
    await pool.query(`CREATE TABLE IF NOT EXISTS inventory_suppliers (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(180) NOT NULL,
      normalized_name VARCHAR(180) NOT NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 1,
      created_by BIGINT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_inventory_supplier_normalized_name (normalized_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await pool.query(`CREATE TABLE IF NOT EXISTS item_supplier_aliases (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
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
      UNIQUE KEY uq_supplier_alias_scope (supplier_scope, normalized_name, department),
      KEY ix_supplier_alias_raw_name (raw_name),
      KEY ix_supplier_alias_normalized_name (normalized_name),
      KEY ix_supplier_alias_target (target_source_table, target_item_id),
      CONSTRAINT fk_supplier_alias_supplier FOREIGN KEY (supplier_id) REFERENCES inventory_suppliers(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await addColumnIfMissing('item_supplier_aliases', 'purchase_unit', 'VARCHAR(50) NULL');
    await addColumnIfMissing('item_supplier_aliases', 'conversion_factor', 'DECIMAL(14,4) NOT NULL DEFAULT 1');

    if (await tableExists('inventory_receipts')) {
      await addColumnIfMissing('inventory_receipts', 'supplier_id', 'BIGINT UNSIGNED NULL');
      await addColumnIfMissing('inventory_receipts', 'payment_method', 'VARCHAR(40) NULL');
      await addColumnIfMissing('inventory_receipts', 'notes', 'TEXT NULL');
      await addColumnIfMissing('inventory_receipts', 'edited_count', 'INT UNSIGNED NOT NULL DEFAULT 0');
      await addColumnIfMissing('inventory_receipts', 'last_edited_by', 'BIGINT UNSIGNED NULL');
      await addColumnIfMissing('inventory_receipts', 'last_edited_at', 'DATETIME NULL');
    }
    if (await tableExists('inventory_receipt_lines')) {
      await addColumnIfMissing('inventory_receipt_lines', 'match_status', "VARCHAR(24) NOT NULL DEFAULT 'MATCHED'");
      await addColumnIfMissing('inventory_receipt_lines', 'raw_receipt_name', 'VARCHAR(180) NULL');
      await addColumnIfMissing('inventory_receipt_lines', 'matched_department', 'VARCHAR(64) NULL');
      await addColumnIfMissing('inventory_receipt_lines', 'suggested_department', 'VARCHAR(64) NULL');
      await addColumnIfMissing('inventory_receipt_lines', 'matched_item_id', 'BIGINT UNSIGNED NULL');
      await addColumnIfMissing('inventory_receipt_lines', 'edited_count', 'INT UNSIGNED NOT NULL DEFAULT 0');
      await addColumnIfMissing('inventory_receipt_lines', 'last_edited_by', 'BIGINT UNSIGNED NULL');
      await addColumnIfMissing('inventory_receipt_lines', 'last_edited_at', 'DATETIME NULL');
      await addColumnIfMissing('inventory_receipt_lines', 'conversion_factor', 'DECIMAL(14,4) NOT NULL DEFAULT 1');
      await addColumnIfMissing('inventory_receipt_lines', 'converted_stock_quantity', 'DECIMAL(14,4) NULL');
      await addColumnIfMissing('inventory_receipt_lines', 'is_posted', 'TINYINT(1) NOT NULL DEFAULT 0');
      try {
        await pool.query("UPDATE inventory_receipt_lines SET raw_receipt_name=extracted_name WHERE raw_receipt_name IS NULL");
        await pool.query("UPDATE inventory_receipt_lines SET matched_item_id=inventory_item_id WHERE matched_item_id IS NULL AND inventory_item_id IS NOT NULL");
        await pool.query("UPDATE inventory_receipt_lines SET match_status=CASE WHEN is_excluded=1 THEN 'EXCLUDED' WHEN inventory_item_id IS NULL THEN 'UNLISTED' ELSE 'MATCHED' END");
        await pool.query("UPDATE inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id SET l.is_posted=1 WHERE r.status='posted' AND l.match_status='MATCHED'");
        await pool.query("UPDATE inventory_receipt_lines SET converted_stock_quantity=accepted_quantity WHERE converted_stock_quantity IS NULL AND accepted_quantity IS NOT NULL");
        await pool.query("UPDATE inventory_receipt_lines SET matched_department=CASE source_table WHEN 'kitchen_items' THEN 'Kitchen' WHEN 'shop_items' THEN 'Shop' WHEN 'laundry_items' THEN 'Laundry' WHEN 'spa_items' THEN 'Spa' WHEN 'gym_inventory' THEN 'Gym' WHEN 'supplies_items' THEN 'Supplies' WHEN 'general_supplies' THEN 'General Supplies' ELSE matched_department END WHERE matched_department IS NULL");
        await pool.query("UPDATE inventory_receipt_lines SET suggested_department=matched_department WHERE suggested_department IS NULL AND matched_department IS NOT NULL");
      } catch (err) {
        console.error('[AutoMigration ERROR] Failed to backfill receipt matching fields:', err.message);
      }
    }
    const unitTables = ['kitchen_items', 'shop_items', 'laundry_items', 'spa_items', 'gym_inventory', 'supplies_items', 'general_supplies'];
    for (const table of unitTables) {
      if (!(await tableExists(table))) continue;
      await addColumnIfMissing(table, 'base_unit', 'VARCHAR(30) NULL');
      await addColumnIfMissing(table, 'default_purchase_unit', 'VARCHAR(50) NULL');
      await addColumnIfMissing(table, 'conversion_factor', 'DECIMAL(14,4) NOT NULL DEFAULT 1');
      try { await pool.query(`UPDATE \`${table}\` SET base_unit=unit WHERE base_unit IS NULL OR base_unit=''`); }
      catch (err) { console.error(`[AutoMigration ERROR] Failed to set ${table}.base_unit:`, err.message); }
    }
    await pool.query(`CREATE TABLE IF NOT EXISTS recipes (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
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
      UNIQUE KEY uq_recipe_normalized_name (normalized_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await pool.query(`CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      recipe_id BIGINT UNSIGNED NOT NULL,
      source_table VARCHAR(64) NOT NULL DEFAULT 'kitchen_items',
      inventory_item_id BIGINT UNSIGNED NOT NULL,
      quantity DECIMAL(14,4) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_recipe_ingredient (recipe_id, source_table, inventory_item_id),
      CONSTRAINT fk_recipe_ingredient_recipe FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await pool.query(`CREATE TABLE IF NOT EXISTS menu_slots (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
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
      UNIQUE KEY uq_menu_slot (workspace_menu_name, menu_date, meal_type, dish_index, guest_group_id),
      KEY ix_menu_slot_recipe (recipe_id),
      CONSTRAINT fk_menu_slot_recipe FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await pool.query(`CREATE TABLE IF NOT EXISTS menu_week_templates (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      guest_group_id VARCHAR(80) NOT NULL DEFAULT 'Main Camp',
      document LONGTEXT NOT NULL,
      created_by BIGINT UNSIGNED NULL,
      updated_by BIGINT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_week_template_name_group (name, guest_group_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    console.log('[AutoMigration] Schema health alignment finished successfully.');
  } catch (err) {
    console.error('[AutoMigration FATAL ERROR]', err.message);
  }
}

module.exports = { runAutoMigrations };
