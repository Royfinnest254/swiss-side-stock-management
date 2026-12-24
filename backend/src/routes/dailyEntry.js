const router = require('express').Router();
const pool = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
router.use(requireAuth, requireAdmin);
const tables = {
  kitchen_items:'kitchen_transactions', spa_items:'spa_transactions', shop_items:'shop_transactions',
  gym_inventory:'gym_transactions', supplies_items:'supplies_transactions',
  laundry_items:'laundry_transactions', general_supplies:null
};
const positive = x => x !== '' && x != null && Number.isFinite(Number(x)) && Number(x)>0 && Number(x)<1e9;
const dateOK = x => typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
const departments = {
  Kitchen:'kitchen_items', Spa:'spa_items', Shop:'shop_items', Gym:'gym_inventory',
  Supplies:'supplies_items', Laundry:'laundry_items', 'General Supplies':'general_supplies'
};
router.post('/master-items',async(req,res)=>{
  const {items}=req.body||{};
  const nonnegative=n=>n!==''&&n!=null&&Number.isFinite(Number(n))&&Number(n)>=0&&Number(n)<1e9;
  if(!Array.isArray(items)||!items.length||items.length>500||items.some(i=>!i||!Object.hasOwn(departments,i.department)||
    typeof i.name!=='string'||!i.name.trim()||i.name.trim().length>180||
    typeof i.unit!=='string'||!i.unit.trim()||i.unit.length>30||
    ![i.stock,i.price,i.minimum,i.target].every(nonnegative)||
    (Number(i.minimum)>0&&Number(i.target)<=Number(i.minimum))||
    typeof i.area!=='string'||i.area.length>100))return res.status(400).json({error:'Check item names, units, quantities, prices and targets.'});
  const keys=items.map(i=>i.department+':'+i.name.trim().toLowerCase());
  if(new Set(keys).size!==keys.length)return res.status(400).json({error:'Duplicate names in the same department.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    for(const i of [...items].sort((a,b)=>(a.department+':'+a.name).localeCompare(b.department+':'+b.name))){
      const table=departments[i.department];
      const [[existing]]=await conn.query('SELECT id FROM `'+table+'` WHERE LOWER(TRIM(name))=LOWER(TRIM(?)) AND is_active=1 LIMIT 1 FOR UPDATE',[i.name]);
      if(existing){await conn.rollback();return res.status(409).json({error:'An active item already exists: '+i.department+' · '+i.name});}
      const category=table==='spa_items'?'section':table==='gym_inventory'?null:'category';
      const columns=['name','quantity','unit','unit_price','reorder_level','reorder_target','auto_reorder_enabled','item_type','is_folder','is_active'];
      const values=[i.name.trim(),Number(i.stock),i.unit.trim(),Number(i.price),Number(i.minimum),Number(i.target),Number(i.minimum)>0?1:0,'stocked',0,1];
      if(category){columns.push(category);values.push(table==='spa_items'?'products':'consumables');}
      if(table==='kitchen_items'){columns.push('storage_area');values.push(i.area.trim()||null);}
      const [created]=await conn.query('INSERT INTO `'+table+'` ('+columns.join(',')+') VALUES ('+values.map(()=>'?').join(',')+')',values);
      if(Number(i.stock)>0){
        const staff=req.user.display_name||req.user.email;
        if(table==='general_supplies'){
          await conn.query('INSERT INTO transactions (item_id,item_source,item_name,type,quantity,unit,person,notes,staff_member_name,recorded_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
            [created.insertId,table,i.name.trim(),'RESTOCK',i.stock,i.unit,staff,'Opening balance',staff,req.user.id]);
        }else{
          await conn.query('INSERT INTO `'+tables[table]+'` (item_id,action,quantity,unit,transaction_date,reason,action_by,staff_member_name) VALUES (?,?,?, ?,CURDATE(),?,?,?)',
            [created.insertId,'added',i.stock,i.unit,'Opening balance',req.user.id,staff]);
        }
      }
    }
    await conn.commit();res.status(201).json({created:items.length});
  }catch(err){await conn.rollback();console.error('[Master items]',err.message);res.status(503).json({error:'Import failed. No items were saved. Check the backend log.'});}
  finally{conn.release();}
});
router.post('/purchases', async (req,res) => {
  const {supplier,reference='',date,lines,confirmSpikes=false,printedTotal=null} = req.body || {};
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
    if(reference.trim()){
      const [[duplicate]]=await conn.query('SELECT id FROM inventory_receipts WHERE supplier_name=? AND receipt_number=? AND status=\'posted\' LIMIT 1 FOR UPDATE',[supplier.trim(),reference.trim()]);
      if(duplicate){await conn.rollback();return res.status(409).json({error:'A posted receipt already uses this supplier and reference.'});}
    }
    const prepared=[];
    for(const l of [...lines].sort((a,b)=>(a.source_table+':'+a.id).localeCompare(b.source_table+':'+b.id))){
      const [[item]]=await conn.query('SELECT id,name,unit,unit_price,item_type FROM `'+l.source_table+'` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0 FOR UPDATE',[l.id]);
      if(!item||(l.source_table!=='kitchen_items'&&item.item_type==='purchase_only')){await conn.rollback();return res.status(400).json({error:'An item is inactive or does not track stock.'});}
      const qty=Number(l.packs)*Number(l.size), price=Number(l.total)/qty;
      if(!Number.isFinite(qty)||qty>=1e9||price>=1e9){await conn.rollback();return res.status(400).json({error:'Quantity or price is too large.'});}
      const [history]=await conn.query("SELECT l.unit_price FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id WHERE l.source_table=? AND l.inventory_item_id=? AND r.status='posted' AND l.unit_price>0 ORDER BY r.purchase_date DESC,r.id DESC LIMIT 3",[l.source_table,l.id]);
      const average=history.length?history.reduce((s,h)=>s+Number(h.unit_price),0)/history.length:Number(item.unit_price||0);
      prepared.push({...l,item,qty,price,average,spike:average>0&&Math.abs(price-average)/average>0.4});
    }
    const spikes=prepared.filter(l=>l.spike).map(l=>({name:l.item.name,previous:l.average,price:l.price}));
    if(spikes.length&&!confirmSpikes){await conn.rollback();return res.status(409).json({error:'Confirm the unusual unit prices before posting.',spikes});}
    const [receipt]=await conn.query("INSERT INTO inventory_receipts (supplier_name,receipt_number,receipt_title,folder_name,purchase_date,currency,total,status,created_by,posted_by,posted_at) VALUES (?,?,?,'Manual purchases',?,'KES',?,'posted',?,?,NOW())",
      [supplier.trim(),reference.trim()||null,(supplier.trim()+' · '+(reference.trim()||date)).slice(0,120),date,total,req.user.id,req.user.id]);
    const staff=req.user.display_name||req.user.email;
    for(const l of prepared){
      await conn.query('INSERT INTO inventory_receipt_lines (receipt_id,extracted_name,extracted_quantity,extracted_unit,unit_price,line_total,source_table,inventory_item_id,accepted_quantity,accepted_unit) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [receipt.insertId,l.item.name,l.packs,String(l.size)+' '+l.item.unit+' per pack',l.price,l.total,l.source_table,l.id,l.qty,l.item.unit]);
      const [hist]=await conn.query("SELECT l.unit_price FROM inventory_receipt_lines l JOIN inventory_receipts r ON r.id=l.receipt_id WHERE l.source_table=? AND l.inventory_item_id=? AND r.status='posted' AND l.unit_price>0 ORDER BY r.purchase_date DESC,r.id DESC LIMIT 3",[l.source_table,l.id]);
      const average=hist.reduce((s,h)=>s+Number(h.unit_price),0)/hist.length;
      await conn.query('UPDATE `'+l.source_table+'` SET quantity=quantity+?,last_restocked_at=NOW(),unit_price=? WHERE id=?',[l.qty,average,l.id]);
      const reason='Receipt '+(reference||receipt.insertId);
      if(l.source_table==='general_supplies'){
        await conn.query('INSERT INTO transactions (item_id,item_source,item_name,type,quantity,unit,person,notes,staff_member_name,recorded_by_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
          [l.id,l.source_table,l.item.name,'RESTOCK',l.qty,l.item.unit,supplier,reason,staff,req.user.id]);
      } else {
        await conn.query('INSERT INTO `'+tables[l.source_table]+'` (item_id,action,quantity,unit,transaction_date,reason,action_by,unit_price_paid,staff_member_name) VALUES (?,\'restock\',?,?,?,?,?,?,?)',
          [l.id,l.qty,l.item.unit,date,reason,req.user.id,l.price,staff]);
      }
    }
    await conn.commit();res.status(201).json({id:receipt.insertId,total});
  }catch(err){await conn.rollback();console.error('[Manual purchase]',err.message);res.status(503).json({error:'Purchase could not be saved. No stock changes were committed. Check the backend log and receipt tables.'});}
  finally{conn.release();}
});
module.exports=router;
