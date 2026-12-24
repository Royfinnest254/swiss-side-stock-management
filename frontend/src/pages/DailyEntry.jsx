import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getApiErrorMessage } from '../lib/api';
import KitchenPlanning from './KitchenPlanning';

const key = item => `${item.source_table}:${item.id}`;
const money = amount => `KES ${Number(amount || 0).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`;

export default function DailyEntry() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'purchases';
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [header, setHeader] = useState({ supplier: '', reference: '', date: new Date().toISOString().slice(0, 10), printedTotal: '' });
  const [choice, setChoice] = useState('');
  const [quantity, setQuantity] = useState('');
  const [lineTotal, setLineTotal] = useState('');
  const [lines, setLines] = useState([]);
  const [spikes, setSpikes] = useState(null);
  const admin = localStorage.getItem('swiss_side_role') === 'admin';

  useEffect(() => {
    api.get('/kitchen-planning/inventory').then(result => setItems(result.items)).catch(err => setError(getApiErrorMessage(err)));
  }, []);

  const selected = items.find(item => key(item) === choice);

  function addLine() {
    if (!selected || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0 || !Number.isFinite(Number(lineTotal)) || Number(lineTotal) <= 0) {
      setError('Choose an item and enter a positive quantity and line total.');
      return;
    }
    if (lines.some(line => key(line) === choice)) {
      setError('Combine purchases of the same item into one line.');
      return;
    }
    setLines(current => [...current, { ...selected, quantity: Number(quantity), total: Number(lineTotal) }]);
    setChoice('');
    setQuantity('');
    setLineTotal('');
    setError('');
    setSpikes(null);
  }

  async function post(confirmed = false) {
    if (!header.supplier.trim() || !header.date || !lines.length) {
      setError('Enter the supplier, date and at least one purchase line.');
      return;
    }
    if (!window.confirm(confirmed ? 'Confirm the unusual prices and record this purchase?' : 'Record this purchase?')) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.post('/daily-entry/purchases', {
        ...header,
        printedTotal: header.printedTotal === '' ? null : Number(header.printedTotal),
        lines: lines.map(line => ({ ...line, packs: 1, size: line.quantity })),
        confirmSpikes: confirmed,
      });
      setLines([]);
      setSpikes(null);
      setHeader(current => ({ ...current, reference: '', printedTotal: '' }));
      setError(`Purchase #${result.id} recorded. ${result.stocked_items_updated} stock item${result.stocked_items_updated === 1 ? '' : 's'} updated.`);
    } catch (err) {
      setError(getApiErrorMessage(err));
      setSpikes(err.spikes || null);
    } finally {
      setBusy(false);
    }
  }

  return <main className="space-y-5 pb-10">
    <header>
      <p className="text-xs font-black uppercase tracking-widest text-[#A0604E]">Operations</p>
      <h1 className="text-3xl font-black">Daily Entry</h1>
      <p className="text-sm text-slate-600">Record purchases, enter physical counts or log requests.</p>
    </header>
    <nav className="flex flex-wrap gap-2" aria-label="Daily entry tasks">
      {[[ 'purchases', 'Purchases' ], [ 'counts', 'Stock counts' ], [ 'requests', 'Requests' ]].map(([id, label]) =>
        <button type="button" key={id} className={tab === id ? 'btn-primary' : 'btn-secondary'} aria-current={tab === id ? 'page' : undefined}
          onClick={() => { setParams({ tab: id }); setError(''); }}>{label}</button>)}
    </nav>
    {error && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{error}</p>}
    {tab === 'counts' && <KitchenPlanning countsOnly />}
    {tab === 'requests' && <section className="system-card space-y-3 p-5">
      <h2 className="font-black">Log a request</h2>
      <p className="text-sm text-slate-600">Save a request in Needs so staff can follow its status.</p>
      <Link className="btn-primary" to="/needs?new=request">Open Needs</Link>
    </section>}
    {tab === 'purchases' && <section className="system-card space-y-4 p-5">
      <h2 className="text-xl font-black">Record a purchase</h2>
      {!admin && <p className="text-sm text-amber-800">An administrator must record purchases to stock.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {[[ 'supplier', 'Supplier' ], [ 'reference', 'Receipt number (optional)' ], [ 'date', 'Purchase date' ], [ 'printedTotal', 'Total on receipt (KES, optional)' ]].map(([field, label]) =>
          <label key={field} className="space-y-1 text-sm font-bold"><span>{label}</span>
            <input className="input-field" type={field === 'date' ? 'date' : field === 'printedTotal' ? 'number' : 'text'} min={field === 'printedTotal' ? 0.01 : undefined} step="any"
              value={header[field]} onChange={event => { setHeader(current => ({ ...current, [field]: event.target.value })); setSpikes(null); }} />
          </label>)}
      </div>
      <label className="block text-sm font-bold">Stock item
        <select className="input-field mt-1" value={choice} onChange={event => setChoice(event.target.value)}>
          <option value="">Choose an item</option>
          {items.map(item => <option key={key(item)} value={key(item)}>{item.department} · {item.name} ({item.unit}){item.item_type === 'purchase_only' ? ' · no stock count' : ''}</option>)}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-bold">Quantity received{selected ? ` (${selected.unit})` : ''}
          <input className="input-field mt-1" type="number" min="0.001" step="any" value={quantity} onChange={event => setQuantity(event.target.value)} />
        </label>
        <label className="text-sm font-bold">Line total (KES)
          <input className="input-field mt-1" type="number" min="0.01" step="any" value={lineTotal} onChange={event => setLineTotal(event.target.value)} />
        </label>
      </div>
      {selected && Number(quantity) > 0 && Number(lineTotal) > 0 && <p className="text-sm text-slate-600">Unit price: {money(Number(lineTotal) / Number(quantity))} per {selected.unit}</p>}
      <button type="button" className="btn-secondary" onClick={addLine}>Add purchase line</button>
      {lines.length > 0 && <div className="divide-y rounded-xl border px-3">
        {lines.map(line => <div key={key(line)} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <span>{line.department} · {line.name} · {line.quantity} {line.unit} · {money(line.total)}</span>
          <button type="button" className="btn-secondary" onClick={() => { setLines(current => current.filter(item => key(item) !== key(line))); setSpikes(null); }}>Remove</button>
        </div>)}
      </div>}
      <strong>Total {money(lines.reduce((sum, line) => sum + line.total, 0))}</strong>
      {spikes && <div className="rounded-xl bg-amber-50 p-3 text-sm">{spikes.map(spike => <p key={spike.name}>{spike.name}: recent average {money(spike.previous)}, entered {money(spike.price)}.</p>)}</div>}
      <button type="button" className="btn-primary" disabled={!admin || busy || !lines.length} onClick={() => post(!!spikes)}>
        {spikes ? 'Confirm prices and record' : 'Review and record purchase'}
      </button>
    </section>}
  </main>;
}
