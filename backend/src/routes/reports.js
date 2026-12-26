const router = require('express').Router();
const pool = require('../db');
const path = require('path');
const PDFDocument = require('pdfkit');
const { requireAuth } = require('../middleware/auth');
const { sendCustomEmail } = require('../services/email');
const { generateActivityPDFBuffer } = require('../services/reportPdf');

function isValidReportRange(from, to) {
  const isDate = value => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  return isDate(from) && isDate(to) && from <= to;
}

function getReportRange(period) {
  const end = new Date();
  const start = new Date(end);
  const dayCounts = { '24h': 1, '7d': 7, '30d': 30 };
  if (period === '6m' || period === '12m') {
    const originalDay = start.getDate();
    start.setDate(1);
    if (period === '6m') start.setMonth(start.getMonth() - 6);
    else start.setFullYear(start.getFullYear() - 1);
    start.setDate(Math.min(originalDay, new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()));
  }
  else if (period === 'all') start.setFullYear(1000, 0, 1);
  else if (dayCounts[period]) start.setDate(start.getDate() - dayCounts[period] + 1);
  else return null;
  const format = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const nextDay = new Date(end);
  nextDay.setDate(nextDay.getDate() + 1);
  return { from: format(start), to: format(nextDay) };
}

function resolveReportRange(period, from, to) {
  if (from || to) return isValidReportRange(from, to) ? { from, to } : null;
  const range = getReportRange(period);
  if (!range) return null;
  const inclusiveEnd = new Date(`${range.to}T00:00:00Z`);
  inclusiveEnd.setUTCDate(inclusiveEnd.getUTCDate() - 1);
  return { from: range.from, to: inclusiveEnd.toISOString().slice(0, 10) };
}

