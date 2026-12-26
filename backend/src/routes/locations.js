const router = require('express').Router();
const pool = require('../db');
const { requireAuth, requireStaff } = require('../middleware/auth');

router.use(requireAuth);

router.get('/', async (_req, res) => {
  try {
    const [rows] = await pool.query('SELECT id,name,type,is_active,created_at FROM locations WHERE is_active=1 ORDER BY FIELD(type,\'central\',\'building\'),name');
    res.json({ locations: rows });
  } catch (err) { console.error('[Locations GET]', err.message); res.status(500).json({ error: 'Could not load locations.' }); }
});

router.post('/', requireStaff, async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 120);
  const type = req.body?.type === 'central' ? 'central' : 'building';
  if (!name) return res.status(400).json({ error: 'Location name is required.' });
  try {
    const [result] = await pool.query('INSERT INTO locations (name,type) VALUES (?,?)', [name, type]);
    await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)', [req.user.id, 'LOCATION_CREATED', 'LOCATIONS', JSON.stringify({ new_value: { id: result.insertId, name, type } })]);
    res.status(201).json({ id: result.insertId, name, type, is_active: 1 });
  } catch (err) { if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A location with that name already exists.' }); console.error('[Locations POST]', err.message); res.status(500).json({ error: 'Could not create location.' }); }
});

router.put('/:id', requireStaff, async (req, res) => {
  const id = Number(req.params.id), name = String(req.body?.name || '').trim().slice(0, 120);
  const type = req.body?.type === 'central' ? 'central' : 'building';
  if (!Number.isSafeInteger(id) || id < 1 || !name) return res.status(400).json({ error: 'Valid location details are required.' });
  try {
    const [[before]] = await pool.query('SELECT id,name,type FROM locations WHERE id=? AND is_active=1', [id]);
    if (!before) return res.status(404).json({ error: 'Location not found.' });
    const [[central]] = await pool.query("SELECT id FROM locations WHERE name='Central Store' LIMIT 1");
    if (Number(central?.id) === id && (type !== 'central' || name !== 'Central Store')) return res.status(400).json({ error: 'Central Store is the fixed receiving location. Rename or edit buildings instead.' });
    await pool.query('UPDATE locations SET name=?,type=? WHERE id=?', [name, type, id]);
    await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)', [req.user.id, 'LOCATION_UPDATED', 'LOCATIONS', JSON.stringify({ old_value: before, new_value: { id, name, type } })]);
    res.json({ success: true });
  } catch (err) { if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A location with that name already exists.' }); console.error('[Locations PUT]', err.message); res.status(500).json({ error: 'Could not update location.' }); }
});

router.delete('/:id', requireStaff, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid location.' });
  try {
    const [[location]] = await pool.query('SELECT id,name,type FROM locations WHERE id=? AND is_active=1', [id]);
    if (!location) return res.status(404).json({ error: 'Location not found.' });
    if (location.type === 'central') return res.status(409).json({ error: 'Central Store cannot be removed.' });
    const [[stock]] = await pool.query('SELECT COUNT(*) AS total FROM inventory_location_balances WHERE location_id=? AND quantity>0', [id]);
    if (Number(stock.total)) return res.status(409).json({ error: 'Move or use the remaining stock before removing this location.' });
    const assetTables=['kitchen_items','supplies_items','general_supplies','laundry_items','spa_items','gym_inventory','shop_items','accommodation_house_items'];
    for(const table of assetTables){
      const assetCondition=table==='accommodation_house_items'?'':' AND item_type=\'tracked\'';
      const [[assigned]]=await pool.query(`SELECT COUNT(*) AS total FROM \`${table}\` WHERE location_id=? AND is_active=1${assetCondition}`,[id]);
      if(Number(assigned.total))return res.status(409).json({error:'Move the assigned equipment or assets before removing this location.'});
    }
    await pool.query('UPDATE locations SET is_active=0 WHERE id=?', [id]);
    await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)', [req.user.id, 'LOCATION_DEACTIVATED', 'LOCATIONS', JSON.stringify({ old_value: location })]);
    res.json({ success: true });
  } catch (err) { console.error('[Locations DELETE]', err.message); res.status(500).json({ error: 'Could not remove location.' }); }
});

module.exports = router;
