import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import liveApi, { getApiErrorMessage } from '../lib/api';
import { previewApi } from '../lib/kitchenPlanningPreviewApi';
import { downloadTemplate } from '../lib/excelTemplates';
import DeleteConfirmModal from '../components/DeleteConfirmModal';
import SmartItemCombobox from '../components/SmartItemCombobox';
import { cloneMenuMonth, deleteDishEverywhere, deleteMenuWeek, removeMenuDish, swapMenuWeeks } from '../lib/menuOperations';

const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const meals=['Breakfast','Lunch','Dinner'];
const field='input-field min-w-0';
const primary='btn-primary px-4 py-2 text-sm disabled:opacity-50';
const secondary='btn-secondary px-4 py-2 text-sm disabled:opacity-50';
const card='system-card space-y-4 p-5';
const money=n=>'KES '+Number(n || 0).toLocaleString('en-KE',{maximumFractionDigits:2});
const quantity=n=>Number(Number(n || 0).toFixed(3));
const normalizedDishName=value=>String(value||'').trim().toLocaleLowerCase().replace(/\s+/g,' ');
const iso=d=>d.toISOString().slice(0,10);
const plus=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return iso(d);};
function monday() {const d=new Date();d.setUTCDate(d.getUTCDate()+(8-d.getUTCDay())%7 || 7);return iso(d);}
function weekStart(value) {const d=new Date(value+'T12:00:00Z');return plus(value,-((d.getUTCDay()+6)%7));}
const blank=()=>Object.fromEntries(meals.map(m=>[m,days.map(()=>[])]));
function Label({name,children}) {return <label className="block space-y-1 text-xs font-bold text-slate-600"><span>{name}</span>{children}</label>;}
export default function KitchenPlanning({preview=false, countsOnly=false}) {
  const api=import.meta.env.DEV&&preview ? previewApi : liveApi;
  const [tab,setTab]=useState(countsOnly?'Stock counts':'Weekly shopping');
  const [doc,setDoc]=useState({menus:{},recipes:{}});
  const [version,setVersion]=useState(0);
  const [dirty,setDirty]=useState(false);
  const [items,setItems]=useState([]);
  const [plans,setPlans]=useState([]);
  const [sessions,setSessions]=useState([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [deleteTarget,setDeleteTarget]=useState(null);
  const [contentDeleteTarget,setContentDeleteTarget]=useState(null);
  const [message,setMessage]=useState('');
  const [menu,setMenu]=useState('');
  const [newName,setNewName]=useState('');
  const [selectedMonth,setSelectedMonth]=useState('');
  const [monthToAdd,setMonthToAdd]=useState('');
  const [cloneSourceMonth,setCloneSourceMonth]=useState('');
  const [selectedDay,setSelectedDay]=useState(0);
  const [dish,setDish]=useState('');
  const [recipeContext,setRecipeContext]=useState(null);
  const [recipeScope,setRecipeScope]=useState('master');
  const [templates,setTemplates]=useState([]);
  const [templateName,setTemplateName]=useState('');
  const [selectedTemplate,setSelectedTemplate]=useState('');
  const [swapTarget,setSwapTarget]=useState('');
  const recipeEditorRef=useRef(null);
  const [dishSearch,setDishSearch]=useState('');
  const [start,setStart]=useState(monday);
  const [name,setName]=useState('Weekly shopping');
  const [newFolderName,setNewFolderName]=useState('');
  const [guestCount,setGuestCount]=useState(0);
  const [guestGroup,setGuestGroup]=useState('Main Camp');
  const [overrides,setOverrides]=useState({});
  const [extras,setExtras]=useState([]);
  const [selectedDepartments,setSelectedDepartments]=useState([]);
  const [extraSearch,setExtraSearch]=useState('');
  const [result,setResult]=useState(null);
  const [needsCalc,setNeedsCalc]=useState(false);
  const [planId,setPlanId]=useState(null);
  const [planDirty,setPlanDirty]=useState(false);
  const [sent,setSent]=useState(null);
  const [expanded,setExpanded]=useState(null);
  const [countDate,setCountDate]=useState(iso(new Date()));
  const [countLabel,setCountLabel]=useState('Friday stock count');
  const [department,setDepartment]=useState('All departments');
  const [counts,setCounts]=useState({});
  const [ready,setReady]=useState(false);
  const error=e=>setMessage(getApiErrorMessage(e,'The request could not be completed.'));
  async function reload() {
    setLoading(true);
    try {
      const [w,i,p,c,t]=await Promise.all([api.get('/kitchen-planning/workspace'),api.get('/kitchen-planning/inventory'),api.get('/kitchen-planning/plans'),api.get('/kitchen-planning/counts'),api.get('/kitchen-planning/week-templates').catch(()=>({templates:[]}))]);
      setDoc(w.document);setVersion(w.version);setDirty(false);setItems(i.items);setPlans(p.plans);setSessions(c.sessions);setTemplates(t.templates||[]);
      const selectedMenu=w.document.menus[menu]?menu:'';
      setMenu(selectedMenu);
      setSelectedMonth(selectedMenu?(w.document.menuFolders?.[selectedMenu]||w.document.menuDates?.[selectedMenu]?.slice(0,7)||'not-set'):'');
      if(w.document.menuDates?.[selectedMenu])setStart(w.document.menuDates[selectedMenu]);
      setResult(null);
      if(import.meta.env.DEV && preview && Object.keys(w.document.menus).length) {
        const selected=Object.keys(w.document.menus)[0], date=monday();
        const example=await api.post('/kitchen-planning/calculate',{menu:selected,starts_on:date,ends_on:plus(date,6),guests:Array(7).fill(20),covers:null,overrides:{},extras:[],workspace_version:w.version});
        setResult(example);
      }
    }catch(e){error(e);}finally{setLoading(false);}
  }
  useEffect(()=>{Promise.resolve().then(reload);},[]);
  useEffect(()=>{
    if(!dish||tab!=='Recipes')return;
    const frame=requestAnimationFrame(()=>recipeEditorRef.current?.scrollIntoView({behavior:'smooth',block:'center'}));
    return ()=>cancelAnimationFrame(frame);
  },[dish,tab]);
  const invalidate=()=>{if(sent)setPlanId(null);setResult(null);setNeedsCalc(false);setSent(null);setReady(false);};
  const editDoc=fn=>{setDoc(fn);setDirty(true);invalidate();};
  async function saveLibrary() {
    setBusy(true);
    try{const r=await api.put('/kitchen-planning/workspace',{document:doc,version});setVersion(r.version);setDirty(false);setMessage('Menus and recipes saved.');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  const inputs=()=>({menu,starts_on:start,ends_on:plus(start,6),guests:Array(7).fill(Math.max(0,Math.min(30,Math.floor(Number(guestCount)||0)))),guest_group_id:guestGroup,covers:null,overrides,extras,departments:['Kitchen',...selectedDepartments],workspace_version:version,location_id:localStorage.getItem('swiss_side_location_id')||'all'});
  async function calculate() {
    if(dirty)return setMessage('Save your menu and recipe changes before calculating.');
    if(!menu||!start||Number.isNaN(Date.parse(start)))return setMessage('Select a menu and start date.');
    setBusy(true);
    try{const r=await api.post('/kitchen-planning/calculate',inputs());setResult(r);setNeedsCalc(false);setReady(false);setMessage('Estimate updated using current stock.');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  async function savePlan(send=false) {
    if(dirty||!result||needsCalc)return setMessage('Save the library and calculate the current estimate first.');
    if(send && (!ready||result.incomplete))return setMessage('Complete the estimate and confirm review first.');
    setBusy(true);
    try {
      const r=await api.post('/kitchen-planning/plans',{id:planId,name,inputs:inputs(),ready:send,fingerprint:result.fingerprint});
      setPlanId(r.id);setResult(r.snapshot);setSent(r.shopping_list_id);setPlanDirty(false);
      const p=await api.get('/kitchen-planning/plans');setPlans(p.plans);
      setMessage(send?'Reviewed shopping list sent to Needs. List #'+r.shopping_list_id:'Estimate saved in this folder.');return r.id;
    }catch(e){error(e);return null;}finally{setBusy(false);}
  }
  async function createFolder(){
    const folderName=newFolderName.trim();
    if(!folderName)return setMessage('Enter a name for this week folder.');
    const week=monday();
    setBusy(true);
    try{
      const created=await api.post('/kitchen-planning/plans/draft',{name:folderName,starts_on:week});
      setPlanId(created.id);setName(folderName);setMenu('');setStart(week);setGuestCount(0);setGuestGroup('Main Camp');setSelectedDepartments([]);setOverrides({});setExtras([]);setSent(null);setResult(null);setNeedsCalc(false);setReady(false);setNewFolderName('');
      setPlanDirty(false);
      const p=await api.get('/kitchen-planning/plans');setPlans(p.plans);setMessage('Folder created. Add the week details inside it.');
    }catch(e){error(e);}finally{setBusy(false);}
  }
  async function saveProgress(){
    if(!planId)return;
    setBusy(true);
    try{
      const r=await api.put('/kitchen-planning/plans/'+planId+'/draft',{name,inputs:inputs()});
      setResult(null);setNeedsCalc(false);setReady(false);setPlanDirty(false);const p=await api.get('/kitchen-planning/plans');setPlans(p.plans);setMessage('Progress saved in “'+r.name+'”.');return true;
    }catch(e){error(e);return false;}finally{setBusy(false);}
  }
  function resume(p) {
    const i=p.inputs;setMenu(i.menu);setStart(i.starts_on);setGuestCount(Number(i.guests?.[0]||0));setGuestGroup(i.guest_group_id||'Main Camp');
    const oldDepts=i.departments?.filter(d=>d!=='Kitchen');
    const lineDepts=(i.extras||[]).map(line=>items.find(item=>itemKey(item)===itemKey(line))?.department).filter(d=>d&&d!=='Kitchen');
    setSelectedDepartments([...new Set(oldDepts??lineDepts)]);
    setOverrides(i.overrides||{});setExtras(i.extras||[]);setName(p.name);setPlanId(p.id);
    setSent(p.shopping_list_id);setResult(p.snapshot?.draft?null:p.snapshot);setNeedsCalc(!!i.menu&&!p.shopping_list_id);setReady(false);setPlanDirty(false);setTab('Weekly shopping');
      setMessage(p.shopping_list_id?'This folder’s shopping list is already in Needs.':p.snapshot?.draft?'Weekly folder opened. Continue the details inside it.':'Weekly folder opened. Update the estimate to use current stock and prices.');
  }
  const changeMenu=(m)=>{setMenu(m);if(doc.menuDates?.[m])setStart(doc.menuDates[m]);if(m)setSelectedMonth(doc.menuFolders?.[m]||doc.menuDates?.[m]?.slice(0,7)||'not-set');setSelectedDay(0);setOverrides({});setPlanDirty(true);invalidate();};
  const addMenu=(source=null)=>{
    const n=newName.trim();
    if(!n||doc.menus[n])return setMessage('Enter a unique menu name.');
    if(!start||Number.isNaN(Date.parse(start)))return setMessage('Choose a valid date for this menu.');
    const base=plus(start,-((new Date(start+'T12:00:00Z').getUTCDay()+6)%7));
    const month=selectedMonth||base.slice(0,7);
    editDoc(d=>({...d,menus:{...d.menus,[n]:structuredClone(source||blank())},menuDates:{...d.menuDates,[n]:base},menuFolders:{...(d.menuFolders||{}),[n]:month}}));setMenu(n);setSelectedMonth(month);setSelectedDay(0);setStart(base);setNewName('');setMessage('Week added. Save changes to keep it.');
  };
  const monthLabel=id=>{if(!id||id==='not-set')return 'Month not set';const [y,m]=id.split('-').map(Number);return new Date(y,m-1,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'});};
  const menuMonths=[...new Set([...Object.keys(doc.months||{}),...Object.keys(doc.menus).map(m=>doc.menuFolders?.[m]||doc.menuDates?.[m]?.slice(0,7)||'not-set')])].sort();
  const weeksInMonth=Object.keys(doc.menus).filter(m=>(doc.menuFolders?.[m]||doc.menuDates?.[m]?.slice(0,7)||'not-set')===selectedMonth);
  const addMonth=()=>{
    if(!monthToAdd)return setMessage('Choose the month you want to create.');
    if((doc.months||{})[monthToAdd])return setMessage('That month is already in the menu list.');
    const [y,m]=monthToAdd.split('-').map(Number);const mondayDate=weekStart(iso(new Date(Date.UTC(y,m-1,1))));
    editDoc(d=>({...d,months:{...(d.months||{}),[monthToAdd]:monthLabel(monthToAdd)}}));
    setSelectedMonth(monthToAdd);setMenu('');setStart(mondayDate);setSelectedDay(0);setMonthToAdd('');
    setMessage('Month folder added. Add its first week, then save changes.');
  };
  function clonePastMonth(){
    if(!selectedMonth||!cloneSourceMonth||cloneSourceMonth===selectedMonth)return setMessage('Choose a different month to copy.');
    const result=cloneMenuMonth(doc,cloneSourceMonth,selectedMonth,monthLabel(selectedMonth));
    if(!result.count)return setMessage('The selected month has no weeks to copy.');
    editDoc(()=>result.document);
    setMessage(`Copied ${result.count} week${result.count===1?'':'s'} from ${monthLabel(cloneSourceMonth)} into ${monthLabel(selectedMonth)}. Review the dates and save changes.`);
  }
  const allDishes=[...new Set(Object.values(doc.menus).flatMap(m=>meals.flatMap(x=>m[x].flat())))].filter(Boolean).sort();
  const recipeDishes=[...new Set([...allDishes,...Object.keys(doc.recipes)])].sort();
  const shownRecipes=recipeDishes.filter(d=>d.toLowerCase().includes(dishSearch.trim().toLowerCase()));
  const kitchen=items.filter(i=>i.department==='Kitchen'&&(i.item_type||'stocked')==='stocked');
  const departmentNames=[...new Set(items.map(i=>i.department).filter(d=>d&&d!=='Kitchen'))];
  const includedDepartments=['Kitchen',...selectedDepartments];
  function toggleDepartment(dept){
    const next=selectedDepartments.includes(dept)?selectedDepartments.filter(d=>d!==dept):[...selectedDepartments,dept];
    editInput(()=>{
      setSelectedDepartments(next);
      setExtras(a=>a.filter(e=>next.includes(items.find(i=>itemKey(i)===itemKey(e))?.department)));
    });
  }
  const recipeOverrideKey=recipeContext?[recipeContext.menu,recipeContext.meal,recipeContext.day,recipeContext.dishIndex].join('|'):'';
  const recipe=(recipeScope==='day'&&recipeContext?doc.menuOverrides?.[recipeOverrideKey]:null)||doc.recipes[dish]||{yield:1,approved:false,lines:[]};
  const updateRecipe=patch=>editDoc(d=>recipeScope==='day'&&recipeContext
    ?({...d,menuOverrides:{...(d.menuOverrides||{}),[recipeOverrideKey]:{...recipe,...patch,approved:false}}})
    :({...d,recipes:{...d.recipes,[dish]:{...recipe,...patch,approved:false}}}));
  function openDayRecipe(mealName,dishName,dishIndex){setDish(dishName);setRecipeContext({menu,meal:mealName,day:selectedDay,dishIndex});setRecipeScope('day');setTab('Recipes');}
  function switchRecipeScope(scope){
    if(scope==='master')setRecipeContext(null);
    setRecipeScope(scope);
  }
  async function saveWeekTemplate(){
    const cleanName=templateName.trim()||menu;
    if(!menuData||!cleanName)return setMessage('Enter a template name first.');
    setBusy(true);try{const result=await api.post('/kitchen-planning/week-templates',{name:cleanName,guest_group_id:guestGroup||'Main Camp',document:menuData});setTemplates(current=>[result.template,...current.filter(row=>row.id!==result.template.id)]);setTemplateName('');setMessage('Week template saved.');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  function applyWeekTemplate(){
    const template=templates.find(row=>Number(row.id)===Number(selectedTemplate));
    if(!template||!menu)return setMessage('Choose a saved week template.');
    if(!window.confirm(`Replace the menu in “${menu}” with “${template.name}”?`))return;
    editDoc(d=>{
      const prefix=menu+'|',menuOverrides={...(d.menuOverrides||{})};
      for(const key of Object.keys(menuOverrides))if(key.startsWith(prefix))delete menuOverrides[key];
      return {...d,menus:{...d.menus,[menu]:structuredClone(template.document)},menuOverrides};
    });setMessage(`Template “${template.name}” applied to ${menu}. Save changes to keep it.`);
  }
  function swapWeekContents(){
    if(!menu||!swapTarget||menu===swapTarget)return setMessage('Choose another week in this month to swap with.');
    editDoc(d=>swapMenuWeeks(d,menu,swapTarget));setMessage(`The menu contents and day-specific recipe edits in “${menu}” and “${swapTarget}” were swapped. Save changes to keep it.`);
  }
  const visible=items.filter(i=>(i.item_type||'stocked')==='stocked'&&(department==='All departments'||i.department===department));
  const countKey=i=>i.source_table+':'+i.id;
  async function postCounts() {
    if(dirty)return setMessage('Save your menu and recipe changes before saving counts.');
    const locationId=localStorage.getItem('swiss_side_location_id');
    if(!locationId||locationId==='all')return setMessage('Choose one building or Central Store from the top bar before saving a physical count.');
    const lines=visible.filter(i=>counts[countKey(i)]!==undefined&&counts[countKey(i)]!=='').map(i=>({source_table:i.source_table,id:i.id,actual:Number(counts[countKey(i)]),previous:Number(i.quantity)}));
    if(!lines.length)return setMessage('Enter at least one actual count.');
    if(!window.confirm('Post '+lines.length+' physical counts to live stock?'))return;
    setBusy(true);
    try{await api.post('/kitchen-planning/counts',{date:countDate,label:countLabel,location_id:Number(locationId),lines});setCounts({});await reload();setMessage('Stock count saved.');}
    catch(e){error(e);}finally{setBusy(false);}
  }
  async function deletePlan(p){
    if(!p)return;
    setBusy(true);
    try{
      await api.delete('/kitchen-planning/plans/'+p.id);
      setPlans(a=>a.filter(x=>x.id!==p.id));
      if(planId===p.id){setPlanId(null);setSent(null);setResult(null);}
      setDeleteTarget(null);setMessage('Weekly folder and its unused draft list deleted.');
    }catch(e){error(e);}finally{setBusy(false);}
  }
  function confirmContentDelete(){
    const target=contentDeleteTarget;
    if(!target)return;
    if(target.type==='day-dish'){
      editDoc(current=>removeMenuDish(current,target.menu,target.meal,target.day,target.index));
      setMessage(`Removed “${target.dish}” from ${days[target.day]}. Its master recipe is still available.`);
    }else if(target.type==='all-dish'){
      editDoc(current=>deleteDishEverywhere(current,target.dish));
      if(normalizedDishName(dish)===normalizedDishName(target.dish)){setDish('');setRecipeContext(null);}
      setMessage(`Deleted “${target.dish}” from all menus and removed its master recipe.`);
    }else if(target.type==='week'){
      editDoc(current=>deleteMenuWeek(current,target.menu));
      if(menu===target.menu)setMenu('');
      setMessage(`Deleted the menu week “${target.menu}”.`);
    }
    setContentDeleteTarget(null);
  }
  async function downloadPdf(path,name){
    try{const blob=await api.get('/kitchen-planning/'+path,{responseType:'blob'});
      const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name+'.pdf';document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('PDF download started.');}
    catch(e){error(e);}
  }
  async function downloadEstimatePdf(){
    if(!result||needsCalc)return setMessage('Update the estimate before downloading it.');
    const id=sent?planId:await savePlan(false);
    if(id)await downloadPdf('plans/'+id+'/pdf','Swiss-Side-weekly-shopping-'+id);
  }
  const menuData=doc.menus[menu];
  const editInput=fn=>{fn();setPlanDirty(true);invalidate();};
  const itemKey=i=>i.source_table+':'+i.id;
  const addExtra=item=>{
    if(!item||extras.some(e=>itemKey(e)===itemKey(item)))return;
    if(!includedDepartments.includes(item.department))return setMessage('Include this department first.');
    editInput(()=>setExtras(a=>[...a,{source_table:item.source_table,id:Number(item.id),qty:1,price:null}]));
    setExtraSearch('');
  };
  const updateExtra=(index,patch)=>editInput(()=>setExtras(a=>a.map((e,i)=>i===index?{...e,...patch}:e)));
  async function backToFolders(){
    if(planDirty&&!(await saveProgress()))return;
    setPlanId(null);setResult(null);setSent(null);setNeedsCalc(false);setPlanDirty(false);
  }
  const optionalItemResults=items.filter(i=>includedDepartments.includes(i.department)&&!extras.some(e=>itemKey(e)===itemKey(i))&&
    `${i.department} ${i.name} ${i.unit}`.toLowerCase().includes(extraSearch.trim().toLowerCase())).slice(0,12);
  return <main className="space-y-5 pb-10">
    {!countsOnly&&<header className="space-y-2"><p className="text-xs font-black uppercase tracking-widest text-[#A0604E]">Kitchen</p><h1 className="text-3xl font-black">Weekly shopping & menus</h1><p className="text-sm text-slate-500">Plan meals, check what is needed, and save a shopping list.</p>{import.meta.env.DEV&&preview&&<p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Local preview · Sample stock and recipes. Changes stay in this browser.</p>}</header>}
    {!countsOnly&&<nav className="flex flex-wrap gap-2">{['Weekly shopping','Menu calendar','Recipes'].map(t=><button key={t} className={tab===t?primary:secondary} onClick={()=>setTab(t)}>{t}</button>)}</nav>}
    {message&&<div role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{message} <button className="ml-2 font-bold" onClick={()=>setMessage('')}>Dismiss</button></div>}
    {loading ? <p>Loading menus, recipes and stock…</p> : <>
    {dirty&&<div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 p-3 text-sm"><span>Menu or recipe changes are not saved.</span><button disabled={busy} className={primary} onClick={saveLibrary}>Save changes</button></div>}
    {!countsOnly&&tab==='Menu calendar'&&<section className={card+' relative !overflow-visible'}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-black">Menu folders</h2><p className="text-sm text-slate-600">Open a month, then a week, then a day. You can add any number of weeks and give each one its own name.</p></div>{selectedMonth&&<button className={secondary} onClick={()=>{setSelectedMonth('');setMenu('');}}>All months</button>}</div>
      {!selectedMonth&&<><div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"><Label name="New month"><input className={field} type="month" value={monthToAdd} onChange={e=>setMonthToAdd(e.target.value)}/></Label><button className={secondary} disabled={!monthToAdd||!!(doc.months||{})[monthToAdd]} onClick={addMonth}>Create month</button></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{menuMonths.map(m=><button key={m} onClick={()=>{setSelectedMonth(m);setMenu('');setSelectedDay(0);}} className="rounded-xl border p-4 text-left hover:border-[#A0604E] hover:bg-[#FFFCFA]"><strong className="block">{monthLabel(m)}</strong><span className="mt-1 block text-sm text-slate-500">{Object.keys(doc.menus).filter(w=>(doc.menuFolders?.[w]||doc.menuDates?.[w]?.slice(0,7)||'not-set')===m).length} saved weeks</span></button>)}</div>
        {!menuMonths.length&&<p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No months yet. Create a month to start adding menu weeks.</p>}</>}
      {selectedMonth&&!menuData&&<div className="space-y-4"><div><p className="text-xs font-bold uppercase tracking-wide text-[#A0604E]">Month folder</p><h3 className="text-xl font-black">{monthLabel(selectedMonth)}</h3></div>
        <div className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_auto] sm:items-end"><Label name="Copy weeks from a past month"><select className={field} value={cloneSourceMonth} onChange={e=>setCloneSourceMonth(e.target.value)}><option value="">Choose a saved month</option>{menuMonths.filter(month=>month!==selectedMonth&&Object.keys(doc.menus).some(week=>(doc.menuFolders?.[week]||doc.menuDates?.[week]?.slice(0,7)||'not-set')===month)).map(month=><option key={month} value={month}>{monthLabel(month)}</option>)}</select></Label><button type="button" className={secondary} disabled={!cloneSourceMonth||busy} onClick={clonePastMonth}>Clone past month</button><p className="text-xs text-slate-500 sm:col-span-2">Copies the source month’s saved week menus into this month. It does not overwrite the source.</p></div>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"><Label name="Week name"><input className={field} value={newName} onChange={e=>setNewName(e.target.value)} placeholder="Type the week name"/></Label><Label name="Week starts"><input className={field} type="date" value={start} onChange={e=>setStart(weekStart(e.target.value))}/></Label><button className={primary} disabled={!newName.trim()} onClick={()=>addMenu()}>Add week</button></div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{weeksInMonth.map(w=><button key={w} type="button" onClick={()=>changeMenu(w)} className="rounded-xl border p-4 text-left hover:border-[#A0604E] hover:bg-[#FFFCFA]"><strong className="block">{w}</strong><span className="mt-1 block text-sm text-slate-500">Starts {doc.menuDates?.[w]||'date not set'}</span></button>)}</div>
        {!weeksInMonth.length&&<p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">This month has no weeks yet. Add the first week above.</p>}</div>}
      {menuData&&<div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#A0604E]">{monthLabel(selectedMonth)}</p><h3 className="text-xl font-black">{menu}</h3><p className="text-sm text-slate-500">Week starts {doc.menuDates?.[menu]||start}</p></div><button className={secondary} onClick={()=>setMenu('')}>Back to weeks</button></div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{days.map((d,i)=>{const count=meals.reduce((total,m)=>total+(menuData[m][i]||[]).filter(x=>x.trim()).length,0);return <button key={d} type="button" className={(selectedDay===i?primary:secondary)+' min-h-[68px] flex-col gap-0.5 text-center'} onClick={()=>setSelectedDay(i)}><span className="block">{d}</span><span className="block text-xs opacity-75">{plus(doc.menuDates?.[menu]||start,i)}</span><span className="block text-xs">{count} dish{count===1?'':'es'}</span></button>;})}</div>
        <div className="rounded-xl border p-4"><h4 className="mb-3 text-lg font-bold">{days[selectedDay]}</h4><div className="grid gap-3 md:grid-cols-3">{meals.map(m=><div key={m}><Label name={m}><textarea aria-label={m+' '+days[selectedDay]} className="min-h-36 w-full rounded-xl border border-slate-300 bg-white p-3 leading-6 focus:border-[#704538] focus:outline-none focus:ring-2 focus:ring-[#704538]/15" rows={5} value={menuData[m][selectedDay].join('\n')} placeholder="Type dishes here" onChange={e=>{const lines=e.target.value.split('\n');editDoc(doc=>{const previous=doc.menus[menu][m][selectedDay]||[],menuOverrides={...(doc.menuOverrides||{})},prefix=[menu,m,selectedDay].join('|')+'|';for(const key of Object.keys(menuOverrides)){if(!key.startsWith(prefix))continue;const index=Number(key.slice(prefix.length));if(String(previous[index]||'').trim().toLocaleLowerCase()!==String(lines[index]||'').trim().toLocaleLowerCase())delete menuOverrides[key];}return {...doc,menuOverrides,menus:{...doc.menus,[menu]:{...doc.menus[menu],[m]:doc.menus[menu][m].map((v,j)=>j===selectedDay?lines:v)}}};});}}/></Label><div className="mt-2 space-y-1">{(menuData[m][selectedDay]||[]).map((dishName,dishIndex)=>dishName.trim()?<div key={dishIndex} className="flex items-center gap-1 rounded-lg bg-[#FFF8F4] p-1"><button type="button" className="min-h-10 min-w-0 flex-1 rounded-md px-2 py-1.5 text-left text-xs font-bold text-[#704538] hover:bg-[#F7EEE9]" onClick={()=>openDayRecipe(m,dishName,dishIndex)}>Edit ingredients for {dishName}</button><button type="button" aria-label={'Remove '+dishName+' from '+days[selectedDay]} title="Remove this dish from this day" className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md text-red-700 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-400" onClick={()=>setContentDeleteTarget({type:'day-dish',menu,meal:m,day:selectedDay,index:dishIndex,dish:dishName})}><Trash2 size={16}/></button></div>:null)}</div></div>)}</div>
        <div className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"><Label name="Swap menu contents with another week"><select className={field} value={swapTarget} onChange={e=>setSwapTarget(e.target.value)}><option value="">Choose another week</option>{weeksInMonth.filter(week=>week!==menu).map(week=><option key={week} value={week}>{week}</option>)}</select></Label><span className="text-xs text-slate-500">This swaps the meals while keeping each week’s name and date.</span><button type="button" disabled={!swapTarget||busy} className={secondary} onClick={swapWeekContents}>Swap weeks</button></div>
        <div className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"><Label name="Saved week template"><select className={field} value={selectedTemplate} onChange={e=>setSelectedTemplate(e.target.value)}><option value="">Choose a saved template</option>{templates.map(template=><option key={template.id} value={template.id}>{template.name}</option>)}</select></Label><Label name="New template name"><input className={field} value={templateName} onChange={e=>setTemplateName(e.target.value)} placeholder={menu}/></Label><div className="flex gap-2"><button type="button" disabled={!selectedTemplate||busy} className={secondary} onClick={applyWeekTemplate}>Use template</button><button type="button" disabled={busy} className={secondary} onClick={saveWeekTemplate}>Save template</button></div></div></div>
        <div className="flex flex-wrap items-start gap-2"><details className="min-w-40"><summary className={primary+' cursor-pointer list-none'}>Download ▾</summary><div className="mt-2 grid min-w-40 rounded-xl border border-[#E7D9D1] bg-white p-1 shadow-sm"><button type="button" className="min-h-12 rounded-lg px-4 py-3 text-left text-sm font-bold text-[#704538] hover:bg-[#FFF8F3]" disabled={dirty} onClick={()=>downloadPdf('menu-pdf?name='+encodeURIComponent(menu),'Swiss-Side-menu')}>Download PDF</button><button type="button" className="min-h-12 rounded-lg px-4 py-3 text-left text-sm font-bold text-[#704538] hover:bg-[#FFF8F3]" onClick={()=>downloadTemplate('Swiss-Side-menu',{title:menu,details:['Month: '+monthLabel(selectedMonth),'Week: '+(doc.menuDates?.[menu]||start)],headers:['Day / Date','Breakfast','Lunch','Dinner'],rows:days.map((d,i)=>[d+' · '+plus(doc.menuDates?.[menu]||start,i),...meals.map(m=>(menuData[m][i]||[]).filter(Boolean).join('\n'))]),widths:[26,38,38,38],instructions:['Use this saved menu as your weekly reference.']})}>Download Excel</button></div></details>{dirty&&<button disabled={busy} className={primary} onClick={saveLibrary}>Save changes</button>}</div></div>}
    </section>}
    {!countsOnly&&tab==='Recipes'&&<section className={card}><h2 className="text-xl font-black">Recipes and dishes</h2>
      <p className="text-sm text-slate-600">Search for a dish, open it, then review or update the ingredients and amounts.</p>
      <Label name="Search dishes"><input className={field} type="search" value={dishSearch} onChange={e=>setDishSearch(e.target.value)} placeholder="Type part of a dish name"/></Label>
      {dish&&<div ref={recipeEditorRef} tabIndex={-1} className="scroll-mt-6 space-y-3 rounded-xl border border-[#E8DED9] bg-[#FFFCFA] p-4"><div><p className="text-xs font-bold uppercase tracking-wide text-[#A0604E]">Editing dish</p><h3 className="text-xl font-black">{dish}</h3><p className="text-sm text-slate-600">Choose whether this edit changes just this menu day or the master recipe used elsewhere.</p>{recipeContext&&<div className="mt-3 flex flex-wrap gap-2"><button type="button" className={recipeScope==='day'?primary:secondary} onClick={()=>switchRecipeScope('day')}>Update only {days[recipeContext.day]}</button><button type="button" className={recipeScope==='master'?primary:secondary} onClick={()=>switchRecipeScope('master')}>Update master recipe everywhere</button></div>}{recipeScope==='day'&&recipeContext&&<p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs">These ingredient changes apply only to {days[recipeContext.day]} in {recipeContext.menu}.</p>}</div><Label name="How many servings does this recipe make?"><input className={field} type="number" min="1" value={recipe.yield} onChange={e=>updateRecipe({yield:Math.max(1,Number(e.target.value))})}/></Label>
      <p className="text-sm font-bold text-slate-700">Ingredients used for this dish</p>
      {recipe.lines.map((l,i)=><div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_140px_auto] sm:items-end"><Label name="Kitchen ingredient"><SmartItemCombobox items={kitchen} department="Kitchen" value={kitchen.find(x=>Number(x.id)===Number(l.item))?.name||''} placeholder="Search Kitchen ingredients" onSelect={item=>updateRecipe({lines:recipe.lines.map((v,j)=>j===i?{...v,item:Number(item.id)}:v)})}/></Label>
      <Label name="Amount used"><input aria-label="Amount used" className={field} type="number" min="0" step="any" value={l.qty} onChange={e=>updateRecipe({lines:recipe.lines.map((v,j)=>j===i?{...v,qty:Number(e.target.value)}:v)})}/></Label>
      <button type="button" className={secondary} onClick={()=>updateRecipe({lines:recipe.lines.filter((_,j)=>j!==i)})}>Remove</button></div>)}
      <button type="button" disabled={!kitchen.length} className={secondary} onClick={()=>updateRecipe({lines:[...recipe.lines,{item:Number(kitchen[0].id),qty:0}]})}>Add Kitchen ingredient</button>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={recipe.approved} disabled={!recipe.lines.length||recipe.lines.some(l=>!(l.qty>0))} onChange={e=>updateRecipe({approved:e.target.checked})}/> A chef has checked these ingredient amounts and serving size</label>
      <p className="text-xs text-slate-500">Enter the amount of each ingredient used to make the number of servings above. Add missing ingredients in Kitchen first.</p></div>}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{shownRecipes.map(d=>{const r=doc.recipes[d];const currentMonth=selectedMonth||new Date().toISOString().slice(0,7);const uses=Object.entries(doc.menus).reduce((total,[week,weekMenu])=>{const month=doc.menuFolders?.[week]||doc.menuDates?.[week]?.slice(0,7);if(month!==currentMonth)return total;return total+meals.reduce((count,meal)=>count+weekMenu[meal].flat().filter(item=>item.trim().toLocaleLowerCase()===d.toLocaleLowerCase()).length,0);},0);const similar=Object.keys(doc.recipes).filter(name=>name!==d&&name.toLocaleLowerCase().includes(dishSearch.trim().toLocaleLowerCase())&&dishSearch.trim().length>=3);return <article key={d} className={"rounded-xl border p-3 transition "+(dish===d?"border-[#A0604E] bg-[#FFF8F4] shadow-sm ring-2 ring-[#A0604E]/20":"border-slate-200 bg-white hover:border-[#A0604E]")}><button type="button" aria-pressed={dish===d} onClick={()=>{setDish(d);setRecipeContext(null);setRecipeScope('master');}} className="block w-full rounded-lg text-left focus:outline-none focus:ring-2 focus:ring-[#A0604E]"><strong className="block text-base">{d}</strong><span className="mt-1 block text-xs text-slate-500">{r?r.lines.length+" ingredients · makes "+r.yield+" servings":"Recipe details not entered"} · Used {uses}x this month</span><span className={"mt-2 inline-block rounded-full px-2 py-1 text-xs font-bold "+(r?.approved?"bg-emerald-50 text-emerald-800":"bg-amber-50 text-amber-800")}>{r?.approved?"Chef checked":"Needs a recipe check"}</span>{similar.length>0&&<span className="mt-2 block text-[11px] text-amber-800">Check for a similarly named dish: {similar.slice(0,2).join(', ')}</span>}</button><button type="button" className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-200 px-3 text-xs font-bold text-red-700 hover:bg-red-50" onClick={()=>setContentDeleteTarget({type:'all-dish',dish:d})}><Trash2 size={15}/>Delete dish everywhere</button></article>;})}</div>
      {!shownRecipes.length&&<p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No dishes match that search. Add the dish in a menu first, then come back here to enter its ingredients.</p>}
      <button disabled={!dirty||busy} className={primary} onClick={saveLibrary}>Save changes</button>
    </section>}
    {!countsOnly&&tab==='Weekly shopping'&&!planId&&<section className={card}><h2 className="text-xl font-black">Weekly shopping folders</h2><p className="text-sm text-slate-600">Create one folder for each week. Open it to enter the menu, guest numbers, and shopping items. Saved folders stay here so you can return to them.</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"><Label name="New folder name"><input className={field} value={newFolderName} onChange={e=>setNewFolderName(e.target.value)} placeholder="For example, January week 1" onKeyDown={e=>{if(e.key==='Enter')createFolder();}}/></Label><button disabled={busy||!newFolderName.trim()} className={primary} onClick={createFolder}>Create folder</button></div>
      <div className="divide-y rounded-xl border">{plans.length?plans.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div className="min-w-48 flex-1"><strong className="text-base">{p.name}</strong><p className="text-xs text-slate-500">{p.inputs?.starts_on||'Week not set'} · {p.snapshot?.draft?'In progress':money(p.snapshot?.total)} · {p.shopping_list_id?'Shopping list sent':'Not sent yet'}</p></div><button className={secondary} onClick={()=>resume(p)}>Open folder</button><button type="button" disabled={busy} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50" onClick={()=>setDeleteTarget(p)}>Delete</button></div>):<p className="p-4 text-sm text-slate-500">No weekly folders yet.</p>}</div>
    </section>}
    {!countsOnly&&tab==='Weekly shopping'&&!!planId&&<section className="space-y-4">
      <div className={card}><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#A0604E]">Weekly folder</p><h2 className="text-xl font-black">{name}</h2></div><button className={secondary} disabled={busy} onClick={backToFolders}>All folders</button></div>
      <p className="text-sm text-slate-600">Choose the week’s menu, enter guest numbers for each day, then select any extra departments needed. Latest stock count: {sessions.length?sessions.reduce((a,s)=>s.counted_on>a?s.counted_on:a,''):'No count recorded'}.</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      <Label name="Folder name"><input className={field} value={name} disabled={!!sent} onChange={e=>{setName(e.target.value);setPlanDirty(true);}}/></Label>
      <Label name="Menu week"><select className={field} value={menu} disabled={!!sent} onChange={e=>changeMenu(e.target.value)}><option value="">Choose a saved menu week</option>{Object.keys(doc.menus).map(m=><option key={m} value={m}>{m} · {doc.menuDates?.[m]||'date not set'}</option>)}</select></Label>
      <Label name="Guest group / location"><input className={field} maxLength={80} value={guestGroup} disabled={!!sent} onChange={e=>editInput(()=>setGuestGroup(e.target.value))} placeholder="Main Camp" /></Label></div>
      {menu&&<p className="text-sm text-slate-600">Week dates: {start} to {plus(start,6)}</p>}
      <div className="max-w-sm"><Label name="Expected guests for this week (up to 30)"><input className={field} type="number" min="0" max="30" step="1" disabled={!!sent} value={guestCount} onChange={e=>editInput(()=>setGuestCount(Math.max(0,Math.min(30,Math.floor(Number(e.target.value)||0)))))}/></Label><p className="mt-2 text-xs text-slate-500">This number is used for every meal on each day of the selected week.</p></div>
      <div className={card}><h2 className="text-xl font-black">2 · Optional departments</h2>
        <p className="text-sm text-slate-600">Menu ingredients are calculated from Kitchen stock. Select other departments only when this shopping list also needs them.</p>
        {departmentNames.length?<div className="flex flex-wrap gap-3">{departmentNames.map(d=><label key={d} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
          <input type="checkbox" checked={selectedDepartments.includes(d)} disabled={!!sent} onChange={()=>toggleDepartment(d)}/>{d}</label>)}</div>:<p className="text-sm text-slate-500">No other departments have registered items.</p>}
        <Label name="Search for an item to add"><input className={field} type="search" disabled={!!sent} value={extraSearch} onChange={e=>setExtraSearch(e.target.value)} placeholder="Type an item name or department"/></Label>
        {extraSearch.trim()&&<div className="max-h-56 overflow-y-auto rounded-xl border">{optionalItemResults.length?optionalItemResults.map(i=><button type="button" key={itemKey(i)} onClick={()=>addExtra(i)} className="flex w-full items-center justify-between gap-3 border-b px-3 py-2 text-left text-sm last:border-0 hover:bg-[#FFF8F3]"><span>{i.department} · {i.name} ({i.unit})</span><span className="font-bold text-[#704538]">Add</span></button>):<p className="p-3 text-sm text-slate-500">No matching items in the selected departments.</p>}</div>}
        {extras.map((e,i)=>{const item=items.find(x=>itemKey(x)===itemKey(e));return <div key={itemKey(e)} className="grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_120px_150px_auto] sm:items-end"><span className="font-semibold">{item?.department} · {item?.name} ({item?.unit})</span><Label name="Buy quantity"><input className={field} disabled={!!sent} type="number" min="0" step="any" value={e.qty} onChange={ev=>updateExtra(i,{qty:Math.max(0,Number(ev.target.value))})}/></Label>
        <Label name="Price per unit (KES)"><input className={field} disabled={!!sent} type="number" min="0" step="any" placeholder={String(item?.unit_price??'')} value={e.price??''} onChange={ev=>updateExtra(i,{price:ev.target.value===''?null:Math.max(0,Number(ev.target.value))})}/></Label>
        {!sent&&<button className="text-sm font-bold text-red-700" onClick={()=>editInput(()=>setExtras(a=>a.filter((_,j)=>j!==i)))}>Remove</button>}</div>;})}
      </div>
      <div className="flex flex-wrap gap-2"><button disabled={busy||!!sent} className={secondary} onClick={saveProgress}>Save progress</button><button disabled={!menu||dirty||busy||!!sent} className={primary} onClick={calculate}>Calculate shopping estimate</button></div></div>
      {result&&<div className={card+' relative z-10 !overflow-visible'}><h2 className="text-xl font-black">3 · Review shopping estimate</h2>
      {result.incomplete&&<div className="rounded-xl bg-amber-50 p-3 text-sm">Estimate needs review. {result.missing.length>0&&`${result.missing.length} menu dish(es) need a checked recipe or a working ingredient link. `}{result.lines.some(l=>l.buy>0&&!(l.price>0))&&'Add the missing item prices. '}{!result.lines.length&&'No ingredient amounts were found; check the guest count and menu.'}</div>}
      {result.missing.length>0&&<details><summary className="cursor-pointer font-bold">Dishes needing a recipe check</summary>{result.missing.map(d=><button key={d} className="mr-2 text-sm underline" onClick={()=>{setDish(d);setTab('Recipes');}}>{d}</button>)}</details>}
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Ingredient','Needed','Stock','Buy','Price','Cost'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>
      {result.lines.map(l=><tr key={itemKey(l)} className="border-t"><td className="p-2"><button className="font-bold underline" onClick={()=>setExpanded(expanded===itemKey(l)?null:itemKey(l))}>{l.department} · {l.name}</button>
      {expanded===itemKey(l)&&<div className="text-xs">{l.sources.map((s,i)=><p key={i}>{days[s.day]} {s.meal} · {s.dish} · {quantity(s.qty)} {l.unit}</p>)}</div>}</td><td>{quantity(l.need)} {l.unit}</td><td>{l.stock}</td>
      {['qty','price'].map(k=><td key={k}><input className="w-20 rounded border p-1" disabled={!!sent} type="number" min="0" step="any" value={overrides[itemKey(l)]?.[k]??overrides[l.id]?.[k]??(k==='qty'?quantity(l.buy):l.price??'')} onChange={e=>{const v=e.target.value===''?null:Math.max(0,Number(e.target.value));setOverrides(o=>({...o,[itemKey(l)]:{...o[itemKey(l)],[k]:v}}));setPlanDirty(true);setNeedsCalc(true);setReady(false);}}/></td>)}<td>{money(l.cost)}</td></tr>)}
      </tbody></table></div>
      <strong className="block text-xl">{result.incomplete?'Known subtotal':'Estimated purchase'} · {money(result.total)}</strong>
      {result.menu_cost!=null&&<p className="text-sm text-slate-600">Estimated value of menu ingredients · {money(result.menu_cost)}</p>}
      <p className="text-xs text-slate-500">Edit the amount to buy or the price, then update the estimate. Stock and prices are checked again when you save.</p>
      {needsCalc&&<button className={primary} disabled={busy} onClick={calculate}>Update estimate</button>}
      <div className="flex flex-wrap items-start gap-2"><details className="min-w-40"><summary className={primary+' cursor-pointer list-none'}>Download ▾</summary><div className="mt-2 grid min-w-40 rounded-xl border border-[#E7D9D1] bg-white p-1 shadow-sm"><button type="button" className="min-h-12 rounded-lg px-4 py-3 text-left text-sm font-bold text-[#704538] hover:bg-[#FFF8F3]" onClick={downloadEstimatePdf}>Download PDF</button><button type="button" className="min-h-12 rounded-lg px-4 py-3 text-left text-sm font-bold text-[#704538] hover:bg-[#FFF8F3]" onClick={()=>downloadTemplate('Swiss-Side-shopping-list',{title:name,details:['Week: '+start+' to '+plus(start,6),'Expected guests: '+guestCount+' each day'],headers:['Department','Item','Unit','Amount to buy','Price (KES)','Line total (KES)'],rows:result.lines.map(l=>[l.department,l.name,l.unit,quantity(l.buy),l.price,l.cost]),widths:[24,36,16,20,20,20],instructions:['Reviewed copy of this weekly shopping estimate.','The working shopping list is in Needs after you send it there.']})}>Download Excel</button></div></details>
      {!sent&&<><button disabled={busy||needsCalc} className={secondary} onClick={()=>savePlan()}>Save estimate</button><label className="flex gap-2 text-sm"><input type="checkbox" disabled={needsCalc} checked={ready} onChange={e=>setReady(e.target.checked)}/> I checked this list</label><button disabled={busy||needsCalc||!ready||result.incomplete} className={primary} onClick={()=>savePlan(true)}>Create shopping list in Needs</button><p className="w-full text-xs text-slate-500">Copies the reviewed items, amounts, and prices to Needs as a draft shopping list. It does not change stock.</p></>}
      {sent&&(preview?<span className="text-sm font-bold">Sample list sent to preview Needs · #{sent}</span>:<Link className={primary} to={"/needs?list="+sent}>Open Needs · #{sent}</Link>)}</div></div>}
    </section>}
    {tab==='Stock counts'&&<section className={card}><h2 className="text-xl font-black">Physical stock counts</h2>
      <div className="grid gap-3 md:grid-cols-3"><Label name="Count date"><input type="date" className={field} value={countDate} onChange={e=>setCountDate(e.target.value)}/></Label>
      <Label name="Reference"><input className={field} value={countLabel} onChange={e=>setCountLabel(e.target.value)}/></Label>
      <Label name="Department"><select className={field} value={department} onChange={e=>setDepartment(e.target.value)}>{['All departments',...new Set(items.filter(i=>(i.item_type||'stocked')==='stocked').map(i=>i.department))].map(d=><option key={d}>{d}</option>)}</select></Label></div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Item</th><th>Recorded</th><th>Actual</th></tr></thead><tbody>{visible.map(i=><tr key={countKey(i)} className="border-t"><td className="p-2">{i.department} · {i.name} ({i.unit})</td><td>{i.quantity}</td><td><input className="w-24 rounded border p-2" type="number" min="0" step="any" placeholder="Blank" value={counts[countKey(i)]??''} onChange={e=>setCounts(c=>({...c,[countKey(i)]:e.target.value}))}/></td></tr>)}</tbody></table></div>
      <p className="text-sm text-slate-600">Enter the physical amount you counted. Leave an item blank if you did not count it.</p>
      <button disabled={busy} className={primary} onClick={postCounts}>Check & save counts</button>
      <details><summary className="cursor-pointer font-bold">Count history</summary>{sessions.map(s=><p key={s.id}>{s.counted_on} · {s.reference_label} · {s.lines?.length} items</p>)}</details>
    </section>}
    </>}
    <DeleteConfirmModal isOpen={!!deleteTarget} title={deleteTarget?'Delete “'+deleteTarget.name+'”?':'Delete weekly folder'} loading={busy} onClose={()=>{if(!busy)setDeleteTarget(null);}} onConfirm={()=>deletePlan(deleteTarget)} />
    <DeleteConfirmModal isOpen={!!contentDeleteTarget} title={contentDeleteTarget?.type==='day-dish'?`Remove “${contentDeleteTarget.dish}” from ${days[contentDeleteTarget.day]}?`:contentDeleteTarget?.type==='all-dish'?`Delete “${contentDeleteTarget.dish}” from all menus and recipes?`:'Delete item'} loading={busy} onClose={()=>{if(!busy)setContentDeleteTarget(null);}} onConfirm={confirmContentDelete} />
  </main>;
}
