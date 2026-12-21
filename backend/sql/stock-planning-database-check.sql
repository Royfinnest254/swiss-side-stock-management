-- Read-only check for the database objects used by Stock Planning and the
-- Needs > Reorder Draft > Add inventory search.
-- Select the Swiss Side database in phpMyAdmin before running this query.
-- It does not create, alter, or delete anything. Rows marked MISSING need review.

SELECT
  expected.object_type,
  expected.object_name,
  expected.column_name,
  CASE
    WHEN actual_table.TABLE_NAME IS NULL THEN 'MISSING TABLE'
    WHEN expected.column_name IS NOT NULL AND actual_column.COLUMN_NAME IS NULL THEN 'MISSING COLUMN'
    ELSE 'OK'
  END AS check_status
FROM (
  SELECT 'TABLE' AS object_type, 'inventory_planning_policies' AS object_name, NULL AS column_name
  UNION ALL SELECT 'TABLE', 'inventory_planning_periods', NULL
  UNION ALL SELECT 'TABLE', 'inventory_shopping_plan_settings', NULL
  UNION ALL SELECT 'TABLE', 'inventory_planning_incoming', NULL
  UNION ALL SELECT 'TABLE', 'inventory_purchase_plans', NULL
  UNION ALL SELECT 'TABLE', 'inventory_purchase_plan_lines', NULL
  UNION ALL SELECT 'TABLE', 'inventory_receipts', NULL
  UNION ALL SELECT 'TABLE', 'inventory_receipt_lines', NULL
  UNION ALL SELECT 'TABLE', 'inventory_receipt_reviews', NULL
  UNION ALL SELECT 'TABLE', 'shopping_lists', NULL
  UNION ALL SELECT 'TABLE', 'shopping_list_items', NULL
  UNION ALL SELECT 'COLUMN', 'inventory_planning_policies', 'quantity_at_max_occupancy'
  UNION ALL SELECT 'COLUMN', 'inventory_planning_periods', 'expected_guests'

  -- Columns selected by the Stock Planning overview and inventory picker.
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'id'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'name'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'quantity'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'unit'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'unit_price'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'reorder_level'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'reorder_target'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'item_type'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'auto_reorder_enabled'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'is_active'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'is_folder'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'parent_id'
  UNION ALL SELECT 'COLUMN', 'kitchen_items', 'category'

  UNION ALL SELECT 'COLUMN', 'spa_items', 'id'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'name'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'quantity'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'unit'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'unit_price'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'reorder_level'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'reorder_target'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'item_type'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'auto_reorder_enabled'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'is_active'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'is_folder'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'parent_id'
  UNION ALL SELECT 'COLUMN', 'spa_items', 'section'

  UNION ALL SELECT 'COLUMN', 'shop_items', 'id'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'name'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'quantity'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'unit'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'unit_price'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'reorder_level'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'reorder_target'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'item_type'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'auto_reorder_enabled'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'is_active'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'is_folder'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'parent_id'
  UNION ALL SELECT 'COLUMN', 'shop_items', 'category'

  UNION ALL SELECT 'COLUMN', 'supplies_items', 'id'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'name'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'quantity'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'unit'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'unit_price'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'reorder_level'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'reorder_target'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'item_type'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'auto_reorder_enabled'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'is_active'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'is_folder'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'parent_id'
  UNION ALL SELECT 'COLUMN', 'supplies_items', 'category'

  UNION ALL SELECT 'COLUMN', 'laundry_items', 'id'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'name'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'quantity'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'unit'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'unit_price'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'reorder_level'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'reorder_target'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'item_type'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'auto_reorder_enabled'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'is_active'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'is_folder'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'parent_id'
  UNION ALL SELECT 'COLUMN', 'laundry_items', 'category'

  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'id'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'name'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'quantity'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'unit'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'unit_price'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'reorder_level'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'reorder_target'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'item_type'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'auto_reorder_enabled'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'is_active'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'is_folder'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'parent_id'
  UNION ALL SELECT 'COLUMN', 'gym_inventory', 'classification'

  UNION ALL SELECT 'COLUMN', 'general_supplies', 'id'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'name'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'quantity'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'unit'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'unit_price'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'reorder_level'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'reorder_target'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'item_type'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'auto_reorder_enabled'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'is_active'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'is_folder'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'parent_id'
  UNION ALL SELECT 'COLUMN', 'general_supplies', 'category'
) AS expected
LEFT JOIN information_schema.TABLES AS actual_table
  ON actual_table.TABLE_SCHEMA = DATABASE()
  AND actual_table.TABLE_NAME = expected.object_name
LEFT JOIN information_schema.COLUMNS AS actual_column
  ON actual_column.TABLE_SCHEMA = DATABASE()
  AND actual_column.TABLE_NAME = expected.object_name
  AND actual_column.COLUMN_NAME = expected.column_name
ORDER BY check_status DESC, expected.object_name, expected.column_name;
