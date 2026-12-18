import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, Check, ChevronDown, CircleHelp, FileUp, RefreshCw, Search, Settings2, ShoppingCart, Sparkles, TrendingDown, X } from 'lucide-react';
import api from '../lib/api';

const demoRows = [
  { id: 'rice', name: 'Basmati rice', department: 'Kitchen', category: 'Dry goods', quantity: 8, unit: 'kg', incoming: 5, minimum: 8, target: 15, pack: 5, price: 1200, enabled: true, guestDriven: true, rate: 0.12 },
  { id: 'milk', name: 'Fresh milk', department: 'Kitchen', category: 'Dairy', quantity: 18, unit: 'L', incoming: 0, minimum: 12, target: 30, pack: 1, price: 95, enabled: true, guestDriven: true, rate: 0.45 },
  { id: 'oil', name: 'Cooking oil', department: 'Kitchen', category: 'Pantry', quantity: 4, unit: 'L', incoming: 0, minimum: 6, target: 12, pack: 5, price: 1450, enabled: true, guestDriven: false, rate: 0 },
  { id: 'soap', name: 'Hand wash refill', department: 'Spa', category: 'Guest supplies', quantity: 7, unit: 'L', incoming: 2, minimum: 5, target: 10, pack: 5, price: 720, enabled: true, guestDriven: false, rate: 0 },
  { id: 'towels', name: 'Pool towels', department: 'Spa', category: 'Durable asset', quantity: 24, unit: 'each', incoming: 0, minimum: 0, target: 0, pack: 1, price: 0, enabled: false, guestDriven: false, rate: 0, behavior: 'tracked' },
  { id: 'detergent', name: 'Laundry detergent', department: 'Laundry', category: 'Chemical', quantity: 15, unit: 'L', incoming: 0, minimum: 8, target: 18, pack: 10, price: 1100, enabled: true, guestDriven: true, rate: 0.08 },
  { id: 'toner', name: 'Printer toner', department: 'General Supplies', category: 'Office', quantity: 1, unit: 'each', incoming: 0, minimum: 0, target: 0, pack: 1, price: 3500, enabled: false, guestDriven: false, rate: 0 },
];

function calculate(item, guestNights) {
  if (!item.enabled || !item.minimum || !item.target || item.target <= item.minimum || !item.pack) return { status: 'setup', buy: 0, forecast: 0, projected: item.quantity + item.incoming };
  const forecast = item.guestDriven ? item.rate * guestNights : 0;
  const projected = Math.max(0, item.quantity + item.incoming - forecast);
  const gap = Math.max(0, item.target - projected);
  const packs = Math.ceil(gap / item.pack);
  const buy = packs * item.pack;
  const status = item.quantity < item.minimum ? 'low' : projected < item.minimum ? 'risk' : buy > 0 ? 'watch' : 'okay';
  return { status, buy, packs, forecast, projected, estimatedCost: packs * (item.price || 0) };
}

const statusStyles = {
  low: 'bg-rose-50 text-rose-700 border-rose-100', risk: 'bg-amber-50 text-amber-800 border-amber-100',
  watch: 'bg-blue-50 text-blue-700 border-blue-100', okay: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  setup: 'bg-slate-100 text-slate-600 border-slate-200'
};
const statusLabels = { low: 'Below minimum', risk: 'Shortage projected', watch: 'Buy to target', okay: 'No buy', setup: 'Setup needed' };
const MAX_RECEIPT_PHOTOS = 4;
const MAX_RECEIPT_PHOTO_BYTES = 5 * 1024 * 1024;

