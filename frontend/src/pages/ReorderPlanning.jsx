import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, FileUp, RefreshCw, Search, Settings2, ShoppingCart, Sparkles, X } from 'lucide-react';
import api from '../lib/api';

const demoRows = [
  { id: 'rice', name: 'Basmati rice', department: 'Kitchen', category: 'Dry goods', quantity: 8, unit: 'kg', incoming: 5, minimum: 8, target: 15, unit_price: 240, enabled: true, guest_driven: true, quantity_at_max_occupancy: 15 },
  { id: 'milk', name: 'Fresh milk', department: 'Kitchen', category: 'Dairy', quantity: 18, unit: 'L', incoming: 0, minimum: 12, target: 30, unit_price: 95, enabled: true, guest_driven: true, quantity_at_max_occupancy: 35 },
  { id: 'oil', name: 'Cooking oil', department: 'Kitchen', category: 'Pantry', quantity: 4, unit: 'L', incoming: 0, minimum: 6, target: 12, unit_price: 290, enabled: true, guest_driven: false, quantity_at_max_occupancy: 0 },
  { id: 'soap', name: 'Hand wash refill', department: 'Spa', category: 'Guest supplies', quantity: 7, unit: 'L', incoming: 2, minimum: 5, target: 10, unit_price: 144, enabled: true, guest_driven: false, quantity_at_max_occupancy: 0 },
  { id: 'detergent', name: 'Laundry detergent', department: 'Laundry', category: 'Chemical', quantity: 15, unit: 'L', incoming: 0, minimum: 8, target: 18, unit_price: 110, enabled: true, guest_driven: true, quantity_at_max_occupancy: 12 },
];

