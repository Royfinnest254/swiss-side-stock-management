const router = require('express').Router();
const pool = require('../db');
const { requireAuth, requireStaff, requireAdmin } = require('../middleware/auth');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');

router.use(requireAuth, requireStaff);

const receiptUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 4 },
  fileFilter: (_req, file, callback) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    callback(allowed.includes(file.mimetype) ? null : new Error('Upload a JPEG, PNG, or WebP receipt image.'), allowed.includes(file.mimetype));
  },
});
const receiptAiLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Receipt AI usage limit reached. Try again later.' } });

router.post('/ai/receipt-draft', receiptAiLimiter, (req, res, next) => receiptUpload.array('receipts', 4)(req, res, err => {
  if (err) return res.status(400).json({ error: err.message || 'Could not read receipt image.' });
  next();
}), async (req, res) => {
  if (!process.env.DEEPSEEK_API_KEY) return res.status(503).json({ error: 'DeepSeek is not configured. Add DEEPSEEK_API_KEY to the Node.js app environment or to .env beside app.js, then restart the backend.' });
  if (!req.files?.length) return res.status(400).json({ error: 'Choose at least one receipt photo.' });
  try {
    const imageParts = req.files.map(file => ({ type: 'image_url', image_url: { url: `data:${file.mimetype};base64,${file.buffer.toString('base64')}`, detail: 'high' } }));
    const response = await fetch(`${process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || 'deepseek-flash',
        thinking: { type: 'disabled' },
        temperature: 0,
        max_tokens: 2500,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Read the supplied photos as pages or angles of ONE supplier receipt, in upload order, and return JSON only. Do not combine separate receipts; the staff member must submit each separate receipt as its own draft. Merge continuation pages, and do not double-count lines that are repeated across overlapping photos. Extract only lines that appear to be purchased goods. Never invent missing values. For unclear values use null and mark needs_review true. Do not infer inventory adjustments. Schema: {"supplier_name":string|null,"receipt_number":string|null,"purchase_date":"YYYY-MM-DD"|null,"currency":string|null,"items":[{"item_name":string,"quantity":number|null,"unit":string|null,"unit_price":number|null,"line_total":number|null,"confidence":number,"needs_review":boolean,"raw_text":string}],"subtotal":number|null,"tax":number|null,"total":number|null,"notes":string[]}. Quantities must be the purchased quantity; preserve pack descriptions in unit where needed.' },
          { role: 'user', content: [
            { type: 'text', text: `Extract this single receipt from ${imageParts.length} ordered photo(s) into the requested JSON draft. This data will be checked by a staff member before any inventory is changed.` },
            ...imageParts,
          ] },
        ],
      }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      console.error('[DeepSeek receipt draft]', response.status, body.error?.message || 'Provider request failed');
      return res.status(502).json({ error: 'DeepSeek could not process this receipt. Check model access, balance, and image quality.' });
    }
    const payload = await response.json();
    const content = payload.choices?.[0]?.message?.content;
    if (!content || payload.choices?.[0]?.finish_reason === 'length') return res.status(502).json({ error: 'DeepSeek returned an incomplete receipt draft. Try a clearer or smaller image.' });
    const draft = JSON.parse(content);
    if (!Array.isArray(draft.items)) throw new Error('Receipt response did not contain an items array');
    draft.items = draft.items.slice(0, 100).map(line => ({
      item_name: String(line.item_name || '').slice(0, 180),
      quantity: Number.isFinite(Number(line.quantity)) && line.quantity !== null ? Number(line.quantity) : null,
      unit: line.unit ? String(line.unit).slice(0, 50) : null,
      unit_price: Number.isFinite(Number(line.unit_price)) && line.unit_price !== null ? Number(line.unit_price) : null,
      line_total: Number.isFinite(Number(line.line_total)) && line.line_total !== null ? Number(line.line_total) : null,
      confidence: Math.min(1, Math.max(0, Number(line.confidence) || 0)),
      needs_review: Boolean(line.needs_review) || !line.item_name || !(Number(line.quantity) > 0),
      raw_text: String(line.raw_text || '').slice(0, 250),
    }));
    const supplierForTitle = String(draft.supplier_name || '').trim().slice(0, 48);
    const referenceForTitle = String(draft.receipt_number || draft.purchase_date || new Date().toISOString().slice(0, 10)).trim().slice(0, 28);
    const receiptTitle = `${supplierForTitle || 'Receipt'} · ${referenceForTitle}`.slice(0, 120);
    const folderName = String(req.body.folder_name || '').trim().slice(0, 80) || null;
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [receiptResult] = await connection.query(
        `INSERT INTO inventory_receipts
          (supplier_name, receipt_number, receipt_title, folder_name, purchase_date, currency, subtotal, tax, total, extraction_model, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [draft.supplier_name || null, draft.receipt_number || null, receiptTitle, folderName, draft.purchase_date || null,
          draft.currency || null, draft.subtotal, draft.tax, draft.total,
          payload.model || process.env.DEEPSEEK_MODEL || 'deepseek-flash', req.user.id]
      );
      const savedLines = [];
      for (const line of draft.items) {
        const [lineResult] = await connection.query(
          `INSERT INTO inventory_receipt_lines
            (receipt_id, extracted_name, extracted_quantity, extracted_unit, unit_price, line_total, raw_text, confidence)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [receiptResult.insertId, line.item_name || 'Unclear item', line.quantity, line.unit,
            line.unit_price, line.line_total, line.raw_text, line.confidence]
        );
        savedLines.push({ id: lineResult.insertId, extracted_name: line.item_name, extracted_quantity: line.quantity,
          extracted_unit: line.unit, unit_price: line.unit_price, line_total: line.line_total,
          raw_text: line.raw_text, confidence: line.confidence });
      }
      await connection.commit();
      res.json({ receipt_id: receiptResult.insertId, receipt_title: receiptTitle, folder_name: folderName, lines: savedLines, draft, model: payload.model || process.env.DEEPSEEK_MODEL || 'deepseek-flash', usage: payload.usage || null, inventory_updated: false });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally { connection.release(); }
  } catch (err) {
    console.error('[DeepSeek receipt draft]', err.message);
    res.status(502).json({ error: err.name === 'TimeoutError' ? 'DeepSeek took too long. Try again.' : 'Could not create a valid receipt draft. Try a clearer image.' });
  }
});

const sources = [
  { table: 'kitchen_items', department: 'Kitchen', category: 'category', transactions: 'kitchen_transactions', action: 'restock' },
  { table: 'spa_items', department: 'Spa', category: 'section', transactions: 'spa_transactions', action: 'restock' },
  { table: 'shop_items', department: 'Shop', category: 'category', transactions: 'shop_transactions', action: 'restock' },
  { table: 'gym_inventory', department: 'Gym', category: 'classification', transactions: 'gym_transactions', action: 'restock' },
  { table: 'supplies_items', department: 'Supplies', category: 'category', transactions: 'supplies_transactions', action: 'restock' },
  { table: 'laundry_items', department: 'Laundry', category: 'category', transactions: 'laundry_transactions', action: 'restock' },
  { table: 'general_supplies', department: 'General Supplies', category: 'category', transactions: null, action: 'RESTOCK' },
];

router.get('/receipt-catalog', async (req, res) => {
  const search = String(req.query.search || '').trim().slice(0, 100);
  if (search.length < 2) return res.json({ results: [] });
  try {
    const results = [];
    for (const source of sources) {
      const [rows] = await pool.query(
        `SELECT id, name, unit, quantity FROM \`${source.table}\`
         WHERE is_active = 1 AND COALESCE(is_folder, 0) = 0 AND name LIKE ? ORDER BY name LIMIT 15`,
        [`%${search}%`]
      );
      results.push(...rows.map(row => ({ ...row, source_table: source.table, department: source.department })));
    }
    res.json({ results: results.slice(0, 60) });
  } catch (err) {
    console.error('[Receipt inventory search]', err.message);
    res.status(503).json({ error: 'Could not search the inventory catalog.' });
  }
});

router.get('/receipts', async (_req, res) => {
  try {
    const [receipts] = await pool.query("SELECT id, supplier_name, receipt_number, receipt_title, folder_name, purchase_date, total, currency, status, created_at FROM inventory_receipts ORDER BY folder_name, created_at DESC, id DESC LIMIT 200");
    res.json({ receipts });
  } catch (err) {
    console.error('[Receipt drafts list]', err.message);
    res.status(503).json({ error: 'Could not load saved receipt drafts.' });
  }
});

router.get('/receipts/:id', async (req, res) => {
  try {
    const [[receipt]] = await pool.query('SELECT r.*, EXISTS(SELECT 1 FROM inventory_receipt_reviews v WHERE v.receipt_id = r.id) AS metadata_reviewed FROM inventory_receipts r WHERE r.id = ? LIMIT 1', [req.params.id]);
    if (!receipt) return res.status(404).json({ error: 'Receipt draft not found.' });
    const [lines] = await pool.query('SELECT * FROM inventory_receipt_lines WHERE receipt_id = ? ORDER BY id', [receipt.id]);
    res.json({ receipt, lines });
  } catch (err) {
    console.error('[Receipt draft load]', err.message);
    res.status(503).json({ error: 'Could not load the receipt draft. Apply the receipt tables in the supplied SQL schema.' });
  }
});

router.put('/receipts/:id/metadata', async (req, res) => {
  const clean = value => value == null || value === '' ? null : String(value).trim();
  const title = clean(req.body.receipt_title)?.slice(0, 120) || null;
  const folder = clean(req.body.folder_name)?.slice(0, 80) || null;
  const supplier = clean(req.body.supplier_name)?.slice(0, 180) || null;
  const number = clean(req.body.receipt_number)?.slice(0, 120) || null;
  const currency = clean(req.body.currency)?.slice(0, 12) || null;
  const date = clean(req.body.purchase_date);
  const amount = key => {
    if (req.body[key] == null || req.body[key] === '') return null;
    const value = Number(req.body[key]);
    return Number.isFinite(value) && value >= 0 ? value : NaN;
  };
  const subtotal = amount('subtotal'); const tax = amount('tax'); const total = amount('total');
  if (!title) return res.status(400).json({ error: 'Give this receipt a short name before saving.' });
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Use a valid purchase date in YYYY-MM-DD format.' });
  if ([subtotal, tax, total].some(Number.isNaN)) return res.status(400).json({ error: 'Receipt totals must be zero or more.' });
  try {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[receipt]] = await connection.query("SELECT id FROM inventory_receipts WHERE id = ? AND status = 'draft' FOR UPDATE", [req.params.id]);
      if (!receipt) { await connection.rollback(); return res.status(404).json({ error: 'Editable receipt draft not found.' }); }
      const [lines] = await connection.query('SELECT source_table, inventory_item_id, accepted_quantity, is_excluded FROM inventory_receipt_lines WHERE receipt_id = ?', [receipt.id]);
      if (!lines.length || lines.some(line => !line.is_excluded && (!line.source_table || !line.inventory_item_id || !(Number(line.accepted_quantity) > 0)))) {
        await connection.rollback();
        return res.status(400).json({ error: 'Match every included line to inventory and save its accepted quantity before confirming receipt totals.' });
      }
      await connection.query('UPDATE inventory_receipts SET receipt_title = ?, folder_name = ?, supplier_name = ?, receipt_number = ?, purchase_date = ?, currency = ?, subtotal = ?, tax = ?, total = ? WHERE id = ?',
        [title, folder, supplier, number, date, currency, subtotal, tax, total, receipt.id]);
      await connection.query('DELETE FROM inventory_receipt_reviews WHERE receipt_id = ?', [receipt.id]);
      await connection.query('INSERT INTO inventory_receipt_reviews (receipt_id, reviewed_by) VALUES (?, ?)', [receipt.id, req.user.id]);
      const duplicateWarning = supplier && number ? (await connection.query(
        "SELECT id FROM inventory_receipts WHERE id <> ? AND status <> 'cancelled' AND LOWER(TRIM(supplier_name)) = LOWER(TRIM(?)) AND LOWER(TRIM(receipt_number)) = LOWER(TRIM(?)) LIMIT 5",
        [receipt.id, supplier, number]
      ))[0].map(row => row.id) : [];
      await connection.commit();
      res.json({ success: true, duplicate_receipt_ids: duplicateWarning, warning: duplicateWarning.length ? 'A receipt with this supplier and receipt number already exists. Verify this is not a duplicate before posting.' : null });
    } catch (err) { await connection.rollback(); throw err; }
    finally { connection.release(); }
  } catch (err) {
    console.error('[Receipt metadata review]', err.message);
    res.status(503).json({ error: 'Could not save reviewed receipt details.' });
  }
});

