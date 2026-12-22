import { useMemo, useState } from 'react';
import menuSeed from '../data/decemberMenu.json';

const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const meals = ['Breakfast','Lunch','Dinner'];
const initialItems = [
  {id:1,name:'Rice',unit:'kg',stock:8,price:240,department:'Kitchen'},
  {id:2,name:'Eggs',unit:'pcs',stock:24,price:15,department:'Kitchen'},
  {id:3,name:'Milk',unit:'L',stock:6,price:95,department:'Kitchen'},
  {id:4,name:'Cooking oil',unit:'L',stock:3,price:260,department:'Kitchen'},
  {id:5,name:'Beef',unit:'kg',stock:2,price:650,department:'Kitchen'},
  {id:6,name:'Laundry detergent',unit:'L',stock:4,price:210,department:'Laundry'},
];
const sampleRecipes = {
  'Boiled eggs': {yield:1,approved:false,lines:[{item:2,qty:1}]},
  'Steamed rice': {yield:10,approved:false,lines:[{item:1,qty:0.8}]},
  'Plain rice': {yield:10,approved:false,lines:[{item:1,qty:0.8}]},
};
const menuDishes = Object.values(menuSeed).flatMap(m=>Object.values(m).flat(2));
const initialRecipes = Object.fromEntries(Object.entries(sampleRecipes).map(([name,recipe])=>[
  menuDishes.find(d=>d.toLowerCase()===name.toLowerCase()) || name,
  {...recipe, approved:true}
]));
const normalize = s => String(s || '').trim().toLowerCase();
const title = s => s.trim().replace(/^./, c => c.toUpperCase());
const money = n => 'KES ' + Number(n || 0).toLocaleString('en-KE',{maximumFractionDigits:2});
const num = n => Number(Number(n || 0).toFixed(3));
const key = 'swiss-kitchen-planning-preview-v1';
function fresh() {
  return {menus:Object.fromEntries(Object.entries(menuSeed).map(([w,m]) => ['December 2026 · Week '+w,m])),
    items:initialItems,recipes:initialRecipes,plans:[],counts:[],receipts:[]};
}
function load() { try { return JSON.parse(localStorage.getItem(key)) || fresh(); } catch { return fresh(); } }
function download(name, rows) {
  const csv = rows.map(row => row.map(v => '"'+String(v ?? '').replaceAll('"','""')+'"').join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const a = document.createElement('a'); a.href=url; a.download=name; a.click(); URL.revokeObjectURL(url);
}
function parseCSV(text) {
  const rows=[]; let row=[], cell='', quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"') { if(quoted && text[i+1]==='"'){cell+='"';i++;} else quoted=!quoted; }
    else if(c===',' && !quoted){row.push(cell);cell='';}
    else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(Boolean))rows.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(quoted) throw Error('Unclosed CSV quotation mark.');
  row.push(cell);if(row.some(Boolean))rows.push(row);return rows;
}
const field = 'input-field min-w-0';
const primary = 'btn-primary px-4 py-2 text-sm';
const secondary = 'btn-secondary px-4 py-2 text-sm';
const card = 'system-card p-5 space-y-4';
function Label({name,children}) { return <label className="block space-y-1 text-xs font-bold text-slate-600"><span>{name}</span>{children}</label>; }
function PrintButton({label}) { return <button className={secondary} onClick={()=>window.print()}>{label || 'Print / Save as PDF'}</button>; }