function reportPeriodLabel(period) {
  return ({ '24h': 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', '6m': 'Last 6 months', '12m': 'Last 12 months', all: 'All time' })[period];
}

function reportRangeLabel(range, inclusiveEnd = false) {
  const lastDay = new Date(`${range.to}T00:00:00`);
  if (!inclusiveEnd) lastDay.setDate(lastDay.getDate() - 1);
  const format = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return `${range.from} to ${format(lastDay)}`;
}

async function getActivityRows(range) {
  const [rows] = await pool.query(`
    SELECT CONVERT('Kitchen' USING utf8mb4) COLLATE utf8mb4_unicode_ci AS module,
      CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS item_name,
      CONVERT(COALESCE(t.unit, i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci AS unit,
      CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci AS action, t.quantity, t.transaction_date,
      CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS action_by,
      CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci AS reason
    FROM kitchen_transactions t JOIN kitchen_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
    WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)
    UNION ALL
    SELECT CONVERT('Spa' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.unit, i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci, t.quantity, t.transaction_date,
      CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci
    FROM spa_transactions t JOIN spa_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
    WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)
    UNION ALL
    SELECT CONVERT('Shop' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.unit, i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci, t.quantity, t.transaction_date,
      CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci
    FROM shop_transactions t JOIN shop_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
    WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)
    UNION ALL
    SELECT CONVERT('Gym' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.unit, i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci, t.quantity, t.transaction_date,
      CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci
    FROM gym_transactions t JOIN gym_inventory i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
    WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)
    UNION ALL
    SELECT CONVERT('Supplies' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.unit, i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci, t.quantity, t.transaction_date,
      CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci
    FROM supplies_transactions t JOIN supplies_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
    WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)
    UNION ALL
    SELECT CONVERT('Laundry' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.unit, i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci, t.quantity, t.transaction_date,
      CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci
    FROM laundry_transactions t JOIN laundry_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
    WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)
    UNION ALL
    SELECT CONVERT('General Supplies' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.unit, i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(CASE WHEN t.type = 'RESTOCK' THEN 'restock' WHEN t.type = 'WITHDRAWAL' THEN 'withdraw' ELSE 'edited' END USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      t.quantity, t.created_at, CONVERT(COALESCE(u.display_name, u.email) USING utf8mb4) COLLATE utf8mb4_unicode_ci,
      CONVERT(COALESCE(t.notes,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci
    FROM transactions t JOIN general_supplies i ON t.item_id = i.id
    LEFT JOIN users u ON t.recorded_by_user_id = u.id
    WHERE t.item_source = 'general_supplies' AND t.created_at >= ? AND t.created_at < DATE_ADD(?, INTERVAL 1 DAY)
    ORDER BY transaction_date DESC
  `, Array(7).fill([range.from, range.to]).flat());
  const departmentByTable = {
    kitchen_items: 'Kitchen', spa_items: 'Spa', shop_items: 'Shop', gym_inventory: 'Gym',
    supplies_items: 'Supplies', laundry_items: 'Laundry', general_supplies: 'General Supplies'
  };
  const [sessions] = await pool.query(`SELECT s.counted_on,s.reference_label,s.lines,COALESCE(u.display_name,u.email) AS action_by
    FROM stock_count_sessions s LEFT JOIN users u ON u.id=s.created_by
    WHERE s.counted_on>=? AND s.counted_on<=? ORDER BY s.counted_on DESC,s.id DESC`, [range.from, range.to]);
  const countRows = sessions.flatMap(session => {
    let lines = [];
    try { lines = Array.isArray(session.lines) ? session.lines : JSON.parse(session.lines || '[]'); } catch { lines = []; }
    return lines.filter(line => departmentByTable[line.source_table]).map(line => ({
      module: departmentByTable[line.source_table], item_name: line.name, unit: line.unit,
      action: 'count adjustment', quantity: Number(line.actual) - Number(line.previous),
      transaction_date: session.counted_on, action_by: session.action_by || '—',
      reason: `${session.reference_label}: ${line.previous} to ${line.actual}`,
      previous_quantity: Number(line.previous), actual_quantity: Number(line.actual)
    }));
  });
  return [...rows, ...countRows].sort((a, b) => new Date(b.transaction_date) - new Date(a.transaction_date));
}

function parseListQuantity(value) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (!/^\d{1,8}(?:\.\d{1,3})?$/.test(text)) return null;
  const quantity = Number(text);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : null;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

router.use(requireAuth);

const reorderSources = [
  ['kitchen_items', 'Kitchen'], ['spa_items', 'Spa'], ['shop_items', 'Shop'],
  ['supplies_items', 'Supplies'], ['laundry_items', 'Laundry'],
  ['gym_inventory', 'Gym'], ['general_supplies', 'General Supplies']
];

router.put('/inventory-settings/:sourceTable/:itemId', async (req, res) => {
  const tables = new Set(reorderSources.map(([table]) => table));
  const { sourceTable, itemId } = req.params;
  const { item_type = 'stocked', auto_reorder_enabled = false, reorder_level = 0, reorder_target = null } = req.body;
  const enabled = auto_reorder_enabled === true || auto_reorder_enabled === 1 || auto_reorder_enabled === '1';
  const minimum = Number(reorder_level);
  const target = reorder_target == null || reorder_target === '' ? null : Number(reorder_target);
  if (!tables.has(sourceTable)) return res.status(400).json({ error: 'Unknown inventory module.' });
  if (!['stocked', 'tracked', 'purchase_only'].includes(item_type)) return res.status(400).json({ error: 'Choose a valid item behavior.' });
  if (!Number.isInteger(Number(itemId)) || Number(itemId) < 1) return res.status(400).json({ error: 'Invalid inventory item.' });
  if (enabled && (item_type !== 'stocked' || !Number.isFinite(minimum) || minimum <= 0 || !Number.isFinite(target) || target <= minimum)) {
    return res.status(400).json({ error: 'Automatic reorder needs a positive minimum and a target greater than that minimum.' });
  }
  const effectiveEnabled = enabled && item_type === 'stocked';
  const effectiveMinimum = item_type === 'stocked' && Number.isFinite(minimum) ? minimum : 0;
  const effectiveTarget = item_type === 'stocked' ? target : null;
  try {
    const [result] = await pool.query(
      `UPDATE \`${sourceTable}\` SET item_type = ?, auto_reorder_enabled = ?, reorder_level = ?, reorder_target = ? WHERE id = ? AND is_active = 1 AND is_folder = 0`,
      [item_type, effectiveEnabled ? 1 : 0, effectiveMinimum, effectiveTarget, Number(itemId)]
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Active inventory item not found.' });
    res.json({ success: true });
  } catch (err) {
    console.error('[Inventory Settings Error]', err);
    res.status(500).json({ error: 'Could not save inventory behavior.' });
  }
});

// GET /api/reports/statement-download — Public/Secure printable statement PDF download
router.get('/statement-download', async (req, res) => {
  try {
    const period = req.query.period || 'all';
    const reportRange = resolveReportRange(period, req.query.from, req.query.to);
    if (!reportRange) return res.status(400).json({ error: 'Invalid report period or date range.' });
    const dateStr = new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' });
    const requesterName = req.user.display_name || 'Administrator';

    const departmentMap = { kitchen: 'Kitchen', spa: 'Spa', shop: 'Shop', gym: 'Gym', supplies: 'Supplies', laundry: 'Laundry', general_supplies: 'General Supplies' };
    const departmentKey = String(req.query.department || 'all').trim().toLowerCase();
    if (departmentKey !== 'all' && !departmentMap[departmentKey]) return res.status(400).json({ error: 'Choose a valid department.' });
    const department = departmentMap[departmentKey] || null;
    const allActivityRows = await getActivityRows(reportRange);
    const activityRows = department ? allActivityRows.filter(row => row.module === department) : allActivityRows;
    const pdfBuffer = await generateActivityPDFBuffer(activityRows, reportRange, dateStr, requesterName, period, department);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Swiss_Side_${department || 'Activity'}_${reportRange.from}_to_${reportRange.to}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error('[Statement Download Error]', err);
    res.status(500).json({ error: 'Server error generating operations statement PDF.' });
  }
});

router.get('/summary', async (req, res) => {
  try {
    const results = await Promise.all([
      pool.query('SELECT COUNT(*) as count FROM kitchen_items WHERE is_active = 1 AND is_folder = 0'),
      pool.query('SELECT COUNT(*) as count FROM spa_items WHERE is_active = 1 AND is_folder = 0'),
      pool.query('SELECT COUNT(*) as count FROM shop_items WHERE is_active = 1 AND is_folder = 0'),
      pool.query('SELECT COUNT(*) as count FROM gym_inventory WHERE is_active = 1 AND is_folder = 0'),
      pool.query('SELECT COUNT(*) as count FROM supplies_items WHERE is_active = 1 AND is_folder = 0'),
      pool.query('SELECT COUNT(*) as count FROM laundry_items WHERE is_active = 1 AND is_folder = 0'),
      pool.query('SELECT COUNT(*) as count FROM accommodation_houses WHERE is_active = 1'),
      pool.query('SELECT COUNT(*) as count FROM needs WHERE status != "fulfilled" AND is_active = 1')
    ]);
    res.json({
      kitchen: results[0][0][0].count,
      spa: results[1][0][0].count,
      shop: results[2][0][0].count,
      gym: results[3][0][0].count,
      supplies: results[4][0][0].count,
      laundry: results[5][0][0].count,
      accommodation: results[6][0][0].count,
      needs: results[7][0][0].count
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// GET /api/reports/analytics — Dynamic operational analytics for dashboard
router.get('/analytics', async (req, res) => {
  try {
    const { from, to } = req.query;
    if (!isValidReportRange(from, to)) {
      return res.status(400).json({ error: 'Valid from and to dates are required.' });
    }
    const departmentNames = {
      kitchen: 'Kitchen', spa: 'Spa', shop: 'Shop', gym: 'Gym',
      supplies: 'Supplies', laundry: 'Laundry', general_supplies: 'General Supplies'
    };
    const departmentKey = String(req.query.department || 'all').toLowerCase();
    if (departmentKey !== 'all' && !departmentNames[departmentKey]) return res.status(400).json({ error: 'Choose a valid department.' });
    const selectedDepartment = departmentNames[departmentKey] || null;
    const activity = (await getActivityRows({ from, to })).filter(row => !selectedDepartment || row.module === selectedDepartment);
    const totalWithdrawalTransactions = activity.filter(row => row.action === 'withdraw').length;
    const totalRestockTransactions = activity.filter(row => row.action === 'restock').length;
    const selectedSources = [
      ['kitchen_items', 'Kitchen'], ['spa_items', 'Spa'], ['shop_items', 'Shop'],
      ['gym_inventory', 'Gym'], ['supplies_items', 'Supplies'], ['laundry_items', 'Laundry'],
      ['general_supplies', 'General Supplies']
    ].filter(([, department]) => !selectedDepartment || department === selectedDepartment);
    const lowStockSql = selectedSources.map(([table]) =>
      `SELECT id FROM \`${table}\` WHERE is_folder=0 AND is_active=1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity<reorder_level AND reorder_level>0`
    ).join(' UNION ALL ');
    const [lowStockRows] = await pool.query(`SELECT COUNT(*) AS count FROM (${lowStockSql}) low_items`);
    const [fulfilledRows] = await pool.query(
      `SELECT COUNT(*) AS count FROM needs WHERE status='fulfilled' AND is_active=1 AND resolved_at>=? AND resolved_at<DATE_ADD(?,INTERVAL 1 DAY)${selectedDepartment ? ' AND department=?' : ''}`,
      selectedDepartment ? [from, to, selectedDepartment] : [from, to]
    );
    const distributionSql = selectedSources.map(([table, department]) =>
      `SELECT '${department}' AS module,COUNT(*) AS count FROM \`${table}\` WHERE is_active=1 AND is_folder=0 AND COALESCE(item_type,'stocked') IN ('stocked','purchase_only','tracked')`
    ).join(' UNION ALL ');
    const [distributionRows] = await pool.query(distributionSql);
    const totalMovementTransactions = totalWithdrawalTransactions + totalRestockTransactions;
    const movementRate = totalMovementTransactions === 0 ? 0 : Math.round((totalWithdrawalTransactions / totalMovementTransactions) * 1000) / 10;
    const itemsBelowThreshold = Number(lowStockRows[0]?.count || 0);
    const fulfilledRequests = Number(fulfilledRows[0]?.count || 0);
    const moduleDistribution = distributionRows.map(row => ({ module: row.module, count: Number(row.count || 0) }));

    res.json({
      stockTurnover: totalWithdrawalTransactions,
      itemsBelowThreshold,
      fulfilledRequests,
      movementRate,
      moduleDistribution
    });
  } catch (err) {
    console.error('[Get Analytics Error]', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// GET /api/reports/movements — Ledger of movements across all or selected modules
router.get('/movements', async (req, res) => {
  const { from, to, module } = req.query;

  if (!from || !to || isNaN(Date.parse(from)) || isNaN(Date.parse(to))) {
    return res.status(400).json({ error: 'Valid "from" and "to" dates are required.' });
  }

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(500, parseInt(req.query.limit) || 100);
  const offset = (page - 1) * limit;

  const moduleMap = {
    kitchen: {
      moduleName: 'Kitchen',
      query: `SELECT CONVERT('Kitchen' USING utf8mb4) COLLATE utf8mb4_unicode_ci as module,
                CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci as item_name,
                CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci as action, t.quantity, t.transaction_date,
                CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci as action_by,
                CONVERT(COALESCE(t.unit,i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci as unit,
                CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci as reason
              FROM kitchen_transactions t JOIN kitchen_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
              WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)`
    },
    spa: {
      moduleName: 'Spa',
      query: `SELECT CONVERT('Spa' USING utf8mb4) COLLATE utf8mb4_unicode_ci as module,
                CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci as item_name,
                CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci as action, t.quantity, t.transaction_date,
                CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci as action_by,
                CONVERT(COALESCE(t.unit,i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci as unit,
                CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci as reason
              FROM spa_transactions t JOIN spa_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
              WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)`
    },
    shop: {
      moduleName: 'Shop',
      query: `SELECT CONVERT('Shop' USING utf8mb4) COLLATE utf8mb4_unicode_ci as module,
                CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci as item_name,
                CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci as action, t.quantity, t.transaction_date,
                CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci as action_by,
                CONVERT(COALESCE(t.unit,i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci as unit,
                CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci as reason
              FROM shop_transactions t JOIN shop_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
              WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)`
    },
    gym: {
      moduleName: 'Gym',
      query: `SELECT CONVERT('Gym' USING utf8mb4) COLLATE utf8mb4_unicode_ci as module,
                CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci as item_name,
                CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci as action, t.quantity, t.transaction_date,
                CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci as action_by,
                CONVERT(COALESCE(t.unit,i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci as unit,
                CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci as reason
              FROM gym_transactions t JOIN gym_inventory i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
              WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)`
    },
    supplies: {
      moduleName: 'Supplies',
      query: `SELECT CONVERT('Supplies' USING utf8mb4) COLLATE utf8mb4_unicode_ci as module,
                CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci as item_name,
                CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci as action, t.quantity, t.transaction_date,
                CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci as action_by,
                CONVERT(COALESCE(t.unit,i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci as unit,
                CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci as reason
              FROM supplies_transactions t JOIN supplies_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
              WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)`
    },
    laundry: {
      moduleName: 'Laundry',
      query: `SELECT CONVERT('Laundry' USING utf8mb4) COLLATE utf8mb4_unicode_ci as module,
                CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci as item_name,
                CONVERT(t.action USING utf8mb4) COLLATE utf8mb4_unicode_ci as action, t.quantity, t.transaction_date,
                CONVERT(u.display_name USING utf8mb4) COLLATE utf8mb4_unicode_ci as action_by,
                CONVERT(COALESCE(t.unit,i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci as unit,
                CONVERT(COALESCE(t.reason,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci as reason
              FROM laundry_transactions t JOIN laundry_items i ON t.item_id = i.id LEFT JOIN users u ON t.action_by = u.id
              WHERE t.transaction_date >= ? AND t.transaction_date < DATE_ADD(?, INTERVAL 1 DAY)`
    },
    general_supplies: {
      moduleName: 'General Supplies',
      query: `SELECT CONVERT('General Supplies' USING utf8mb4) COLLATE utf8mb4_unicode_ci as module,
                CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci as item_name,
                CONVERT(CASE WHEN t.type = 'RESTOCK' THEN 'restock' WHEN t.type = 'WITHDRAWAL' THEN 'withdraw' ELSE 'edited' END USING utf8mb4) COLLATE utf8mb4_unicode_ci as action,
                t.quantity, t.created_at as transaction_date,
                CONVERT(COALESCE(u.display_name, u.email) USING utf8mb4) COLLATE utf8mb4_unicode_ci as action_by,
                CONVERT(COALESCE(t.unit,i.unit) USING utf8mb4) COLLATE utf8mb4_unicode_ci as unit,
                CONVERT(COALESCE(t.notes,'') USING utf8mb4) COLLATE utf8mb4_unicode_ci as reason
              FROM transactions t JOIN general_supplies i ON t.item_id = i.id LEFT JOIN users u ON t.recorded_by_user_id = u.id
              WHERE t.item_source = 'general_supplies' AND t.created_at >= ? AND t.created_at < DATE_ADD(?, INTERVAL 1 DAY)`
    }
  };

  let activeKeys = Object.keys(moduleMap);
  if (module) {
    const normModule = module.trim().toLowerCase();
    if (!moduleMap[normModule]) {
      return res.status(400).json({ error: 'Choose a valid inventory department.' });
    }
    activeKeys = [normModule];
  }

  try {
    const unionSql = activeKeys.map(k => moduleMap[k].query).join('\nUNION ALL\n');
    const fullSql = `${unionSql}\nORDER BY transaction_date DESC LIMIT ? OFFSET ?`;
    
    const params = [];
    activeKeys.forEach(() => {
      params.push(from, to);
    });
    params.push(limit, offset);

    const [movements] = await pool.query(fullSql, params);
    const countActivity = (await getActivityRows({ from, to }))
      .filter(row => row.action === 'count adjustment' && (!module || row.module === moduleMap[module.trim().toLowerCase()]?.moduleName));
    const combined = [...movements, ...countActivity].sort((a, b) => new Date(b.transaction_date) - new Date(a.transaction_date));
    res.json(combined.slice(0, limit));
  } catch (err) {
    console.error('[Get Movements Error]', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

router.get('/low-stock', async (req, res) => {
  try {
    const [lowStock] = await pool.query(`
      SELECT CONVERT(name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS name,
        CONVERT('Kitchen' USING utf8mb4) COLLATE utf8mb4_unicode_ci AS module,
        quantity, CONVERT(unit USING utf8mb4) COLLATE utf8mb4_unicode_ci AS unit, reorder_level
      FROM kitchen_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT CONVERT(name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        CONVERT('Spa' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        quantity, CONVERT(unit USING utf8mb4) COLLATE utf8mb4_unicode_ci, reorder_level
      FROM spa_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT CONVERT(name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        CONVERT('Shop' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        quantity, CONVERT(unit USING utf8mb4) COLLATE utf8mb4_unicode_ci, reorder_level
      FROM shop_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT CONVERT(name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        CONVERT('Gym' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        quantity, CONVERT(unit USING utf8mb4) COLLATE utf8mb4_unicode_ci, reorder_level
      FROM gym_inventory WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT CONVERT(name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        CONVERT('Supplies' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        quantity, CONVERT(unit USING utf8mb4) COLLATE utf8mb4_unicode_ci, reorder_level
      FROM supplies_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT CONVERT(name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        CONVERT('Laundry' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        quantity, CONVERT(unit USING utf8mb4) COLLATE utf8mb4_unicode_ci, reorder_level
      FROM laundry_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT CONVERT(name USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        CONVERT('General Supplies' USING utf8mb4) COLLATE utf8mb4_unicode_ci,
        quantity, CONVERT(unit USING utf8mb4) COLLATE utf8mb4_unicode_ci, reorder_level
      FROM general_supplies WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      ORDER BY module, name
    `);
    res.json(lowStock);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

router.get('/maintenance', async (req, res) => {
  const { from, to } = req.query;
  const dateFilter = from && to && !isNaN(Date.parse(from)) && !isNaN(Date.parse(to));

  try {
    const kitQuery = dateFilter
      ? `SELECT m.*, i.name as item_name, 'Kitchen' as module, u.display_name as logged_by_name
         FROM kitchen_maintenance m
         JOIN kitchen_items i ON m.item_id = i.id
         LEFT JOIN users u ON m.logged_by = u.id
         WHERE m.created_at BETWEEN ? AND ?
         ORDER BY m.status ASC, m.created_at DESC`
      : `SELECT m.*, i.name as item_name, 'Kitchen' as module, u.display_name as logged_by_name
         FROM kitchen_maintenance m
         JOIN kitchen_items i ON m.item_id = i.id
         LEFT JOIN users u ON m.logged_by = u.id
         ORDER BY m.status ASC, m.created_at DESC`;

    const spaQuery = dateFilter
      ? `SELECT m.*, i.name as item_name, 'Spa' as module, u.display_name as logged_by_name
         FROM spa_maintenance m
         JOIN spa_items i ON m.item_id = i.id
         LEFT JOIN users u ON m.logged_by = u.id
         WHERE m.created_at BETWEEN ? AND ?
         ORDER BY m.status ASC, m.created_at DESC`
      : `SELECT m.*, i.name as item_name, 'Spa' as module, u.display_name as logged_by_name
         FROM spa_maintenance m
         JOIN spa_items i ON m.item_id = i.id
         LEFT JOIN users u ON m.logged_by = u.id
         ORDER BY m.status ASC, m.created_at DESC`;

    const gymQuery = dateFilter
      ? `SELECT m.*, i.name as item_name, 'Gym' as module, u.display_name as logged_by_name
         FROM gym_maintenance m
         JOIN gym_inventory i ON m.item_id = i.id
         LEFT JOIN users u ON m.logged_by = u.id
         WHERE m.created_at BETWEEN ? AND ?
         ORDER BY m.status ASC, m.created_at DESC`
      : `SELECT m.*, i.name as item_name, 'Gym' as module, u.display_name as logged_by_name
         FROM gym_maintenance m
         JOIN gym_inventory i ON m.item_id = i.id
         LEFT JOIN users u ON m.logged_by = u.id
         ORDER BY m.status ASC, m.created_at DESC`;

    const params = dateFilter ? [from, to] : [];

    const [[kit], [spa], [gym]] = await Promise.all([
      pool.query(kitQuery, params),
      pool.query(spaQuery, params),
      pool.query(gymQuery, params)
    ]);

    const all = [...kit, ...spa, ...gym].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    res.json(all);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// POST /api/reports/email — Compile and email HTML summary report OR detailed PDF attachment
router.post('/email', async (req, res) => {
  const { email, format } = req.body;
  const period = req.body.period || '7d';
  const reportRange = resolveReportRange(period, req.body.from, req.body.to);
  const departments = { kitchen: 'Kitchen', spa: 'Spa', shop: 'Shop', gym: 'Gym', supplies: 'Supplies', laundry: 'Laundry', general_supplies: 'General Supplies' };
  const departmentKey = String(req.body.department || 'all').toLowerCase();
  if (departmentKey !== 'all' && !departments[departmentKey]) return res.status(400).json({ error: 'Choose a valid department.' });
  const selectedDepartment = departments[departmentKey] || null;
  if (!email) {
    return res.status(400).json({ error: 'Email address is required.' });
  }
  if (!reportRange) return res.status(400).json({ error: 'Invalid report period.' });

  const isDetailed = format === 'detailed';

  try {
    // SECTION 1: HEADER & USER PROFILE FETCH
    const dateStr = new Date().toLocaleDateString('en-GB'); // DD/MM/YYYY
    const requesterName = req.user.display_name || 'Administrator';

    // Fetch zero stock items
    const [zeroStockRows] = await pool.query(`
      SELECT name, 'Kitchen' as module, unit FROM kitchen_items WHERE is_folder = 0 AND quantity = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked'
      UNION ALL
      SELECT name, 'Spa', unit FROM spa_items WHERE is_folder = 0 AND quantity = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked'
      UNION ALL
      SELECT name, 'Shop', unit FROM shop_items WHERE is_folder = 0 AND quantity = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked'
      UNION ALL
      SELECT name, 'Gym', unit FROM gym_inventory WHERE is_folder = 0 AND quantity = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked'
      UNION ALL
      SELECT name, 'Supplies', unit FROM supplies_items WHERE is_folder = 0 AND quantity = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked'
      UNION ALL
      SELECT name, 'Laundry', unit FROM laundry_items WHERE is_folder = 0 AND quantity = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked'
      UNION ALL
      SELECT name, 'General Supplies', unit FROM general_supplies WHERE is_folder = 0 AND quantity = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked'
      ORDER BY name
    `);
    const zeroStock = zeroStockRows.filter(row => !selectedDepartment || row.module === selectedDepartment);

    // Fetch low stock warnings (quantity < reorder_level AND reorder_level > 0 AND is_active = 1)
    const [lowStockRows] = await pool.query(`
      SELECT name, 'Kitchen' as module, quantity, unit, reorder_level FROM kitchen_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT name, 'Spa', quantity, unit, reorder_level FROM spa_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT name, 'Shop', quantity, unit, reorder_level FROM shop_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT name, 'Gym', quantity, unit, reorder_level FROM gym_inventory WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT name, 'Supplies', quantity, unit, reorder_level FROM supplies_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT name, 'Laundry', quantity, unit, reorder_level FROM laundry_items WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      UNION ALL
      SELECT name, 'General Supplies', quantity, unit, reorder_level FROM general_supplies WHERE is_folder = 0 AND is_active = 1 AND COALESCE(item_type,'stocked')='stocked' AND auto_reorder_enabled=1 AND quantity < reorder_level AND reorder_level > 0
      ORDER BY name
    `);
    const lowStock = lowStockRows.filter(row => !selectedDepartment || row.module === selectedDepartment);

    // Fetch pending maintenance sorted by days_open DESC (TASK 2 Swaps m.issue -> m.description and DATEDIFF)
    const [pendingMaintRows] = await pool.query(`
      SELECT 'Kitchen' as module, m.description, m.status,
             i.name as item, DATEDIFF(NOW(), m.created_at) as days_open
      FROM kitchen_maintenance m
      JOIN kitchen_items i ON m.item_id = i.id
      WHERE m.status = 'pending'
      UNION ALL
      SELECT 'Spa' as module, m.description, m.status,
             i.name as item, DATEDIFF(NOW(), m.created_at) as days_open
      FROM spa_maintenance m
      JOIN spa_items i ON m.item_id = i.id
      WHERE m.status = 'pending'
      UNION ALL
      SELECT 'Gym' as module, m.description, m.status,
             i.name as item, DATEDIFF(NOW(), m.created_at) as days_open
      FROM gym_maintenance m
      JOIN gym_inventory i ON m.item_id = i.id
      WHERE m.status = 'pending'
      ORDER BY days_open DESC
    `);
    const pendingMaint = pendingMaintRows.filter(row => !selectedDepartment || row.module === selectedDepartment);

    const [needsRes] = await pool.query(`
      SELECT status, department, COALESCE(urgency, 'Medium') as urgency, COALESCE(item, '') as item, COALESCE(estimated_price, 0) as estimated_price, COALESCE(currency, 'KSH') as currency, created_at
      FROM needs
      WHERE is_active = 1 AND status IN ('pending', 'approved', 'ordered')${selectedDepartment ? ' AND department=?' : ''}
      ORDER BY
        CASE COALESCE(urgency, 'Medium') WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,
        created_at ASC
    `, selectedDepartment ? [selectedDepartment] : []);

    const pendingCount = needsRes.filter(n => (n.status || '').toLowerCase() === 'pending').length;
    const approvedCount = needsRes.filter(n => (n.status || '').toLowerCase() === 'approved').length;
    const orderedCount = needsRes.filter(n => (n.status || '').toLowerCase() === 'ordered').length;
    const highUrgencyNeeds = needsRes.filter(n => (n.urgency || '').toLowerCase() === 'high' || (n.urgency || '').toLowerCase() === 'critical');

    const activity = (await getActivityRows(reportRange)).filter(row => !selectedDepartment || row.module === selectedDepartment);
    const summaryDepartments = selectedDepartment ? [selectedDepartment] : Object.values(departments);
    const movementSummary = summaryDepartments.map(module => ({
      module,
      withdrawals: activity.filter(row => row.module === module && row.action === 'withdraw').length,
      restocks: activity.filter(row => row.module === module && row.action === 'restock').length
    }));
    let totalWithdrawalsCount = 0;
    let totalRestocksCount = 0;
    movementSummary.forEach(row => {
      totalWithdrawalsCount += parseInt(row.withdrawals || 0);
      totalRestocksCount += parseInt(row.restocks || 0);
    });

    // Fetch all stock items for complete listing
    // The summary email only needs counts. Load the full inventory list for
    // the itemized PDF format only.
    const [stockSummaryRows] = isDetailed ? await pool.query(`
      SELECT 'Kitchen' as module, COUNT(*) as item_count FROM kitchen_items WHERE is_active = 1 AND is_folder = 0
      UNION ALL
      SELECT 'Spa', COUNT(*) FROM spa_items WHERE is_active = 1 AND is_folder = 0
      UNION ALL
      SELECT 'Shop', COUNT(*) FROM shop_items WHERE is_active = 1 AND is_folder = 0
      UNION ALL
      SELECT 'Gym', COUNT(*) FROM gym_inventory WHERE is_active = 1 AND is_folder = 0
      UNION ALL
      SELECT 'Supplies', COUNT(*) FROM supplies_items WHERE is_active = 1 AND is_folder = 0
      UNION ALL
      SELECT 'Laundry', COUNT(*) FROM laundry_items WHERE is_active = 1 AND is_folder = 0
    `) : [[]];

    const stockSummary = stockSummaryRows.filter(row => !selectedDepartment || row.module === selectedDepartment);
    const rangeLabel = reportRangeLabel(reportRange, true);
    const subject = `Swiss Side Inventory Report${selectedDepartment ? ` — ${selectedDepartment}` : ''} — ${reportPeriodLabel(period)} (${rangeLabel}) — ${dateStr}`;

    if (!isDetailed) {
      const totalActivity = totalWithdrawalsCount + totalRestocksCount;
      const summaryHtml = `<!doctype html><html><body style="margin:0;background:#f4f1ee;font-family:Arial,sans-serif;color:#1a1a1a"><main style="max-width:640px;margin:24px auto;background:#fff;padding:28px;border-top:4px solid #A0604E"><p style="margin:0;color:#A0604E;font-size:12px;font-weight:bold;text-transform:uppercase">Swiss Side · Operations summary</p><h1 style="font-size:24px;margin:8px 0">${selectedDepartment ? `${escapeHtml(selectedDepartment)} · ` : ''}${reportPeriodLabel(period)}</h1><p style="color:#555">Activity: ${rangeLabel}<br>Prepared ${dateStr} by ${escapeHtml(requesterName)}</p><h2 style="font-size:16px;border-bottom:1px solid #ddd;padding-bottom:8px">Activity in selected period</h2><p><strong>${totalActivity}</strong> transactions · <strong>${totalWithdrawalsCount}</strong> withdrawals · <strong>${totalRestocksCount}</strong> restocks</p><p>${movementSummary.map(row => `${row.module}: ${row.withdrawals} withdrawals, ${row.restocks} restocks`).join('<br>')}</p><h2 style="font-size:16px;border-bottom:1px solid #ddd;padding-bottom:8px">Current snapshot · ${dateStr}</h2><p><strong>${zeroStock.length}</strong> items at zero stock · <strong>${lowStock.length}</strong> below reorder level · <strong>${pendingMaint.length}</strong> open maintenance tickets · <strong>${needsRes.length}</strong> open requests</p><p style="margin-top:24px;color:#777;font-size:12px">This email summarizes activity for the selected period. Stock levels and open-work counts are current as of the preparation date. Use the detailed PDF option for itemized records.</p></main></body></html>`;
      const summaryText = [
        `Swiss Side Operations Summary — ${reportPeriodLabel(period)}`,
        `Activity: ${rangeLabel}`,
        `Prepared ${dateStr} by ${requesterName}`,
        '',
        `Activity: ${totalActivity} transactions (${totalWithdrawalsCount} withdrawals; ${totalRestocksCount} restocks)`,
        ...movementSummary.map(row => `${row.module}: ${row.withdrawals} withdrawals; ${row.restocks} restocks`),
        '',
        `Current snapshot (${dateStr}): ${zeroStock.length} zero-stock items; ${lowStock.length} items below reorder level; ${pendingMaint.length} open maintenance tickets; ${needsRes.length} open requests.`,
        'Stock and open-work counts reflect current status, not historical values for the selected period.'
      ].join('\n');
      await sendCustomEmail(email, subject, summaryText, summaryHtml);
      return res.json({ success: true, message: `Summary report sent to ${email}` });
    }

    if (isDetailed) {
      // 1. GENERATE DETAILED PDF ATTACHMENT
      const activityRows = activity.filter(row => !selectedDepartment || row.module === selectedDepartment);
      const pdfBuffer = await generateActivityPDFBuffer(activityRows, reportRange, dateStr, requesterName, period, selectedDepartment);

      // 2. CONSTRUCT GORGEOUS HTML EMAIL NOTIFYING OF ATTACHMENT (Strictly Emoji-Free!)
      const detailedEmailHtml = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <title>Swiss Side Operational Statement</title>
        </head>
        <body style="margin:0;padding:0;background-color:#f4f1ee;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f1ee;padding:40px 0;">
            <tr>
              <td align="center">
                <table width="560" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:4px;overflow:hidden;border:1px solid #e0dbd6;box-shadow: 0 4px 10px rgba(0,0,0,0.05);">
                  
                  <!-- HEADER -->
                  <tr>
                    <td align="center" style="background-color:#1a1a1a;padding:40px;">
                      <img src="https://swiss-side.store/logo.png" alt="Swiss Side Logo" width="80" style="display:block;margin-bottom:20px;border-radius:4px;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td align="center">
                            <div style="width:8px;height:8px;background-color:#A0604E;border-radius:50%;display:inline-block;margin-right:10px;vertical-align:middle;"></div>
                            <span style="color:#ffffff;font-size:13px;font-weight:700;letter-spacing:0.15em;text-transform:uppercase;vertical-align:middle;">Swiss Side</span>
                            <span style="color:#666;font-size:13px;font-weight:400;letter-spacing:0.1em;text-transform:uppercase;vertical-align:middle;margin-left:6px;">Management</span>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <!-- Thin accent line -->
                  <tr>
                    <td style="background-color:#A0604E;height:2px;line-height:2px;font-size:2px;">&nbsp;</td>
                  </tr>

                  <!-- BODY -->
                  <tr>
                    <td style="padding:48px 40px 40px;">
                      <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.15em;text-transform:uppercase;color:#A0604E;">Operational Ledger</p>
                      <h1 style="margin:0 0 24px;font-size:26px;font-weight:700;color:#1a1a1a;letter-spacing:-0.02em;line-height:1.2;">Detailed Report Ready</h1>
                      
                      <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#4a4a4a;">
                        Hello,
                      </p>
                      <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#4a4a4a;">
                        The detailed Swiss Side Training Camp Operations &amp; Inventory Statement requested by <strong>${requesterName}</strong> has been successfully compiled and is attached directly to this message.
                      </p>
                      <p style="margin:0 0 32px;font-size:15px;line-height:1.7;color:#4a4a4a;">
                        This document contains the comprehensive ledger lists: system-critical zero stock alerts, low-stock reorder thresholds, pending maintenance logs, open procurement requisitions, and current month transactional activity metrics.
                      </p>

                      <!-- Expiry notice -->
                      <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:32px;">
                        <tr>
                          <td style="background-color:#f9f7f5;border-left:3px solid #A0604E;padding:14px 18px;border-radius:0 3px 3px 0;">
                            <p style="margin:0;font-size:13px;color:#666;line-height:1.5;">
                              You can download and store the attached PDF ledger directly on your local device. If you did not request this ledger statement, please report it to your system administrator.
                            </p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <!-- Divider -->
                  <tr>
                    <td style="padding:0 40px;">
                      <div style="border-top:1px solid #ede9e5;"></div>
                    </td>
                  </tr>

                  <!-- Footer -->
                  <tr>
                    <td style="background-color:#f9f7f5;border-top:1px solid #ede9e5;padding:16px 40px;text-align:center;">
                      <span style="font-size:10px;color:#bbb;letter-spacing:0.1em;text-transform:uppercase;">Swiss Side Training Camp &mdash; Iten, Kenya</span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
        </html>
      `;

      const pdfFilename = `Swiss_Side_Report_${dateStr.replace(/\//g, '-')}.pdf`;
      await sendDetailedReportWithAttachment(email, subject, subject, detailedEmailHtml, pdfBuffer, pdfFilename);

      return res.json({ success: true, message: `Detailed PDF report successfully generated and sent to ${email}` });
    }

    // Otherwise format === 'summary', generate HTML report as body (Strictly Emoji-Free!)
    const emailHtml = `
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <title>Swiss Side System Statement</title>
      </head>
      <body style="margin:0;padding:0;background-color:#f4f1ee;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f1ee;padding:40px 0;">
          <tr>
            <td align="center">
              <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:4px;overflow:hidden;border:1px solid #e0dbd6;box-shadow: 0 4px 10px rgba(0,0,0,0.05);">
                
                <!-- HEADER -->
                <tr>
                  <td align="center" style="background-color:#1a1a1a;padding:40px 40px;">
                    <img src="https://swiss-side.store/logo.png" alt="Swiss Side Logo" width="100" style="display:block;margin-bottom:20px;border-radius:4px;">
                    <table width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        <td align="center">
                          <div style="width:8px;height:8px;background-color:#A0604E;border-radius:50%;display:inline-block;margin-right:10px;vertical-align:middle;"></div>
                          <span style="color:#ffffff;font-size:13px;font-weight:700;letter-spacing:0.15em;text-transform:uppercase;vertical-align:middle;">Swiss Side</span>
                          <span style="color:#666;font-size:13px;font-weight:400;letter-spacing:0.1em;text-transform:uppercase;vertical-align:middle;margin-left:6px;">Management</span>
                        </td>
                      </tr>
                    </table>
                    <div style="color:#ffffff;font-size:18px;font-weight:700;margin-top:15px;text-transform:uppercase;letter-spacing:0.05em;">Swiss Side Inventory Report</div>
                    <div style="color:#888888;font-size:12px;margin-top:5px;">Run Date: ${dateStr} | Activity period: ${reportPeriodLabel(period)} (${rangeLabel})</div>
                  </td>
                </tr>
                <!-- Thin accent line -->
                <tr>
                  <td style="background-color:#A0604E;height:2px;line-height:2px;font-size:2px;">&nbsp;</td>
                </tr>

                <tr>
                  <td style="padding:40px;">
                    
                    <!-- SECTION 2 — CRITICAL ALERTS -->
                    <h3 style="margin:0 0 15px;font-size:14px;font-weight:700;text-transform:uppercase;color:#991b1b;border-bottom:1px solid #eee;padding-bottom:5px;">1. Critical Alerts (Zero Stock)</h3>
                    ${zeroStock.length > 0 ? `
                      <table width="100%" cellpadding="8" cellspacing="0" style="font-size:13px;color:#4a4a4a;margin-bottom:30px;border-collapse:collapse;">
                        <thead>
                          <tr style="background-color:#f9f9f9;text-align:left;">
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Item Description</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Department</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;text-align:right;">Stock Level</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${zeroStock.map(row => `
                            <tr style="background-color:#FCEBEB;">
                              <td style="border-bottom:1px solid #eee;padding:8px;color:#A32D2D;font-weight:bold;">${row.name}</td>
                              <td style="border-bottom:1px solid #eee;padding:8px;color:#A32D2D;">${row.module}</td>
                              <td align="right" style="border-bottom:1px solid #eee;padding:8px;font-weight:700;color:#A32D2D;">0 ${row.unit || 'pcs'}</td>
                            </tr>
                          `).join('')}
                        </tbody>
                      </table>
                    ` : `
                      <p style="font-size:13px;color:#15803d;background-color:#f0fdf4;padding:10px;border-radius:4px;margin-bottom:30px;font-weight:bold;">
                        OK - All systems healthy. No inventory items are currently at zero stock.
                      </p>
                    `}


                    <!-- SECTION 3 — LOW STOCK WARNINGS -->
                    <h3 style="margin:20px 0 15px;font-size:14px;font-weight:700;text-transform:uppercase;color:#854F0B;border-bottom:1px solid #eee;padding-bottom:5px;">2. Low Stock Warnings</h3>
                    ${lowStock.length > 0 ? `
                      <table width="100%" cellpadding="8" cellspacing="0" style="font-size:13px;color:#4a4a4a;margin-bottom:30px;border-collapse:collapse;">
                        <thead>
                          <tr style="background-color:#f9f9f9;text-align:left;">
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Item Description</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Department</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;text-align:right;">Current Stock</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;text-align:right;">Reorder Level</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${lowStock.map(row => `
                            <tr style="background-color:#FAEEDA;">
                              <td style="border-bottom:1px solid #eee;padding:8px;color:#633806;font-weight:bold;">${row.name}</td>
                              <td style="border-bottom:1px solid #eee;padding:8px;color:#633806;">${row.module}</td>
                              <td align="right" style="border-bottom:1px solid #eee;padding:8px;font-weight:700;color:#633806;">${row.quantity} ${row.unit || 'pcs'}</td>
                              <td align="right" style="border-bottom:1px solid #eee;padding:8px;color:#633806;">${row.reorder_level} ${row.unit || 'pcs'}</td>
                            </tr>
                          `).join('')}
                        </tbody>
                      </table>
                    ` : `
                      <p style="font-size:13px;color:#15803d;background-color:#f0fdf4;padding:10px;border-radius:4px;margin-bottom:30px;font-weight:bold;">
                        OK - All stock levels are currently above reorder thresholds.
                      </p>
                    `}


                    <!-- SECTION 4 — PENDING MAINTENANCE -->
                    <h3 style="margin:20px 0 15px;font-size:14px;font-weight:700;text-transform:uppercase;color:#1a1a1a;border-bottom:1px solid #eee;padding-bottom:5px;">3. Pending Maintenance Log</h3>
                    ${pendingMaint.length > 0 ? `
                      <table width="100%" cellpadding="8" cellspacing="0" style="font-size:13px;color:#4a4a4a;margin-bottom:30px;border-collapse:collapse;">
                        <thead>
                          <tr style="background-color:#f9f9f9;text-align:left;">
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Equipment / Item</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Department</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Issue Description</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;text-align:right;">Days Open</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${pendingMaint.map(row => `
                            <tr>
                              <td style="border-bottom:1px solid #eee;padding:8px;font-weight:700;">${row.item}</td>
                              <td style="border-bottom:1px solid #eee;padding:8px;">${row.module}</td>
                              <td style="border-bottom:1px solid #eee;padding:8px;">${row.description}</td>
                              <td align="right" style="border-bottom:1px solid #eee;padding:8px;${row.days_open >= 7 ? 'color:#991b1b;font-weight:bold;' : ''}">
                                ${row.days_open} day(s)
                              </td>
                            </tr>
                          `).join('')}
                        </tbody>
                      </table>
                    ` : `
                      <p style="font-size:13px;color:#4a4a4a;background-color:#f9f9f9;padding:10px;border-radius:4px;margin-bottom:30px;">
                        No pending maintenance tickets in the queue.
                      </p>
                    `}


                    <!-- SECTION 5 — PENDING REQUISITIONS -->
                    <h3 style="margin:20px 0 15px;font-size:14px;font-weight:700;text-transform:uppercase;color:#1a1a1a;border-bottom:1px solid #eee;padding-bottom:5px;">4. Requisitions Status Overview</h3>
                    <p style="font-size:13px;color:#4a4a4a;margin-bottom:15px;font-weight:bold;">
                      Queue Summary: <span style="color:#d97706;">${pendingCount} Pending</span> | <span style="color:#2563eb;">${approvedCount} Approved</span> | <span style="color:#059669;">${orderedCount} Ordered</span>
                    </p>
                    ${highUrgencyNeeds.length > 0 ? `
                      <div style="font-size:12px;font-weight:bold;color:#991b1b;margin-bottom:8px;text-transform:uppercase;">Critical & High Urgency Requests:</div>
                      <table width="100%" cellpadding="8" cellspacing="0" style="font-size:13px;color:#4a4a4a;margin-bottom:30px;border-collapse:collapse;">
                        <thead>
                          <tr style="background-color:#f9f9f9;text-align:left;">
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Requested Item</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;">Status</th>
                            <th style="font-weight:700;border-bottom:1px solid #eee;padding:8px;color:#1a1a1a;text-align:right;">Estimated Cost</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${highUrgencyNeeds.map(row => `
                            <tr>
                              <td style="border-bottom:1px solid #eee;padding:8px;font-weight:700;color:#991b1b;">${row.item}</td>
                              <td style="border-bottom:1px solid #eee;padding:8px;text-transform:capitalize;">${row.status}</td>
                              <td align="right" style="border-bottom:1px solid #eee;padding:8px;font-weight:bold;">${row.currency} ${parseFloat(row.estimated_price).toLocaleString()}</td>
                            </tr>
                          `).join('')}
                        </tbody>
                      </table>
                    ` : `
                      <p style="font-size:13px;color:#4a4a4a;background-color:#f9f9f9;padding:10px;border-radius:4px;margin-bottom:30px;">
                        No critical or high urgency requisitions currently open.
                      </p>
                    `}


                    <!-- SECTION 6 — MOVEMENT SUMMARY -->
                    <h3 style="margin:20px 0 15px;font-size:14px;font-weight:700;text-transform:uppercase;color:#1a1a1a;border-bottom:1px solid #eee;padding-bottom:5px;">5. Activity in Selected Period</h3>
                    <table width="100%" cellpadding="8" cellspacing="0" style="font-size:13px;color:#4a4a4a;border-collapse:collapse;">
                      <thead>
                        <tr style="background-color:#1a1a1a;color:#ffffff;text-align:left;">
                          <th style="font-weight:700;padding:8px;">Department Module</th>
                          <th style="font-weight:700;padding:8px;text-align:right;">Withdrawal Tx</th>
                          <th style="font-weight:700;padding:8px;text-align:right;">Restock Tx</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${movementSummary.map(row => `
                          <tr>
                            <td style="border-bottom:1px solid #eee;padding:8px;font-weight:700;">${row.module} Inventory</td>
                            <td align="right" style="border-bottom:1px solid #eee;padding:8px;">${row.withdrawals} txn(s)</td>
                            <td align="right" style="border-bottom:1px solid #eee;padding:8px;">${row.restocks} txn(s)</td>
                          </tr>
                        `).join('')}
                      </tbody>
                      <tfoot>
                        <tr style="background-color:#f9f9f9;font-weight:700;">
                          <td style="padding:10px;color:#1a1a1a;">TOTAL SYSTEM TRANSACTIONS</td>
                          <td align="right" style="padding:10px;color:#1a1a1a;">${totalWithdrawalsCount} withdrawals</td>
                          <td align="right" style="padding:10px;color:#1a1a1a;">${totalRestocksCount} restocks</td>
                        </tr>
                      </tfoot>
                    </table>

                    <!-- SECTION 7 — STOCK SUMMARY PER DEPARTMENT -->
                    <h3 style="margin:20px 0 15px;font-size:14px;font-weight:700;text-transform:uppercase;color:#1a1a1a;border-bottom:1px solid #eee;padding-bottom:5px;">6. Stock Summary Per Department</h3>
                    <table width="100%" cellpadding="8" cellspacing="0" style="font-size:13px;color:#4a4a4a;border-collapse:collapse;margin-bottom:30px;">
                      <thead>
                        <tr style="background-color:#1a1a1a;color:#ffffff;text-align:left;">
                          <th style="font-weight:700;padding:8px;">Department Module</th>
                          <th style="font-weight:700;padding:8px;text-align:right;">Distinct Items</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${stockSummary.map(row => `
                          <tr>
                            <td style="border-bottom:1px solid #eee;padding:8px;font-weight:700;">${row.module} Inventory</td>
                            <td align="right" style="border-bottom:1px solid #eee;padding:8px;">${row.item_count} item(s)</td>
                          </tr>
                        `).join('')}
                      </tbody>
                    </table>

                  </td>
                </tr>

                <!-- Footer -->
                <tr>
                  <td style="background-color:#f9f7f5;border-top:1px solid #ede9e5;padding:16px 40px;text-align:center;">
                    <span style="font-size:10px;color:#bbb;letter-spacing:0.1em;text-transform:uppercase;">Swiss Side Training Camp &mdash; Iten, Kenya</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `;

    await sendCustomEmail(email, subject, emailHtml, emailHtml);

    res.json({ success: true, message: `HTML report successfully compiled and sent to ${email}` });
  } catch (err) {
    console.error('[Send Email Report Error]', err);
    res.status(500).json({ error: 'Failed to compile or dispatch email report.' });
  }
});

// =========================================================================
// Saved shopping lists
// =========================================================================
// GET /api/reports/shopping-lists — List all shopping lists
router.get('/shopping-lists', async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM shopping_lists WHERE list_type = 'manual' OR id IN (SELECT shopping_list_id FROM kitchen_budget_plans WHERE shopping_list_id IS NOT NULL) ORDER BY created_at DESC");
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// POST /api/reports/shopping-lists — Create a new named shopping list
router.post('/shopping-lists', async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Shopping list name is required.' });
  try {
    const [result] = await pool.query('INSERT INTO shopping_lists (name, status, list_type) VALUES (?, "Draft", "manual")', [name]);
    res.status(201).json({ id: result.insertId, name, status: 'Draft' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// GET /api/reports/shopping-lists/:id — Get shopping list and its items
router.get('/shopping-lists/:id', async (req, res) => {
  try {
    const [lists] = await pool.query('SELECT * FROM shopping_lists WHERE id = ?', [req.params.id]);
    const list = lists[0];
    if (!list) return res.status(404).json({ error: 'Shopping list not found.' });

    const [items] = await pool.query('SELECT * FROM shopping_list_items WHERE list_id = ? ORDER BY department, name', [req.params.id]);
    list.items = items;
    res.json(list);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// PUT /api/reports/shopping-lists/:id — Update list details (e.g. status)
router.put('/shopping-lists/:id', async (req, res) => {
  const { name, status } = req.body;
  try {
    const [lists] = await pool.query('SELECT * FROM shopping_lists WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!lists.length) return res.status(404).json({ error: 'Shopping list not found.' });

    let sql = 'UPDATE shopping_lists SET id = id';
    const params = [];
    if (name) { sql += ', name = ?'; params.push(name); }
    if (status) { sql += ', status = ?'; params.push(status); }
    sql += ' WHERE id = ?';
    params.push(req.params.id);

    await pool.query(sql, params);
    const [[after]]=await pool.query('SELECT * FROM shopping_lists WHERE id=?',[req.params.id]);
    await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'SHOPPING_LIST_EDITED','Needs',JSON.stringify({entity:{id:Number(req.params.id),name:after?.name},old_value:lists[0],new_value:after})]);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// DELETE /api/reports/shopping-lists/:id — Delete a list (items deleted cascade)
router.delete('/shopping-lists/:id', async (req, res) => {
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[list]]=await conn.query('SELECT * FROM shopping_lists WHERE id=? FOR UPDATE',[req.params.id]);
    if(!list){await conn.rollback();return res.status(404).json({error:'Shopping list not found.'});}
    const [[plan]]=await conn.query('SELECT id FROM kitchen_budget_plans WHERE shopping_list_id=? LIMIT 1 FOR UPDATE',[req.params.id]);
    if(plan){await conn.rollback();return res.status(409).json({error:'Delete this linked draft from Weekly Shopping → Saved budgets.'});}
    if(list.status!=='Draft'){await conn.rollback();return res.status(409).json({error:'Only an unsubmitted draft list can be deleted.'});}
    const [[purchased]]=await conn.query('SELECT id FROM shopping_list_items WHERE list_id=? AND purchased=1 LIMIT 1 FOR UPDATE',[req.params.id]);
    if(purchased){await conn.rollback();return res.status(409).json({error:'This list has purchase records, so it must be retained.'});}
    await conn.query('DELETE FROM shopping_list_items WHERE list_id=?',[req.params.id]);
    await conn.query('DELETE FROM shopping_lists WHERE id = ?', [req.params.id]);
    await conn.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'SHOPPING_LIST_DELETED','Needs',JSON.stringify({entity:{id:Number(req.params.id),name:list.name},old_value:list,new_value:null})]);
    await conn.commit();
    res.json({ success: true });
  } catch (err) {
    await conn.rollback();
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  } finally { conn.release(); }
});

// POST /api/reports/shopping-lists/:id/items — Add item to list
router.post('/shopping-lists/:id/items', async (req, res) => {
  const suggested_quantity = req.body.suggested_quantity !== undefined ? req.body.suggested_quantity : req.body.quantity;
  const { name, department, unit, price_per_unit, notes, source_table, inventory_item_id } = req.body;
  let lineName = String(name || '').trim();
  let lineDepartment = department || 'General';
  let lineUnit = unit || 'pcs';
  let linePrice = price_per_unit;
  let sourceModule = null;
  let linkedSourceTable = null;
  let linkedInventoryId = null;

  const qty = parseListQuantity(suggested_quantity === undefined ? 1 : suggested_quantity);
  if (qty === null) return res.status(400).json({ error: 'Quantity must be greater than zero and may have up to two decimal places.' });

  try {
    const [listRows] = await pool.query('SELECT id, list_type FROM shopping_lists WHERE id = ?', [req.params.id]);
    if (!listRows.length) return res.status(404).json({ error: 'Shopping list not found.' });
    if (source_table || inventory_item_id) {
      const source = reorderSources.find(([table]) => table === source_table);
      if (!source || !Number.isInteger(Number(inventory_item_id)) || Number(inventory_item_id) < 1) {
        return res.status(400).json({ error: 'Choose a valid registered inventory item.' });
      }
      const [inventoryRows] = await pool.query(
        `SELECT id, name, unit, unit_price FROM \`${source[0]}\` WHERE id = ? AND is_active = 1 AND is_folder = 0 LIMIT 1`,
        [inventory_item_id]
      );
      if (!inventoryRows.length) return res.status(404).json({ error: 'That inventory item is no longer available.' });
      const inventoryItem = inventoryRows[0];
      const [existingLines] = await pool.query(
        'SELECT id FROM shopping_list_items WHERE list_id = ? AND source_table = ? AND inventory_item_id = ? AND purchased = 0 LIMIT 1',
        [req.params.id, source[0], inventoryItem.id]
      );
      if (existingLines.length) return res.status(409).json({ error: 'This inventory item is already in the draft.' });
      lineName = inventoryItem.name;
      lineDepartment = source[1];
      lineUnit = unit || inventoryItem.unit || 'pcs';
      linePrice = price_per_unit == null || price_per_unit === '' ? inventoryItem.unit_price : price_per_unit;
      sourceModule = source[1];
      linkedSourceTable = source[0];
      linkedInventoryId = inventoryItem.id;
    }
    if (!lineName) return res.status(400).json({ error: 'Item name is required.' });
    const price = Number(linePrice || 0);
    if (!Number.isFinite(price) || price < 0) return res.status(400).json({ error: 'Price must be zero or more.' });
    const total = qty * price;
    const [result] = await pool.query(
      `INSERT INTO shopping_list_items
        (list_id, name, department, suggested_quantity, unit, price_per_unit, total_cost, is_manual, notes, module, inventory_item_id, source_table, is_edited, is_included)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 1, 1)`,
      [req.params.id, lineName, lineDepartment, qty, lineUnit, price, total, notes || null, sourceModule, linkedInventoryId, linkedSourceTable]
    );
    res.status(201).json({ id: result.insertId, name: lineName, department: lineDepartment, suggested_quantity: qty, unit: lineUnit, price_per_unit: price, total_cost: total, inventory_item_id: linkedInventoryId, source_table: linkedSourceTable, is_included: 1 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// DELETE /api/reports/shopping-lists/:id/items/:itemId — Delete item from list
router.delete('/shopping-lists/:id/items/:itemId', async (req, res) => {
  try {
    const [lists] = await pool.query('SELECT id,name,list_type FROM shopping_lists WHERE id = ?', [req.params.id]);
    if (!lists.length) return res.status(404).json({ error: 'Shopping list not found.' });
    const [[line]]=await pool.query('SELECT * FROM shopping_list_items WHERE list_id=? AND id=?',[req.params.id,req.params.itemId]);
    if(!line)return res.status(404).json({error:'Shopping list line not found.'});
    if(Number(line.purchased))return res.status(409).json({error:'A purchased line cannot be removed from its history.'});
    if (lists[0].list_type === 'reorder') {
      await pool.query('UPDATE shopping_list_items SET is_included = 0 WHERE list_id = ? AND id = ? AND purchased = 0', [req.params.id, req.params.itemId]);
    } else {
      await pool.query('DELETE FROM shopping_list_items WHERE list_id = ? AND id = ?', [req.params.id, req.params.itemId]);
    }
    await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'SHOPPING_LIST_LINE_REMOVED','Needs',JSON.stringify({entity:{list_id:Number(req.params.id),list_name:lists[0].name,item_id:Number(req.params.itemId),item_name:line.name},old_value:line,new_value:null})]);
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// PUT /api/reports/shopping-lists/:id/items/:itemId — Edit item on list
router.put('/shopping-lists/:id/items/:itemId', async (req, res) => {
  if (req.body.is_included !== undefined && req.body.name === undefined) {
    try {
      const [result] = await pool.query(
        'UPDATE shopping_list_items SET is_included = ? WHERE list_id = ? AND id = ? AND purchased = 0',
        [req.body.is_included ? 1 : 0, req.params.id, req.params.itemId]
      );
      if (!result.affectedRows) {
        const [existing] = await pool.query('SELECT id, purchased FROM shopping_list_items WHERE list_id = ? AND id = ? LIMIT 1', [req.params.id, req.params.itemId]);
        if (!existing.length || existing[0].purchased) return res.status(404).json({ error: 'Draft line not found or already purchased.' });
      }
      return res.json({ success: true, is_included: req.body.is_included ? 1 : 0 });
    } catch (err) {
      console.error('[Shopping List Inclusion Error]', err);
      return res.status(500).json({ error: 'Could not update this draft line.' });
    }
  }
  const suggested_quantity = req.body.suggested_quantity !== undefined ? req.body.suggested_quantity : req.body.quantity;
  const { name, department, unit, price_per_unit, notes } = req.body;
  if (!name) return res.status(400).json({ error: 'Item name is required.' });

  const qty = parseListQuantity(suggested_quantity === undefined ? 1 : suggested_quantity);
  if (qty === null) return res.status(400).json({ error: 'Quantity must be greater than zero and may have up to two decimal places.' });
  const price = price_per_unit || 0;
  const total = qty * price;

  try {
    await pool.query(
      `UPDATE shopping_list_items 
       SET name = ?, department = ?, suggested_quantity = ?, unit = ?, price_per_unit = ?, total_cost = ?, notes = ?, is_edited = 1
       WHERE list_id = ? AND id = ?`,
      [name, department || 'General', qty, unit || 'pcs', price, total, notes || null, req.params.id, req.params.itemId]
    );
    res.json({ success: true, name, department, suggested_quantity: qty, unit, price_per_unit: price, total_cost: total });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// PATCH /api/reports/shopping-lists/:id/items/:itemId/purchase
router.patch('/shopping-lists/:id/items/:itemId/purchase', async (req, res) => {
  const actual_price_paid = req.body.actual_price_paid !== undefined ? req.body.actual_price_paid : req.body.price_paid;
  const { notes, transaction_date } = req.body;
  
  let actualPricePaid = actual_price_paid;
  if (actualPricePaid === undefined) {
    actualPricePaid = 0;
  }
  const actualPrice = parseFloat(actualPricePaid);
  if (isNaN(actualPrice) || actualPrice < 0) {
    return res.status(400).json({ error: 'Valid actual price paid is required (must be >= 0).' });
  }

  if (transaction_date) {
    const selectedDate = new Date(transaction_date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (selectedDate > today) {
      return res.status(400).json({ error: 'Purchase/Restock date cannot be in the future.' });
    }
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // 1. Fetch item
    const [items] = await connection.query(
      'SELECT * FROM shopping_list_items WHERE list_id = ? AND id = ?',
      [req.params.id, req.params.itemId]
    );
    if (!items.length) {
      await connection.rollback();
      connection.release();
      return res.status(404).json({ error: 'Procurement item not found.' });
    }
    const item = items[0];
    if (Number(item.is_included) === 0) {
      await connection.rollback();
      connection.release();
      return res.status(400).json({ error: 'Include this line in the draft before recording its purchase.' });
    }

    const suggestedQty = item.suggested_quantity || 1;
    const totalPaid = actualPrice * suggestedQty;

    // 2. Mark item as purchased
    await connection.query(
      `UPDATE shopping_list_items
       SET purchased = 1,
           purchased_by = ?,
           purchased_at = COALESCE(?, NOW()),
           actual_price_paid = ?,
           total_cost = ?,
           notes = COALESCE(?, notes)
       WHERE id = ?`,
      [req.user.id, transaction_date || null, actualPrice, totalPaid, notes || null, item.id]
    );

    // 3. Automate replenishment in respective department
    const dept = (item.department || '').trim().toLowerCase();
    
    const tableMapping = {
      kitchen: { items: 'kitchen_items', trans: 'kitchen_transactions', key: 'item_id' },
      spa: { items: 'spa_items', trans: 'spa_transactions', key: 'item_id' },
      shop: { items: 'shop_items', trans: 'shop_transactions', key: 'item_id' },
      gym: { items: 'gym_inventory', trans: 'gym_transactions', key: 'item_id' },
      supplies: { items: 'supplies_items', trans: 'supplies_transactions', key: 'item_id' },
      laundry: { items: 'laundry_items', trans: 'laundry_transactions', key: 'item_id' },
      'general supplies': { items: 'general_supplies', trans: null, key: 'item_id' }
    };

    const target = item.source_table && reorderSources.some(([table]) => table === item.source_table)
      ? { items: item.source_table, trans: item.source_table === 'general_supplies' ? null : `${item.source_table.replace('_items', '').replace('gym_inventory', 'gym')}_transactions`, key: 'item_id' }
      : tableMapping[dept];
    if (target) {
      const [invItems] = item.inventory_item_id && item.source_table
        ? await connection.query(`SELECT id, unit, item_type FROM \`${target.items}\` WHERE id = ? AND is_active = 1 LIMIT 1`, [item.inventory_item_id])
        : await connection.query(
          `SELECT id, unit, item_type FROM \`${target.items}\` WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND is_active = 1 LIMIT 1`,
          [item.name]
        );
      
      if (invItems.length && (invItems[0].item_type || 'stocked') === 'stocked') {
        const invItemId = invItems[0].id;
        // Restock quantity
        await connection.query(
          `UPDATE \`${target.items}\` SET quantity = quantity + ?, last_restocked_at = NOW() WHERE id = ?`,
          [suggestedQty, invItemId]
        );
        // Log transaction record
        if (target.trans) {
          await connection.query(
            `INSERT INTO \`${target.trans}\` (${target.key}, action, quantity, unit, transaction_date, reason, action_by)
             VALUES (?, 'restock', ?, ?, COALESCE(?, CURDATE()), ?, ?)`,
            [invItemId, suggestedQty, invItems[0].unit || item.unit, transaction_date || null, `Automated procurement restock: List #${req.params.id}`, req.user.id]
          );
        } else {
          await connection.query(
            `INSERT INTO transactions (item_id, item_source, item_name, type, quantity, unit, person, notes, created_at, recorded_by_user_id)
             SELECT ?, 'general_supplies', name, 'RESTOCK', ?, unit, ?, ?, COALESCE(?, NOW()), ? FROM general_supplies WHERE id = ?`,
            [invItemId, suggestedQty, req.user.display_name || req.user.email, `Automated procurement restock: List #${req.params.id}`, transaction_date || null, req.user.id, invItemId]
          ).catch(err => console.error('[General Supplies Procurement Log Error]', err.message));
        }
      } else if (!invItems.length) {
        // If an item is missing, log a restock_failed warning to audit_logs
        await connection.query(
          'INSERT INTO audit_logs (user_id, action, module, details) VALUES (?, "RESTOCK_FAILED", ?, ?)',
          [
            req.user.id,
            item.department || 'Procurement',
            `Failed restock: Item '${item.name}' (qty: ${suggestedQty}) not found in ${item.department} inventory. List #${req.params.id}`
          ]
        );
      }
    }

    const [[{ count }]] = await connection.query(
      'SELECT COUNT(*) as count FROM shopping_list_items WHERE list_id = ? AND purchased = 0',
      [req.params.id]
    ).catch(() => [[{ count: 1 }]]); // if column missing, don't auto-complete list
    if (count === 0) {
      await connection.query(
        'UPDATE shopping_lists SET status = "Completed", completed_at = NOW() WHERE id = ?',
        [req.params.id]
      );
    } else {
      await connection.query(
        'UPDATE shopping_lists SET status = "Draft", completed_at = NULL WHERE id = ?',
        [req.params.id]
      );
    }

    await connection.commit();
    res.json({ success: true, allCompleted: count === 0 });
  } catch (err) {
    await connection.rollback();
    console.error('[Purchase Error]', err);
    res.status(500).json({ error: 'Server transaction failure.' });
  } finally {
    connection.release();
  }
});

// GET /api/reports/shopping-lists/:id/pdf — Download PDF statement of a shopping list
router.get('/shopping-lists/:id/pdf', async (req, res) => {
  try {
    const [lists] = await pool.query('SELECT * FROM shopping_lists WHERE id = ?', [req.params.id]);
    if (!lists.length) return res.status(404).json({ error: 'Shopping list not found.' });
    const list = lists[0];

    const [items] = await pool.query(
      'SELECT * FROM shopping_list_items WHERE list_id = ? ORDER BY purchased ASC, department, name',
      [req.params.id]
    );

    const pdfBuffer = await generateShoppingListPDF(list, items);

    res.setHeader('Content-Type', 'application/pdf');
    const safeListName = (list.name || 'procurement').replace(/[^a-zA-Z0-9]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="Swiss_Side_Shopping_List_${safeListName}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error('[Shopping List PDF Error]', err);
    res.status(500).json({ error: 'Server error generating shopping list PDF.' });
  }
});

// Helper to generate a clean, emoji-free professional PDF shopping list
function generateShoppingListPDF(list, items) {
  const cleanText = (str) => String(str || '').replace(/[^\x00-\x7F]/g, "").trim();
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const buffers = [];
      doc.on('data', chunk => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', err => reject(err));

      const primaryColor = '#A0604E';
      const brown = '#704538';
      const charcoal = '#1A1A1A';
      const gray = '#6B7280';
      const borderGray = '#E5E7EB';
      const lightGray = '#F7EEE9';

      // ==========================================
      // COMPACT HEADER (PAGE 1)
      // ==========================================
      const logoPath = path.join(__dirname, '../../public/logo.png');
      try {
        doc.image(logoPath, 40, 40, { width: 50 });
      } catch (imgErr) {
        doc.fillColor(primaryColor).font('Helvetica-Bold').fontSize(14).text('SWISS SIDE', 40, 40);
      }

      // Title & Subtitle next to the logo
      doc.fillColor(brown).font('Helvetica-Bold').fontSize(13).text(cleanText('THE SWISS SIDE'), 105, 42);
      doc.fillColor(primaryColor).font('Helvetica-Bold').fontSize(8).text(cleanText('TRAINING CAMP  ·  SHOPPING LIST'), 105, 57);

      // Metadata card on the right
      const dateStr = new Date(list.created_at || Date.now()).toLocaleDateString('en-GB');
      doc.fillColor(gray).font('Helvetica').fontSize(8)
         .text(cleanText(`Created: ${dateStr}`), 380, 42, { align: 'right', width: 175 })
         .text(cleanText(`Status: ${list.status.toUpperCase()}`), 380, 54, { align: 'right', width: 175 });

      // Solid line divider
      doc.strokeColor(primaryColor).lineWidth(1.5).moveTo(40, 105).lineTo(555, 105).stroke();

      // Shopping List Title
      doc.fillColor(charcoal).font('Helvetica-Bold').fontSize(12)
        .text(cleanText(`SHOPPING LIST: ${list.name.toUpperCase()}`), 40, 120, { width: 515, height: 16, lineBreak: false, ellipsis: true });

      // Summary statistics row
      const totalItems = items.length;
      const completedItems = items.filter(i => i.purchased).length;
      const totalEstPrice = items.reduce((sum, item) => sum + (parseFloat(item.suggested_quantity || item.quantity || 1) * parseFloat(item.price_per_unit || 0)), 0);
      const totalActualPrice = items.reduce((sum, item) => sum + (item.purchased ? (parseFloat(item.actual_price_paid || item.price_paid || 0) * parseFloat(item.suggested_quantity || item.quantity || 1)) : 0), 0);

      doc.roundedRect(40, 140, 515, 48, 7).fill(lightGray);
      doc.fillColor(brown).font('Helvetica-Bold').fontSize(9).text('SHOPPING SUMMARY', 52, 150);
      doc.font('Helvetica').fontSize(8)
        .text(`Items: ${totalItems}   |   Bought: ${completedItems} of ${totalItems}`, 52, 164, { width: 220, height: 11, lineBreak: false, ellipsis: true })
         .text(`Estimated KES ${totalEstPrice.toLocaleString()}  |  Paid KES ${totalActualPrice.toLocaleString()}`, 290, 164, { width: 250, height: 11, align: 'right', lineBreak: false, ellipsis: true });

      // Grid table header
      let y = 202;
      doc.fillColor('#FFFFFF').rect(40, y, 515, 24).fill(brown);
      doc.strokeColor(borderGray).lineWidth(0.5).rect(40, y, 515, 24).stroke();

      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
      doc.text('ITEM DESCRIPTION', 45, y + 6, { width: 220 });
      doc.text('DEPARTMENT', 270, y + 6, { width: 70 });
      doc.text('QTY', 345, y + 6, { width: 45, align: 'right' });
      doc.text('EST. UNIT', 395, y + 6, { width: 75, align: 'right' });
      doc.text('TOTAL COST', 475, y + 6, { width: 75, align: 'right' });

      y += 24;

      // Render items
      items.forEach((item, index) => {
        const notesText = item.notes ? `Note: ${item.notes}` : '';
        const purchaseStatusStr = item.purchased ? '[OK] ' : '';
        const itemNameText = cleanText(`${purchaseStatusStr}${item.name || ''}`.toUpperCase()) || 'UNNAMED ITEM';
        doc.font(item.purchased ? 'Helvetica-Oblique' : 'Helvetica-Bold').fontSize(8);
        const nameHeight = Math.min(30, Math.max(10, doc.heightOfString(itemNameText, { width: 220 })));
        doc.font('Helvetica-Oblique').fontSize(7);
        const notesHeight = notesText ? Math.min(22, doc.heightOfString(cleanText(notesText), { width: 220 }) + 2) : 0;
        const rowHeight = Math.max(26, nameHeight + notesHeight + 10);

        // Check page overflow
        if (y + rowHeight > 780) {
          doc.addPage();
          try { doc.image(logoPath, 40, 27, { width: 38 }); } catch { /* Keep the text brand if the logo is unavailable. */ }
          doc.fillColor(brown).font('Helvetica-Bold').fontSize(10).text('THE SWISS SIDE', 88, 37);
          doc.fillColor(gray).font('Helvetica').fontSize(7).text('TRAINING CAMP  ·  SHOPPING LIST  ·  CONTINUED', 88, 51);
          y = 82;
          doc.fillColor('#FFFFFF').rect(40, y, 515, 24).fill(brown);
          doc.strokeColor(borderGray).lineWidth(0.5).rect(40, y, 515, 24).stroke();

          doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
          doc.text('ITEM DESCRIPTION', 45, y + 6, { width: 220 });
          doc.text('DEPARTMENT', 270, y + 6, { width: 70 });
          doc.text('QTY', 345, y + 6, { width: 45, align: 'right' });
          doc.text('EST. UNIT', 395, y + 6, { width: 75, align: 'right' });
          doc.text('TOTAL COST', 475, y + 6, { width: 75, align: 'right' });

          y += 24;
        }

        // Alternating background row
        if (index % 2 === 1) {
          doc.fillColor('#FAF9F7').rect(40, y, 515, rowHeight).fill();
        }
        doc.strokeColor(borderGray).lineWidth(0.5).rect(40, y, 515, rowHeight).stroke();

        // Print item name & checkmark if purchased
        doc.fillColor(charcoal).font(item.purchased ? 'Helvetica-Oblique' : 'Helvetica-Bold').fontSize(8);
        const nameY = y + 5;
        doc.text(itemNameText, 45, nameY, { width: 220, height: nameHeight, ellipsis: true });

        // Print notes below name
        if (notesText) {
          doc.fillColor(gray).font('Helvetica-Oblique').fontSize(7).text(cleanText(notesText), 45, nameY + nameHeight + 2, { width: 220, height: Math.max(9, notesHeight - 2), ellipsis: true });
        }

        // Print other columns
        doc.fillColor(gray).font('Helvetica').fontSize(8);
        doc.text(cleanText(item.department || 'General'), 270, y + (rowHeight / 2) - 4, { width: 70, height: 10, lineBreak: false, ellipsis: true });
        
        doc.fillColor(charcoal).font('Helvetica-Bold');
        doc.text(`${item.suggested_quantity ?? item.quantity ?? 0} ${item.unit || 'pcs'}`, 345, y + (rowHeight / 2) - 4, { width: 45, height: 10, align: 'right', lineBreak: false, ellipsis: true });
        
        doc.fillColor(gray).font('Helvetica');
        doc.text(`KES ${parseFloat(item.price_per_unit || 0).toLocaleString()}`, 395, y + (rowHeight / 2) - 4, { width: 75, height: 10, align: 'right', lineBreak: false, ellipsis: true });

        const itemTotal = item.purchased 
          ? (parseFloat(item.actual_price_paid || item.price_paid || 0) * parseFloat(item.suggested_quantity || item.quantity || 1))
          : (parseFloat(item.suggested_quantity || item.quantity || 1) * parseFloat(item.price_per_unit || 0));

        doc.fillColor(item.purchased ? '#059669' : charcoal).font('Helvetica-Bold');
        doc.text(`KES ${itemTotal.toLocaleString()}`, 475, y + (rowHeight / 2) - 4, { width: 75, height: 10, align: 'right', lineBreak: false, ellipsis: true });

        y += rowHeight;
      });

      // Bottom Signature area
      y += 30;
      if (y > 720) {
        doc.addPage();
        y = 40;
      }

      doc.strokeColor(borderGray).lineWidth(0.5).moveTo(40, y).lineTo(555, y).stroke();
      y += 15;
      
      doc.fillColor(gray).font('Helvetica').fontSize(8)
         .text('PREPARED BY: THE SWISS SIDE', 40, y)
         .text('SIGNATURE: __________________________', 380, y, { align: 'right', width: 175 });

      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

module.exports = router;
