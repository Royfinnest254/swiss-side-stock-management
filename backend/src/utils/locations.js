const INVENTORY_TABLES = Object.freeze({
  kitchen_items: 'Kitchen', supplies_items: 'Supplies', general_supplies: 'General Supplies',
  laundry_items: 'Laundry', spa_items: 'Spa', gym_inventory: 'Gym', shop_items: 'Shop',
});

async function writeAudit(db,userId,action,module,details){
  await db.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[userId||null,action,module,JSON.stringify({timestamp:new Date().toISOString(),...details})]);
}

async function softDeleteInventoryItem(db,req,table,itemId){
  if(!Object.hasOwn(INVENTORY_TABLES,table))throw new Error('Unsupported inventory table');
  const conn=typeof db.getConnection==='function'?await db.getConnection():db,ownsConnection=conn!==db;
  try{
    if(ownsConnection)await conn.beginTransaction();
    const [[before]]=await conn.query(`SELECT id,name,quantity,unit,is_active FROM \`${table}\` WHERE id=? AND is_active=1 FOR UPDATE`,[itemId]);
    if(!before){if(ownsConnection)await conn.rollback();return false;}
    await conn.query(`UPDATE \`${table}\` SET is_active=0,deleted_by=?,deleted_at=NOW() WHERE id=? AND is_active=1`,[req.user.id,itemId]);
    await writeAudit(conn,req.user.id,'INVENTORY_ITEM_DELETED',INVENTORY_TABLES[table],{entity:{source_table:table,item_id:Number(itemId),name:before.name},old_value:before,new_value:{is_active:0}});
    if(ownsConnection)await conn.commit();
    return true;
  }catch(err){if(ownsConnection)await conn.rollback();throw err;}
  finally{if(ownsConnection)conn.release();}
}

async function getInventorySnapshot(db,table,itemId){
  if(!Object.hasOwn(INVENTORY_TABLES,table))throw new Error('Unsupported inventory table');
  const [[row]]=await db.query(`SELECT * FROM \`${table}\` WHERE id=?`,[itemId]);
  return row||null;
}

async function auditInventoryEdit(db,req,table,itemId,before,after){
  if(!before||!after)return;
  await writeAudit(db,req.user.id,'INVENTORY_ITEM_EDITED',INVENTORY_TABLES[table],{entity:{source_table:table,item_id:Number(itemId),name:after.name},old_value:before,new_value:after});
}

async function getDefaultLocationId(db) {
  const [[row]] = await db.query("SELECT id FROM locations WHERE type='central' AND is_active=1 LIMIT 1");
  return row?.id || null;
}

function requestedLocationId(req) {
  const value = req.get?.('x-location-id') || req.query?.location_id || req.body?.location_id;
  return !value || value === 'all' ? 'all' : Number(value);
}

async function inventoryRows(db, table, req, orderBy = 'name') {
  if (!Object.hasOwn(INVENTORY_TABLES, table)) throw new Error('Unsupported inventory table');
  const locationId = requestedLocationId(req);
  const order = ['name', 'category, name'].includes(orderBy) ? orderBy : 'name';
  const qty = locationId === 'all'
    ? 'GREATEST(COALESCE((SELECT SUM(b.quantity) FROM inventory_location_balances b WHERE b.source_table=? AND b.inventory_item_id=i.id),0),COALESCE(i.quantity,0))'
    : 'COALESCE((SELECT b.quantity FROM inventory_location_balances b WHERE b.source_table=? AND b.inventory_item_id=i.id AND b.location_id=?),0)';
  const unassigned="GREATEST(0,COALESCE(i.quantity,0)-COALESCE((SELECT SUM(b.quantity) FROM inventory_location_balances b WHERE b.source_table=? AND b.inventory_item_id=i.id),0))";
  const breakdown=locationId==='all'
    ? "COALESCE((SELECT GROUP_CONCAT(CONCAT(l.name,': ',b.quantity,' ',i.unit) ORDER BY l.name SEPARATOR ' • ') FROM inventory_location_balances b JOIN locations l ON l.id=b.location_id WHERE b.source_table=? AND b.inventory_item_id=i.id AND b.quantity<>0),'')"
    : "''";
  const params = locationId === 'all' ? [table,table,table] : [table, locationId,table];
  const [rows] = await db.query(`SELECT i.*, ${qty} AS quantity, ${breakdown} AS location_breakdown, ${unassigned} AS unassigned_quantity FROM \`${table}\` i WHERE i.is_active=1 ORDER BY i.${order}`, params);
  return rows;
}

