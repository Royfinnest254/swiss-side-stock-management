const router = require('express').Router();
const pool = require('../db');
const { requireAuth, requireStaff } = require('../middleware/auth');

router.use(requireAuth);

const inventorySources = [
  ['kitchen_items', 'Kitchen', 'kitchen_transactions'],
  ['spa_items', 'Spa', 'spa_transactions'],
  ['shop_items', 'Shop', 'shop_transactions'],
  ['supplies_items', 'Supplies', 'supplies_transactions'],
  ['laundry_items', 'Laundry', 'laundry_transactions'],
  ['gym_inventory', 'Gym', 'gym_transactions'],
  ['general_supplies', 'General Supplies', null],
];

const validDate = value => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

const validQuantity = value => value !== '' && value !== null && value !== undefined
  && Number.isFinite(Number(value)) && Number(value) >= 0;

const getInventory = async (db = pool) => {
  const queries = inventorySources.map(([table, department]) => `
    SELECT id,
      CONVERT(name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS name,
      quantity,
      CONVERT(unit USING utf8mb4) COLLATE utf8mb4_unicode_ci AS unit,
      unit_price, reorder_level, reorder_target,
      CONVERT(item_type USING utf8mb4) COLLATE utf8mb4_unicode_ci AS item_type,
      auto_reorder_enabled,
      CONVERT('${department}' USING utf8mb4) COLLATE utf8mb4_unicode_ci AS department,
      CONVERT('${table}' USING utf8mb4) COLLATE utf8mb4_unicode_ci AS source_table
    FROM \`${table}\`
    WHERE is_active = 1 AND is_folder = 0
  `);
  const [rows] = await db.query(`${queries.join(' UNION ALL ')} ORDER BY department, name`);
  return rows.map(row => ({
    ...row,
    quantity: Number(row.quantity || 0),
    reorder_level: Number(row.reorder_level || 0),
    reorder_target: row.reorder_target == null ? null : Number(row.reorder_target),
    auto_reorder_enabled: Number(row.auto_reorder_enabled || 0),
    unit_price: Number(row.unit_price || 0),
  }));
};

router.get('/inventory', async (req, res) => {
  try {
    const rows = await getInventory();
    res.json({ results: rows });
  } catch (err) {
    console.error('[Stock Planning Inventory Error]', err.message);
    res.status(500).json({ error: 'Could not load inventory for stock planning. Confirm the inventory tables and planning schema are installed.' });
  }
});

