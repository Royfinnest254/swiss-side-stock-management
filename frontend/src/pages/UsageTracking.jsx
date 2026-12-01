import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Plus, Loader2, RefreshCw, Gauge, CalendarDays, MapPin, Tag } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../lib/api';

const newTracker = { name: '', category: '', location: '', unit: '', entry_mode: 'meter' };
const today = () => new Date().toISOString().slice(0, 10);

export default function UsageTracking() {
  const [trackers, setTrackers] = useState([]);
  const [entries, setEntries] = useState([]);
  const [selectedTrackerId, setSelectedTrackerId] = useState('');
  const [form, setForm] = useState(newTracker);
  const [entryForm, setEntryForm] = useState({ recorded_on: today(), value: '', note: '' });
  const [filter, setFilter] = useState({ category: 'all', location: 'all' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const selected = trackers.find(tracker => String(tracker.id) === String(selectedTrackerId));

  const loadTrackers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get('/usage-tracking');
      const rows = Array.isArray(data) ? data : [];
      setTrackers(rows);
      if (!selectedTrackerId && rows.length) setSelectedTrackerId(String(rows[0].id));
      else if (selectedTrackerId && !rows.some(item => String(item.id) === String(selectedTrackerId))) setSelectedTrackerId(rows.length ? String(rows[0].id) : '');
    } catch (error) {
      toast.error(error.error || 'Could not load trackers');
    } finally { setLoading(false); }
  }, [selectedTrackerId]);

  const loadEntries = useCallback(async (id) => {
    if (!id) { setEntries([]); return; }
    try {
      const data = await api.get(`/usage-tracking/${id}/entries`);
      setEntries(data.entries || []);
    } catch (error) { toast.error(error.error || 'Could not load tracker history'); }
  }, []);

  useEffect(() => { loadTrackers(); }, [loadTrackers]);
  useEffect(() => { loadEntries(selectedTrackerId); }, [selectedTrackerId, loadEntries]);

  const categories = useMemo(() => [...new Set(trackers.map(item => item.category).filter(Boolean))].sort(), [trackers]);
  const locations = useMemo(() => [...new Set(trackers.map(item => item.location).filter(Boolean))].sort(), [trackers]);
  const visibleTrackers = trackers.filter(item => (filter.category === 'all' || item.category === filter.category) && (filter.location === 'all' || item.location === filter.location));

  const createTracker = async event => {
    event.preventDefault();
    setSaving(true);
    try {
      const created = await api.post('/usage-tracking', form);
      setTrackers(rows => [...rows, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedTrackerId(String(created.id));
      setForm(newTracker);
      toast.success('Tracker created');
    } catch (error) { toast.error(error.error || 'Could not create tracker'); }
    finally { setSaving(false); }
  };

  const saveEntry = async event => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      await api.post(`/usage-tracking/${selected.id}/entries`, entryForm);
      setEntryForm({ recorded_on: today(), value: '', note: '' });
      await Promise.all([loadEntries(selected.id), loadTrackers()]);
      toast.success('Reading saved');
    } catch (error) { toast.error(error.error || 'Could not save reading'); }
    finally { setSaving(false); }
  };

  return <div className="space-y-8 animate-in fade-in duration-300">
    <header className="flex flex-col gap-4 border-b border-[#F3F4F6] pb-6 md:flex-row md:items-end md:justify-between">
      <div><span className="mb-2 block text-[10px] font-black uppercase tracking-[0.35em] text-[#A0604E]">Flexible measurements</span><h1 className="text-3xl font-black uppercase tracking-tight text-[#1A1A1A]">Usage Tracking</h1><p className="mt-2 text-sm text-slate-500">Track readings or period amounts for anything, grouped by category and location.</p></div>
      <button type="button" onClick={loadTrackers} className="flex h-11 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 hover:text-[#A0604E] md:self-auto"><RefreshCw size={15}/> Refresh</button>
    </header>

    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
      <section className="system-card p-6 md:p-8">
        <div className="mb-5 flex items-center gap-3"><div className="rounded-xl bg-[#FDF5F3] p-3 text-[#A0604E]"><Plus size={19}/></div><div><h2 className="text-base font-black uppercase">Add a tracker</h2><p className="text-xs text-slate-500">Name it and classify it. No fixed building list.</p></div></div>
        <form onSubmit={createTracker} className="grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-600">What are you tracking?<input className="input-field mt-1" maxLength="120" placeholder="Electricity, Water meter, Generator fuel" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></label>
          <label className="text-xs font-bold text-slate-600">Unit<input className="input-field mt-1" list="usage-units" maxLength="30" placeholder="kWh, m³, litres, kg" required value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })}/><datalist id="usage-units"><option value="kWh"/><option value="m³"/><option value="litres"/><option value="kg"/><option value="%"/><option value="°C"/></datalist></label>
          <label className="text-xs font-bold text-slate-600">Category <span className="font-normal text-slate-400">optional</span><input className="input-field mt-1" list="usage-categories" placeholder="Utilities, Equipment, Safety" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}/><datalist id="usage-categories">{categories.map(value => <option key={value} value={value}/>)}</datalist></label>
          <label className="text-xs font-bold text-slate-600">Location / label <span className="font-normal text-slate-400">optional</span><input className="input-field mt-1" list="usage-locations" placeholder="Main Building, Annex, Kitchen" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })}/><datalist id="usage-locations">{locations.map(value => <option key={value} value={value}/>)}</datalist></label>
          <label className="text-xs font-bold text-slate-600 sm:col-span-2">How will values be entered?<select className="input-field mt-1" value={form.entry_mode} onChange={e => setForm({ ...form, entry_mode: e.target.value })}><option value="meter">Running meter reading — calculate change from previous reading</option><option value="period">Amount for this period — save the entered amount</option></select></label>
          <button type="submit" disabled={saving} className="btn-primary sm:col-span-2">{saving ? <Loader2 className="mr-2 inline animate-spin" size={16}/> : <Plus className="mr-2 inline" size={16}/>}Create tracker</button>
        </form>
      </section>

      <section className="system-card p-6 md:p-8">
        <div className="mb-5 flex items-center gap-3"><div className="rounded-xl bg-[#FDF5F3] p-3 text-[#A0604E]"><Gauge size={19}/></div><div><h2 className="text-base font-black uppercase">Record an entry</h2><p className="text-xs text-slate-500">Add a dated reading or period amount.</p></div></div>
        {trackers.length === 0 ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Create a tracker first.</p> : <form onSubmit={saveEntry} className="space-y-4">
          <label className="block text-xs font-bold text-slate-600">Tracker<select className="input-field mt-1" value={selectedTrackerId} onChange={e => setSelectedTrackerId(e.target.value)}>{trackers.map(item => <option key={item.id} value={item.id}>{item.name}{item.location ? ` · ${item.location}` : ''} ({item.unit})</option>)}</select></label>
          <div className="grid gap-4 sm:grid-cols-2"><label className="text-xs font-bold text-slate-600">Date<input type="date" className="input-field mt-1" required value={entryForm.recorded_on} onChange={e => setEntryForm({ ...entryForm, recorded_on: e.target.value })}/></label><label className="text-xs font-bold text-slate-600">{selected?.entry_mode === 'meter' ? 'Current reading' : 'Amount this period'} ({selected?.unit || 'unit'})<input type="number" step="0.001" min="0" className="input-field mt-1" required value={entryForm.value} onChange={e => setEntryForm({ ...entryForm, value: e.target.value })}/></label></div>
          <label className="block text-xs font-bold text-slate-600">Note <span className="font-normal text-slate-400">optional; use for meter reset/replacement</span><input className="input-field mt-1" placeholder="Add context" value={entryForm.note} onChange={e => setEntryForm({ ...entryForm, note: e.target.value })}/></label>
          <button type="submit" disabled={saving || !selected} className="btn-primary w-full">{saving ? 'Saving…' : 'Save entry'}</button>
        </form>}
      </section>
    </div>

    <section className="system-card p-6 md:p-8">
      <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between"><div><h2 className="text-base font-black uppercase">Tracker history</h2><p className="mt-1 text-xs text-slate-500">Meter usage is calculated between consecutive readings. Period amounts are shown as entered.</p></div><div className="flex flex-wrap gap-2"><select aria-label="Filter category" className="input-field h-11 min-w-[150px] py-1" value={filter.category} onChange={e => setFilter({ ...filter, category: e.target.value })}><option value="all">All categories</option>{categories.map(value => <option key={value}>{value}</option>)}</select><select aria-label="Filter location" className="input-field h-11 min-w-[150px] py-1" value={filter.location} onChange={e => setFilter({ ...filter, location: e.target.value })}><option value="all">All locations</option>{locations.map(value => <option key={value}>{value}</option>)}</select></div></div>
      {loading ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-[#A0604E]"/></div> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{visibleTrackers.map(tracker => <button key={tracker.id} type="button" onClick={() => setSelectedTrackerId(String(tracker.id))} className={`rounded-2xl border p-4 text-left transition-colors ${String(tracker.id) === String(selectedTrackerId) ? 'border-[#A0604E]/40 bg-[#FDF5F3]' : 'border-slate-100 bg-white hover:border-slate-300'}`}><div className="flex items-start justify-between gap-2"><span className="font-bold text-slate-800">{tracker.name}</span><span className="rounded-lg bg-slate-100 px-2 py-1 text-xs font-bold text-slate-600">{tracker.unit}</span></div><div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">{tracker.location && <span className="inline-flex items-center gap-1"><MapPin size={13}/>{tracker.location}</span>}{tracker.category && <span className="inline-flex items-center gap-1"><Tag size={13}/>{tracker.category}</span>}<span>{tracker.entry_count} entries</span></div><div className="mt-3 text-sm font-semibold text-[#A0604E]">{tracker.latest_value == null ? 'No readings yet' : `${Number(tracker.latest_value).toLocaleString()} ${tracker.unit}`}<span className="ml-2 text-xs font-normal text-slate-400">{tracker.latest_date ? new Date(`${tracker.latest_date}T00:00:00`).toLocaleDateString() : ''}</span></div></button>)}</div>}
      {selected && <div className="mt-6 overflow-x-auto rounded-2xl border border-slate-100"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Value</th><th className="px-4 py-3">Usage / amount</th><th className="px-4 py-3">Note</th></tr></thead><tbody className="divide-y divide-slate-100">{entries.map(entry => <tr key={entry.id}><td className="px-4 py-3"><span className="inline-flex items-center gap-2"><CalendarDays size={14} className="text-slate-400"/>{new Date(`${entry.recorded_on}T00:00:00`).toLocaleDateString()}</span></td><td className="px-4 py-3 font-semibold">{Number(entry.value).toLocaleString()} {selected.unit}</td><td className="px-4 py-3">{entry.usage == null ? '—' : `${Number(entry.usage).toLocaleString()} ${selected.unit}`}</td><td className="px-4 py-3 text-slate-500">{entry.note || '—'}</td></tr>)}{entries.length === 0 && <tr><td colSpan="4" className="px-4 py-8 text-center text-slate-400">No entries for this tracker yet.</td></tr>}</tbody></table></div>}
    </section>
    <p className="text-xs text-slate-400"><Activity className="mr-1 inline" size={13}/> Usage records are separate from inventory and the reorder draft.</p>
  </div>;
}
