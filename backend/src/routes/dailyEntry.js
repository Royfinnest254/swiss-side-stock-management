const router = require('express').Router();
const pool = require('../db');
const { requireAuth, requireAdmin, requireStaff } = require('../middleware/auth');
const { convertPurchaseToStock, unitCostPerBaseUnit, priceVariancePercent, resolvePurchaseConversion } = require('../utils/inventoryQuantity');
const { departments, isDepartmentItemAllowed } = require('../utils/planningRules');
const { applyStockDelta, getMainLocationId } = require('../utils/locations');
router.use(requireAuth, requireStaff);
const tables = {
  kitchen_items:'kitchen_transactions', spa_items:'spa_transactions', shop_items:'shop_transactions',
  gym_inventory:'gym_transactions', supplies_items:'supplies_transactions',
  laundry_items:'laundry_transactions', general_supplies:null
};
const positive = x => x !== '' && x != null && Number.isFinite(Number(x)) && Number(x)>0 && Number(x)<1e9;
const dateOK = x => typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
async function getCentralLocationId(db){const [[row]]=await db.query("SELECT id FROM locations WHERE name='Central Store' AND is_active=1 LIMIT 1");return row?.id||null;}
router.post('/purchases', requireAdmin, async (req,res) => {
  const {supplier,reference='',date,lines,confirmSpikes=false,printedTotal=null} = req.body || {};
  let receivingLocationId=Number(req.body?.location_id||req.get('x-location-id'));
  if(!Number.isSafeInteger(receivingLocationId)||receivingLocationId<1)receivingLocationId=await getCentralLocationId(pool);
  if(!receivingLocationId)return res.status(400).json({error:'Select a receiving location before posting this purchase.'});
  if(typeof supplier!=='string'||!supplier.trim()||supplier.length>180||typeof reference!=='string'||reference.length>120||
    !dateOK(date)||!Array.isArray(lines)||!lines.length||lines.length>200||
    lines.some(l=>!l||!Object.hasOwn(tables,l.source_table)||!Number.isSafeInteger(Number(l.id))||Number(l.id)<1||
      !positive(l.packs)||!positive(l.size)||!positive(l.total))||
    (printedTotal!==null&&!positive(printedTotal)))return res.status(400).json({error:'Check the purchase details and quantities.'});
  const total=lines.reduce((s,l)=>s+Number(l.total),0);
  if(printedTotal!==null && Math.abs(total-Number(printedTotal))>0.01)
    return res.status(400).json({error:'The line totals do not match the printed receipt total.'});
  const keys=lines.map(l=>l.source_table+':'+l.id);
  if(new Set(keys).size!==keys.length)return res.status(400).json({error:'Combine duplicate inventory items into one line.'});
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[receivingLocation]]=await conn.query('SELECT id FROM locations WHERE id=? AND is_active=1',[receivingLocationId]);
    if(!receivingLocation){await conn.rollback();return res.status(400).json({error:'The receiving location is unavailable.'});}
    if(reference.trim()){
      const [[duplicate]]=await conn.query('SELECT id FROM inventory_receipts WHERE supplier_name=? AND receipt_number=? AND status=\'posted\' LIMIT 1 FOR UPDATE',[supplier.trim(),reference.trim()]);
      if(duplicate){await conn.rollback();return res.status(409).json({error:'A posted receipt already uses this supplier and reference.'});}
    }
    const prepared=[];
    for(const l of [...lines].sort((a,b)=>(a.source_table+':'+a.id).localeCompare(b.source_table+':'+b.id))){
      const [[item]]=await conn.query('SELECT id,name,unit,base_unit,default_purchase_unit,conversion_factor,unit_price,item_type FROM `'+l.source_table+'` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0 FOR UPDATE',[l.id]);
      if(!item||item.item_type==='tracked'){await conn.rollback();return res.status(400).json({error:'This item is not set up for purchase recording.'});}
      const purchaseQty=Number(l.purchase_quantity ?? Number(l.packs)*Number(l.size));
      const factor=Number(item.conversion_factor||1);
      const qty=convertPurchaseToStock(purchaseQty,factor), price=unitCostPerBaseUnit(l.total,qty);
      if(!Number.isFinite(qty)||qty>=1e9||price>=1e9){await conn.rollback();return res.status(400).json({error:'Quantity or price is too large.'});}
      const [history]=await conn.query("SELECT l.unit_price FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id WHERE l.source_table=? AND l.inventory_item_id=? AND r.status='posted' AND r.purchase_date>=DATE_SUB(?,INTERVAL 30 DAY) AND r.purchase_date<=? AND l.unit_price>0 ORDER BY r.purchase_date DESC,r.id DESC",[l.source_table,l.id,date,date]);
      const average=history.length?history.reduce((s,h)=>s+Number(h.unit_price),0)/history.length:Number(item.unit_price||0);
      prepared.push({...l,item,purchaseQty,factor,qty,price,average,spike:average>0&&price>average*1.1});
    }
    const spikes=prepared.filter(l=>l.spike).map(l=>({name:l.item.name,previous:l.average,price:l.price}));
    if(spikes.length&&!confirmSpikes){await conn.rollback();return res.status(409).json({error:'Confirm the unusual unit prices before posting.',spikes});}
    const [receipt]=await conn.query("INSERT INTO inventory_receipts (supplier_name,receipt_number,receipt_title,folder_name,purchase_date,currency,total,status,location_id,created_by,posted_by,posted_at) VALUES (?,?,?,'Manual purchases',?,'KES',?,'posted',?,?,?,NOW())",
      [supplier.trim(),reference.trim()||null,(supplier.trim()+' · '+(reference.trim()||date)).slice(0,120),date,total,receivingLocationId,req.user.id,req.user.id]);
    const staff=req.user.display_name||req.user.email;
    let stockedItemsUpdated=0;
    for(const l of prepared){
      await conn.query('INSERT INTO inventory_receipt_lines (receipt_id,extracted_name,raw_receipt_name,extracted_quantity,extracted_unit,unit_price,line_total,source_table,inventory_item_id,matched_item_id,matched_department,match_status,accepted_quantity,accepted_unit,conversion_factor,converted_stock_quantity,is_posted) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)',
        [receipt.insertId,l.item.name,l.item.name,l.purchaseQty,l.item.default_purchase_unit||l.item.unit,l.price,l.total,l.source_table,l.id,l.id,tables[l.source_table]||'General Supplies','MATCHED',l.qty,l.item.base_unit||l.item.unit,l.factor,l.qty]);
      const [hist]=await conn.query("SELECT l.unit_price FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id WHERE l.source_table=? AND l.inventory_item_id=? AND r.status='posted' AND l.unit_price>0 ORDER BY r.purchase_date DESC,r.id DESC LIMIT 3",[l.source_table,l.id]);
      const average=hist.reduce((s,h)=>s+Number(h.unit_price),0)/hist.length;
      const keepsStock=(l.item.item_type||'stocked')==='stocked';
      if(keepsStock){
        const changed=await applyStockDelta(conn,{table:l.source_table,itemId:l.id,locationId:receivingLocationId,delta:l.qty,userId:req.user.id});
        if(changed.error)throw new Error(changed.error);
        await conn.query('UPDATE `'+l.source_table+'` SET last_restocked_at=NOW(),unit_price=? WHERE id=?',[average,l.id]);
        stockedItemsUpdated++;
      }else{
        await conn.query('UPDATE `'+l.source_table+'` SET unit_price=? WHERE id=?',[average,l.id]);
      }
      if(!keepsStock)continue;
      const reason='Receipt '+(reference||receipt.insertId);
      if(l.source_table==='general_supplies'){
        await conn.query('INSERT INTO transactions (item_id,item_source,item_name,type,quantity,unit,person,notes,staff_member_name,recorded_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
          [l.id,l.source_table,l.item.name,'RESTOCK',l.qty,l.item.unit,supplier,reason,staff,req.user.id]);
      } else {
        await conn.query('INSERT INTO `'+tables[l.source_table]+'` (item_id,action,quantity,unit,transaction_date,reason,action_by,unit_price_paid,staff_member_name) VALUES (?,\'restock\',?,?,?,?,?,?,?)',
          [l.id,l.qty,l.item.unit,date,reason,req.user.id,l.price,staff]);
      }
    }
    await conn.commit();res.status(201).json({id:receipt.insertId,total,stocked_items_updated:stockedItemsUpdated});
  }catch(err){await conn.rollback();console.error('[Manual purchase]',err.message);res.status(503).json({error:'Purchase could not be saved. No stock changes were committed. Check the backend log and receipt tables.'});}
  finally{conn.release();}
});