export default function KitchenPlanningPreview() {
  const [db,setDb] = useState(load);
  const [tab,setTab] = useState('Weekly budget');
  const [menu,setMenu] = useState(Object.keys(db.menus)[0]);
  const [guests,setGuests] = useState(Array(7).fill(20));
  const [fullBoard,setFullBoard] = useState(true);
  const [covers,setCovers] = useState(days.map(()=>[20,20,20]));
  const [selected,setSelected] = useState(null);
  const [notice,setNotice] = useState('');
  const [planName,setPlanName] = useState('December shopping');
  const [overrides,setOverrides] = useState({});
  const [rates,setRates] = useState({});
  const [recipeName,setRecipeName] = useState(Object.keys(initialRecipes)[0]);
  const [newName,setNewName] = useState('');
  const [countValues,setCountValues] = useState({});
  const [countDate,setCountDate] = useState(new Date().toISOString().slice(0,10));
  const [receipt,setReceipt] = useState({item:1,qty:1,size:1,total:''});
  const [receiptRows,setReceiptRows] = useState([]);
  const [importRows,setImportRows] = useState([]);
  const [showPrint,setShowPrint] = useState('');
  const change = fn => setDb(old => { const next=fn(old); localStorage.setItem(key,JSON.stringify(next)); return next; });
  const dishes = useMemo(()=>[...new Set(Object.values(db.menus).flatMap(m=>Object.values(m).flat(2)))].sort(),[db.menus]);
  const getRecipe = name => db.recipes[name] || {yield:1,approved:false,lines:[]};
  const setRecipe = (name,recipe) => change(d=>({...d,recipes:{...d.recipes,[name]:recipe}}));
  const mealCovers = (day,meal) => fullBoard ? guests[day] : covers[day][meal];
  const plan = useMemo(()=>{
    const demand={}, missing=new Set();
    const schedule=db.menus[menu] || {};
    meals.forEach((meal,mi)=>days.forEach((day,di)=>(schedule[meal]?.[di] || []).forEach((dish,index)=>{
      const n=fullBoard ? guests[di] : covers[di][mi];
      if(!n)return;
      const rate=rates[[meal,di,index].join(':')] ?? 1;
      const portions=n*Number(rate);
      if(!portions)return;
      const r=db.recipes[dish];
      if(!r || !r.approved || !(r.yield>0) || !r.lines.length) {missing.add(dish);return;}
      r.lines.forEach(l=>{
        const item=db.items.find(i=>i.id===Number(l.item));
        if(!item || !(l.qty>0)){missing.add(dish);return;}
        const qty=Number(l.qty)*portions/Number(r.yield);
        const entry=demand[item.id] ||= {item,need:0,sources:[]};
        entry.need+=qty;entry.sources.push({label:day+' '+meal+' · '+dish,qty});
      });
    })));
    return {lines:Object.values(demand).map(e=>({...e,buy:Math.max(0,Number(overrides[e.item.id]?.qty ?? Math.max(0,e.need-Number(e.item.stock)))),price:Number(overrides[e.item.id]?.price ?? e.item.price)})),missing:[...missing]};
  },[db,menu,guests,covers,fullBoard,rates,overrides]);
  const total=plan.lines.reduce((s,l)=>s+l.buy*l.price,0);
  const incomplete=plan.missing.length>0 || plan.lines.some(l=>l.price<=0);
  const savePlan=()=>{
    if(!planName.trim())return setNotice('Enter a shopping list name.');
    const snapshot={id:Date.now(),name:planName,menu,guests,covers,fullBoard,rates,overrides,lines:plan.lines,missing:plan.missing,total,saved:new Date().toISOString()};
    change(d=>({...d,plans:[snapshot,...d.plans]}));setNotice('Shopping list saved in this browser. Open Saved lists to resume.');
  };
  const resume=p=>{setMenu(p.menu);setGuests(p.guests);setCovers(p.covers);setFullBoard(p.fullBoard);setRates(p.rates);setOverrides(p.overrides);setPlanName(p.name);setTab('Weekly budget');setNotice('Opened saved list. Current inventory is used for recalculation.');};
  const exportPlan=()=>download('shopping-list.csv',[['Item','Department','Unit','Required','In stock','To buy','Price','Total'],...plan.lines.map(l=>[l.item.name,l.item.department,l.item.unit,num(l.need),l.item.stock,num(l.buy),l.price,num(l.buy*l.price)])]);
  const readImport=async file=>{
    if(!file)return;
    try {
      const rows=parseCSV((await file.text()).replace(/^\uFEFF/,''));
      if(rows[0]?.map(normalize).join(',')!=='date,meal,dish')throw Error('Use the template with Date, Meal, Dish columns.');
      const parsed=rows.slice(1).map(([date,meal,dish])=>({date,meal:title(meal || ''),dish:(dish || '').trim()}));
      if(!parsed.length || parsed.some(r=>!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||Number.isNaN(Date.parse(r.date))||!meals.includes(r.meal)||!r.dish))throw Error('Check dates, meal names and dishes.');
      setImportRows(parsed);setNotice('Review imported rows before confirming.');
    } catch(e){setNotice(e.message);}
  };
  const confirmImport=()=>{
    if(!newName.trim() || db.menus[newName.trim()])return setNotice('Enter a new unique menu name.');
    const m=Object.fromEntries(meals.map(x=>[x,days.map(()=>[])]));
    importRows.forEach(r=>{const d=(new Date(r.date+'T12:00:00Z').getUTCDay()+6)%7;m[r.meal][d].push(r.dish);});
    // Each menu represents one Monday to Sunday week.
    const weeks=new Set(importRows.map(r=>{const d=new Date(r.date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);}));
    if(weeks.size!==1)return setNotice('Import one Monday to Sunday week at a time.');
    change(d=>({...d,menus:{...d.menus,[newName.trim()]:m}}));setMenu(newName.trim());setNewName('');setImportRows([]);setNotice('Menu saved.');
  };
  const recipe=getRecipe(recipeName);
  const updateRecipe=changes=>setRecipe(recipeName,{...recipe,...changes,approved:false});
  const print=kind=>{setShowPrint(kind);setTimeout(()=>window.print(),100);};
  return <main className={'planning-preview mx-auto max-w-7xl space-y-5 p-4 md:p-8 '+(showPrint?'print-'+showPrint:'')}>
    <style>{'@media print {.planning-preview .screen-only {display:none!important} .planning-preview .print-only {display:block!important} .planning-preview {padding:0!important} .planning-preview .system-card {box-shadow:none!important;break-inside:avoid} }'}</style>
    <header className="screen-only"><p className="text-xs font-black uppercase tracking-widest text-[#A0604E]">Swiss Side · Local preview</p><h1 className="mt-2 text-3xl font-black">Kitchen & weekly shopping</h1><p className="mt-2 text-sm text-slate-500">Browser only. Sample stock and demonstration recipes. No live inventory changes. Sample recipes are marked approved to demonstrate the calculation.</p></header>
    <nav className="screen-only flex flex-wrap gap-2">{['Weekly budget','Menu calendar','Recipes','Stock counts','Receipts','Saved lists'].map(t=><button key={t} onClick={()=>{setTab(t);setShowPrint('');}} className={tab===t?primary:secondary}>{t}</button>)}</nav>
    {notice && <div className="screen-only rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{notice} <button onClick={()=>setNotice('')} className="ml-2 font-bold">Dismiss</button></div>}
    <div className="screen-only">
    {tab==='Weekly budget' && <div className="space-y-4">
      <section className={card}><h2 className="text-xl font-black">1 · Choose the week</h2>
        <div className="grid gap-3 md:grid-cols-2"><Label name="Shopping list name"><input className={field} value={planName} onChange={e=>setPlanName(e.target.value)}/></Label>
        <Label name="Menu"><select className={field} value={menu} onChange={e=>{setMenu(e.target.value);setRates({});setOverrides({});}}>{Object.keys(db.menus).map(m=><option key={m}>{m}</option>)}</select></Label></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fullBoard} onChange={e=>setFullBoard(e.target.checked)}/> Full board · all meals included</label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{days.map((day,i)=><Label key={day} name={day}><input className={field} type="number" min="0" max="30" value={guests[i]} onChange={e=>{const n=Math.min(30,Math.max(0,Number(e.target.value)));setGuests(a=>a.map((v,j)=>j===i?n:v));setCovers(a=>a.map((v,j)=>j===i?[n,n,n]:v));}}/></Label>)}</div>
        {!fullBoard && days.map((d,i)=><div key={d} className="grid grid-cols-3 gap-2"><strong className="col-span-3 text-sm">{d}</strong>{meals.map((m,j)=><Label key={m} name={m}><input className={field} type="number" min="0" value={covers[i][j]} onChange={e=>setCovers(a=>a.map((v,k)=>k===i?v.map((x,h)=>h===j?Math.max(0,Number(e.target.value)):x):v))}/></Label>)}</div>)}
      </section>
      <section className={card}><h2 className="text-xl font-black">2 · Review dish servings</h2><p className="text-sm text-slate-500">Default is one serving per guest per dish. Adjust the share for buffet choices.</p>
        {days.map((d,i)=><details key={d} className="rounded-xl border p-3"><summary className="cursor-pointer font-bold">{d}</summary>{meals.map((m,j)=><div key={m} className="mt-3"><h3 className="font-bold">{m} · {mealCovers(i,j)} covers</h3>{(db.menus[menu]?.[m]?.[i] || []).map((dish,k)=>{const rk=[m,i,k].join(':');return <div key={rk} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm"><span>{dish} {!db.recipes[dish]?.approved && <button className="ml-2 text-amber-700 underline" onClick={()=>{setRecipeName(dish);setTab('Recipes');}}>Set recipe</button>}</span><label>Share % <input className="w-16 rounded border p-1" type="number" min="0" value={num((rates[rk] ?? 1)*100)} onChange={e=>setRates(a=>({...a,[rk]:Math.max(0,Number(e.target.value))/100}))}/></label></div>;})}</div>)}</details>)}
      </section>
      <section className={card}><h2 className="text-xl font-black">3 · Shopping estimate</h2>
        {incomplete && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Incomplete estimate. {plan.missing.length} dishes need approved recipes. Check prices too.</p>}
        {plan.missing.length>0 && <details><summary className="cursor-pointer text-sm font-bold">Missing recipes</summary><div className="flex flex-wrap gap-2">{plan.missing.map(d=><button key={d} className={secondary} onClick={()=>{setRecipeName(d);setTab('Recipes');}}>{d}</button>)}</div></details>}
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Ingredient','Needed','Stock','To buy','Price / unit','Cost'].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{plan.lines.map(l=><tr key={l.item.id} className="border-t"><td className="p-2"><button className="font-bold underline" onClick={()=>setSelected(selected===l.item.id?null:l.item.id)}>{l.item.name}</button>{selected===l.item.id && <div className="mt-2 text-xs">{l.sources.map((s,i)=><div key={i}>{s.label}: {num(s.qty)} {l.item.unit}</div>)}</div>}</td><td>{num(l.need)} {l.item.unit}</td><td>{l.item.stock}</td>{['qty','price'].map((k)=><td key={k}><input className="w-20 rounded border p-1" type="number" min="0" step="any" value={k==='qty'?num(l.buy):l.price} onChange={e=>setOverrides(o=>({...o,[l.item.id]:{...o[l.item.id],[k]:Math.max(0,Number(e.target.value))}}))}/></td>)}<td>{money(l.buy*l.price)}</td></tr>)}</tbody></table></div>
        <strong className="block text-xl">{incomplete?'Known subtotal':'Estimated purchase'} · {money(total)}</strong>
        <div className="flex flex-wrap gap-2"><button className={primary} onClick={savePlan}>Save shopping list</button><button className={secondary} onClick={exportPlan}>Download CSV</button><button className={secondary} onClick={()=>print('budget')}>Print / Save PDF</button></div>
      </section>
    </div>}
    {tab==='Menu calendar' && <section className={card}><h2 className="text-xl font-black">Menu calendar</h2>
      <select className={field} value={menu} onChange={e=>{setMenu(e.target.value);setRates({});}}>{Object.keys(db.menus).map(m=><option key={m}>{m}</option>)}</select>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th>Meal</th>{days.map(d=><th key={d}>{d}</th>)}</tr></thead><tbody>{meals.map(m=><tr key={m} className="border-t align-top"><th className="p-2">{m}</th>{days.map((d,i)=><td key={d} className="min-w-36 p-2"><textarea className="w-full rounded border p-2" rows={9} value={(db.menus[menu]?.[m]?.[i] || []).join('\n')} onChange={e=>{const value=e.target.value.split('\n');change(s=>({...s,menus:{...s.menus,[menu]:{...s.menus[menu],[m]:s.menus[menu][m].map((v,j)=>j===i?value:v)}}}));}}/></td>)}</tr>)}</tbody></table></div>
      <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>print('menu')}>Print menu PDF</button><button className={secondary} onClick={()=>download('menu-template.csv',[['Date','Meal','Dish'],['2027-01-04','Breakfast','Boiled eggs']])}>Download CSV template</button></div>
      <Label name="New menu name"><input className={field} value={newName} onChange={e=>setNewName(e.target.value)}/></Label>
      <button className={secondary} onClick={()=>{if(!newName.trim()||db.menus[newName.trim()])return setNotice('Enter a unique menu name.');change(d=>({...d,menus:{...d.menus,[newName.trim()]:structuredClone(d.menus[menu])}}));setMenu(newName.trim());setNewName('');}}>Copy selected week</button>
      <Label name="Upload one week of CSV"><input type="file" accept=".csv,text/csv" onChange={e=>readImport(e.target.files[0])}/></Label>
      {importRows.length>0 && <div><p>{importRows.length} rows ready for review</p><div className="max-h-48 overflow-auto">{importRows.map((r,i)=><p key={i}>{r.date} · {r.meal} · {r.dish}</p>)}</div><button className={primary} onClick={confirmImport}>Confirm import</button></div>}
    </section>}
    {tab==='Recipes' && <section className={card}><h2 className="text-xl font-black">Recipe library</h2>
      <Label name="Dish"><select className={field} value={recipeName} onChange={e=>setRecipeName(e.target.value)}>{[...new Set([recipeName,...dishes,...Object.keys(db.recipes)])].sort().map(d=><option key={d}>{d}</option>)}</select></Label>
      <Label name="Batch yield in portions"><input className={field} type="number" min="1" value={recipe.yield} onChange={e=>updateRecipe({yield:Math.max(1,Number(e.target.value))})}/></Label>
      {recipe.lines.map((l,i)=><div key={i} className="grid grid-cols-[1fr_100px_auto] gap-2"><select className={field} value={l.item} onChange={e=>updateRecipe({lines:recipe.lines.map((v,j)=>j===i?{...v,item:Number(e.target.value)}:v)})}>{db.items.filter(x=>x.department==='Kitchen').map(x=><option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</select><input className={field} type="number" min="0" step="any" value={l.qty} onChange={e=>updateRecipe({lines:recipe.lines.map((v,j)=>j===i?{...v,qty:Math.max(0,Number(e.target.value))}:v)})}/><button className={secondary} onClick={()=>updateRecipe({lines:recipe.lines.filter((_,j)=>i!==j)})}>Remove</button></div>)}
      <button className={secondary} onClick={()=>updateRecipe({lines:[...recipe.lines,{item:db.items[0].id,qty:0}]})}>Add ingredient</button>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={recipe.approved} disabled={!recipe.lines.length||recipe.lines.some(l=>!(l.qty>0))} onChange={e=>setRecipe(recipeName,{...recipe,approved:e.target.checked})}/> Chef has verified these quantities and yield</label>
      <p className="text-xs text-slate-500">Edits save locally. Enter quantities for the entire batch in each inventory item's unit.</p>
      <div className="flex flex-wrap gap-2"><input className={field} placeholder="New inventory ingredient name" value={newName} onChange={e=>setNewName(e.target.value)}/><button className={secondary} onClick={()=>{if(!newName.trim())return;const unit=window.prompt('Stock unit (kg, L or pcs)','kg');if(!unit)return;if(db.items.some(x=>normalize(x.name)===normalize(newName)))return setNotice('Item already exists.');change(d=>({...d,items:[...d.items,{id:Date.now(),name:newName.trim(),unit,stock:0,price:0,department:'Kitchen'}]}));setNewName('');}}>Add ingredient to inventory</button></div>
    </section>}
    {tab==='Stock counts' && <section className={card}><h2 className="text-xl font-black">Physical stock count</h2><Label name="Count date"><input className={field} type="date" value={countDate} onChange={e=>setCountDate(e.target.value)}/></Label>
      <table className="w-full text-sm"><thead><tr><th>Item</th><th>Recorded</th><th>Actual count</th></tr></thead><tbody>{db.items.map(i=><tr key={i.id} className="border-t"><td className="p-2">{i.department} · {i.name} ({i.unit})</td><td>{i.stock}</td><td><input className="w-24 rounded border p-2" type="number" min="0" step="any" placeholder="Blank" value={countValues[i.id] ?? ''} onChange={e=>setCountValues(v=>({...v,[i.id]:e.target.value}))}/></td></tr>)}</tbody></table>
      <div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>print('count')}>Print count sheet PDF</button><button className={secondary} onClick={()=>download('stock-count.csv',[['Item','Unit','Recorded','Actual'],...db.items.map(i=>[i.name,i.unit,i.stock,''])])}>Download count CSV</button>
      <button className={primary} onClick={()=>{const valid=Object.entries(countValues).filter(([,v])=>v!==''&&Number(v)>=0);if(!valid.length)return setNotice('Enter at least one count.');if(!window.confirm('Apply entered counts to preview stock?'))return;change(d=>({...d,counts:[{date:countDate,values:valid},...d.counts],items:d.items.map(i=>countValues[i.id]!==undefined&&countValues[i.id]!==''&&Number(countValues[i.id])>=0?{...i,stock:Number(countValues[i.id])}:i)}));setCountValues({});setNotice('Counts saved. Blank items were left unchanged.');}}>Review & save counts</button></div><p className="text-xs">Saved count sessions · {db.counts.length}</p>
    </section>}
    {tab==='Receipts' && <section className={card}><h2 className="text-xl font-black">Receipt entry</h2>
      <Label name="Inventory item"><select className={field} value={receipt.item} onChange={e=>setReceipt(r=>({...r,item:Number(e.target.value)}))}>{db.items.map(i=><option key={i.id} value={i.id}>{i.department} · {i.name} ({i.unit})</option>)}</select></Label>
      <div className="grid gap-3 sm:grid-cols-3">{[['qty','Number of packs'],['size','Stock units per pack'],['total','Total paid (KES)']].map(([k,n])=><Label key={k} name={n}><input className={field} type="number" min="0" step="any" value={receipt[k]} onChange={e=>setReceipt(r=>({...r,[k]:e.target.value}))}/></Label>)}</div>
      <p className="text-sm">Adds {num(receipt.qty*receipt.size)} {db.items.find(i=>i.id===receipt.item)?.unit} · {receipt.qty*receipt.size>0?money(receipt.total/(receipt.qty*receipt.size)):'—'} per unit</p>
      <button className={secondary} onClick={()=>{if(!(receipt.qty>0&&receipt.size>0&&receipt.total>0))return setNotice('Enter positive quantities and total.');setReceiptRows(a=>[...a,{...receipt}]);setReceipt(r=>({...r,total:''}));}}>Add receipt line</button>
      {receiptRows.map((r,i)=><div key={i} className="flex justify-between text-sm"><span>{db.items.find(x=>x.id===r.item)?.name} · {r.qty*r.size} · {money(r.total)}</span><button onClick={()=>setReceiptRows(a=>a.filter((_,j)=>j!==i))}>Remove</button></div>)}
      <button className={primary} disabled={!receiptRows.length} onClick={()=>{if(!window.confirm('Post these receipt lines to preview stock?'))return;change(d=>{const items=d.items.map(i=>{const lines=receiptRows.filter(r=>r.item===i.id);if(!lines.length)return i;const q=lines.reduce((s,r)=>s+r.qty*r.size,0), cost=lines.reduce((s,r)=>s+Number(r.total),0);return {...i,stock:Number(i.stock)+q,price:cost/q};});return {...d,items,receipts:[receiptRows,...d.receipts]};});setReceiptRows([]);setNotice('Receipt posted to preview stock.');}}>Confirm receipt</button>
    </section>}
    {tab==='Saved lists' && <section className={card}><h2 className="text-xl font-black">Saved shopping lists</h2>{!db.plans.length && <p>No saved lists yet.</p>}{db.plans.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3"><div><strong>{p.name}</strong><p className="text-xs">{p.menu} · {new Date(p.saved).toLocaleString()} · {money(p.total)}</p></div><button className={secondary} onClick={()=>resume(p)}>Resume</button><button className={secondary} onClick={()=>download('saved-shopping.csv',[['Item','Quantity','Unit','Price'],...p.lines.map(l=>[l.item.name,num(l.buy),l.item.unit,l.price])])}>CSV</button><button onClick={()=>{if(window.confirm('Delete this saved preview list?'))change(d=>({...d,plans:d.plans.filter(x=>x.id!==p.id)}));}}>Delete</button></div>)}</section>}
    </div>
    {showPrint && <div className="print-only hidden"><h1 className="text-2xl font-bold">{showPrint==='budget'?planName:showPrint==='menu'?menu:'Physical count · '+countDate}</h1>
      {showPrint==='budget' && <>{incomplete && <p>Incomplete estimate · {plan.missing.length} recipes pending</p>}{plan.lines.map(l=><p key={l.item.id}>{l.item.name} · {num(l.buy)} {l.item.unit} · {money(l.buy*l.price)}</p>)}<strong>{money(total)}</strong></>}
      {showPrint==='menu' && days.map((d,i)=><div key={d}><h2>{d}</h2>{meals.map(m=><p key={m}><strong>{m}</strong> · {db.menus[menu][m][i].join(', ')}</p>)}</div>)}
      {showPrint==='count' && db.items.map(i=><p key={i.id}>{i.department} · {i.name} ({i.unit}) · Recorded {i.stock} · Actual __________</p>)}
    </div>}
  </main>;
}
