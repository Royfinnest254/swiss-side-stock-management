const router = require('express').Router();
const pool = require('../db');
const { createHash } = require('crypto');
const PDFDocument = require('pdfkit');
const path = require('path');
const { requireAuth, requireStaff } = require('../middleware/auth');
const { effectiveRecipe } = require('../utils/planningRules');
const { inventoryRows, writeAudit, setLocationBalance } = require('../utils/locations');
router.use(requireAuth, requireStaff);

const sources = {
  kitchen_items:'Kitchen', spa_items:'Spa', shop_items:'Shop', gym_inventory:'Gym',
  supplies_items:'Supplies', laundry_items:'Laundry', general_supplies:'General Supplies'
};
const meals = ['Breakfast','Lunch','Dinner'];
const pdfColors={brown:'#704538',brand:'#A0604E',cream:'#F7EEE9',paper:'#FFFCFA',ink:'#25201D',muted:'#756A64',line:'#E7D9D1'};
const finite = n => n !== '' && n !== null && Number.isFinite(Number(n)) && Number(n) >= 0;
const parse = s => { try { return JSON.parse(s); } catch { return null; } };
const normalizedRecipeName = value => String(value||'').toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
function pdfBrand(pdf,title,metadata=[],continued=false){
  const logo=path.join(__dirname,'../../public/logo.png');
  try{pdf.image(logo,42,30,{fit:[58,58]});}catch{pdf.fillColor(pdfColors.brand).font('Helvetica-Bold').fontSize(15).text('SWISS SIDE',42,40);}
  pdf.fillColor(pdfColors.brown).font('Helvetica-Bold').fontSize(15).text('THE SWISS SIDE',112,35,{width:420});
  pdf.fillColor(pdfColors.muted).font('Helvetica').fontSize(8).text('TRAINING CAMP  ·  STOCK & KITCHEN',112,55,{width:420});
  pdf.moveTo(42,96).lineTo(553,96).lineWidth(2).strokeColor(pdfColors.brand).stroke();
  pdf.fillColor(pdfColors.ink).font('Helvetica-Bold').fontSize(17).text(continued?title+' · CONTINUED':title,42,108,{width:511,height:23,lineBreak:false,ellipsis:true});
  if(metadata.length){
    pdf.roundedRect(42,140,511,42,7).fill(pdfColors.cream);
    pdf.fillColor(pdfColors.brown).font('Helvetica').fontSize(8).text(metadata.join('     ·     '),54,155,{width:487,height:12,lineBreak:false,ellipsis:true});
  }
}
function pdfFooters(pdf,generated){
  const pages=pdf.bufferedPageRange();
  for(let i=0;i<pages.count;i++){
    pdf.switchToPage(i);pdf.moveTo(42,778).lineTo(553,778).lineWidth(0.5).strokeColor(pdfColors.line).stroke();
    pdf.fillColor(pdfColors.muted).font('Helvetica').fontSize(7.5).text('THE SWISS SIDE  ·  Prepared '+generated,42,788,{width:350,lineBreak:false});
    pdf.text('Page '+(i+1)+' of '+pages.count,450,788,{width:103,align:'right',lineBreak:false});
  }
}
const fail = (res, err) => {
  console.error('[Kitchen planning]', err.code || '', err.message);
  return res.status(503).json({error:'Kitchen planning could not load or save. Check the manual kitchen planning schema and backend log.'});
};
const empty = () => ({menus:{},recipes:{}});
function validDocument(d) {
  if (!d || typeof d.menus !== 'object' || !d.menus || typeof d.recipes !== 'object' || !d.recipes ||
    (d.menuOverrides!=null&&(typeof d.menuOverrides!=='object'||Array.isArray(d.menuOverrides)||Object.keys(d.menuOverrides).length>20000))) return false;
  if (Object.keys(d.menus).length > 200 || Object.keys(d.recipes).length > 3000) return false;
  for (const [name,menu] of Object.entries(d.menus)) {
    if (!name.trim() || name.length > 120 || !menu) return false;
    for (const meal of meals) {
      if (!Array.isArray(menu[meal]) || menu[meal].length !== 7 ||
        menu[meal].some(day=>!Array.isArray(day) || day.length>50 || day.some(dish=>typeof dish!=='string'||dish.length>180))) return false;
    }
  }
  const validRecipe=r=>r&&finite(r.yield)&&Number(r.yield)>0&&typeof r.approved==='boolean'&&Array.isArray(r.lines)&&r.lines.length<=200&&
    r.lines.every(l=>Number.isSafeInteger(Number(l.item))&&Number(l.item)>0&&finite(l.qty))&&
    (!r.approved||(r.lines.length>0&&r.lines.every(l=>Number(l.qty)>0)));
  if(!Object.entries(d.recipes).every(([name,r])=>name.length>0&&name.length<=180&&validRecipe(r)))return false;
  return Object.entries(d.menuOverrides||{}).every(([key,r])=>{
    const parts=key.split('|');
    if(parts.length!==4)return false;
    const [menu,meal,day,dishIndex]=parts;
    const dayNumber=Number(day),indexNumber=Number(dishIndex);
    return Object.hasOwn(d.menus,menu)&&meals.includes(meal)&&Number.isInteger(dayNumber)&&dayNumber>=0&&dayNumber<7&&
      Number.isInteger(indexNumber)&&indexNumber>=0&&indexNumber<50&&Array.isArray(d.menus[menu][meal][dayNumber])&&
      indexNumber<d.menus[menu][meal][dayNumber].length&&validRecipe(r);
  });
}