const normalizedName = value => String(value || '').toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const displayDepartment = source => ({kitchen_items:'Kitchen',shop_items:'Shop',laundry_items:'Laundry',spa_items:'Spa',gym_inventory:'Gym',supplies_items:'Supplies',general_supplies:'General Supplies'})[source] || '';
const safePositive = value => value !== '' && value != null && Number.isFinite(Number(value)) && Number(value) > 0 && Number(value) < 1e9;

async function writeAudit(conn, req, action, details) {
  await conn.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',
    [req.user.id, action, 'DAILY_ENTRY', JSON.stringify({user_id:req.user.id,timestamp:new Date().toISOString(),...details})]);
}

async function saveAlias(conn, {supplierId, rawName, sourceTable, itemId, userId, purchaseUnit=null, conversionFactor=1}) {
  const cleanName=String(rawName||'').trim();
  const normalized=normalizedName(cleanName);
  if(!cleanName||!normalized)return;
  const department=displayDepartment(sourceTable);
  await conn.query(`INSERT INTO item_supplier_aliases
    (supplier_id,supplier_scope,raw_name,normalized_name,department,purchase_unit,conversion_factor,target_source_table,target_item_id,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE raw_name=VALUES(raw_name),supplier_id=VALUES(supplier_id),purchase_unit=VALUES(purchase_unit),conversion_factor=VALUES(conversion_factor),target_source_table=VALUES(target_source_table),target_item_id=VALUES(target_item_id),created_by=VALUES(created_by)`,
    [supplierId||null,supplierId||0,cleanName,normalized,department,purchaseUnit,Number(conversionFactor||1),sourceTable,itemId,userId]);
}

