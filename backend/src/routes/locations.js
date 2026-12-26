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
  const type = 'building';
  if (!name) return res.status(400).json({ error: 'Location name is required.' });
  try {
    const [[existing]]=await pool.query('SELECT id,is_active,type FROM locations WHERE name=?',[name]);
    if(existing&&!Number(existing.is_active)){
      if(existing.type==='central')return res.status(409).json({error:'The receiving location already exists. Edit it from Manage Buildings.'});
      await pool.query("UPDATE locations SET type='building',is_active=1 WHERE id=?",[existing.id]);
      await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'LOCATION_REACTIVATED','LOCATIONS',JSON.stringify({old_value:existing,new_value:{id:existing.id,name,type}})]);
      return res.status(201).json({id:existing.id,name,type,is_active:1});
    }
    const [result] = await pool.query('INSERT INTO locations (name,type) VALUES (?,?)', [name, type]);
    await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)', [req.user.id, 'LOCATION_CREATED', 'LOCATIONS', JSON.stringify({ new_value: { id: result.insertId, name, type } })]);
    res.status(201).json({ id: result.insertId, name, type, is_active: 1 });
  } catch (err) { if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'A location with that name already exists.' }); console.error('[Locations POST]', err.message); res.status(500).json({ error: 'Could not create location.' }); }
});

router.put('/:id', requireStaff, async (req, res) => {
  const id = Number(req.params.id), name = String(req.body?.name || '').trim().slice(0, 120);
  if (!Number.isSafeInteger(id) || id < 1 || !name) return res.status(400).json({ error: 'Valid location details are required.' });
  try {
    const [[before]] = await pool.query('SELECT id,name,type FROM locations WHERE id=? AND is_active=1', [id]);
    if (!before) return res.status(404).json({ error: 'Location not found.' });
    await pool.query('UPDATE locations SET name=? WHERE id=?', [name, id]);
    await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)', [req.user.id, 'LOCATION_UPDATED', 'LOCATIONS', JSON.stringify({ old_value: before, new_value: { id, name, type:before.type } })]);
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
    if(['Main Building','Building 2'].includes(location.name)){
      const conn=await pool.getConnection();
      try{
        await conn.beginTransaction();
        const stockTables=['kitchen_items','supplies_items','general_supplies','laundry_items','spa_items','gym_inventory','shop_items','accommodation_house_items'];
        for(const table of stockTables)await conn.query(`UPDATE \`${table}\` SET location_id=NULL WHERE location_id=?`,[id]);
        await conn.query('DELETE FROM inventory_location_balances WHERE location_id=?',[id]);
        await conn.query('UPDATE locations SET is_active=0 WHERE id=?',[id]);
        await conn.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'LEGACY_LOCATION_CLEARED','LOCATIONS',JSON.stringify({old_value:location,new_value:{is_active:0,stock_preserved_as_unassigned:true}})]);
        await conn.commit();
        return res.json({success:true,stock_preserved_as_unassigned:true});
      }catch(err){await conn.rollback();throw err;}finally{conn.release();}
    }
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
