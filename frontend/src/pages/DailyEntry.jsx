import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../lib/api';
import KitchenPlanning from './KitchenPlanning';
import { downloadTemplate, readTemplate } from '../lib/excelTemplates';
import MasterItems from './MasterItems';

const key=i=>i.source_table+':'+i.id;
const money=n=>'KES '+Number(n||0).toLocaleString('en-KE',{maximumFractionDigits:2});
export default function DailyEntry(){
  const [params,setParams]=useSearchParams();
  const tab=params.get('tab')||'purchases';
  const [items,setItems]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [header,setHeader]=useState({supplier:'',reference:'',date:new Date().toISOString().slice(0,10),printedTotal:''});
  const [choice,setChoice]=useState(''),[packs,setPacks]=useState('1'),[size,setSize]=useState(''),[total,setTotal]=useState('');
  const [lines,setLines]=useState([]),[spikes,setSpikes]=useState(null);
  const [imported,setImported]=useState(null);
  const admin=localStorage.getItem('swiss_side_role')==='admin';
  useEffect(()=>{api.get('/kitchen-planning/inventory').then(r=>setItems(r.items)).catch(e=>setError(getApiErrorMessage(e)));},[]);
  const selected=items.find(i=>key(i)===choice);
  function add(){
    if(!selected||![packs,size,total].every(v=>Number.isFinite(Number(v))&&Number(v)>0)){setError('Select an item and enter positive quantities and total.');return;}
    if(lines.some(l=>key(l)===choice)){setError('Combine purchases of the same item into one line.');return;}
    setLines(a=>[...a,{...selected,packs:Number(packs),size:Number(size),total:Number(total)}]);
    setChoice('');setSize('');setTotal('');setPacks('1');setError('');setSpikes(null);
  }
  async function importPurchase(file){
    if(!file)return;
    try{
      const rows=await readTemplate(file);
      if(rows[0]?.map(s=>s.trim().toLowerCase()).join(',')!=='department,item_code,item_name,unit,packs_bought,units_in_each_pack,line_total_(kes)')throw Error('Use the downloaded purchase Excel sheet.');
      const parsed=rows.slice(1).filter(r=>r[4]||r[5]||r[6]).map(([department,id,name,unit,packs,size,total])=>{
        const item=items.find(i=>i.department===department&&String(i.id)===id&&i.name===name&&i.unit===unit);
        if(!item||![packs,size,total].every(v=>Number.isFinite(Number(v))&&Number(v)>0))throw Error('Check the department, item code, unit and amounts.');
        return {...item,packs:Number(packs),size:Number(size),total:Number(total)};
      });
      if(!parsed.length||new Set(parsed.map(key)).size!==parsed.length)throw Error('Enter unique purchase lines.');
      setImported(parsed);setError('Review imported purchase lines.');
    }catch(e){setImported(null);setError(e.message);}
  }
  async function post(confirmed=false){
    if(!header.supplier.trim()||!header.date||!lines.length){setError('Enter the supplier, date and at least one line.');return;}
    if(!window.confirm(confirmed?'Confirm these higher prices and record the purchase?':'Record this purchase and update stock?'))return;
    setBusy(true);setError('');
    try{
      const r=await api.post('/daily-entry/purchases',{...header,printedTotal:header.printedTotal===''?null:Number(header.printedTotal),lines,confirmSpikes:confirmed});
      setLines([]);setSpikes(null);setHeader(h=>({...h,reference:'',printedTotal:''}));setError('Purchase #'+r.id+' recorded. Stock updated.');
    }catch(e){setError(getApiErrorMessage(e));setSpikes(e.spikes||null);}finally{setBusy(false);}
  }
  return <main className="space-y-5 pb-10">
    <header><p className="text-xs font-black uppercase tracking-widest text-[#A0604E]">Operations</p><h1 className="text-3xl font-black">Daily Entry</h1>
      <p className="text-sm text-slate-600">Record purchases, enter physical counts or log requests.</p></header>
    <nav className="flex flex-wrap gap-2">{[['purchases','Purchases'],['counts','Stock counts'],['requests','Requests'],...(admin?[['master','Add many items']]:[])].map(([id,label])=>
      <button key={id} className={tab===id?'btn-primary':'btn-secondary'} onClick={()=>{setParams({tab:id});setError('');}}>{label}</button>)}</nav>
    {error&&<p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{error}</p>}
    {tab==='counts'&&<KitchenPlanning countsOnly/>}
    {tab==='master'&&admin&&<MasterItems/>}
    {tab==='requests'&&<section className="system-card space-y-3 p-5"><h2 className="font-black">Log a request</h2><p className="text-sm">Record an urgent or planned request in Needs. Its status can be tracked there.</p><Link className="btn-primary" to="/needs?new=request">Log request</Link></section>}
    {tab==='purchases'&&<section className="system-card space-y-4 p-5"><h2 className="text-xl font-black">Record a purchase</h2>
      {!admin&&<p className="text-sm text-amber-800">An administrator must record purchases to stock.</p>}
      <div className="grid gap-3 md:grid-cols-2">{[['supplier','Supplier'],['reference','Receipt number (optional)'],['date','Purchase date'],['printedTotal','Total on receipt (KES, optional)']].map(([k,label])=>
        <label key={k} className="space-y-1 text-sm font-bold"><span>{label}</span><input className="input-field" type={k==='date'?'date':k==='printedTotal'?'number':'text'} min={k==='printedTotal'?0.01:undefined} step="any" value={header[k]} onChange={e=>{setHeader(h=>({...h,[k]:e.target.value}));setSpikes(null);}}/></label>)}</div>
      <label className="block text-sm font-bold">Stock item<select className="input-field mt-1" value={choice} onChange={e=>setChoice(e.target.value)}><option value="">Select item</option>{items.map(i=><option key={key(i)} value={key(i)}>{i.department} · {i.name} ({i.unit})</option>)}</select></label>
      <div className="grid gap-3 sm:grid-cols-3">{[[packs,setPacks,'Number of packs'],[size,setSize,'Items in each pack'+(selected?' ('+selected.unit+')':'')],[total,setTotal,'Total shown on receipt (KES)']].map(([v,set,label])=>
        <label key={label} className="text-sm font-bold">{label}<input className="input-field mt-1" type="number" min="0" step="any" value={v} onChange={e=>set(e.target.value)}/></label>)}</div>
      {selected&&Number(packs)>0&&Number(size)>0&&Number(total)>0&&<p className="text-sm text-slate-600">Adds {Number(packs)*Number(size)} {selected.unit} · {money(Number(total)/(Number(packs)*Number(size)))} per {selected.unit}</p>}
      <button className="btn-secondary" onClick={add}>Add line</button>
      <details className="space-y-3 rounded-xl border p-4">
        <summary className="cursor-pointer font-bold">Import purchase workbook</summary>
        <p className="text-sm text-slate-600">For each item you bought, enter the number of packs, how many stock units are in each pack, and the line total shown on the receipt. Leave other rows blank. Do not change the department, item code, name or unit.</p>
        <button className="btn-secondary" onClick={()=>downloadTemplate('purchase-template',{title:'Record a purchase',details:['Purchase date: '+header.date,'Supplier: '+(header.supplier||'To be entered')],headers:['Department','Item code','Item name','Unit','Packs bought','Units in each pack','Line total (KES)'],rows:items.map(i=>[i.department,i.id,i.name,i.unit,'','','']),editable:[4,5,6],widths:[24,16,36,16,16,22,18],instructions:['For each item bought, enter packs, units in each pack, and the line total shown on the receipt.','Leave items you did not buy blank. Do not change department, item code, name, or unit.']})}>Download purchase Excel sheet</button>
        <label className="block text-sm font-bold">Choose your completed Excel sheet<input className="input-field mt-1" type="file" accept=".xlsx,.csv" onChange={e=>importPurchase(e.target.files[0])}/></label>
        {imported&&<><div className="max-h-48 overflow-auto">{imported.map(i=><p key={key(i)} className="text-sm">{i.name} · {i.packs*i.size} {i.unit} · {money(i.total)}</p>)}</div>
          <button className="btn-secondary" onClick={()=>{
            if(imported.some(i=>lines.some(l=>key(l)===key(i)))){setError('An imported item is already on the purchase. Remove the existing line first.');return;}
            setLines(a=>[...a,...imported]);setImported(null);setSpikes(null);setError('Imported lines added for review.');
          }}>Add reviewed lines</button></>}
      </details>
      {lines.map(l=><div key={key(l)} className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm"><span>{l.department} · {l.name} · {l.packs*l.size} {l.unit} · {money(l.total)}</span><button onClick={()=>{setLines(a=>a.filter(x=>key(x)!==key(l)));setSpikes(null);}}>Remove</button></div>)}
      <strong>Total {money(lines.reduce((s,l)=>s+l.total,0))}</strong>
      {spikes&&<div className="rounded-xl bg-amber-50 p-3">{spikes.map(s=><p key={s.name}>{s.name}: previous average {money(s.previous)}, entered {money(s.price)}</p>)}</div>}
      <button className="btn-primary" disabled={!admin||busy||!lines.length} onClick={()=>post(!!spikes)}>{spikes?'Confirm prices & record':'Check & record purchase'}</button>
    </section>}
  </main>;
}
