import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Link2, PackagePlus, RefreshCw, Unlink } from 'lucide-react';
import api,{getApiErrorMessage} from '../lib/api';
import SmartItemCombobox from '../components/SmartItemCombobox';

const departments=['Kitchen','Shop','General Supplies','Laundry','Spa','Gym','Supplies'];
const field='input-field min-w-0';
const money=value=>'KES '+Number(value||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});

export default function ItemMatchingHub(){
  const [params]=useSearchParams();
  const [receipts,setReceipts]=useState([]);
  const [items,setItems]=useState([]);
  const department='Kitchen';
  const [selection,setSelection]=useState({});
  const [query,setQuery]=useState({});
  const [remember,setRemember]=useState({});
  const [lineDepartments,setLineDepartments]=useState({});
  const [editingLines,setEditingLines]=useState({});
  const [registerTarget,setRegisterTarget]=useState(null);
  const [form,setForm]=useState({department:'Kitchen',name:'',category:'',base_unit:'',purchase_unit:'',conversion_factor:''});
  const [conversions,setConversions]=useState({});
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const admin=localStorage.getItem('swiss_side_role')==='admin';
  const reload=useCallback(async()=>{
    setBusy(true);
    try{const [r,i]=await Promise.all([api.get('/daily-entry/receipts'),api.get('/kitchen-planning/inventory')]);setReceipts(r.receipts||[]);setItems(i.items||[]);}
    catch(error){setMessage(getApiErrorMessage(error,'Unlisted items could not load.'));}
    finally{setBusy(false);}
  },[]);
  useEffect(()=>{Promise.resolve().then(reload);},[reload]);
  const rows=useMemo(()=>receipts.flatMap(receipt=>receipt.lines.map(line=>({receipt,line}))),[receipts]);
  const targetLine=Number(params.get('line'));
  const visibleRows=[...rows.filter(row=>row.line.match_status==='UNLISTED'||row.line.match_status==='PENDING_MATCH'),...rows.filter(row=>row.line.match_status==='MATCHED'),...rows.filter(row=>row.line.match_status==='EXCLUDED')];

  async function match(line){
    const item=selection[line.id];if(!item){setMessage('Choose an inventory item first.');return;}
    const factor=Number(conversions[line.id]??item.conversion_factor??1);
    if(!Number.isFinite(factor)||factor<=0){setMessage('Enter a positive number of base units per purchase unit.');return;}
    setBusy(true);setMessage('');
    try{await api.patch(`/daily-entry/receipt-lines/${line.id}/match`,{department:lineDepartments[line.id]||line.suggested_department||line.matched_department||item.department,source_table:item.source_table,item_id:Number(item.id),purchase_unit:line.extracted_unit||item.default_purchase_unit||item.unit,conversion_factor:factor,remember_alias:remember[line.id]!==false});setEditingLines(current=>({...current,[line.id]:false}));await reload();setMessage(`“${line.raw_receipt_name||line.extracted_name}” linked to ${item.department} · ${item.name}.`);}
    catch(error){setMessage(getApiErrorMessage(error,'Could not link this item.'));}
    finally{setBusy(false);}
  }
  async function unlink(line){
    setBusy(true);setMessage('');
    try{await api.patch(`/daily-entry/receipt-lines/${line.id}/match`,{unlink:true});setEditingLines(current=>({...current,[line.id]:false}));await reload();setMessage('The previous link was removed. The receipt wording is still saved and can be matched again.');}
    catch(error){setMessage(getApiErrorMessage(error,'Could not unlink this item.'));}
    finally{setBusy(false);}
  }
  async function setExcluded(line,exclude){
    setBusy(true);setMessage('');
    try{await api.patch(`/daily-entry/receipt-lines/${line.id}/match`,exclude?{exclude:true}:{unlink:true});await reload();setMessage(exclude?'Receipt line excluded from stock posting. You can include it again before the receipt is posted.':'Receipt line returned to the matching queue.');}
    catch(error){setMessage(getApiErrorMessage(error,'Could not update this receipt line.'));}
    finally{setBusy(false);}
  }
  function openRegister(receipt,line){setRegisterTarget({receipt,line});setForm({department:lineDepartments[line.id]||line.suggested_department||line.matched_department||department,name:line.raw_receipt_name||line.extracted_name,category:'',base_unit:'',purchase_unit:line.extracted_unit||'',conversion_factor:''});}
  async function register(event){
    event.preventDefault();if(!registerTarget)return;
    if(!admin){setMessage('An administrator must register a new inventory item. The unlisted receipt stays saved for review.');return;}
    setBusy(true);setMessage('');
    try{const result=await api.post(`/daily-entry/unlisted/${registerTarget.line.id}/register`,{...form,remember_alias:true});setRegisterTarget(null);await reload();setMessage(`${result.item.name} was registered in ${result.item.department} and its receipt quantity was posted to stock.`);}
    catch(error){setMessage(getApiErrorMessage(error,'Item was not registered; no stock changed.'));}
    finally{setBusy(false);}
  }

  return <main className="mx-auto max-w-6xl space-y-5 pb-10">
    <header><Link to="/daily-entry" className="mb-3 inline-flex items-center gap-2 text-sm font-bold text-[#704538]"><ArrowLeft size={16}/>Daily Entry</Link><p className="text-xs font-black uppercase tracking-widest text-[#A0604E]">Purchase review</p><h1 className="text-3xl font-black">Item matching</h1><p className="text-sm text-slate-600">Keep the receipt’s original wording, link it to the right department item, or register a new item. Changes stay editable and are recorded in Audit Logs.</p></header>
    {message&&<p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{message}</p>}
    <div className="system-card flex flex-wrap items-center justify-between gap-3 p-4"><div><strong>{rows.filter(row=>row.line.match_status==='UNLISTED'||row.line.match_status==='PENDING_MATCH').length} lines need matching</strong><p className="text-xs text-slate-500">Kitchen matching is restricted to Kitchen items. Choose another department when the receipt line belongs elsewhere.</p></div><button className="btn-secondary" disabled={busy} onClick={reload}><RefreshCw className="mr-2 inline" size={16}/>Refresh</button></div>
    {!visibleRows.length?<div className="system-card p-6 text-sm text-slate-600">{busy?'Loading matching queue…':'No receipt lines need matching.'}</div>:<div className="space-y-4">{visibleRows.map(({receipt,line})=>{
      const lineDepartment=lineDepartments[line.id]||line.suggested_department||line.matched_department||'Kitchen';
      const candidates=items.filter(item=>item.department===lineDepartment);
      const canChoose=(line.match_status!=='MATCHED'&&line.match_status!=='EXCLUDED')||editingLines[line.id];
      return <article key={line.id} id={`receipt-line-${line.id}`} className={`system-card space-y-4 p-4 ${targetLine===Number(line.id)?'ring-2 ring-[#A0604E]':''}`}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[#A0604E]">{receipt.supplier_name} · {String(receipt.purchase_date).slice(0,10)} · Receipt #{receipt.receipt_number||receipt.id}</p><h2 className="mt-1 text-xl font-black">{line.raw_receipt_name||line.extracted_name}</h2><p className="text-sm text-slate-600">Receipt amount: {line.extracted_quantity} {line.extracted_unit} · {money(line.line_total)}</p></div><span className={`rounded-full px-3 py-1 text-xs font-bold ${line.match_status==='MATCHED'?'bg-emerald-50 text-emerald-800':line.match_status==='EXCLUDED'?'bg-slate-100 text-slate-700':'bg-amber-50 text-amber-900'}`}>{line.match_status==='MATCHED'?'Matched':line.match_status==='EXCLUDED'?'Excluded from stock':'Needs matching'}</span></div>
        {canChoose&&<div className="grid gap-3 md:grid-cols-[160px_minmax(0,1fr)_190px_auto] md:items-end"><label className="space-y-1 text-xs font-bold text-slate-600"><span>Department</span><select className={field} value={lineDepartment} onChange={event=>{setLineDepartments(current=>({...current,[line.id]:event.target.value}));setSelection(current=>({...current,[line.id]:null}));}}>{departments.map(value=><option key={value}>{value}</option>)}</select></label><label className="space-y-1 text-xs font-bold text-slate-600"><span>Link to an existing item</span><SmartItemCombobox items={candidates} department={lineDepartment} supplierName={receipt.supplier_name||''} value={selection[line.id]?`${selection[line.id].name} (${selection[line.id].unit})`:query[line.id]||''} placeholder={`Search ${lineDepartment} items`} onSelect={item=>{setSelection(current=>({...current,[line.id]:item}));setConversions(current=>({...current,[line.id]:String(item.conversion_factor||1)}));}} onCreateUnlisted={rawName=>setQuery(current=>({...current,[line.id]:rawName}))}/></label><label className="space-y-1 text-xs font-bold text-slate-600"><span>Base units per {line.extracted_unit||'purchase unit'}</span><input className={field} type="number" min="0.0001" step="any" value={conversions[line.id]??selection[line.id]?.conversion_factor??1} onChange={event=>setConversions(current=>({...current,[line.id]:event.target.value}))}/></label><button disabled={busy||!selection[line.id]} className="btn-primary inline-flex items-center gap-2" onClick={()=>match(line)}><Link2 size={16}/>Link item</button></div>}
        {canChoose&&<label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={remember[line.id]!==false} onChange={event=>setRemember(current=>({...current,[line.id]:event.target.checked}))}/>Remember this receipt wording for this supplier and department</label>}
        <div className="flex flex-wrap gap-2">{canChoose&&line.match_status!=='MATCHED'&&line.match_status!=='EXCLUDED'&&<button disabled={busy||!admin} className="btn-secondary inline-flex items-center gap-2" onClick={()=>openRegister(receipt,line)}><PackagePlus size={16}/>Register as new item</button>}{line.match_status==='MATCHED'&&<><button disabled={busy} className="btn-secondary" onClick={()=>unlink(line)}><Unlink className="mr-2 inline" size={15}/>Unlink item</button>{!editingLines[line.id]&&<button className="btn-secondary" onClick={()=>{setEditingLines(current=>({...current,[line.id]:true}));setLineDepartments(current=>({...current,[line.id]:line.matched_department||'Kitchen'}));}}>Change match</button>}</>}{line.match_status==='EXCLUDED'?<button disabled={busy||!!line.is_posted&&!admin} className="btn-secondary" onClick={()=>setExcluded(line,false)}>Include in stock posting</button>:line.match_status!=='MATCHED'&&<button disabled={busy||!!line.is_posted&&!admin} className="btn-secondary" onClick={()=>setExcluded(line,true)}>Exclude from stock</button>}</div>
      </article>;
    })}</div>}
    {registerTarget&&<div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/50 p-4" role="presentation"><form onSubmit={register} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl"><div className="mb-5 flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-[#A0604E]">Register from receipt</p><h2 className="text-2xl font-black">Add “{registerTarget.line.raw_receipt_name||registerTarget.line.extracted_name}”</h2></div><button type="button" className="btn-secondary" onClick={()=>setRegisterTarget(null)}>Close</button></div><div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-bold"><span>Department</span><select required className={field} value={form.department} onChange={event=>setForm(current=>({...current,department:event.target.value}))}>{departments.map(value=><option key={value}>{value}</option>)}</select></label>
      <label className="space-y-1 text-sm font-bold"><span>Official item name</span><input required maxLength={180} className={field} value={form.name} onChange={event=>setForm(current=>({...current,name:event.target.value}))}/></label>
      <label className="space-y-1 text-sm font-bold"><span>Category (optional)</span><input maxLength={100} className={field} value={form.category} onChange={event=>setForm(current=>({...current,category:event.target.value}))}/></label>
      <label className="space-y-1 text-sm font-bold"><span>Base stock unit</span><input required maxLength={30} className={field} value={form.base_unit} onChange={event=>setForm(current=>({...current,base_unit:event.target.value}))} placeholder="kg, L, pcs"/></label>
      <label className="space-y-1 text-sm font-bold"><span>Purchase unit</span><input maxLength={50} className={field} value={form.purchase_unit} onChange={event=>setForm(current=>({...current,purchase_unit:event.target.value}))} placeholder="sack, crate, box"/></label>
      <label className="space-y-1 text-sm font-bold"><span>How many base units in one purchase unit?</span><input required className={field} type="number" min="0.0001" step="any" value={form.conversion_factor} onChange={event=>setForm(current=>({...current,conversion_factor:event.target.value}))}/></label>
      </div><p className="mt-4 rounded-xl bg-[#FFF8F4] p-3 text-sm text-slate-700">This receipt line is {registerTarget.line.extracted_quantity} {registerTarget.line.extracted_unit} for {money(registerTarget.line.line_total)}. The system converts it to the item’s base stock unit before adding stock.</p><button disabled={busy||!admin} className="btn-primary mt-5 inline-flex items-center gap-2"><Check size={16}/>{busy?'Registering…':'Register and post this receipt line'}</button></form></div>}
  </main>;
}
