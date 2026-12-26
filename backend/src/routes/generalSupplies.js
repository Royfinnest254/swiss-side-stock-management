const router = require('express').Router();
const pool = require('../db');
const { resolveStaffMemberName } = require('../utils/staffMember');
const { normalizeInventoryQuantities, parsePositiveQuantity, normalizePurchaseUnits } = require('../utils/inventoryQuantity');
const { requireAuth, requireAdmin, requireStaff } = require('../middleware/auth');
const { inventoryRows, applyStockDelta, requestedLocationId, recordCreatedBalance, setLocationBalance, softDeleteInventoryItem, getInventorySnapshot, auditInventoryEdit } = require('../utils/locations');

router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const rows = await inventoryRows(pool, 'general_supplies', req, 'category, name');
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

router.get('/transactions', async (req, res) => {
  try {
    const { item_id, from_date, to_date, action } = req.query;
    let sql = `
      SELECT t.*, DATE(t.created_at) AS transaction_date,
        CASE WHEN t.notes LIKE 'Manual stock balance correction%'
            OR t.notes LIKE 'Unit changed;%'
            OR t.notes LIKE 'Balance recounted%' THEN 'edited'
          WHEN t.type = 'RESTOCK' THEN 'restock'
          WHEN t.type = 'WITHDRAWAL' THEN 'withdraw' ELSE 'edited' END AS action,
        COALESCE(NULLIF(t.staff_member_name, ''), NULLIF(t.person, '')) AS staff_member_name,
        COALESCE(NULLIF(u.display_name, ''), u.email) AS account_name
      FROM transactions t
      LEFT JOIN users u ON u.id = t.recorded_by_user_id
      WHERE t.item_source = 'general_supplies'
    `;
    const params = [];
    if (item_id) { sql += ' AND t.item_id = ?'; params.push(item_id); }
    if (action === 'restock') sql += " AND t.type = 'RESTOCK' AND (t.notes IS NULL OR (t.notes NOT LIKE 'Manual stock balance correction%' AND t.notes NOT LIKE 'Balance recounted%'))";
    if (action === 'withdraw') sql += " AND t.type = 'WITHDRAWAL' AND (t.notes IS NULL OR t.notes NOT LIKE 'Unit changed;%') AND (t.notes IS NULL OR t.notes NOT LIKE 'Manual stock balance correction%')";
    if (action === 'edited') sql += " AND (t.notes LIKE 'Manual stock balance correction%' OR t.notes LIKE 'Unit changed;%' OR t.notes LIKE 'Balance recounted%' OR t.type NOT IN ('RESTOCK', 'WITHDRAWAL'))";
    if (from_date) { sql += ' AND t.created_at >= ?'; params.push(from_date); }
    if (to_date) { sql += ' AND t.created_at < DATE_ADD(?, INTERVAL 1 DAY)'; params.push(to_date); }
    sql += ' ORDER BY t.created_at DESC LIMIT 200';
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    console.error('[General Supplies History Error]', err.message);
    res.status(500).json({ error: 'Could not load stock history.' });
  }
});

