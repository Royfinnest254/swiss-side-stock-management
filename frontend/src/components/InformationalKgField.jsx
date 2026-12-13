export default function InformationalKgField({ value, onChange, disabled = false }) {
  return (
    <div className="space-y-1.5 col-span-2">
      <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">
        Kg on hand (informational)
      </label>
      <input
        type="number"
        min="0"
        step="0.001"
        className="input-field"
        value={value ?? ''}
        onChange={onChange}
        disabled={disabled}
        placeholder="Optional kg reading"
      />
      <p className="px-1 text-xs text-[#6B7280]">
        Reference only. This does not change stock quantity, reorder suggestions, or report totals.
      </p>
    </div>
  );
}
