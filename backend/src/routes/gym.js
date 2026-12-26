const router = require('express').Router();
const pool = require('../db');
const { resolveStaffMemberName } = require('../utils/staffMember');
const { normalizeInventoryQuantities, parsePositiveQuantity, normalizePurchaseUnits } = require('../utils/inventoryQuantity');
const { requireAuth } = require('../middleware/auth');
const { inventoryRows, applyStockDelta, requestedLocationId, recordCreatedBalance, setLocationBalance, softDeleteInventoryItem, getInventorySnapshot, auditInventoryEdit } = require('../utils/locations');

router.use(requireAuth);

// GET all inventory items
router.get('/inventory', async (req, res) => {
  try {
    const rows = await inventoryRows(pool, 'gym_inventory', req);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// POST add new item — accepts name, quantity, unit, reorder_level, status, notes, is_folder, parent_id, classification
router.post('/inventory', async (req, res) => {
  const { name, unit, reorder_level, status, notes, is_folder, parent_id, classification, unit_price } = req.body;
  const quantityPayload = normalizeInventoryQuantities(req.body);
  if (quantityPayload.error) return res.status(400).json({ error: quantityPayload.error });
  const purchaseUnits = normalizePurchaseUnits(req.body, unit || 'pcs');
  if (purchaseUnits.error) return res.status(400).json({ error: purchaseUnits.error });
  const stockQuantity = quantityPayload.quantity;
  const openedQuantity = quantityPayload.opened_quantity_remaining;
  if (!name) return res.status(400).json({ error: 'Item name required.' });
  try {
    const [result] = await pool.query(
      'INSERT INTO gym_inventory (name, quantity, opened_quantity_remaining, unit, reorder_level, status, notes, is_folder, parent_id, classification, unit_price, kg_on_hand, base_unit, default_purchase_unit, conversion_factor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [name, stockQuantity, openedQuantity, unit || 'pcs', reorder_level || 0, status || 'ok', notes || null, is_folder ? 1 : 0, parent_id || null, classification || null, unit_price != null ? unit_price : null, quantityPayload.kg_on_hand, purchaseUnits.base_unit, purchaseUnits.default_purchase_unit, purchaseUnits.conversion_factor]
    );
    await recordCreatedBalance(pool, 'gym_inventory', result.insertId, requestedLocationId(req), stockQuantity, req.user.id);
    if (stockQuantity > 0) {
      await pool.query(
        'INSERT INTO gym_transactions (item_id, action, quantity, unit, transaction_date, action_by, staff_member_name) VALUES (?, "added", ?, ?, CURDATE(), ?, ?)',
        [result.insertId, stockQuantity, unit || 'pcs', req.user.id, resolveStaffMemberName(req)]
      );
    }
    res.status(201).json({ success: true, id: result.insertId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// PUT update item
router.put('/inventory/:id', async (req, res) => {
  const { name, unit, reorder_level, status, notes, is_folder, parent_id, classification, unit_price } = req.body;
  const quantityPayload = normalizeInventoryQuantities(req.body);
  if (quantityPayload.error) return res.status(400).json({ error: quantityPayload.error });
  const purchaseUnits = normalizePurchaseUnits(req.body, unit || 'pcs');
  if (purchaseUnits.error) return res.status(400).json({ error: purchaseUnits.error });
  const stockQuantity = quantityPayload.quantity;
  const openedQuantity = quantityPayload.opened_quantity_remaining;
  try {
    const beforeItem = await getInventorySnapshot(pool, 'gym_inventory', req.params.id);
    const balanceChange = await setLocationBalance(pool, { table:'gym_inventory', itemId:req.params.id, locationId:requestedLocationId(req), quantity:stockQuantity, userId:req.user.id });
    if (balanceChange.error) return res.status(400).json({ error:balanceChange.error });
    await pool.query(
      'UPDATE gym_inventory SET name = ?, opened_quantity_remaining = ?, unit = ?, reorder_level = ?, status = ?, notes = ?, is_folder = ?, parent_id = ?, classification = ?, unit_price = ?, kg_on_hand = ?, base_unit = ?, default_purchase_unit = ?, conversion_factor = ? WHERE id = ?',
      [name, openedQuantity, unit || 'pcs', reorder_level || 0, status || 'ok', notes || null, is_folder ? 1 : 0, parent_id || null, classification || null, unit_price != null ? unit_price : null, quantityPayload.kg_on_hand, purchaseUnits.base_unit, purchaseUnits.default_purchase_unit, purchaseUnits.conversion_factor, req.params.id]
    );
    const afterItem = await getInventorySnapshot(pool, 'gym_inventory', req.params.id);
    await auditInventoryEdit(pool, req, 'gym_inventory', req.params.id, beforeItem, afterItem);
    await pool.query(
      'INSERT INTO gym_transactions (item_id, action, quantity, unit, reason, transaction_date, action_by, staff_member_name) VALUES (?, "edited", ?, ?, "Stock balance updated", CURDATE(), ?, ?)',
      [req.params.id, stockQuantity, unit || 'pcs', req.user.id, resolveStaffMemberName(req)]
    );
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// DELETE soft delete
router.delete('/inventory/:id', async (req, res) => {
  try {
    const [children] = await pool.query('SELECT id FROM gym_inventory WHERE parent_id = ? AND is_active = 1 LIMIT 1', [req.params.id]);
    if (children.length) {
      return res.status(409).json({ error: 'Folder contains items. Move or remove them before deleting it.' });
    }
    const deleted = await softDeleteInventoryItem(pool, req, 'gym_inventory', req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Item not found.' });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// POST restock or withdraw
router.post('/inventory/transaction', async (req, res) => {
  const { item_id, action, quantity, reason, transaction_date, unit_price_paid } = req.body;
  if (!item_id || !action || !quantity) return res.status(400).json({ error: 'item_id, action and quantity required.' });
  if (!['restock', 'withdraw'].includes(action)) return res.status(400).json({ error: 'Action must be restock or withdraw.' });
  
  const qty = parsePositiveQuantity(quantity);
  if (qty == null) return res.status(400).json({ error: 'Invalid quantity.' });

  try {
    let tDate = null;
    if (transaction_date) {
      const selectedDate = new Date(transaction_date);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (selectedDate > today) return res.status(400).json({ error: 'Transaction date cannot be in the future.' });
      tDate = transaction_date;
    }

    if (action === 'withdraw') {
      const [items] = await pool.query('SELECT quantity, unit, opened_quantity_remaining, item_type FROM gym_inventory WHERE id = ?', [item_id]);
      if (!items.length) return res.status(404).json({ error: 'Item not found.' });
      if ((items[0].item_type || 'stocked') !== 'stocked') return res.status(400).json({ error: 'This item does not keep a stock balance.' });
      if (parseFloat(items[0].quantity) < qty) {
        return res.status(400).json({ error: `Insufficient stock. Available: ${items[0].quantity}` });
      }
      const balanceChange = await applyStockDelta(pool, { table: 'gym_inventory', itemId: item_id, locationId: requestedLocationId(req), delta: -qty, userId: req.user.id });
      if (balanceChange.error) return res.status(400).json({ error: balanceChange.error });
      await pool.query('UPDATE gym_inventory SET opened_quantity_remaining = CASE WHEN opened_quantity_remaining IS NULL THEN NULL ELSE GREATEST(opened_quantity_remaining - ?, 0) END WHERE id = ?', [qty, item_id]);
    } else {
      const balanceChange = await applyStockDelta(pool, { table: 'gym_inventory', itemId: item_id, locationId: requestedLocationId(req), delta: qty, userId: req.user.id });
      if (balanceChange.error) return res.status(400).json({ error: balanceChange.error });
      await pool.query('UPDATE gym_inventory SET unit_price=COALESCE(?,unit_price) WHERE id=?', [unit_price_paid, item_id]);
    }

    const [[stockItem]] = await pool.query('SELECT unit,item_type FROM gym_inventory WHERE id = ?', [item_id]);
    if (!stockItem) return res.status(404).json({ error: 'Item not found.' });
    if ((stockItem.item_type || 'stocked') !== 'stocked') return res.status(400).json({ error: 'This item does not keep a stock balance.' });
    await pool.query(
      'INSERT INTO gym_transactions (item_id, action, quantity, unit, transaction_date, reason, action_by, unit_price_paid, staff_member_name) VALUES (?, ?, ?, ?, COALESCE(?, CURDATE()), ?, ?, ?, ?)',
      [item_id, action, qty, stockItem.unit || 'pcs', tDate, reason || null, req.user.id, action === 'restock' && unit_price_paid != null ? unit_price_paid : null, resolveStaffMemberName(req)]
    );
    const [updated] = await pool.query('SELECT * FROM gym_inventory WHERE id = ?', [item_id]);
    res.json({ success: true, item: updated[0] });
  } catch (err) {
    console.error('[Gym Transaction Error]', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// POST log maintenance (bulk selection)
router.post('/maintenance', async (req, res) => {
  const { item_ids, description } = req.body;
  if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0 || !description) {
    return res.status(400).json({ error: 'item_ids array and description required.' });
  }
  try {
    for (const item_id of item_ids) {
      await pool.query(
        'INSERT INTO gym_maintenance (item_id, description, transaction_date, logged_by) VALUES (?, ?, CURDATE(), ?)',
        [item_id, description, req.user.id]
      );
      await pool.query('UPDATE gym_inventory SET status = "repair_needed" WHERE id = ?', [item_id]);

      // Sync to global requests/needs table
      const [itemRows] = await pool.query('SELECT name FROM gym_inventory WHERE id = ?', [item_id]);
      const itemName = itemRows[0]?.name || 'Equipment';
      await pool.query(
        `INSERT INTO needs (request_type, item, department, notes, requestor, status, urgency, is_active, created_at)
         VALUES ('Maintenance', ?, 'Gym', ?, ?, 'pending', 'Medium', 1, NOW())`,
        [itemName, description, req.user.display_name || req.user.email]
      );
    }
    res.status(201).json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// GET all maintenance
router.get('/maintenance', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT m.*, i.name as item_name, u1.display_name as logged_by_name, u2.display_name as resolved_by_name
      FROM gym_maintenance m
      JOIN gym_inventory i ON m.item_id = i.id
      LEFT JOIN users u1 ON m.logged_by = u1.id
      LEFT JOIN users u2 ON m.resolved_by = u2.id
      ORDER BY m.status ASC, m.created_at DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// PATCH resolve maintenance
router.patch('/maintenance/:id/resolve', async (req, res) => {
  const { resolution_notes, technician_name, resolved_at } = req.body;
  try {
    const [maint] = await pool.query('SELECT item_id FROM gym_maintenance WHERE id = ? AND status = "pending"', [req.params.id]);
    if (!maint.length) {
      return res.status(404).json({ error: 'Issue not found or already resolved.' });
    }

    await pool.query(
      `UPDATE gym_maintenance
       SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution_notes = ?, technician_name = ?
       WHERE id = ?`,
      [req.user.id, resolved_at || new Date(), resolution_notes || null, technician_name || null, req.params.id]
    );

    await pool.query('UPDATE gym_inventory SET status = "ok" WHERE id = ?', [maint[0].item_id]);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// PATCH dismiss maintenance
router.patch('/maintenance/:id/dismiss', async (req, res) => {
  try {
    const [maint] = await pool.query('SELECT item_id FROM gym_maintenance WHERE id = ? AND status = "pending"', [req.params.id]);
    if (!maint.length) {
      return res.status(404).json({ error: 'Issue not found or already resolved.' });
    }

    await pool.query(
      `UPDATE gym_maintenance
       SET status = 'dismissed', resolved_by = ?, resolved_at = NOW()
       WHERE id = ?`,
      [req.user.id, req.params.id]
    );

    await pool.query('UPDATE gym_inventory SET status = "ok" WHERE id = ?', [maint[0].item_id]);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});


// GET transactions history
router.get('/transactions', async (req, res) => {
  const { item_id, action, from_date, to_date } = req.query;
  let sql = `
    SELECT t.*, i.name as item_name, COALESCE(NULLIF(u.display_name, ''), u.email) as action_by_name, COALESCE(NULLIF(t.staff_member_name, ''), NULLIF(u.display_name, ''), u.email) as staff_member_name
    FROM gym_transactions t
    JOIN gym_inventory i ON t.item_id = i.id
    LEFT JOIN users u ON t.action_by = u.id
    WHERE 1=1
  `;
  const params = [];
  if (item_id) { sql += ' AND t.item_id = ?'; params.push(item_id); }
  if (action) { sql += ' AND t.action = ?'; params.push(action); }
  if (from_date) { sql += ' AND t.transaction_date >= ?'; params.push(from_date); }
  if (to_date) { sql += ' AND t.transaction_date <= ?'; params.push(to_date); }
  sql += ' ORDER BY t.transaction_date DESC, t.created_at DESC LIMIT 200';
  try {
    const [rows] = await pool.query(sql, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;