export default function ReorderPlanning({ preview = false }) {
  const [rows, setRows] = useState(preview ? demoRows : []);
  const [guestNights, setGuestNights] = useState(30);
  const [period, setPeriod] = useState('Next delivery cycle · 7 days');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const [filter, setFilter] = useState('All items');
  const [department, setDepartment] = useState('All departments');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(!preview);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(preview ? 'Preview data — no database changes are being made.' : '');
  const [expandedId, setExpandedId] = useState(null);
  const [receiptFiles, setReceiptFiles] = useState([]);
  const [receiptFolder, setReceiptFolder] = useState('');
  const [receiptFolderFilter, setReceiptFolderFilter] = useState('__all__');
  const [receiptDraft, setReceiptDraft] = useState(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptId, setReceiptId] = useState(null);
  const [receiptStatus, setReceiptStatus] = useState('draft');
  const [receiptMetadataSaved, setReceiptMetadataSaved] = useState(false);
  const [receiptLines, setReceiptLines] = useState([]);
  const [receiptMatches, setReceiptMatches] = useState({});
  const [receiptCatalog, setReceiptCatalog] = useState({});
  const [receiptPosting, setReceiptPosting] = useState(false);
  const [savedReceipts, setSavedReceipts] = useState([]);
  const receiptFileInput = useRef(null);
  const receiptCameraInput = useRef(null);

  useEffect(() => {
    if (preview) return;
    api.get('/stock-planning/overview').then(data => {
      setRows((data.items || []).map(item => ({ ...item, incoming: item.incoming_quantity, pack: item.pack_size, price: item.pack_price, rate: item.use_per_guest_night })));
      setGuestNights(Math.min(30, Math.max(0, Number(data.planning_period?.guest_nights ?? 30) || 0)));
      setPeriod(data.planning_period?.label || 'Next delivery cycle');
      setStartsOn(data.planning_period?.starts_on || '');
      setEndsOn(data.planning_period?.ends_on || '');
    }).catch(err => setError(err?.error || 'Stock planning could not load. Check the database connection, required database objects, and deployed backend version.'))
      .finally(() => setLoading(false));
  }, [preview]);

  const refreshReceiptList = async () => {
    if (preview) return;
    try { const result = await api.get('/stock-planning/receipts'); setSavedReceipts(result.receipts || []); } catch { /* Receipt tables may not be installed yet. */ }
  };
  useEffect(() => {
    if (preview) return;
    api.get('/stock-planning/receipts').then(result => setSavedReceipts(result.receipts || [])).catch(() => {});
  }, [preview]);

  const openSavedReceipt = async id => {
    try {
      const result = await api.get(`/stock-planning/receipts/${id}`);
      const receipt = result.receipt;
      setReceiptId(receipt.id);
      setReceiptStatus(receipt.status);
      setReceiptMetadataSaved(!!receipt.metadata_reviewed);
      setReceiptLines(result.lines || []);
      setReceiptFolder(receipt.folder_name || '');
      setReceiptDraft({ receipt_title: receipt.receipt_title || `${receipt.supplier_name || 'Receipt'} · ${receipt.receipt_number || receipt.purchase_date || `#${receipt.id}`}`, folder_name: receipt.folder_name || '', supplier_name: receipt.supplier_name, receipt_number: receipt.receipt_number, purchase_date: receipt.purchase_date?.slice?.(0, 10) || receipt.purchase_date, currency: receipt.currency, subtotal: receipt.subtotal, tax: receipt.tax, total: receipt.total });
      setReceiptMatches(Object.fromEntries((result.lines || []).map(line => [line.id, { query: line.extracted_name, source_table: line.source_table || '', inventory_item_id: line.inventory_item_id || '', accepted_quantity: line.accepted_quantity || '', accepted_unit: line.accepted_unit || '', is_excluded: !!line.is_excluded, saved: !!line.is_excluded || !!line.inventory_item_id, selected_name: line.inventory_item_id ? `Item #${line.inventory_item_id}` : '' }])));
      setNotice(`Receipt draft #${id} reopened for review.`);
    } catch (err) { setNotice(err?.error || 'Could not reopen this receipt draft.'); }
  };

  const computed = useMemo(() => rows.map(item => ({ ...item, ...calculate(item, Number(guestNights) || 0) })), [rows, guestNights]);
  const receiptFolders = [...new Set(savedReceipts.map(receipt => String(receipt.folder_name || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const visibleReceipts = savedReceipts.filter(receipt => receiptFolderFilter === '__all__'
    || (receiptFolderFilter === '__unfiled__' ? !String(receipt.folder_name || '').trim() : receipt.folder_name === receiptFolderFilter));
  const receiptsByFolder = visibleReceipts.reduce((groups, receipt) => {
    const folder = String(receipt.folder_name || '').trim() || 'Unfiled';
    (groups[folder] ||= []).push(receipt);
    return groups;
  }, {});
  const filtered = computed.filter(item => (department === 'All departments' || item.department === department)
    && (filter === 'All items' || (filter === 'Needs attention' && ['low', 'risk'].includes(item.status)) || item.status === filter)
    && `${item.name} ${item.department} ${item.category}`.toLowerCase().includes(search.toLowerCase()));
  const activeFlags = computed.filter(item => ['low', 'risk'].includes(item.status)).length;
  const totalCost = computed.filter(item => item.status !== 'setup').reduce((sum, item) => sum + item.estimatedCost, 0);

  const updateRow = (id, changes) => setRows(current => current.map(item => item.id === id ? { ...item, ...changes } : item));
  const updatePolicyField = (item, changes) => {
    const updated = { ...item, ...changes };
    updateRow(item.id, changes);
    savePolicy(updated);
  };
  const savePeriod = async () => {
    if (preview) { setNotice('Preview saved locally for this screen only.'); return; }
    try { await api.put('/stock-planning/period', { guest_nights: Number(guestNights), label: period, starts_on: startsOn, ends_on: endsOn }); setNotice('Planning inputs saved.'); }
    catch (err) { setNotice(err?.error || 'Could not save planning inputs.'); }
  };
  const savePolicy = async (item) => {
    if (preview) { setNotice(`Preview only: ${item.name} rule is not saved to a database.`); return; }
    try {
      await api.put(`/stock-planning/policy/${item.source_table}/${item.inventory_item_id}`, {
        enabled: item.enabled, minimum: item.minimum, target: item.target, pack_size: item.pack_size ?? item.pack,
        pack_price: item.pack_price ?? item.price, guest_driven: item.guest_driven, use_per_guest_night: item.use_per_guest_night ?? item.rate,
      });
      setNotice(`${item.name} reorder settings saved.`);
    } catch (err) { setNotice(err?.error || `Could not save ${item.name}.`); }
  };
  const addIncoming = async (item) => {
    const quantity = Number(item.incomingAdd || 0);
    if (!(quantity > 0)) { setNotice('Enter a positive incoming quantity.'); return; }
    if (preview) {
      updateRow(item.id, { incoming: Number(item.incoming || 0) + quantity, incomingAdd: '' });
      setNotice(`Preview only: added ${quantity} ${item.unit} incoming for ${item.name}.`);
      return;
    }
    try {
      await api.post(`/stock-planning/incoming/${item.source_table}/${item.inventory_item_id}`, { quantity, expected_on: item.incomingDate || null, reference_label: item.incomingReference || 'Manual confirmed incoming' });
      const data = await api.get('/stock-planning/overview');
      setRows((data.items || []).map(row => ({ ...row, incoming: row.incoming_quantity, pack: row.pack_size, price: row.pack_price, rate: row.use_per_guest_night })));
      setNotice(`Confirmed incoming quantity saved for ${item.name}.`);
    } catch (err) { setNotice(err?.error || 'Could not save incoming stock.'); }
  };
  const closeIncoming = async (item, entry, status) => {
    try {
      await api.patch(`/stock-planning/incoming/${entry.id}/status`, { status });
      const data = await api.get('/stock-planning/overview');
      setRows((data.items || []).map(row => ({ ...row, incoming: row.incoming_quantity, pack: row.pack_size, price: row.pack_price, rate: row.use_per_guest_night })));
      setNotice(status === 'received' ? `Incoming entry closed. Confirm the delivery was already posted to ${item.name} stock.` : `Incoming entry cancelled for ${item.name}; stock was not changed.`);
    } catch (err) { setNotice(err?.error || 'Could not update this incoming entry.'); }
  };
  const createDraft = async () => {
    if (preview) { setNotice('Preview only: no purchase draft was written.'); return; }
    try { const result = await api.post('/stock-planning/drafts', { guest_nights: Number(guestNights), period_label: period, lines: computed }); setNotice(`Reorder draft created in Needs (draft #${result.draft_id}). No stock was changed.`); }
    catch (err) { setNotice(err?.error || 'Could not create draft.'); }
  };
  const addReceiptFiles = fileList => {
    const incoming = Array.from(fileList || []);
    const valid = incoming.filter(file => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        setNotice(`${file.name}: choose a JPEG, PNG, or WebP image.`);
        return false;
      }
      if (file.size > MAX_RECEIPT_PHOTO_BYTES) {
        setNotice(`${file.name}: each receipt photo must be 5 MB or smaller.`);
        return false;
      }
      return true;
    });
    setReceiptFiles(current => {
      const combined = [...current, ...valid];
      if (combined.length > MAX_RECEIPT_PHOTOS) setNotice(`Use up to ${MAX_RECEIPT_PHOTOS} photos for one receipt. Start a separate scan for another receipt.`);
      return combined.slice(0, MAX_RECEIPT_PHOTOS);
    });
  };
  const extractReceipt = async () => {
    if (!receiptFiles.length) { setNotice('Choose or take at least one receipt photo.'); return; }
    if (preview) { setNotice('Receipt AI requires the signed-in live API; this preview uses sample data.'); return; }
    const form = new FormData();
    receiptFiles.forEach(file => form.append('receipts', file));
    form.append('folder_name', receiptFolder);
    setReceiptBusy(true); setReceiptDraft(null); setReceiptId(null); setReceiptLines([]); setReceiptMatches({}); setReceiptCatalog({});
    try {
      const result = await api.postForm('/stock-planning/ai/receipt-draft', form);
      setReceiptDraft({ ...result.draft, receipt_title: result.receipt_title || '', folder_name: result.folder_name || '' }); setReceiptFolder(result.folder_name || ''); setReceiptFiles([]); setReceiptId(result.receipt_id); setReceiptStatus('draft'); setReceiptMetadataSaved(false); setReceiptLines(result.lines || []);
      setReceiptMatches(Object.fromEntries((result.lines || []).map(line => [line.id, { query: line.extracted_name, source_table: '', inventory_item_id: '', accepted_quantity: '', accepted_unit: '' }])));
      setNotice('Receipt draft saved. Match each purchased line to the correct department item and confirm stock units before posting.');
      refreshReceiptList();
    }
    catch (err) { setNotice(err?.error || 'Could not read this receipt.'); }
    finally { setReceiptBusy(false); }
  };
  const searchReceiptCatalog = async (line) => {
    const query = receiptMatches[line.id]?.query || line.extracted_name;
    if (String(query).trim().length < 2) return;
    try { const result = await api.get(`/stock-planning/receipt-catalog?search=${encodeURIComponent(query)}`); setReceiptCatalog(current => ({ ...current, [line.id]: result.results || [] })); }
    catch (err) { setNotice(err?.error || 'Could not search inventory items.'); }
  };
  const saveReceiptMatch = async (line) => {
    const match = receiptMatches[line.id] || {};
    if (!match.is_excluded && (!match.source_table || !match.inventory_item_id || !(Number(match.accepted_quantity) > 0))) return setNotice('Select an inventory item and enter the quantity in its stock unit, or explicitly exclude this receipt line.');
    try {
      await api.put(`/stock-planning/receipts/${receiptId}/lines/${line.id}`, { ...match, accepted_quantity: match.is_excluded ? null : Number(match.accepted_quantity) });
      setReceiptMatches(current => ({ ...current, [line.id]: { ...match, saved: true } }));
      setReceiptMetadataSaved(false);
      setNotice(`Receipt line “${line.extracted_name}” saved for review.`);
    } catch (err) { setNotice(err?.error || 'Could not save receipt line.'); }
  };
  const saveReceiptMetadata = async () => {
    try {
      const result = await api.put(`/stock-planning/receipts/${receiptId}/metadata`, receiptDraft);
      setReceiptMetadataSaved(true);
      setNotice(result.warning || 'Receipt details and totals reviewed. An administrator can now post the receipt.');
      refreshReceiptList();
      if (result.duplicate_receipt_ids?.length) setNotice(`${result.warning} Possible existing receipt IDs: ${result.duplicate_receipt_ids.join(', ')}.`);
    } catch (err) { setNotice(err?.error || 'Match and save all receipt lines before confirming the totals.'); }
  };
  const postReceipt = async () => {
    if (!receiptId) return;
    setReceiptPosting(true);
    try { const result = await api.post(`/stock-planning/receipts/${receiptId}/post`, {}); setNotice(result.message || 'Receipt posted.'); setReceiptStatus('posted'); refreshReceiptList(); }
    catch (err) { setNotice(err?.error || 'Could not post receipt.'); }
    finally { setReceiptPosting(false); }
  };
  const updateReceiptDraftField = (key, value) => {
    setReceiptDraft(current => ({ ...current, [key]: value }));
    if (key === 'folder_name') setReceiptFolder(value);
    setReceiptMetadataSaved(false);
  };

  return <div className="space-y-6 pb-10">
    <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div><p className="text-xs font-black uppercase tracking-[.25em] text-[#A0604E]">Stock planning</p><h1 className="mt-2 text-3xl font-black text-slate-900">Reorder flags & draft</h1><p className="mt-2 max-w-3xl text-sm text-slate-500">See what is low, what may run short before delivery, and what to buy. Suggestions stay reviewable; this screen never places an order.</p></div>
      <button onClick={createDraft} className="btn-primary inline-flex items-center justify-center gap-2"><ShoppingCart size={17}/> Create reorder draft</button>
    </header>
    {notice && <div className={`rounded-2xl border px-4 py-3 text-sm ${preview ? 'border-blue-100 bg-blue-50 text-blue-800' : 'border-emerald-100 bg-emerald-50 text-emerald-800'}`}>{notice}</div>}
    {error && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>Stock planning unavailable.</strong> {error}</div>}

    <section className="system-card p-5 md:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-black">Receipt scan</h2><p className="mt-1 max-w-3xl text-sm text-slate-500">Add up to four photos of the same receipt. Choose several images or take photos one at a time, then review every extracted line before posting.</p></div>
      </div>
      <input ref={receiptFileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={e => { addReceiptFiles(e.target.files); e.target.value = ''; }}/>
      <input ref={receiptCameraInput} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={e => { addReceiptFiles(e.target.files); e.target.value = ''; }}/>
      <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-xs font-bold text-slate-600">Receipt folder
          <input className="input-field mt-1 h-11" list="receipt-folder-options" maxLength={80} value={receiptFolder} onChange={e => setReceiptFolder(e.target.value)} placeholder="Type a folder or choose one" />
          <span className="mt-1 block font-normal text-slate-400">Use an existing folder or type a new one, such as Kitchen or Spa.</span>
        </label>
        <datalist id="receipt-folder-options">{receiptFolders.map(folder => <option key={folder} value={folder}/>)}</datalist>
      </div>
      <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
        <button type="button" onClick={() => receiptCameraInput.current?.click()} disabled={preview || receiptFiles.length >= MAX_RECEIPT_PHOTOS} className="btn-secondary inline-flex h-11 w-full items-center justify-center gap-2 px-4 disabled:opacity-50"><Camera size={16}/>Add camera photo</button>
        <button type="button" onClick={() => receiptFileInput.current?.click()} disabled={preview || receiptFiles.length >= MAX_RECEIPT_PHOTOS} className="btn-secondary inline-flex h-11 w-full items-center justify-center gap-2 px-4 disabled:opacity-50"><FileUp size={16}/>Choose photos</button>
        <button type="button" onClick={extractReceipt} disabled={receiptBusy || preview || !receiptFiles.length} className="btn-primary inline-flex h-11 w-full items-center justify-center gap-2 px-4 disabled:opacity-50"><Sparkles size={16}/>{receiptBusy ? 'Reading photos…' : 'Scan receipt'}</button>
      </div>
      {receiptFiles.length > 0 && <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><strong className="text-xs text-slate-700">{receiptFiles.length} of {MAX_RECEIPT_PHOTOS} photos selected</strong><span className="text-xs text-slate-500">One receipt per scan · 5 MB max each</span></div>
        <ul className="grid min-w-0 gap-2 sm:grid-cols-2">{receiptFiles.map((file, index) => <li key={`${file.name}-${file.lastModified}-${index}`} className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"><span className="min-w-0 truncate text-slate-700">Photo {index + 1}: {file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB</span><button type="button" onClick={() => setReceiptFiles(current => current.filter((_, fileIndex) => fileIndex !== index))} aria-label={`Remove photo ${index + 1}`} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-red-50 hover:text-red-600"><X size={15}/></button></li>)}</ul>
      </div>}
      {savedReceipts.length > 0 && <div className="mt-5 rounded-xl bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><strong className="text-sm">Saved receipts</strong><p className="mt-1 text-xs text-slate-500">Receipts are grouped by folder. Open any record to review its details.</p></div>
          <select aria-label="Filter receipts by folder" className="input-field h-10 w-full sm:w-auto" value={receiptFolderFilter} onChange={e => setReceiptFolderFilter(e.target.value)}><option value="__all__">All folders</option><option value="__unfiled__">Unfiled</option>{receiptFolders.map(folder => <option key={folder} value={folder}>{folder}</option>)}</select>
        </div>
        <div className="mt-4 space-y-4">{Object.entries(receiptsByFolder).map(([folder, receipts]) => <section key={folder} className="min-w-0">
          <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500">{folder} <span className="font-semibold normal-case tracking-normal">· {receipts.length}</span></h3>
          <div className="grid min-w-0 gap-2 md:grid-cols-2 xl:grid-cols-3">{receipts.map(receipt => <button key={receipt.id} type="button" className="min-w-0 rounded-lg border border-slate-200 bg-white p-3 text-left transition hover:border-[#A0604E] hover:bg-orange-50/40" onClick={() => openSavedReceipt(receipt.id)}>
            <span className="block truncate text-sm font-bold text-slate-800">{receipt.receipt_title || `${receipt.supplier_name || 'Receipt'} · ${receipt.receipt_number || receipt.purchase_date || `#${receipt.id}`}`}</span>
            <span className="mt-1 block truncate text-xs text-slate-500">{receipt.supplier_name || 'Supplier unclear'} · {receipt.purchase_date || 'Date unclear'}</span>
            <span className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-semibold text-slate-700">{receipt.currency || ''} {receipt.total ?? 'Total unclear'}</span><span className="rounded-full bg-slate-100 px-2 py-1 font-bold uppercase text-slate-500">{receipt.status}</span></span>
          </button>)}</div>
        </section>)}</div>
      </div>}
      {receiptDraft && <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
        <div className="flex min-w-0 flex-wrap justify-between gap-2 bg-slate-50 p-4 text-sm"><strong className="min-w-0 break-words">{receiptDraft.receipt_title || receiptDraft.supplier_name || 'Receipt'} · Receipt #{receiptId} · {receiptStatus}</strong><span>{receiptDraft.purchase_date || 'Date unclear'} · {receiptDraft.currency || 'Currency unclear'} {receiptDraft.total ?? 'Total unclear'}</span></div>
        {receiptStatus === 'draft' && <div className="grid min-w-0 gap-3 border-b p-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">{[['receipt_title','Short receipt name'],['folder_name','Folder'],['supplier_name','Supplier'],['receipt_number','Receipt number'],['purchase_date','Purchase date'],['currency','Currency'],['subtotal','Subtotal'],['tax','Tax'],['total','Total']].map(([key,label]) => <label key={key} className="min-w-0 text-xs font-bold text-slate-600">{label}<input className="input-field mt-1 h-10 min-w-0" list={key === 'folder_name' ? 'receipt-folder-options' : undefined} required={key === 'receipt_title'} maxLength={key === 'receipt_title' ? 120 : key === 'folder_name' ? 80 : undefined} type={key === 'purchase_date' ? 'date' : ['subtotal','tax','total'].includes(key) ? 'number' : 'text'} min={['subtotal','tax','total'].includes(key) ? '0' : undefined} step={['subtotal','tax','total'].includes(key) ? '0.01' : undefined} value={receiptDraft[key] ?? ''} onChange={e => updateReceiptDraftField(key, e.target.value)}/></label>)}<div className="flex min-w-0 items-end"><button type="button" onClick={saveReceiptMetadata} className="btn-secondary inline-flex h-11 w-full items-center justify-center px-3 text-center leading-tight">Confirm receipt details</button></div></div>}
        <div className="space-y-4 p-4">{receiptLines.map(line => { const match = receiptMatches[line.id] || {}; const chosen = receiptCatalog[line.id]?.find(item => item.source_table === match.source_table && String(item.id) === String(match.inventory_item_id)); return <article key={line.id} className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap justify-between gap-3"><div><strong>{line.extracted_name || 'Unclear item'}</strong><p className="text-xs text-slate-500">Receipt says: {line.extracted_quantity ?? '—'} {line.extracted_unit || ''} · unit price {line.unit_price ?? '—'} · line total {line.line_total ?? '—'}</p><p className="text-xs text-slate-400">{line.raw_text} · extraction confidence {Math.round(Number(line.confidence || 0) * 100)}% (an estimate)</p></div><span className="h-fit rounded-full bg-amber-50 px-2 py-1 text-xs font-bold text-amber-800">{match.saved ? 'Review saved' : 'Needs staff review'}</span></div>
          {receiptStatus === 'draft' && <div className="mt-3 grid gap-2 md:grid-cols-[1fr_auto]"><div className="flex gap-2"><input className="input-field h-10" value={match.query ?? line.extracted_name} placeholder="Search registered inventory" disabled={!!match.is_excluded} onChange={e => setReceiptMatches(current => ({ ...current, [line.id]: { ...current[line.id], query: e.target.value, saved: false } }))}/><button className="btn-secondary" type="button" onClick={() => searchReceiptCatalog(line)} disabled={!!match.is_excluded}>Find item</button></div><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={!!match.is_excluded} onChange={e => setReceiptMatches(current => ({ ...current, [line.id]: { ...current[line.id], is_excluded: e.target.checked, saved: false } }))}/>Exclude (not stocked)</label></div>}
          {(receiptCatalog[line.id] || []).length > 0 && !match.is_excluded && receiptStatus === 'draft' && <div className="mt-2 flex flex-wrap gap-2">{receiptCatalog[line.id].map(item => <button key={`${item.source_table}:${item.id}`} type="button" onClick={() => setReceiptMatches(current => ({ ...current, [line.id]: { ...current[line.id], source_table: item.source_table, inventory_item_id: item.id, selected_name: item.name, selected_department: item.department, accepted_unit: item.unit || 'each', accepted_quantity: String(String(line.extracted_unit || '').toLowerCase() === String(item.unit || '').toLowerCase() ? line.extracted_quantity || '' : ''), saved: false } }))} className={`rounded-lg border px-3 py-2 text-left text-xs ${String(match.inventory_item_id) === String(item.id) && match.source_table === item.source_table ? 'border-[#A0604E] bg-orange-50' : 'border-slate-200'}`}><strong>{item.name}</strong><span className="block text-slate-500">{item.department} · on hand {item.quantity} {item.unit || 'each'}</span></button>)}</div>}
          {match.source_table && <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"><div className="text-xs text-slate-600">Matched item<strong className="mt-1 block">{match.selected_name || chosen?.name || `Item #${match.inventory_item_id}`} · {match.selected_department || chosen?.department || match.source_table}</strong></div><label className="text-xs font-bold text-slate-600">Accepted quantity ({match.accepted_unit || chosen?.unit || 'each'}){receiptStatus === 'draft' && <input className="input-field mt-1" type="number" min="0.001" step="0.001" value={match.accepted_quantity || ''} onChange={e => setReceiptMatches(current => ({ ...current, [line.id]: { ...current[line.id], accepted_quantity: e.target.value, saved: false } }))}/>}<span className="mt-1 block font-normal">Recorded in the matched item's inventory unit.</span></label>{receiptStatus === 'draft' && <button className="btn-secondary" type="button" onClick={() => saveReceiptMatch(line)}>Save line review</button>}</div>}
          {match.is_excluded && receiptStatus === 'draft' && <button className="btn-secondary mt-3" type="button" onClick={() => saveReceiptMatch(line)}>Save exclusion</button>}
        </article>; })}</div>
        {receiptStatus === 'draft' && <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-white p-4 text-xs"><span className="text-slate-500">Subtotal {receiptDraft.subtotal ?? '—'} · Tax {receiptDraft.tax ?? '—'} · Total {receiptDraft.total ?? '—'} · {receiptMetadataSaved ? 'Receipt detail review saved.' : 'Confirm receipt details and line reviews before posting.'}</span><button onClick={postReceipt} disabled={!receiptId || receiptPosting || !receiptMetadataSaved || localStorage.getItem('swiss_side_role') !== 'admin'} className="btn-primary disabled:opacity-50">{receiptPosting ? 'Posting receipt…' : 'Admin: post reviewed receipt'}</button></div>}
      </div>}
    </section>    <section className="grid gap-4 md:grid-cols-3">
      <div className="system-card p-5"><div className="flex items-center justify-between text-sm font-bold text-slate-500">Needs attention <AlertTriangle className="text-rose-600" size={18}/></div><div className="mt-3 text-3xl font-black">{activeFlags}<span className="ml-2 text-sm font-semibold text-slate-400">items</span></div><div className="mt-2 text-xs text-slate-500">Below minimum or projected to run short</div></div>
      <div className="system-card p-5"><div className="flex items-center justify-between text-sm font-bold text-slate-500">Estimated draft total <ShoppingCart className="text-[#A0604E]" size={18}/></div><div className="mt-3 text-3xl font-black">KES {totalCost.toLocaleString()}</div><div className="mt-2 text-xs text-slate-500">Estimate from last known pack prices</div></div>
      <div className="system-card p-5"><div className="flex items-center justify-between text-sm font-bold text-slate-500">Planning period <TrendingDown className="text-blue-600" size={18}/></div><div className="mt-3 text-xl font-black">{period}</div><div className="mt-2 text-xs text-slate-500">Use aggregate guest-nights; no names or room numbers</div></div>
    </section>

    <section className="system-card p-5 md:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-lg font-black">Demand input</h2><p className="mt-1 text-sm text-slate-500">Only items explicitly marked guest-driven use guest-nights. Other items use their min/target policy.</p></div><span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600"><Settings2 size={14}/> Manual input · Sheets not connected</span></div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-5 sm:items-end">
        <label className="text-xs font-bold text-slate-600">Planning period<input className="input-field mt-1" value={period} onChange={e => setPeriod(e.target.value)} /></label>
        <label className="text-xs font-bold text-slate-600">Starts on<input className="input-field mt-1" type="date" value={startsOn} onChange={e => setStartsOn(e.target.value)} /></label>
        <label className="text-xs font-bold text-slate-600">Expected delivery / period end<input className="input-field mt-1" type="date" min={startsOn} value={endsOn} onChange={e => setEndsOn(e.target.value)} /></label>
        <label className="text-xs font-bold text-slate-600">Expected guest-nights<input className="input-field mt-1" type="number" min="0" max="30" step="1" value={guestNights} onChange={e => setGuestNights(Math.min(30, Math.max(0, Number(e.target.value) || 0)))} /><span className="mt-1 block font-normal text-slate-400">Enter the expected total, up to 30.</span></label>
        <button className="btn-secondary inline-flex items-center justify-center gap-2" onClick={savePeriod}><Check size={16}/> Save inputs</button>
      </div>
    </section>

    <section className="system-card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-5 lg:flex-row lg:items-center lg:justify-between">
        <div><h2 className="text-lg font-black">Item flags</h2><p className="mt-1 text-xs text-slate-500">Low stock and projected demand are shown separately.</p></div>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="relative"><Search className="absolute left-3 top-3.5 text-slate-400" size={16}/><input className="input-field h-11 pl-9" placeholder="Search items" value={search} onChange={e => setSearch(e.target.value)}/></label>
          <select className="input-field h-11" value={department} onChange={e => setDepartment(e.target.value)}>{['All departments', ...new Set(rows.map(r => r.department))].map(v => <option key={v}>{v}</option>)}</select>
          <select className="input-field h-11" value={filter} onChange={e => setFilter(e.target.value)}>{['All items','Needs attention','low','risk','watch','okay','setup'].map(v => <option value={v} key={v}>{({low:'Below minimum',risk:'Projected shortage',watch:'Buy to target',okay:'No buy',setup:'Setup needed'})[v] || v}</option>)}</select>
        </div>
      </div>
      {loading ? <div className="p-12 text-center text-sm text-slate-500"><RefreshCw className="mx-auto mb-3 animate-spin"/>Loading plan…</div> : <div className="divide-y divide-slate-100">
        {filtered.map(item => <article key={item.id} className="grid gap-4 p-5 xl:grid-cols-[1.4fr_1fr_1.5fr_1.2fr] xl:items-center">
          <div><div className="flex flex-wrap items-center gap-2"><h3 className="font-black text-slate-900">{item.name}</h3><span className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${statusStyles[item.status]}`}>{statusLabels[item.status]}</span></div><div className="mt-1 text-xs text-slate-500">{item.department} · {item.category}</div></div>
          <div className="grid grid-cols-3 gap-2 text-xs"><div><div className="text-slate-400">On hand</div><strong>{item.quantity} {item.unit}</strong></div><div><div className="text-slate-400">Due by period end</div><strong>{item.incoming} {item.unit}</strong>{item.uncounted_incoming_quantity > 0 && <span className="block text-amber-700">{item.uncounted_incoming_quantity} {item.unit} overdue, undated, or outside period; excluded</span>}</div><div><div className="text-slate-400">Minimum</div><strong>{item.minimum || '—'} {item.minimum ? item.unit : ''}</strong></div></div>
          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">{item.status === 'setup' ? <><CircleHelp size={15} className="mr-1 inline text-amber-600"/>Set minimum, target and pack size to calculate a suggestion.</> : item.status === 'okay' ? `Projected balance ${item.projected.toFixed(1)} ${item.unit}; target ${item.target} ${item.unit}. No buy suggested.` : <><span className="font-bold text-slate-800">{item.packs} pack{item.packs === 1 ? '' : 's'} · {item.buy} {item.unit}</span><span className="block mt-1">On hand + incoming − {item.forecast.toFixed(1)} {item.unit} estimated use = {item.projected.toFixed(1)} {item.unit}; target {item.target} {item.unit}. Pack size {item.pack} {item.unit}.</span></>}</div>
          <div className="flex flex-wrap items-center gap-3 xl:justify-end"><span className="text-sm font-black">KES {Number(item.estimatedCost || 0).toLocaleString()}</span><label className="flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={!!item.enabled} onChange={e => updatePolicyField(item,{enabled:e.target.checked})}/>Include in reorder</label><label className="flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={!!item.guestDriven} onChange={e => updatePolicyField(item,{guestDriven:e.target.checked})}/>Guest-driven</label><button onClick={() => setExpandedId(expandedId === item.id ? null : item.id)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" title="Configure item rule" aria-label={`Configure ${item.name}`}><ChevronDown size={17}/></button></div>
          {expandedId === item.id && <div className="col-span-full grid gap-3 rounded-xl border border-slate-100 bg-white p-3 sm:grid-cols-3 xl:grid-cols-6">
            <label className="text-[11px] font-bold text-slate-500">Minimum<input className="input-field mt-1 h-10" type="number" min="0" value={item.minimum} onChange={e => updateRow(item.id,{minimum:Number(e.target.value)})}/></label>
            <label className="text-[11px] font-bold text-slate-500">Target<input className="input-field mt-1 h-10" type="number" min="0" value={item.target} onChange={e => updateRow(item.id,{target:Number(e.target.value)})}/></label>
            <label className="text-[11px] font-bold text-slate-500">Supplier pack size<input className="input-field mt-1 h-10" type="number" min="0.001" step="0.001" value={item.pack} onChange={e => updateRow(item.id,{pack:Number(e.target.value)})}/></label>
            <label className="text-[11px] font-bold text-slate-500">Pack price (KES)<input className="input-field mt-1 h-10" type="number" min="0" step="0.01" value={item.pack_price ?? item.price} onChange={e => updateRow(item.id,{pack_price:Number(e.target.value),price:Number(e.target.value)})}/></label>
            <label className="text-[11px] font-bold text-slate-500">Use / guest-night<input className="input-field mt-1 h-10" type="number" min="0" step="0.001" disabled={!item.guestDriven} value={item.use_per_guest_night ?? item.rate} onChange={e => updateRow(item.id,{use_per_guest_night:Number(e.target.value),rate:Number(e.target.value)})}/></label>
            <label className="text-[11px] font-bold text-slate-500">Incoming quantity ({item.unit})<input className="input-field mt-1 h-10" type="number" min="0.001" step="0.001" value={item.incomingAdd || ''} onChange={e => updateRow(item.id,{incomingAdd:e.target.value})}/></label>
            <label className="text-[11px] font-bold text-slate-500">Expected delivery date<input className="input-field mt-1 h-10" type="date" value={item.incomingDate || ''} onChange={e => updateRow(item.id,{incomingDate:e.target.value})}/></label>
            <label className="text-[11px] font-bold text-slate-500">Order / supplier reference<input className="input-field mt-1 h-10" value={item.incomingReference || ''} onChange={e => updateRow(item.id,{incomingReference:e.target.value})}/></label>
            <div className="col-span-full flex flex-wrap justify-end gap-2"><button className="btn-secondary h-10" onClick={() => addIncoming(item)}>Record expected delivery</button><button className="btn-secondary h-10" onClick={() => savePolicy(item)}>Save reorder settings</button></div>
            {!!item.incoming_entries?.length && <div className="col-span-full space-y-2"><h4 className="text-xs font-black">Open expected deliveries</h4>{item.incoming_entries.map(entry => <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs"><span>{entry.quantity_base_unit} {item.unit} expected {entry.expected_on ? `on ${String(entry.expected_on).slice(0,10)}` : 'date not set'} · {entry.reference_label || `Entry #${entry.id}`}</span><span className="flex gap-2"><button className="font-bold text-emerald-700" onClick={() => closeIncoming(item,entry,'received')}>Close after stock is received</button><button className="font-bold text-rose-700" onClick={() => closeIncoming(item,entry,'cancelled')}>Cancel expected delivery</button></span></div>)}</div>}
          </div>}
        </article>)}
        {!filtered.length && <div className="p-12 text-center text-sm text-slate-500">No items match these filters.</div>}
      </div>}
      <footer className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50 p-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between"><span><AlertTriangle size={14} className="mr-1 inline text-amber-600"/>“Below minimum” is a stock alert. “Projected shortage” includes expected use before delivery.</span><span className="font-bold">Draft estimate · KES {totalCost.toLocaleString()}</span></footer>
    </section>
  </div>;
}
