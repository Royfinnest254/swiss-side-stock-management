const router = require('express').Router();
const pool = require('../db');
const { requireAuth, requireStaff } = require('../middleware/auth');
const { INVENTORY_TABLES, initializeItemBalance } = require('../utils/locations');
router.use(requireAuth);

router.get('/', async (req,res) => {
  try {
    const id=req.query.location_id&&req.query.location_id!=='all'?Number(req.query.location_id):null;
    const [rows]=await pool.query(`SELECT t.*,COALESCE(f.name,'Unassigned stock') AS from_location_name,d.name AS to_location_name,u.display_name AS transferred_by_name
      FROM stock_transfers t LEFT JOIN locations f ON f.id=t.from_location_id JOIN locations d ON d.id=t.to_location_id
      LEFT JOIN users u ON u.id=t.transferred_by ${id?'WHERE t.from_location_id=? OR t.to_location_id=?':''}
      ORDER BY t.created_at DESC LIMIT 200`,id?[id,id]:[]);
    for(const row of rows) if(Object.hasOwn(INVENTORY_TABLES,row.source_table)){
      const [[item]]=await pool.query(`SELECT name FROM \`${row.source_table}\` WHERE id=?`,[row.item_id]); row.item_name=item?.name||'(removed item)';
    }
    res.json({transfers:rows});
  }catch(err){console.error('[Transfers GET]',err.message);res.status(500).json({error:'Could not load transfer history.'});}
});

// Assign legacy stock whose physical building has not yet been identified.
router.post('/assign-unassigned',requireStaff,async(req,res)=>{
  const table=String(req.body?.source_table||''),itemId=Number(req.body?.item_id),to=Number(req.body?.to_location_id),quantity=Number(req.body?.quantity);
  if(!Object.hasOwn(INVENTORY_TABLES,table)||!Number.isSafeInteger(itemId)||itemId<1||!Number.isSafeInteger(to)||to<1||!Number.isFinite(quantity)||quantity<=0||quantity>=1e9)
    return res.status(400).json({error:'Choose an item, a building, and a positive quantity.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[destination]]=await conn.query("SELECT id,name FROM locations WHERE id=? AND type='building' AND is_active=1 FOR UPDATE",[to]);
    if(!destination){await conn.rollback();return res.status(400).json({error:'Create or select an active building first.'});}
    const [[item]]=await conn.query(`SELECT id,name,unit,quantity,is_folder,item_type FROM \`${table}\` WHERE id=? AND is_active=1 FOR UPDATE`,[itemId]);
    if(!item){await conn.rollback();return res.status(404).json({error:'Inventory item not found.'});}
    if(Number(item.is_folder)||item.item_type==='tracked'){await conn.rollback();return res.status(400).json({error:'This item is not unassigned stock.'});}
    const [[assigned]]=await conn.query('SELECT COALESCE(SUM(quantity),0) AS total FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=? FOR UPDATE',[table,itemId]);
    const unassigned=Math.max(0,Number(item.quantity||0)-Number(assigned.total||0));
    if(quantity>unassigned+0.0005){await conn.rollback();return res.status(409).json({error:`Only ${unassigned} ${item.unit||'units'} remain unassigned.`});}
    await conn.query('INSERT INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity,updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity),updated_by=VALUES(updated_by)',[table,itemId,to,quantity,req.user.id]);
    await conn.query(`UPDATE \`${table}\` SET location_id=COALESCE(location_id,?) WHERE id=?`,[to,itemId]);
    await conn.query('INSERT INTO stock_transfers (department,source_table,item_id,from_location_id,to_location_id,quantity,unit,note,transferred_by) VALUES (?,?,?,NULL,?,?,?, ?,?)',[INVENTORY_TABLES[table],table,itemId,to,quantity,item.unit||'units','Initial location assignment',req.user.id]);
    await conn.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'STOCK_ASSIGNED',INVENTORY_TABLES[table],JSON.stringify({item_id:itemId,item_name:item.name,quantity,unit:item.unit,to_location_id:to,old_value:{location:'unassigned'},new_value:{location_id:to}})]);
    await conn.commit();res.status(201).json({success:true});
  }catch(err){await conn.rollback();console.error('[Assign unassigned stock]',err.message);res.status(500).json({error:'Could not assign this stock.'});}
  finally{conn.release();}
});