router.post('/', requireStaff, async (req, res) => {
  try {
    const { name, unit, reorder_level, category, notes, is_folder, parent_id, classification, unit_price } = req.body;
    const quantityPayload = normalizeInventoryQuantities(req.body);
    if (quantityPayload.error) return res.status(400).json({ error: quantityPayload.error });
    const purchaseUnits = normalizePurchaseUnits(req.body, unit || 'pcs');
    if (purchaseUnits.error) return res.status(400).json({ error: purchaseUnits.error });
    const stockQuantity = quantityPayload.quantity;
    const openedQuantity = quantityPayload.opened_quantity_remaining;
    if (!name || !unit || !category) return res.status(400).json({ error: 'Name, unit, and category required.' });
    const [result] = await pool.query(
      'INSERT INTO general_supplies (name, quantity, opened_quantity_remaining, unit, reorder_level, category, notes, is_folder, parent_id, classification, unit_price, kg_on_hand, base_unit, default_purchase_unit, conversion_factor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [name, stockQuantity, openedQuantity, unit, reorder_level || 0, category, notes || null, is_folder ? 1 : 0, parent_id || null, classification || null, unit_price != null ? unit_price : null, quantityPayload.kg_on_hand, purchaseUnits.base_unit, purchaseUnits.default_purchase_unit, purchaseUnits.conversion_factor]
    );
    await recordCreatedBalance(pool, 'general_supplies', result.insertId, requestedLocationId(req), stockQuantity, req.user.id);
    if (stockQuantity > 0) {
      try {
        await pool.query(
          'INSERT INTO transactions (item_id, item_source, item_name, type, quantity, unit, person, notes, staff_member_name, recorded_by_user_id) VALUES (?, "general_supplies", ?, "RESTOCK", ?, ?, ?, "Opening balance", ?, ?)',
          [result.insertId, name, stockQuantity, unit, resolveStaffMemberName(req), resolveStaffMemberName(req), req.user.id]
        );
      } catch (transactionError) {
        console.error('[General Supplies Opening Balance Log Error]', transactionError.message);
      }
    }
    res.json({ success: true, id: result.insertId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

router.put('/:id', requireStaff, async (req, res) => {
  try {
    const { name, unit, reorder_level, category, notes, is_folder, parent_id, classification, unit_price } = req.body;
    const quantityPayload = normalizeInventoryQuantities(req.body);
    if (quantityPayload.error) return res.status(400).json({ error: quantityPayload.error });
    const purchaseUnits = normalizePurchaseUnits(req.body, unit || 'pcs');
    if (purchaseUnits.error) return res.status(400).json({ error: purchaseUnits.error });
    const stockQuantity = quantityPayload.quantity;
    const openedQuantity = quantityPayload.opened_quantity_remaining;
    const [existingRows] = await pool.query('SELECT i.unit,COALESCE((SELECT b.quantity FROM inventory_location_balances b WHERE b.source_table=\'general_supplies\' AND b.inventory_item_id=i.id AND b.location_id=?),i.quantity,0) AS quantity FROM general_supplies i WHERE i.id = ? AND i.is_active = 1', [requestedLocationId(req),req.params.id]);
    if (!existingRows.length) return res.status(404).json({ error: 'Item not found.' });
    const existingQuantity = Number(existingRows[0].quantity || 0);
    const existingUnit = existingRows[0].unit || unit;
    const beforeItem = await getInventorySnapshot(pool, 'general_supplies', req.params.id);
    const balanceChange = await setLocationBalance(pool, { table:'general_supplies', itemId:req.params.id, locationId:requestedLocationId(req), quantity:stockQuantity, userId:req.user.id });
    if (balanceChange.error) return res.status(400).json({ error:balanceChange.error });
    await pool.query(
      'UPDATE general_supplies SET name = ?, opened_quantity_remaining = ?, unit = ?, reorder_level = ?, category = ?, notes = ?, is_folder = ?, parent_id = ?, classification = ?, unit_price = ?, kg_on_hand = ?, base_unit = ?, default_purchase_unit = ?, conversion_factor = ? WHERE id = ?',
      [name, openedQuantity, unit, reorder_level, category, notes || null, is_folder ? 1 : 0, parent_id || null, classification || null, unit_price != null ? unit_price : null, quantityPayload.kg_on_hand, purchaseUnits.base_unit, purchaseUnits.default_purchase_unit, purchaseUnits.conversion_factor, req.params.id]
    );
    const afterItem = await getInventorySnapshot(pool, 'general_supplies', req.params.id);
    await auditInventoryEdit(pool, req, 'general_supplies', req.params.id, beforeItem, afterItem);
    try {
      if (existingUnit !== unit && existingQuantity > 0) {
        await pool.query(
          'INSERT INTO transactions (item_id, item_source, item_name, type, quantity, unit, person, notes, staff_member_name, recorded_by_user_id) VALUES (?, "general_supplies", ?, "WITHDRAWAL", ?, ?, ?, "Unit changed; previous balance closed", ?, ?)',
          [req.params.id, name, existingQuantity, existingUnit, resolveStaffMemberName(req), resolveStaffMemberName(req), req.user.id]
        );
        if (stockQuantity > 0) {
          await pool.query(
            'INSERT INTO transactions (item_id, item_source, item_name, type, quantity, unit, person, notes, staff_member_name, recorded_by_user_id) VALUES (?, "general_supplies", ?, "RESTOCK", ?, ?, ?, "Balance recounted in new unit", ?, ?)',
            [req.params.id, name, stockQuantity, unit, resolveStaffMemberName(req), resolveStaffMemberName(req), req.user.id]
          );
        }
      } else {
        const difference = stockQuantity - existingQuantity;
        if (difference !== 0) {
          await pool.query(
            'INSERT INTO transactions (item_id, item_source, item_name, type, quantity, unit, person, notes, staff_member_name, recorded_by_user_id) VALUES (?, "general_supplies", ?, ?, ?, ?, ?, "Manual stock balance correction", ?, ?)',
            [req.params.id, name, difference > 0 ? 'RESTOCK' : 'WITHDRAWAL', Math.abs(difference), unit, resolveStaffMemberName(req), resolveStaffMemberName(req), req.user.id]
          );
        }
      }
    } catch (transactionError) {
      console.error('[General Supplies Balance Log Error]', transactionError.message);
    }
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const [children] = await pool.query('SELECT id FROM general_supplies WHERE parent_id = ? AND is_active = 1 LIMIT 1', [req.params.id]);
    if (children.length) {
      return res.status(409).json({ error: 'Folder contains items. Move or remove them before deleting it.' });
    }
    const deleted = await softDeleteInventoryItem(pool, req, 'general_supplies', req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Item not found.' });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// Feature 4, 5, 6: Transactional Endpoints
router.post('/withdraw', requireStaff, async (req, res) => {
  const { item_id, quantity, reason, transaction_date } = req.body;
  const qty = parsePositiveQuantity(quantity);
  if (!item_id || qty == null) return res.status(400).json({ error: 'Invalid ID/quantity.' });

  if (transaction_date) {
    const selectedDate = new Date(transaction_date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (selectedDate > today) return res.status(400).json({ error: 'Withdrawal date cannot be in the future.' });
  }

  try {
    const [items] = await pool.query('SELECT quantity,item_type FROM general_supplies WHERE id = ? AND is_active = 1', [item_id]);
    if (!items.length) return res.status(404).json({ error: 'Item not found.' });
    if ((items[0].item_type || 'stocked') !== 'stocked') return res.status(400).json({ error: 'This item does not keep a stock balance.' });
    if (parseFloat(items[0].quantity) < qty) return res.status(400).json({ error: 'Insufficient stock.' });

    const balanceChange = await applyStockDelta(pool, { table: 'general_supplies', itemId: item_id, locationId: requestedLocationId(req), delta: -qty, userId: req.user.id });
    if (balanceChange.error) return res.status(400).json({ error: balanceChange.error });
    await pool.query('UPDATE general_supplies SET opened_quantity_remaining = CASE WHEN opened_quantity_remaining IS NULL THEN NULL ELSE GREATEST(opened_quantity_remaining - ?, 0) END WHERE id = ?', [qty, item_id]);
    const [[{ remaining }]] = await pool.query('SELECT quantity as remaining FROM general_supplies WHERE id = ?', [item_id]);
    if (remaining === undefined) return res.status(404).json({ error: 'Item not found.' });
    // Use generic transactions table if module-specific doesn't exist
    try {
      await pool.query(
        'INSERT INTO transactions (item_id, item_source, item_name, type, quantity, unit, person, notes, created_at, staff_member_name, recorded_by_user_id) SELECT ?, "general_supplies", name, "WITHDRAWAL", ?, unit, ?, ?, COALESCE(?, NOW()), ?, ? FROM general_supplies WHERE id = ?',
        [item_id, qty, resolveStaffMemberName(req), reason || null, transaction_date || null, resolveStaffMemberName(req), req.user.id, item_id]
      );
    } catch (txErr) { /* transactions table may not exist, skip silently */ }
    const [updated] = await pool.query('SELECT * FROM general_supplies WHERE id = ?', [item_id]);
    res.json({ success: true, item: updated[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

router.post('/restock', requireStaff, async (req, res) => {
  const { item_id, quantity, reason, transaction_date, unit_price_paid } = req.body;
  const qty = parsePositiveQuantity(quantity);
  if (!item_id || qty == null) return res.status(400).json({ error: 'Invalid ID/quantity.' });

  if (transaction_date) {
    const selectedDate = new Date(transaction_date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (selectedDate > today) return res.status(400).json({ error: 'Restock date cannot be in the future.' });
  }

  try {
    const [[item]] = await pool.query('SELECT item_type FROM general_supplies WHERE id=? AND is_active=1',[item_id]);
    if (!item) return res.status(404).json({ error: 'Item not found.' });
    if ((item.item_type || 'stocked') !== 'stocked') return res.status(400).json({ error: 'This item does not keep a stock balance.' });
    // If a new cost price is provided, also update the item's unit_price
    const balanceChange = await applyStockDelta(pool, { table: 'general_supplies', itemId: item_id, locationId: requestedLocationId(req), delta: qty, userId: req.user.id });
    if (balanceChange.error) return res.status(400).json({ error: balanceChange.error });
    if (unit_price_paid != null) await pool.query('UPDATE general_supplies SET unit_price=? WHERE id=?', [unit_price_paid, item_id]);
    try {
      await pool.query(
        'INSERT INTO transactions (item_id, item_source, item_name, type, quantity, unit, person, notes, created_at, staff_member_name, recorded_by_user_id) SELECT ?, "general_supplies", name, "RESTOCK", ?, unit, ?, ?, COALESCE(?, NOW()), ?, ? FROM general_supplies WHERE id = ?',
        [item_id, qty, resolveStaffMemberName(req), reason || null, transaction_date || null, resolveStaffMemberName(req), req.user.id, item_id]
      );
    } catch (txErr) { /* transactions table may not exist, skip silently */ }
    const [updated] = await pool.query('SELECT * FROM general_supplies WHERE id = ?', [item_id]);
    res.json({ success: true, item: updated[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;
