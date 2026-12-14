import { useEffect, useMemo, useState } from 'react';
import api from '../lib/api';
import {
  ArrowLeft, ArrowRight, CalendarDays, Check, ChevronDown, CircleHelp,
  ClipboardCheck, Info, Loader2, Plus, Search, Sparkles, Users,
} from 'lucide-react';

const formatDate = (date) => {
  const local = new Date(date);
  return Number.isNaN(local.getTime()) ? '' : local.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

const localDateValue = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export default function StockPlanning() {
  const [step, setStep] = useState('count');
  const [items, setItems] = useState([]);
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState('');
  const [stocktakeId, setStocktakeId] = useState(null);
  const [stocktakePosted, setStocktakePosted] = useState(false);
  const [savedPlans, setSavedPlans] = useState([]);
  const [savingCount, setSavingCount] = useState(false);
  const [postingCount, setPostingCount] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('all');
  const [planName, setPlanName] = useState('Operational purchase plan');
  const [planDate, setPlanDate] = useState(localDateValue());
  const [needBy, setNeedBy] = useState('');
  const [sources, setSources] = useState({ routine: true, bookings: false, event: false, manual: false });
  const [guestCount, setGuestCount] = useState('');
  const [mealCount, setMealCount] = useState('');
  const [eventName, setEventName] = useState('');
  const [eventCount, setEventCount] = useState('');
  const [plannedItemId, setPlannedItemId] = useState('');
  const [plannedItemName, setPlannedItemName] = useState('');
  const [plannedQty, setPlannedQty] = useState('');
  const [plannedUnit, setPlannedUnit] = useState('units');
  const [plannedReason, setPlannedReason] = useState('One-time operational need');
  const [notice, setNotice] = useState('');
  const [buyAdjustments, setBuyAdjustments] = useState({});
  const [decisions, setDecisions] = useState({});

  useEffect(() => {
    let active = true;
    api.get('/stock-planning/inventory')
      .then((data) => {
        if (!active) return;
        const rows = data.results || [];
        setItems(rows.map((item) => ({
          id: `${item.source_table}:${item.id}`, inventory_item_id: Number(item.id), source_table: item.source_table,
          name: item.name, group: item.department, unit: item.unit || 'units',
          book: Number(item.quantity || 0), count: '',
          min: Number(item.reorder_level || 0), target: Number(item.reorder_target || 0),
          autoReorderEnabled: Number(item.auto_reorder_enabled || 0),
          routine: 0, guest: 0, event: 0, incoming: 0,
          reason: Number(item.auto_reorder_enabled) && Number(item.reorder_level) > 0
            && Number(item.quantity) < Number(item.reorder_level)
            ? `Below minimum (${item.reorder_level} ${item.unit || ''}); review the restock target.`
            : 'Staff-entered operating need or optional planning signal.',
        })));
        setInventoryError('');
      })
      .catch((err) => {
        if (active) setInventoryError(err.error || 'Could not load live inventory. Paste the stock-planning SQL, then refresh this page.');
      })
      .finally(() => { if (active) setInventoryLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    api.get('/stock-planning/plans')
      .then((data) => setSavedPlans(data.results || []))
      .catch(() => setSavedPlans([]));
  }, []);

  const filteredItems = useMemo(() => items.filter((item) => {
    const matchesSearch = `${item.name} ${item.group}`.toLowerCase().includes(search.toLowerCase());
    const matchesDepartment = department === 'all' || item.group === department;
    return matchesSearch && matchesDepartment;
  }), [items, search, department]);

  const counted = items.filter((item) => item.count !== '').length;
  const progress = items.length ? Math.round((counted / items.length) * 100) : 0;
  const departments = [...new Set(items.map((item) => item.group))];

  const updateCount = (id, value) => {
    if (stocktakePosted) return;
    setItems((current) => current.map((item) => item.id === id ? { ...item, count: value } : item));
  };
  const updateDecision = (id, value) => setDecisions((current) => ({ ...current, [id]: value }));
  const toggleSource = (key) => setSources((current) => ({ ...current, [key]: !current[key] }));
  const getDemand = (item) => item.routine + (sources.bookings ? item.guest : 0) + (sources.event ? item.event : 0) + (item.plannedNeed || 0);
  const getBuyQty = (item) => {
    const onHand = item.count === '' ? Number(item.book || 0) : Number(item.count || 0);
    const plannedDemand = getDemand(item);
    const forecastNeed = plannedDemand > 0 ? plannedDemand + (item.autoReorderEnabled ? item.min : 0) - onHand - item.incoming : 0;
    const targetGap = item.autoReorderEnabled && item.target > item.min && onHand <= item.min
      ? item.target - onHand - item.incoming : 0;
    return Math.max(forecastNeed, targetGap, 0);
  };
  const getAdjustedBuyQty = (item) => buyAdjustments[item.id] ?? getBuyQty(item);

  const addPlannedNeed = () => {
    const qty = Number(plannedQty);
    if (!Number.isFinite(qty) || qty <= 0 || (!plannedItemId && !plannedItemName.trim())) {
      setNotice('Choose an existing item or enter a name, then add a quantity.');
      return;
    }
    if (plannedItemId) {
      const id = plannedItemId;
      setItems((current) => current.map((item) => item.id === id ? { ...item, plannedNeed: (item.plannedNeed || 0) + qty, plannedReason } : item));
    } else {
      const newItem = {
        id: `manual-${Date.now()}`, inventory_item_id: null, source_table: null, isOneTime: true,
        name: plannedItemName.trim(), group: department === 'all' ? 'Other operations' : department,
        unit: plannedUnit.trim() || 'units', book: 0, count: '0', min: 0, target: 0, routine: 0, guest: 0, event: 0, plannedNeed: qty, incoming: 0,
        reason: plannedReason,
      };
      setItems((current) => [...current, newItem]);
      setDecisions((current) => ({ ...current, [newItem.id]: 'buy' }));
    }
    setPlannedItemId('');
    setPlannedItemName('');
    setPlannedQty('');
    setPlannedUnit('units');
    setNotice('The need was added to this plan.');
  };

  const notify = (message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 3000);
  };

  const saveCount = async () => {
    if (!items.length) {
      notify('No inventory items are available to count.');
      return null;
    }
    setSavingCount(true);
    try {
      const response = await api.post('/stock-planning/stocktakes', {
        id: stocktakeId,
        name: planName,
        count_date: planDate,
        scope_department: 'all',
        lines: items.filter(item => !item.isOneTime).map(item => ({
          source_table: item.source_table,
          inventory_item_id: item.inventory_item_id,
          counted_quantity: item.count === '' ? null : Number(item.count),
        })),
      });
      setStocktakeId(response.session.id);
      setNotice(`Count draft #${response.session.id} saved. Inventory has not been changed yet.`);
      return response.session.id;
    } catch (err) {
      setInventoryError(err.error || 'Could not save the count draft.');
      return null;
    } finally { setSavingCount(false); }
  };

  const applyCount = async () => {
    const currentId = await saveCount();
    if (!currentId) return notify('Save the count draft, then apply it to inventory.');
    if (!window.confirm('Apply the counted quantities to live inventory? This updates stock balances and records each difference in inventory history.')) return;
    setPostingCount(true);
    try {
      await api.post(`/stock-planning/stocktakes/${currentId}/post`, {});
      setStocktakePosted(true);
      setItems(current => current.map(item => ({ ...item, book: item.count === '' ? item.book : Number(item.count) })));
      setNotice('Count applied to inventory and differences recorded.');
    } catch (err) {
      setNotice(err.error || 'Could not apply the count. Recount items that changed during the session.');
    } finally { setPostingCount(false); }
  };

  const savePlan = async () => {
    const currentStocktakeId = stocktakePosted ? stocktakeId : await saveCount();
    if (!currentStocktakeId) return;
    const sourceRecords = [];
    const sourceIndex = {};
    const addSource = (key, record) => { sourceIndex[key] = sourceRecords.length; sourceRecords.push(record); };
    addSource('routine', { source_type: 'routine', source_label: 'Routine operations', period_start: planDate, period_end: needBy || null });
    if (sources.bookings) addSource('guest', { source_type: 'guest_bookings', source_label: 'Aggregate booking summary', period_start: planDate, period_end: needBy || null, people_count: guestCount === '' ? null : Number(guestCount), service_count: mealCount === '' ? null : Number(mealCount), notes: 'Aggregate counts only; no guest names or allergy details.' });
    if (sources.event) addSource('event', { source_type: 'event_group', source_label: eventName || 'Event or group', period_start: planDate, period_end: needBy || null, people_count: eventCount === '' ? null : Number(eventCount) });
    if (sources.manual || items.some(item => item.plannedNeed > 0 && !item.plannedReason?.includes('Event') && !item.plannedReason?.includes('Guest'))) {
      addSource('manual', { source_type: 'manual_request', source_label: 'One-time staff needs', period_start: planDate, period_end: needBy || null });
    }
    if (items.some(item => item.plannedNeed > 0 && item.plannedReason?.includes('Event')) && sourceIndex.event == null) {
      addSource('event', { source_type: 'event_group', source_label: eventName || 'Event or group', period_start: planDate, period_end: needBy || null, people_count: eventCount === '' ? null : Number(eventCount) });
    }
    if (items.some(item => item.plannedNeed > 0 && item.plannedReason?.includes('Guest')) && sourceIndex.guest == null) {
      addSource('guest', { source_type: 'guest_bookings', source_label: 'Guest request', period_start: planDate, period_end: needBy || null, notes: 'Item-specific staff-entered need.' });
    }
    if (items.some(item => item.autoReorderEnabled && item.min > 0)) addSource('low_stock', { source_type: 'low_stock', source_label: 'Minimum and restock target review' });

    const planLines = items.filter(item => {
      const quantity = getAdjustedBuyQty(item);
      return quantity > 0 || item.plannedNeed > 0 || ['buy', 'hold', 'skip'].includes(decisions[item.id]);
    }).map(item => {
      const decision = decisions[item.id] || 'pending';
      const suggested = getAdjustedBuyQty(item);
      const needs = [];
      const onHand = item.count === '' ? Number(item.book || 0) : Number(item.count || 0);
      if (item.autoReorderEnabled && item.min > 0 && onHand <= item.min && sourceIndex.low_stock != null) {
        needs.push({ source_index: sourceIndex.low_stock, quantity: Math.max(0, item.target - onHand - item.incoming), notes: 'Minimum and target check' });
      }
      if (item.plannedNeed > 0) {
        const idx = item.plannedReason?.includes('Event') ? sourceIndex.event
          : item.plannedReason?.includes('Guest') ? sourceIndex.guest : sourceIndex.manual;
        if (idx != null) needs.push({ source_index: idx, quantity: item.plannedNeed, notes: item.plannedReason || null });
      }
      return {
        line_origin: item.isOneTime ? 'one_time' : 'inventory',
        source_table: item.source_table,
        inventory_item_id: item.inventory_item_id,
        item_name_snapshot: item.name,
        department_snapshot: item.group,
        unit_snapshot: item.unit,
        on_hand_snapshot: item.count === '' ? Number(item.book || 0) : Number(item.count || 0),
        incoming_quantity: Number(item.incoming || 0),
        minimum_snapshot: item.min,
        target_snapshot: item.target,
        suggested_quantity: suggested,
        approved_quantity: decision === 'buy' ? suggested : null,
        decision,
        reason: item.plannedReason || item.reason,
        needs,
      };
    });
    setSavingPlan(true);
    try {
      const response = await api.post('/stock-planning/plans', {
        stocktake_id: currentStocktakeId,
        name: planName,
        scope_department: 'all',
        started_on: planDate,
        need_by_date: needBy || null,
        sources: sourceRecords,
        lines: planLines,
      });
      const refreshed = await api.get('/stock-planning/plans');
      setSavedPlans(refreshed.results || []);
      setNotice(`Purchase plan #${response.id} saved for review. It is separate from existing shopping lists.`);
    } catch (err) {
      setNotice(err.error || 'Could not save this purchase plan.');
    } finally { setSavingPlan(false); }
  };

  const sourcesList = [
    { key: 'routine', label: 'Routine operations', detail: 'Kitchen, spa, laundry, cleaning and other regular use', icon: ClipboardCheck, optional: false },
    { key: 'bookings', label: 'Guest bookings', detail: 'Optional booking totals; use aggregate counts only', icon: Users, optional: true },
    { key: 'event', label: 'Event or group plan', detail: 'A meeting, event, large group or special service', icon: CalendarDays, optional: true },
    { key: 'manual', label: 'One-time staff need', detail: 'An unexpected or non-guest purchase request', icon: Plus, optional: true },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <section className="overflow-hidden rounded-[28px] border border-[#E8DED9] bg-gradient-to-br from-[#FFFCFA] via-white to-[#F6F8FB] shadow-sm">
        <div className="flex flex-col gap-5 p-5 sm:p-7 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-3xl">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-emerald-700"><ClipboardCheck size={13} /> Live inventory</div>
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-400">Separate operational planning workspace</p>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-[#1A1A1A] sm:text-3xl">Stock count &amp; purchase plan</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Start this whenever a count or purchase decision is needed. It brings routine operations, guest bookings, events and one-time requests into one review while keeping counts separate from purchase history.</p>
          </div>
          <div className="grid w-full gap-3 rounded-2xl border border-white bg-white/85 p-4 shadow-sm sm:grid-cols-2 lg:max-w-[490px]">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Plan name<input value={planName} onChange={(event) => setPlanName(event.target.value)} className="input-field mt-1 h-10 w-full normal-case tracking-normal text-slate-800" /></label>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Started on<input type="date" value={planDate} onChange={(event) => setPlanDate(event.target.value)} className="input-field mt-1 h-10 w-full normal-case tracking-normal text-slate-800" /></label>
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 sm:col-span-2">Plan through / next expected purchase date<input type="date" value={needBy} onChange={(event) => setNeedBy(event.target.value)} className="input-field mt-1 h-10 w-full normal-case tracking-normal text-slate-800" /><span className="mt-1 block font-normal normal-case tracking-normal text-slate-400">Optional: helps staff judge how long the counted stock needs to last.</span></label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#F0E9E6] bg-white/70 px-5 py-3 text-[10px] text-slate-500 sm:px-7"><Info size={14} className="text-[#A0604E]" /><span>Counts are saved separately. Applying a count updates inventory balances and records differences in inventory history.</span></div>
      </section>

      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-100 bg-white p-2 shadow-sm">
        {[['count', '1', 'Count stock'], ['demand', '2', 'Plan demand'], ['review', '3', 'Review purchases']].map(([id, number, label]) => (
          <button key={id} type="button" onClick={() => setStep(id)} className={`flex items-center justify-center gap-2 rounded-xl px-2 py-3 text-xs font-black transition ${step === id ? 'bg-[#F7EEEB] text-[#A0604E]' : 'text-slate-400 hover:bg-slate-50 hover:text-slate-600'}`}><span className={`grid h-6 w-6 place-items-center rounded-full text-[10px] ${step === id ? 'bg-[#A0604E] text-white' : 'bg-slate-100 text-slate-500'}`}>{number}</span><span className="hidden sm:inline">{label}</span><span className="sm:hidden">{id === 'demand' ? 'Demand' : id === 'review' ? 'Review' : 'Count'}</span></button>
        ))}
      </div>

      {step === 'count' && <section className="system-card overflow-hidden p-0">
        <div className="flex flex-col gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A0604E]">Physical count · {formatDate(planDate)}</p><h3 className="mt-1 text-lg font-black">Count what is here</h3><p className="mt-1 text-xs text-slate-500">Enter actual quantities. Saving a draft does not change live stock; applying it is a separate action.</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={savingCount || inventoryLoading || !items.length || stocktakePosted} onClick={saveCount} className="btn-secondary h-10 shrink-0 disabled:opacity-50">{savingCount ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {stocktakePosted ? 'Count applied' : 'Save count draft'}</button><button type="button" disabled={postingCount || savingCount || !items.length || stocktakePosted} onClick={applyCount} className="btn-primary h-10 shrink-0 disabled:opacity-50">{postingCount ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} {stocktakePosted ? 'Applied to inventory' : 'Apply count to inventory'}</button></div></div>
        {inventoryError && <div role="alert" className="mx-5 mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 sm:mx-6">{inventoryError}</div>}
        <div className="space-y-4 p-5 sm:p-6">{inventoryLoading && <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-500"><Loader2 size={18} className="animate-spin text-[#A0604E]" /> Loading live inventory…</div>}<div className="flex items-center gap-3"><span className="shrink-0 text-xs font-bold text-slate-600">{counted} of {items.length} counted</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#A0604E] transition-all" style={{ width: `${progress}%` }} /></div><span className="text-xs font-bold text-slate-400">{progress}%</span></div>
          <div className="flex flex-col gap-2 sm:flex-row"><label className="relative min-w-0 flex-1"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search counted items" className="input-field h-10 w-full pl-9" /></label><label className="relative"><select value={department} onChange={(event) => setDepartment(event.target.value)} className="input-field h-10 w-full appearance-none pr-8 sm:min-w-52"><option value="all">All departments / groups</option>{departments.map((group) => <option key={group}>{group}</option>)}</select><ChevronDown size={14} className="pointer-events-none absolute right-3 top-3 text-slate-400" /></label></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[690px] text-left"><thead><tr className="border-b border-slate-100 text-[9px] font-black uppercase tracking-widest text-slate-400"><th className="px-3 py-3">Item / group</th><th className="px-3 py-3">Recorded balance</th><th className="px-3 py-3">Counted now</th><th className="px-3 py-3">Difference</th><th className="px-3 py-3">Status</th></tr></thead><tbody className="divide-y divide-slate-50">{filteredItems.map((item) => { const actual = item.count === '' ? null : Number(item.count); const variance = actual === null ? null : actual - item.book; return <tr key={item.id}><td className="px-3 py-4"><p className="text-xs font-bold text-slate-800">{item.name}</p><p className="mt-1 text-[10px] text-slate-400">{item.group} · {item.unit}</p></td><td className="px-3 py-4 text-xs font-semibold text-slate-500">{item.book} {item.unit}</td><td className="px-3 py-4"><input type="number" min="0" step="0.01" value={item.count} onChange={(event) => updateCount(item.id, event.target.value)} aria-label={`Count ${item.name}`} className="input-field h-9 w-24 text-center font-bold" placeholder="Count" /></td><td className={`px-3 py-4 text-xs font-bold ${variance === null ? 'text-slate-300' : variance === 0 ? 'text-emerald-700' : 'text-amber-700'}`}>{variance === null ? '—' : variance === 0 ? 'No variance' : `${variance > 0 ? '+' : ''}${variance} ${item.unit}`}</td><td className="px-3 py-4">{variance === null ? <span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-black text-slate-500">NOT COUNTED</span> : variance === 0 ? <span className="rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-black text-emerald-700">COUNTED</span> : <span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-black text-amber-700">REVIEW VARIANCE</span>}</td></tr>; })}</tbody></table></div>
        </div><div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"><p className="text-[11px] text-slate-500">The count can be started any day. Review large differences before applying a count.</p><button type="button" disabled={savingCount || !items.length} onClick={async () => { const saved = await saveCount(); if (saved) setStep('demand'); }} className="btn-primary h-10 disabled:opacity-50">Continue to demand plan <ArrowRight size={15} /></button></div>
      </section>}

      {step === 'demand' && <section className="system-card overflow-hidden p-0">
        <div className="border-b border-slate-100 p-5 sm:p-6"><p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A0604E]">Planning signals · choose what applies</p><h3 className="mt-1 text-lg font-black">Why might we need to buy?</h3><p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">Purchases can support everyday operations, guest demand, an event, an urgent request, or another approved reason. Guest demand is optional; it is only one signal.</p></div>
        <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">{sourcesList.map(({ key, label, detail, icon: Icon, optional }) => <button type="button" key={key} onClick={() => optional && toggleSource(key)} className={`rounded-2xl border p-4 text-left transition ${sources[key] ? 'border-[#D8B9AD] bg-[#FFFCFA] ring-1 ring-[#EAD9D2]' : 'border-slate-200 bg-white hover:border-slate-300'} ${!optional ? 'cursor-default' : ''}`}><span className="flex items-start justify-between gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Icon size={17} /></span><span className={`rounded-full px-2 py-1 text-[9px] font-black uppercase tracking-wider ${sources[key] ? 'bg-[#F7EEEB] text-[#A0604E]' : 'bg-slate-100 text-slate-400'}`}>{sources[key] ? 'Included' : optional ? 'Optional' : 'Always considered'}</span></span><span className="mt-3 block text-sm font-black">{label}</span><span className="mt-1 block text-[11px] leading-5 text-slate-500">{detail}</span></button>)}</div>
        <div className="space-y-4 border-t border-slate-100 bg-slate-50/50 p-5 sm:p-6">{sources.bookings && <div className="rounded-2xl border border-sky-100 bg-white p-4"><div className="flex items-center gap-2 text-xs font-black"><Users size={15} className="text-sky-700" /> Guest booking summary <span className="rounded-full bg-sky-50 px-2 py-1 text-[9px] uppercase text-sky-700">Optional</span></div><p className="mt-1 text-[11px] text-slate-500">Enter or import aggregate totals only. Keep guest names and allergy notes in the authorized guest-service process.</p><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-[10px] font-bold text-slate-500">Expected guest stays<input type="number" min="0" value={guestCount} onChange={(event) => setGuestCount(event.target.value)} placeholder="e.g. 36" className="input-field mt-1 h-10 w-full" /></label><label className="text-[10px] font-bold text-slate-500">Meals / service covers<input type="number" min="0" value={mealCount} onChange={(event) => setMealCount(event.target.value)} placeholder="e.g. 72" className="input-field mt-1 h-10 w-full" /></label></div></div>}
          {sources.event && <div className="rounded-2xl border border-violet-100 bg-white p-4"><div className="flex items-center gap-2 text-xs font-black"><CalendarDays size={15} className="text-violet-700" /> Event or group context</div><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-[10px] font-bold text-slate-500">Event / reason<input value={eventName} onChange={(event) => setEventName(event.target.value)} placeholder="e.g. Athletics camp" className="input-field mt-1 h-10 w-full" /></label><label className="text-[10px] font-bold text-slate-500">People / services expected<input type="number" min="0" value={eventCount} onChange={(event) => setEventCount(event.target.value)} placeholder="e.g. 24" className="input-field mt-1 h-10 w-full" /></label></div><p className="mt-2 text-[10px] text-slate-500">Headcount is context. Add item quantities below only when staff know what the event requires.</p></div>}
          {(sources.manual || sources.event) && <div className="rounded-2xl border border-amber-100 bg-white p-4"><div className="flex items-center gap-2 text-xs font-black"><Plus size={15} className="text-amber-700" /> Add an item-specific need</div><p className="mt-1 text-[11px] text-slate-500">Choose an existing item to avoid duplicates, or add a one-time purchase line. Enter the quantity needed for this reason.</p><div className="mt-3 grid gap-2 sm:grid-cols-5"><label className="text-[10px] font-bold text-slate-500 sm:col-span-2">Existing item (optional)<select value={plannedItemId} onChange={(event) => { setPlannedItemId(event.target.value); setPlannedItemName(''); }} className="input-field mt-1 h-10 w-full"><option value="">Add a new one-time line…</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.group}</option>)}</select></label><label className="text-[10px] font-bold text-slate-500">New item name{!plannedItemId && <input value={plannedItemName} onChange={(event) => setPlannedItemName(event.target.value)} placeholder="Only if not listed" className="input-field mt-1 h-10 w-full" />}{plannedItemId && <span className="mt-1 flex h-10 items-center text-xs text-slate-400">Existing item selected</span>}</label><label className="text-[10px] font-bold text-slate-500">Qty<input type="number" min="0.01" step="0.01" value={plannedQty} onChange={(event) => setPlannedQty(event.target.value)} placeholder="Needed" className="input-field mt-1 h-10 w-full" /></label><label className="text-[10px] font-bold text-slate-500">Unit{!plannedItemId && <input value={plannedUnit} onChange={(event) => setPlannedUnit(event.target.value)} className="input-field mt-1 h-10 w-full" />}{plannedItemId && <span className="mt-1 flex h-10 items-center text-xs text-slate-400">Unit from item</span>}</label><label className="text-[10px] font-bold text-slate-500 sm:col-span-4">Reason<select value={plannedReason} onChange={(event) => setPlannedReason(event.target.value)} className="input-field mt-1 h-10 w-full"><option>One-time operational need</option><option>Event or group booking</option><option>Guest request</option><option>Repair or replacement</option><option>Other approved need</option></select></label><button type="button" onClick={addPlannedNeed} className="btn-secondary h-10 self-end"><Plus size={14} /> Add to plan</button></div></div>}
          <div className="flex gap-3 rounded-xl border border-slate-200 bg-white p-3 text-[11px] leading-5 text-slate-500"><CircleHelp size={16} className="mt-0.5 shrink-0 text-[#A0604E]" /><span>Booking totals can highlight extra demand, but the system should not guess exact ingredient quantities without a trusted usage rule. Staff can review and adjust the item quantities on the next step.</span></div>
        </div><div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"><button type="button" onClick={() => setStep('count')} className="btn-secondary h-10"><ArrowLeft size={15} /> Back to count</button><p className="text-[11px] text-slate-500">Any source can be used alone or combined with the others.</p><button type="button" onClick={() => setStep('review')} className="btn-primary h-10">Review plan <ArrowRight size={15} /></button></div>
      </section>}

      {step === 'review' && <section className="system-card overflow-hidden p-0">
        <div className="flex flex-col gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A0604E]">{planName || 'Untitled plan'} · {formatDate(planDate)}{needBy ? ` → Need by ${formatDate(needBy)}` : ''}</p><h3 className="mt-1 text-lg font-black">Review suggested purchases</h3><p className="mt-1 text-xs text-slate-500">Choose for each line. Low stock is a prompt to review; it is not an automatic order.</p></div><span className="inline-flex items-center gap-2 self-start rounded-full bg-slate-100 px-3 py-1.5 text-[10px] font-black text-slate-600"><Sparkles size={13} /> REVIEW</span></div>
        <div className="m-5 flex gap-3 rounded-xl border border-amber-100 bg-amber-50/70 p-3 text-[11px] leading-5 text-amber-900 sm:mx-6"><Info size={16} className="mt-0.5 shrink-0" /><span>Suggested quantities use configured reorder minimums and targets, confirmed incoming stock, and item-specific quantities entered by staff. Guest and event totals remain context until staff record what those totals mean for each item.</span></div>
        <div className="overflow-x-auto px-5 pb-3 sm:px-6"><table className="w-full min-w-[930px] text-left"><thead><tr className="border-b border-slate-100 text-[9px] font-black uppercase tracking-widest text-slate-400"><th className="px-3 py-3">Item / department</th><th className="px-3 py-3">On hand</th><th className="px-3 py-3">Planned need</th><th className="px-3 py-3">Incoming</th><th className="px-3 py-3">Suggested buy · editable</th><th className="px-3 py-3">Reason</th><th className="px-3 py-3">Decision</th></tr></thead><tbody className="divide-y divide-slate-50">{items.map((item) => { const buyQty = getAdjustedBuyQty(item); const needsReview = buyQty > 0; const onHand = item.count === '' ? Number(item.book || 0) : Number(item.count || 0); return <tr key={item.id} className={decisions[item.id] === 'skip' ? 'opacity-50' : ''}><td className="px-3 py-4"><p className="text-xs font-bold">{item.name}</p><p className="mt-1 text-[10px] text-slate-400">{item.group}</p></td><td className="px-3 py-4 text-xs">{onHand} {item.unit}</td><td className="px-3 py-4 text-xs">{getDemand(item)} {item.unit}</td><td className="px-3 py-4 text-xs">{item.incoming} {item.unit}</td><td className="px-3 py-4"><label className="flex items-center gap-2"><input aria-label={`Suggested buy quantity for ${item.name}`} type="number" min="0" step="0.01" value={buyQty} onChange={(event) => setBuyAdjustments((current) => ({ ...current, [item.id]: Math.max(0, Number(event.target.value) || 0) }))} className="input-field h-9 w-24 text-center text-xs font-black" /><span className="text-[10px] text-slate-500">{item.unit}</span></label></td><td className="max-w-56 px-3 py-4 text-[10px] leading-4 text-slate-500">{needsReview ? item.plannedReason ? `${item.reason} ${item.plannedReason}` : item.reason : 'Available stock covers current plan.'}</td><td className="px-3 py-4"><div className="flex gap-1">{[['buy', 'Buy'], ['hold', 'Hold'], ['skip', 'Skip']].map(([value, label]) => <button key={value} type="button" onClick={() => updateDecision(item.id, value)} className={`rounded-lg border px-2 py-1.5 text-[9px] font-black uppercase ${decisions[item.id] === value ? value === 'buy' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : value === 'hold' ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-slate-300 bg-slate-100 text-slate-600' : 'border-slate-200 bg-white text-slate-400'}`}>{label}</button>)}</div></td></tr>; })}</tbody></table></div>
        <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"><button type="button" onClick={() => setStep('demand')} className="btn-secondary h-10"><ArrowLeft size={15} /> Back to plan</button><p className="text-[11px] text-slate-500">This plan is stored separately. It does not alter stock or existing shopping lists.</p><button type="button" disabled={savingPlan} onClick={savePlan} className="btn-primary h-10 disabled:opacity-50">{savingPlan ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Save plan</button></div>
      </section>}
      <section className="system-card p-5 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A0604E]">Saved in the database</p><h3 className="mt-1 text-lg font-black">Recent purchase plans</h3></div>
          <span className="text-[11px] text-slate-500">{savedPlans.length} saved {savedPlans.length === 1 ? 'plan' : 'plans'}</span>
        </div>
        {savedPlans.length ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[520px] text-left"><thead><tr className="border-b border-slate-100 text-[9px] font-black uppercase tracking-widest text-slate-400"><th className="px-3 py-2">Plan</th><th className="px-3 py-2">Started</th><th className="px-3 py-2">Department</th><th className="px-3 py-2">Lines</th><th className="px-3 py-2">Status</th></tr></thead><tbody className="divide-y divide-slate-50">{savedPlans.slice(0, 10).map((plan) => <tr key={plan.id}><td className="px-3 py-3 text-xs font-bold">{plan.name}<span className="ml-2 text-[10px] font-normal text-slate-400">#{plan.id}</span></td><td className="px-3 py-3 text-xs text-slate-600">{formatDate(plan.started_on)}</td><td className="px-3 py-3 text-xs text-slate-600">{plan.scope_department}</td><td className="px-3 py-3 text-xs text-slate-600">{plan.line_count || 0} · {plan.buy_count || 0} to buy</td><td className="px-3 py-3"><span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-black uppercase text-amber-700">{plan.status}</span></td></tr>)}</tbody></table></div> : <p className="mt-3 text-xs text-slate-500">Saved plans will appear here. They remain separate from the existing shopping lists.</p>}
      </section>
      {notice && <div role="status" className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">{notice}</div>}
    </div>
  );
}