router.put('/receipts/:id/lines/:lineId', async (req, res) => {
  const source = sources.find(option => option.table === req.body.source_table);
  const itemId = Number(req.body.inventory_item_id);
  const quantity = positiveNumber(req.body.accepted_quantity);
  const excluded = Boolean(req.body.is_excluded);
  if (!excluded && (!source || !Number.isInteger(itemId) || itemId < 1 || quantity === null || quantity <= 0)) {
    return res.status(400).json({ error: 'Select an inventory item and enter the accepted quantity in that item’s stock unit, or explicitly exclude the line.' });
  }
  try {
    const [[receipt]] = await pool.query("SELECT id FROM inventory_receipts WHERE id = ? AND status = 'draft' LIMIT 1", [req.params.id]);
    if (!receipt) return res.status(404).json({ error: 'Editable receipt draft not found.' });
    if (excluded) {
      await pool.query('UPDATE inventory_receipt_lines SET is_excluded = 1, source_table = NULL, inventory_item_id = NULL, accepted_quantity = NULL, accepted_unit = NULL WHERE id = ? AND receipt_id = ?', [req.params.lineId, receipt.id]);
    } else {
      const [[item]] = await pool.query(`SELECT id, unit FROM \`${source.table}\` WHERE id = ? AND is_active = 1 AND COALESCE(is_folder, 0) = 0 LIMIT 1`, [itemId]);
      if (!item) return res.status(404).json({ error: 'Selected inventory item is no longer active.' });
      await pool.query('UPDATE inventory_receipt_lines SET is_excluded = 0, source_table = ?, inventory_item_id = ?, accepted_quantity = ?, accepted_unit = ? WHERE id = ? AND receipt_id = ?',
        [source.table, item.id, quantity, String(item.unit || 'each').slice(0, 30), req.params.lineId, receipt.id]);
    }
    await pool.query('DELETE FROM inventory_receipt_reviews WHERE receipt_id = ?', [receipt.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('[Receipt line review]', err.message);
    res.status(503).json({ error: 'Could not save the reviewed receipt line.' });
  }
});

router.post('/receipts/:id/post', requireAdmin, async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[receipt]] = await connection.query("SELECT * FROM inventory_receipts WHERE id = ? AND status = 'draft' FOR UPDATE", [req.params.id]);
    if (!receipt) { await connection.rollback(); return res.status(404).json({ error: 'Receipt draft not found or already posted.' }); }
    const [[review]] = await connection.query('SELECT id FROM inventory_receipt_reviews WHERE receipt_id = ? LIMIT 1 FOR UPDATE', [receipt.id]);
    if (!review) { await connection.rollback(); return res.status(400).json({ error: 'Save the supplier, date, currency, and totals review after the final line edits before posting.' }); }
    const [lines] = await connection.query('SELECT * FROM inventory_receipt_lines WHERE receipt_id = ? ORDER BY id FOR UPDATE', [receipt.id]);
    const active = lines.filter(line => !line.is_excluded);
    if (!active.length || active.some(line => !line.source_table || !line.inventory_item_id || !(Number(line.accepted_quantity) > 0))) {
      await connection.rollback();
      return res.status(400).json({ error: 'Match every included line to a registered item and confirm its accepted quantity, or explicitly exclude it.' });
    }
    for (const line of active) {
      const source = sources.find(option => option.table === line.source_table);
      if (!source) throw new Error('Invalid receipt inventory source.');
      const [[item]] = await connection.query(`SELECT id, name, unit FROM \`${source.table}\` WHERE id = ? AND is_active = 1 AND COALESCE(is_folder, 0) = 0 FOR UPDATE`, [line.inventory_item_id]);
      if (!item) throw new Error('A matched inventory item was removed or deactivated. Reload the draft and review it again.');
      if (String(item.unit || 'each').toLowerCase() !== String(line.accepted_unit || '').toLowerCase()) throw new Error(`Unit mismatch for ${item.name}. Re-review the line using the inventory item's stock unit.`);
      await connection.query(`UPDATE \`${source.table}\` SET quantity = quantity + ?, last_restocked_at = NOW(), unit_price = COALESCE(?, unit_price) WHERE id = ?`, [line.accepted_quantity, line.unit_price, item.id]);
      if (source.table === 'general_supplies') {
        await connection.query('INSERT INTO transactions (item_id, item_source, item_name, type, quantity, unit, person, notes, staff_member_name, recorded_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [item.id, source.table, item.name, 'RESTOCK', line.accepted_quantity, item.unit || 'each', receipt.supplier_name || 'Supplier', `Receipt ${receipt.receipt_number || receipt.id}`, req.user.display_name || req.user.email || 'Staff', req.user.id]);
      } else if (source.table === 'gym_inventory') {
        await connection.query(`INSERT INTO \`${source.transactions}\` (item_id, action, quantity, unit, transaction_date, reason, action_by, unit_price_paid, staff_member_name) VALUES (?, 'restock', ?, ?, COALESCE(?, CURDATE()), ?, ?, ?, ?)`,
          [item.id, line.accepted_quantity, item.unit || 'each', receipt.purchase_date, `Receipt ${receipt.receipt_number || receipt.id}`, req.user.id, line.unit_price || 0, req.user.display_name || req.user.email || 'Staff']);
      } else {
        await connection.query(`INSERT INTO \`${source.transactions}\` (item_id, action, quantity, unit, transaction_date, reason, action_by, unit_price_paid, staff_member_name) VALUES (?, 'restock', ?, ?, COALESCE(?, CURDATE()), ?, ?, ?, ?)`,
          [item.id, line.accepted_quantity, item.unit || 'each', receipt.purchase_date, `Receipt ${receipt.receipt_number || receipt.id}`, req.user.id, line.unit_price || 0, req.user.display_name || req.user.email || 'Staff']);
      }
    }
    await connection.query("UPDATE inventory_receipts SET status = 'posted', posted_by = ?, posted_at = NOW() WHERE id = ?", [req.user.id, receipt.id]);
    await connection.commit();
    res.json({ success: true, posted_lines: active.length, message: 'Reviewed receipt posted; stock balances and movement history were updated.' });
  } catch (err) {
    await connection.rollback();
    console.error('[Receipt posting]', err.message);
    res.status(400).json({ error: err.message || 'Could not post receipt. No stock changes were committed.' });
  } finally { connection.release(); }
});

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function calculate(item, expectedGuests) {
  const rate = Number(item.quantity_at_max_occupancy || 0);
  const configured = item.enabled && (!item.guest_driven || rate > 0);
  if (!configured) return { status: 'setup', forecast_use: 0, projected_quantity: item.quantity + item.incoming_quantity, suggested_quantity: 0, estimated_cost: 0 };
  const forecastUse = item.guest_driven ? rate * expectedGuests / 30 : 0;
  const projected = Math.max(0, item.quantity + item.incoming_quantity - forecastUse);
  const requiredClosingStock = item.target > 0 ? item.target : 0;
  const suggested = Math.max(0, requiredClosingStock - projected);
  const status = item.minimum > 0 && item.quantity < item.minimum ? 'low' : item.minimum > 0 && projected < item.minimum ? 'risk' : suggested > 0 ? 'watch' : 'okay';
  return { status, forecast_use: forecastUse, projected_quantity: projected, suggested_quantity: suggested, estimated_cost: suggested * (item.unit_price || 0) };
}

