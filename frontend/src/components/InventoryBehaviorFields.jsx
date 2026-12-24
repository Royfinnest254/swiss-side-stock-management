export default function InventoryBehaviorFields({ value, onChange, reorderLevel, onReorderLevelChange, disabled = false, menuDriven = false }) {
  const itemType = value.item_type || 'stocked';
  const automatic = !!value.auto_reorder_enabled;
  return (
    <section className="col-span-2 rounded-2xl border border-[#E8DED9] bg-[#FFFCFA] p-4 space-y-3">
      <div>
        <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF]">How should we keep track of this item?</label>
        <select className="input-field mt-1" value={itemType} disabled={disabled} onChange={e => {
          const nextType = e.target.value;
          onChange({ ...value, item_type: nextType, auto_reorder_enabled: nextType === 'stocked' ? automatic : false });
          if (nextType !== 'stocked') onReorderLevelChange(0);
        }}>
          <option value="stocked">Keep a stock count</option>
          <option value="tracked">Keep the item on the list only</option>
          <option value="purchase_only">Buy when needed, without a stock count</option>
        </select>
        <p className="mt-1 text-xs text-slate-500">Choose the option that fits how staff use this item.</p>
      </div>
      {itemType === 'stocked' && menuDriven && <p className="text-xs text-slate-600">Kitchen purchases are calculated from menus, recipes and guest counts in Weekly Shopping.</p>}
      {itemType === 'stocked' && !disabled && !menuDriven && <>
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={automatic} onChange={e => onChange({ ...value, item_type: 'stocked', auto_reorder_enabled: e.target.checked })} />
          Show this item in Weekly Shopping when stock is low
        </label>
        {automatic && <div className="grid grid-cols-2 gap-3">
          <div><label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF]">Show alert when stock falls below</label><input type="number" step="0.001" min="0.001" required className="input-field mt-1" value={reorderLevel ?? ''} onChange={e => onReorderLevelChange(e.target.value)} /></div>
          <div><label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF]">Suggested amount to buy</label><input type="number" step="0.001" min={Number(reorderLevel || 0) + 0.001} required className="input-field mt-1" value={value.reorder_target ?? ''} onChange={e => onChange({ ...value, reorder_target: e.target.value })} /></div>
        </div>}
      </>}
      {itemType === 'purchase_only' && <p className="text-xs text-slate-500">No stock count is kept for this item. Add it to a shopping list when you need to buy it.</p>}
    </section>
  );
}
