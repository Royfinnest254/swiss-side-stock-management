import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, PackagePlus, Search } from 'lucide-react';

const normalize = value => String(value || '').toLocaleLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const scoreText = (text, query) => {
  const value = normalize(text);
  if (!value || !query) return 0;
  if (value === query) return 100;
  if (value.startsWith(query)) return 75;
  if (value.includes(query)) return 50;
  const tokens = query.split(' ').filter(Boolean);
  const matched = tokens.filter(token => value.includes(token)).length;
  return tokens.length && matched === tokens.length ? 30 : matched ? 10 : 0;
};

/** Searchable, keyboard-friendly item picker. `items` may include supplier_aliases. */
export default function SmartItemCombobox({
  items = [], department = null, supplierId = null, supplierName = '', allowUnlistedCreate = false,
  onSelect = () => {}, onCreateUnlisted = () => {}, value = '', placeholder = 'Search inventory items', disabled = false,
  inputId, className = '',
}) {
  const [queryState, setQueryState] = useState({ value, query: value });
  const query = queryState.value === value ? queryState.query : value;
  const setQuery = next => setQueryState({ value, query: next });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const close = event => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const matches = useMemo(() => {
    const search = normalize(query);
    return items.map(item => {
      const aliases = Array.isArray(item.supplier_aliases) ? item.supplier_aliases : [];
      const ownAliases = aliases.map(alias => typeof alias === 'string' ? alias : alias.raw_name).filter(Boolean);
      const nameScore = scoreText(item.name, search);
      const codeScore = scoreText(item.sku || item.code, search);
      const aliasScore = Math.max(0, ...ownAliases.map(alias => scoreText(alias, search)));
      const supplierMatches = aliases.some(alias => typeof alias === 'object' && (
        (supplierId != null && Number(alias.supplier_id) === Number(supplierId)) ||
        (supplierName.trim() && normalize(alias.supplier_name) === normalize(supplierName))
      ));
      const deptMatches = !department || String(item.source_table || '').toLowerCase() === String(department).toLowerCase() || String(item.department || '').toLowerCase() === String(department).toLowerCase();
      return { item, score: Math.max(nameScore, codeScore, aliasScore), supplierMatches, deptMatches };
    }).filter(row => row.score > 0 && row.deptMatches)
      .sort((a, b) => Number(b.supplierMatches) - Number(a.supplierMatches) || b.score - a.score || String(a.item.name).localeCompare(String(b.item.name)))
      .slice(0, 30);
  }, [items, query, department, supplierId, supplierName]);

  const createLabel = query.trim() ? `+ Add “${query.trim()}” as an unlisted item` : '';
  const optionCount = matches.length + (allowUnlistedCreate && query.trim() ? 1 : 0);
  const choose = item => {
    const enteredQuery = query.trim();
    setQuery(`${item.department ? `${item.department} · ` : ''}${item.name}${item.unit ? ` (${item.unit})` : ''}`);
    setOpen(false);
    onSelect(item, enteredQuery);
  };

  function onKeyDown(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(index => Math.min(index < 0 ? 0 : index + 1, Math.max(0, optionCount - 1))); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setActive(index => index < 0 ? Math.max(0, optionCount - 1) : Math.max(0, index - 1)); }
    else if (event.key === 'Escape') { setOpen(false); }
    else if (event.key === 'Enter' && open && optionCount) {
      event.preventDefault();
      const selectedIndex=Math.max(0,active);
      if (selectedIndex < matches.length) choose(matches[selectedIndex].item);
      else { onCreateUnlisted(query.trim()); setOpen(false); }
    }
    // Tab is intentionally left native so the next field (usually quantity) receives focus.
  }

  return <div ref={rootRef} className={`relative min-w-0 ${className}`}>
    <div className="relative">
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef} id={inputId} type="text" role="combobox" aria-autocomplete="list" aria-expanded={open}
        aria-controls={inputId ? `${inputId}-options` : undefined} aria-activedescendant={open && optionCount ? `${inputId || 'item-picker'}-option-${active}` : undefined}
        autoComplete="off" className="input-field w-full min-w-0 pl-9 pr-9" disabled={disabled} value={query}
        placeholder={placeholder} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true); }} onKeyDown={onKeyDown}
      />
      <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
    </div>
    {open && !disabled && <div id={inputId ? `${inputId}-options` : undefined} role="listbox" className="absolute z-50 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
      {!matches.length && !allowUnlistedCreate && <p className="px-3 py-4 text-sm text-slate-500">No matching item in {department || 'the selected inventory'}.</p>}
      {matches.map(({ item, supplierMatches }, index) => <button
        type="button" role="option" aria-selected={active === index} id={`${inputId || 'item-picker'}-option-${index}`}
        key={`${item.source_table}:${item.id}`} onMouseEnter={() => setActive(index)} onMouseDown={event => event.preventDefault()}
        onClick={() => choose(item)} className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm ${active === index ? 'bg-[#FFF5F0]' : 'hover:bg-slate-50'}`}
      ><span className="min-w-0"><span className="block truncate font-semibold">{item.name}</span><span className="block truncate text-xs text-slate-500">{item.department || item.source_table} · {item.unit || item.base_unit || 'unit'}{item.item_type === 'purchase_only' ? ' · no stock count' : ''}</span>{supplierMatches && <span className="mt-1 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Bought from this supplier before</span>}</span>{active === index && <Check size={16} className="shrink-0 text-[#A0604E]" />}</button>)}
      {allowUnlistedCreate && query.trim() && <button type="button" role="option" aria-selected={active === matches.length} id={`${inputId || 'item-picker'}-option-${matches.length}`}
        onMouseEnter={() => setActive(matches.length)} onMouseDown={event => event.preventDefault()} onClick={() => { onCreateUnlisted(query.trim()); setOpen(false); }}
        className={`mt-1 flex w-full items-center gap-2 rounded-lg border-t px-3 py-3 text-left text-sm font-bold text-[#704538] ${active === matches.length ? 'bg-[#FFF5F0]' : 'hover:bg-slate-50'}`}><PackagePlus size={16}/>{createLabel}</button>}
    </div>}
  </div>;
}