router.get('/overview', async (req, res) => {
  try {
    const selects = sources.map(({ table, department, category }) => `
      SELECT i.id,
        CONVERT('${table}' USING utf8mb4) COLLATE utf8mb4_unicode_ci AS source_table,
        CONVERT('${department}' USING utf8mb4) COLLATE utf8mb4_unicode_ci AS department,
        CONVERT(i.name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS name,
        CONVERT(COALESCE(i.\`${category}\`, '') USING utf8mb4) COLLATE utf8mb4_unicode_ci AS category,
        i.quantity,
        CONVERT(COALESCE(i.unit, 'each') USING utf8mb4) COLLATE utf8mb4_unicode_ci AS unit,
        CONVERT(COALESCE(i.item_type, 'stocked') USING utf8mb4) COLLATE utf8mb4_unicode_ci AS item_type,
        COALESCE(i.auto_reorder_enabled, 0) AS legacy_enabled,
        COALESCE(i.reorder_level, 0) AS legacy_minimum, COALESCE(i.reorder_target, 0) AS legacy_target,
        COALESCE(i.unit_price, 0) AS legacy_price
      FROM \`${table}\` i WHERE i.is_active = 1 AND COALESCE(i.is_folder, 0) = 0
    `).join(' UNION ALL ');
    const [rows] = await pool.query(`
      SELECT inv.*, p.enabled, p.minimum_quantity, p.target_quantity, p.pack_size, p.pack_price,
        p.quantity_at_max_occupancy,
        p.guest_driven, p.use_per_guest_night,
        COALESCE(p.enabled, inv.legacy_enabled) AS effective_enabled,
        COALESCE(p.minimum_quantity, inv.legacy_minimum) AS effective_minimum,
        COALESCE(p.target_quantity, inv.legacy_target) AS effective_target,
        COALESCE(p.pack_size, 1) AS effective_pack_size,
        inv.legacy_price AS effective_unit_price,
        COALESCE(p.guest_driven, 0) AS effective_guest_driven,
        COALESCE(p.use_per_guest_night, 0) AS effective_rate
      FROM (${selects}) inv
      LEFT JOIN inventory_planning_policies p ON p.source_table = inv.source_table AND p.inventory_item_id = inv.id
      ORDER BY inv.department, inv.name
    `);
    const [[planningPeriod]] = await pool.query("SELECT period_label, expected_guests, guest_nights, DATE_FORMAT(starts_on, '%Y-%m-%d') AS starts_on, DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on FROM inventory_planning_periods WHERE period_key = 'active' LIMIT 1");
    const [incomingRows] = await pool.query("SELECT id, source_table, inventory_item_id, quantity_base_unit, DATE_FORMAT(expected_on, '%Y-%m-%d') AS expected_on, reference_label, status FROM inventory_planning_incoming WHERE status = 'confirmed' ORDER BY expected_on, id");
    const incomingMap = new Map();
    for (const incoming of incomingRows) {
      const key = `${incoming.source_table}:${incoming.inventory_item_id}`;
      const entries = incomingMap.get(key) || [];
      entries.push(incoming);
      incomingMap.set(key, entries);
    }
    const guestCount = Number(planningPeriod?.expected_guests ?? planningPeriod?.guest_nights ?? 0);
    const todayIso = new Date().toISOString().slice(0, 10);
    const dateString = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
    const horizonIso = planningPeriod?.ends_on ? dateString(planningPeriod.ends_on) : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const items = rows.map(row => {
      const incomingEntries = incomingMap.get(`${row.source_table}:${row.id}`) || [];
      const availableIncoming = incomingEntries.filter(entry => entry.expected_on && entry.expected_on >= todayIso && entry.expected_on <= horizonIso);
      const item = {
        id: `${row.source_table}:${row.id}`, inventory_item_id: row.id, source_table: row.source_table,
        name: row.name, department: row.department, category: row.category, quantity: Number(row.quantity || 0), unit: row.unit,
        incoming_entries: incomingEntries,
        incoming_quantity: availableIncoming.reduce((sum, entry) => sum + Number(entry.quantity_base_unit || 0), 0),
        uncounted_incoming_quantity: incomingEntries.filter(entry => !entry.expected_on || entry.expected_on < todayIso || entry.expected_on > horizonIso).reduce((sum, entry) => sum + Number(entry.quantity_base_unit || 0), 0),
        enabled: Boolean(row.effective_enabled) && row.item_type === 'stocked', minimum: Number(row.effective_minimum || 0),
        target: Number(row.effective_target || 0), unit_price: Number(row.effective_unit_price || 0),
        guest_driven: Boolean(row.effective_guest_driven), quantity_at_max_occupancy: Number(row.quantity_at_max_occupancy || 0),
        use_per_guest_night: Number(row.effective_rate || 0), rate: Number(row.quantity_at_max_occupancy || 0),
      };
      return { ...item, ...calculate(item, guestCount) };
    });
    res.json({ items, planning_period: planningPeriod ? { ...planningPeriod, expected_guests: guestCount } : null });
  } catch (err) {
    console.error('[Stock planning overview]', err.code || 'SQL_ERROR', err.message);
    res.status(503).json({ error: 'Stock planning could not load. Check the database connection and required database objects; the backend log contains the specific SQL error.' });
  }
});

