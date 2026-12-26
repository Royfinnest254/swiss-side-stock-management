import { useState, useEffect } from 'react';
import api from '../lib/api';
import toast from 'react-hot-toast';
import Modal from '../components/Modal';
import InventoryQuantityFields from '../components/InventoryQuantityFields';
import PurchaseConversionFields from '../components/PurchaseConversionFields';
import InventoryBehaviorFields from '../components/InventoryBehaviorFields';
import InformationalKgField from '../components/InformationalKgField';
import StaffMemberInput, { getDefaultStaffMemberName } from '../components/StaffMemberInput';
import StockHistoryModal from '../components/StockHistoryModal';
import DeleteConfirmModal from '../components/DeleteConfirmModal';
import InventoryLocationAction from '../components/InventoryLocationAction';
import FolderBreadcrumb from '../components/FolderBreadcrumb';
import InventoryDashboard from '../components/InventoryDashboard';
import { useFolderNavigation } from '../hooks/useFolderNavigation';
import { Package, Plus, Search, Loader2, ArrowUpRight, ArrowDownLeft, Trash2, Clock, History, CheckCircle2, AlertCircle, Edit2, Calendar, Folder } from 'lucide-react';

export default function GeneralSupplies() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [inventoryView, setInventoryView] = useState('browse');

  const [itemModal, setItemModal] = useState({ open: false, mode: 'add', data: null });
  const [inventoryBehavior, setInventoryBehavior] = useState({ item_type: 'stocked', auto_reorder_enabled: false, reorder_target: '' });
  const [isBulkMaintenanceModalOpen, setIsBulkMaintenanceModalOpen] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState(new Set());
  const [bulkMaintenanceData, setBulkMaintenanceData] = useState({ description: '', technician_name: '', status: 'pending', resolved_at: new Date().toISOString().split('T')[0] });

  const [stockModal, setStockModal] = useState({ open: false, type: 'restock', data: null });
  const [historyItem, setHistoryItem] = useState(null);
  const [staffMemberName, setStaffMemberName] = useState(getDefaultStaffMemberName);
  const [deleteModal, setDeleteModal] = useState({ open: false, data: null });

  const [itemForm, setItemForm] = useState({ name: '', quantity: 0, unit: 'pcs', reorder_level: 5, notes: '', category: 'Other', is_folder: false, classification: '', parent_id: null, unit_price: '', kg_on_hand: '', base_unit: '', default_purchase_unit: '', conversion_factor: '1' });
  const [stockQty, setStockQty] = useState('');
  const [stockDate, setStockDate] = useState(new Date().toISOString().split('T')[0]);
  const [customDateEnabled, setCustomDateEnabled] = useState(false);
  const [restockUnitPrice, setRestockUnitPrice] = useState('');

  useEffect(() => { fetchData(); }, []);
  useEffect(() => {
    if (!itemModal.open) return;
    const item = itemModal.data || {};
    setInventoryBehavior({ item_type: item.item_type || 'stocked', auto_reorder_enabled: Number(item.auto_reorder_enabled) === 1, reorder_target: item.reorder_target ?? '' });
  }, [itemModal.open, itemModal.data]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const data = await api.get('/general-supplies');
      setItems(data.results || data);
    } catch (err) { toast.error('Failed to load supplies'); } finally { setLoading(false); }
  };

  
  const toggleSelection = (id) => {
    const newSelection = new Set(selectedItemIds);
    if (newSelection.has(id)) newSelection.delete(id);
    else newSelection.add(id);
    setSelectedItemIds(newSelection);
  };

  const handleBulkMaintenance = async (e) => {
    e.preventDefault();
    if (selectedItemIds.size === 0) return toast.error("No items selected");
    setSubmitting(true);
    try {
      await api.post('/supplies/general/maintenance/bulk', {
        item_ids: Array.from(selectedItemIds),
        ...bulkMaintenanceData
      });
      toast.success(`Logged maintenance for ${selectedItemIds.size} items`);
      setIsBulkMaintenanceModalOpen(false);
      setSelectedItemIds(new Set());
      fetchData();
    } catch (err) { toast.error('Failed to log bulk maintenance'); } finally { setSubmitting(false); }
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    const payload = {
      name: itemForm.name,
      staff_member_name: staffMemberName.trim(),
      quantity: itemForm.is_folder || inventoryBehavior.item_type !== 'stocked' ? 0 : itemForm.quantity,
      opened_quantity_remaining: itemForm.is_folder || inventoryBehavior.item_type !== 'stocked' || itemForm.opened_quantity_remaining === '' || itemForm.opened_quantity_remaining == null ? null : Number(itemForm.opened_quantity_remaining),
      unit: itemForm.is_folder ? 'folder' : itemForm.unit,
      reorder_level: itemForm.is_folder || inventoryBehavior.item_type !== 'stocked' ? 0 : itemForm.reorder_level,
      notes: itemForm.notes || null,
      category: itemForm.category || 'Other',
      is_folder: itemForm.is_folder ? 1 : 0,
      parent_id: itemForm.parent_id || null,
      classification: itemForm.is_folder ? null : (itemForm.classification || null),
      unit_price: itemForm.is_folder ? null : (itemForm.unit_price !== '' ? parseFloat(itemForm.unit_price) : null), kg_on_hand: itemForm.is_folder ? null : itemForm.kg_on_hand, base_unit: itemForm.is_folder ? null : (itemForm.base_unit || itemForm.unit), default_purchase_unit: itemForm.is_folder ? null : (itemForm.default_purchase_unit || itemForm.unit), conversion_factor: itemForm.is_folder ? 1 : Number(itemForm.conversion_factor || 1)
    };
    try {
      if (itemModal.mode === 'add') {
        const response = await api.post('/general-supplies', payload);
        if (!itemForm.is_folder && (response.id || response.insertId)) await api.put(`/reports/inventory-settings/general_supplies/${response.id || response.insertId}`, { ...inventoryBehavior, reorder_level: payload.reorder_level });
      } else {
        await api.put(`/general-supplies/${itemModal.data.id}`, payload);
        if (!itemForm.is_folder) await api.put(`/reports/inventory-settings/general_supplies/${itemModal.data.id}`, { ...inventoryBehavior, reorder_level: payload.reorder_level });
      }
      toast.success('Registry updated');
      setItemModal({ open: false, mode: 'add', data: null });
      fetchData();
    } catch (err) { toast.error('Failed to save'); } finally { setSubmitting(false); }
  };

  const handleStockUpdate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    const isRestock = stockModal.type === 'restock';
    const endpoint = isRestock ? '/general-supplies/restock' : '/general-supplies/withdraw';
    try {
      const response = await api.post(endpoint, { 
        item_id: stockModal.data.id, 
        quantity: parseFloat(stockQty),
        staff_member_name: staffMemberName.trim(),
        transaction_date: customDateEnabled ? stockDate : undefined,
        unit_price_paid: isRestock && restockUnitPrice !== '' ? parseFloat(restockUnitPrice) : undefined
      });
      
      // Feature 4: Live update
      if (response.item) {
        setItems(prev => prev.map(item =>
          item.id === response.item.id ? { ...item, ...response.item } : item
        ));
      } else {
        fetchData();
      }

      toast.success('Inventory modified');
      setStockModal({ open: false, type: 'restock', data: null });
      setStockQty('');
      setStockDate(new Date().toISOString().split('T')[0]);
      setCustomDateEnabled(false);
      setRestockUnitPrice('');
    } catch (err) { toast.error('Update failed'); } finally { setSubmitting(false); }
  };

  const handleDelete = async () => {
    const folderToDelete = deleteModal.data;
    if (folderToDelete?.is_folder && items.some(item => item.parent_id != null && String(item.parent_id) === String(folderToDelete.id))) {
      toast.error('Move items out of a folder before deleting it.');
      return;
    }
    setSubmitting(true);
    try {
      await api.delete(`/general-supplies/${deleteModal.data.id}`);
      toast.success('Asset removed');
      setDeleteModal({ open: false, data: null });
      setItems(prev => prev.filter(i => i.id !== deleteModal.data.id));
    } catch (err) { toast.error(err.response?.data?.error || 'Deletion failed'); } finally { setSubmitting(false); }
  };

  const getStatus = (item) => {
    if (item.quantity <= 0) return 'out';
    // Feature 23: Strict less than
    if (Number(item.auto_reorder_enabled) === 1 && item.reorder_level > 0 && item.quantity < item.reorder_level) return 'low';
    return 'available';
  };

  const filtered = items.filter(i => i.name.toLowerCase().includes(search.toLowerCase()));

  const folderNavigation = useFolderNavigation(items);
  const visibleItems = inventoryView === 'all'
    ? filtered.filter(item => !item.is_folder)
    : inventoryView === 'low'
      ? filtered.filter(item => !item.is_folder && (item.item_type || 'stocked') === 'stocked' && Number(item.auto_reorder_enabled) === 1 && Number(item.reorder_level) > 0 && Number(item.quantity) < Number(item.reorder_level))
      : inventoryView === 'unfiled'
        ? filtered.filter(item => !item.is_folder && (item.parent_id == null || !items.some(folder => folder.is_folder && String(folder.id) === String(item.parent_id))))
        : inventoryView === 'browse' && !folderNavigation.currentFolder
          ? filtered.filter(item => item.is_folder && item.parent_id == null)
          : folderNavigation.getVisibleItems(filtered, '');
  const openNewItemModal = () => {
    setStaffMemberName(getDefaultStaffMemberName());
    setItemForm({ name: '', quantity: 0, unit: 'pcs', reorder_level: 5, notes: '', category: 'Other', is_folder: false, classification: '', parent_id: (folderNavigation.currentFolder?.id || null), unit_price: '', kg_on_hand: '', base_unit: '', default_purchase_unit: '', conversion_factor: '1' });
    setItemModal({ open: true, mode: 'add', data: null });
  };
  const openNewFolderModal = () => {
    openNewItemModal();
    setItemForm(prev => ({ ...prev, is_folder: true, unit: 'folder', quantity: 0, reorder_level: 0, parent_id: folderNavigation.currentFolder?.id || null }));
  };

  if (loading && !items.length) return (
    <div className="h-[60vh] flex items-center justify-center"><Loader2 className="animate-spin text-[#A0604E]" size={32} /></div>
  );

  return (
    <div className="space-y-10 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-[#F3F4F6]">
        <div>
          <span className="text-[10px] font-black uppercase tracking-[0.4em] text-[#A0604E] block mb-2">Facility Module</span>
          <h1 className="text-3xl font-black text-[#1A1A1A] tracking-tight uppercase">General Supplies</h1>
        </div>
        <button onClick={openNewItemModal} className="btn-primary h-12 px-8 shadow-premium"><Plus size={18} /> {folderNavigation.currentFolder ? 'ADD TO FOLDER' : 'REGISTER SUPPLY'}</button>
      </div>

      <InventoryDashboard
            items={items}
            view={inventoryView}
            currentFolder={folderNavigation.currentFolder}
            onChangeView={(view) => { setInventoryView(view); if (view !== 'all') setSearch(''); folderNavigation.navigateToFolder(-1); }}
            onOpenFolder={folderNavigation.openFolder}
            onCreateFolder={openNewFolderModal}
          />
          <div className="flex items-center gap-3 bg-white border border-[#F3F4F6] rounded-2xl px-6 py-1 max-w-md shadow-sm">
        <Search className="text-[#9CA3AF]" size={18} />
        <input className="bg-transparent border-none focus:ring-0 w-full h-11 text-[14px] placeholder:text-[#9CA3AF]" placeholder="Search supplies..." value={search} onChange={(e) => { setSearch(e.target.value); setInventoryView('all'); folderNavigation.navigateToFolder(-1); }} />
      </div>

      {!(inventoryView === 'browse' && !folderNavigation.currentFolder) && (
        <FolderBreadcrumb breadcrumbs={folderNavigation.breadcrumbs} navigateToFolder={folderNavigation.navigateToFolder} itemCount={visibleItems.length} search={search} currentFolder={folderNavigation.currentFolder} onAddItem={openNewItemModal} />
      )}
          <div className={inventoryView === 'browse' && !folderNavigation.currentFolder ? 'hidden' : 'system-card p-0 overflow-hidden shadow-sm'}>
        <div className="overflow-x-auto table-scroll">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-[#F9FAFB]">
                <th className="px-6 py-4">Supply Detail</th>
                <th className="px-6 py-4">Stock Balance</th>
                <th className="px-6 py-4">Kg on hand</th>
                <th className="hidden md:table-cell px-6 py-4">Unit Price</th>
                <th className="hidden lg:table-cell px-6 py-4">Total Value</th>
                <th className="hidden md:table-cell px-6 py-4">Status</th>
                <th className="text-right px-6 py-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {visibleItems.map(item => {
                const parentFolder = item.parent_id ? items.find(i => i.id === item.parent_id) : null;
                return (
                  <tr key={item.id} className={`hover:bg-[#F9FAFB] transition-colors ${item.is_folder ? 'border-l-4 border-[#A0604E] bg-orange-50/10' : ''}`}>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 bg-[#FDF5F3] text-[#A0604E] rounded-xl flex items-center justify-center shrink-0">
                          {item.is_folder ? <Folder size={20} /> : <Package size={20} />}
                        </div>
                        <div>
                          {item.is_folder ? (
                            <button type="button" onClick={() => { setSearch(''); folderNavigation.openFolder(item); }} aria-label={`Open folder ${item.name}`} className="text-left font-bold text-[#1A1A1A] uppercase tracking-tight transition-colors hover:text-[#A0604E]">
                              {item.name}
                              <span className="ml-2 text-[9px] font-black uppercase tracking-widest text-[#A0604E]">Open</span>
                            </button>
                          ) : (
                            <span className="font-bold text-[#1A1A1A] block uppercase tracking-tight">{item.name}</span>
                          )}
                          <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest block mt-0.5">
                            {parentFolder ? `Folder: ${parentFolder.name}  •  ` : ''}
                            {item.category} • {item.notes || 'Consumable'}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      {item.is_folder ? (
                        <span className="px-3 py-1 rounded-lg bg-orange-100/50 text-[#A0604E] text-[9px] font-black uppercase tracking-[0.15em]">Group Folder</span>
                      ) : (
                        <>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-lg font-black text-[#1A1A1A] tracking-tighter">{item.quantity}</span>
                            <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">{item.unit}</span>
                          </div>
                          {item.opened_quantity_remaining != null && item.opened_quantity_remaining !== '' && (
                                <div className="mt-1 text-[10px] font-semibold text-[#8A6B2E]">Open pack: {item.opened_quantity_remaining} {item.unit || 'units'}</div>
                              )}
                              <span className="md:hidden mt-1 block text-[10px] font-black text-[#A0604E] uppercase tracking-widest">Price: KES {item.unit_price != null && item.unit_price !== '' ? parseFloat(item.unit_price).toFixed(2) : '—'}</span>
                        </>
                      )}
                    </td>
                    <td className="px-6 py-4 font-semibold tabular-nums">
                      {item.is_folder || item.kg_on_hand == null ? '—' : `${Number(item.kg_on_hand).toLocaleString(undefined, { maximumFractionDigits: 3 })} kg`}
                    </td>
                    <td className="px-6 py-4">
                      {item.is_folder ? (
                        <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">N/A</span>
                      ) : (
                        <div className="flex items-baseline gap-1">
                          <span className="text-[11px] font-black text-[#9CA3AF] uppercase tracking-widest">KES</span>
                          <span className="text-sm font-black text-[#1A1A1A]">{item.unit_price != null && item.unit_price !== '' ? parseFloat(item.unit_price).toFixed(2) : '—'}</span>
                        </div>
                      )}
                    </td>
                    <td className="hidden lg:table-cell px-6 py-4">
                      {item.is_folder ? (
                        <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">N/A</span>
                      ) : (
                        <div className="flex items-baseline gap-1">
                          <span className="text-[11px] font-black text-[#9CA3AF] uppercase tracking-widest">KES</span>
                          <span className="text-sm font-black text-[#1A1A1A]">
                            {item.unit_price != null && item.unit_price !== '' ? (parseFloat(item.unit_price) * parseFloat(item.quantity || 0)).toFixed(2) : '—'}
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="hidden md:table-cell px-6 py-4">
                      {item.is_folder ? (
                        <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">N/A</span>
                      ) : (() => {
                        const status = getStatus(item);
                        if (status === 'out') return <span className="px-3 py-1 rounded-lg bg-[#FCEBEB] text-[#A32D2D] text-[9px] font-black uppercase tracking-[0.15em]">Out of Stock</span>;
                        if (status === 'low') return <span className="px-3 py-1 rounded-lg bg-[#FAEEDA] text-[#854F0B] text-[9px] font-black uppercase tracking-[0.15em]">Low Stock</span>;
                        return <span className="px-3 py-1 rounded-lg bg-[#EAF3DE] text-[#3B6D11] text-[9px] font-black uppercase tracking-[0.15em]">Available</span>;
                      })()}
                    </td>
                    <td className="text-right px-6 py-4">
                      <div className="flex justify-end gap-2">
                        {item.is_folder ? (
                          <button
                            title="Add Item inside Folder"
                            onClick={() => {
                              setItemForm({
                                name: '',
                                quantity: 0,
                                unit: 'pcs',
                                reorder_level: 5,
                                notes: '',
                                category: item.category || 'Other',
                                is_folder: false,
                                classification: '',
                                parent_id: item.id,
                                unit_price: '', kg_on_hand: '', base_unit: '', default_purchase_unit: '', conversion_factor: '1'
                              });
                              setItemModal({ open: true, mode: 'add', data: null });
                            }}
                            className="px-3 py-1.5 flex items-center gap-1 bg-[#FDF5F3] text-[#A0604E] text-[10px] font-black uppercase tracking-widest rounded-lg hover:bg-[#A0604E] hover:text-white transition-all"
                          >
                            <Plus size={12} /> ADD ITEM
                          </button>
                        ) : (
                          <>
                            <button title="Restock" onClick={() => { setStaffMemberName(getDefaultStaffMemberName()); setStockModal({ open: true, type: 'restock', data: item }); }} className="w-8 h-8 flex items-center justify-center bg-[#EAF3DE] text-[#3B6D11] rounded-full hover:scale-110 transition-transform"><ArrowUpRight size={16} /></button>
                            <button title="Withdraw" onClick={() => { setStaffMemberName(getDefaultStaffMemberName()); setStockModal({ open: true, type: 'withdraw', data: item }); }} className="w-8 h-8 flex items-center justify-center bg-[#FAEEDA] text-[#854F0B] rounded-full hover:scale-110 transition-transform"><ArrowDownLeft size={16} /></button>
                          </>
                        )}
                        {!item.is_folder && (
                          <button type="button" title="See History" onClick={() => setHistoryItem(item)} className="w-8 h-8 flex items-center justify-center bg-[#EEF2FF] text-[#4338CA] rounded-full hover:scale-110 transition-transform"><History size={16} /></button>
                        )}
                        {!item.is_folder&&<InventoryLocationAction item={item} sourceTable="general_supplies" />}
                        <button
                          title="Edit Item"
                          onClick={() => {
                            setItemForm({
                              name: item.name,
                              quantity: item.quantity || 0,
                              unit: item.unit || 'pcs',
                              reorder_level: item.reorder_level ?? 5,
                              notes: item.notes || '',
                              category: item.category || 'Other',
                              is_folder: !!item.is_folder,
                              classification: item.classification || '',
                              parent_id: item.parent_id || null,
                              unit_price: item.unit_price != null ? item.unit_price : '', kg_on_hand: item.kg_on_hand ?? '', base_unit: item.base_unit || item.unit || '', default_purchase_unit: item.default_purchase_unit || item.unit || '', conversion_factor: item.conversion_factor ?? 1
                            });
                            setStaffMemberName(getDefaultStaffMemberName());
                            setItemModal({ open: true, mode: 'edit', data: item });
                          }}
                          className="w-8 h-8 flex items-center justify-center bg-gray-100 text-[#6B7280] rounded-full hover:scale-110 transition-transform"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button title="Delete" onClick={() => setDeleteModal({ open: true, data: item })} className="w-8 h-8 flex items-center justify-center bg-[#FCEBEB] text-[#A32D2D] rounded-full hover:scale-110 transition-transform"><Trash2 size={16} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      
      {/* MODALS */}
      <Modal isOpen={stockModal.open} onClose={() => { setStockModal({ open: false, type: 'restock', data: null }); setCustomDateEnabled(false); setRestockUnitPrice(''); }} title={`${stockModal.type === 'restock' ? 'Restock' : 'Withdraw'} - ${stockModal.data?.name}`}>
        <form onSubmit={handleStockUpdate} className="space-y-6 py-4">
          <div className="text-center mb-8">
            <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest block mb-2">Current Balance</span>
            <div className="text-4xl font-black text-[#1A1A1A] tracking-tighter">{stockModal.data?.quantity} <span className="text-lg opacity-40">{stockModal.data?.unit}</span></div>
          </div>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest ml-1">Amount of stock changed</label>
              <input type="number" step="0.001" className="input-field h-14 text-center text-xl font-black" value={stockQty} onChange={e => setStockQty(e.target.value)} required min="0.001" autoFocus />
            </div>

            <StaffMemberInput value={staffMemberName} onChange={event => setStaffMemberName(event.target.value)} />

            {stockModal.type === 'restock' && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest ml-1">Unit Cost Price (KES) <span className="text-[9px] font-normal normal-case text-[#9CA3AF]">— optional</span></label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="input-field h-12 text-center font-black"
                  placeholder="0.00"
                  value={restockUnitPrice}
                  onChange={e => setRestockUnitPrice(e.target.value)}
                />
              </div>
            )}
            
            <div className="space-y-4">
              <div className="flex items-center justify-between px-1">
                <label className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">Date of stock change</label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input type="checkbox" className="rounded border-slate-300 text-[#A0604E] focus:ring-[#A0604E] h-3.5 w-3.5" checked={customDateEnabled} onChange={e => setCustomDateEnabled(e.target.checked)} />
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Edit Date</span>
                </label>
              </div>
              
              {customDateEnabled ? (
                <div className="relative animate-in fade-in zoom-in-95 duration-150">
                  <input type="date" className="input-field h-14 pl-12" value={stockDate} onChange={e => setStockDate(e.target.value)} max={new Date().toISOString().split('T')[0]} required />
                  <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 text-[#9CA3AF]" size={18} />
                </div>
              ) : (
                <div className="p-4 bg-[#F9FAFB] rounded-xl flex items-center gap-3 border border-slate-100">
                  <Clock className="text-[#9CA3AF]" size={18} />
                  <span className="text-[11px] font-black text-[#9CA3AF] uppercase tracking-widest">Date will be recorded as today automatically.</span>
                </div>
              )}
            </div>
          </div>
          <button type="submit" disabled={submitting} className="btn-primary w-full h-16 text-[13px] font-black uppercase tracking-widest">{submitting ? <Loader2 className="animate-spin" /> : `Confirm ${stockModal.type}`}</button>
        </form>
      </Modal>

      <StockHistoryModal isOpen={!!historyItem} item={historyItem} endpoint="/general-supplies/transactions" onClose={() => setHistoryItem(null)} />

      <Modal isOpen={itemModal.open} onClose={() => setItemModal({ ...itemModal, open: false })} title={itemModal.mode === 'add' ? 'Register Item' : 'Modify Item'}>
        <form onSubmit={handleSaveItem} className="space-y-6">
          <InventoryBehaviorFields value={inventoryBehavior} onChange={setInventoryBehavior} reorderLevel={itemForm.reorder_level} onReorderLevelChange={value => setItemForm(prev => ({ ...prev, reorder_level: value }))} disabled={itemForm.is_folder} />
          {!itemForm.is_folder && <InformationalKgField value={itemForm.kg_on_hand} onChange={e => setItemForm(prev => ({ ...prev, kg_on_hand: e.target.value }))} />}
          {itemModal.mode === 'add' && (
            <div className="flex gap-4 p-1 bg-gray-100 rounded-xl mb-4">
              <button type="button" onClick={() => setItemForm({...itemForm, is_folder: false})} className={`flex-1 py-2 text-xs font-bold rounded-lg ${!itemForm.is_folder ? 'bg-white shadow text-[#A0604E]' : 'text-gray-500'}`}>Single Item</button>
              <button type="button" onClick={() => setItemForm({...itemForm, is_folder: true})} className={`flex-1 py-2 text-xs font-bold rounded-lg ${itemForm.is_folder ? 'bg-white shadow text-[#A0604E]' : 'text-gray-500'}`}>Group / Folder</button>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Item Name</label>
            <input className="input-field" value={itemForm.name} onChange={e => setItemForm({...itemForm, name: e.target.value})} required placeholder="e.g. Cleaning Supplies" />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Category</label>
            <select className="input-field" value={itemForm.category} onChange={e => setItemForm({...itemForm, category: e.target.value})}>
              <option value="Cleaning & Hygiene">Cleaning & Hygiene</option>
              <option value="Office & Stationery">Office & Stationery</option>
              <option value="Pantry & Guest Supplies">Pantry & Guest Supplies</option>
              <option value="Maintenance & Safety">Maintenance & Safety</option>
              <option value="Other">Other</option>
            </select>
          </div>

          {itemForm.is_folder && (
              <div className="space-y-1.5 col-span-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Parent folder (optional)</label>
                <select className="input-field" value={itemForm.parent_id || ''} onChange={e => setItemForm(prev => ({ ...prev, parent_id: e.target.value ? parseInt(e.target.value, 10) : null }))}>
                  <option value="">Top level group</option>
                  {items.filter(folder => folder.is_folder && String(folder.id) !== String(itemModal.data?.id)).map(folder => (
                    <option key={folder.id} value={folder.id}>{folder.name}</option>
                  ))}
                </select>
              </div>
            )}
          {!itemForm.is_folder && (
            <>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Parent Folder (Optional)</label>
                <select
                  className="input-field"
                  value={itemForm.parent_id || ''}
                  onChange={e => setItemForm({...itemForm, parent_id: e.target.value ? parseInt(e.target.value) : null})}
                >
                  <option value="">No parent folder...</option>
                  {items.filter(i => i.is_folder && i.id !== itemModal.data?.id).map(f => (
                    <option key={f.id} value={f.id}>{f.name.toUpperCase()}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Classification (Optional)</label>
                <input className="input-field" value={itemForm.classification || ''} onChange={e => setItemForm({...itemForm, classification: e.target.value})} placeholder="e.g. Expiration Date, Supplier" />
              </div>
            </>
          )}

          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Notes / Description (Optional)</label>
            <input className="input-field" value={itemForm.notes || ''} onChange={e => setItemForm({...itemForm, notes: e.target.value})} placeholder="e.g. For general staff use" />
          </div>

          {!itemForm.is_folder && (
            <>
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Unit</label>
                  <input className="input-field" value={itemForm.unit} onChange={e => setItemForm({...itemForm, unit: e.target.value})} required placeholder="pcs, liters, boxes" />
                </div>
                {!itemForm.is_folder && inventoryBehavior.item_type !== 'tracked' && <PurchaseConversionFields
                  baseUnit={itemForm.base_unit || itemForm.unit}
                  purchaseUnit={itemForm.default_purchase_unit || itemForm.unit}
                  factor={itemForm.conversion_factor || '1'}
                  onChange={patch => setItemForm(current => ({ ...current, ...patch }))}
                />}
                {inventoryBehavior.item_type === 'stocked' && <InventoryQuantityFields
                  quantity={itemForm.quantity}
                  openedQuantityRemaining={itemForm.opened_quantity_remaining}
                  unit={itemForm.unit}
                  onQuantityChange={e => setItemForm({...itemForm, quantity: e.target.value})}
                  onOpenedQuantityChange={e => setItemForm({...itemForm, opened_quantity_remaining: e.target.value})}
                />}
                <StaffMemberInput value={staffMemberName} onChange={event => setStaffMemberName(event.target.value)} />


              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Unit Cost Price (KES) <span className="text-[9px] font-normal normal-case text-[#9CA3AF]">— optional</span></label>
                <input type="number" step="0.01" min="0" className="input-field" placeholder="0.00" value={itemForm.unit_price} onChange={e => setItemForm({...itemForm, unit_price: e.target.value})} />
              </div>
            </>
          )}
          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black">SAVE LIST</button>
        </form>
      </Modal>

      
      <Modal isOpen={isBulkMaintenanceModalOpen} onClose={() => setIsBulkMaintenanceModalOpen(false)} title={`Log Maintenance (${selectedItemIds.size} items)`}>
        <form onSubmit={handleBulkMaintenance} className="space-y-6 py-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest ml-1">Maintenance Description</label>
            <textarea className="input-field h-20 pt-4" value={bulkMaintenanceData.description} onChange={e => setBulkMaintenanceData({...bulkMaintenanceData, description: e.target.value})} required />
          </div>
          <div className="grid grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest ml-1">Status</label>
              <select className="input-field" value={bulkMaintenanceData.status} onChange={e => setBulkMaintenanceData({...bulkMaintenanceData, status: e.target.value})}>
                <option value="pending">Pending Repair</option>
                <option value="resolved">Already Resolved</option>
              </select>
            </div>
            {bulkMaintenanceData.status === 'resolved' && (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest ml-1">Resolution Date</label>
                <input type="date" className="input-field" value={bulkMaintenanceData.resolved_at} onChange={e => setBulkMaintenanceData({...bulkMaintenanceData, resolved_at: e.target.value})} max={new Date().toISOString().split('T')[0]} required />
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-[#A0604E] uppercase tracking-widest ml-1">Serviced By (Technician Name)</label>
            <input type="text" className="input-field border-[#A0604E]/30 focus:border-[#A0604E]" value={bulkMaintenanceData.technician_name} onChange={e => setBulkMaintenanceData({...bulkMaintenanceData, technician_name: e.target.value})} required={bulkMaintenanceData.status === 'resolved'} />
          </div>
          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black">Save Maintenance Log</button>
        </form>
      </Modal>

      <DeleteConfirmModal isOpen={deleteModal.open} onClose={() => setDeleteModal({ open: false, data: null })} onConfirm={handleDelete} loading={submitting} title="Remove Supply" />
    </div>
  );
}