async function initializeItemBalance(db, table, itemId, lockedItem = null) {
  if (!Object.hasOwn(INVENTORY_TABLES, table)) throw new Error('Unsupported inventory table');
  const item = lockedItem || (await db.query(`SELECT id,quantity,location_id,is_folder,item_type FROM \`${table}\` WHERE id=? FOR UPDATE`, [itemId]))[0][0];
  if (!item) return null;
  if (Number(item.is_folder) || item.item_type === 'tracked') return item;
  const [[count]] = await db.query('SELECT COUNT(*) AS total FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=?', [table, itemId]);
  if (!Number(count.total)) {
    // Do not guess the physical location of legacy stock. It stays in the
    // catalogue total until a staff member assigns it to a named building.
    const locationId = item.location_id;
    if (!locationId) return item;
    await db.query('INSERT IGNORE INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity) VALUES (?,?,?,?)', [table, itemId, locationId, Number(item.quantity || 0)]);
  }
  return item;
}

async function recordCreatedBalance(db, table, itemId, locationId, quantity, userId) {
  if (!Object.hasOwn(INVENTORY_TABLES, table)) throw new Error('Unsupported inventory table');
  let locId = locationId && locationId !== 'all' ? Number(locationId) : await getDefaultLocationId(db);
  const [[activeLocation]]=await db.query('SELECT id FROM locations WHERE id=? AND is_active=1',[locId]);
  if(!activeLocation)locId=await getDefaultLocationId(db);
  if (!locId) return;
  await db.query(`UPDATE \`${table}\` SET location_id=? WHERE id=?`, [locId,itemId]);
  const [[item]] = await db.query(`SELECT is_folder,item_type FROM \`${table}\` WHERE id=?`, [itemId]);
  if (!item || Number(item.is_folder) || item.item_type === 'tracked') return;
  await db.query('INSERT INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity,updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE quantity=VALUES(quantity),updated_by=VALUES(updated_by)', [table,itemId,locId,Number(quantity||0),userId||null]);
}

async function setLocationBalance(db, { table, itemId, locationId, quantity, userId }) {
  if (!Object.hasOwn(INVENTORY_TABLES, table)) throw new Error('Unsupported inventory table');
  if (locationId === 'all' || !locationId) return { error: 'Choose one location before editing a stock quantity.' };
  const conn=typeof db.getConnection==='function'?await db.getConnection():db, ownsConnection=conn!==db;
  try {
    if(ownsConnection)await conn.beginTransaction();
    const [[item]]=await conn.query(`SELECT id,name,quantity,location_id,is_folder,item_type FROM \`${table}\` WHERE id=? AND is_active=1 FOR UPDATE`,[itemId]);
    if(!item){if(ownsConnection)await conn.rollback();return {error:'Item not found.'};}
    if(Number(item.is_folder)||item.item_type==='tracked'){
      const previous=Number(item.quantity||0);
      await conn.query(`UPDATE \`${table}\` SET quantity=? WHERE id=?`,[Number(quantity||0),itemId]);
      await writeAudit(conn,userId,'INVENTORY_ITEM_EDITED',INVENTORY_TABLES[table],{entity:{source_table:table,item_id:itemId,name:item.name},old_value:{quantity:previous},new_value:{quantity:Number(quantity||0)}});
      if(ownsConnection)await conn.commit();
      return {quantity:Number(quantity||0)};
    }
    await initializeItemBalance(conn,table,itemId,item);
    const locId=Number(locationId);
    const [[activeLocation]]=await conn.query('SELECT id FROM locations WHERE id=? AND is_active=1',[locId]);
    if(!activeLocation){if(ownsConnection)await conn.rollback();return {error:'Choose an active location before editing stock.'};}
    const [[balance]]=await conn.query('SELECT quantity FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=? AND location_id=? FOR UPDATE',[table,itemId,locId]);
    if(!balance&&!item.location_id){
      const [[assigned]]=await conn.query('SELECT COALESCE(SUM(quantity),0) AS total FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=?',[table,itemId]);
      const unassigned=Math.max(0,Number(item.quantity||0)-Number(assigned.total||0));
      if(unassigned>0.00001){
        if(Number(quantity||0)===0){if(ownsConnection)await conn.commit();return {quantity:0,unassigned_quantity:unassigned};}
        if(ownsConnection)await conn.rollback();
        return {error:'Assign the existing stock to a building before changing its quantity.'};
      }
    }
    const previous=Number(balance?.quantity||0), next=Number(quantity||0), delta=next-previous;
    if(!Number.isFinite(next)||next<0||next>=1e9){if(ownsConnection)await conn.rollback();return {error:'Enter a valid non-negative stock quantity.'};}
    await conn.query('INSERT INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity,updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE quantity=VALUES(quantity),updated_by=VALUES(updated_by)',[table,itemId,locId,next,userId||null]);
    if(delta!==0)await conn.query(`UPDATE \`${table}\` SET quantity=GREATEST(0,quantity+?) WHERE id=?`,[delta,itemId]);
    await writeAudit(conn,userId,'INVENTORY_ITEM_EDITED',INVENTORY_TABLES[table],{entity:{source_table:table,item_id:itemId,name:item.name},location_id:locId,old_value:{quantity:previous},new_value:{quantity:next}});
    if(ownsConnection)await conn.commit();
    return {quantity:next};
  }catch(err){if(ownsConnection)await conn.rollback();throw err;}
  finally{if(ownsConnection)conn.release();}
}