router.put('/period', async (req, res) => {
  const expectedGuests = positiveNumber(req.body.expected_guests ?? req.body.guest_nights);
  const label = String(req.body.label || '').trim();
  const startsOn = req.body.starts_on || null;
  const endsOn = req.body.ends_on || null;
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (expectedGuests === null || !Number.isInteger(expectedGuests) || expectedGuests > 30 || !label || label.length > 120 || (startsOn && !validDate(startsOn)) || (endsOn && !validDate(endsOn)) || (startsOn && endsOn && startsOn > endsOn)) return res.status(400).json({ error: 'Enter a valid shopping week and expected guest count from 0 to 30.' });
  try {
    await pool.query(`INSERT INTO inventory_planning_periods (period_key, period_label, expected_guests, guest_nights, starts_on, ends_on, updated_by)
      VALUES ('active', ?, ?, ?, COALESCE(?, CURDATE()), COALESCE(?, DATE_ADD(CURDATE(), INTERVAL 7 DAY)), ?)
      ON DUPLICATE KEY UPDATE period_label = VALUES(period_label), expected_guests = VALUES(expected_guests), guest_nights = VALUES(guest_nights), starts_on = VALUES(starts_on), ends_on = VALUES(ends_on), updated_by = VALUES(updated_by), updated_at = NOW()`,
    [label, expectedGuests, expectedGuests, req.body.starts_on || null, req.body.ends_on || null, req.user.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('[Stock planning period]', err.message);
    res.status(503).json({ error: 'Could not save planning period. Apply the supplied SQL schema first.' });
  }
});

router.put('/policy/:sourceTable/:itemId', async (req, res) => {
  const { sourceTable } = req.params;
  const source = sources.find(option => option.table === sourceTable);
  const itemId = Number(req.params.itemId);
  const minimum = positiveNumber(req.body.minimum);
  const target = positiveNumber(req.body.target);
  const packSize = positiveNumber(req.body.pack_size);
  const packPrice = positiveNumber(req.body.pack_price);
  const rate = positiveNumber(req.body.use_per_guest_night ?? 0);
  const maxOccupancyQuantity = req.body.quantity_at_max_occupancy == null || req.body.quantity_at_max_occupancy === '' ? 0 : positiveNumber(req.body.quantity_at_max_occupancy);
  if (!source || !Number.isInteger(itemId) || itemId < 1 || minimum === null || target === null || packSize === null || packPrice === null || rate === null || maxOccupancyQuantity === null) {
    return res.status(400).json({ error: 'Check the item and enter valid non-negative planning quantities.' });
  }
  try {
    const [[item]] = await pool.query(`SELECT id, item_type FROM \`${source.table}\` WHERE id = ? AND is_active = 1 AND COALESCE(is_folder, 0) = 0 LIMIT 1`, [itemId]);
    if (!item) return res.status(404).json({ error: 'Active inventory item not found.' });
    if (req.body.enabled && item.item_type !== 'stocked') return res.status(400).json({ error: 'Only counted stock items can be included in automatic reorder.' });
    await pool.query(`INSERT INTO inventory_planning_policies
      (source_table, inventory_item_id, enabled, minimum_quantity, target_quantity, pack_size, pack_price, guest_driven, use_per_guest_night, quantity_at_max_occupancy, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), minimum_quantity = VALUES(minimum_quantity), target_quantity = VALUES(target_quantity), pack_size = VALUES(pack_size), pack_price = VALUES(pack_price), guest_driven = VALUES(guest_driven), use_per_guest_night = VALUES(use_per_guest_night), quantity_at_max_occupancy = VALUES(quantity_at_max_occupancy), updated_by = VALUES(updated_by), updated_at = NOW()`,
    [sourceTable, itemId, req.body.enabled ? 1 : 0, minimum, target, packSize, packPrice, req.body.guest_driven ? 1 : 0, rate, maxOccupancyQuantity, req.user.id]);
    res.json({ success: true });
  } catch (err) {
    console.error('[Stock planning policy]', err.message);
    res.status(503).json({ error: 'Could not save item policy. Apply the supplied SQL schema first.' });
  }
});

router.post('/incoming/:sourceTable/:itemId', async (req, res) => {
  const sourceTable = req.params.sourceTable;
  const source = sources.find(option => option.table === sourceTable);
  const itemId = Number(req.params.itemId);
  const quantity = positiveNumber(req.body.quantity);
  const expectedOn = req.body.expected_on || null;
  if (!source || !Number.isInteger(itemId) || itemId < 1 || quantity === null || quantity <= 0 || (expectedOn && (!/^\d{4}-\d{2}-\d{2}$/.test(expectedOn) || Number.isNaN(Date.parse(`${expectedOn}T00:00:00Z`)) || new Date(`${expectedOn}T00:00:00Z`).toISOString().slice(0, 10) !== expectedOn))) return res.status(400).json({ error: 'Choose an item, enter a positive quantity, and use a valid expected date.' });
  try {
    const [[item]] = await pool.query(`SELECT id FROM \`${source.table}\` WHERE id = ? AND is_active = 1 AND COALESCE(is_folder, 0) = 0 LIMIT 1`, [itemId]);
    if (!item) return res.status(404).json({ error: 'Active inventory item not found.' });
    await pool.query(`INSERT INTO inventory_planning_incoming (source_table, inventory_item_id, quantity_base_unit, expected_on, reference_label, status, created_by)
      VALUES (?, ?, ?, ?, ?, 'confirmed', ?)`, [sourceTable, itemId, quantity, expectedOn, String(req.body.reference_label || '').slice(0, 180) || null, req.user.id]);
    res.status(201).json({ success: true });
  } catch (err) {
    console.error('[Stock planning incoming]', err.message);
    res.status(503).json({ error: 'Could not save incoming stock. Apply the supplied SQL schema first.' });
  }
});

router.patch('/incoming/:incomingId/status', async (req, res) => {
  const nextStatus = String(req.body.status || '');
  if (!['received', 'cancelled'].includes(nextStatus)) return res.status(400).json({ error: 'Close an expected delivery as received after posting its stock receipt, or cancel it.' });
  try {
    const [result] = await pool.query("UPDATE inventory_planning_incoming SET status = ? WHERE id = ? AND status = 'confirmed'", [nextStatus, req.params.incomingId]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Open incoming entry not found; it may already be closed.' });
    res.json({ success: true, status: nextStatus });
  } catch (err) {
    console.error('[Incoming status update]', err.message);
    res.status(503).json({ error: 'Could not close incoming quantity.' });
  }
});

router.get('/shopping-lists', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT l.id, l.name, l.status, l.created_at, l.last_synced_at, (s.shopping_list_id IS NOT NULL) AS has_plan_settings,
        s.period_label, s.expected_guests, s.selected_departments, s.updated_at AS plan_saved_at,
        COALESCE(i.line_count, 0) AS line_count, COALESCE(i.estimated_total, 0) AS estimated_total
      FROM shopping_lists l
      LEFT JOIN inventory_shopping_plan_settings s ON s.shopping_list_id = l.id
      LEFT JOIN (
        SELECT list_id, COUNT(id) AS line_count,
          COALESCE(SUM(CASE WHEN is_included = 1 AND purchased = 0 THEN total_cost ELSE 0 END), 0) AS estimated_total
        FROM shopping_list_items GROUP BY list_id
      ) i ON i.list_id = l.id
      WHERE l.list_type = 'reorder'
      ORDER BY CASE WHEN l.status IN ('Draft', 'Active') THEN 0 ELSE 1 END, COALESCE(s.updated_at, l.created_at) DESC, l.id DESC
    `);
    res.json({ lists: rows.map(row => ({ ...row, expected_guests: Number(row.expected_guests || 0), line_count: Number(row.line_count || 0), estimated_total: Number(row.estimated_total || 0), has_plan_settings: Boolean(row.has_plan_settings), selected_departments: (() => { try { return JSON.parse(row.selected_departments || '[]'); } catch { return []; } })() })) });
  } catch (err) {
    console.error('[Weekly shopping library]', err.message);
    res.status(503).json({ error: 'Could not load saved shopping folders. Apply the weekly shopping schema first.' });
  }
});

router.post('/shopping-lists', async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name || name.length > 255) return res.status(400).json({ error: 'Enter a folder name up to 255 characters.' });
  const expectedGuests = positiveNumber(req.body.expected_guests ?? 0);
  const periodLabel = String(req.body.period_label || 'Next week').trim();
  const departments = Array.isArray(req.body.selected_departments) ? [...new Set(req.body.selected_departments.map(String))] : [];
  const validDepartments = new Set(sources.map(source => source.department));
  if (expectedGuests === null || !Number.isInteger(expectedGuests) || expectedGuests > 30 || !periodLabel || periodLabel.length > 120 || departments.some(value => !validDepartments.has(value))) return res.status(400).json({ error: 'Check the guest count, shopping week and selected departments.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [created] = await connection.query("INSERT INTO shopping_lists (name, status, list_type) VALUES (?, 'Draft', 'reorder')", [name]);
    await connection.query(`INSERT INTO inventory_shopping_plan_settings (shopping_list_id, period_label, expected_guests, selected_departments, updated_by)
      VALUES (?, ?, ?, ?, ?)`, [created.insertId, periodLabel, expectedGuests, JSON.stringify(departments), req.user.id]);
    await connection.commit();
    res.status(201).json({ id: created.insertId, name, status: 'Draft', expected_guests: expectedGuests, period_label: periodLabel, selected_departments: departments });
  } catch (err) {
    await connection.rollback();
    console.error('[Weekly shopping folder create]', err.message);
    res.status(503).json({ error: 'Could not save the new shopping folder. Apply the weekly shopping schema first.' });
  } finally { connection.release(); }
});

router.get('/shopping-lists/:listId', async (req, res) => {
  try {
    const [[list]] = await pool.query(`SELECT l.id, l.name, l.status, (s.shopping_list_id IS NOT NULL) AS has_plan_settings, s.period_label, s.expected_guests, s.selected_departments, s.updated_at AS plan_saved_at
      FROM shopping_lists l LEFT JOIN inventory_shopping_plan_settings s ON s.shopping_list_id = l.id
      WHERE l.id = ? AND l.list_type = 'reorder' LIMIT 1`, [req.params.listId]);
    if (!list) return res.status(404).json({ error: 'Shopping folder not found.' });
    const [items] = await pool.query('SELECT * FROM shopping_list_items WHERE list_id = ? ORDER BY department, name', [req.params.listId]);
    let departments = [];
    try { departments = JSON.parse(list.selected_departments || '[]'); } catch { departments = []; }
    res.json({ list: { ...list, has_plan_settings: Boolean(list.has_plan_settings), expected_guests: Number(list.expected_guests || 0), selected_departments: departments, items } });
  } catch (err) {
    console.error('[Weekly shopping folder open]', err.message);
    res.status(503).json({ error: 'Could not open this shopping folder. Apply the weekly shopping schema first.' });
  }
});

router.put('/shopping-lists/:listId/save', async (req, res) => {
  const listId = Number(req.params.listId);
  const expectedGuests = positiveNumber(req.body.expected_guests);
  const periodLabel = String(req.body.period_label || '').trim();
  const departments = Array.isArray(req.body.selected_departments) ? [...new Set(req.body.selected_departments.map(value => String(value)))] : null;
  const validDepartments = new Set(sources.map(source => source.department));
  if (!Number.isInteger(listId) || listId < 1 || expectedGuests === null || !Number.isInteger(expectedGuests) || expectedGuests > 30 || !periodLabel || periodLabel.length > 120 || !departments || departments.some(name => !validDepartments.has(name)) || !Array.isArray(req.body.lines)) {
    return res.status(400).json({ error: 'Check the shopping folder, expected guests, period, selected departments, and item lines.' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[list]] = await connection.query("SELECT id FROM shopping_lists WHERE id = ? AND list_type = 'reorder' FOR UPDATE", [listId]);
    if (!list) { await connection.rollback(); return res.status(404).json({ error: 'Shopping folder not found.' }); }
    await connection.query(`INSERT INTO inventory_shopping_plan_settings (shopping_list_id, period_label, expected_guests, selected_departments, updated_by)
      VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE period_label = VALUES(period_label), expected_guests = VALUES(expected_guests), selected_departments = VALUES(selected_departments), updated_by = VALUES(updated_by), updated_at = NOW()`,
    [listId, periodLabel, expectedGuests, JSON.stringify(departments), req.user.id]);

    // Hide old calculated lines first, then re-include or refresh the selected lines below.
    await connection.query('UPDATE shopping_list_items SET is_included = 0 WHERE list_id = ? AND is_manual = 0 AND purchased = 0', [listId]);
    const includedKeys = new Set();
    for (const line of req.body.lines) {
      const source = sources.find(option => option.table === line.source_table);
      const itemId = Number(line.inventory_item_id);
      const quantity = positiveNumber(line.suggested_quantity);
      const price = positiveNumber(line.price_per_unit);
      if (!source || !Number.isInteger(itemId) || itemId < 1 || quantity === null || quantity <= 0 || price === null || !departments.includes(source.department) || line.is_included === false) continue;
      const [[item]] = await connection.query(`SELECT id, name, quantity, unit, item_type FROM \`${source.table}\`
        WHERE id = ? AND is_active = 1 AND COALESCE(is_folder, 0) = 0 LIMIT 1`, [itemId]);
      if (!item || item.item_type !== 'stocked') continue;
      const key = `${source.table}:${itemId}`;
      if (includedKeys.has(key)) continue;
      includedKeys.add(key);
      const total = quantity * price;
      const notes = String(line.notes || `Weekly shopping estimate · ${expectedGuests} guests`).slice(0, 1000);
      const [existing] = await connection.query('SELECT id FROM shopping_list_items WHERE list_id = ? AND source_table = ? AND inventory_item_id = ? AND is_manual = 0 AND purchased = 0 LIMIT 1', [listId, source.table, itemId]);
      if (existing.length) {
        await connection.query(`UPDATE shopping_list_items SET name = ?, department = ?, suggested_quantity = ?, unit = ?, price_per_unit = ?, total_cost = ?, notes = ?, module = ?, is_edited = 1, is_included = 1 WHERE id = ?`,
          [item.name, source.department, quantity, item.unit || 'each', price, total, notes, source.department, existing[0].id]);
      } else {
        await connection.query(`INSERT INTO shopping_list_items
          (list_id, name, department, suggested_quantity, unit, price_per_unit, total_cost, is_manual, notes, module, inventory_item_id, source_table, is_edited, is_included)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 1, 1)`,
        [listId, item.name, source.department, quantity, item.unit || 'each', price, total, notes, source.department, itemId, source.table]);
      }
    }
    await connection.query("UPDATE shopping_lists SET status = 'Draft', last_synced_at = NOW() WHERE id = ?", [listId]);
    await connection.commit();
    res.json({ success: true, saved_at: new Date().toISOString() });
  } catch (err) {
    await connection.rollback();
    console.error('[Weekly shopping folder save]', err.message);
    res.status(503).json({ error: 'Could not save this shopping folder. No list changes were committed.' });
  } finally { connection.release(); }
});

