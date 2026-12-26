import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, MapPin } from 'lucide-react';
import Modal from './Modal';
import api, { getApiErrorMessage } from '../lib/api';

let cachedLocations=[];
let locationsRequest=null;
export default function InventoryLocationAction({ item, sourceTable, onComplete }) {
  const [locations,setLocations]=useState(cachedLocations);
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  const [quantity,setQuantity]=useState('');
  const [note,setNote]=useState('');
  const isAsset=item?.item_type==='tracked'||sourceTable==='accommodation_house_items';
  const buildings=useMemo(()=>locations.filter(location=>location.type==='building'),[locations]);
  useEffect(()=>{if(cachedLocations.length){setLocations(cachedLocations);return;}if(!locationsRequest)locationsRequest=api.get('/locations').then(data=>{cachedLocations=data.locations||[];return cachedLocations;}).finally(()=>{locationsRequest=null;});locationsRequest.then(setLocations).catch(()=>{});},[]);
  function show(){
    const active=localStorage.getItem('swiss_side_location_id');
    const main=locations.find(location=>location.name==='Main Building');
    const first=locations[0];
    setFrom(active&&active!=='all'?active:String(item.location_id||main?.id||first?.id||''));
    setTo(String((buildings.find(location=>String(location.id)!==String(active))||buildings.find(location=>String(location.id)!==String(item.location_id))||{}).id||''));
    setQuantity('');setNote('');setError('');setOpen(true);
  }
  async function submit(event){
    event.preventDefault();setBusy(true);setError('');
    try{
      if(isAsset) await api.patch(`/transfers/assets/${sourceTable}/${item.id}/location`,{location_id:Number(to)});
      else await api.post('/transfers',{source_table:sourceTable,item_id:Number(item.id),from_location_id:Number(from),to_location_id:Number(to),quantity:Number(quantity),note});
      setOpen(false);if(onComplete)await onComplete();else window.location.reload();
    }catch(err){setError(getApiErrorMessage(err,'The location change could not be saved.'));}
    finally{setBusy(false);}
  }
  return <>
    {isAsset&&item.location_id&&<span className="mr-1 inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-600" title="Assigned building"><MapPin size={11}/>{locations.find(row=>Number(row.id)===Number(item.location_id))?.name||'Main Building'}</span>}
    {localStorage.getItem('swiss_side_location_id')==='all'&&item.location_breakdown&&<span className="mr-1 inline-flex max-w-64 items-center rounded-full bg-[#FFF8F4] px-2 py-1 text-[10px] font-semibold text-[#704538]" title="Stock at each location">{item.location_breakdown}</span>}
    <button type="button" title={isAsset?'Move to Building':'Transfer Stock'} aria-label={isAsset?`Move ${item.name} to another building`:`Transfer ${item.name} between locations`} onClick={show} className="inline-flex min-h-8 items-center justify-center gap-1 rounded-full border border-[#E7D9D1] bg-white px-2.5 text-[10px] font-black uppercase tracking-wide text-[#704538] hover:bg-[#FFF8F4]"><ArrowLeftRight size={13}/>{isAsset?'Move':'Transfer'}</button>
    <Modal isOpen={open} onClose={()=>{if(!busy)setOpen(false);}} title={isAsset?'Move equipment to a building':'Transfer stock between locations'}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-600">{item.name} · {item.unit||'item'}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {isAsset?<label className="text-xs font-bold sm:col-span-2">Building<select required className="input-field mt-1" value={to} onChange={event=>setTo(event.target.value)}><option value="">Choose building</option>{buildings.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select></label>:<>
            <label className="text-xs font-bold">From<select required className="input-field mt-1" value={from} onChange={event=>setFrom(event.target.value)}><option value="">Choose source</option>{locations.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
            <label className="text-xs font-bold">To<select required className="input-field mt-1" value={to} onChange={event=>setTo(event.target.value)}><option value="">Choose destination</option>{locations.filter(location=>String(location.id)!==String(from)).map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
            <label className="text-xs font-bold sm:col-span-2">Amount to transfer<input required className="input-field mt-1" type="number" min="0.001" max={item.quantity} step="any" value={quantity} onChange={event=>setQuantity(event.target.value)} placeholder={`Available here: ${item.quantity} ${item.unit||''}`}/></label>
            <label className="text-xs font-bold sm:col-span-2">Note (optional)<input className="input-field mt-1" maxLength={500} value={note} onChange={event=>setNote(event.target.value)} placeholder="Reason or handover note"/></label>
          </>}
        </div>
        {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button><button className="btn-primary" disabled={busy||!to||(isAsset?false:!from||!quantity)}>{busy?'Saving…':isAsset?'Move asset':'Transfer stock'}</button></div>
      </form>
    </Modal>
  </>;
}