async function syncRecipeAndMenuTables(conn, document, userId) {
  const byName=new Map();
  const [availableItems]=await conn.query("SELECT id FROM kitchen_items WHERE is_active=1 AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')='stocked'");
  const kitchenItemIds=new Set(availableItems.map(row=>Number(row.id)));
  for(const [name,recipe] of Object.entries(document.recipes||{})){
    const normalized=normalizedRecipeName(name);
    if(!normalized)throw Object.assign(Error('Recipe names must contain letters or numbers.'),{status:400});
    if(byName.has(normalized))throw Object.assign(Error(`Two dish names resolve to the same recipe: “${byName.get(normalized)}” and “${name}”. Rename one dish to prevent duplicates.`),{status:409});
    byName.set(normalized,name);
    await conn.query(`INSERT INTO recipes (name,normalized_name,base_servings,updated_by)
      VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),base_servings=VALUES(base_servings),updated_by=VALUES(updated_by)`,
      [name,normalized,Number(recipe.yield)||1,userId]);
    const [[saved]]=await conn.query('SELECT id FROM recipes WHERE normalized_name=?',[normalized]);
    await conn.query('DELETE FROM recipe_ingredients WHERE recipe_id=?',[saved.id]);
    const combined=new Map();
    for(const line of recipe.lines||[]){
      const itemId=Number(line.item),qty=Number(line.qty);
      if(!kitchenItemIds.has(itemId))throw Object.assign(Error(`Recipe “${name}” refers to a kitchen item that is missing, inactive or not countable. Reopen the recipe and choose a current kitchen ingredient.`),{status:400});
      combined.set(itemId,(combined.get(itemId)||0)+qty);
    }
    for(const [itemId,qty] of combined){
      await conn.query('INSERT INTO recipe_ingredients (recipe_id,source_table,inventory_item_id,quantity) VALUES (?,\'kitchen_items\',?,?)',
        [saved.id,itemId,qty]);
    }
  }
  const ids=new Map();
  if(byName.size){const [rows]=await conn.query('SELECT id,normalized_name FROM recipes WHERE normalized_name IN (?)',[ [...byName.keys()] ]);for(const row of rows)ids.set(row.normalized_name,Number(row.id));}
  const menuNames=Object.keys(document.menus||{});
  for(const menuName of menuNames){
    const [priorSlots]=await conn.query('SELECT menu_date,meal_type,dish_index,guest_group_id,guest_count FROM menu_slots WHERE workspace_menu_name=?',[menuName]);
    const guestGroups=new Set(['Main Camp',...priorSlots.map(row=>row.guest_group_id)]);
    const priorGuests=new Map(priorSlots.map(row=>[`${row.guest_group_id}|${row.menu_date||''}|${row.meal_type}|${Number(row.dish_index)}`,Number(row.guest_count||0)]));
    await conn.query('DELETE FROM menu_slots WHERE workspace_menu_name=?',[menuName]);
    const start=document.menuDates?.[menuName];
    const validStart=typeof start==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(start)?start:null;
    for(const [mealIndex,meal] of meals.entries())for(let day=0;day<7;day++){
      const date=validStart?new Date(Date.parse(validStart+'T00:00:00Z')+day*86400000).toISOString().slice(0,10):null;
      const dishes=document.menus[menuName][meal][day]||[];
      for(const [dishIndex,dish] of dishes.entries()){
        const recipeId=ids.get(normalizedRecipeName(dish))||null;
        const overrideKey=[menuName,meal,day,dishIndex].join('|');
        const override=document.menuOverrides?.[overrideKey]||null;
        for(const group of guestGroups){
          const guestCount=priorGuests.get(`${group}|${date||''}|${meal}|${dishIndex}`)??(group==='Main Camp'?Number(document.guestCounts?.[overrideKey]||0):0);
          await conn.query(`INSERT INTO menu_slots (workspace_menu_name,menu_date,meal_type,dish_index,recipe_id,guest_group_id,guest_count,override_json,updated_by)
            VALUES (?,?,?,?,?,?,?,?,?)`,[menuName,date,meal,dishIndex,recipeId,group,guestCount,override?JSON.stringify(override):null,userId]);
        }
      }
    }
  }
}

