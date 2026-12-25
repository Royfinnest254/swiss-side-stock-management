export default function PurchaseConversionFields({baseUnit='',purchaseUnit='',factor='1',onChange,disabled=false}) {
  const unit=baseUnit||'base units';
  return <fieldset disabled={disabled} className="col-span-full space-y-2 rounded-xl border border-[#E7D9D1] bg-[#FFFCFA] p-3">
    <legend className="px-1 text-xs font-black uppercase tracking-wide text-[#704538]">Purchase unit conversion</legend>
    <div className="grid gap-2 sm:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2"><span className="block text-[10px] font-bold uppercase text-slate-500">Base stock unit</span><strong className="mt-1 block">{unit}</strong></div>
      <label className="space-y-1 text-xs font-bold text-slate-600"><span>Usual purchase unit</span><input className="input-field" value={purchaseUnit} onChange={event=>onChange({default_purchase_unit:event.target.value})} placeholder={unit}/></label>
      <label className="space-y-1 text-xs font-bold text-slate-600"><span>Base units in one purchase unit</span><input className="input-field" type="number" min="0.0001" step="any" value={factor} onChange={event=>onChange({conversion_factor:event.target.value})}/></label>
    </div>
    <p className="text-xs text-slate-500">Stock counts, recipe amounts and reports use {baseUnit||'the base stock unit'}. One {purchaseUnit||unit} received adds {factor||'1'} {unit} to stock.</p>
  </fieldset>;
}
