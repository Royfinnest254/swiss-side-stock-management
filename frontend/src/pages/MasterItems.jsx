import { useState } from 'react';
import api, { getApiErrorMessage } from '../lib/api';
import { downloadTemplate, readTemplate } from '../lib/excelTemplates';

const departments=['Kitchen','Spa','Shop','Gym','Supplies','Laundry','General Supplies'];
const headers=['Department','Item','Unit','Store_area','Opening_stock','Unit_price','Alert_below','Restock_target'];
export default function MasterItems(){
  const [rows,setRows]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  async function read(file){
    if(!file)return;
    try{
      const data=await readTemplate(file);
      if(data[0]?.map(x=>x.trim().toLowerCase()).join(',')!==headers.map(x=>x.toLowerCase()).join(','))throw Error('Use the downloaded master item template.');
      const parsed=data.slice(1).filter(r=>r.some(x=>x.trim())).map(([department,name,unit,area,stock,price,minimum,target])=>({
        department:department?.trim(),name:name?.trim(),unit:unit?.trim(),area:area?.trim()||'',
        stock:stock===''?'0':stock,price:price===''?'0':price,minimum:minimum===''?'0':minimum,target:target===''?'0':target
      }));
      if(!parsed.length||parsed.some(r=>!departments.includes(r.department)||!r.name||!r.unit||
        [r.stock,r.price,r.minimum,r.target].some(n=>n==null||!Number.isFinite(Number(n))||Number(n)<0)||
        (Number(r.minimum)>0&&Number(r.target)<=Number(r.minimum))))throw Error('Check departments, names, units, prices and stock targets.');
      if(new Set(parsed.map(r=>r.department+':'+r.name.toLowerCase())).size!==parsed.length)throw Error('Duplicate item names within a department.');
      setRows(parsed);setMessage('Review new items before creating them. Existing names will be rejected.');
    }catch(e){setRows(null);setMessage(e.message);}
  }
  async function save(){
    if(!rows||!window.confirm('Create these new inventory items and opening balances?'))return;
    setBusy(true);
    try{const r=await api.post('/daily-entry/master-items',{items:rows});setRows(null);setMessage(r.created+' items created.');}
    catch(e){setMessage(getApiErrorMessage(e));}finally{setBusy(false);}
  }
  return <section className="system-card space-y-4 p-5"><h2 className="text-xl font-black">Initial master items</h2>
    <p className="text-sm text-slate-600">Use one generic name and one stock unit per department item. Enter opening stock and unit price only for new items. Existing items are never overwritten.</p>
    <button className="btn-secondary" onClick={()=>downloadTemplate('master-items-template',{title:'Master inventory items',headers,rows:departments.map(d=>[d,'','','','','','','']),editable:[0,1,2,3,4,5,6,7],widths:[24,36,18,24,20,18,18,20],lists:{0:departments},instructions:['Add one new item per row. Choose a department and enter its stock unit.','Prices are KES per stock unit. Set a target above the alert level.','Existing items are not overwritten. Add rows as needed.']})}>Download master template</button>
    <label className="block text-sm font-bold">Upload completed workbook<input className="input-field mt-1" type="file" accept=".xlsx,.csv" onChange={e=>read(e.target.files[0])}/></label>
    {message&&<p role="status" className="text-sm text-amber-800">{message}</p>}
    {rows&&<><div className="max-h-64 overflow-auto">{rows.map((r,i)=><p key={i} className="text-sm">{r.department} · {r.name} · {r.stock} {r.unit} · KES {r.price}</p>)}</div>
    <button disabled={busy} className="btn-primary" onClick={save}>Confirm and create items</button></>}
  </section>;
}