function calculate(item, expectedGuests) {
  if (!item.enabled || (item.guest_driven && !(Number(item.quantity_at_max_occupancy) > 0))) return { status: 'setup', buy: 0, forecast: 0, projected: item.quantity + item.incoming, estimatedCost: 0 };
  const forecast = item.guest_driven ? Number(item.quantity_at_max_occupancy || 0) * expectedGuests / 30 : 0;
  const projected = Math.max(0, item.quantity + item.incoming - forecast);
  const buy = Math.max(0, item.target > 0 ? item.target - projected : (item.guest_driven ? forecast - item.quantity - item.incoming : 0));
  const status = item.minimum > 0 && item.quantity < item.minimum ? 'low' : item.minimum > 0 && projected < item.minimum ? 'risk' : buy > 0 ? 'watch' : 'okay';
  return { status, buy, forecast, projected, estimatedCost: buy * Number(item.unit_price || 0) };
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
  const [expectedGuests, setExpectedGuests] = useState(20);
  const [period, setPeriod] = useState('Next week');
  const [filter, setFilter] = useState('All items');
  const [department, setDepartment] = useState('All departments');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(!preview);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(preview ? 'Preview data — no database changes are being made.' : '');
  const [shoppingFolders, setShoppingFolders] = useState([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [activePlanId, setActivePlanId] = useState(null);
  const [activePlanName, setActivePlanName] = useState('');
  const [selectedDepartments, setSelectedDepartments] = useState([]);
  const [planLoading, setPlanLoading] = useState(false);
  const [planSaveState, setPlanSaveState] = useState('saved');
  const [planSavedAt, setPlanSavedAt] = useState('');
  const planHydrated = useRef(false);
  const planSaveTimer = useRef(null);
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

  useEffect(() => {
    if (preview) return;
    api.get('/stock-planning/overview').then(data => {
      setRows((data.items || []).map(item => ({ ...item, incoming: item.incoming_quantity, unit_price: item.unit_price, rate: item.quantity_at_max_occupancy })));
      setExpectedGuests(Math.min(30, Math.max(0, Number(data.planning_period?.expected_guests ?? data.planning_period?.guest_nights ?? 20) || 0)));
      setPeriod(data.planning_period?.label || 'Next week');
    }).catch(err => setError(err?.error || 'Stock planning could not load. Check the database connection, required database objects, and deployed backend version.'))
      .finally(() => setLoading(false));
  }, [preview]);

  const refreshShoppingFolders = async () => {
    if (preview) return;
    try {
      const result = await api.get('/stock-planning/shopping-lists');
      setShoppingFolders(result.lists || []);
    } catch (err) { setError(err?.error || 'Could not load saved shopping folders.'); }
  };
  useEffect(() => { refreshShoppingFolders(); }, [preview]);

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
  useEffect(() => {
    if (preview || window.location.hash !== '#receipts') return;
    const section = document.getElementById('receipts');
    if (section) { section.open = true; section.scrollIntoView({ block: 'start' }); }
    const id = new URLSearchParams(window.location.search).get('receipt');
    if (id && /^\d+$/.test(id)) openSavedReceipt(id);
    // Open the requested receipt when entering this page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);

  const computed = useMemo(() => rows.map(item => ({ ...item, ...calculate(item, Number(expectedGuests) || 0),
    buy: item.draftBuy === undefined ? calculate(item, Number(expectedGuests) || 0).buy : Number(item.draftBuy || 0),
    draftPrice: item.draftPrice === undefined ? Number(item.unit_price || 0) : Number(item.draftPrice || 0),
  })).map(item => ({ ...item, estimatedCost: item.buy * item.draftPrice })), [rows, expectedGuests]);
  const receiptFolders = [...new Set(savedReceipts.map(receipt => String(receipt.folder_name || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const visibleReceipts = savedReceipts.filter(receipt => receiptFolderFilter === '__all__'
    || (receiptFolderFilter === '__unfiled__' ? !String(receipt.folder_name || '').trim() : receipt.folder_name === receiptFolderFilter));
  const receiptsByFolder = visibleReceipts.reduce((groups, receipt) => {
    const folder = String(receipt.folder_name || '').trim() || 'Unfiled';
    (groups[folder] ||= []).push(receipt);
    return groups;
  }, {});
  const availableDepartments = [...new Set(rows.map(row => row.department).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filtered = computed.filter(item => (department === 'All departments' || item.department === department)
    && selectedDepartments.includes(item.department)
    && (filter === 'All items' || (filter === 'Needs attention' && ['low', 'risk'].includes(item.status)) || item.status === filter)
    && `${item.name} ${item.department} ${item.category}`.toLowerCase().includes(search.toLowerCase()));
  const totalCost = computed.filter(item => selectedDepartments.includes(item.department)).reduce((sum, item) => sum + (item.status !== 'setup' || item.buy > 0 ? item.estimatedCost : 0), 0);

  const updateRow = (id, changes) => setRows(current => current.map(item => {
    if (item.id !== id) return item;
    const affectsRecommendedQuantity = ['quantity_at_max_occupancy', 'guest_driven', 'enabled', 'target', 'minimum'].some(key => Object.hasOwn(changes, key));
    const next = { ...item, ...changes };
    if (affectsRecommendedQuantity && !Object.hasOwn(changes, 'draftBuy')) delete next.draftBuy;
    return next;
  }));
  const updatePolicyField = (item, changes) => {
    const updated = { ...item, ...changes };
    updateRow(item.id, changes);
    savePolicy(updated);
  };
  const savePolicy = async (item) => {
    if (preview) { setNotice(`Preview only: ${item.name} rule is not saved to a database.`); return true; }
    try {
      await api.put(`/stock-planning/policy/${item.source_table}/${item.inventory_item_id}`, {
        enabled: item.enabled, minimum: item.minimum, target: item.target, pack_size: item.pack_size ?? 1,
        pack_price: item.pack_price ?? item.unit_price ?? 0, guest_driven: item.guest_driven,
        quantity_at_max_occupancy: item.quantity_at_max_occupancy,
      });
      setNotice(`${item.name} reorder settings saved.`);
      return true;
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
      setRows((data.items || []).map(row => ({ ...row, incoming: row.incoming_quantity, unit_price: row.unit_price, rate: row.quantity_at_max_occupancy })));
      setNotice(`Confirmed incoming quantity saved for ${item.name}.`);
    } catch (err) { setNotice(err?.error || 'Could not save incoming stock.'); }
  };
  const closeIncoming = async (item, entry, status) => {
    try {
      await api.patch(`/stock-planning/incoming/${entry.id}/status`, { status });
      const data = await api.get('/stock-planning/overview');
      setRows((data.items || []).map(row => ({ ...row, incoming: row.incoming_quantity, unit_price: row.unit_price, rate: row.quantity_at_max_occupancy })));
      setNotice(status === 'received' ? `Incoming entry closed. Confirm the delivery was already posted to ${item.name} stock.` : `Incoming entry cancelled for ${item.name}; stock was not changed.`);
    } catch (err) { setNotice(err?.error || 'Could not update this incoming entry.'); }
  };
  const openShoppingFolder = async folder => {
    if (preview) return;
    setPlanLoading(true);
    planHydrated.current = false;
    try {
      const result = await api.get(`/stock-planning/shopping-lists/${folder.id}`);
      const list = result.list;
      setActivePlanId(Number(list.id));
      setActivePlanName(list.name);
      setExpectedGuests(Number(list.expected_guests || 0));
      setPeriod(list.period_label || 'Next week');
      setSelectedDepartments(list.has_plan_settings ? list.selected_departments : availableDepartments);
      const savedLines = new Map((list.items || []).filter(item => !item.is_manual).map(item => [`${item.source_table}:${item.inventory_item_id}`, item]));
      setRows(current => current.map(item => {
        const saved = savedLines.get(`${item.source_table}:${item.inventory_item_id}`);
        const next = { ...item };
        if (saved) {
          next.draftBuy = Number(saved.is_included) === 0 ? 0 : Number(saved.suggested_quantity || 0);
          next.draftPrice = Number(saved.price_per_unit || 0);
        } else {
          delete next.draftBuy;
          delete next.draftPrice;
        }
        return next;
      }));
      setPlanSavedAt(list.plan_saved_at || '');
      setPlanSaveState('saved');
      planHydrated.current = true;
    } catch (err) { setNotice(err?.error || 'Could not open this shopping folder.'); }
    finally { setPlanLoading(false); }
  };
  const createShoppingFolder = async event => {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name) return setNotice('Enter a name before creating the shopping folder.');
    try {
      setPlanLoading(true);
      const created = await api.post('/stock-planning/shopping-lists', { name, expected_guests: 0, period_label: 'Next week', selected_departments: availableDepartments });
      setNewFolderName('');
      await refreshShoppingFolders();
      await openShoppingFolder(created);
      setNotice(`Folder “${name}” saved. You can now build its shopping plan.`);
    } catch (err) { setNotice(err?.error || 'Could not save the new shopping folder.'); }
    finally { setPlanLoading(false); }
  };
  const saveActivePlan = async () => {
    if (!activePlanId || preview) return;
    setPlanSaveState('saving');
    try {
      const lines = computed.map(item => ({
        source_table: item.source_table,
        inventory_item_id: item.inventory_item_id,
        suggested_quantity: item.buy,
        price_per_unit: item.draftPrice,
        is_included: selectedDepartments.includes(item.department) && item.buy > 0,
        notes: `Weekly estimate · ${expectedGuests} guests · projected ${Number(item.projected || 0).toFixed(3)} ${item.unit}`,
      }));
      const result = await api.put(`/stock-planning/shopping-lists/${activePlanId}/save`, { expected_guests: Number(expectedGuests), period_label: period, selected_departments: selectedDepartments, lines });
      setPlanSavedAt(result.saved_at || new Date().toISOString());
      setPlanSaveState('saved');
      await refreshShoppingFolders();
    } catch (err) {
      setPlanSaveState('error');
      setNotice(err?.error || 'Could not save this folder. Your current edits are still on screen; retry Save & apply.');
    }
  };
  const deleteShoppingFolder = async folder => {
    if (!window.confirm(`Delete “${folder.name}” and all of its shopping lines? This cannot be undone.`)) return;
    try {
      await api.delete(`/stock-planning/shopping-lists/${folder.id}`);
      if (activePlanId === Number(folder.id)) { planHydrated.current = false; setActivePlanId(null); setActivePlanName(''); }
      await refreshShoppingFolders();
      setNotice(`Shopping folder “${folder.name}” deleted.`);
    } catch (err) { setNotice(err?.error || 'Could not delete this shopping folder.'); }
  };

  useEffect(() => {
    if (!activePlanId || !planHydrated.current || loading || planLoading || preview) return undefined;
    setPlanSaveState('saving');
    clearTimeout(planSaveTimer.current);
    planSaveTimer.current = setTimeout(() => { saveActivePlan(); }, 700);
    return () => clearTimeout(planSaveTimer.current);
  }, [activePlanId, expectedGuests, period, selectedDepartments, rows, loading, planLoading, preview]);

  const downloadShoppingFolder = async folder => {
    try {
      const response = await api.get(`/reports/reorder-drafts/${folder.id}/pdf`, { responseType: 'blob' });
      const blob = response instanceof Blob ? response : new Blob([response.data || response], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${String(folder.name || 'Shopping list').replace(/[^a-z0-9-_]+/gi, '_')}.pdf`;
      document.body.appendChild(link); link.click(); link.remove(); window.URL.revokeObjectURL(url);
    } catch (err) { setNotice(err?.error || 'Could not download this shopping list.'); }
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
    if (!receiptFiles.length) { setNotice('Choose at least one receipt photo.'); return; }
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
    {notice && <div className={`rounded-2xl border px-4 py-3 text-sm ${preview ? 'border-blue-100 bg-blue-50 text-blue-800' : 'border-emerald-100 bg-emerald-50 text-emerald-800'}`}>{notice}</div>}
    {error && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><strong>Stock planning unavailable.</strong> {error}</div>}

    {!activePlanId ? <>
      <header><p className="text-xs font-black uppercase tracking-[.25em] text-[#A0604E]">Weekly shopping</p><h1 className="mt-2 text-3xl font-black text-slate-900">Shopping folders</h1><p className="mt-2 max-w-3xl text-sm text-slate-500">Open a saved list to continue, or name and save a new folder before you start planning.</p></header>
      <form onSubmit={createShoppingFolder} className="system-card flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 text-xs font-bold text-slate-600">New shopping folder name<input className="input-field mt-1" maxLength={255} required value={newFolderName} onChange={e => setNewFolderName(e.target.value)} placeholder="e.g. Week of 28 December" /></label>
        <button type="submit" disabled={planLoading || loading || preview} className="btn-primary inline-flex h-11 items-center justify-center gap-2 disabled:opacity-50"><ShoppingCart size={16}/> Save & start</button>
      </form>
      {planLoading || loading ? <div className="system-card p-10 text-center text-sm text-slate-500">Loading saved folders…</div> : shoppingFolders.length ? <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{shoppingFolders.map(folder => <article key={folder.id} className="system-card min-w-0 p-5">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-widest text-[#A0604E]">{folder.status || 'In progress'}</p><h2 className="mt-1 break-words text-lg font-black">{folder.name}</h2><p className="mt-1 text-xs text-slate-500">{folder.period_label || 'Week not set'} · {folder.expected_guests || 0} guests · {folder.line_count} lines</p></div><button type="button" onClick={() => deleteShoppingFolder(folder)} className="rounded-lg px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50">Delete</button></div>
        <div className="mt-4 flex flex-wrap gap-1.5">{(folder.selected_departments || []).length ? folder.selected_departments.map(name => <span key={name} className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600">{name}</span>) : <span className="text-xs text-slate-400">No departments selected</span>}</div>
        <div className="mt-5 flex items-end justify-between gap-3"><div><span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Estimated budget</span><strong className="mt-1 block text-lg">KES {Number(folder.estimated_total || 0).toLocaleString()}</strong><span className="mt-1 block text-[10px] text-slate-400">Saved {folder.plan_saved_at ? new Date(folder.plan_saved_at).toLocaleString() : 'not started'}</span></div><div className="flex gap-2"><button type="button" onClick={() => downloadShoppingFolder(folder)} className="btn-secondary h-10 px-3 text-xs">PDF</button><button type="button" onClick={() => openShoppingFolder(folder)} disabled={loading} className="btn-primary h-10 px-4 text-xs">Open</button></div></div>
      </article>)}</section> : <div className="system-card p-10 text-center"><h2 className="font-black">No shopping folders yet</h2><p className="mt-2 text-sm text-slate-500">Enter a folder name above and save it to begin.</p></div>}
    </> : <>
    <header className="flex flex-wrap items-end justify-between gap-4"><div><button type="button" onClick={() => { planHydrated.current = false; setActivePlanId(null); }} className="mb-2 text-xs font-bold text-[#A0604E]">← All shopping folders</button><p className="text-xs font-black uppercase tracking-[.25em] text-[#A0604E]">Saved shopping folder</p><h1 className="mt-1 break-words text-3xl font-black text-slate-900">{activePlanName}</h1><p className="mt-2 text-sm text-slate-500">Changes save to this folder automatically. It remains a draft until staff finish review.</p></div><div className="flex flex-col items-end gap-2"><span className={`text-xs font-bold ${planSaveState === 'error' ? 'text-rose-700' : 'text-slate-500'}`}>{planSaveState === 'saving' ? 'Saving…' : planSaveState === 'error' ? 'Save failed — retry below' : `Saved${planSavedAt ? ` · ${new Date(planSavedAt).toLocaleTimeString()}` : ''}`}</span><button type="button" onClick={saveActivePlan} disabled={planSaveState === 'saving'} className="btn-primary inline-flex h-11 items-center gap-2 disabled:opacity-50"><Check size={16}/> Save & apply to folder</button></div></header>

    <section className="system-card p-5 md:p-7">
      <div className="flex flex-wrap items-end gap-4">
        <label className="min-w-[200px] flex-1 text-xs font-bold text-slate-600">Shopping week<input className="input-field mt-1" value={period} onChange={e => setPeriod(e.target.value)} placeholder="e.g. Week of 28 December" /></label>
        <label className="w-full sm:w-48 text-xs font-bold text-slate-600">Expected guests<input className="input-field mt-1" type="number" min="0" max="30" step="1" value={expectedGuests} onChange={e => { setExpectedGuests(Math.min(30, Math.max(0, Number(e.target.value) || 0))); setRows(current => current.map(item => { const next = { ...item }; delete next.draftBuy; return next; })); }} /><span className="mt-1 block font-normal text-slate-400">Maximum occupancy is 30.</span></label>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#FBF7F4] p-4 text-sm"><span><strong>{computed.filter(item => item.status !== 'setup').length}</strong> planned items · <strong>{computed.filter(item => item.status === 'setup').length}</strong> need setup</span><span className="text-xl font-black text-[#A0604E]">Estimated budget: KES {totalCost.toLocaleString()}</span></div>
    </section>

    <section className="system-card p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-black">Departments in this list</h2><p className="mt-1 text-xs text-slate-500">Only selected departments are included in the saved list and budget.</p></div><div className="flex gap-2"><button type="button" onClick={() => setSelectedDepartments(availableDepartments)} className="btn-secondary h-9 px-3 text-xs">Select all</button><button type="button" onClick={() => setSelectedDepartments([])} className="btn-secondary h-9 px-3 text-xs">Clear</button></div></div><div className="mt-4 flex flex-wrap gap-2">{availableDepartments.map(name => <label key={name} className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${selectedDepartments.includes(name) ? 'border-[#A0604E] bg-orange-50 text-[#8F513F]' : 'border-slate-200 bg-white text-slate-500'}`}><input type="checkbox" checked={selectedDepartments.includes(name)} onChange={event => setSelectedDepartments(current => event.target.checked ? [...new Set([...current, name])] : current.filter(value => value !== name))}/>{name}</label>)}</div></section>

    <section className="system-card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-5 lg:flex-row lg:items-center lg:justify-between">
        <div><h2 className="text-lg font-black">Shopping list by department</h2><p className="mt-1 text-xs text-slate-500">Quantities use saved stock units and item prices. Adjust this plan without changing the Kitchen item.</p></div>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="relative"><Search className="absolute left-3 top-3.5 text-slate-400" size={16}/><input className="input-field h-11 pl-9" placeholder="Search items" value={search} onChange={e => setSearch(e.target.value)}/></label>
          <select className="input-field h-11" value={department} onChange={e => setDepartment(e.target.value)}>{['All departments', ...new Set(rows.map(r => r.department))].map(v => <option key={v}>{v}</option>)}</select>
          <select className="input-field h-11" value={filter} onChange={e => setFilter(e.target.value)}>{['All items','Needs attention','low','risk','watch','okay','setup'].map(v => <option value={v} key={v}>{({low:'Below minimum',risk:'Projected shortage',watch:'Buy to target',okay:'No buy',setup:'Setup needed'})[v] || v}</option>)}</select>
        </div>
      </div>
      {loading ? <div className="p-12 text-center text-sm text-slate-500"><RefreshCw className="mx-auto mb-3 animate-spin"/>Loading inventory…</div> : <div className="divide-y divide-slate-100">
        {filtered.map(item => <article key={item.id} className="grid gap-4 p-5 xl:grid-cols-[1.3fr_1fr_1.2fr_1.2fr] xl:items-center">
          <div><div className="flex flex-wrap items-center gap-2"><h3 className="font-black text-slate-900">{item.name}</h3><span className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${statusStyles[item.status]}`}>{statusLabels[item.status]}</span></div><div className="mt-1 text-xs text-slate-500">{item.department} · {item.category} · price KES {Number(item.unit_price || 0).toLocaleString()} / {item.unit}</div></div>
          <div className="grid grid-cols-3 gap-2 text-xs"><div><div className="text-slate-400">On hand</div><strong>{item.quantity} {item.unit}</strong></div><div><div className="text-slate-400">Incoming</div><strong>{item.incoming} {item.unit}</strong></div><div><div className="text-slate-400">Expected use</div><strong>{item.forecast.toFixed(2)} {item.unit}</strong></div></div>
          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600"><span className="font-bold text-slate-800">Suggested buy: {item.buy.toFixed(2)} {item.unit}</span><span className="mt-1 block">Projected stock after expected use: {item.projected.toFixed(2)} {item.unit}{item.target > 0 ? ` · target ${item.target} ${item.unit}` : ''}</span></div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1"><label className="text-[11px] font-bold text-slate-500">This week’s buy quantity ({item.unit})<input className="input-field mt-1 h-10" type="number" min="0" step="0.001" value={item.buy} onChange={e => updateRow(item.id,{draftBuy:e.target.value})}/></label><label className="text-[11px] font-bold text-slate-500">Price used for this plan (KES / {item.unit})<input className="input-field mt-1 h-10" type="number" min="0" step="0.01" value={item.draftPrice} onChange={e => updateRow(item.id,{draftPrice:e.target.value})}/></label><strong className="text-right text-sm">Line estimate: KES {item.estimatedCost.toLocaleString()}</strong></div>
          <div className="col-span-full flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={!!item.enabled} onChange={e => updatePolicyField(item,{enabled:e.target.checked})}/>Include in weekly plan</label><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={!!item.guest_driven} onChange={e => updatePolicyField(item,{guest_driven:e.target.checked,guestDriven:e.target.checked})}/>Scale with guests</label><button onClick={() => setExpandedId(expandedId === item.id ? null : item.id)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-bold text-[#A0604E] hover:bg-orange-50" title="Set maximum occupancy usage"><Settings2 size={14}/> {item.guest_driven ? `${item.quantity_at_max_occupancy || 0} ${item.unit} for 30 guests` : 'Set 30-guest quantity'} <ChevronDown size={15}/></button></div>
          {expandedId === item.id && <div className="col-span-full grid gap-3 rounded-xl border border-slate-100 bg-white p-3 sm:grid-cols-2 xl:grid-cols-4"><label className="text-[11px] font-bold text-slate-500">Quantity needed for 30 guests ({item.unit})<input className="input-field mt-1 h-10" type="number" min="0" step="0.001" value={item.quantity_at_max_occupancy || ''} onChange={e => updateRow(item.id,{quantity_at_max_occupancy:Number(e.target.value)})}/></label><div className="text-xs text-slate-500 sm:col-span-2">This is the only new per-item planning quantity. It uses the Kitchen item’s existing unit; its saved price and stock remain unchanged.</div><div className="flex items-end justify-end"><button className="btn-secondary h-10" onClick={() => savePolicy(item)}>Save item planning quantity</button></div></div>}
        </article>)}
        {!filtered.length && <div className="p-12 text-center text-sm text-slate-500">No items match these filters.</div>}
      </div>}
      <footer className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50 p-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between"><span>Below minimum is a stock alert. Projected shortage includes this week’s estimated use.</span><span className="font-bold">Plan estimate · KES {totalCost.toLocaleString()}</span></footer>
    </section>
    </>}

    <details id="receipts" className="system-card overflow-hidden">
      <summary className="cursor-pointer list-none p-5 text-sm font-black">Receipt processing <span className="ml-2 font-normal text-slate-500">Optional separate task · review supplier receipts</span></summary>
      <section className="border-t border-slate-100 p-5 md:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-black">Receipt scan</h2><p className="mt-1 max-w-3xl text-sm text-slate-500">Add up to four photos of the same receipt from your device, then review every extracted line before posting.</p></div>
      </div>
      <input ref={receiptFileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={e => { addReceiptFiles(e.target.files); e.target.value = ''; }}/>
      <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-xs font-bold text-slate-600">Receipt folder
          <input className="input-field mt-1 h-11" list="receipt-folder-options" maxLength={80} value={receiptFolder} onChange={e => setReceiptFolder(e.target.value)} placeholder="Type a folder or choose one" />
          <span className="mt-1 block font-normal text-slate-400">Use an existing folder or type a new one, such as Kitchen or Spa.</span>
        </label>
        <datalist id="receipt-folder-options">{receiptFolders.map(folder => <option key={folder} value={folder}/>)}</datalist>
      </div>
      <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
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
      </section>
    </details>
  </div>;
}