router.post('/',requireStaff,async(req,res)=>{
  const table=String(req.body?.source_table||''),itemId=Number(req.body?.item_id),from=Number(req.body?.from_location_id),to=Number(req.body?.to_location_id),quantity=Number(req.body?.quantity),note=String(req.body?.note||'').trim().slice(0,500);
  if(!Object.hasOwn(INVENTORY_TABLES,table)||!Number.isSafeInteger(itemId)||itemId<1||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<1||to<1||from===to||!Number.isFinite(quantity)||quantity<=0||quantity>=1e9)return res.status(400).json({error:'Choose an item, two different locations, and a positive transfer quantity.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[locs]]=await conn.query('SELECT COUNT(*) AS total FROM locations WHERE is_active=1 AND id IN (?,?)',[from,to]);
    if(Number(locs.total)!==2){await conn.rollback();return res.status(400).json({error:'Both locations must be active.'});}
    const [[item]]=await conn.query(`SELECT id,name,unit,quantity,location_id,is_folder,item_type FROM \`${table}\` WHERE id=? AND is_active=1 FOR UPDATE`,[itemId]);
    if(!item){await conn.rollback();return res.status(404).json({error:'Inventory item not found.'});}
    if(Number(item.is_folder)||item.item_type==='tracked'){await conn.rollback();return res.status(400).json({error:'Only stocked consumable items can be transferred as quantities.'});}
    await initializeItemBalance(conn,table,itemId,item);
    const [[source]]=await conn.query('SELECT quantity FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=? AND location_id=? FOR UPDATE',[table,itemId,from]);
    if(!source||Number(source.quantity)<quantity){await conn.rollback();return res.status(409).json({error:`Insufficient stock at source. Available: ${Number(source?.quantity||0)} ${item.unit||'units'}.`});}
    await conn.query('UPDATE inventory_location_balances SET quantity=quantity-?,updated_by=? WHERE source_table=? AND inventory_item_id=? AND location_id=?',[quantity,req.user.id,table,itemId,from]);
    await conn.query('INSERT INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity,updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity),updated_by=VALUES(updated_by)',[table,itemId,to,quantity,req.user.id]);
    const [transfer]=await conn.query('INSERT INTO stock_transfers (department,source_table,item_id,from_location_id,to_location_id,quantity,unit,note,transferred_by) VALUES (?,?,?,?,?,?,?,?,?)',[INVENTORY_TABLES[table],table,itemId,from,to,quantity,item.unit||'units',note||null,req.user.id]);
    await conn.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'STOCK_TRANSFERRED',INVENTORY_TABLES[table],JSON.stringify({item_id:itemId,item_name:item.name,quantity,unit:item.unit,from_location_id:from,to_location_id:to,note})]);
    await conn.commit();res.status(201).json({success:true,id:transfer.insertId});
  }catch(err){await conn.rollback();console.error('[Transfers POST]',err.message);res.status(500).json({error:'Transfer failed. No stock was moved.'});}
  finally{conn.release();}
});

router.patch('/assets/:sourceTable/:itemId/location',requireStaff,async(req,res)=>{
  const table=req.params.sourceTable,itemId=Number(req.params.itemId),locationId=Number(req.body?.location_id);
  if((!Object.hasOwn(INVENTORY_TABLES,table)&&!['accommodation_house_items','gym_items','room_items'].includes(table))||!Number.isSafeInteger(itemId)||itemId<1||!Number.isSafeInteger(locationId)||locationId<1)return res.status(400).json({error:'Choose a supported asset and building.'});
  try{
    const [[destination]]=await pool.query('SELECT id,name,type FROM locations WHERE id=? AND is_active=1',[locationId]);
    if(!destination||destination.type!=='building')return res.status(400).json({error:'Assets must be assigned to an active building.'});
    const [[asset]]=await pool.query(`SELECT id,name,location_id FROM \`${table}\` WHERE id=? AND is_active=1`,[itemId]);
    if(!asset)return res.status(404).json({error:'Asset not found.'});
    await pool.query(`UPDATE \`${table}\` SET location_id=? WHERE id=?`,[locationId,itemId]);
    await pool.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'ASSET_MOVED',table,JSON.stringify({item_id:itemId,item_name:asset.name,old_location_id:asset.location_id,new_location_id:locationId})]);
    res.json({success:true});
  }catch(err){console.error('[Asset move]',err.message);res.status(500).json({error:'Could not move asset.'});}
});

module.exports=router;
