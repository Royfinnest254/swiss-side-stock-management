import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, CircleAlert, FilePlus2, PackageCheck, RefreshCw } from 'lucide-react';
import api, { getApiErrorMessage } from '../lib/api';
import KitchenPlanning from './KitchenPlanning';
import SmartItemCombobox from '../components/SmartItemCombobox';
import DeleteConfirmModal from '../components/DeleteConfirmModal';

const departments=['Kitchen','Shop','Laundry','Spa','Gym','Supplies','General Supplies'];
const today=()=>new Date().toISOString().slice(0,10);
const money=amount=>'KES '+Number(amount||0).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const lineBlank=()=>({key:crypto.randomUUID(),department:'Kitchen',item:null,raw_name:'',quantity:'',unit:'kg',total:''});
const field='input-field min-w-0';

function FolderGroup({label,children,defaultOpen=false}) {
  return <details open={defaultOpen} className="overflow-hidden rounded-2xl border border-[#E7D9D1] bg-white"><summary className="cursor-pointer list-none bg-[#FFFCFA] px-4 py-3 font-black text-[#704538]">📁 {label}</summary><div className="space-y-3 p-3">{children}</div></details>;
}

export default function DailyEntry() {
  const [params,setParams]=useSearchParams();
  const tab=params.get('tab')||'receipts';
  const [receipts,setReceipts]=useState([]);
  const [items,setItems]=useState([]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [selectedYear,setSelectedYear]=useState('');
  const [selectedMonth,setSelectedMonth]=useState('');
  const [locations,setLocations]=useState([]);
  const [receivingLocation,setReceivingLocation]=useState('');
  const [header,setHeader]=useState({supplier:'',reference:'',date:today(),payment_method:'',notes:''});
  const [lines,setLines]=useState([lineBlank()]);
  const [editingHeader,setEditingHeader]=useState(null);
  const [headerDraft,setHeaderDraft]=useState(null);
  const [lineEdits,setLineEdits]=useState({});
  const [discardTarget,setDiscardTarget]=useState(null);
  const [priceWarnings,setPriceWarnings]=useState({});
  const admin=localStorage.getItem('swiss_side_role')==='admin';

  const reload=useCallback(async()=>{
    setBusy(true);setError('');
    try{const result=await api.get('/daily-entry/receipts');setReceipts(result.receipts||[]);}
    catch(err){setError(getApiErrorMessage(err,'Receipts could not load.'));}
    finally{setBusy(false);}
  },[]);
  useEffect(()=>{reload();api.get('/kitchen-planning/inventory').then(result=>setItems(result.items||[])).catch(()=>{});api.get('/locations').then(result=>{const rows=result.locations||[];setLocations(rows);setReceivingLocation(current=>current||String(rows.find(row=>row.name==='Central Store')?.id||rows[0]?.id||''));}).catch(()=>{});},[reload]);

  const years=useMemo(()=>[...new Set(receipts.map(row=>String(row.purchase_date||'').slice(0,4)).filter(Boolean))].sort().reverse(),[receipts]);
  const visible=receipts.filter(receipt=>(!selectedYear||String(receipt.purchase_date).slice(0,4)===selectedYear)&&(!selectedMonth||String(receipt.purchase_date).slice(0,7)===selectedMonth));
  const grouped=useMemo(()=>visible.reduce((acc,receipt)=>{const year=String(receipt.purchase_date||'').slice(0,4)||'Date not set';const month=String(receipt.purchase_date||'').slice(0,7)||'Month not set';const day=String(receipt.purchase_date||'').slice(0,10)||'Date not set';acc[year]??={};acc[year][month]??={};acc[year][month][day]??=[];acc[year][month][day].push(receipt);return acc;},{}),[visible]);
  const pendingCount=receipts.reduce((sum,receipt)=>sum+receipt.lines.filter(line=>line.match_status==='UNLISTED'||line.match_status==='PENDING_MATCH').length,0);

  function updateLine(key,patch){setLines(current=>current.map(line=>line.key===key?{...line,...patch}:line));}
  function addLine(){setLines(current=>[...current,lineBlank()]);}
  async function saveReceipt(event){
    event.preventDefault();setError('');
    if(!header.supplier.trim()||!header.date||!lines.length||lines.some(line=>!line.raw_name.trim()||Number(line.quantity)<=0||Number(line.total)<=0)){
      setError('Add the supplier, date, item names, purchase amounts and line totals.');return;
    }
    setBusy(true);
    try{
      const result=await api.post('/daily-entry/receipts/drafts',{...header,location_id:Number(receivingLocation),lines:lines.map(line=>({raw_name:line.raw_name.trim(),department:line.department,quantity:Number(line.quantity),unit:line.unit||'unit',total:Number(line.total),source_table:line.item?.source_table||null,item_id:line.item?.id||null}))});
      setHeader(current=>({...current,reference:'',payment_method:'',notes:''}));setLines([lineBlank()]);await reload();setParams({tab:'receipts'});setError(`Receipt ${result.id} saved. Match any unlisted items, then post it to stock.`);
    }catch(err){setError(getApiErrorMessage(err,'Receipt could not be saved.'));}
    finally{setBusy(false);}
  }
  async function postReceipt(receipt,confirmSpikes=false){
    if(!admin){setError('An administrator must post the receipt to stock.');return;}
    if(!window.confirm(`Post receipt ${receipt.receipt_number||receipt.id} to inventory?`))return;
    setBusy(true);setError('');
    try{await api.post(`/daily-entry/receipts/${receipt.id}/post`,{confirm_spikes:confirmSpikes});setPriceWarnings(current=>({...current,[receipt.id]:null}));await reload();setError('Receipt posted. Stock quantities and purchase history were updated.');}
    catch(err){setError(getApiErrorMessage(err,'Receipt could not be posted.'));if(err.spikes)setPriceWarnings(current=>({...current,[receipt.id]:err.spikes}));}
    finally{setBusy(false);}
  }
  async function saveHeader(receipt){
    setBusy(true);setError('');
    try{await api.put(`/daily-entry/receipts/${receipt.id}`,headerDraft);setEditingHeader(null);setHeaderDraft(null);await reload();setError('Receipt details saved. The change is recorded in Audit Logs.');}
    catch(err){setError(getApiErrorMessage(err,'Receipt details could not be saved.'));}
    finally{setBusy(false);}
  }
  async function saveLine(receipt,line){
    const edit=lineEdits[line.id]||{quantity:line.extracted_quantity,unit:line.extracted_unit,total:line.line_total};
    setBusy(true);setError('');
    try{await api.put(`/daily-entry/receipt-lines/${line.id}`,{quantity:Number(edit.quantity),unit:edit.unit,total:Number(edit.total)});setLineEdits(current=>({...current,[line.id]:undefined}));await reload();setError('Receipt line saved. Stock was reconciled and the change is recorded in Audit Logs.');}
    catch(err){setError(getApiErrorMessage(err,'Receipt line could not be saved.'));}
    finally{setBusy(false);}
  }
  async function discardDraft(){
    if(!discardTarget)return;setBusy(true);setError('');
    try{await api.delete(`/daily-entry/receipts/${discardTarget.id}`);setDiscardTarget(null);await reload();setError('Draft discarded. It did not change stock.');}
    catch(err){setError(getApiErrorMessage(err,'Draft could not be discarded.'));}
    finally{setBusy(false);}
  }
  function renderReceiptCard(receipt){
    return <article key={receipt.id} className="rounded-2xl border border-[#E7D9D1] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-lg font-black">{receipt.supplier_name||'Supplier'}{receipt.receipt_number?` · ${receipt.receipt_number}`:''}</h3><p className="text-xs text-slate-500">{receipt.payment_method||'Payment not recorded'} · {receipt.lines.length} line{receipt.lines.length===1?'':'s'} · {money(receipt.total)}</p>{receipt.edited_count>0&&<details className="mt-1 text-xs"><summary className="cursor-pointer font-bold text-[#A0604E]">Edited ({receipt.edited_count}x)</summary><p>Last changed {receipt.last_edited_at?new Date(receipt.last_edited_at).toLocaleString():'recently'} by user #{receipt.last_edited_by||'unknown'}. <Link className="font-bold underline" to="/admin/logs">Open Audit Logs</Link></p></details>}{receipt.notes&&<p className="mt-1 text-sm text-slate-600">{receipt.notes}</p>}</div>
        <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-3 py-1 text-xs font-bold ${receipt.status==='posted'?'bg-emerald-50 text-emerald-800':'bg-amber-50 text-amber-900'}`}>{receipt.status==='posted'?'Posted to stock':'Draft · not posted'}</span><button type="button" className="btn-secondary" onClick={()=>{setEditingHeader(receipt.id);setHeaderDraft({supplier:receipt.supplier_name||'',reference:receipt.receipt_number||'',date:String(receipt.purchase_date).slice(0,10),payment_method:receipt.payment_method||'',notes:receipt.notes||''});}}>Edit receipt</button>{receipt.status==='draft'&&<button type="button" className="btn-secondary text-red-700" onClick={()=>setDiscardTarget(receipt)}>Discard draft</button>}{receipt.status!=='posted'&&admin&&<button disabled={busy||receipt.lines.some(line=>line.match_status==='UNLISTED'||line.match_status==='PENDING_MATCH')} onClick={()=>postReceipt(receipt,!!priceWarnings[receipt.id])} className="btn-primary inline-flex items-center gap-2"><PackageCheck size={16}/>{priceWarnings[receipt.id]?'Confirm price changes and post':'Post to stock'}</button>}</div>
      </div>
      {priceWarnings[receipt.id]?.length>0&&<div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><strong>Review price changes before posting</strong>{priceWarnings[receipt.id].map(warning=><p key={warning.name}>{warning.name}: recent average {money(warning.previous)} per base unit, receipt price {money(warning.price)} ({warning.variance_pct}% higher).</p>)}</div>}
      {editingHeader===receipt.id&&headerDraft&&<div className="mt-3 grid gap-2 rounded-xl bg-[#FFF8F4] p-3 sm:grid-cols-2"><label className="text-xs font-bold">Supplier<input className={field} value={headerDraft.supplier} onChange={event=>setHeaderDraft(current=>({...current,supplier:event.target.value}))}/></label><label className="text-xs font-bold">Receipt number<input className={field} value={headerDraft.reference} onChange={event=>setHeaderDraft(current=>({...current,reference:event.target.value}))}/></label><label className="text-xs font-bold">Date<input type="date" className={field} value={headerDraft.date} onChange={event=>setHeaderDraft(current=>({...current,date:event.target.value}))}/></label><label className="text-xs font-bold">Payment method<input className={field} value={headerDraft.payment_method} onChange={event=>setHeaderDraft(current=>({...current,payment_method:event.target.value}))}/></label><label className="text-xs font-bold sm:col-span-2">Notes<input className={field} value={headerDraft.notes} onChange={event=>setHeaderDraft(current=>({...current,notes:event.target.value}))}/></label><div className="flex gap-2 sm:col-span-2"><button className="btn-primary" disabled={busy} onClick={()=>saveHeader(receipt)}>Save receipt details</button><button type="button" className="btn-secondary" onClick={()=>setEditingHeader(null)}>Cancel</button></div></div>}
      <div className="mt-3 divide-y rounded-xl border">{receipt.lines.map(line=><div key={line.id} className="p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-52 flex-1"><strong>{line.raw_receipt_name||line.extracted_name}</strong><p className="text-xs text-slate-500">{line.matched_department?`${line.matched_department} · ${line.extracted_name}`:'No inventory item linked'} · {line.extracted_quantity} {line.extracted_unit} · {money(line.line_total)}</p>{line.edited_count>0&&<details className="mt-1 text-xs"><summary className="cursor-pointer font-bold text-[#A0604E]">Edited ({line.edited_count}x)</summary><p>Last changed {line.last_edited_at?new Date(line.last_edited_at).toLocaleString():'recently'} by user #{line.last_edited_by||'unknown'}. <Link className="font-bold underline" to="/admin/logs">Open Audit Logs</Link></p></details>}</div><span className={`rounded-full px-2 py-1 text-xs font-bold ${line.match_status==='MATCHED'?'bg-emerald-50 text-emerald-800':line.match_status==='EXCLUDED'?'bg-slate-100 text-slate-700':'bg-amber-50 text-amber-900'}`}>{line.match_status==='MATCHED'?'Matched':line.match_status==='EXCLUDED'?'Excluded':'Unlisted'}</span><button type="button" className="btn-secondary" onClick={()=>setLineEdits(current=>({...current,[line.id]:current[line.id]||{quantity:line.extracted_quantity,unit:line.extracted_unit,total:line.line_total}}))}>Edit line</button>{line.match_status!=='MATCHED'&&line.match_status!=='EXCLUDED'&&<Link to={`/item-matching?receipt=${receipt.id}&line=${line.id}`} className="btn-secondary">Match item</Link>}</div>{lineEdits[line.id]&&<div className="mt-3 grid gap-2 rounded-xl bg-[#FFF8F4] p-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"><label className="text-xs font-bold">Purchase amount<input className={field} type="number" min="0.001" step="any" value={lineEdits[line.id].quantity} onChange={event=>setLineEdits(current=>({...current,[line.id]:{...current[line.id],quantity:event.target.value}}))}/></label><label className="text-xs font-bold">Purchase unit<input className={field} value={lineEdits[line.id].unit} onChange={event=>setLineEdits(current=>({...current,[line.id]:{...current[line.id],unit:event.target.value}}))}/></label><label className="text-xs font-bold">Line total (KES)<input className={field} type="number" min="0.01" step="any" value={lineEdits[line.id].total} onChange={event=>setLineEdits(current=>({...current,[line.id]:{...current[line.id],total:event.target.value}}))}/></label><button type="button" disabled={busy} className="btn-primary" onClick={()=>saveLine(receipt,line)}>Save line</button></div>}</div>)}</div>
    </article>;
  }

  return <main className="space-y-5 pb-10">
    <header><p className="text-xs font-black uppercase tracking-widest text-[#A0604E]">Operations</p><h1 className="text-3xl font-black">Daily Entry</h1><p className="text-sm text-slate-600">Save each supplier receipt, match its lines, then post the purchase to stock.</p></header>
    <nav className="flex flex-wrap gap-2" aria-label="Daily entry tasks">
      {[['receipts','Receipts'],['new','New receipt'],['counts','Stock counts'],['requests','Requests']].map(([id,label])=><button type="button" key={id} className={tab===id?'btn-primary':'btn-secondary'} aria-current={tab===id?'page':undefined} onClick={()=>{setParams({tab:id});setError('');}}>{label}{id==='receipts'&&pendingCount>0?` · ${pendingCount} unlisted`:''}</button>)}
    </nav>
    {error&&<p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{error}</p>}
    {tab==='counts'&&<KitchenPlanning countsOnly/>}
    {tab==='requests'&&<section className="system-card space-y-3 p-5"><h2 className="font-black">Log a request</h2><p className="text-sm text-slate-600">Save a request in Needs so staff can follow its status.</p><Link className="btn-primary" to="/needs?new=request">Open Needs</Link></section>}
    {tab==='new'&&<form onSubmit={saveReceipt} className="system-card space-y-5 p-5">
      <div><h2 className="text-xl font-black">New supplier receipt</h2><p className="text-sm text-slate-600">Save what the paper receipt says. The recorded stock changes only after the receipt is matched and posted.</p></div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <label className="space-y-1 text-sm font-bold"><span>Supplier</span><input required maxLength={180} className={field} value={header.supplier} onChange={event=>setHeader(current=>({...current,supplier:event.target.value}))} placeholder="Supplier name"/></label>
        <label className="space-y-1 text-sm font-bold"><span>Receipt number (optional)</span><input maxLength={120} className={field} value={header.reference} onChange={event=>setHeader(current=>({...current,reference:event.target.value}))}/></label>
        <label className="space-y-1 text-sm font-bold"><span>Purchase date</span><input required type="date" className={field} value={header.date} onChange={event=>setHeader(current=>({...current,date:event.target.value}))}/></label>
        <label className="space-y-1 text-sm font-bold"><span>Receiving location</span><select required className={field} value={receivingLocation} onChange={event=>setReceivingLocation(event.target.value)}><option value="">Choose receiving location</option>{locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
        <label className="space-y-1 text-sm font-bold"><span>Payment method (optional)</span><select className={field} value={header.payment_method} onChange={event=>setHeader(current=>({...current,payment_method:event.target.value}))}><option value="">Choose payment method</option>{['M-Pesa','Cash','Credit','Bank'].map(option=><option key={option}>{option}</option>)}</select></label>
        <label className="space-y-1 text-sm font-bold md:col-span-2"><span>Notes (optional)</span><input maxLength={2000} className={field} value={header.notes} onChange={event=>setHeader(current=>({...current,notes:event.target.value}))} placeholder="Short note for the record"/></label>
      </div>
      <div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-black">Receipt items</h3><button type="button" className="btn-secondary" onClick={addLine}>Add another line</button></div>
        {lines.map(line=><div key={line.key} className="grid gap-3 rounded-2xl border border-[#E7D9D1] bg-[#FFFCFA] p-3 md:grid-cols-2 xl:grid-cols-[150px_minmax(190px,1.4fr)_130px_130px_150px_auto] xl:items-end">
          <label className="space-y-1 text-xs font-bold text-slate-600"><span>Department</span><select className={field} value={line.department} onChange={event=>updateLine(line.key,{department:event.target.value,item:null,raw_name:'',unit:'unit'})}>{departments.map(dept=><option key={dept}>{dept}</option>)}</select></label>
          <label className="space-y-1 text-xs font-bold text-slate-600"><span>Receipt item name</span><SmartItemCombobox items={items} department={line.department} supplierName={header.supplier} allowUnlistedCreate value={line.item?`${line.item.name} (${line.item.unit})`:line.raw_name} placeholder="Search or enter receipt name" onSelect={(item,entered)=>{const normalize=value=>String(value||'').trim().toLocaleLowerCase().replace(/\s+/g,' ');const supplierAlias=(item.supplier_aliases||[]).find(alias=>normalize(alias.raw_name)===normalize(entered)&&(!header.supplier||normalize(alias.supplier_name)===normalize(header.supplier)));updateLine(line.key,{item,raw_name:supplierAlias?entered:item.name,unit:item.default_purchase_unit||item.unit||'unit'});}} onCreateUnlisted={rawName=>updateLine(line.key,{item:null,raw_name:rawName})}/></label>
          <label className="space-y-1 text-xs font-bold text-slate-600"><span>Purchase amount</span><input required className={field} type="number" min="0.001" step="any" value={line.quantity} onChange={event=>updateLine(line.key,{quantity:event.target.value})}/></label>
          <label className="space-y-1 text-xs font-bold text-slate-600"><span>Purchase unit</span><input required maxLength={50} className={field} value={line.unit} onChange={event=>updateLine(line.key,{unit:event.target.value})} placeholder="kg, sack, crate"/></label>
          <label className="space-y-1 text-xs font-bold text-slate-600"><span>Line total (KES)</span><input required className={field} type="number" min="0.01" step="any" value={line.total} onChange={event=>updateLine(line.key,{total:event.target.value})}/></label>
          <button type="button" disabled={lines.length===1} className="btn-secondary text-red-700 disabled:opacity-40" onClick={()=>setLines(current=>current.filter(item=>item.key!==line.key))}>Remove</button>
        </div>)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"><strong>Total {money(lines.reduce((sum,line)=>sum+(Number(line.total)||0),0))}</strong><button disabled={busy} className="btn-primary inline-flex items-center gap-2"><FilePlus2 size={16}/>{busy?'Saving…':'Save receipt for review'}</button></div>
      <p className="text-xs text-slate-500">Unknown names are saved as unlisted lines. You can link them to an item or register them from the matching page.</p>
    </form>}
    {tab==='receipts'&&<section className="space-y-4">
      <div className="system-card flex flex-wrap items-end justify-between gap-3 p-4"><div><h2 className="text-xl font-black">Receipt folders</h2><p className="text-sm text-slate-600">Browse saved purchases by year, month and day.</p></div><div className="flex flex-wrap gap-2"><select aria-label="Filter year" className={field} value={selectedYear} onChange={event=>{setSelectedYear(event.target.value);setSelectedMonth('');}}><option value="">All years</option>{years.map(year=><option key={year}>{year}</option>)}</select><select aria-label="Filter month" className={field} value={selectedMonth} onChange={event=>setSelectedMonth(event.target.value)}><option value="">All months</option>{[...new Set(receipts.filter(r=>!selectedYear||String(r.purchase_date).startsWith(selectedYear)).map(r=>String(r.purchase_date).slice(0,7)))].filter(x=>/^\d{4}-\d{2}$/.test(x)).sort().reverse().map(month=><option key={month}>{month}</option>)}</select><button type="button" onClick={reload} className="btn-secondary" disabled={busy}><RefreshCw size={16} className="mr-2 inline"/>Refresh</button></div></div>
      {!Object.keys(grouped).length?<div className="system-card p-6 text-sm text-slate-600">{busy?'Loading receipts…':'No saved receipts yet. Start a new receipt to create the first folder.'}</div>:Object.entries(grouped).map(([year,months])=>(
        <FolderGroup key={year} label={year} defaultOpen={!!selectedYear}>
          {Object.entries(months).map(([month,days])=>(<FolderGroup key={month} label={month} defaultOpen={!!selectedMonth}>
            {Object.entries(days).map(([day,dayReceipts])=>(<FolderGroup key={day} label={day} defaultOpen>
              <div className="space-y-3">{dayReceipts.map(renderReceiptCard)}</div>
            </FolderGroup>))}
          </FolderGroup>))}
        </FolderGroup>
      ))}
      <Link to="/item-matching" className="inline-flex items-center gap-2 rounded-xl border border-[#E7D9D1] bg-white px-4 py-3 text-sm font-bold text-[#704538]">{pendingCount>0&&<CircleAlert size={16}/>}Item matching{pendingCount>0?` · ${pendingCount} unlisted`:''}</Link>
    </section>}
    <DeleteConfirmModal isOpen={!!discardTarget} title={discardTarget?'Discard receipt draft from “'+(discardTarget.supplier_name||'Supplier')+'”?':'Discard receipt draft'} loading={busy} onClose={()=>{if(!busy)setDiscardTarget(null);}} onConfirm={discardDraft}/>
  </main>;
}