router.delete('/shopping-lists/:listId', async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [lists] = await connection.query("SELECT id FROM shopping_lists WHERE id = ? AND list_type = 'reorder' FOR UPDATE", [req.params.listId]);
    if (!lists.length) { await connection.rollback(); return res.status(404).json({ error: 'Shopping folder not found.' }); }
    await connection.query('DELETE FROM shopping_list_items WHERE list_id = ?', [req.params.listId]);
    await connection.query('DELETE FROM inventory_shopping_plan_settings WHERE shopping_list_id = ?', [req.params.listId]);
    await connection.query('DELETE FROM shopping_lists WHERE id = ?', [req.params.listId]);
    await connection.commit();
    res.json({ success: true });
  } catch (err) {
    await connection.rollback();
    console.error('[Weekly shopping folder delete]', err.message);
    res.status(503).json({ error: 'Could not delete this shopping folder.' });
  } finally { connection.release(); }
});

router.post('/drafts', async (req, res) => {
  const expectedGuests = positiveNumber(req.body.expected_guests ?? req.body.guest_nights);
  if (expectedGuests === null || !Number.isInteger(expectedGuests) || expectedGuests > 30 || !Array.isArray(req.body.lines)) return res.status(400).json({ error: 'Enter expected guests as a whole number from 0 to 30 and provide the reviewed list.' });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[period]] = await connection.query("SELECT ends_on FROM inventory_planning_periods WHERE period_key = 'active' LIMIT 1");
    // Use the established Needs > Reorder Draft workflow as the one purchasing
    // destination. The separate inventory_purchase_plans tables are legacy
    // snapshots and are deliberately not populated by this action.
    const periodLabel = String(req.body.period_label || 'Next week').slice(0, 100);
    const [listResult] = await connection.query(
      "INSERT INTO shopping_lists (name, status, list_type) VALUES (?, 'Draft', 'reorder')",
      [`Weekly shopping · ${periodLabel} · ${expectedGuests} guests`]
    );
    const draftId = listResult.insertId;
    for (const line of req.body.lines) {
      const source = sources.find(option => option.table === line.source_table);
      const inventoryItemId = Number(line.inventory_item_id);
      if (!source || !Number.isInteger(inventoryItemId) || inventoryItemId < 1) continue;
      const [[record]] = await connection.query(`SELECT i.id, i.name, i.quantity, i.unit, i.item_type,
          COALESCE(p.enabled, i.auto_reorder_enabled, 0) AS enabled,
          COALESCE(p.minimum_quantity, i.reorder_level, 0) AS minimum_quantity,
          COALESCE(p.target_quantity, i.reorder_target, 0) AS target_quantity,
          COALESCE(i.unit_price, 0) AS unit_price,
          COALESCE(p.guest_driven, 0) AS guest_driven,
          COALESCE(p.use_per_guest_night, 0) AS use_per_guest_night,
          COALESCE(p.quantity_at_max_occupancy, 0) AS quantity_at_max_occupancy
        FROM \`${source.table}\` i
        LEFT JOIN inventory_planning_policies p ON p.source_table = ? AND p.inventory_item_id = i.id
        WHERE i.id = ? AND i.is_active = 1 AND COALESCE(i.is_folder, 0) = 0 LIMIT 1`, [source.table, inventoryItemId]);
      const inventoryItem = record;
      if (!inventoryItem) continue;
      const [[incoming]] = await connection.query("SELECT COALESCE(SUM(quantity_base_unit),0) AS quantity FROM inventory_planning_incoming WHERE source_table = ? AND inventory_item_id = ? AND status = 'confirmed' AND expected_on >= CURDATE() AND expected_on <= COALESCE(?, DATE_ADD(CURDATE(), INTERVAL 7 DAY))", [source.table, inventoryItemId, period?.ends_on || null]);
      const values = calculate({ quantity: Number(inventoryItem.quantity) || 0, incoming_quantity: Number(incoming.quantity) || 0, enabled: Boolean(inventoryItem.enabled) && inventoryItem.item_type === 'stocked', minimum: Number(inventoryItem.minimum_quantity), target: Number(inventoryItem.target_quantity), unit_price: Number(inventoryItem.unit_price), guest_driven: Boolean(inventoryItem.guest_driven), quantity_at_max_occupancy: Number(inventoryItem.quantity_at_max_occupancy) }, expectedGuests);
      const requestedLine = req.body.lines.find(candidate => candidate.source_table === source.table && Number(candidate.inventory_item_id) === inventoryItem.id);
      if (requestedLine?.is_included === false) continue;
      const editedQuantity = requestedLine && requestedLine.suggested_quantity !== undefined ? positiveNumber(requestedLine.suggested_quantity) : values.suggested_quantity;
      const editedPrice = requestedLine && requestedLine.price_per_unit !== undefined ? positiveNumber(requestedLine.price_per_unit) : Number(inventoryItem.unit_price || 0);
      if (editedQuantity === null || editedPrice === null || editedQuantity <= 0) continue;
      const unit = inventoryItem.unit || 'each';
      const priceOverridden = Math.abs(editedPrice - Number(inventoryItem.unit_price || 0)) > 0.0001;
      const reason = `Weekly estimate for ${expectedGuests} guests; expected use ${values.forecast_use.toFixed(3)} ${unit}; on hand ${Number(inventoryItem.quantity) || 0} ${unit}; confirmed incoming ${Number(incoming.quantity) || 0} ${unit}; projected stock ${values.projected_quantity.toFixed(3)} ${unit}. ${priceOverridden ? 'Price overridden for this draft.' : 'Price from inventory item.'}`;
      await connection.query(`INSERT INTO shopping_list_items
        (list_id, name, department, suggested_quantity, unit, price_per_unit, total_cost, is_manual, notes, module, inventory_item_id, source_table, is_edited, is_included)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 1, 1)`,
      [draftId, inventoryItem.name, source.department, editedQuantity, unit, editedPrice,
        editedQuantity * editedPrice, reason, source.department, inventoryItem.id, source.table]);
    }
    await connection.commit();
    res.status(201).json({ success: true, draft_id: draftId, draft_name: `Weekly shopping · ${periodLabel} · ${expectedGuests} guests`, message: 'Weekly shopping plan saved in Needs. No stock balance was changed.' });
  } catch (err) {
    await connection.rollback();
    console.error('[Stock planning draft]', err.message);
    res.status(503).json({ error: 'Could not save the draft. Apply the supplied SQL schema first.' });
  } finally { connection.release(); }
});

module.exports = router;