async function applyStockDelta(db, { table, itemId, locationId, delta, userId }) {
  if (!Object.hasOwn(INVENTORY_TABLES, table)) throw new Error('Unsupported inventory table');
  const conn = typeof db.getConnection === 'function' ? await db.getConnection() : db;
  const ownsConnection = conn !== db;
  try {
    if (ownsConnection) await conn.beginTransaction();
    const [[item]] = await conn.query(`SELECT id,quantity,location_id,is_folder,item_type FROM \`${table}\` WHERE id=? AND is_active=1 FOR UPDATE`, [itemId]);
    if (!item) { if (ownsConnection) await conn.rollback(); return { error: 'Item not found.' }; }
    if (Number(item.is_folder) || item.item_type === 'tracked') { if (ownsConnection) await conn.rollback(); return { error: 'This item does not keep a stock balance.' }; }
    await initializeItemBalance(conn, table, itemId, item);
    if (locationId === 'all') { if (ownsConnection) await conn.rollback(); return { error: 'Choose one location before changing stock.' }; }
    const locId = locationId ? Number(locationId) : (item.location_id || await getDefaultLocationId(conn));
    if (!locId) { if (ownsConnection) await conn.rollback(); return { error: 'Select a building or Central Store before changing stock.' }; }
    const [[activeLocation]]=await conn.query('SELECT id FROM locations WHERE id=? AND is_active=1',[locId]);
    if(!activeLocation){if(ownsConnection)await conn.rollback();return {error:'Choose an active location before changing stock.'};}
    const [[beforeBalance]]=await conn.query('SELECT quantity FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=? AND location_id=? FOR UPDATE',[table,itemId,locId]);
    if (Number(delta) < 0) {
      const [result] = await conn.query('UPDATE inventory_location_balances SET quantity=quantity+?,updated_by=? WHERE source_table=? AND inventory_item_id=? AND location_id=? AND quantity>=?', [delta, userId || null, table, itemId, locId, Math.abs(Number(delta))]);
      if (!result.affectedRows) { if (ownsConnection) await conn.rollback(); return { error: 'Insufficient stock at the selected location.' }; }
    } else if (Number(delta) > 0) {
      await conn.query('INSERT INTO inventory_location_balances (source_table,inventory_item_id,location_id,quantity,updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity),updated_by=VALUES(updated_by)', [table, itemId, locId, Number(delta), userId || null]);
    }
    if (Number(delta) !== 0) await conn.query(`UPDATE \`${table}\` SET quantity=quantity+? WHERE id=?`, [Number(delta), itemId]);
    const [[balance]] = await conn.query('SELECT quantity FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=? AND location_id=?', [table, itemId, locId]);
    await writeAudit(conn,userId,'INVENTORY_BALANCE_CHANGED',INVENTORY_TABLES[table],{entity:{source_table:table,item_id:itemId,name:item.name},location_id:locId,old_value:{quantity:Number(beforeBalance?.quantity||0)},new_value:{quantity:Number(balance?.quantity||0)},delta:Number(delta)});
    if (ownsConnection) await conn.commit();
    return { item, locationId: locId, quantity: Number(balance?.quantity || 0) };
  } catch (err) { if (ownsConnection) await conn.rollback(); throw err; }
  finally { if (ownsConnection) conn.release(); }
}

module.exports = { INVENTORY_TABLES, getDefaultLocationId, requestedLocationId, inventoryRows, initializeItemBalance, recordCreatedBalance, setLocationBalance, applyStockDelta, writeAudit, softDeleteInventoryItem, getInventorySnapshot, auditInventoryEdit };