async function adjustStock(conn, req, sourceTable, itemId, quantity, direction, reason, locationId) {
  if(!Object.hasOwn(tables,sourceTable))throw new Error('Unknown stock department.');
  const [[item]]=await conn.query(`SELECT id,name,unit,quantity FROM \`${sourceTable}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0 FOR UPDATE`,[itemId]);
  if(!item)throw new Error('The selected inventory item no longer exists.');
  locationId=locationId||await getCentralLocationId(conn);
  const changed=await applyStockDelta(conn,{table:sourceTable,itemId,locationId,delta:direction*Number(quantity),userId:req.user.id});
  if(changed.error)throw new Error(changed.error);
  const staff=req.user.display_name||req.user.email||'Staff';
  const signedAction=direction>0?'restock':'withdraw';
  if(sourceTable==='general_supplies') {
    await conn.query('INSERT INTO transactions (item_id,item_source,item_name,type,quantity,unit,person,notes,staff_member_name,recorded_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [itemId,sourceTable,item.name,direction>0?'RESTOCK':'WITHDRAWAL',quantity,item.unit,'Purchase receipt',reason,staff,req.user.id]);
  } else {
    const dated=new Date().toISOString().slice(0,10);
    await conn.query(`INSERT INTO \`${tables[sourceTable]}\` (item_id,action,quantity,unit,transaction_date,reason,action_by,staff_member_name) VALUES (?,?,?,?,?,?,?,?)`,
      [itemId,signedAction,quantity,item.unit,dated,reason,req.user.id,staff]);
  }
  return item;
}

async function postReceiptLine(conn, req, line, locationId) {
  if(line.is_posted||line.match_status==='EXCLUDED')return;
  if(line.match_status!=='MATCHED'||!line.source_table||!line.matched_item_id)throw new Error('Resolve all unlisted receipt lines before posting.');
  const sourceTable=line.source_table;
  const factor=Number(line.conversion_factor||1);
  const baseQuantity=convertPurchaseToStock(line.extracted_quantity,factor);
  const unitCost=unitCostPerBaseUnit(line.line_total,baseQuantity);
  if(!(baseQuantity>0)||unitCost==null)throw new Error('Receipt line has an invalid quantity or conversion.');
  const [[item]]=await conn.query(`SELECT id,name,unit,base_unit,unit_price,item_type FROM \`${sourceTable}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0 FOR UPDATE`,[line.matched_item_id]);
  if(!item)throw new Error('The matched inventory item no longer exists.');
  if(item.item_type!=='purchase_only') await adjustStock(conn,req,sourceTable,item.id,baseQuantity,1,`Receipt ${line.receipt_id}`,locationId);
  await conn.query(`UPDATE \`${sourceTable}\` SET unit_price=? WHERE id=?`,[unitCost,item.id]);
  await conn.query(`UPDATE inventory_receipt_lines SET inventory_item_id=?,accepted_quantity=?,accepted_unit=?,conversion_factor=?,converted_stock_quantity=?,unit_price=?,is_posted=1 WHERE id=?`,
    [item.id,baseQuantity,item.base_unit||item.unit,factor,baseQuantity,unitCost,line.id]);
}

// Item search is restricted to a selected department when one is supplied; names never leak across departments.
router.get('/items/search', async(req,res)=>{
  const department=req.query.department;
  if(department&&!Object.hasOwn(departments,department))return res.status(400).json({error:'Unknown department.'});
  const query=normalizedName(req.query.q||'');
  const supplierId=Number(req.query.supplier_id)||null;
  try{
    const results=[];
    const [allAliases]=await pool.query('SELECT raw_name,supplier_id,target_source_table,target_item_id FROM item_supplier_aliases');
    const aliasesByItem=new Map();
    for(const alias of allAliases){const key=alias.target_source_table+':'+alias.target_item_id;const bucket=aliasesByItem.get(key)||[];bucket.push(alias);aliasesByItem.set(key,bucket);}
    for(const [dept,table] of Object.entries(departments)){
      if(department&&dept!==department)continue;
      const [rows]=await pool.query(`SELECT id,name,unit,base_unit,unit_price,item_type FROM \`${table}\` WHERE is_active=1 AND COALESCE(is_folder,0)=0 ORDER BY name LIMIT 1500`);
      for(const row of rows){
        const aliases=aliasesByItem.get(table+':'+row.id)||[];
        const name=normalizedName(row.name);
        const aliasHit=aliases.some(a=>normalizedName(a.raw_name).includes(query));
        if(query&&!name.includes(query)&&!aliasHit)continue;
        results.push({...row,source_table:table,department:dept,supplier_aliases:aliases});
      }
    }
    const score=item=>{
      const name=normalizedName(item.name);const aliases=(item.supplier_aliases||[]).filter(a=>!supplierId||Number(a.supplier_id)===supplierId);
      return (aliases.some(a=>normalizedName(a.raw_name)===query)?1000:0)+(name===query?100:0)+(name.startsWith(query)?50:0)+(aliases.length?25:0);
    };
    res.json({items:results.sort((a,b)=>score(b)-score(a)||a.name.localeCompare(b.name)).slice(0,50)});
  }catch(err){console.error('[Daily entry item search]',err.code,err.message);res.status(503).json({error:'Inventory search is unavailable. Check the backend log.'});}
});

router.get('/receipts', async(req,res)=>{
  try{
    const filters=["status <> 'cancelled'"],values=[];
    if(/^\d{4}$/.test(String(req.query.year||''))){filters.push('YEAR(purchase_date)=?');values.push(Number(req.query.year));}
    if(/^\d{1,2}$/.test(String(req.query.month||''))){filters.push('MONTH(purchase_date)=?');values.push(Number(req.query.month));}
    if(dateOK(req.query.day)){filters.push('purchase_date=?');values.push(req.query.day);}
    const where=filters.length?'WHERE '+filters.join(' AND '):'';
    const [receipts]=await pool.query(`SELECT id,supplier_id,supplier_name,receipt_number,receipt_title,purchase_date,payment_method,notes,total,currency,status,created_by,posted_by,posted_at,created_at,edited_count,last_edited_by,last_edited_at FROM inventory_receipts ${where} ORDER BY purchase_date DESC,id DESC LIMIT 500`,values);
    if(!receipts.length)return res.json({receipts:[]});
    const ids=receipts.map(r=>r.id);
    const [lines]=await pool.query(`SELECT id,receipt_id,extracted_name,raw_receipt_name,extracted_quantity,extracted_unit,unit_price,line_total,source_table,inventory_item_id,matched_item_id,matched_department,suggested_department,match_status,accepted_quantity,accepted_unit,conversion_factor,converted_stock_quantity,is_excluded,is_posted,edited_count,last_edited_by,last_edited_at FROM inventory_receipt_lines WHERE receipt_id IN (?) ORDER BY id`,[ids]);
    const grouped=new Map(receipts.map(r=>[Number(r.id),[]]));
    for(const line of lines)grouped.get(Number(line.receipt_id))?.push(line);
    res.json({receipts:receipts.map(r=>({...r,lines:grouped.get(Number(r.id))||[]}))});
  }catch(err){console.error('[Daily entry receipts]',err.code,err.message);res.status(503).json({error:'Receipts could not load. Check the database objects and backend log.'});}
});

router.get('/item-matching/pending-count',async(_req,res)=>{
  try{
    const [[row]]=await pool.query("SELECT COUNT(*) total FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id WHERE r.status<>'cancelled' AND l.match_status IN ('UNLISTED','PENDING_MATCH')");
    res.json({count:Number(row?.total||0)});
  }catch(err){console.error('[Pending item matches]',err.code,err.message);res.status(503).json({error:'Pending match count is unavailable.'});}
});

router.post('/receipts/drafts',async(req,res)=>{
  const {supplier,reference='',date,payment_method='',notes='',lines}=req.body||{};
  let receivingLocationId=Number(req.body?.location_id);
  if(!Number.isSafeInteger(receivingLocationId)||receivingLocationId<1)receivingLocationId=await getCentralLocationId(pool);
  if(typeof supplier!=='string'||!supplier.trim()||supplier.length>180||typeof reference!=='string'||reference.length>120||typeof notes!=='string'||notes.length>2000||!dateOK(date)||!Array.isArray(lines)||!lines.length||lines.length>200||
    lines.some(line=>!line||typeof line.raw_name!=='string'||!line.raw_name.trim()||line.raw_name.length>180||!safePositive(line.quantity)||!safePositive(line.total)||
      (line.source_table&&!Object.hasOwn(tables,line.source_table))||(line.department&&!Object.hasOwn(departments,line.department))||
      (line.source_table&&line.department&&!isDepartmentItemAllowed(line.department,line.source_table))))return res.status(400).json({error:'Enter a supplier, date and valid receipt lines. Each selected item must belong to the chosen department.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[receivingLocation]]=await conn.query('SELECT id FROM locations WHERE id=? AND is_active=1',[receivingLocationId]);
    if(!receivingLocation){await conn.rollback();return res.status(400).json({error:'Choose an active receiving location.'});}
    const supplierName=supplier.trim(),supplierKey=normalizedName(supplierName);
    if(!supplierKey){await conn.rollback();return res.status(400).json({error:'Enter a supplier name with letters or numbers.'});}
    await conn.query('INSERT IGNORE INTO inventory_suppliers (name,normalized_name,created_by) VALUES (?,?,?)',[supplierName,supplierKey,req.user.id]);
    const [[supplierRow]]=await conn.query('SELECT id FROM inventory_suppliers WHERE normalized_name=? FOR UPDATE',[supplierKey]);
    const total=lines.reduce((sum,line)=>sum+Number(line.total),0);
    const [header]=await conn.query(`INSERT INTO inventory_receipts (supplier_id,supplier_name,receipt_number,receipt_title,folder_name,purchase_date,payment_method,notes,currency,total,status,location_id,created_by)
      VALUES (?,?,?,?, 'Daily Entry',?,?,?,'KES',?,'draft',?,?)`,[supplierRow.id,supplierName,reference.trim()||null,(supplierName+' · '+(reference.trim()||date)).slice(0,120),date,payment_method||null,notes||null,total,receivingLocationId,req.user.id]);
    for(const line of lines){
      let source=line.source_table||null,itemId=Number(line.item_id)||null,item=null;
      if(source&&itemId){const [[found]]=await conn.query(`SELECT id,name,unit,base_unit,default_purchase_unit,conversion_factor FROM \`${source}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0`,[itemId]);item=found||null;if(!item){source=null;itemId=null;}}
      if(!item){
        const department=line.department||'';
        if(department){
          const [[alias]]=await conn.query('SELECT target_source_table,target_item_id,purchase_unit,conversion_factor FROM item_supplier_aliases WHERE supplier_scope IN (0,?) AND normalized_name=? AND department=? ORDER BY supplier_scope DESC LIMIT 1',[supplierRow.id,normalizedName(line.raw_name),department]);
          if(alias&&(!line.unit||String(line.unit).trim().toLocaleLowerCase()===String(alias.purchase_unit||'').trim().toLocaleLowerCase())){source=alias.target_source_table;itemId=Number(alias.target_item_id);const [[found]]=await conn.query(`SELECT id,name,unit,base_unit,default_purchase_unit,conversion_factor FROM \`${source}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0`,[itemId]);item=found?{...found,conversion_factor:Number(alias.conversion_factor||found.conversion_factor||1),default_purchase_unit:alias.purchase_unit||found.default_purchase_unit}:null;}
        }
      }
      const purchaseUnit=String(line.unit||item?.default_purchase_unit||item?.unit||'unit').slice(0,50);
      let factor=1;
      if(item){
        const [[alias]]=await conn.query('SELECT purchase_unit,conversion_factor FROM item_supplier_aliases WHERE supplier_scope IN (0,?) AND normalized_name=? AND department=? AND target_source_table=? AND target_item_id=? ORDER BY supplier_scope DESC LIMIT 1',[supplierRow.id,normalizedName(line.raw_name),displayDepartment(source),source,itemId]);
        factor=resolvePurchaseConversion({purchaseUnit,baseUnit:item.base_unit||item.unit,defaultPurchaseUnit:item.default_purchase_unit,conversionFactor:item.conversion_factor||1,alias});
        if(factor==null){await conn.rollback();return res.status(400).json({error:`The purchase unit “${purchaseUnit}” does not match ${item.name}’s saved conversion. Update its purchase unit or enter a known supplier alias before saving.`});}
      }
      const baseQty=item?convertPurchaseToStock(line.quantity,factor):null;
      const unitPrice=item?unitCostPerBaseUnit(line.total,baseQty):Number(line.total)/Number(line.quantity);
      await conn.query(`INSERT INTO inventory_receipt_lines
        (receipt_id,extracted_name,raw_receipt_name,extracted_quantity,extracted_unit,unit_price,line_total,source_table,inventory_item_id,matched_item_id,matched_department,suggested_department,match_status,accepted_quantity,accepted_unit,conversion_factor,converted_stock_quantity)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[header.insertId,line.raw_name.trim(),line.raw_name.trim(),Number(line.quantity),purchaseUnit,unitPrice,Number(line.total),item?source:null,item?itemId:null,item?itemId:null,item?displayDepartment(source):null,line.department||displayDepartment(source)||null,item?'MATCHED':'UNLISTED',baseQty,item?(item.base_unit||item.unit):null,factor,baseQty]);
      if(item&&line.remember_alias!==false)await saveAlias(conn,{supplierId:supplierRow.id,rawName:line.raw_name,sourceTable:source,itemId,userId:req.user.id,purchaseUnit,conversionFactor:factor});
    }
    await writeAudit(conn,req,'RECEIPT_DRAFT_CREATED',{receipt_id:header.insertId,field_changed:'receipt',old_value:null,new_value:{supplier:supplierName,date,total,line_count:lines.length}});
    await conn.commit();res.status(201).json({id:header.insertId,total,status:'draft'});
  }catch(err){await conn.rollback();console.error('[Receipt draft]',err.code,err.message);res.status(503).json({error:'Receipt draft could not be saved. No stock was changed.'});}
  finally{conn.release();}
});

router.put('/receipts/:id',async(req,res)=>{
  const {supplier,reference='',date,payment_method='',notes=''}=req.body||{};
  if(typeof supplier!=='string'||!supplier.trim()||supplier.length>180||typeof reference!=='string'||reference.length>120||typeof payment_method!=='string'||payment_method.length>40||!dateOK(date)||typeof notes!=='string'||notes.length>2000)return res.status(400).json({error:'Check the supplier, receipt number, date and notes.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[receipt]]=await conn.query('SELECT * FROM inventory_receipts WHERE id=? FOR UPDATE',[req.params.id]);
    if(!receipt){await conn.rollback();return res.status(404).json({error:'Receipt not found.'});}
    if(receipt.status==='posted'&&req.user.role!=='admin'){await conn.rollback();return res.status(403).json({error:'An administrator must edit the details of a posted receipt.'});}
    const supplierKey=normalizedName(supplier);
    if(!supplierKey){await conn.rollback();return res.status(400).json({error:'Enter a supplier name with letters or numbers.'});}
    if(reference.trim()){
      const [[duplicate]]=await conn.query("SELECT id FROM inventory_receipts WHERE supplier_name=? AND receipt_number=? AND status='posted' AND id<>? LIMIT 1 FOR UPDATE",[supplier.trim(),reference.trim(),receipt.id]);
      if(duplicate){await conn.rollback();return res.status(409).json({error:'Another posted receipt already uses this supplier and receipt number.'});}
    }
    await conn.query('INSERT IGNORE INTO inventory_suppliers (name,normalized_name,created_by) VALUES (?,?,?)',[supplier.trim(),supplierKey,req.user.id]);
    const [[supplierRow]]=await conn.query('SELECT id FROM inventory_suppliers WHERE normalized_name=?',[supplierKey]);
    const previous={supplier:receipt.supplier_name,reference:receipt.receipt_number,date:String(receipt.purchase_date).slice(0,10),payment_method:receipt.payment_method,notes:receipt.notes};
    const next={supplier:supplier.trim(),reference:reference.trim()||null,date,payment_method:payment_method||null,notes:notes||null};
    const title=(next.supplier+' · '+(next.reference||next.date)).slice(0,120);
    await conn.query('UPDATE inventory_receipts SET supplier_id=?,supplier_name=?,receipt_number=?,receipt_title=?,purchase_date=?,payment_method=?,notes=?,edited_count=edited_count+1,last_edited_by=?,last_edited_at=NOW() WHERE id=?',[supplierRow.id,next.supplier,next.reference,title,next.date,next.payment_method,next.notes,req.user.id,receipt.id]);
    await writeAudit(conn,req,'RECEIPT_EDITED',{receipt_id:receipt.id,field_changed:'header',old_value:previous,new_value:next});
    await conn.commit();
    res.json({success:true});
  }catch(err){await conn.rollback();console.error('[Receipt edit]',err.code,err.message);res.status(503).json({error:'Receipt details could not be updated.'});}
  finally{conn.release();}
});

router.delete('/receipts/:id',async(req,res)=>{
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[receipt]]=await conn.query('SELECT id,supplier_name,receipt_number,status,total FROM inventory_receipts WHERE id=? FOR UPDATE',[req.params.id]);
    if(!receipt){await conn.rollback();return res.status(404).json({error:'Receipt not found.'});}
    if(receipt.status!=='draft'){await conn.rollback();return res.status(409).json({error:'Only an unposted draft can be discarded. Posted purchases remain in the stock and purchase history.'});}
    await conn.query("UPDATE inventory_receipts SET status='cancelled' WHERE id=?",[receipt.id]);
    await writeAudit(conn,req,'RECEIPT_DRAFT_DISCARDED',{receipt_id:receipt.id,field_changed:'status',old_value:'draft',new_value:'cancelled',receipt:{supplier:receipt.supplier_name,reference:receipt.receipt_number,total:Number(receipt.total||0)}});
    await conn.commit();res.json({success:true});
  }catch(err){await conn.rollback();console.error('[Discard receipt draft]',err.code,err.message);res.status(503).json({error:'Draft could not be discarded.'});}
  finally{conn.release();}
});

router.put('/receipt-lines/:id',async(req,res)=>{
  const {quantity,unit,total}=req.body||{};
  if(!safePositive(quantity)||typeof unit!=='string'||!unit.trim()||unit.length>50||!safePositive(total))return res.status(400).json({error:'Enter a positive amount, unit and line total.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[line]]=await conn.query('SELECT l.*,r.id parent_receipt_id,r.supplier_id,r.location_id FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id WHERE l.id=? FOR UPDATE',[req.params.id]);
    if(!line){await conn.rollback();return res.status(404).json({error:'Receipt line not found.'});}
    if(line.is_posted&&req.user.role!=='admin'){await conn.rollback();return res.status(403).json({error:'An administrator must edit a receipt line that has already been posted to stock.'});}
    const old={quantity:Number(line.extracted_quantity),unit:line.extracted_unit,total:Number(line.line_total)};
    let factor=Number(line.conversion_factor||1);
    if(line.matched_item_id&&String(unit).trim().toLocaleLowerCase()!==String(line.extracted_unit||'').trim().toLocaleLowerCase()){
      const [[item]]=await conn.query(`SELECT unit,base_unit,default_purchase_unit,conversion_factor FROM \`${line.source_table}\` WHERE id=? FOR UPDATE`,[line.matched_item_id]);
      const [[alias]]=await conn.query('SELECT purchase_unit,conversion_factor FROM item_supplier_aliases WHERE supplier_scope IN (0,?) AND normalized_name=? AND department=? AND target_source_table=? AND target_item_id=? ORDER BY supplier_scope DESC LIMIT 1',[line.supplier_id||0,normalizedName(line.raw_receipt_name||line.extracted_name),displayDepartment(line.source_table),line.source_table,line.matched_item_id]);
      const resolved=resolvePurchaseConversion({purchaseUnit:unit,baseUnit:item?.base_unit||item?.unit,defaultPurchaseUnit:item?.default_purchase_unit,conversionFactor:item?.conversion_factor||1,alias});
      if(resolved==null){await conn.rollback();return res.status(400).json({error:`The purchase unit “${unit}” has no saved conversion for this matched item. Match it again and set the conversion first.`});}
      factor=resolved;
    }
    const baseQty=line.matched_item_id?convertPurchaseToStock(quantity,factor):null;
    const unitPrice=line.matched_item_id?unitCostPerBaseUnit(total,baseQty):Number(total)/Number(quantity);
    let keepsStock=false;
    if(line.is_posted&&line.matched_item_id){const [[item]]=await conn.query(`SELECT item_type FROM \`${line.source_table}\` WHERE id=? FOR UPDATE`,[line.matched_item_id]);keepsStock=item?.item_type!=='purchase_only';if(keepsStock)await adjustStock(conn,req,line.source_table,line.matched_item_id,Number(line.converted_stock_quantity||line.accepted_quantity||0),-1,`Receipt ${line.receipt_id} line edit`,line.location_id);}
    if(line.is_posted&&line.matched_item_id&&keepsStock)await adjustStock(conn,req,line.source_table,line.matched_item_id,baseQty,1,`Receipt ${line.receipt_id} line edit`,line.location_id);
    if(line.is_posted&&line.matched_item_id)await conn.query(`UPDATE \`${line.source_table}\` SET unit_price=? WHERE id=?`,[unitPrice,line.matched_item_id]);
    await conn.query('UPDATE inventory_receipt_lines SET extracted_quantity=?,extracted_unit=?,line_total=?,unit_price=?,accepted_quantity=?,conversion_factor=?,converted_stock_quantity=?,edited_count=edited_count+1,last_edited_by=?,last_edited_at=NOW() WHERE id=?',[Number(quantity),unit.trim(),Number(total),unitPrice,baseQty,factor,baseQty,req.user.id,line.id]);
    const [[sum]]=await conn.query('SELECT COALESCE(SUM(line_total),0) total FROM inventory_receipt_lines WHERE receipt_id=?',[line.receipt_id]);
    await conn.query('UPDATE inventory_receipts SET total=? WHERE id=?',[sum.total,line.receipt_id]);
    await writeAudit(conn,req,'RECEIPT_LINE_EDITED',{receipt_id:line.receipt_id,line_id:line.id,field_changed:'quantity,unit,line_total',old_value:old,new_value:{quantity:Number(quantity),unit:unit.trim(),total:Number(total)}});
    await conn.commit();res.json({success:true,receipt_total:Number(sum.total)});
  }catch(err){await conn.rollback();console.error('[Receipt line edit]',err.code,err.message);res.status(err.message?.startsWith('Not enough recorded stock')?409:503).json({error:err.message||'Receipt line could not be edited.'});}
  finally{conn.release();}
});

router.patch('/receipt-lines/:id/match',async(req,res)=>{
  const {source_table,item_id,department,remember_alias=true,exclude=false,unlink=false,purchase_unit,conversion_factor}=req.body||{};
  if(!exclude&&!unlink&&(!Object.hasOwn(tables,source_table)||!Number.isSafeInteger(Number(item_id))||Number(item_id)<1||!isDepartmentItemAllowed(department||displayDepartment(source_table),source_table)))return res.status(400).json({error:'Select an item from the chosen receipt line department.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[line]]=await conn.query('SELECT l.*,r.supplier_id,r.location_id FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id WHERE l.id=? FOR UPDATE',[req.params.id]);
    if(!line){await conn.rollback();return res.status(404).json({error:'Receipt line not found.'});}
    if(line.is_posted&&req.user.role!=='admin'){await conn.rollback();return res.status(403).json({error:'An administrator must change a receipt match that has already been posted to stock.'});}
    let item=null;
    if(!exclude&&!unlink){const [[found]]=await conn.query(`SELECT id,name,unit,base_unit,default_purchase_unit,conversion_factor,item_type FROM \`${source_table}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0`,[item_id]);item=found||null;if(!item){await conn.rollback();return res.status(404).json({error:'Selected inventory item not found.'});}}
    const old={source_table:line.source_table,item_id:line.matched_item_id,status:line.match_status,quantity:line.converted_stock_quantity};
    if(line.is_posted&&line.source_table&&line.matched_item_id){const [[oldItem]]=await conn.query(`SELECT item_type FROM \`${line.source_table}\` WHERE id=? FOR UPDATE`,[line.matched_item_id]);if(oldItem?.item_type!=='purchase_only')await adjustStock(conn,req,line.source_table,line.matched_item_id,Number(line.converted_stock_quantity||line.accepted_quantity||0),-1,`Receipt ${line.receipt_id} match correction`,line.location_id);}
    let nextStatus=exclude?'EXCLUDED':'UNLISTED',factor=1,baseQty=null,unitPrice=null;
    if(item){
      const unit=String(purchase_unit||line.extracted_unit||item.default_purchase_unit||item.unit).trim();
      if(unit.length>50){await conn.rollback();return res.status(400).json({error:'Purchase unit is too long.'});}
      const explicitFactor=conversion_factor==null?null:Number(conversion_factor);
      if(explicitFactor!=null&&(!Number.isFinite(explicitFactor)||explicitFactor<=0||explicitFactor>=1e9)){await conn.rollback();return res.status(400).json({error:'Enter a positive number of base units per purchase unit.'});}
      if(explicitFactor!=null)factor=explicitFactor;
      else {
        const [[alias]]=await conn.query('SELECT purchase_unit,conversion_factor FROM item_supplier_aliases WHERE supplier_scope IN (0,?) AND normalized_name=? AND department=? AND target_source_table=? AND target_item_id=? ORDER BY supplier_scope DESC LIMIT 1',[line.supplier_id||0,normalizedName(line.raw_receipt_name||line.extracted_name),displayDepartment(source_table),source_table,item.id]);
        factor=resolvePurchaseConversion({purchaseUnit:unit,baseUnit:item.base_unit||item.unit,defaultPurchaseUnit:item.default_purchase_unit,conversionFactor:item.conversion_factor||1,alias});
      }
      if(factor==null){await conn.rollback();return res.status(400).json({error:`Enter the correct base-unit conversion for “${unit}” before linking this receipt line.`});}
      baseQty=convertPurchaseToStock(line.extracted_quantity,factor);unitPrice=unitCostPerBaseUnit(line.line_total,baseQty);nextStatus='MATCHED';
      if(line.is_posted&&item.item_type!=='purchase_only')await adjustStock(conn,req,source_table,item.id,baseQty,1,`Receipt ${line.receipt_id} match correction`,line.location_id);
      if(line.is_posted)await conn.query(`UPDATE \`${source_table}\` SET unit_price=? WHERE id=?`,[unitPrice,item.id]);
      if(remember_alias)await saveAlias(conn,{supplierId:line.supplier_id,rawName:line.raw_receipt_name||line.extracted_name,sourceTable,itemId:item.id,userId:req.user.id,purchaseUnit:unit,conversionFactor:factor});
    }
    await conn.query(`UPDATE inventory_receipt_lines SET source_table=?,inventory_item_id=?,matched_item_id=?,matched_department=?,suggested_department=COALESCE(?,suggested_department),match_status=?,accepted_quantity=?,accepted_unit=?,conversion_factor=?,converted_stock_quantity=?,unit_price=?,is_excluded=?,edited_count=edited_count+1,last_edited_by=?,last_edited_at=NOW(),is_posted=? WHERE id=?`,
      [item?source_table:null,item?item.id:null,item?item.id:null,item?displayDepartment(source_table):null,item?displayDepartment(source_table):department||line.suggested_department||null,nextStatus,baseQty,item?(item.base_unit||item.unit):null,factor,baseQty,unitPrice,exclude?1:0,req.user.id,item&&line.is_posted?1:0,line.id]);
    if(!item&&line.is_posted)await conn.query("UPDATE inventory_receipts SET status='draft',posted_by=NULL,posted_at=NULL WHERE id=?",[line.receipt_id]);
    await writeAudit(conn,req,'RECEIPT_LINE_MATCH_EDITED',{receipt_id:line.receipt_id,line_id:line.id,field_changed:'inventory_match',old_value:old,new_value:{source_table:item?source_table:null,item_id:item?.id||null,status:nextStatus,quantity:baseQty}});
    await conn.commit();res.json({success:true,match_status:nextStatus});
  }catch(err){await conn.rollback();console.error('[Receipt line match]',err.code,err.message);res.status(err.message?.startsWith('Not enough recorded stock')?409:503).json({error:err.message||'Receipt line could not be matched.'});}
  finally{conn.release();}
});

router.post('/unlisted/:lineId/register',requireAdmin,async(req,res)=>{
  const {department,name,category='',base_unit='',purchase_unit='',conversion_factor=1,remember_alias=true}=req.body||{};
  if(!Object.hasOwn(departments,department)||typeof name!=='string'||!name.trim()||name.length>180||typeof category!=='string'||category.length>100||
    typeof base_unit!=='string'||!base_unit.trim()||base_unit.trim().length>30||typeof purchase_unit!=='string'||purchase_unit.length>50||!safePositive(conversion_factor))return res.status(400).json({error:'Enter a department, item name, base stock unit and positive purchase conversion.'});
  const source=departments[department];
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[line]]=await conn.query('SELECT l.*,r.supplier_id,r.location_id FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id WHERE l.id=? FOR UPDATE',[req.params.lineId]);
    if(!line){await conn.rollback();return res.status(404).json({error:'Unlisted receipt line not found.'});}
    if(line.match_status==='MATCHED'||line.is_posted){await conn.rollback();return res.status(409).json({error:'This receipt line is already matched or posted. Use Change match in Item Matching instead.'});}
    const factor=Number(conversion_factor),purchaseQty=Number(line.extracted_quantity),baseQty=convertPurchaseToStock(purchaseQty,factor),unitPriceBase=unitCostPerBaseUnit(line.line_total,baseQty);
    if(!(baseQty>0)||unitPriceBase==null){await conn.rollback();return res.status(400).json({error:'Check the purchase quantity and conversion factor.'});}
    const unit=String(base_unit).trim(),purchaseUnit=String(purchase_unit||line.extracted_unit||unit).trim();
    const [existingItems]=await conn.query(`SELECT id,name FROM \`${source}\` WHERE is_active=1 AND COALESCE(is_folder,0)=0`);
    const duplicate=existingItems.find(row=>normalizedName(row.name)===normalizedName(name));
    if(duplicate){await conn.rollback();return res.status(409).json({error:`“${duplicate.name}” already exists in ${department}. Link the receipt line to that item instead.`});}
    let result;
    if(source==='kitchen_items') [result]=await conn.query('INSERT INTO kitchen_items (name,category,quantity,opened_quantity_remaining,unit,reorder_level,notes,is_folder,parent_id,classification,unit_price,storage_area,kg_on_hand,base_unit,default_purchase_unit,conversion_factor) VALUES (?,?,0,NULL,?,0,NULL,0,NULL,NULL,?,NULL,NULL,?,?,?)',[name.trim(),category||'Consumables',unit,unitPriceBase,unit,purchaseUnit,factor]);
    else if(source==='spa_items') [result]=await conn.query('INSERT INTO spa_items (name,section,quantity,opened_quantity_remaining,unit,reorder_level,condition_status,notes,is_folder,parent_id,classification,unit_price,kg_on_hand,base_unit,default_purchase_unit,conversion_factor) VALUES (?,?,0,NULL,?,0,\'ok\',NULL,0,NULL,NULL,?,NULL,?,?,?)',[name.trim(),category||'General',unit,unitPriceBase,unit,purchaseUnit,factor]);
    else if(source==='gym_inventory') [result]=await conn.query('INSERT INTO gym_inventory (name,quantity,opened_quantity_remaining,unit,reorder_level,status,notes,is_folder,parent_id,classification,unit_price,kg_on_hand,base_unit,default_purchase_unit,conversion_factor) VALUES (?,0,NULL,?,0,\'ok\',NULL,0,NULL,NULL,?,NULL,?,?,?)',[name.trim(),unit,unitPriceBase,unit,purchaseUnit,factor]);
    else if(source==='general_supplies') [result]=await conn.query('INSERT INTO general_supplies (name,quantity,opened_quantity_remaining,unit,reorder_level,category,notes,is_folder,parent_id,classification,unit_price,kg_on_hand,base_unit,default_purchase_unit,conversion_factor) VALUES (?,0,NULL,?,0,?,NULL,0,NULL,NULL,?,NULL,?,?,?)',[name.trim(),unit,category||'General',unitPriceBase,unit,purchaseUnit,factor]);
    else [result]=await conn.query(`INSERT INTO \`${source}\` (name,category,quantity,opened_quantity_remaining,unit,reorder_level,notes,is_folder,parent_id,classification,unit_price,kg_on_hand,base_unit,default_purchase_unit,conversion_factor) VALUES (?,?,0,NULL,?,0,NULL,0,NULL,NULL,?,NULL,?,?,?)`,[name.trim(),category||(source==='shop_items'?'Office Supplies':'General'),unit,unitPriceBase,unit,purchaseUnit,factor]);
    const itemId=result.insertId;
    await conn.query(`UPDATE inventory_receipt_lines SET source_table=?,inventory_item_id=?,matched_item_id=?,matched_department=?,suggested_department=?,match_status='MATCHED',accepted_quantity=?,accepted_unit=?,conversion_factor=?,converted_stock_quantity=?,unit_price=? WHERE id=?`,[source,itemId,itemId,department,department,baseQty,unit,factor,baseQty,unitPriceBase,line.id]);
    if(remember_alias)await saveAlias(conn,{supplierId:line.supplier_id,rawName:line.raw_receipt_name||line.extracted_name,sourceTable:source,itemId,userId:req.user.id,purchaseUnit,conversionFactor:factor});
    const updatedLine={...line,source_table:source,matched_item_id:itemId,match_status:'MATCHED',extracted_quantity:purchaseQty,line_total:line.line_total,conversion_factor:factor,converted_stock_quantity:baseQty};
    await postReceiptLine(conn,req,{...updatedLine,location_id:line.location_id},line.location_id);
    const [[remaining]]=await conn.query("SELECT COUNT(*) count FROM inventory_receipt_lines WHERE receipt_id=? AND match_status NOT IN ('MATCHED','EXCLUDED') OR receipt_id=? AND is_posted=0 AND match_status='MATCHED'",[line.receipt_id,line.receipt_id]);
    if(Number(remaining.count)===0)await conn.query("UPDATE inventory_receipts SET status='posted',posted_by=?,posted_at=NOW() WHERE id=?",[req.user.id,line.receipt_id]);
    await writeAudit(conn,req,'UNLISTED_ITEM_REGISTERED',{receipt_id:line.receipt_id,line_id:line.id,field_changed:'new_inventory_item',old_value:{status:'UNLISTED',raw_name:line.raw_receipt_name},new_value:{source_table:source,item_id:itemId,name:name.trim(),base_unit:unit,purchase_unit:purchaseUnit,conversion_factor:factor,stock_quantity:baseQty}});
    await conn.commit();res.status(201).json({success:true,item:{id:itemId,name:name.trim(),source_table:source,department,unit,quantity:baseQty},receipt_posted:Number(remaining.count)===0});
  }catch(err){await conn.rollback();console.error('[Register unlisted item]',err.code,err.message);res.status(503).json({error:'The item was not registered and no stock was changed. Check the backend log.'});}
  finally{conn.release();}
});

router.post('/receipts/:id/post',requireAdmin,async(req,res)=>{
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[receipt]]=await conn.query('SELECT id,status,purchase_date,location_id FROM inventory_receipts WHERE id=? FOR UPDATE',[req.params.id]);
    if(!receipt){await conn.rollback();return res.status(404).json({error:'Receipt not found.'});}
    if(receipt.status==='posted'){await conn.rollback();return res.json({success:true,already_posted:true});}
    const [lines]=await conn.query('SELECT * FROM inventory_receipt_lines WHERE receipt_id=? ORDER BY id FOR UPDATE',[receipt.id]);
    if(!lines.length||lines.some(line=>line.match_status!=='MATCHED'&&line.match_status!=='EXCLUDED')){await conn.rollback();return res.status(409).json({error:'Match or exclude every receipt line before posting.'});}
    const spikes=[];
    for(const line of lines.filter(row=>row.match_status==='MATCHED'&&!row.is_posted)){
      const [[item]]=await conn.query(`SELECT unit_price FROM \`${line.source_table}\` WHERE id=?`,[line.matched_item_id]);
      const [history]=await conn.query(`SELECT l.unit_price FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id
        WHERE l.source_table=? AND l.inventory_item_id=? AND r.status='posted' AND r.id<>? AND r.purchase_date>=DATE_SUB(?,INTERVAL 30 DAY) AND r.purchase_date<=? AND l.unit_price>0`,
        [line.source_table,line.matched_item_id,receipt.id,receipt.purchase_date,receipt.purchase_date]);
      const average=history.length?history.reduce((sum,row)=>sum+Number(row.unit_price),0)/history.length:Number(item?.unit_price||0);
      const price=Number(line.unit_price||0),variance=priceVariancePercent(price,average);
      if(average>0&&price>average*1.1)spikes.push({name:line.extracted_name,previous:average,price,variance_pct:variance});
    }
    if(spikes.length&&!req.body?.confirm_spikes){await conn.rollback();return res.status(409).json({error:'Some unit prices are more than 10% above the recent average. Review and confirm before posting.',spikes});}
    for(const line of lines)await postReceiptLine(conn,req,line,receipt.location_id||await getCentralLocationId(conn));
    await conn.query("UPDATE inventory_receipts SET status='posted',posted_by=?,posted_at=NOW() WHERE id=?",[req.user.id,receipt.id]);
    await writeAudit(conn,req,'RECEIPT_POSTED',{receipt_id:receipt.id,field_changed:'status',old_value:'draft',new_value:'posted'});
    await conn.commit();res.json({success:true,receipt_id:receipt.id,posted_lines:lines.filter(line=>line.match_status==='MATCHED').length});
  }catch(err){await conn.rollback();console.error('[Post receipt]',err.code,err.message);res.status(409).json({error:err.message||'Receipt could not be posted. No stock changes were committed.'});}
  finally{conn.release();}
});

module.exports=router;
