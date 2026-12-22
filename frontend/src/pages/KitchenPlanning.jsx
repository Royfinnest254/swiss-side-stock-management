import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import liveApi, { getApiErrorMessage } from '../lib/api';
import { previewApi } from '../lib/kitchenPlanningPreviewApi';
import december from '../data/decemberMenu.json';
import { download } from '../lib/csv';
import { downloadTemplate, readTemplate } from '../lib/excelTemplates';

const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const meals=['Breakfast','Lunch','Dinner'];
const field='input-field min-w-0';
const primary='btn-primary px-4 py-2 text-sm disabled:opacity-50';
const secondary='btn-secondary px-4 py-2 text-sm disabled:opacity-50';
const card='system-card space-y-4 p-5';
const money=n=>'KES '+Number(n || 0).toLocaleString('en-KE',{maximumFractionDigits:2});
const quantity=n=>Number(Number(n || 0).toFixed(3));
const iso=d=>d.toISOString().slice(0,10);
const plus=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return iso(d);};
function monday() {const d=new Date();d.setUTCDate(d.getUTCDate()+(8-d.getUTCDay())%7 || 7);return iso(d);}
const blank=()=>Object.fromEntries(meals.map(m=>[m,days.map(()=>[])]));
function Label({name,children}) {return <label className="block space-y-1 text-xs font-bold text-slate-600"><span>{name}</span>{children}</label>;}
export default function KitchenPlanning({preview=false, countsOnly=false}) {
  const api=preview ? previewApi : liveApi;
  const [tab,setTab]=useState(countsOnly?'Stock counts':'Weekly budget');
  const [doc,setDoc]=useState({menus:{},recipes:{}});
  const [version,setVersion]=useState(0);
  const [dirty,setDirty]=useState(false);
  const [items,setItems]=useState([]);
  const [plans,setPlans]=useState([]);
  const [sessions,setSessions]=useState([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [menu,setMenu]=useState('');
  const [newName,setNewName]=useState('');
  const [dish,setDish]=useState('');
  const [start,setStart]=useState(monday);
  const [name,setName]=useState('Weekly shopping');
  const [guests,setGuests]=useState(Array(7).fill(0));
  const [fullBoard,setFullBoard]=useState(true);
  const [covers,setCovers]=useState(days.map(()=>[0,0,0]));
  const [staffMeals,setStaffMeals]=useState(0);
  const [buffer,setBuffer]=useState(0);
  const [rates,setRates]=useState({});
  const [overrides,setOverrides]=useState({});
  const [extras,setExtras]=useState([]);
  const [selectedDepartments,setSelectedDepartments]=useState(null);
  const [requests,setRequests]=useState([]);
  const [openRequests,setOpenRequests]=useState([]);
  const [requestChoice,setRequestChoice]=useState('');
  const [requestItem,setRequestItem]=useState('');
  const [requestQty,setRequestQty]=useState('');
  const [extraChoice,setExtraChoice]=useState('');
  const [result,setResult]=useState(null);
  const [needsCalc,setNeedsCalc]=useState(false);
  const [planId,setPlanId]=useState(null);
  const [sent,setSent]=useState(null);
  const [expanded,setExpanded]=useState(null);
  const [imported,setImported]=useState(null);
  const [templatePeriod,setTemplatePeriod]=useState('Month');
  const [recipeImport,setRecipeImport]=useState(null);
  const [shoppingImport,setShoppingImport]=useState(null);
  const [countDate,setCountDate]=useState(iso(new Date()));
  const [countLabel,setCountLabel]=useState('Friday stock count');
  const [department,setDepartment]=useState('All departments');
  const [counts,setCounts]=useState({});
  const [countImport,setCountImport]=useState(null);
  const [spend,setSpend]=useState(null);
  const [receipts,setReceipts]=useState([]);
  const [receiptChoice,setReceiptChoice]=useState('');
  const [printKind,setPrintKind]=useState('');
  const [ready,setReady]=useState(false);
  const error=e=>setMessage(getApiErrorMessage(e,'The request could not be completed.'));
  async function reload() {
    setLoading(true);
    try {
      const [w,i,p,c]=await Promise.all([api.get('/kitchen-planning/workspace'),api.get('/kitchen-planning/inventory'),api.get('/kitchen-planning/plans'),api.get('/kitchen-planning/counts')]);
      setDoc(w.document);setVersion(w.version);setDirty(false);setItems(i.items);setPlans(p.plans);setSessions(c.sessions);
      const selectedMenu=w.document.menus[menu]?menu:Object.keys(w.document.menus)[0]||'';
      setMenu(selectedMenu);
      if(w.document.menuDates?.[selectedMenu])setStart(w.document.menuDates[selectedMenu]);
      api.get('/needs').then(rows=>setOpenRequests((rows.results||rows).filter(r=>['pending','approved'].includes(r.status)))).catch(()=>{});
      setResult(null);
      if(preview && Object.keys(w.document.menus).length) {
        const selected=Object.keys(w.document.menus)[0], date=monday();
        const example=await api.post('/kitchen-planning/calculate',{menu:selected,starts_on:date,ends_on:plus(date,6),guests:Array(7).fill(20),covers:null,rates:{},overrides:{},extras:[],workspace_version:w.version});
        setResult(example);
      }
    }catch(e){error(e);}finally{setLoading(false);}
  }
  useEffect(()=>{Promise.resolve().then(reload);},[]);
  const invalidate=()=>{if(sent)setPlanId(null);setResult(null);setNeedsCalc(false);setSent(null);setReady(false);};
  const editDoc=fn=>{setDoc(fn);setDirty(true);invalidate();};
  async function saveLibrary() {
    setBusy(true);
    try{const r=await api.put('/kitchen-planning/workspace',{document:doc,version});setVersion(r.version);setDirty(false);setMessage('Menu and recipe library saved.');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  const inputs=()=>({menu,starts_on:start,ends_on:plus(start,6),guests, covers:fullBoard?null:covers,staff_meals:staffMeals,buffer_percent:buffer,rates,overrides,extras,requests,departments:selectedDepartments,workspace_version:version});
  async function calculate() {
    if(dirty)return setMessage('Save the menu and recipe library before calculating.');
    if(!menu||!start||Number.isNaN(Date.parse(start)))return setMessage('Select a menu and start date.');
    setBusy(true);
    try{const r=await api.post('/kitchen-planning/calculate',inputs());setResult(r);setNeedsCalc(false);setReady(false);setMessage('Estimate calculated using current inventory.');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  async function savePlan(send=false) {
    if(dirty||!result||needsCalc)return setMessage('Save the library and calculate the current estimate first.');
    if(send && (!ready||result.incomplete))return setMessage('Complete the estimate and confirm review first.');
    setBusy(true);
    try {
      const r=await api.post('/kitchen-planning/plans',{id:planId,name,inputs:inputs(),ready:send,fingerprint:result.fingerprint});
      setPlanId(r.id);setResult(r.snapshot);setSent(r.shopping_list_id);
      const p=await api.get('/kitchen-planning/plans');setPlans(p.plans);
      setMessage(send?'Reviewed list sent to Needs. Shopping list #'+r.shopping_list_id:'Budget saved.');
    }catch(e){error(e);}finally{setBusy(false);}
  }
  function resume(p) {
    const i=p.inputs;setMenu(i.menu);setStart(i.starts_on);setGuests(i.guests);setCovers(i.covers||i.guests.map(n=>[n,n,n]));
    setStaffMeals(i.staff_meals||0);setBuffer(i.buffer_percent||0);
    setSelectedDepartments(i.departments||null);
    setFullBoard(!i.covers);setRates(i.rates||{});setOverrides(i.overrides||{});setExtras(i.extras||[]);setRequests(i.requests||[]);setName(p.name);setPlanId(p.id);
    setSent(p.shopping_list_id);setResult(p.snapshot);setNeedsCalc(!p.shopping_list_id);setReady(false);setTab('Weekly budget');
    setMessage(p.shopping_list_id?'This budget has been sent to Needs.':'Saved snapshot opened. Recalculate to refresh stock and prices.');
  }
  const changeMenu=(m)=>{setMenu(m);if(doc.menuDates?.[m])setStart(doc.menuDates[m]);setRates({});setOverrides({});setPlanId(null);invalidate();};
  const addMenu=(source=null)=>{
    const n=newName.trim();
    if(!n||doc.menus[n])return setMessage('Enter a unique menu name.');
    if(!start||Number.isNaN(Date.parse(start)))return setMessage('Choose a valid date for this menu.');
    const base=plus(start,-((new Date(start+'T12:00:00Z').getUTCDay()+6)%7));
    editDoc(d=>({...d,menus:{...d.menus,[n]:structuredClone(source||blank())},menuDates:{...d.menuDates,[n]:base}}));setMenu(n);setStart(base);setNewName('');setMessage('Menu added. Save the library to keep it.');
  };
  function addRequest(){
    const item=items.find(i=>itemKey(i)===requestItem),qty=Number(requestQty);
    if(!requestChoice||!item||!Number.isFinite(qty)||qty<=0)return setMessage('Choose a request, matching item and additional quantity.');
    if(!includedDepartments.includes(item.department))return setMessage('Include this department first.');
    if(requests.some(r=>r.request_id===Number(requestChoice)))return setMessage('This request is already included.');
    editInput(()=>setRequests(a=>[...a,{request_id:Number(requestChoice),source_table:item.source_table,id:Number(item.id),qty}]));
    setRequestChoice('');setRequestItem('');setRequestQty('');
  }
  const allDishes=[...new Set(Object.values(doc.menus).flatMap(m=>meals.flatMap(x=>m[x].flat())))].filter(Boolean).sort();
  const kitchen=items.filter(i=>i.department==='Kitchen');
  const departmentNames=[...new Set(['Kitchen',...items.map(i=>i.department)])];
  const includedDepartments=selectedDepartments||departmentNames;
  function toggleDepartment(dept){
    const next=includedDepartments.includes(dept)?includedDepartments.filter(d=>d!==dept):[...includedDepartments,dept];
    editInput(()=>{
      setSelectedDepartments(next);
      setExtras(a=>a.filter(e=>next.includes(items.find(i=>itemKey(i)===itemKey(e))?.department)));
      setRequests(a=>a.filter(r=>next.includes(items.find(i=>itemKey(i)===itemKey(r))?.department)));
    });
  }
  const recipe=doc.recipes[dish]||{yield:1,approved:false,lines:[]};
  const updateRecipe=patch=>editDoc(d=>({...d,recipes:{...d.recipes,[dish]:{...recipe,...patch,approved:false}}}));
  async function importMenu(file) {
    if(!file)return;
    try{
      const rows=await readTemplate(file);
      if(rows[0]?.map(s=>s.trim().toLowerCase()).join(',')!=='date,meal,dish')throw Error('Use Date, Meal, Dish headers.');
      const records=rows.slice(1).filter(r=>r[2]?.trim()).map(([date,meal,dish])=>({date:date?.trim(),meal:meals.find(m=>m.toLowerCase()===meal?.trim().toLowerCase()),dish:dish?.trim()}));
      if(!records.length||records.some(r=>!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||Number.isNaN(Date.parse(r.date))||new Date(r.date).toISOString().slice(0,10)!==r.date||!r.meal||r.dish.length>180))throw Error('Check dates, meals and dish names.');
      if(new Set(records.map(r=>[r.date,r.meal,r.dish.toLowerCase()].join('|'))).size!==records.length)throw Error('Duplicate date, meal and dish rows. Remove duplicates before uploading.');
      setImported(records);setMessage('Review the imported rows and enter a new menu name.');
    }catch(e){setImported(null);setMessage(e.message);}
  }
  function confirmImport(){
    if(!imported||!newName.trim()||doc.menus[newName.trim()])return setMessage('Enter a unique menu name.');
    const weeks={};
    for(const r of imported){
      const day=(new Date(r.date+'T12:00:00Z').getUTCDay()+6)%7;
      const base=plus(r.date,-day);
      if(!weeks[base])weeks[base]=blank();
      weeks[base][r.meal][day].push(r.dish);
    }
    const entries=Object.entries(weeks).sort(([a],[b])=>a.localeCompare(b));
    const additions=Object.fromEntries(entries.map(([date,m])=>[newName.trim()+' · '+date,m]));
    if(Object.keys(additions).some(n=>doc.menus[n]||n.length>120))return setMessage('A weekly name already exists or is too long. Choose a different name.');
    const dates=Object.fromEntries(entries.map(([date])=>[newName.trim()+' · '+date,date]));
    editDoc(d=>({...d,menus:{...d.menus,...additions},menuDates:{...d.menuDates,...dates}}));
    setMenu(Object.keys(additions)[0]);setStart(entries[0][0]);setNewName('');setImported(null);
    setMessage('Imported '+entries.length+' weekly menus. Save the library to keep them.');
  }
  function menuTemplate(){
    if(!start||Number.isNaN(Date.parse(start)))return setMessage('Choose a valid date first.');
    const first=templatePeriod==='Month'?start.slice(0,7)+'-01':start;
    const dates=[];
    for(let n=0;n<35;n++){
      const date=plus(first,n);
      if(templatePeriod==='Day'&&n>0)break;
      if(templatePeriod==='Week'&&n>6)break;
      if(templatePeriod==='Month'&&date.slice(0,7)!==first.slice(0,7))break;
      dates.push(date);
    }
    downloadTemplate('menu-template',{title:'Menu planning',headers:['Date','Meal','Dish'],rows:dates.flatMap(d=>meals.map(m=>[d,m,''])),editable:[2],widths:[18,20,42],lists:{1:meals},instructions:['Enter one dish per row. Repeat the date and meal for additional dishes.','Dates use YYYY-MM-DD. Add rows for additional dishes.']});
  }
  async function importRecipes(file){
    if(!file)return;
    try{
      const rows=await readTemplate(file);
      if(rows[0]?.map(x=>x.trim().toLowerCase()).join(',')!=='dish,batch_portions,ingredient,quantity,unit')throw Error('Use the downloaded recipe template headers.');
      const parsed=rows.slice(1).filter(r=>r.some(x=>x.trim())).map(([dish,yieldQty,ingredient,qty,unit])=>{
        const matches=kitchen.filter(i=>i.name.trim().toLowerCase()===ingredient?.trim().toLowerCase()&&i.unit.toLowerCase()===unit?.trim().toLowerCase());
        return {dish:dish?.trim(),yield:Number(yieldQty),ingredient:ingredient?.trim(),qty:Number(qty),unit:unit?.trim(),item:matches.length===1?Number(matches[0].id):null};
      });
      if(!parsed.length||parsed.some(r=>!r.dish||r.dish.length>180||!Number.isFinite(r.yield)||r.yield<=0||!Number.isFinite(r.qty)||r.qty<=0))throw Error('Fill in dish, batch portions, ingredient, quantity and unit for every row.');
      setRecipeImport(parsed);setMessage('Review recipe rows and resolve unmatched ingredients before importing.');
    }catch(e){setRecipeImport(null);setMessage(e.message);}
  }
  function confirmRecipes(){
    if(!recipeImport||recipeImport.some(r=>!r.item))return setMessage('Resolve all ingredient matches first.');
    const grouped={};
    for(const r of recipeImport){
      if(!grouped[r.dish])grouped[r.dish]={yield:r.yield,approved:false,lines:[]};
      if(grouped[r.dish].yield!==r.yield)return setMessage('Batch portions must be consistent for each dish.');
      if(grouped[r.dish].lines.some(l=>l.item===r.item))return setMessage('Duplicate ingredient in '+r.dish+'.');
      grouped[r.dish].lines.push({item:r.item,qty:r.qty});
    }
    if(Object.keys(grouped).some(d=>doc.recipes[d])&&!window.confirm('Replace the existing recipes for matching dish names?'))return;
    editDoc(d=>({...d,recipes:{...d.recipes,...grouped}}));setRecipeImport(null);
    setMessage('Recipes imported as unapproved drafts. Verify quantities and save the library.');
  }
  async function importShopping(file){
    if(!file)return;
    try{
      const rows=await readTemplate(file);
      if(rows[0]?.map(x=>x.trim().toLowerCase()).join(',')!=='source,id,item,unit,buy,price')throw Error('Use the downloaded shopping template.');
      const parsed=rows.slice(1).filter(r=>r[4]!==''&&r[4]!=null).map(([source,id,name,unit,buy,price])=>{
        const item=items.find(i=>i.source_table===source&&String(i.id)===id);
        if(!item||item.unit!==unit||item.name!==name||!Number.isFinite(Number(buy))||Number(buy)<0||!Number.isFinite(Number(price))||Number(price)<0||price==='')throw Error('Check item IDs, units, quantities and prices.');
        return {item,qty:Number(buy),price:Number(price)};
      });
      if(!parsed.length||new Set(parsed.map(r=>itemKey(r.item))).size!==parsed.length)throw Error('Enter unique shopping lines.');
      setShoppingImport(parsed);
    }catch(e){setShoppingImport(null);setMessage(e.message);}
  }
  function confirmShopping(){
    if(!shoppingImport||!result||sent)return;
    if(shoppingImport.some(r=>!includedDepartments.includes(r.item.department)))return setMessage('Include the relevant departments before importing these lines.');
    const next={...overrides},more=[...extras];
    for(const {item,qty,price} of shoppingImport){
      const key=itemKey(item);
      if(result.lines.some(l=>itemKey(l)===key))next[key]={qty,price};
      else more.push({source_table:item.source_table,id:Number(item.id),qty,price});
    }
    setOverrides(next);setExtras(more);setShoppingImport(null);setNeedsCalc(true);setReady(false);
    setMessage('Shopping changes imported for review. Recalculate before saving.');
  }
  const visible=items.filter(i=>department==='All departments'||i.department===department);
  const countKey=i=>i.source_table+':'+i.id;
  async function importCounts(file){
    if(!file)return;
    try{
      const rows=await readTemplate(file);
      if(rows[0]?.join(',')!=='Source,ID,Item,Unit,Recorded,Actual')throw Error('Use the downloaded count template.');
      const parsed=rows.slice(1).filter(r=>r[5]!=='').map(r=>{
        const item=items.find(i=>i.source_table===r[0]&&String(i.id)===r[1]);
        if(!item||item.unit!==r[3]||!Number.isFinite(Number(r[5]))||Number(r[5])<0)throw Error('Unknown item, unit or invalid count.');
        return {item,actual:Number(r[5]),previous:Number(r[4])};
      });
      if(!parsed.length)throw Error('No actual counts found.');setCountImport(parsed);
    }catch(e){setMessage(e.message);}
  }
  async function postCounts() {
    if(dirty)return setMessage('Save the menu and recipe library before posting counts.');
    const lines=countImport ? countImport.map(({item,actual,previous})=>({source_table:item.source_table,id:item.id,actual,previous})):
      visible.filter(i=>counts[countKey(i)]!==undefined&&counts[countKey(i)]!=='').map(i=>({source_table:i.source_table,id:i.id,actual:Number(counts[countKey(i)]),previous:Number(i.quantity)}));
    if(!lines.length)return setMessage('Enter at least one actual count.');
    if(!window.confirm('Post '+lines.length+' physical counts to live stock?'))return;
    setBusy(true);
    try{await api.post('/kitchen-planning/counts',{date:countDate,label:countLabel,lines});setCounts({});setCountImport(null);await reload();setMessage('Physical count saved.');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  async function showSpend(p){
    setBusy(true);
    try{const [s,r]=await Promise.all([api.get('/kitchen-planning/plans/'+p.id+'/spend'),api.get('/kitchen-planning/receipts')]);
      setSpend({...s,id:p.id});setReceipts(r.receipts);setReceiptChoice('');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  async function deletePlan(p){
    if(!window.confirm('Delete this budget and its unpurchased draft shopping list?'))return;
    setBusy(true);
    try{
      await api.delete('/kitchen-planning/plans/'+p.id);
      setPlans(a=>a.filter(x=>x.id!==p.id));
      if(planId===p.id){setPlanId(null);setSent(null);setResult(null);}
      setSpend(null);setMessage('Budget deleted.');
    }catch(e){error(e);}finally{setBusy(false);}
  }
  async function linkReceipt(){
    if(!receiptChoice||!spend)return;
    setBusy(true);
    try{await api.post('/kitchen-planning/plans/'+spend.id+'/receipts',{receipt_id:Number(receiptChoice)});
      const s=await api.get('/kitchen-planning/plans/'+spend.id+'/spend');setSpend({...s,id:spend.id});setReceiptChoice('');setMessage('Receipt linked.');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  async function downloadPdf(path,name){
    try{const blob=await api.get('/kitchen-planning/'+path,{responseType:'blob'});
      const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name+'.pdf';a.click();URL.revokeObjectURL(url);}
    catch(e){error(e);}
  }
  const downloadBudget=id=>downloadPdf('plans/'+id+'/pdf','Swiss-Side-budget-'+id);
  function print(kind){setPrintKind(kind);setTimeout(()=>window.print(),100);}
  const menuData=doc.menus[menu];
  const menuRows=()=>[['Date','Meal','Dish'],...meals.flatMap(m=>days.flatMap((_,i)=>(menuData?.[m]?.[i]||[]).filter(Boolean).map(d=>[plus(start,i),m,d])))];
  const editInput=fn=>{fn();invalidate();};
  const itemKey=i=>i.source_table+':'+i.id;
  const addExtra=()=>{
    const item=items.find(i=>itemKey(i)===extraChoice);
    if(!item||extras.some(e=>itemKey(e)===extraChoice))return;
    if(!includedDepartments.includes(item.department))return setMessage('Include this department first.');
    editInput(()=>setExtras(a=>[...a,{source_table:item.source_table,id:Number(item.id),qty:1,price:null}]));
    setExtraChoice('');
  };
  const updateExtra=(index,patch)=>editInput(()=>setExtras(a=>a.map((e,i)=>i===index?{...e,...patch}:e)));
  const addLowStock=()=>{
    const suggestions=items.filter(i=>includedDepartments.includes(i.department)&&i.department!=='Kitchen'&&Number(i.auto_reorder_enabled)===1 &&
      Number(i.quantity)<Number(i.reorder_level) && Number(i.reorder_target)>Number(i.quantity) &&
      !extras.some(e=>itemKey(e)===itemKey(i))).map(i=>({source_table:i.source_table,id:Number(i.id),qty:quantity(Number(i.reorder_target)-Number(i.quantity)),price:null}));
    if(!suggestions.length)return setMessage('No additional non-kitchen items are below their configured reorder levels.');
    editInput(()=>setExtras(a=>[...a,...suggestions]));setMessage('Low-stock suggestions added. Review quantities before sending.');
  };
  const confirmShares=()=>{
    const all={...rates};
    meals.forEach(m=>days.forEach((_,i)=>(menuData?.[m]?.[i]||[]).forEach((d,j)=>{if(d.trim())all[m+':'+i+':'+j]??=100;})));
    editInput(()=>setRates(all));
  };
  return <main className="space-y-5 pb-10">
    {!countsOnly&&<header className="space-y-2"><p className="text-xs font-black uppercase tracking-widest text-[#A0604E]">Kitchen operations</p><h1 className="text-3xl font-black">Weekly shopping & menus</h1><p className="text-sm text-slate-500">Plan meals, review ingredient requirements and save a shopping list.</p>{preview&&<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Local preview · Sample inventory and recipes. Changes stay in this browser.</p>}</header>}
    {!countsOnly&&<nav className="flex flex-wrap gap-2">{['Weekly budget','Menu calendar','Recipes','Saved budgets'].map(t=><button key={t} className={tab===t?primary:secondary} onClick={()=>setTab(t)}>{t}</button>)}</nav>}
    {message&&<div role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{message} <button className="ml-2 font-bold" onClick={()=>setMessage('')}>Dismiss</button></div>}
    {loading ? <p>Loading library and inventory…</p> : <>
    {dirty&&<div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 p-3 text-sm"><span>Library has unsaved changes.</span><button disabled={busy} className={primary} onClick={saveLibrary}>Save library</button></div>}
    {!countsOnly&&tab==='Menu calendar'&&<section className={card}><h2 className="text-xl font-black">Menu calendar</h2>
      <Label name="Saved menu"><select className={field} value={menu} onChange={e=>changeMenu(e.target.value)}><option value="">Select a menu</option>{Object.keys(doc.menus).map(m=><option key={m}>{m}</option>)}</select></Label>
      <Label name="New menu name"><input className={field} value={newName} onChange={e=>setNewName(e.target.value)} placeholder="January 2027 · Week 1"/></Label>
      <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>addMenu()}>Create blank week</button><button disabled={!menuData} className={secondary} onClick={()=>addMenu(menuData)}>Copy selected</button>
      {Object.entries(december).map(([w,m])=><button key={w} className={secondary} onClick={()=>{const n='December 2026 · Week '+w;if(doc.menus[n])return setMessage('This menu already exists.');editDoc(d=>({...d,menus:{...d.menus,[n]:structuredClone(m)}}));setMenu(n);setMessage('December menu imported as an editable draft. Review spelling and recipes.');}}>Import December W{w}</button>)}</div>
      {menuData&&<><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>Meal</th>{days.map(d=><th key={d}>{d}</th>)}</tr></thead><tbody>{meals.map(m=><tr key={m} className="border-t align-top"><th className="p-2">{m}</th>{days.map((d,i)=><td key={d} className="min-w-36 p-2"><textarea aria-label={m+' '+d} className="w-full rounded border p-2" rows={8} value={menuData[m][i].join('\n')} onChange={e=>{const lines=e.target.value.split('\n');editDoc(doc=>({...doc,menus:{...doc.menus,[menu]:{...doc.menus[menu],[m]:doc.menus[menu][m].map((v,j)=>j===i?lines:v)}}}));}}/></td>)}</tr>)}</tbody></table></div>
      <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>print('menu')}>Print menu</button><button disabled={dirty} className={secondary} onClick={()=>downloadPdf('menu-pdf?name='+encodeURIComponent(menu),'Swiss-Side-menu')}>Download saved menu PDF</button><button className={secondary} onClick={()=>download('menu.csv',menuRows())}>Export menu CSV</button></div></>}
      <div className="rounded-xl border p-4 space-y-3">
      <h3 className="font-bold">Import a menu</h3>
      <p className="text-sm text-slate-600">Choose a period and date, download the Excel template, and enter one dish per row. Keep the headers and use YYYY-MM-DD dates. Upload and review before saving.</p>
      <Label name="Template period"><select className={field} value={templatePeriod} onChange={e=>setTemplatePeriod(e.target.value)}>{['Day','Week','Month'].map(p=><option key={p}>{p}</option>)}</select></Label>
      <Label name="Date in the period"><input className={field} type="date" value={start} onChange={e=>setStart(e.target.value)}/></Label>
      <button className={secondary} onClick={menuTemplate}>Download template</button>
      <Label name="Upload completed menu"><input type="file" accept=".xlsx,.csv" onChange={e=>importMenu(e.target.files[0])}/></Label>
      {imported&&<div><div className="max-h-48 overflow-auto">{imported.map((r,i)=><p key={i}>{r.date} · {r.meal} · {r.dish}</p>)}</div><button className={primary} onClick={confirmImport}>Import using new menu name above</button></div>}
      </div>
      <button disabled={!dirty||busy} className={primary} onClick={saveLibrary}>Save library</button>
    </section>}
    {!countsOnly&&tab==='Recipes'&&<section className={card}><h2 className="text-xl font-black">Recipe library</h2>
      <Label name="Dish"><select className={field} value={dish} onChange={e=>setDish(e.target.value)}><option value="">Select a dish</option>{[...new Set([...allDishes,...Object.keys(doc.recipes)])].sort().map(d=><option key={d}>{d}</option>)}</select></Label>
      {dish&&<><Label name="Batch yield in portions"><input className={field} type="number" min="1" value={recipe.yield} onChange={e=>updateRecipe({yield:Math.max(1,Number(e.target.value))})}/></Label>
      {recipe.lines.map((l,i)=><div key={i} className="grid grid-cols-[1fr_100px_auto] gap-2"><select className={field} value={l.item} onChange={e=>updateRecipe({lines:recipe.lines.map((v,j)=>j===i?{...v,item:Number(e.target.value)}:v)})}>{kitchen.map(x=><option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</select>
      <input className={field} type="number" min="0" step="any" value={l.qty} onChange={e=>updateRecipe({lines:recipe.lines.map((v,j)=>j===i?{...v,qty:Number(e.target.value)}:v)})}/>
      <button className={secondary} onClick={()=>updateRecipe({lines:recipe.lines.filter((_,j)=>i!==j)})}>Remove</button></div>)}
      <button disabled={!kitchen.length} className={secondary} onClick={()=>updateRecipe({lines:[...recipe.lines,{item:Number(kitchen[0].id),qty:0}]})}>Add inventory ingredient</button>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={recipe.approved} disabled={!recipe.lines.length||recipe.lines.some(l=>!(l.qty>0))} onChange={e=>editDoc(d=>({...d,recipes:{...d.recipes,[dish]:{...recipe,approved:e.target.checked}}}))}/> Chef verified batch quantities and yield</label>
      <p className="text-xs text-slate-500">Enter the total amount for the batch in the existing item's stock unit. Register missing ingredients in Kitchen first.</p></>}
      <div className="space-y-3 rounded-xl border p-4">
        <h3 className="font-bold">Recipe CSV</h3>
        <p className="text-sm text-slate-600">Use one row per ingredient. Enter the same batch portions for each row of a dish and match the Kitchen item name and unit exactly. Imported recipes require verification.</p>
        <button className={secondary} onClick={()=>downloadTemplate('recipe-template',{title:'Recipe library',headers:['Dish','Batch_portions','Ingredient','Quantity','Unit'],rows:allDishes.map(d=>[d,'','','','']),editable:[0,1,2,3,4],widths:[36,20,32,18,18],instructions:['Enter one ingredient per row. Repeat dish and batch portions for each ingredient.','Use the exact kitchen item name and stock unit. Review matches before saving.']})}>Download recipe template</button>
        <Label name="Upload recipe workbook"><input type="file" accept=".xlsx,.csv" onChange={e=>importRecipes(e.target.files[0])}/></Label>
        {recipeImport&&<><div className="max-h-56 overflow-auto">{recipeImport.map((r,i)=><p key={i} className={r.item?'text-sm':'text-sm text-amber-700'}>{r.dish} · {r.ingredient} · {r.qty} {r.unit} · {r.item?'Matched':'Unmatched'}</p>)}</div>
        <button className={primary} disabled={recipeImport.some(r=>!r.item)} onClick={confirmRecipes}>Confirm recipe import</button></>}
      </div>
      <button disabled={!dirty||busy} className={primary} onClick={saveLibrary}>Save library</button>
    </section>}
    {!countsOnly&&tab==='Weekly budget'&&<section className="space-y-4">
      <div className={card}><h2 className="text-xl font-black">1 · Week and guests</h2>
      <p className="text-sm text-slate-600">Latest count session · {sessions.length?sessions.reduce((a,s)=>s.counted_on>a?s.counted_on:a,''):'No count recorded'}. Check that the ingredients were counted recently before approving.</p>
      <div className="grid gap-3 md:grid-cols-3">
      <Label name="Shopping list name"><input className={field} value={name} onChange={e=>setName(e.target.value)}/></Label>
      <Label name="Menu"><select className={field} value={menu} disabled={!!sent} onChange={e=>changeMenu(e.target.value)}><option value="">Select menu</option>{Object.keys(doc.menus).map(m=><option key={m}>{m}</option>)}</select></Label>
      <Label name="Monday of planning week"><input className={field} type="date" disabled={!!doc.menuDates?.[menu]} value={start} onChange={e=>editInput(()=>setStart(e.target.value))}/></Label></div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={fullBoard} onChange={e=>editInput(()=>setFullBoard(e.target.checked))}/> Full board</label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Label name="Staff meals per service"><input className={field} type="number" min="0" max="1000" value={staffMeals} onChange={e=>editInput(()=>setStaffMeals(Math.max(0,Math.min(1000,Math.floor(Number(e.target.value))))))}/></Label>
        <Label name="Preparation buffer (%)"><input className={field} type="number" min="0" max="100" value={buffer} onChange={e=>editInput(()=>setBuffer(Math.max(0,Math.min(100,Number(e.target.value)))))}/></Label>
      </div>
      <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>editInput(()=>{setGuests(Array(7).fill(30));setCovers(days.map(()=>[30,30,30]));})}>Full occupancy · 30</button>
      <button className={secondary} onClick={()=>{const n=Number(window.prompt('Guests per day (0–30)',String(guests[0])));if(Number.isInteger(n)&&n>=0&&n<=30)editInput(()=>{setGuests(Array(7).fill(n));setCovers(days.map(()=>[n,n,n]));});}}>Apply same guests</button></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{days.map((d,i)=><Label key={d} name={d}><input className={field} type="number" min="0" max="30" value={guests[i]} onChange={e=>editInput(()=>{const n=Math.max(0,Math.min(30,Number(e.target.value)));setGuests(a=>a.map((v,j)=>i===j?n:v));setCovers(a=>a.map((v,j)=>i===j?[n,n,n]:v));})}/></Label>)}</div>
      {!fullBoard&&days.map((d,i)=><div key={d} className="grid grid-cols-3 gap-2"><strong className="col-span-3">{d}</strong>{meals.map((m,j)=><Label key={m} name={m}><input className={field} type="number" min="0" value={covers[i][j]} onChange={e=>editInput(()=>setCovers(a=>a.map((v,k)=>k===i?v.map((n,h)=>h===j?Math.max(0,Number(e.target.value)):n):v)))}/></Label>)}</div>)}
      </div>
      <div className={card}><h2 className="text-xl font-black">2 · Dish servings</h2><p className="text-sm text-slate-500">Default is 100% of meal covers. Adjust buffet selection for each dish, then confirm the shares.</p>
      {menuData?days.map((d,i)=><details key={d} className="rounded-xl border p-3"><summary className="cursor-pointer font-bold">{d}</summary>
      {meals.map(m=><div key={m} className="mt-2"><strong>{m}</strong>{menuData[m][i].map((x,j)=>{const k=m+':'+i+':'+j;return x&&<div key={k} className="flex items-center justify-between gap-2 border-b py-1 text-sm"><span>{x}</span><label>Share % <input className="w-20 rounded border p-1" type="number" min="0" max="1000" value={rates[k]??100} onChange={e=>editInput(()=>setRates(v=>({...v,[k]:Math.max(0,Number(e.target.value))})))}/></label></div>;})}</div>)}</details>):<p>Create or select a menu first.</p>}
      {menuData&&<button className={secondary} onClick={confirmShares}>Confirm all displayed serving shares</button>}
      {menuData&&<div className="space-y-2 border-t pt-3"><h3 className="font-bold">Extra shopping items</h3><p className="text-xs text-slate-500">Add approved quantities for other departments or items outside the menu.</p>
        <div className="flex flex-wrap gap-3">{departmentNames.map(d=><label key={d} className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={includedDepartments.includes(d)} disabled={d==='Kitchen'} onChange={()=>toggleDepartment(d)}/>{d}</label>)}</div>
        <div className="flex flex-wrap gap-2"><select className={field} value={extraChoice} onChange={e=>setExtraChoice(e.target.value)}><option value="">Choose inventory item</option>{items.map(i=><option key={itemKey(i)} value={itemKey(i)}>{i.department} · {i.name} ({i.unit})</option>)}</select><button className={secondary} onClick={addExtra}>Add item</button><button className={secondary} onClick={addLowStock}>Add low-stock suggestions</button></div>
        {extras.map((e,i)=>{const item=items.find(x=>itemKey(x)===itemKey(e));return <div key={itemKey(e)} className="flex flex-wrap items-center gap-2 text-sm"><span>{item?.department} · {item?.name} ({item?.unit})</span><Label name="Buy"><input className="w-24 rounded border p-1" type="number" min="0" step="any" value={e.qty} onChange={ev=>updateExtra(i,{qty:Math.max(0,Number(ev.target.value))})}/></Label>
        <Label name="Price per unit"><input className="w-24 rounded border p-1" type="number" min="0" step="any" placeholder={String(item?.unit_price??'')} value={e.price??''} onChange={ev=>updateExtra(i,{price:ev.target.value===''?null:Math.max(0,Number(ev.target.value))})}/></Label>
        <button onClick={()=>editInput(()=>setExtras(a=>a.filter((_,j)=>i!==j)))}>Remove</button></div>;})}
      </div>}
      <div className="space-y-3 border-t pt-3">
        <h3 className="font-bold">Include open requests</h3>
        <p className="text-xs text-slate-600">Match each request to an inventory item. Enter the additional quantity needed beyond the calculated budget.</p>
        <div className="grid gap-2 md:grid-cols-3">
          <select className={field} value={requestChoice} onChange={e=>setRequestChoice(e.target.value)}><option value="">Select request</option>
          {openRequests.filter(r=>!requests.some(x=>x.request_id===Number(r.id))).map(r=><option key={r.id} value={r.id}>{r.urgency} · {r.department} · {r.item}</option>)}</select>
          <select className={field} value={requestItem} onChange={e=>setRequestItem(e.target.value)}><option value="">Match inventory item</option>
          {items.map(i=><option key={itemKey(i)} value={itemKey(i)}>{i.department} · {i.name} ({i.unit})</option>)}</select>
          <input className={field} type="number" min="0" step="any" placeholder="Additional quantity" value={requestQty} onChange={e=>setRequestQty(e.target.value)}/>
        </div>
        <button className={secondary} onClick={addRequest}>Include request</button>
        {requests.map(r=><div key={r.request_id} className="flex flex-wrap gap-3 text-sm"><span>Request #{r.request_id} · {items.find(i=>itemKey(i)===itemKey(r))?.name} · {r.qty} additional</span>
          <button className="underline" onClick={()=>editInput(()=>setRequests(a=>a.filter(x=>x.request_id!==r.request_id)))}>Remove</button></div>)}
      </div>
      <button disabled={!menu||dirty||busy||!!sent} className={primary} onClick={calculate}>Calculate budget</button></div>
      {result&&<div className={card}><h2 className="text-xl font-black">3 · Review shopping estimate</h2>
      {result.incomplete&&<div className="rounded-xl bg-amber-50 p-3 text-sm">Incomplete estimate. {result.missing.length} dishes need verified recipes. {result.unreviewed?.length||0} serving shares need confirmation. Check missing prices.</div>}
      {result.missing.length>0&&<details><summary className="cursor-pointer font-bold">Missing recipes</summary>{result.missing.map(d=><button key={d} className="mr-2 text-sm underline" onClick={()=>{setDish(d);setTab('Recipes');}}>{d}</button>)}</details>}
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Ingredient','Needed','Stock','Buy','Price','Cost'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>
      {result.lines.map(l=><tr key={itemKey(l)} className="border-t"><td className="p-2"><button className="font-bold underline" onClick={()=>setExpanded(expanded===itemKey(l)?null:itemKey(l))}>{l.department} · {l.name}</button>
      {expanded===itemKey(l)&&<div className="text-xs">{l.sources.map((s,i)=><p key={i}>{days[s.day]} {s.meal} · {s.dish} · {quantity(s.qty)} {l.unit}</p>)}</div>}</td><td>{quantity(l.need)} {l.unit}</td><td>{l.stock}</td>
      {['qty','price'].map(k=><td key={k}><input className="w-20 rounded border p-1" disabled={!!sent} type="number" min="0" step="any" value={overrides[itemKey(l)]?.[k]??overrides[l.id]?.[k]??(k==='qty'?quantity(l.buy):l.price??'')} onChange={e=>{const v=e.target.value===''?null:Math.max(0,Number(e.target.value));setOverrides(o=>({...o,[itemKey(l)]:{...o[itemKey(l)],[k]:v}}));setNeedsCalc(true);setReady(false);}}/></td>)}<td>{money(l.cost)}</td></tr>)}
      </tbody></table></div>
      <strong className="block text-xl">{result.incomplete?'Known subtotal':'Estimated purchase'} · {money(result.total)}</strong>
      {result.menu_cost!=null&&<p className="text-sm text-slate-600">Estimated value of menu ingredients · {money(result.menu_cost)}</p>}
      {!sent&&<details className="rounded-xl border p-3">
        <summary className="cursor-pointer font-bold">Edit shopping quantities by CSV</summary>
        <p className="my-2 text-sm text-slate-600">Download the current lines, edit Buy and Price only, then upload and review. Omitted lines remain unchanged.</p>
        <button className={secondary} onClick={()=>downloadTemplate('shopping-template',{title:'Weekly shopping budget',headers:['Source','ID','Item','Unit','Buy','Price'],rows:result.lines.map(l=>[l.source_table,l.id,l.name,l.unit,l.buy,l.price]),editable:[4,5],widths:[24,14,36,18,18,18],instructions:['Edit Buy and Price only. Prices are in KES per stock unit.','Keep source, ID, item and unit unchanged. Upload to review changes.']})}>Download shopping template</button>
        <Label name="Upload completed shopping workbook"><input type="file" accept=".xlsx,.csv" onChange={e=>importShopping(e.target.files[0])}/></Label>
        {shoppingImport&&<><div>{shoppingImport.map(r=><p key={itemKey(r.item)} className="text-sm">{r.item.name} · {r.qty} {r.item.unit} · {money(r.price)}</p>)}</div>
        <button className={primary} onClick={confirmShopping}>Apply reviewed changes</button></>}
      </details>}
      <p className="text-xs text-slate-500">Change quantities and prices using the fields, then calculate again. Stock and prices are refreshed when saving.</p>
      {needsCalc&&<button className={primary} disabled={busy} onClick={calculate}>Recalculate edited estimate</button>}
      <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>print('budget')}>Print budget / PDF</button><button className={secondary} onClick={()=>download('shopping.csv',[['Item','Unit','Buy','Price','Cost'],...result.lines.map(l=>[l.name,l.unit,quantity(l.buy),l.price,l.cost])])}>Export shopping CSV</button>
      {!sent&&<><button disabled={busy||needsCalc} className={primary} onClick={()=>savePlan()}>Save budget</button><label className="flex gap-2 text-sm"><input type="checkbox" disabled={needsCalc} checked={ready} onChange={e=>setReady(e.target.checked)}/> Reviewed</label><button disabled={busy||needsCalc||!ready||result.incomplete} className={primary} onClick={()=>savePlan(true)}>Send to Needs</button></>}
      {sent&&(preview?<span className="text-sm font-bold">Sample list sent to preview Needs · #{sent}</span>:<Link className={primary} to={"/needs?list="+sent}>Open Needs · #{sent}</Link>)}</div></div>}
    </section>}
    {tab==='Stock counts'&&<section className={card}><h2 className="text-xl font-black">Physical stock counts</h2>
      <div className="grid gap-3 md:grid-cols-3"><Label name="Count date"><input type="date" className={field} value={countDate} onChange={e=>setCountDate(e.target.value)}/></Label>
      <Label name="Reference"><input className={field} value={countLabel} onChange={e=>setCountLabel(e.target.value)}/></Label>
      <Label name="Department"><select className={field} value={department} onChange={e=>{setDepartment(e.target.value);setCountImport(null);}}>{['All departments',...new Set(items.map(i=>i.department))].map(d=><option key={d}>{d}</option>)}</select></Label></div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Item</th><th>Recorded</th><th>Actual</th></tr></thead><tbody>{visible.map(i=><tr key={countKey(i)} className="border-t"><td className="p-2">{i.department} · {i.name} ({i.unit})</td><td>{i.quantity}</td><td><input className="w-24 rounded border p-2" type="number" min="0" step="any" placeholder="Blank" value={counts[countKey(i)]??''} onChange={e=>setCounts(c=>({...c,[countKey(i)]:e.target.value}))}/></td></tr>)}</tbody></table></div>
      <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>print('count')}>Print count sheet</button><button className={secondary} onClick={()=>downloadPdf('count-pdf?department='+encodeURIComponent(department),'Swiss-Side-count')}>Download count PDF</button><button className={secondary} onClick={()=>downloadTemplate('stock-count',{title:'Physical stock count',headers:['Source','ID','Item','Unit','Recorded','Actual'],rows:visible.map(i=>[i.source_table,i.id,i.name,i.unit,i.quantity,'']),editable:[5],widths:[24,14,36,18,18,18],instructions:['Enter the physically counted quantity in Actual. Enter 0 for an empty item.','Leave uncounted items blank. Review before posting to live stock.']})}>Download count Excel</button></div>
      <Label name="Upload completed count workbook"><input type="file" accept=".xlsx,.csv" onChange={e=>importCounts(e.target.files[0])}/></Label>
      {countImport&&<div><strong>Imported counts for review</strong>{countImport.map((r,i)=><p key={i}>{r.item.name} · {r.previous} → {r.actual} {r.item.unit}</p>)}<button className={secondary} onClick={()=>setCountImport(null)}>Discard import</button></div>}
      <button disabled={busy} className={primary} onClick={postCounts}>Review & post counts</button>
      <details><summary className="cursor-pointer font-bold">Count history</summary>{sessions.map(s=><p key={s.id}>{s.counted_on} · {s.reference_label} · {s.lines?.length} items</p>)}</details>
    </section>}
    {!countsOnly&&tab==='Saved budgets'&&<section className={card}><h2 className="text-xl font-black">Saved budgets</h2>{plans.length===0&&<p>No budgets saved yet.</p>}
      {plans.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3"><div><strong>{p.name}</strong><p className="text-xs">{p.inputs.starts_on} · {money(p.snapshot.total)} · {p.shopping_list_id?'Sent to Needs':'Draft'}</p></div><button className={secondary} onClick={()=>resume(p)}>Open</button><button className={secondary} onClick={()=>downloadBudget(p.id)}>PDF</button><button disabled={busy} className={secondary} onClick={()=>showSpend(p)}>Spend report</button><button disabled={busy} className="text-sm font-bold text-red-700" onClick={()=>deletePlan(p)}>Delete draft</button></div>)}
      {spend&&<div className="space-y-3 rounded-xl border p-4"><h3 className="font-bold">{spend.name} · Spending</h3><p>Planned {money(spend.planned)} · Linked posted receipts {money(spend.actual)} · Difference {money(spend.variance)}</p>
      {spend.incomplete&&<p className="text-amber-700">Actual spending is incomplete until relevant KES receipts are linked and posted.</p>}
      {spend.receipts.map(r=><p key={r.id} className="text-sm">{r.receipt_title||r.supplier_name} · {r.status} · {r.currency} {r.total}</p>)}
      <div className="flex flex-wrap gap-2"><select className={field} value={receiptChoice} onChange={e=>setReceiptChoice(e.target.value)}><option value="">Choose receipt</option>{receipts.filter(r=>r.status!=='cancelled').map(r=><option key={r.id} value={r.id}>{r.receipt_title||r.supplier_name||'Receipt'} · {r.status}</option>)}</select><button className={secondary} disabled={busy||!receiptChoice} onClick={linkReceipt}>Link receipt</button></div></div>}
      <button className={primary} onClick={()=>{setPlanId(null);setName('Weekly shopping');setOverrides({});setExtras([]);invalidate();setTab('Weekly budget');}}>New budget</button>
    </section>}
    </>}
    {printKind&&createPortal(<div className="kitchen-print"><style>{'@media screen {.kitchen-print{display:none}} @media print {body>*:not(.kitchen-print){display:none!important}.kitchen-print{display:block!important;color:#000;font:12pt Arial}.kitchen-print tr{break-inside:avoid}}'}</style>
      <h1>{printKind==='budget'?name:printKind==='menu'?menu:countLabel}</h1>
      {printKind==='menu'&&menuRows().slice(1).map((r,i)=><p key={i}>{r.join(' · ')}</p>)}
      {printKind==='count'&&<><p>{countDate}</p>{visible.map(i=><p key={countKey(i)}>{i.department} · {i.name} ({i.unit}) · Actual __________</p>)}</>}
      {printKind==='budget'&&result&&<><p>{start} – {plus(start,6)}</p>{result.incomplete&&<p>Incomplete estimate</p>}{result.lines.map(l=><p key={itemKey(l)}>{l.name} · {quantity(l.buy)} {l.unit} · {money(l.cost)}</p>)}<strong>{money(result.total)}</strong></>}
    </div>,document.body)}
  </main>;
}