async function syncPlanGuestCounts(conn, inputs, userId) {
  if(!inputs?.menu||!Array.isArray(inputs.guests))return;
  const group=String(inputs.guest_group_id||'Main Camp').trim()||'Main Camp';
  for(let day=0;day<7;day++){
    const date=new Date(Date.parse(inputs.starts_on+'T00:00:00Z')+day*86400000).toISOString().slice(0,10);
    const guests=Math.min(30,Math.max(0,Number(inputs.guests[day])||0));
    if(group==='Main Camp'){
      await conn.query("UPDATE menu_slots SET guest_count=?,updated_by=? WHERE workspace_menu_name=? AND menu_date=? AND guest_group_id='Main Camp'",[guests,userId,inputs.menu,date]);
    } else {
      await conn.query(`INSERT INTO menu_slots (workspace_menu_name,menu_date,meal_type,dish_index,recipe_id,guest_group_id,guest_count,override_json,updated_by)
        SELECT workspace_menu_name,menu_date,meal_type,dish_index,recipe_id,?, ?,override_json,? FROM menu_slots
        WHERE workspace_menu_name=? AND menu_date=? AND guest_group_id='Main Camp'
        ON DUPLICATE KEY UPDATE guest_count=VALUES(guest_count),recipe_id=VALUES(recipe_id),override_json=VALUES(override_json),updated_by=VALUES(updated_by)`,[group,guests,userId,inputs.menu,date]);
    }
  }
}

