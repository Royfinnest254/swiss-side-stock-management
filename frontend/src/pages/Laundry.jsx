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
import { WashingMachine, Plus, Search, Loader2, Package, ArrowUpRight, ArrowDownLeft, Trash2, Clock, History, CheckCircle2, AlertCircle, Wrench, Calendar, Filter, Folder } from 'lucide-react';

export default function Laundry() {
  const [activeTab, setActiveTab] = useState('list'); 
  const [items, setItems] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [maintenance, setMaintenance] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [inventoryView, setInventoryView] = useState('browse');
  const [filterClassification, setFilterClassification] = useState('all');

  // Date filters for History
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [itemModal, setItemModal] = useState({ open: false, mode: 'add', data: null });
  const [inventoryBehavior, setInventoryBehavior] = useState({ item_type: 'stocked', auto_reorder_enabled: false, reorder_target: '' });
  const [isBulkMaintenanceModalOpen, setIsBulkMaintenanceModalOpen] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState(new Set());
  const [bulkMaintenanceData, setBulkMaintenanceData] = useState({ description: '', technician_name: '', status: 'pending', resolved_at: new Date().toISOString().split('T')[0] });

  const [stockModal, setStockModal] = useState({ open: false, type: 'restock', data: null });
  const [historyItem, setHistoryItem] = useState(null);
  const [staffMemberName, setStaffMemberName] = useState(getDefaultStaffMemberName);
  const [deleteModal, setDeleteModal] = useState({ open: false, data: null });

  const [itemForm, setItemForm] = useState({ 
    name: '', 
    type: 'Products & Supplies',
    quantity: 0, 
    unit: 'pcs', 
    reorder_level: 5, 
    notes: '',
    is_folder: false,
    parent_id: null,
    classification: '',
    unit_price: '', kg_on_hand: '', base_unit: '', default_purchase_unit: '', conversion_factor: '1'
  });
  const [stockQty, setStockQty] = useState('');
  const [stockDate, setStockDate] = useState(new Date().toISOString().split('T')[0]);
  const [customDateEnabled, setCustomDateEnabled] = useState(false);
  const [restockUnitPrice, setRestockUnitPrice] = useState('');
  
  // Maintenance states matching Gym / Spa / Kitchen
  const [maintForm, setMaintForm] = useState({ description: '' });
  const [maintSearch, setMaintSearch] = useState('');
  const [selectedMaintItemIds, setSelectedMaintItemIds] = useState(new Set());
  const [resolveModal, setResolveModal] = useState({ open: false, data: null });
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [technicianName, setTechnicianName] = useState('');
  const [resolvedAt, setResolvedAt] = useState(new Date().toISOString().split('T')[0]);

  useEffect(() => { 
    fetchData(); 
  }, [activeTab]);

  useEffect(() => {
    if (!itemModal.open) return;
    const item = itemModal.data || {};
    setInventoryBehavior({ item_type: item.item_type || 'stocked', auto_reorder_enabled: Number(item.auto_reorder_enabled) === 1, reorder_target: item.reorder_target ?? '' });
  }, [itemModal.open, itemModal.data]);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'list') {
        const data = await api.get('/laundry/items');
        setItems(data.results || data);
      } else if (activeTab === 'history') {
        let endpoint = '/laundry/transactions';
        const params = [];
        if (fromDate) params.push(`from_date=${fromDate}`);
        if (toDate) params.push(`to_date=${toDate}`);
        if (params.length) endpoint += `?${params.join('&')}`;
        const data = await api.get(endpoint);
        setTransactions(data.results || data);
      } else if (activeTab === 'maintenance') {
        // Fetch from global needs endpoint filtered by department = Laundry and type = Maintenance
        const data = await api.get('/needs');
        const list = data.results || data;
        setMaintenance(list.filter(n => n.department === 'Laundry' && n.request_type === 'Maintenance'));
        // Refresh items for dropdown
        const itemsData = await api.get('/laundry/items');
        setItems(itemsData.results || itemsData);
      }
    } catch (err) { 
      toast.error('Failed to update laundry records'); 
    } finally { 
      setLoading(false); 
    }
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
      await api.post('/laundry/maintenance/bulk', {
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
      reorder_level: itemForm.is_folder || inventoryBehavior.item_type !== 'stocked' ? 0 : (itemForm.type === 'Products & Supplies' ? itemForm.reorder_level : 0),
      notes: itemForm.notes,
      category: itemForm.type,
      is_folder: itemForm.is_folder ? 1 : 0,
      parent_id: itemForm.parent_id || null,
      classification: itemForm.is_folder ? null : (itemForm.classification || null),
      unit_price: itemForm.is_folder ? null : (itemForm.unit_price !== '' ? parseFloat(itemForm.unit_price) : null), kg_on_hand: itemForm.is_folder ? null : itemForm.kg_on_hand, base_unit: itemForm.is_folder ? null : (itemForm.base_unit || itemForm.unit), default_purchase_unit: itemForm.is_folder ? null : (itemForm.default_purchase_unit || itemForm.unit), conversion_factor: itemForm.is_folder ? 1 : Number(itemForm.conversion_factor || 1)
    };

    try {
      if (itemModal.mode === 'add') {
        const response = await api.post('/laundry/items', payload);
        const savedItemId = response.id || response.insertId;
        if (!itemForm.is_folder && savedItemId) await api.put(`/reports/inventory-settings/laundry_items/${savedItemId}`, { ...inventoryBehavior, reorder_level: payload.reorder_level });
        const newItem = { ...payload, id: response.id || response.insertId, is_active: 1 };
        setItems(prev => [newItem, ...prev]);
        toast.success('Item added to records');
      } else {
        await api.put(`/laundry/items/${itemModal.data.id}`, payload);
        if (!itemForm.is_folder) await api.put(`/reports/inventory-settings/laundry_items/${itemModal.data.id}`, { ...inventoryBehavior, reorder_level: payload.reorder_level });
        setItems(prev => prev.map(item => 
          item.id === itemModal.data.id ? { ...item, ...payload } : item
        ));
        toast.success('Item records updated');
      }
      setItemModal({ open: false, mode: 'add', data: null });
      fetchData();
    } catch (err) { 
      toast.error('Failed to save item'); 
    } finally { 
      setSubmitting(false); 
    }
  };

  const handleStockUpdate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    const isRestock = stockModal.type === 'restock';
    const endpoint = isRestock ? '/laundry/restock' : '/laundry/withdraw';
    try {
      const response = await api.post(endpoint, { 
        item_id: stockModal.data.id, 
        quantity: parseFloat(stockQty),
        staff_member_name: staffMemberName.trim(),
        transaction_date: customDateEnabled ? stockDate : undefined,
        unit_price_paid: isRestock && restockUnitPrice !== '' ? parseFloat(restockUnitPrice) : undefined
      });
      
      if (response.item) {
        setItems(prev => prev.map(item =>
          item.id === response.item.id ? { ...item, ...response.item } : item
        ));
      } else {
        fetchData();
      }

      toast.success('Stock level modified');
      setStockModal({ open: false, type: 'restock', data: null });
      setStockQty('');
      setStockDate(new Date().toISOString().split('T')[0]);
      setCustomDateEnabled(false);
      setRestockUnitPrice('');
    } catch (err) { 
      toast.error(err.response?.data?.error || 'Update failed'); 
    } finally { 
      setSubmitting(false); 
    }
  };

  const handleMaintSubmit = async (e) => {
    e.preventDefault();
    if (selectedMaintItemIds.size === 0) return toast.error('Please select at least one item');
    setSubmitting(true);
    try {
      const selectedItems = items.filter(i => selectedMaintItemIds.has(i.id));
      await Promise.all(selectedItems.map(item => 
        api.post('/needs', {
          request_type: 'Maintenance',
          item: item.name,
          department: 'Laundry',
          urgency: 'Medium',
          notes: maintForm.description,
          estimated_price: 0
        })
      ));
      toast.success('Maintenance ticket logged successfully');
      setMaintForm({ description: '' });
      setSelectedMaintItemIds(new Set());
      setMaintSearch('');
      fetchData();
    } catch (err) { 
      toast.error('Failed to log maintenance'); 
    } finally { 
      setSubmitting(false); 
    }
  };

  const handleResolveMaintenance = async (e) => {
    e.preventDefault();
    if (!resolveModal.data) return;
    setSubmitting(true);
    try {
      await api.patch(`/needs/${resolveModal.data.id}/resolve`, {
        resolution_notes: resolutionNotes,
        technician_name: technicianName,
        resolved_at: resolvedAt
      });
      toast.success('Maintenance ticket marked as resolved');
      setResolveModal({ open: false, data: null });
      setResolutionNotes('');
      setTechnicianName('');
      setResolvedAt(new Date().toISOString().split('T')[0]);
      fetchData();
    } catch (err) { 
      toast.error('Resolution failed'); 
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismissMaintenance = async (id) => {
    if (!window.confirm('Are you sure you want to dismiss this maintenance ticket?')) return;
    setSubmitting(true);
    try {
      await api.patch(`/needs/${id}/status`, { status: 'dismissed' });
      toast.success('Maintenance ticket dismissed');
      fetchData();
    } catch (err) {
      toast.error('Failed to dismiss ticket');
    } finally {
      setSubmitting(false);
    }
  };

  const maintFilteredItems = items.filter(i => 
    !i.is_folder && 
    i.name.toLowerCase().includes(maintSearch.toLowerCase())
  );

  const handleDelete = async () => {
    const folderToDelete = deleteModal.data;
    if (folderToDelete?.is_folder && items.some(item => item.parent_id != null && String(item.parent_id) === String(folderToDelete.id))) {
      toast.error('Move items out of a folder before deleting it.');
      return;
    }
    setSubmitting(true);
    try {
      await api.delete(`/laundry/items/${deleteModal.data.id}`);
      toast.success('Item removed from records');
      setDeleteModal({ open: false, data: null });
      setItems(prev => prev.filter(i => i.id !== deleteModal.data.id));
    } catch (err) { 
      toast.error(err.response?.data?.error || 'Deletion failed');
    } finally { 
      setSubmitting(false); 
    }
  };

  const getStatus = (item) => {
    if (item.quantity <= 0) return 'out';
    if (item.status === 'repair_needed' || item.status === 'broken') return 'broken';
    if (Number(item.auto_reorder_enabled) === 1 && item.reorder_level > 0 && item.quantity < item.reorder_level) return 'low';
    return 'available';
  };

  const filtered = items.filter(i => {
    const matchesSearch = i.name.toLowerCase().includes(search.toLowerCase());
    const cat = (i.category || i.type || 'Products & Supplies').toLowerCase();
    if (filterClassification === 'equipment') return matchesSearch && (cat.includes('equipment') || i.is_folder);
    if (filterClassification === 'product') return matchesSearch && (!cat.includes('equipment') || i.is_folder);
    return matchesSearch;
  });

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
    setItemForm({ name: '', type: 'Products & Supplies', quantity: 0, unit: 'pcs', reorder_level: 5, notes: '', is_folder: false, parent_id: (folderNavigation.currentFolder?.id || null), classification: '', unit_price: '', kg_on_hand: '', base_unit: '', default_purchase_unit: '', conversion_factor: '1' });
    setItemModal({ open: true, mode: 'add', data: null });
  };
  const openNewFolderModal = () => {
    openNewItemModal();
    setItemForm(prev => ({ ...prev, is_folder: true, unit: 'folder', quantity: 0, reorder_level: 0, parent_id: folderNavigation.currentFolder?.id || null }));
  };

  if (loading && !items.length && !maintenance.length && !transactions.length) return (
    <div className="h-[60vh] flex items-center justify-center"><Loader2 className="animate-spin text-[#A0604E]" size={32} /></div>
  );

  return (
    <div className="space-y-10 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-[#F3F4F6]">
        <div>
          <span className="text-[10px] font-black uppercase tracking-[0.4em] text-[#A0604E] block mb-2">Department</span>
          <h1 className="text-3xl font-black text-[#1A1A1A] tracking-tight uppercase">Laundry</h1>
          <div className="flex gap-6 mt-8 overflow-x-auto scrollbar-hide pb-1">
            {[
              { id: 'list', label: 'Items List' }, 
              { id: 'maintenance', label: 'Maintenance Log' },
              { id: 'history', label: 'History' }
            ].map(tab => (
              <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`text-[11px] font-black pb-3 border-b-2 transition-all uppercase tracking-[0.2em] whitespace-nowrap ${activeTab === tab.id ? 'border-[#A0604E] text-[#A0604E]' : 'border-transparent text-[#9CA3AF]'}`}>{tab.label}</button>
            ))}
          </div>
        </div>
        {activeTab === 'list' && (
          <button onClick={openNewItemModal} className="btn-primary h-12 px-8 shadow-premium"><Plus size={18} /> {folderNavigation.currentFolder ? 'ADD TO FOLDER' : 'REGISTER ITEM'}</button>
        )}
      </div>

      {activeTab === 'list' ? (
        <div className="space-y-6">
          <InventoryDashboard
            items={items}
            view={inventoryView}
            currentFolder={folderNavigation.currentFolder}
            onChangeView={(view) => { setInventoryView(view); if (view !== 'all') setSearch(''); folderNavigation.navigateToFolder(-1); }}
            onOpenFolder={folderNavigation.openFolder}
            onCreateFolder={openNewFolderModal}
          />
          <div className="flex flex-col md:flex-row gap-4 items-start md:items-center justify-between">
            <div className="flex items-center gap-3 bg-white border border-[#F3F4F6] rounded-2xl px-6 py-1 w-full max-w-md shadow-sm">
              <Search className="text-[#9CA3AF]" size={18} />
              <input className="bg-transparent border-none focus:ring-0 w-full h-11 text-[14px] placeholder:text-[#9CA3AF]" placeholder="Search items..." value={search} onChange={(e) => { setSearch(e.target.value); setInventoryView('all'); folderNavigation.navigateToFolder(-1); }} />
            </div>

            <div className="flex items-center gap-1 bg-[#F9FAFB] rounded-xl p-1 w-fit border border-[#F3F4F6] shrink-0">
              {[
                { id: 'all', label: 'All' },
                { id: 'equipment', label: 'Equipment' },
                { id: 'product', label: 'Products & Supplies' }
              ].map(opt => (
                <button
                  key={opt.id}
                  onClick={() => setFilterClassification(opt.id)}
                  type="button"
                  className={`text-[10px] font-black uppercase tracking-widest px-4 h-9 rounded-lg transition-all ${
                    filterClassification === opt.id 
                      ? 'bg-[#A0604E] text-white shadow-sm' 
                      : 'text-[#9CA3AF] hover:text-[#1A1A1A]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {!(inventoryView === 'browse' && !folderNavigation.currentFolder) && (
            <FolderBreadcrumb breadcrumbs={folderNavigation.breadcrumbs} navigateToFolder={folderNavigation.navigateToFolder} itemCount={visibleItems.length} search={search} currentFolder={folderNavigation.currentFolder} onAddItem={openNewItemModal} />
          )}
          <div className={inventoryView === 'browse' && !folderNavigation.currentFolder ? 'hidden' : 'system-card p-0 overflow-hidden shadow-sm'}>
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-left">
                <thead>
                  <tr>
                    
                    <th className="px-6 py-4">Item</th>
                    <th className="px-6 py-4">Stock</th>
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
                              {item.is_folder ? <Folder size={20} /> : <WashingMachine size={20} />}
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
                                {item.classification ? `Class: ${item.classification}  •  ` : ''}
                                {item.notes || 'No notes'}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          {item.is_folder ? (
                            <span className="px-3 py-1 rounded-lg bg-[#EAE3F0] text-[#692994] text-[9px] font-black uppercase tracking-[0.15em]">FOLDER</span>
                          ) : (
                            <>
                              <div className="flex items-baseline gap-1.5">
                                <span className="text-lg font-black text-[#1A1A1A] tracking-tighter">{item.quantity}</span>
                                <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">{item.unit || 'pcs'}</span>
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
                            <span className="text-[9px] font-black text-[#9CA3AF] uppercase tracking-widest">N/A</span>
                          ) : (
                            (() => {
                              const status = getStatus(item);
                              if (status === 'out') return <span className="px-3 py-1 rounded-lg bg-[#FCEBEB] text-[#A32D2D] text-[9px] font-black uppercase tracking-[0.15em]">Critical: Out</span>;
                              if (status === 'broken') return <span className="px-3 py-1 rounded-lg bg-[#FCEBEB] text-[#A32D2D] text-[9px] font-black uppercase tracking-[0.15em]">Repair Needed</span>;
                              if (status === 'low') return <span className="px-3 py-1 rounded-lg bg-[#FAEEDA] text-[#854F0B] text-[9px] font-black uppercase tracking-[0.15em]">Low Stock Alert</span>;
                              return <span className="px-3 py-1 rounded-lg bg-[#EAF3DE] text-[#3B6D11] text-[9px] font-black uppercase tracking-[0.15em]">Available</span>;
                            })()
                          )}
                        </td>
                        <td className="text-right px-6 py-4">
                          <div className="flex justify-end gap-2">
                            {item.is_folder ? (
                              <button 
                                title="Add Item inside Folder" 
                                onClick={() => {
                                  setItemForm({
                                    name: '',
                                    type: item.category || 'Products & Supplies',
                                    quantity: 0,
                                    unit: 'pcs',
                                    reorder_level: 5,
                                    notes: '',
                                    is_folder: false,
                                    parent_id: item.id,
                                    classification: '',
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
                            {!item.is_folder&&<InventoryLocationAction item={item} sourceTable="laundry_items" />}
                            <button title="Edit Item" onClick={() => {
                              setItemForm({ 
                                name: item.name, 
                                type: item.category ? (item.category.toLowerCase().includes('equip') ? 'Equipment' : 'Products & Supplies') : 'Products & Supplies',
                                quantity: item.quantity, 
                                unit: item.unit || 'pcs', 
                                reorder_level: item.reorder_level ?? 5, 
                                status: item.status || 'good', 
                                notes: item.notes || '',
                                is_folder: !!item.is_folder,
                                parent_id: item.parent_id || null,
                                classification: item.classification || '',
                                unit_price: item.unit_price != null ? item.unit_price : '', kg_on_hand: item.kg_on_hand ?? '', base_unit: item.base_unit || item.unit || '', default_purchase_unit: item.default_purchase_unit || item.unit || '', conversion_factor: item.conversion_factor ?? 1
                              });
                              setStaffMemberName(getDefaultStaffMemberName());
                              setItemModal({ open: true, mode: 'edit', data: item });
                            }} className="w-8 h-8 flex items-center justify-center bg-gray-100 text-[#6B7280] rounded-full hover:scale-110 transition-transform"><Wrench size={16} /></button>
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
        </div>
      ) : activeTab === 'history' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-4 bg-white border border-[#F3F4F6] rounded-[24px] p-4 shadow-sm">
            <div className="flex items-center gap-2">
              <Calendar size={16} className="text-[#9CA3AF]" />
              <input type="date" className="bg-transparent border-none text-xs text-[#4B5563] focus:ring-0" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <span className="text-[#9CA3AF] text-xs">to</span>
            <div className="flex items-center gap-2">
              <Calendar size={16} className="text-[#9CA3AF]" />
              <input type="date" className="bg-transparent border-none text-xs text-[#4B5563] focus:ring-0" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            <button onClick={fetchData} className="ml-auto flex items-center gap-2 bg-[#1A1A1A] hover:bg-[#333] text-white text-[10px] font-black uppercase tracking-widest px-4 py-2 rounded-xl transition-colors"><Filter size={12} /> Filter Records</button>
          </div>

          <div className="system-card p-0 overflow-hidden shadow-sm">
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th className="px-6 py-4">Date</th>
                    <th className="px-6 py-4">Action</th>
                    <th className="px-6 py-4">Item</th>
                    <th className="px-6 py-4">Quantity</th>
                    <th className="px-6 py-4">Reason/Notes</th>
                    <th className="px-6 py-4">Logged By</th>
                    <th className="px-6 py-4">Serviced By</th>
                    <th className="px-6 py-4">Resolved At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {transactions.map(t => (
                    <tr key={t.id} className="hover:bg-[#F9FAFB] transition-colors text-xs">
                      <td className="px-6 py-4 font-bold text-[#1A1A1A]">{new Date(t.transaction_date || t.created_at).toLocaleDateString()}</td>
                      <td className="px-6 py-4">
                        <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest ${t.action === 'restock' || t.action === 'added' ? 'bg-[#EAF3DE] text-[#3B6D11]' : 'bg-[#FAEEDA] text-[#854F0B]'}`}>{t.action}</span>
                      </td>
                      <td className="px-6 py-4 font-bold uppercase">{t.item_name}</td>
                      <td className="px-6 py-4 font-black">{t.quantity} {t.unit || ''}</td>
                      <td className="px-6 py-4 text-[#6B7280]">{t.reason || t.notes || '—'}</td>
                      <td className="px-6 py-4 font-medium text-[#4B5563]">{t.action_by_name || 'System'}</td>
                    </tr>
                  ))}
                  {transactions.length === 0 && (
                    <tr>
                      <td colSpan="6" className="text-center py-8 text-[#9CA3AF] uppercase text-[10px] font-black tracking-widest">No recent stock changes found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-1 bg-white border border-[#F3F4F6] rounded-[32px] p-8 h-fit shadow-sm">
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#A0604E] block mb-2">Request</span>
            <h2 className="text-xl font-black text-[#1A1A1A] uppercase tracking-tight mb-6">Log Maintenance</h2>
            <form onSubmit={handleMaintSubmit} className="space-y-6">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Target Item(s)</label>
                <input 
                  type="text" 
                  className="input-field h-11 text-xs px-4 bg-gray-50 border-gray-100" 
                  placeholder="Search items..." 
                  value={maintSearch} 
                  onChange={e => setMaintSearch(e.target.value)} 
                />
                <div className="max-h-48 overflow-y-auto border border-[#E5E7EB] rounded-2xl p-4 space-y-2 mt-2 bg-gray-50/50">
                  {maintFilteredItems.map(i => {
                    const isChecked = selectedMaintItemIds.has(i.id);
                    return (
                      <label key={i.id} className="flex items-center gap-3 cursor-pointer p-1.5 rounded-xl hover:bg-white transition-colors select-none">
                        <input 
                          type="checkbox" 
                          className="w-4 h-4 rounded border-gray-300 text-[#A0604E] focus:ring-[#A0604E] transition-all"
                          checked={isChecked}
                          onChange={() => {
                            const newSet = new Set(selectedMaintItemIds);
                            if (isChecked) {
                              newSet.delete(i.id);
                            } else {
                              newSet.add(i.id);
                            }
                            setSelectedMaintItemIds(newSet);
                          }}
                        />
                        <div className="text-[11px] font-black text-[#1A1A1A] uppercase tracking-tight">{i.name}</div>
                      </label>
                    );
                  })}
                  {maintFilteredItems.length === 0 && (
                    <div className="text-center text-[10px] font-black text-[#9CA3AF] uppercase py-6">No items match search</div>
                  )}
                </div>
                {selectedMaintItemIds.size > 0 && (
                  <div className="flex justify-between items-center text-[9px] font-black text-[#A0604E] uppercase tracking-widest mt-2 px-1">
                    <span>{selectedMaintItemIds.size} item(s) selected</span>
                    <button 
                      type="button" 
                      onClick={() => setSelectedMaintItemIds(new Set())} 
                      className="hover:underline text-xs"
                    >
                      Clear Selection
                    </button>
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Description of Issue</label>
                <textarea className="input-field min-h-[120px] py-4" value={maintForm.description} onChange={e => setMaintForm({ ...maintForm, description: e.target.value })} required placeholder="Describe what is broken or needs repair..." />
              </div>
              <button type="submit" disabled={submitting || selectedMaintItemIds.size === 0} className="btn-primary w-full h-14 uppercase tracking-widest font-black disabled:opacity-50">LOG ISSUE</button>
            </form>
          </div>

          <div className="lg:col-span-2 space-y-4">
            <h2 className="text-lg font-black text-[#1A1A1A] uppercase tracking-tight">Active Maintenance Logs</h2>
            <div className="system-card p-0 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr>
                      <th className="px-6 py-4">Item</th>
                      <th className="px-6 py-4">Issue</th>
                      <th className="hidden md:table-cell px-6 py-4">Logged By</th>
                      <th className="hidden md:table-cell px-6 py-4">Days Open</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="text-right px-6 py-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {maintenance.map(m => (
                      <tr key={m.id} className="hover:bg-[#F9FAFB] transition-colors">
                        <td className="px-6 py-4">
                          <span className="font-bold text-[#1A1A1A] uppercase tracking-tight text-sm">{m.item}</span>
                        </td>
                        <td className="px-6 py-4 max-w-[200px]">
                          <span className="text-[13px] text-[#6B7280] line-clamp-2">{m.notes}</span>
                          {m.status === 'fulfilled' && m.resolution_notes && (
                            <div className="text-[11px] text-[#15803D] mt-1 font-medium bg-[#F0FDF4] px-2 py-0.5 rounded-lg w-fit">Notes: {m.resolution_notes}</div>
                          )}
                        </td>
                        <td className="hidden md:table-cell px-6 py-4">
                          <span className="text-[11px] font-bold text-[#9CA3AF] uppercase tracking-widest block">{m.logged_by_name || m.requestor || 'Staff'}</span>
                          {m.status === 'fulfilled' && m.technician_name && (
                            <span className="text-[10px] font-black text-[#A0604E] uppercase tracking-widest block mt-0.5">By: {m.technician_name}</span>
                          )}
                        </td>
                        <td className="hidden md:table-cell px-6 py-4">
                          {m.status === 'fulfilled' ? (
                            <span className="text-xs text-[#9CA3AF]">{m.resolved_at ? new Date(m.resolved_at).toLocaleDateString() : 'Resolved'}</span>
                          ) : (
                            <span className="font-black text-[#1A1A1A]">{Math.floor((Date.now() - new Date(m.created_at)) / 86400000)}d</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          {m.status === 'fulfilled' ? (
                            <span className="px-3 py-1 rounded-lg bg-[#EAF3DE] text-[#3B6D11] text-[9px] font-black uppercase tracking-[0.2em]">resolved</span>
                          ) : m.status === 'dismissed' ? (
                            <span className="px-3 py-1 rounded-lg bg-red-50 text-[#A32D2D] text-[9px] font-black uppercase tracking-[0.2em]">dismissed</span>
                          ) : (
                            <span className="px-3 py-1 rounded-lg bg-[#FAEEDA] text-[#854F0B] text-[9px] font-black uppercase tracking-[0.2em]">pending</span>
                          )}
                        </td>
                        <td className="text-right px-6 py-4">
                          {m.status === 'pending' && (
                            <div className="flex justify-end gap-3 items-center">
                              <button onClick={() => { 
                                setResolveModal({ open: true, data: m }); 
                                setResolutionNotes(''); 
                                setTechnicianName(''); 
                                setResolvedAt(new Date().toISOString().split('T')[0]); 
                              }} className="text-[10px] font-black text-[#A0604E] uppercase tracking-widest hover:underline whitespace-nowrap">
                                Mark Resolved
                              </button>
                              <button onClick={() => handleDismissMaintenance(m.id)} className="text-[10px] font-black text-[#A32D2D] uppercase tracking-widest hover:underline whitespace-nowrap">
                                Dismiss
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {maintenance.length === 0 && (
                      <tr><td colSpan={6} className="text-center py-10 text-[#9CA3AF] uppercase text-[10px] font-black tracking-widest">No maintenance logged.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      
      {/* MODALS */}
      <Modal isOpen={stockModal.open} onClose={() => { setStockModal({ open: false, type: 'restock', data: null }); setCustomDateEnabled(false); setRestockUnitPrice(''); }} title={`${stockModal.type === 'restock' ? 'Restock' : 'Withdraw'} - ${stockModal.data?.name}`}>
        <form onSubmit={handleStockUpdate} className="space-y-6 py-4">
          <div className="text-center mb-8">
            <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest block mb-2">Current Balance</span>
            <div className="text-4xl font-black text-[#1A1A1A] tracking-tighter">{stockModal.data?.quantity} <span className="text-lg opacity-40">{stockModal.data?.unit || 'pcs'}</span></div>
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

          <button type="submit" disabled={submitting} className="btn-primary w-full h-16 text-[13px] font-black uppercase tracking-widest">
            {submitting ? <Loader2 className="animate-spin" /> : `Confirm ${stockModal.type}`}
          </button>
        </form>
      </Modal>

      <StockHistoryModal isOpen={!!historyItem} item={historyItem} endpoint="/laundry/transactions" onClose={() => setHistoryItem(null)} />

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
            <input className="input-field" value={itemForm.name} onChange={e => setItemForm({...itemForm, name: e.target.value})} required placeholder="e.g. Ironing Board" />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Category</label>
            <select className="input-field" value={itemForm.type} onChange={e => setItemForm({...itemForm, type: e.target.value})}>
              <option value="Products & Supplies">Products & Supplies</option>
              <option value="Equipment">Equipment</option>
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

              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Unit</label>
                  <input className="input-field" value={itemForm.unit} onChange={e => setItemForm({...itemForm, unit: e.target.value})} required placeholder="pcs, liters, kg" />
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

          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black">Confirm</button>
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

      {/* Resolve Maintenance Modal */}
      <Modal isOpen={resolveModal.open} onClose={() => setResolveModal({ open: false, data: null })} title="Resolve Maintenance Issue">
        <form onSubmit={handleResolveMaintenance} className="space-y-6">
          <div className="space-y-1 bg-[#F9FAFB] p-5 rounded-2xl border border-[#F3F4F6]">
            <span className="text-[9px] font-black uppercase tracking-[0.2em] text-[#9CA3AF]">Equipment Item</span>
            <div className="font-bold text-[#1A1A1A] uppercase tracking-tight">{resolveModal.data?.item}</div>
            <p className="text-xs text-slate-500 mt-1">{resolveModal.data?.notes}</p>
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Serviced By (Technician / Company)</label>
            <input 
              type="text" 
              className="input-field h-12" 
              value={technicianName} 
              onChange={e => setTechnicianName(e.target.value)} 
              required 
              placeholder="e.g. John Doe, Technical Services Ltd." 
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Resolution Date</label>
            <input 
              type="date" 
              className="input-field h-12" 
              value={resolvedAt} 
              onChange={e => setResolvedAt(e.target.value)} 
              required 
              max={new Date().toISOString().split('T')[0]} 
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Resolution Summary / Notes</label>
            <textarea 
              className="input-field min-h-[100px] py-4" 
              value={resolutionNotes} 
              onChange={e => setResolutionNotes(e.target.value)} 
              required 
              placeholder="Describe what was done to fix this issue (e.g. replaced parts, tightened screws, refilled fluids)..." 
              autoFocus
            />
          </div>
          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black flex items-center justify-center gap-2">
            {submitting ? <Loader2 className="animate-spin" size={18} /> : 'Complete Repair Log'}
          </button>
        </form>
      </Modal>

      <DeleteConfirmModal isOpen={deleteModal.open} onClose={() => setDeleteModal({ open: false, data: null })} onConfirm={handleDelete} loading={submitting} title="Remove Item" />
    </div>
  );
}
