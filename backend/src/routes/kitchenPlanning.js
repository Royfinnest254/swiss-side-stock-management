const router = require('express').Router();
const pool = require('../db');
const { createHash } = require('crypto');
const PDFDocument = require('pdfkit');
const { requireAuth, requireStaff } = require('../middleware/auth');
router.use(requireAuth, requireStaff);

const sources = {
  kitchen_items:'Kitchen', spa_items:'Spa', shop_items:'Shop', gym_inventory:'Gym',
  supplies_items:'Supplies', laundry_items:'Laundry', general_supplies:'General Supplies'
};
const meals = ['Breakfast','Lunch','Dinner'];
const finite = n => n !== '' && n !== null && Number.isFinite(Number(n)) && Number(n) >= 0;
const parse = s => { try { return JSON.parse(s); } catch { return null; } };
const fail = (res, err) => {
  console.error('[Kitchen planning]', err.code || '', err.message);
  return res.status(503).json({error:'Kitchen planning could not load or save. Check the manual kitchen planning schema and backend log.'});
};
const empty = () => ({menus:{},recipes:{}});
function validDocument(d) {
  if (!d || typeof d.menus !== 'object' || !d.menus || typeof d.recipes !== 'object' || !d.recipes) return false;
  if (Object.keys(d.menus).length > 200 || Object.keys(d.recipes).length > 3000) return false;
  for (const [name,menu] of Object.entries(d.menus)) {
    if (!name.trim() || name.length > 120 || !menu) return false;
    for (const meal of meals) {
      if (!Array.isArray(menu[meal]) || menu[meal].length !== 7 ||
        menu[meal].some(day=>!Array.isArray(day) || day.length>50 || day.some(dish=>typeof dish!=='string'||dish.length>180))) return false;
    }
  }
  return Object.entries(d.recipes).every(([name,r])=>name.length>0 && name.length<=180 && r && finite(r.yield) && Number(r.yield)>0 &&
    typeof r.approved==='boolean' && Array.isArray(r.lines) && r.lines.length<=200 &&
    r.lines.every(l=>Number.isSafeInteger(Number(l.item)) && Number(l.item)>0 && finite(l.qty)) &&
    (!r.approved || (r.lines.length>0 && r.lines.every(l=>Number(l.qty)>0))));
}
router.get('/workspace', async (_req,res)=>{
  try {
    const [[row]]=await pool.query('SELECT document, version FROM kitchen_planning_workspace WHERE id=1');
    return res.json({document:row ? parse(row.document) : empty(),version:Number(row?.version || 0)});
  } catch(err){return fail(res,err);}
});
router.get('/menu-pdf',async(req,res)=>{
  try{
    const [[w]]=await pool.query('SELECT document FROM kitchen_planning_workspace WHERE id=1');
    const doc=w&&parse(w.document),name=String(req.query.name||'');
    if(!doc||!Object.hasOwn(doc.menus,name))return res.status(404).json({error:'Save the menu first.'});
    const pdf=new PDFDocument({margin:45,size:'A4'});
    res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','attachment; filename="Swiss_Side_Menu.pdf"');pdf.pipe(res);
    pdf.fontSize(18).text(name).moveDown();
    for(let day=0;day<7;day++){
      pdf.fontSize(14).text(['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][day]);
      for(const meal of meals)pdf.fontSize(10).text(meal+': '+doc.menus[name][meal][day].filter(Boolean).join(', '));
      pdf.moveDown();
    }
    pdf.end();
  }catch(err){if(!res.headersSent)return fail(res,err);res.end();}
});
router.get('/count-pdf',async(req,res)=>{
  try{
    const department=String(req.query.department||'All departments');
    if(department!=='All departments'&&!Object.values(sources).includes(department))return res.status(400).json({error:'Unknown department.'});
    const items=[];
    for(const [table,dept] of Object.entries(sources)) {
      if(department!=='All departments'&&department!==dept)continue;
      const [rows]=await pool.query(`SELECT name,unit,quantity FROM \`${table}\` WHERE is_active=1 AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')='stocked' ORDER BY name`);
      items.push(...rows.map(r=>({...r,department:dept})));
    }
    const pdf=new PDFDocument({margin:45,size:'A4'});
    res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','attachment; filename="Swiss_Side_Count_Sheet.pdf"');pdf.pipe(res);
    pdf.fontSize(18).text('Physical stock count').moveDown();
    let dept='';
    for(const i of items){
      if(dept!==i.department){dept=i.department;pdf.moveDown(0.5).fontSize(14).text(dept);}
      pdf.fontSize(10).text(i.name+' ('+i.unit+')  |  Recorded: '+i.quantity+'  |  Actual: ______________').moveDown(0.4);
    }
    pdf.end();
  }catch(err){if(!res.headersSent)return fail(res,err);res.end();}
});
router.put('/workspace', async (req,res)=>{
  const {document,version}=req.body;
  if (!validDocument(document) || !Number.isSafeInteger(version) || version<0) return res.status(400).json({error:'Check the menu and recipe data.'});
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('INSERT IGNORE INTO kitchen_planning_workspace (id,document,version) VALUES (1,?,0)',[JSON.stringify(empty())]);
    const [result]=await conn.query('UPDATE kitchen_planning_workspace SET document=?, version=version+1, updated_by=? WHERE id=1 AND version=?',[JSON.stringify(document),req.user.id,version]);
    if (!result.affectedRows) {await conn.rollback();return res.status(409).json({error:'Another user changed the library. Reload before saving.'});}
    await conn.commit();res.json({version:version+1});
  } catch(err){await conn.rollback();return fail(res,err);} finally {conn.release();}
});
router.get('/inventory', async (_req,res)=>{
  try {
    const items=[];
    for (const [table,department] of Object.entries(sources)) {
      const [rows]=await pool.query(`SELECT id,name,unit,quantity,unit_price,reorder_level,reorder_target,auto_reorder_enabled FROM \`${table}\` WHERE is_active=1 AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')='stocked' ORDER BY name`);
      items.push(...rows.map(r=>({...r,source_table:table,department})));
    }
    res.json({items});
  } catch(err){return fail(res,err);}
});
const validDate = d => typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
async function calculate(conn,inputs) {
  if(inputs.departments && [...(inputs.extras||[]),...(inputs.requests||[])].some(i=>!inputs.departments.includes(sources[i.source_table])))
    throw Object.assign(Error('An item belongs to a department excluded from this budget.'),{status:400});
  const [[workspace]]=await conn.query('SELECT document,version FROM kitchen_planning_workspace WHERE id=1');
  const doc=workspace && parse(workspace.document);
  if (!doc || !Object.hasOwn(doc.menus,inputs.menu)) throw Object.assign(Error('Save and select a menu first.'),{status:400});
  if(doc.menuDates?.[inputs.menu] && doc.menuDates[inputs.menu]!==inputs.starts_on)
    throw Object.assign(Error('The selected menu belongs to a different week.'),{status:400});
  if (Number(workspace.version)!==Number(inputs.workspace_version)) throw Object.assign(Error('The menu library changed. Reload it before calculating.'),{status:409});
  const [items]=await conn.query("SELECT id,name,unit,quantity,unit_price FROM kitchen_items WHERE is_active=1 AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')='stocked'");
  const catalog=new Map(items.map(i=>[Number(i.id),i]));
  const demand=new Map(), missing=new Set(), unreviewed=[];
  for (const [mi,meal] of meals.entries()) for(let day=0;day<7;day++) {
    const covers=Number(inputs.covers?.[day]?.[mi] ?? inputs.guests[day])+Number(inputs.staff_meals||0);
    if (!covers) continue;
    for(const [index,dish] of doc.menus[inputs.menu][meal][day].entries()) {
      if (!dish.trim()) continue;
      const rateKey=`${meal}:${day}:${index}`;
      if (!Object.hasOwn(inputs.rates || {},rateKey)) unreviewed.push({day,meal,dish});
      const rate=inputs.rates?.[rateKey] ?? 100;
      const portions=Number(covers)*Number(rate)/100;
      if (!portions) continue;
      const recipe=Object.hasOwn(doc.recipes,dish) ? doc.recipes[dish] : null;
      if (!recipe?.approved || !(Number(recipe.yield)>0) || !recipe.lines.length) {missing.add(dish);continue;}
      for(const line of recipe.lines) {
        const item=catalog.get(Number(line.item));
        if (!item || !(Number(line.qty)>0)) {missing.add(dish);continue;}
        const qty=Number(line.qty)*portions/Number(recipe.yield)*(1+Number(inputs.buffer_percent||0)/100);
        const entry=demand.get(Number(item.id)) || {item,need:0,sources:[]};
        entry.need+=qty;entry.sources.push({day,meal,dish,qty});demand.set(Number(item.id),entry);
      }
    }
  }
  // Legacy incoming entries are no longer maintained by a planning screen.
  const incomingMap=new Map();
  const lines=[...demand.values()].map(({item,need,sources:breakdown})=>{
    const stock=Number(item.quantity || 0), incomingQty=incomingMap.get(Number(item.id)) || 0;
    const suggested=Math.max(0,need-stock-incomingQty);
    const buy=suggested;
    const price=item.unit_price == null ? null : Number(item.unit_price);
    return {id:Number(item.id),source_table:'kitchen_items',department:'Kitchen',name:item.name,unit:item.unit,stock,incoming:incomingQty,need,suggested,buy,price,cost:price===null?null:buy*price,sources:breakdown};
  });
  const used=new Set(lines.map(l=>l.source_table+':'+l.id));
  for(const extra of inputs.extras || []) {
    const key=extra.source_table+':'+extra.id;
    if(used.has(key)) throw Object.assign(Error('An extra item duplicates a planned item.'),{status:400});
    used.add(key);
    const [[item]]=await conn.query(`SELECT id,name,unit,quantity,unit_price FROM \`${extra.source_table}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')='stocked'`,[extra.id]);
    if(!item) throw Object.assign(Error('An extra item is no longer available.'),{status:400});
    const buy=Number(extra.qty),price=extra.price==null?item.unit_price==null?null:Number(item.unit_price):Number(extra.price);
    lines.push({id:Number(item.id),source_table:extra.source_table,department:sources[extra.source_table],name:item.name,unit:item.unit,
      stock:Number(item.quantity||0),incoming:0,need:buy,suggested:buy,buy,price,cost:price===null?null:buy*price,sources:[]});
  }
  for(const request of inputs.requests || []){
    const [[need]]=await conn.query("SELECT id FROM needs WHERE id=? AND is_active=1 AND status IN ('pending','approved')",[request.request_id]);
    if(!need)throw Object.assign(Error('A selected request is no longer available.'),{status:409});
    const [[item]]=await conn.query('SELECT id,name,unit,quantity,unit_price FROM \`'+request.source_table+'\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0',[request.id]);
    if(!item)throw Object.assign(Error('A request item is no longer available.'),{status:409});
    let line=lines.find(l=>l.source_table===request.source_table&&l.id===Number(request.id));
    if(!line){
      line={id:Number(item.id),source_table:request.source_table,department:sources[request.source_table],
        name:item.name,unit:item.unit,stock:Number(item.quantity||0),incoming:0,need:0,suggested:0,
        buy:0,price:item.unit_price==null?null:Number(item.unit_price),sources:[]};
      lines.push(line);
    }
    line.buy+=Number(request.qty);
    line.request_ids=[...(line.request_ids||[]),Number(request.request_id)];
    line.cost=line.price===null?null:line.buy*line.price;
  }
  for(const line of lines){
    const override=inputs.overrides?.[line.source_table+':'+line.id] ||
      (line.source_table==='kitchen_items'?inputs.overrides?.[line.id]:null) || {};
    if(override.qty!=null)line.buy=Number(override.qty);
    if(override.price!=null)line.price=Number(override.price);
    line.cost=line.price===null?null:line.buy*line.price;
  }
  const fingerprint=createHash('sha256').update(JSON.stringify({lines,missing:[...missing],unreviewed,version:Number(workspace.version)})).digest('hex');
  const menuCost=lines.filter(l=>l.source_table==='kitchen_items').reduce((s,l)=>s+l.need*Number(l.price||0),0);
  return {lines,missing:[...missing],unreviewed,menu_cost:menuCost,total:lines.reduce((s,l)=>s+(l.cost || 0),0),incomplete:!lines.length||missing.size>0||unreviewed.length>0||lines.some(l=>l.buy>0 && !(l.price>0)),workspace_version:Number(workspace.version),fingerprint,calculated_at:new Date().toISOString()};
}
function validInputs(i) {
  return i && typeof i.menu==='string' && validDate(i.starts_on) && validDate(i.ends_on) &&
    new Date(i.starts_on).getUTCDay()===1 && Number.isSafeInteger(Number(i.workspace_version)) &&
    Date.parse(i.ends_on)-Date.parse(i.starts_on)===6*86400000 &&
    Array.isArray(i.guests) && i.guests.length===7 && i.guests.every(n=>Number.isInteger(Number(n))&&n!==''&&Number(n)>=0&&Number(n)<=30) &&
    (i.staff_meals==null||(Number.isInteger(Number(i.staff_meals))&&Number(i.staff_meals)>=0&&Number(i.staff_meals)<=1000)) &&
    (i.buffer_percent==null||(finite(i.buffer_percent)&&Number(i.buffer_percent)<=100)) &&
    (i.departments==null||(Array.isArray(i.departments)&&i.departments.includes('Kitchen')&&i.departments.every(d=>Object.values(sources).includes(d)))) &&
    (!i.covers || (Array.isArray(i.covers)&&i.covers.length===7&&i.covers.every(d=>Array.isArray(d)&&d.length===3&&d.every(n=>finite(n)&&Number(n)<=10000)))) &&
    Object.values(i.rates || {}).every(n=>finite(n)&&Number(n)<=1000) &&
    (!i.extras || (Array.isArray(i.extras)&&i.extras.length<=500&&i.extras.every(e=>e && Object.hasOwn(sources,e.source_table) && Number.isSafeInteger(Number(e.id)) && Number(e.id)>0 && finite(e.qty) && (e.price==null||finite(e.price))))) &&
    (!i.requests || (Array.isArray(i.requests)&&i.requests.length<=200&&i.requests.every(r=>r&&Object.hasOwn(sources,r.source_table)&&Number.isSafeInteger(Number(r.id))&&Number(r.id)>0&&Number.isSafeInteger(Number(r.request_id))&&Number(r.request_id)>0&&finite(r.qty)&&Number(r.qty)>0)&&new Set(i.requests.map(r=>Number(r.request_id))).size===i.requests.length)) &&
    Object.values(i.overrides || {}).every(o=>o && (o.qty==null||finite(o.qty)) && (o.price==null||finite(o.price)));
}
router.post('/calculate', async (req,res)=>{
  if(!validInputs(req.body)) return res.status(400).json({error:'Check week dates and guest counts.'});
  try {res.json(await calculate(pool,req.body));} catch(err){if(err.status)return res.status(err.status).json({error:err.message});return fail(res,err);}
});
router.get('/plans', async (_req,res)=>{
  try {const [plans]=await pool.query('SELECT id,name,inputs,snapshot,shopping_list_id,updated_at FROM kitchen_budget_plans ORDER BY updated_at DESC LIMIT 200');
    res.json({plans:plans.map(p=>({...p,inputs:parse(p.inputs),snapshot:parse(p.snapshot)}))});
  } catch(err){return fail(res,err);}
});
router.delete('/plans/:id',async(req,res)=>{
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[plan]]=await conn.query('SELECT id,shopping_list_id FROM kitchen_budget_plans WHERE id=? FOR UPDATE',[req.params.id]);
    if(!plan){await conn.rollback();return res.status(404).json({error:'Budget not found.'});}
    const [[linked]]=await conn.query('SELECT receipt_id FROM kitchen_budget_receipts WHERE budget_id=? LIMIT 1',[plan.id]);
    if(linked){await conn.rollback();return res.status(409).json({error:'A budget with linked receipts must be retained.'});}
    if(plan.shopping_list_id){
      const [[list]]=await conn.query('SELECT id,status FROM shopping_lists WHERE id=? FOR UPDATE',[plan.shopping_list_id]);
      const [[purchase]]=await conn.query('SELECT id FROM shopping_list_items WHERE list_id=? AND purchased=1 LIMIT 1 FOR UPDATE',[plan.shopping_list_id]);
      if((list&&list.status!=='Draft')||purchase){await conn.rollback();return res.status(409).json({error:'Only unpurchased draft lists can be deleted.'});}
      await conn.query('DELETE FROM shopping_list_items WHERE list_id=?',[plan.shopping_list_id]);
      await conn.query('DELETE FROM shopping_lists WHERE id=?',[plan.shopping_list_id]);
    }
    await conn.query('DELETE FROM kitchen_budget_plans WHERE id=?',[plan.id]);
    await conn.commit();res.json({success:true});
  }catch(err){await conn.rollback();return fail(res,err);}finally{conn.release();}
});
router.get('/plans/:id/spend',async(req,res)=>{
  try {
    const [[plan]]=await pool.query('SELECT id,name,snapshot FROM kitchen_budget_plans WHERE id=?',[req.params.id]);
    if(!plan)return res.status(404).json({error:'Budget not found.'});
    const [receipts]=await pool.query(`SELECT r.id,r.receipt_title,r.supplier_name,r.purchase_date,r.currency,r.total,r.status
      FROM kitchen_budget_receipts b JOIN inventory_receipts r ON r.id=b.receipt_id WHERE b.budget_id=? ORDER BY r.id`,[plan.id]);
    const snapshot=parse(plan.snapshot);
    const posted=receipts.filter(r=>r.status==='posted' && String(r.currency||'').toUpperCase()==='KES' && r.total!=null);
    const actual=posted.reduce((s,r)=>s+Number(r.total),0);
    res.json({name:plan.name,planned:snapshot.total,actual,variance:actual-snapshot.total,receipts,
      incomplete:receipts.some(r=>r.status!=='cancelled' && !posted.includes(r))||!posted.length});
  }catch(err){return fail(res,err);}
});
router.get('/plans/:id/pdf',async(req,res)=>{
  try {
    const [[plan]]=await pool.query('SELECT name,inputs,snapshot FROM kitchen_budget_plans WHERE id=?',[req.params.id]);
    if(!plan)return res.status(404).json({error:'Budget not found.'});
    const inputs=parse(plan.inputs),snapshot=parse(plan.snapshot);
    const pdf=new PDFDocument({margin:45,size:'A4'});
    res.setHeader('Content-Type','application/pdf');
    res.setHeader('Content-Disposition','attachment; filename="Swiss_Side_Budget_'+Number(req.params.id)+'.pdf"');
    pdf.pipe(res);
    pdf.fontSize(18).text(plan.name);
    pdf.fontSize(10).text(inputs.starts_on+' to '+inputs.ends_on).text(inputs.menu);
    pdf.text('Guests by day: '+inputs.guests.join(', '));
    if(snapshot.incomplete)pdf.fillColor('#a0604e').text('Incomplete estimate');
    pdf.fillColor('#222222').moveDown();
    for(const l of snapshot.lines) {
      pdf.fontSize(11).text(l.department+' · '+l.name);
      pdf.fontSize(9).text('Buy '+Number(l.buy.toFixed(3))+' '+l.unit+' | Price '+(l.price==null?'unpriced':'KES '+l.price)+' | '+(l.cost==null?'unpriced':'KES '+l.cost.toFixed(2))).moveDown(0.5);
    }
    pdf.fontSize(12).text('Estimated total: KES '+snapshot.total.toFixed(2));
    pdf.end();
  }catch(err){if(!res.headersSent)return fail(res,err);res.end();}
});
router.get('/receipts',async(_req,res)=>{
  try {const [receipts]=await pool.query("SELECT id,supplier_name,receipt_title,purchase_date,total,currency,status FROM inventory_receipts WHERE status='posted' ORDER BY id DESC LIMIT 200");res.json({receipts});}
  catch(err){return fail(res,err);}
});
router.post('/plans/:id/receipts',async(req,res)=>{
  const receiptId=Number(req.body.receipt_id);
  if(!Number.isSafeInteger(receiptId)||receiptId<1)return res.status(400).json({error:'Select a receipt.'});
  try{
    const [[plan]]=await pool.query('SELECT id FROM kitchen_budget_plans WHERE id=?',[req.params.id]);
    const [[receipt]]=await pool.query("SELECT id FROM inventory_receipts WHERE id=? AND status='posted'",[receiptId]);
    if(!plan||!receipt)return res.status(404).json({error:'Budget or posted receipt not found.'});
    await pool.query('INSERT INTO kitchen_budget_receipts (receipt_id,budget_id,linked_by) VALUES (?,?,?)',[receiptId,plan.id,req.user.id]);
    res.json({success:true});
  }catch(err){if(err.code==='ER_DUP_ENTRY')return res.status(409).json({error:'This receipt is already linked to a budget.'});return fail(res,err);}
});
router.get('/summary',async(_req,res)=>{
  try {
    const [plans]=await pool.query("SELECT id,name,inputs,snapshot,shopping_list_id FROM kitchen_budget_plans ORDER BY updated_at DESC LIMIT 50");
    const [[count]]=await pool.query("SELECT MAX(counted_on) last_counted FROM stock_count_sessions");
    const [requests]=await pool.query("SELECT COUNT(*) total FROM needs WHERE is_active=1 AND status='pending'");
    const today=new Date().toISOString().slice(0,10);
    const next=plans.map(p=>({...p,inputs:parse(p.inputs),snapshot:parse(p.snapshot)}))
      .find(p=>p.inputs?.ends_on>=today) || null;
    res.json({plan:next?{id:next.id,name:next.name,start:next.inputs.starts_on,end:next.inputs.ends_on,
      total:next.snapshot?.total,incomplete:next.snapshot?.incomplete,sent:!!next.shopping_list_id}:null,
      last_counted:count?.last_counted||null,pending_requests:requests[0].total});
  }catch(err){return fail(res,err);}
});
router.post('/plans/:id/receipts',async(req,res)=>{
  const receiptId=Number(req.body.receipt_id);
  if(!Number.isSafeInteger(receiptId)||receiptId<1)return res.status(400).json({error:'Select a receipt.'});
  try{
    const [[plan]]=await pool.query('SELECT id FROM kitchen_budget_plans WHERE id=?',[req.params.id]);
    const [[receipt]]=await pool.query("SELECT id FROM inventory_receipts WHERE id=? AND status<>'cancelled'",[receiptId]);
    if(!plan||!receipt)return res.status(404).json({error:'Budget or receipt not found.'});
    await pool.query('INSERT INTO kitchen_budget_receipts (receipt_id,budget_id,linked_by) VALUES (?,?,?)',[receiptId,plan.id,req.user.id]);
    res.json({success:true});
  }catch(err){if(err.code==='ER_DUP_ENTRY')return res.status(409).json({error:'This receipt is already linked to a budget.'});return fail(res,err);}
});
router.post('/plans', async (req,res)=>{
  const {name,inputs,id,ready}=req.body;
  if(typeof name!=='string'||!name.trim()||name.length>255||!validInputs(inputs))return res.status(400).json({error:'Enter a name and valid week inputs.'});
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();
    const snapshot=await calculate(conn,inputs);
    if(ready && req.body.fingerprint!==snapshot.fingerprint) {
      await conn.rollback();
      return res.status(409).json({error:'Stock, prices or recipes changed. Recalculate and review the budget before sending it to Needs.'});
    }
    let planId=Number(id)||null, listId=null;
    if(planId) {
      const [[existing]]=await conn.query('SELECT id,shopping_list_id FROM kitchen_budget_plans WHERE id=? FOR UPDATE',[planId]);
      if(!existing){await conn.rollback();return res.status(404).json({error:'Saved budget not found.'});}
      listId=existing.shopping_list_id;
      if(listId){await conn.rollback();return res.status(409).json({error:'This budget was sent to Needs. Create a new budget for further changes.'});}
    }
    if(ready && snapshot.incomplete){await conn.rollback();return res.status(400).json({error:'Resolve missing recipes, prices and serving assumptions before sending to Needs.'});}
    if(ready) {
      if(inputs.requests?.length){
        const [saved]=await conn.query('SELECT id,inputs FROM kitchen_budget_plans WHERE shopping_list_id IS NOT NULL FOR UPDATE');
        const used=new Set(saved.filter(p=>Number(p.id)!==planId).flatMap(p=>(parse(p.inputs)?.requests||[]).map(r=>Number(r.request_id))));
        if(inputs.requests.some(r=>used.has(Number(r.request_id)))){await conn.rollback();return res.status(409).json({error:'A selected request was already sent to Needs in another budget.'});}
      }
      const [list]=await conn.query("INSERT INTO shopping_lists (name,status,list_type,last_synced_at) VALUES (?, 'Draft','manual',NOW())",[name.trim()]);
      listId=list.insertId;
      for(const l of snapshot.lines.filter(l=>l.buy>0)) await conn.query(`INSERT INTO shopping_list_items
        (list_id,name,department,suggested_quantity,unit,price_per_unit,total_cost,is_manual,notes,module,inventory_item_id,source_table,is_edited,is_included)
        VALUES (?,?,?,?,?,?,?,0,?,?,?,?,1,1)`,
        [listId,l.name,l.department,l.buy,l.unit,l.price,l.cost,'Menu budget: '+inputs.menu,l.department,l.id,l.source_table]);
    }
    if(planId) await conn.query('UPDATE kitchen_budget_plans SET name=?,inputs=?,snapshot=?,workspace_version=?,shopping_list_id=?,updated_by=? WHERE id=?',
      [name.trim(),JSON.stringify(inputs),JSON.stringify(snapshot),snapshot.workspace_version,listId,req.user.id,planId]);
    else {
      const [created]=await conn.query('INSERT INTO kitchen_budget_plans (name,inputs,snapshot,workspace_version,shopping_list_id,created_by,updated_by) VALUES (?,?,?,?,?,?,?)',
        [name.trim(),JSON.stringify(inputs),JSON.stringify(snapshot),snapshot.workspace_version,listId,req.user.id,req.user.id]);
      planId=created.insertId;
    }
    await conn.commit();res.json({id:planId,shopping_list_id:listId,snapshot});
  }catch(err){await conn.rollback();if(err.status)return res.status(err.status).json({error:err.message});return fail(res,err);}finally{conn.release();}
});
router.get('/counts',async (_req,res)=>{
  try {const [rows]=await pool.query('SELECT * FROM stock_count_sessions ORDER BY id DESC LIMIT 100');
    res.json({sessions:rows.map(r=>({...r,lines:parse(r.lines)}))});}catch(err){return fail(res,err);}
});
router.post('/counts',async(req,res)=>{
  const {date,label,lines}=req.body;
  if(!validDate(date)||typeof label!=='string'||!label.trim()||label.length>180||!Array.isArray(lines)||!lines.length||lines.length>500)
    return res.status(400).json({error:'Enter a count date, reference and counts.'});
  const seen=new Set();
  if(lines.some(l=>{const k=l.source_table+':'+l.id;if(!Object.hasOwn(sources,l.source_table)||!Number.isSafeInteger(Number(l.id))||Number(l.id)<1||!finite(l.actual)||!finite(l.previous)||seen.has(k))return true;seen.add(k);return false;}))
    return res.status(400).json({error:'Invalid or duplicate count lines.'});
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();const audit=[];
    for(const l of [...lines].sort((a,b)=>(a.source_table+':'+a.id).localeCompare(b.source_table+':'+b.id))) {
      const [[item]]=await conn.query(`SELECT id,name,unit,quantity FROM \`${l.source_table}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0 FOR UPDATE`,[l.id]);
      if(!item || Math.abs(Number(item.quantity)-Number(l.previous))>0.00001) {
        await conn.rollback();return res.status(409).json({error:'Stock changed since the count screen opened. Reload and review before posting.'});
      }
      await conn.query(`UPDATE \`${l.source_table}\` SET quantity=? WHERE id=?`,[l.actual,l.id]);
      audit.push({...item,source_table:l.source_table,previous:Number(item.quantity),actual:Number(l.actual)});
    }
    const [saved]=await conn.query('INSERT INTO stock_count_sessions (counted_on,reference_label,`lines`,created_by) VALUES (?,?,?,?)',[date,label.trim(),JSON.stringify(audit),req.user.id]);
    await conn.commit();res.json({id:saved.insertId});
  }catch(err){await conn.rollback();return fail(res,err);}finally{conn.release();}
});
module.exports=router;