router.post('/stocktakes', requireStaff, async (req, res) => {
  const { id, name, count_date: countDate, scope_department: scopeDepartment = 'all', lines = [], notes = null } = req.body;
  if (!name || String(name).trim().length > 160 || !validDate(countDate) || !Array.isArray(lines)) {
    return res.status(400).json({ error: 'Enter a plan name, valid count date, and count lines.' });
  }
  const countedByKey = new Map();
  for (const line of lines) {
    if (!inventorySources.some(([table]) => table === line.source_table)
      || !Number.isInteger(Number(line.inventory_item_id)) || Number(line.inventory_item_id) < 1
      || (line.counted_quantity !== null && line.counted_quantity !== undefined && !validQuantity(line.counted_quantity))) {
      return res.status(400).json({ error: 'One or more count lines are invalid.' });
    }
    countedByKey.set(`${line.source_table}:${Number(line.inventory_item_id)}`, line.counted_quantity ?? null);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    let sessionId = Number(id) || null;
    if (sessionId) {
      const [sessions] = await connection.query(
        "SELECT id, status FROM stocktake_sessions WHERE id = ? FOR UPDATE", [sessionId]
      );
      if (!sessions.length) {
        await connection.rollback();
        return res.status(404).json({ error: 'Stock count session not found.' });
      }
      if (sessions[0].status === 'posted' || sessions[0].status === 'cancelled') {
        await connection.rollback();
        return res.status(409).json({ error: 'This stock count is already closed and cannot be edited.' });
      }
      await connection.query(
        "UPDATE stocktake_sessions SET name = ?, count_date = ?, scope_department = ?, notes = ?, status = 'counting' WHERE id = ?",
        [String(name).trim(), countDate, scopeDepartment, notes, sessionId]
      );
    } else {
      const [created] = await connection.query(
        "INSERT INTO stocktake_sessions (name, count_date, scope_department, status, notes, started_by) VALUES (?, ?, ?, 'counting', ?, ?)",
        [String(name).trim(), countDate, scopeDepartment, notes, req.user.id]
      );
      sessionId = created.insertId;
      const inventory = await getInventory(connection);
      const scoped = scopeDepartment === 'all' ? inventory : inventory.filter(item => item.department === scopeDepartment);
      for (const item of scoped) {
        const count = countedByKey.get(`${item.source_table}:${item.id}`) ?? null;
        await connection.query(`
          INSERT INTO stocktake_lines
            (stocktake_id, source_table, inventory_item_id, item_name_snapshot,
             department_snapshot, unit_snapshot, book_quantity, counted_quantity,
             variance_quantity, status, counted_by, counted_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
          sessionId, item.source_table, item.id, item.name, item.department, item.unit,
          item.quantity, count, count == null ? null : Number(count) - item.quantity,
          count == null ? 'pending' : 'counted', count == null ? null : req.user.id,
          count == null ? null : new Date(),
        ]);
      }
    }

    for (const line of lines) {
      const [existingLine] = await connection.query(
        'SELECT id FROM stocktake_lines WHERE stocktake_id = ? AND source_table = ? AND inventory_item_id = ? LIMIT 1',
        [sessionId, line.source_table, Number(line.inventory_item_id)]
      );
      if (!existingLine.length) {
        throw new Error(`Count line ${line.source_table}:${line.inventory_item_id} is outside this session scope.`);
      }
      await connection.query(`
        UPDATE stocktake_lines SET counted_quantity = ?,
          variance_quantity = CASE WHEN ? IS NULL THEN NULL ELSE ? - book_quantity END,
          status = CASE WHEN ? IS NULL THEN 'pending' ELSE 'counted' END,
          counted_by = CASE WHEN ? IS NULL THEN NULL ELSE ? END,
          counted_at = CASE WHEN ? IS NULL THEN NULL ELSE NOW() END
        WHERE stocktake_id = ? AND source_table = ? AND inventory_item_id = ?
      `, [line.counted_quantity ?? null, line.counted_quantity ?? null, Number(line.counted_quantity || 0),
        line.counted_quantity ?? null, line.counted_quantity ?? null, req.user.id,
        line.counted_quantity ?? null, sessionId, line.source_table, Number(line.inventory_item_id)]);
    }
    await connection.commit();
    const [sessionRows] = await pool.query(
      'SELECT * FROM stocktake_sessions WHERE id = ?', [sessionId]
    );
    const [lineRows] = await pool.query(
      'SELECT * FROM stocktake_lines WHERE stocktake_id = ? ORDER BY department_snapshot, item_name_snapshot', [sessionId]
    );
    res.status(id ? 200 : 201).json({ session: sessionRows[0], lines: lineRows });
  } catch (err) {
    await connection.rollback();
    console.error('[Stocktake Save Error]', err.message);
    res.status(500).json({ error: 'Could not save this stock count. Confirm the stock-planning SQL schema has been installed.' });
  } finally {
    connection.release();
  }
});

router.get('/stocktakes/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Choose a valid stock count.' });
  try {
    const [sessions] = await pool.query('SELECT * FROM stocktake_sessions WHERE id = ?', [id]);
    if (!sessions.length) return res.status(404).json({ error: 'Stock count not found.' });
    const [lines] = await pool.query('SELECT * FROM stocktake_lines WHERE stocktake_id = ? ORDER BY department_snapshot, item_name_snapshot', [id]);
    res.json({ session: sessions[0], lines });
  } catch (err) {
    console.error('[Stocktake Load Error]', err.message);
    res.status(500).json({ error: 'Could not load this stock count.' });
  }
});

router.post('/stocktakes/:id/post', requireStaff, async (req, res) => {
  const sessionId = Number(req.params.id);
  if (!Number.isInteger(sessionId) || sessionId < 1) return res.status(400).json({ error: 'Choose a valid stock count.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [sessions] = await connection.query('SELECT * FROM stocktake_sessions WHERE id = ? FOR UPDATE', [sessionId]);
    if (!sessions.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Stock count not found.' });
    }
    if (sessions[0].status === 'posted') {
      await connection.rollback();
      return res.status(409).json({ error: 'This stock count has already been applied.' });
    }
    if (sessions[0].status === 'cancelled') {
      await connection.rollback();
      return res.status(409).json({ error: 'A cancelled stock count cannot be applied.' });
    }
    const [lines] = await connection.query(
      'SELECT * FROM stocktake_lines WHERE stocktake_id = ? AND counted_quantity IS NOT NULL FOR UPDATE', [sessionId]
    );
    if (!lines.length) {
      await connection.rollback();
      return res.status(400).json({ error: 'Count at least one item before applying this stock count.' });
    }
    const conflicts = [];
    const byTable = new Map(inventorySources.map(([table, , transactionTable]) => [table, transactionTable]));
    for (const line of lines) {
      const table = byTable.has(line.source_table) ? line.source_table : null;
      if (!table) throw new Error('Invalid inventory source in stock count.');
      const [currentRows] = await connection.query(
        `SELECT id, name, quantity, unit FROM \`${table}\` WHERE id = ? AND is_active = 1 AND is_folder = 0 FOR UPDATE`,
        [line.inventory_item_id]
      );
      if (!currentRows.length) throw new Error(`Inventory item “${line.item_name_snapshot}” was deleted or deactivated after the count began.`);
      const currentQuantity = Number(currentRows[0].quantity || 0);
      if (Math.abs(currentQuantity - Number(line.book_quantity || 0)) > 0.0005) {
        conflicts.push({ item: line.item_name_snapshot, book_quantity: Number(line.book_quantity), current_quantity: currentQuantity, counted_quantity: Number(line.counted_quantity) });
      }
    }
    if (conflicts.length) {
      await connection.rollback();
      return res.status(409).json({ error: 'Stock changed while this count was in progress. Recount or review the changed items before applying.', conflicts });
    }

    const staffName = String(req.user.display_name || req.user.email || 'Staff').slice(0, 100);
    for (const line of lines) {
      const countedQuantity = Number(line.counted_quantity);
      const before = Number(line.book_quantity || 0);
      const delta = countedQuantity - before;
      if (Math.abs(delta) <= 0.0005) continue;
      const table = line.source_table;
      const transactionTable = byTable.get(table);
      await connection.query(`UPDATE \`${table}\` SET quantity = ? WHERE id = ?`, [countedQuantity, line.inventory_item_id]);
      if (transactionTable) {
        await connection.query(`
          INSERT INTO \`${transactionTable}\`
            (item_id, action, quantity, unit, reason, transaction_date, action_by, staff_member_name)
          VALUES (?, 'edited', ?, ?, ?, ?, ?, ?)
        `, [line.inventory_item_id, countedQuantity, line.unit_snapshot,
          `Stock count #${sessionId}: variance ${delta > 0 ? '+' : ''}${delta} ${line.unit_snapshot || ''}`.trim(),
          sessions[0].count_date, req.user.id, staffName]);
      } else {
        await connection.query(`
          INSERT INTO transactions
            (item_id, item_source, item_name, type, quantity, unit, person, notes, created_at, staff_member_name, recorded_by_user_id)
          VALUES (?, 'general_supplies', ?, ?, ?, ?, ?, ?, CONCAT(?, ' 12:00:00'), ?, ?)
        `, [line.inventory_item_id, line.item_name_snapshot, delta > 0 ? 'RESTOCK' : 'WITHDRAWAL',
          Math.abs(delta), line.unit_snapshot, staffName,
          `Stock count #${sessionId}: balance corrected from ${before} to ${countedQuantity}`,
          sessions[0].count_date, staffName, req.user.id]);
      }
    }
    await connection.query(
      "UPDATE stocktake_sessions SET status = 'posted', posted_by = ?, posted_at = NOW() WHERE id = ?",
      [req.user.id, sessionId]
    );
    await connection.commit();
    res.json({ success: true, session_id: sessionId, lines_applied: lines.length });
  } catch (err) {
    await connection.rollback();
    console.error('[Stocktake Post Error]', err.message);
    res.status(500).json({ error: err.message.startsWith('Inventory item') ? err.message : 'Could not apply this stock count.' });
  } finally {
    connection.release();
  }
});

router.post('/plans', requireStaff, async (req, res) => {
  const { stocktake_id: stocktakeId = null, name, scope_department: scopeDepartment = 'all',
    started_on: startedOn, need_by_date: needByDate = null, sources = [], lines = [], notes = null } = req.body;
  if (!name || String(name).trim().length > 160 || !validDate(startedOn)
    || (needByDate && !validDate(needByDate)) || !Array.isArray(sources) || !Array.isArray(lines)) {
    return res.status(400).json({ error: 'Enter a plan name, valid dates, sources, and lines.' });
  }
  const allowedSourceTypes = ['routine', 'guest_bookings', 'event_group', 'manual_request', 'low_stock', 'other'];
  if (sources.some(source => !allowedSourceTypes.includes(source.source_type))) {
    return res.status(400).json({ error: 'A demand source is not valid.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [planResult] = await connection.query(`
      INSERT INTO operational_plans
        (stocktake_id, name, scope_department, status, started_on, need_by_date, notes, created_by)
      VALUES (?, ?, ?, 'review', ?, ?, ?, ?)
    `, [stocktakeId, String(name).trim(), scopeDepartment, startedOn, needByDate, notes, req.user.id]);
    const planId = planResult.insertId;
    const sourceIds = [];
    for (const source of sources) {
      const peopleCount = source.people_count == null ? null : Number(source.people_count);
      const serviceCount = source.service_count == null ? null : Number(source.service_count);
      if ((peopleCount != null && (!Number.isInteger(peopleCount) || peopleCount < 0))
        || (serviceCount != null && (!Number.isInteger(serviceCount) || serviceCount < 0))) {
        throw new Error('Demand source counts must be non-negative whole numbers.');
      }
      const [sourceResult] = await connection.query(`
        INSERT INTO operational_plan_sources
          (plan_id, source_type, source_label, period_start, period_end,
           people_count, service_count, source_reference, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [planId, source.source_type, source.source_label || null,
        source.period_start || null, source.period_end || null,
        peopleCount, serviceCount, source.source_reference || null,
        source.notes || null, req.user.id]);
      sourceIds.push(sourceResult.insertId);
    }
    for (const line of lines) {
      const isManual = line.line_origin === 'one_time';
      if (!line.item_name_snapshot || String(line.item_name_snapshot).trim().length > 255
        || !validQuantity(line.on_hand_snapshot ?? 0)
        || !validQuantity(line.incoming_quantity ?? 0)
        || !validQuantity(line.suggested_quantity ?? 0)
        || (line.approved_quantity != null && !validQuantity(line.approved_quantity))) {
        throw new Error('A purchase plan line has invalid item details or quantities.');
      }
      if (!isManual && (!inventorySources.some(([table]) => table === line.source_table)
        || !Number.isInteger(Number(line.inventory_item_id)) || Number(line.inventory_item_id) < 1)) {
        throw new Error('A plan line refers to an invalid inventory item.');
      }
      const [lineResult] = await connection.query(`
        INSERT INTO operational_plan_lines
          (plan_id, line_origin, source_table, inventory_item_id, item_name_snapshot,
           department_snapshot, unit_snapshot, on_hand_snapshot, incoming_quantity,
           minimum_snapshot, target_snapshot, suggested_quantity, approved_quantity,
           decision, reason)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [planId, isManual ? 'one_time' : 'inventory', isManual ? null : line.source_table,
        isManual ? null : Number(line.inventory_item_id), String(line.item_name_snapshot).trim(),
        line.department_snapshot || null, line.unit_snapshot || null,
        Number(line.on_hand_snapshot || 0), Number(line.incoming_quantity || 0),
        line.minimum_snapshot == null ? null : Number(line.minimum_snapshot),
        line.target_snapshot == null ? null : Number(line.target_snapshot),
        Number(line.suggested_quantity || 0), line.approved_quantity == null ? null : Number(line.approved_quantity),
        ['pending', 'buy', 'hold', 'skip'].includes(line.decision) ? line.decision : 'pending',
        line.reason || null]);
      for (const need of line.needs || []) {
        const sourceId = sourceIds[Number(need.source_index)];
        if (!sourceId || !validQuantity(need.quantity)) throw new Error('A plan line has an invalid demand breakdown.');
        await connection.query(`
          INSERT INTO operational_plan_line_needs
            (plan_line_id, source_id, demand_quantity, unit_snapshot, notes)
          VALUES (?, ?, ?, ?, ?)
        `, [lineResult.insertId, sourceId, Number(need.quantity), line.unit_snapshot || null, need.notes || null]);
      }
    }
    await connection.commit();
    res.status(201).json({ success: true, id: planId, status: 'review' });
  } catch (err) {
    await connection.rollback();
    console.error('[Operational Plan Save Error]', err.message);
    res.status(500).json({ error: err.message === 'A plan line refers to an invalid inventory item.'
      || err.message === 'A plan line has invalid item details or quantities.'
      || err.message === 'A plan line has an invalid demand breakdown.'
      || err.message === 'Demand source counts must be non-negative whole numbers.'
      ? err.message : 'Could not save the purchase plan. Confirm the stock-planning SQL schema has been installed.' });
  } finally {
    connection.release();
  }
});

router.get('/plans', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT p.*, COUNT(l.id) AS line_count,
        SUM(CASE WHEN l.decision = 'buy' THEN 1 ELSE 0 END) AS buy_count
      FROM operational_plans p LEFT JOIN operational_plan_lines l ON l.plan_id = p.id
      GROUP BY p.id ORDER BY p.created_at DESC, p.id DESC
    `);
    res.json({ results: rows });
  } catch (err) {
    console.error('[Operational Plans Load Error]', err.message);
    res.status(500).json({ error: 'Could not load saved purchase plans. Confirm the stock-planning SQL schema has been installed.' });
  }
});

module.exports = router;