function recipeChanges(before={}, after={}) {
  const changed=[];
  for(const name of new Set([...Object.keys(before||{}),...Object.keys(after||{})])){
    if(JSON.stringify(before?.[name]??null)!==JSON.stringify(after?.[name]??null))changed.push({name,old_value:before?.[name]??null,new_value:after?.[name]??null});
  }
  return changed;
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
    const pdf=new PDFDocument({margin:42,size:'A4',bufferPages:true});
    res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','attachment; filename="Swiss_Side_Menu.pdf"');pdf.pipe(res);
    const starts=doc.menuDates?.[name]||'date not assigned',generated=new Date().toLocaleDateString('en-GB');
    pdfBrand(pdf,'Weekly menu · '+name,['Week starts '+starts,'7 days','Prepared '+generated]);
    // Two wider day cards per row give menu text enough width and vertical room.
    const columns=2,gap=14,cardWidth=(511-gap)/columns,cardTop=194,cardHeight=250,rowGap=14;
    let pageDay=0;
    for(let day=0;day<7;day++){
      if(pageDay===4){pdf.addPage();pdfBrand(pdf,'Weekly menu · '+name,['Week starts '+starts,'Continued'],true);pageDay=0;}
      const col=pageDay%columns,row=Math.floor(pageDay/columns),x=42+col*(cardWidth+gap),y=cardTop+row*(cardHeight+rowGap);
      const top=y;
      pdf.roundedRect(x,top,cardWidth,cardHeight,8).lineWidth(0.8).fillAndStroke(pdfColors.paper,pdfColors.line);
      const dayDate=starts==='date not assigned'?'':' · '+new Date(Date.parse(starts+'T12:00:00Z')+day*86400000).toLocaleDateString('en-GB');
      pdf.fillColor(pdfColors.brown).font('Helvetica-Bold').fontSize(12).text(['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][day]+dayDate,x+12,top+12,{width:cardWidth-24,height:16,lineBreak:false,ellipsis:true});
      let lineY=top+38;
      for(const meal of meals){
        pdf.fillColor(pdfColors.brand).font('Helvetica-Bold').fontSize(8).text(meal.toUpperCase(),x+12,lineY,{width:cardWidth-24,height:10,lineBreak:false});
        lineY+=12;
        const dishes=doc.menus[name][meal][day].filter(Boolean);
        pdf.fillColor(pdfColors.ink).font('Helvetica').fontSize(8.5).text(dishes.length?dishes.join(', '):'—',x+12,lineY,{width:cardWidth-24,height:48,ellipsis:true});
        lineY+=62;
      }
      pageDay++;
    }
    pdfFooters(pdf,generated);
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
    const [[current]]=await conn.query('SELECT document FROM kitchen_planning_workspace WHERE id=1 FOR UPDATE');
    const previous=parse(current?.document)||empty();
    const changedRecipes=recipeChanges(previous.recipes,document.recipes);
    const changedMenus=[...new Set([...Object.keys(previous.menus||{}),...Object.keys(document.menus||{})])].filter(name=>JSON.stringify(previous.menus?.[name]??null)!==JSON.stringify(document.menus?.[name]??null));
    if(changedRecipes.length>100){await conn.rollback();return res.status(400).json({error:'Save at most 100 recipe changes at once.'});}
    await syncRecipeAndMenuTables(conn,document,req.user.id);
    const [result]=await conn.query('UPDATE kitchen_planning_workspace SET document=?, version=version+1, updated_by=? WHERE id=1 AND version=?',[JSON.stringify(document),req.user.id,version]);
    if (!result.affectedRows) {await conn.rollback();return res.status(409).json({error:'Another user changed the library. Reload before saving.'});}
    for(const change of changedRecipes){
      await conn.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[
        req.user.id,'RECIPE_EDITED','KITCHEN_PLANNING',JSON.stringify({user_id:req.user.id,timestamp:new Date().toISOString(),field_changed:change.name,old_value:change.old_value,new_value:change.new_value})
      ]);
    }
    for(const name of changedMenus){
      await writeAudit(conn,req.user.id,'MENU_EDITED','Kitchen Planning',{entity:{name},old_value:previous.menus?.[name]??null,new_value:document.menus?.[name]??null});
    }
    await conn.commit();res.json({version:version+1});
  } catch(err){await conn.rollback();return fail(res,err);} finally {conn.release();}
});
router.get('/inventory', async (req,res)=>{
  try {
    const items=[];
    for (const [table,department] of Object.entries(sources)) {
      const rows=await inventoryRows(pool,table,req);
      items.push(...rows.map(r=>({...r,source_table:table,department})));
    }
    const [aliases]=await pool.query(`SELECT a.supplier_id,s.name supplier_name,a.raw_name,a.purchase_unit,a.conversion_factor,a.target_source_table,a.target_item_id
      FROM item_supplier_aliases a LEFT JOIN inventory_suppliers s ON s.id=a.supplier_id`);
    const byItem=new Map();
    for(const alias of aliases){const key=alias.target_source_table+':'+alias.target_item_id;const values=byItem.get(key)||[];values.push(alias);byItem.set(key,values);}
    for(const item of items)item.supplier_aliases=byItem.get(item.source_table+':'+item.id)||[];
    res.json({items});
  } catch(err){return fail(res,err);}
});
router.get('/week-templates',async(_req,res)=>{
  try{const [rows]=await pool.query('SELECT id,name,guest_group_id,document,updated_at FROM menu_week_templates ORDER BY name');res.json({templates:rows.map(row=>({...row,id:Number(row.id),document:parse(row.document)}))});}
  catch(err){return fail(res,err);}
});
router.post('/week-templates',async(req,res)=>{
  const name=typeof req.body.name==='string'?req.body.name.trim():'';
  const guestGroup=typeof req.body.guest_group_id==='string'&&req.body.guest_group_id.trim()?req.body.guest_group_id.trim():'Main Camp';
  const document=req.body.document;
  if(!name||name.length>120||guestGroup.length>80||!validDocument({menus:{[name]:document},recipes:{}}))return res.status(400).json({error:'Enter a template name and a complete seven-day menu.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[previous]]=await conn.query('SELECT id,document FROM menu_week_templates WHERE name=? AND guest_group_id=? FOR UPDATE',[name,guestGroup]);
    await conn.query(`INSERT INTO menu_week_templates (name,guest_group_id,document,created_by,updated_by) VALUES (?,?,?,?,?)
      ON DUPLICATE KEY UPDATE document=VALUES(document),updated_by=VALUES(updated_by)`,[name,guestGroup,JSON.stringify(document),req.user.id,req.user.id]);
    const [[template]]=await conn.query('SELECT id,name,guest_group_id,document,updated_at FROM menu_week_templates WHERE name=? AND guest_group_id=?',[name,guestGroup]);
    await conn.query('INSERT INTO audit_logs (user_id,action,module,details) VALUES (?,?,?,?)',[req.user.id,'WEEK_TEMPLATE_SAVED','KITCHEN_PLANNING',JSON.stringify({user_id:req.user.id,timestamp:new Date().toISOString(),field_changed:name,old_value:previous?parse(previous.document):null,new_value:{document,guest_group_id:guestGroup}})]);
    await conn.commit();res.status(previous?200:201).json({template:{...template,id:Number(template.id),document:parse(template.document)}});
  }catch(err){await conn.rollback();return fail(res,err);}finally{conn.release();}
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
  const locationId=Number(inputs.location_id)||null;
  const quantityExpr=locationId?'COALESCE((SELECT b.quantity FROM inventory_location_balances b WHERE b.source_table=\'kitchen_items\' AND b.inventory_item_id=i.id AND b.location_id=?),0)':'GREATEST(COALESCE((SELECT SUM(b.quantity) FROM inventory_location_balances b WHERE b.source_table=\'kitchen_items\' AND b.inventory_item_id=i.id),0),COALESCE(i.quantity,0))';
  const [items]=await conn.query(`SELECT i.id,i.name,i.unit,i.base_unit,${quantityExpr} AS quantity,i.unit_price FROM kitchen_items i WHERE i.is_active=1 AND COALESCE(i.is_folder,0)=0 AND COALESCE(i.item_type,'stocked')='stocked'`,locationId?[locationId]:[]);
  const catalog=new Map(items.map(i=>[Number(i.id),i]));
  const demand=new Map(), missing=new Set();
  for (const [mi,meal] of meals.entries()) for(let day=0;day<7;day++) {
    const covers=Number(inputs.guests[day])+Number(inputs.staff_meals||0);
    if (!covers) continue;
    for(const [index,dish] of doc.menus[inputs.menu][meal][day].entries()) {
      if (!dish.trim()) continue;
      if(inputs.rates&&Object.keys(inputs.rates).length===0){missing.add(dish);continue;}
      const rate=Number(inputs.rates?.[`${meal}:${day}:${index}`]??100);
      const portions=Number(covers)*rate/100*(1+Number(inputs.buffer_percent||0)/100);
      if (!portions) continue;
      const recipe=effectiveRecipe(doc,{menu:inputs.menu,meal,day,dishIndex:index,dishName:dish});
      if (!recipe?.approved || !(Number(recipe.yield)>0) || !recipe.lines.length) {missing.add(dish);continue;}
      for(const line of recipe.lines) {
        const item=catalog.get(Number(line.item));
        if (!item || !(Number(line.qty)>0)) {missing.add(dish);continue;}
        const qty=Number(line.qty)*portions/Number(recipe.yield);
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
    return {id:Number(item.id),source_table:'kitchen_items',department:'Kitchen',name:item.name,unit:item.base_unit||item.unit,stock,incoming:incomingQty,need,suggested,buy,price,cost:price===null?null:buy*price,sources:breakdown};
  });
  const used=new Set(lines.map(l=>l.source_table+':'+l.id));
  for(const extra of inputs.extras || []) {
    const key=extra.source_table+':'+extra.id;
    if(used.has(key)) throw Object.assign(Error('An extra item duplicates a planned item.'),{status:400});
    used.add(key);
    const [[item]]=await conn.query(`SELECT id,name,unit,quantity,unit_price FROM \`${extra.source_table}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked') IN ('stocked','purchase_only')`,[extra.id]);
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
  const fingerprint=createHash('sha256').update(JSON.stringify({lines,missing:[...missing],version:Number(workspace.version)})).digest('hex');
  const menuCost=lines.filter(l=>l.source_table==='kitchen_items').reduce((s,l)=>s+l.need*Number(l.price||0),0);
  return {lines,missing:[...missing],unreviewed:[],menu_cost:menuCost,total:lines.reduce((s,l)=>s+(l.cost || 0),0),incomplete:!lines.length||missing.size>0||lines.some(l=>l.buy>0 && !(l.price>0)),workspace_version:Number(workspace.version),fingerprint,calculated_at:new Date().toISOString()};
}
function validInputs(i) {
  return i && typeof i.menu==='string' && validDate(i.starts_on) && validDate(i.ends_on) &&
    new Date(i.starts_on).getUTCDay()===1 && Number.isSafeInteger(Number(i.workspace_version)) &&
    Date.parse(i.ends_on)-Date.parse(i.starts_on)===6*86400000 &&
    Array.isArray(i.guests) && i.guests.length===7 && i.guests.every(n=>Number.isInteger(Number(n))&&n!==''&&Number(n)>=0&&Number(n)<=30) &&
    (i.guest_group_id==null||(typeof i.guest_group_id==='string'&&i.guest_group_id.trim().length>0&&i.guest_group_id.length<=80)) &&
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
router.post('/plans/draft',async(req,res)=>{
  const name=typeof req.body.name==='string'?req.body.name.trim():'';
  const now=new Date();now.setUTCHours(0,0,0,0);now.setUTCDate(now.getUTCDate()-((now.getUTCDay()+6)%7));
  const start=validDate(req.body.starts_on)?req.body.starts_on:now.toISOString().slice(0,10);
  if(!name||name.length>255||new Date(start+'T00:00:00Z').getUTCDay()!==1)return res.status(400).json({error:'Enter a folder name and a Monday week start.'});
  try{
    const [[workspace]]=await pool.query('SELECT version FROM kitchen_planning_workspace WHERE id=1');
    const inputs={menu:'',starts_on:start,ends_on:new Date(Date.parse(start+'T00:00:00Z')+6*86400000).toISOString().slice(0,10),guests:Array(7).fill(0),covers:null,overrides:{},extras:[],requests:[],departments:['Kitchen'],workspace_version:Number(workspace?.version||0)};
    const snapshot={lines:[],missing:[],total:0,incomplete:true,draft:true,workspace_version:inputs.workspace_version};
    const [saved]=await pool.query('INSERT INTO kitchen_budget_plans (name,inputs,snapshot,workspace_version,shopping_list_id,created_by,updated_by) VALUES (?,?,?,?,NULL,?,?)',[name,JSON.stringify(inputs),JSON.stringify(snapshot),inputs.workspace_version,req.user.id,req.user.id]);
    res.status(201).json({id:saved.insertId,name,inputs,snapshot,shopping_list_id:null});
  }catch(err){return fail(res,err);}
});
router.put('/plans/:id/draft',async(req,res)=>{
  const {name,inputs}=req.body;
  if(typeof name!=='string'||!name.trim()||name.length>255||!validInputs(inputs))return res.status(400).json({error:'Check the folder name, week dates and guest numbers.'});
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[existing]]=await conn.query('SELECT id,name,inputs,snapshot,workspace_version,shopping_list_id FROM kitchen_budget_plans WHERE id=? FOR UPDATE',[req.params.id]);
    if(!existing){await conn.rollback();return res.status(404).json({error:'Weekly folder not found.'});}
    if(existing.shopping_list_id){await conn.rollback();return res.status(409).json({error:'This shopping list was already sent. Open a new folder to make changes.'});}
    const snapshot={lines:[],missing:[],total:0,incomplete:true,draft:true,workspace_version:Number(inputs.workspace_version)};
    await conn.query('UPDATE kitchen_budget_plans SET name=?,inputs=?,snapshot=?,workspace_version=?,updated_by=? WHERE id=?',[name.trim(),JSON.stringify(inputs),JSON.stringify(snapshot),inputs.workspace_version,req.user.id,existing.id]);
    await syncPlanGuestCounts(conn,inputs,req.user.id);
    await writeAudit(conn,req.user.id,'WEEKLY_SHOPPING_EDITED','Kitchen Planning',{entity:{id:existing.id,name:name.trim()},old_value:{name:existing.name,inputs:parse(existing.inputs),snapshot:parse(existing.snapshot),workspace_version:existing.workspace_version},new_value:{name:name.trim(),inputs,snapshot,workspace_version:inputs.workspace_version}});
    await conn.commit();
    res.json({id:existing.id,name:name.trim(),inputs,snapshot,shopping_list_id:null});
  }catch(err){await conn.rollback();return fail(res,err);}finally{conn.release();}
});
router.delete('/plans/:id',async(req,res)=>{
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [[plan]]=await conn.query('SELECT id,name,inputs,snapshot,shopping_list_id FROM kitchen_budget_plans WHERE id=? FOR UPDATE',[req.params.id]);
    if(!plan){await conn.rollback();return res.status(404).json({error:'Budget not found.'});}
    const [[linked]]=await conn.query('SELECT receipt_id FROM kitchen_budget_receipts WHERE budget_id=? LIMIT 1',[plan.id]);
    if(linked){await conn.rollback();return res.status(409).json({error:'A budget with linked receipts must be retained.'});}
    if(plan.shopping_list_id){
      const [[list]]=await conn.query('SELECT id,status FROM shopping_lists WHERE id=? FOR UPDATE',[plan.shopping_list_id]);
      const [[purchase]]=await conn.query('SELECT id FROM shopping_list_items WHERE list_id=? AND purchased=1 LIMIT 1 FOR UPDATE',[plan.shopping_list_id]);
      if((list&&list.status!=='Draft')||purchase){await conn.rollback();return res.status(409).json({error:'This shopping list has been purchased or is no longer a draft, so the budget cannot be deleted.'});}
      await conn.query('DELETE FROM shopping_list_items WHERE list_id=?',[plan.shopping_list_id]);
      await conn.query('DELETE FROM shopping_lists WHERE id=?',[plan.shopping_list_id]);
    }
    await conn.query('DELETE FROM kitchen_budget_plans WHERE id=?',[plan.id]);
    await writeAudit(conn,req.user.id,'WEEKLY_SHOPPING_DELETED','Kitchen Planning',{entity:{id:plan.id,name:plan.name},old_value:{name:plan.name,inputs:parse(plan.inputs),snapshot:parse(plan.snapshot),shopping_list_id:plan.shopping_list_id},new_value:null});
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
    const generated=new Date().toLocaleDateString('en-GB');
    const pdf=new PDFDocument({margin:42,size:'A4',bufferPages:true});
    res.setHeader('Content-Type','application/pdf');
    res.setHeader('Content-Disposition','attachment; filename="Swiss_Side_Budget_'+Number(req.params.id)+'.pdf"');
    pdf.pipe(res);
    const guests=Number(inputs.guests?.[0]||0);
    pdfBrand(pdf,'Weekly shopping estimate · '+plan.name,['Menu '+inputs.menu,'Week '+inputs.starts_on+' to '+inputs.ends_on,'Guests '+guests+' each day']);
    pdf.roundedRect(42,195,511,50,8).fill(snapshot.incomplete?'#FFF1E8':'#F3EAE4');
    pdf.fillColor(pdfColors.muted).font('Helvetica-Bold').fontSize(8).text('ESTIMATED SHOPPING TOTAL',56,207);
    pdf.fillColor(pdfColors.brown).font('Helvetica-Bold').fontSize(19).text('KES '+Number(snapshot.total||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}),56,220);
    pdf.fillColor(snapshot.incomplete?pdfColors.brand:'#6C7A55').font('Helvetica-Bold').fontSize(8).text(snapshot.incomplete?'NEEDS REVIEW':'READY FOR REVIEW',414,216,{width:124,align:'right'});
    const x=42,width=511,columns=[{label:'ITEM',x:50,w:225},{label:'AMOUNT TO BUY',x:282,w:88,align:'right'},{label:'PRICE EACH',x:380,w:75,align:'right'},{label:'LINE TOTAL',x:465,w:78,align:'right'}];
    let y=262;
    const tableHeader=()=>{pdf.roundedRect(x,y,width,27,5).fill(pdfColors.brown);pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);columns.forEach(c=>pdf.text(c.label,c.x,y+9,{width:c.w,align:c.align||'left'}));y+=27;};
    tableHeader();
    snapshot.lines.forEach((line,index)=>{
      if(y+34>756){pdf.addPage();pdfBrand(pdf,'Weekly shopping estimate · '+plan.name,['Menu '+inputs.menu,'Continued'],true);y=198;tableHeader();}
      if(index%2===0)pdf.rect(x,y,width,34).fill(pdfColors.cream);
      pdf.moveTo(x,y+34).lineTo(x+width,y+34).lineWidth(0.5).strokeColor(pdfColors.line).stroke();
      pdf.fillColor(pdfColors.ink).font('Helvetica-Bold').fontSize(8).text(line.name,columns[0].x,y+6,{width:columns[0].w,height:11,lineBreak:false,ellipsis:true});
      pdf.fillColor(pdfColors.muted).font('Helvetica').fontSize(7).text(line.department,columns[0].x,y+20,{width:columns[0].w,height:9,lineBreak:false,ellipsis:true});
      pdf.fillColor(pdfColors.ink).font('Helvetica').fontSize(8);
      pdf.text(Number(line.buy||0).toLocaleString('en-KE',{maximumFractionDigits:3})+' '+line.unit,columns[1].x,y+13,{width:columns[1].w,align:'right'});
      pdf.text(line.price==null?'Price needed':'KES '+Number(line.price).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}),columns[2].x,y+13,{width:columns[2].w,align:'right'});
      pdf.fillColor(pdfColors.brown).font('Helvetica-Bold').text(line.cost==null?'—':'KES '+Number(line.cost).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}),columns[3].x,y+13,{width:columns[3].w,align:'right'});
      y+=34;
    });
    if(!snapshot.lines.length)pdf.fillColor(pdfColors.muted).font('Helvetica').fontSize(10).text('No items were included in this estimate.',50,y+16);
    pdfFooters(pdf,generated);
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
    await syncPlanGuestCounts(conn,inputs,req.user.id);
    await conn.commit();res.json({id:planId,shopping_list_id:listId,snapshot});
  }catch(err){await conn.rollback();if(err.status)return res.status(err.status).json({error:err.message});return fail(res,err);}finally{conn.release();}
});
router.get('/counts',async (_req,res)=>{
  try {const [rows]=await pool.query('SELECT s.*,l.name AS location_name FROM stock_count_sessions s LEFT JOIN locations l ON l.id=s.location_id ORDER BY s.id DESC LIMIT 100');
    res.json({sessions:rows.map(r=>({...r,lines:parse(r.lines)}))});}catch(err){return fail(res,err);}
});
router.post('/counts',async(req,res)=>{
  const {date,label,lines}=req.body,locationId=Number(req.body?.location_id);
  if(!validDate(date)||typeof label!=='string'||!label.trim()||label.length>180||!Array.isArray(lines)||!lines.length||lines.length>500)
    return res.status(400).json({error:'Enter a count date, reference and counts.'});
  if(!Number.isSafeInteger(locationId)||locationId<1)return res.status(400).json({error:'Select one building or Central Store before posting a count.'});
  const seen=new Set();
  if(lines.some(l=>{const k=l.source_table+':'+l.id;if(!Object.hasOwn(sources,l.source_table)||!Number.isSafeInteger(Number(l.id))||Number(l.id)<1||!finite(l.actual)||!finite(l.previous)||seen.has(k))return true;seen.add(k);return false;}))
    return res.status(400).json({error:'Invalid or duplicate count lines.'});
  const conn=await pool.getConnection();
  try {
    const [[location]]=await conn.query('SELECT id FROM locations WHERE id=? AND is_active=1',[locationId]);
    if(!location)return res.status(400).json({error:'Select an active location before posting a count.'});
    await conn.beginTransaction();const audit=[];
    for(const l of [...lines].sort((a,b)=>(a.source_table+':'+a.id).localeCompare(b.source_table+':'+b.id))) {
      const [[item]]=await conn.query(`SELECT id,name,unit,quantity FROM \`${l.source_table}\` WHERE id=? AND is_active=1 AND COALESCE(is_folder,0)=0 AND COALESCE(item_type,'stocked')='stocked' FOR UPDATE`,[l.id]);
      if(!item) {
        await conn.rollback();return res.status(409).json({error:'Stock changed since the count screen opened. Reload and review before posting.'});
      }
      const [[balances]]=await conn.query('SELECT COALESCE(SUM(quantity),0) AS assigned FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=?',[l.source_table,l.id]);
      const [[local]]=await conn.query('SELECT quantity FROM inventory_location_balances WHERE source_table=? AND inventory_item_id=? AND location_id=? FOR UPDATE',[l.source_table,l.id,locationId]);
      if(Number(item.quantity)-Number(balances.assigned||0)>0.00001){await conn.rollback();return res.status(409).json({error:`Assign the existing stock for “${item.name}” to a building before counting it.`});}
      const previous=Number(local?.quantity||0);
      if(Math.abs(previous-Number(l.previous))>0.00001) {
        await conn.rollback();return res.status(409).json({error:'Stock changed since the count screen opened. Reload and review before posting.'});
      }
      const change=await setLocationBalance(conn,{table:l.source_table,itemId:l.id,locationId,quantity:Number(l.actual),userId:req.user.id});
      if(change.error){await conn.rollback();return res.status(400).json({error:change.error});}
      audit.push({...item,source_table:l.source_table,previous,actual:Number(l.actual),location_id:locationId});
    }
    const [saved]=await conn.query('INSERT INTO stock_count_sessions (counted_on,reference_label,`lines`,location_id,created_by) VALUES (?,?,?,?,?)',[date,label.trim(),JSON.stringify(audit),locationId,req.user.id]);
    await conn.commit();res.json({id:saved.insertId});
  }catch(err){await conn.rollback();return fail(res,err);}finally{conn.release();}
});
module.exports=router;
