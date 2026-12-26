import { useState, useEffect } from 'react';
import api from '../lib/api';
import toast from 'react-hot-toast';
import Modal from '../components/Modal';
import InventoryQuantityFields from '../components/InventoryQuantityFields';
import PurchaseConversionFields from '../components/PurchaseConversionFields';
import InformationalKgField from '../components/InformationalKgField';
import StaffMemberInput, { getDefaultStaffMemberName } from '../components/StaffMemberInput';
import StockHistoryModal from '../components/StockHistoryModal';
import DeleteConfirmModal from '../components/DeleteConfirmModal';
import InventoryLocationAction from '../components/InventoryLocationAction';
import FolderBreadcrumb from '../components/FolderBreadcrumb';
import { useFolderNavigation } from '../hooks/useFolderNavigation';
import { CookingPot, Plus, Search, Loader2, Package, ArrowUpRight, ArrowDownLeft, Trash2, Clock, History, CheckCircle2, AlertCircle, Edit2, Wrench, Calendar, Filter, Folder } from 'lucide-react';

export default function Kitchen() {
  const [activeTab, setActiveTab] = useState('list');
  const [items, setItems] = useState([]);
  const [recentItemIds, setRecentItemIds] = useState(new Set());
  const [transactions, setTransactions] = useState([]);
  const [maintenance, setMaintenance] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [inventoryView, setInventoryView] = useState('browse');
  const [selectedStorageArea, setSelectedStorageArea] = useState('');

  // Date filters for History Tab
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [itemModal, setItemModal] = useState({ open: false, mode: 'add', data: null });
  const [stockModal, setStockModal] = useState({ open: false, type: 'restock', data: null });
  const [historyItem, setHistoryItem] = useState(null);
  const [staffMemberName, setStaffMemberName] = useState(getDefaultStaffMemberName);
  const [deleteModal, setDeleteModal] = useState({ open: false, data: null });
  const [resolveModal, setResolveModal] = useState({ open: false, data: null });

  const [itemForm, setItemForm] = useState({
    name: '',
    quantity: 0,
    unit: 'pcs',
    reorder_level: 5,
    category: 'Consumables',
    notes: '',
    is_folder: false,
    parent_id: null,
    classification: '',
    storage_area: '',
    unit_price: '', kg_on_hand: '', base_unit: '', default_purchase_unit: '', conversion_factor: '1'
  });
  const [stockQty, setStockQty] = useState('');
  const [stockDate, setStockDate] = useState(new Date().toISOString().split('T')[0]);
  const [customDateEnabled, setCustomDateEnabled] = useState(false);
  const [restockUnitPrice, setRestockUnitPrice] = useState('');

  const [maintForm, setMaintForm] = useState({ description: '' });
  const [maintSearch, setMaintSearch] = useState('');
  const [selectedMaintItemIds, setSelectedMaintItemIds] = useState(new Set());

  const [resolutionNotes, setResolutionNotes] = useState('');
  const [technicianName, setTechnicianName] = useState('');
  const [resolvedAt, setResolvedAt] = useState(new Date().toISOString().split('T')[0]);

  useEffect(() => {
    fetchData();
  }, [activeTab]);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'list') {
        const [data, activity] = await Promise.all([
          api.get('/kitchen/items'),
          api.get('/kitchen/transactions').catch(() => [])
        ]);
        setItems(data.results || data);
        const activityRows = activity.results || activity;
        const recentSince = new Date();
        recentSince.setDate(recentSince.getDate() - 30);
        setRecentItemIds(new Set(activityRows
          .filter(entry => {
            const changedAt = new Date(entry.created_at || entry.transaction_date);
            return !Number.isNaN(changedAt.getTime()) && changedAt >= recentSince;
          })
          .map(entry => String(entry.item_id))));
      } else if (activeTab === 'history') {
        let endpoint = '/kitchen/transactions';
        const params = [];
        if (fromDate) params.push(`from_date=${fromDate}`);
        if (toDate) params.push(`to_date=${toDate}`);
        if (params.length) endpoint += `?${params.join('&')}`;
        const data = await api.get(endpoint);
        setTransactions(data.results || data);
      } else if (activeTab === 'maintenance') {
        const data = await api.get('/kitchen/maintenance');
        setMaintenance(data.results || data);
        // Refresh items as well to populate the dropdown in maintenance logger
        const listData = await api.get('/kitchen/items');
        setItems(listData.results || listData);
      }
    } catch (err) {
      toast.error('Failed to update kitchen records');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    const payload = {
      name: itemForm.name,
      staff_member_name: staffMemberName.trim(),
      item_type: 'stocked',
      quantity: itemForm.is_folder ? 0 : itemForm.quantity,
      opened_quantity_remaining: itemForm.is_folder || itemForm.opened_quantity_remaining === '' || itemForm.opened_quantity_remaining == null ? null : Number(itemForm.opened_quantity_remaining),
      unit: itemForm.is_folder ? 'folder' : itemForm.unit,
      reorder_level: itemForm.is_folder ? 0 : itemForm.reorder_level,
      category: itemForm.category || 'Consumables',
      notes: itemForm.notes,
      is_folder: itemForm.is_folder ? 1 : 0,
      parent_id: itemForm.parent_id || null,
      classification: itemForm.is_folder ? null : (itemForm.classification || null),
      storage_area: itemForm.is_folder ? null : (itemForm.storage_area || '').trim() || null,
      unit_price: itemForm.is_folder ? null : (itemForm.unit_price !== '' ? parseFloat(itemForm.unit_price) : null), kg_on_hand: itemForm.is_folder ? null : itemForm.kg_on_hand, base_unit: itemForm.is_folder ? null : (itemForm.base_unit || itemForm.unit), default_purchase_unit: itemForm.is_folder ? null : (itemForm.default_purchase_unit || itemForm.unit), conversion_factor: itemForm.is_folder ? 1 : Number(itemForm.conversion_factor || 1)
    };
    try {
      let savedItemId = itemModal.data?.id;
      if (itemModal.mode === 'add') {
        const response = await api.post('/kitchen/items', payload);
        savedItemId = response.id || response.insertId;
        toast.success(itemForm.is_folder ? 'Group added to Kitchen' : 'Item added to Kitchen');
      } else {
        await api.put(`/kitchen/items/${itemModal.data.id}`, payload);
        toast.success(itemForm.is_folder ? 'Group updated' : 'Item updated');
      }
      if (!itemForm.is_folder && savedItemId) await api.put(`/reports/inventory-settings/kitchen_items/${savedItemId}`, { item_type: 'stocked', auto_reorder_enabled: false, reorder_level: payload.reorder_level });
      if (itemForm.is_folder) setInventoryView(payload.parent_id ? 'group_items' : 'browse');
      else if (payload.parent_id) setInventoryView('group_items');
      else if (payload.storage_area) {
        setSelectedStorageArea(payload.storage_area);
        setInventoryView('area_items');
      } else setInventoryView('general');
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
    const endpoint = isRestock ? '/kitchen/restock' : '/kitchen/withdraw';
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
        setRecentItemIds(prev => new Set([...prev, String(response.item.id)]));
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
      await api.post('/kitchen/maintenance', {
        item_ids: Array.from(selectedMaintItemIds),
        description: maintForm.description
      });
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
      await api.patch(`/kitchen/maintenance/${resolveModal.data.id}/resolve`, {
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
      await api.patch(`/kitchen/maintenance/${id}/dismiss`);
      toast.success('Maintenance ticket dismissed');
      fetchData();
    } catch (err) {
      toast.error('Failed to dismiss ticket');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    const folderToDelete = deleteModal.data;
    if (folderToDelete?.is_folder && items.some(item => item.parent_id != null && String(item.parent_id) === String(folderToDelete.id))) {
      toast.error('Move items out of a folder before deleting it.');
      return;
    }
    setSubmitting(true);
    try {
      await api.delete(`/kitchen/items/${deleteModal.data.id}`);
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
    if (Number(item.auto_reorder_enabled) === 1 && item.reorder_level > 0 && item.quantity < item.reorder_level) return 'low';
    return 'available';
  };

  const isBelowMinimum = (item) => (
    !item.is_folder &&
    (item.item_type || 'stocked') === 'stocked' &&
    Number(item.auto_reorder_enabled) === 1 &&
    Number(item.reorder_level) > 0 &&
    Number(item.quantity) < Number(item.reorder_level)
  );

  const foldersById = new Map(items.filter(item => item.is_folder).map(item => [String(item.id), item]));
  const getGroupPath = (item) => {
    const path = [];
    const visited = new Set();
    let parentId = item.parent_id;
    while (parentId != null && !visited.has(String(parentId))) {
      visited.add(String(parentId));
      const parent = foldersById.get(String(parentId));
      if (!parent) break;
      path.unshift(parent.name);
      parentId = parent.parent_id;
    }
    return path.join(' / ');
  };
  const getGroupDepth = (item) => getGroupPath(item).split(' / ').filter(Boolean).length + 1;
  const getStorageArea = (item) => (item.storage_area || '').trim() || 'Kitchen-wide';
  const getStorageAreaKey = (item) => getStorageArea(item).toLocaleLowerCase();
  const getParentGroup = (item) => item.parent_id != null && foldersById.has(String(item.parent_id));
  const isGeneralKitchenItem = (item) => !item.is_folder && !getParentGroup(item);
  const rootGroups = items.filter(item => item.is_folder && item.parent_id == null).sort((a, b) => a.name.localeCompare(b.name));
  const countGroupItems = (folderId, visitedIds = new Set()) => {
    const folderKey = String(folderId);
    if (visitedIds.has(folderKey)) return 0;
    const nextVisited = new Set(visitedIds);
    nextVisited.add(folderKey);
    return items
      .filter(item => item.parent_id != null && String(item.parent_id) === folderKey)
      .reduce((count, item) => count + (item.is_folder ? countGroupItems(item.id, nextVisited) : 1), 0);
  };
  const inventoryCount = items.filter(item => !item.is_folder).length;
  const generalKitchenCount = items.filter(isGeneralKitchenItem).length;
  const topLevelGroupCount = rootGroups.length + 1;
  const lowStockCount = items.filter(isBelowMinimum).length;
  const recentlyChangedCount = items.filter(item => !item.is_folder && recentItemIds.has(String(item.id))).length;
  const storageAreaCounts = new Map();
  items.filter(item => !item.is_folder).forEach(item => {
    const area = getStorageArea(item);
    const areaKey = area.toLocaleLowerCase();
    const existingArea = storageAreaCounts.get(areaKey);
    storageAreaCounts.set(areaKey, [existingArea?.[0] || area, (existingArea?.[1] || 0) + 1]);
  });
  const storageAreas = [...storageAreaCounts.values()].sort(([left], [right]) => left.localeCompare(right));

  const filtered = items
    .filter(item => {
      if (!search.trim()) return true;
      const query = search.toLowerCase();
      return (item.name || '').toLowerCase().includes(query) ||
        getGroupPath(item).toLowerCase().includes(query) ||
        getStorageArea(item).toLowerCase().includes(query);
    })
    .filter(item => {
      if (inventoryView === 'group_items') return true;
      if (inventoryView === 'general') return isGeneralKitchenItem(item);
      if (inventoryView === 'area_items') return !item.is_folder && getStorageAreaKey(item) === selectedStorageArea.toLocaleLowerCase();
      if (inventoryView === 'all') return !item.is_folder;
      if (inventoryView === 'low') return isBelowMinimum(item);
      if (inventoryView === 'recent') return !item.is_folder && recentItemIds.has(String(item.id));
      return false;
    });

  const maintFilteredItems = items.filter(i =>
    !i.is_folder &&
    i.name.toLowerCase().includes(maintSearch.toLowerCase())
  );

  const folderNavigation = useFolderNavigation(items);
  const visibleItems = inventoryView === 'group_items'
    ? folderNavigation.getVisibleItems(filtered, search)
    : filtered.filter(item => !item.is_folder);
  const navigateKitchenFolders = (index) => {
    setInventoryView(index < 0 ? (search ? 'all' : 'browse') : 'group_items');
    folderNavigation.navigateToFolder(index);
  };
  const openNewItemModal = () => {
    setStaffMemberName(getDefaultStaffMemberName());
    const areaFromView = inventoryView === 'area_items' && selectedStorageArea !== 'Kitchen-wide' ? selectedStorageArea : '';
    setItemForm({ name: '', quantity: 0, unit: 'pcs', reorder_level: 5, category: 'Consumables', notes: '', is_folder: false, parent_id: (inventoryView === 'group_items' ? folderNavigation.currentFolder?.id : null) || null, classification: '', storage_area: areaFromView, unit_price: '', kg_on_hand: '', base_unit: '', default_purchase_unit: '', conversion_factor: '1' });
    setItemModal({ open: true, mode: 'add', data: null });
  };

  const openNewGroupModal = () => {
    setStaffMemberName(getDefaultStaffMemberName());
    setItemForm({ name: '', quantity: 0, unit: 'folder', reorder_level: 0, category: 'Consumables', notes: '', is_folder: true, parent_id: inventoryView === 'group_items' ? folderNavigation.currentFolder?.id || null : null, classification: '', storage_area: '', unit_price: '', kg_on_hand: '', base_unit: '', default_purchase_unit: '', conversion_factor: '1' });
    setItemModal({ open: true, mode: 'add', data: null });
  };

  if (loading && !items.length && !maintenance.length && !transactions.length) return (
    <div className="h-[60vh] flex items-center justify-center"><Loader2 className="animate-spin text-[#A0604E]" size={32} /></div>
  );

  return (
    <div className="space-y-10 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-[#F3F4F6]">
        <div>
          <span className="text-[10px] font-black uppercase tracking-[0.4em] text-[#A0604E] block mb-2">Department</span>
          <h1 className="text-3xl font-black text-[#1A1A1A] tracking-tight uppercase">Kitchen</h1>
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
          <div className="flex flex-wrap gap-3">
            <button onClick={openNewGroupModal} className="btn-secondary inline-flex items-center justify-center gap-2 h-12 px-5"><Folder size={17} /> {folderNavigation.currentFolder ? 'NEW SUBGROUP' : 'NEW GROUP'}</button>
            <button onClick={openNewItemModal} className="btn-primary inline-flex items-center justify-center gap-2 h-12 px-6 shadow-premium"><Plus size={18} /> {inventoryView === 'group_items' && folderNavigation.currentFolder ? 'ADD TO GROUP' : 'ADD ITEM'}</button>
          </div>
        )}
      </div>

      {activeTab === 'list' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
            {[
              { id: 'browse', label: 'Browse groups', count: topLevelGroupCount, hint: 'Organize items in flexible groups', icon: Folder },
              { id: 'areas', label: 'Browse by area', count: storageAreas.length, hint: 'Find items by where they are kept', icon: CookingPot },
              { id: 'all', label: 'All items', count: inventoryCount, hint: 'Browse every kitchen record', icon: Package },
              { id: 'low', label: 'Below minimum', count: lowStockCount, hint: 'Items under their reorder level', icon: AlertCircle },
              { id: 'recent', label: 'Changed recently', count: recentlyChangedCount, hint: 'Items with activity in the last 30 days', icon: Clock }
            ].map(view => {
              const Icon = view.icon;
              const selected = view.id === 'areas' ? inventoryView === 'areas' || inventoryView === 'area_items' : inventoryView === view.id;
              return (
                <button key={view.id} type="button" aria-pressed={selected} onClick={() => { setInventoryView(view.id); setSelectedStorageArea(''); setSearch(''); folderNavigation.navigateToFolder(-1); }} className={`rounded-2xl border p-4 text-left transition-all ${selected ? 'border-[#A0604E] bg-[#FDF5F3] shadow-sm' : 'border-[#F3F4F6] bg-white hover:border-[#E4C7BE]'}`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${selected ? 'bg-white text-[#A0604E]' : 'bg-[#F9FAFB] text-[#6B7280]'}`}><Icon size={18} /></span>
                    <span className="text-2xl font-black tabular-nums text-[#1A1A1A]">{view.count}</span>
                  </div>
                  <span className="mt-3 block text-xs font-black uppercase tracking-wider text-[#1A1A1A]">{view.label}</span>
                  <span className="mt-1 block text-xs text-[#6B7280]">{view.hint}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-3 bg-white border border-[#F3F4F6] rounded-2xl px-4 py-1 flex-1 max-w-2xl shadow-sm">
              <Search className="text-[#9CA3AF] shrink-0" size={18} />
              <input className="bg-transparent border-none focus:ring-0 w-full h-11 text-sm placeholder:text-[#9CA3AF]" placeholder="Search any Kitchen item, group, or storage area" value={search} onChange={(e) => { setSearch(e.target.value); setInventoryView('all'); setSelectedStorageArea(''); folderNavigation.navigateToFolder(-1); }} />
            </div>
          </div>

          {inventoryView === 'browse' && rootGroups.length === 0 && !search && (
            <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-[#E7D5CF] bg-[#FDF9F7] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-bold text-[#1A1A1A]">Add groups only when they make browsing easier</p>
                <p className="mt-1 text-xs text-[#6B7280]">Try broad groups such as Food & Ingredients, Kitchen Supplies, or Equipment & Reusables. Anything without a chosen group appears in General Kitchen.</p>
              </div>
              <button type="button" onClick={openNewGroupModal} className="btn-secondary inline-flex items-center justify-center gap-2 h-10 px-4 shrink-0"><Plus size={15} /> CREATE GROUP</button>
            </div>
          )}

          {inventoryView === 'browse' && !search && (
            <section aria-label="Kitchen groups" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <button type="button" onClick={() => { setInventoryView('general'); setSearch(''); folderNavigation.navigateToFolder(-1); }} className="rounded-2xl border border-[#E7D5CF] bg-[#FDF9F7] p-5 text-left transition-all hover:border-[#A0604E] hover:shadow-sm">
                <div className="flex items-center justify-between gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#A0604E]"><Package size={19} /></span><span className="text-2xl font-black tabular-nums text-[#1A1A1A]">{generalKitchenCount}</span></div>
                <span className="mt-4 block text-sm font-black text-[#1A1A1A]">General Kitchen</span>
                <span className="mt-1 block text-xs text-[#6B7280]">Default home for items without a chosen group.</span>
              </button>
              {rootGroups.map(group => {
                const entryCount = countGroupItems(group.id);
                return (
                  <button key={group.id} type="button" onClick={() => { setInventoryView('group_items'); setSearch(''); folderNavigation.openFolder(group); }} className="rounded-2xl border border-[#F3F4F6] bg-white p-5 text-left transition-all hover:border-[#A0604E] hover:shadow-sm">
                    <div className="flex items-center justify-between gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FDF5F3] text-[#A0604E]"><Folder size={19} /></span><span className="text-2xl font-black tabular-nums text-[#1A1A1A]">{entryCount}</span></div>
                    <span className="mt-4 block text-sm font-black text-[#1A1A1A]">{group.name}</span>
                    <span className="mt-1 block text-xs text-[#6B7280]">{entryCount} {entryCount === 1 ? 'item' : 'items'} in this group</span>
                  </button>
                );
              })}
              <button type="button" onClick={openNewGroupModal} className="rounded-2xl border border-dashed border-[#D1D5DB] bg-white p-5 text-left transition-all hover:border-[#A0604E] hover:bg-[#FDF9F7]">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F9FAFB] text-[#6B7280]"><Plus size={19} /></span>
                <span className="mt-4 block text-sm font-black text-[#1A1A1A]">Create a group</span>
                <span className="mt-1 block text-xs text-[#6B7280]">Use your own names; no fixed category list.</span>
              </button>
            </section>
          )}

          {inventoryView === 'areas' && !search && (
            <section aria-label="Kitchen storage areas" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {storageAreas.map(([area, count]) => (
                <button key={area} type="button" onClick={() => { setSelectedStorageArea(area); setInventoryView('area_items'); folderNavigation.navigateToFolder(-1); }} className="rounded-2xl border border-[#F3F4F6] bg-white p-5 text-left transition-all hover:border-[#A0604E] hover:shadow-sm">
                  <div className="flex items-center justify-between gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FDF5F3] text-[#A0604E]"><CookingPot size={19} /></span><span className="text-2xl font-black tabular-nums text-[#1A1A1A]">{count}</span></div>
                  <span className="mt-4 block text-sm font-black text-[#1A1A1A]">{area}</span>
                  <span className="mt-1 block text-xs text-[#6B7280]">Browse items kept here</span>
                </button>
              ))}
              {storageAreas.length === 0 && <p className="rounded-2xl border border-dashed border-[#D1D5DB] p-6 text-sm text-[#6B7280]">Storage areas appear here as staff add them to items.</p>}
            </section>
          )}

          {inventoryView === 'area_items' && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#F3F4F6] bg-white p-4 shadow-sm">
              <button type="button" onClick={() => { setInventoryView('areas'); setSelectedStorageArea(''); }} className="rounded-lg px-3 py-2 text-sm font-bold text-[#A0604E] hover:bg-[#FDF5F3]">← All storage areas</button>
              <span className="text-sm font-black text-[#1A1A1A]">{selectedStorageArea}</span>
              <span className="text-xs text-[#6B7280]">{visibleItems.length} {visibleItems.length === 1 ? 'item' : 'items'}</span>
            </div>
          )}

          {['group_items', 'general'].includes(inventoryView) && (
            <FolderBreadcrumb breadcrumbs={folderNavigation.breadcrumbs} navigateToFolder={navigateKitchenFolders} itemCount={visibleItems.length} search={search} currentFolder={folderNavigation.currentFolder} onAddItem={inventoryView === 'group_items' && folderNavigation.currentFolder ? openNewItemModal : undefined} rootLabel={inventoryView === 'general' ? 'General Kitchen' : 'Browse groups'} emptyLabel={inventoryView === 'general' ? 'No items in General Kitchen' : 'This group is empty'} />
          )}
          {!['browse', 'areas'].includes(inventoryView) && <div className="system-card p-0 overflow-hidden shadow-sm">
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-left">
                <thead>
                  <tr>

                    <th className="px-3 py-3 xl:px-4 xl:py-4">Item</th>
                    <th className="hidden lg:table-cell px-3 py-3 xl:px-4 xl:py-4">Group / area</th>
                    <th className="px-3 py-3 xl:px-4 xl:py-4">Stock</th>
                    <th className="px-3 py-3 xl:px-4 xl:py-4">Kg on hand</th>
                    <th className="hidden xl:table-cell px-3 py-3 xl:px-4 xl:py-4">Unit Price</th>
                    <th className="hidden 2xl:table-cell px-3 py-3 xl:px-4 xl:py-4">Total Value</th>
                    <th className="hidden xl:table-cell px-3 py-3 xl:px-4 xl:py-4">Status</th>
                    <th className="text-right px-3 py-3 xl:px-4 xl:py-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {visibleItems.map(item => {
                    const groupPath = getGroupPath(item);
                    const folderEntryCount = item.is_folder ? items.filter(candidate => candidate.parent_id != null && String(candidate.parent_id) === String(item.id)).length : 0;
                    return (
                      <tr key={item.id} className={`hover:bg-[#F9FAFB] transition-colors ${item.is_folder ? 'border-l-4 border-[#A0604E] bg-orange-50/10' : ''}`}>
                        <td className="px-3 py-3 xl:px-4 xl:py-4">
                          <div className="flex items-center gap-4">
                            <div className="w-10 h-10 bg-[#FDF5F3] text-[#A0604E] rounded-xl flex items-center justify-center shrink-0">
                              {item.is_folder ? <Folder size={20} /> : <CookingPot size={20} />}
                            </div>
                            <div>
                              {item.is_folder ? (
                                <button type="button" onClick={() => { setSearch(''); setInventoryView('group_items'); folderNavigation.openFolder(item); }} aria-label={`Open group ${item.name}`} className="text-left font-bold text-[#1A1A1A] uppercase tracking-tight transition-colors hover:text-[#A0604E]">
                                  {item.name}
                                  <span className="ml-2 text-[9px] font-black uppercase tracking-widest text-[#A0604E]">Open</span>
                                </button>
                              ) : (
                                <span className="font-bold text-[#1A1A1A] block uppercase tracking-tight">{item.name}</span>
                              )}
                              <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest block mt-0.5">
                                {item.is_folder ? (groupPath ? `📁 ${groupPath}  •  ` : 'Main group  •  ') : `Group: ${groupPath || 'General Kitchen'}  •  Area: ${getStorageArea(item)}  •  `}
                                {item.classification ? `Detail: ${item.classification}  •  ` : ''}
                                {item.notes || 'No notes'}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="hidden lg:table-cell px-3 py-3 xl:px-4 xl:py-4">
                          {item.is_folder ? (groupPath || 'Main group') : <div className="space-y-1"><span className="block text-xs font-semibold text-[#1A1A1A]">{groupPath || 'General Kitchen'}</span><span className="block text-[10px] text-[#6B7280]">{getStorageArea(item)}</span></div>}
                        </td>
                        <td className="px-3 py-3 xl:px-4 xl:py-4">
                          {item.is_folder ? (
                            <span className="px-3 py-1 rounded-lg bg-[#EAE3F0] text-[#692994] text-[9px] font-black uppercase tracking-[0.15em]">{folderEntryCount} {folderEntryCount === 1 ? 'entry' : 'entries'}</span>
                          ) : (
                            <>
                              <div className="flex items-baseline gap-1.5">
                                <span className="text-lg font-black text-[#1A1A1A] tracking-tighter">{item.quantity}</span>
                                <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">{item.unit || 'pcs'}</span>
                              </div>
                              {item.opened_quantity_remaining != null && item.opened_quantity_remaining !== '' && (
                                <div className="mt-1 text-[10px] font-semibold text-[#8A6B2E]">Open pack: {item.opened_quantity_remaining} {item.unit || 'units'}</div>
                              )}
                              <span className="xl:hidden mt-1 block text-[10px] font-black text-[#A0604E] uppercase tracking-widest">Price: KES {item.unit_price != null && item.unit_price !== '' ? parseFloat(item.unit_price).toFixed(2) : '—'}</span>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-3 xl:px-4 xl:py-4 font-semibold tabular-nums">
                          {item.is_folder || item.kg_on_hand == null ? '—' : `${Number(item.kg_on_hand).toLocaleString(undefined, { maximumFractionDigits: 3 })} kg`}
                        </td>
                        <td className="hidden xl:table-cell px-3 py-3 xl:px-4 xl:py-4">
                          {item.is_folder ? (
                            <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">N/A</span>
                          ) : (
                            <div className="flex items-baseline gap-1">
                              <span className="text-[11px] font-black text-[#9CA3AF] uppercase tracking-widest">KES</span>
                              <span className="text-sm font-black text-[#1A1A1A]">{item.unit_price != null && item.unit_price !== '' ? parseFloat(item.unit_price).toFixed(2) : '—'}</span>
                            </div>
                          )}
                        </td>
                        <td className="hidden 2xl:table-cell px-3 py-3 xl:px-4 xl:py-4">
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
                        <td className="hidden xl:table-cell px-3 py-3 xl:px-4 xl:py-4">
                          {item.is_folder ? (
                            <span className="text-[9px] font-black text-[#9CA3AF] uppercase tracking-widest">N/A</span>
                          ) : (
                            (() => {
                              const status = getStatus(item);
                              if (status === 'out') return <span className="px-3 py-1 rounded-lg bg-[#FCEBEB] text-[#A32D2D] text-[9px] font-black uppercase tracking-[0.15em]">Critical: Out</span>;
                              if (status === 'low') return <span className="px-3 py-1 rounded-lg bg-[#FAEEDA] text-[#854F0B] text-[9px] font-black uppercase tracking-[0.15em]">Low Stock Alert</span>;
                              return <span className="px-3 py-1 rounded-lg bg-[#EAF3DE] text-[#3B6D11] text-[9px] font-black uppercase tracking-[0.15em]">Available</span>;
                            })()
                          )}
                        </td>
                        <td className="text-right px-3 py-3 xl:px-4 xl:py-4">
                          <div className="flex justify-end gap-2">
                            {item.is_folder ? (
                              <button
                                title="Add Item inside Folder"
                                onClick={() => {
                                  setInventoryView('group_items');
                                  folderNavigation.openFolder(item);
                                  setItemForm({
                                    name: '',
                                    quantity: 0,
                                    unit: 'pcs',
                                    reorder_level: 5,
                                    category: 'Consumables',
                                    notes: '',
                                    is_folder: false,
                                    parent_id: item.id,
                                    classification: '',
                                    storage_area: '',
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
                            {!item.is_folder&&<InventoryLocationAction item={item} sourceTable="kitchen_items" />}
                            <button title="Edit Item" onClick={() => {
                              setItemForm({
                                name: item.name,
                                quantity: item.quantity,
                                unit: item.unit || 'pcs',
                                reorder_level: item.reorder_level ?? 5,
                                category: item.category ? (item.category.charAt(0).toUpperCase() + item.category.slice(1).toLowerCase()) : 'Consumables',
                                notes: item.notes || '',
                                is_folder: !!item.is_folder,
                                parent_id: item.parent_id || null,
                                classification: item.classification || '',
                                storage_area: item.storage_area || '',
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
                  {visibleItems.length === 0 && (
                    <tr>
                      <td colSpan="8" className="px-6 py-12 text-center">
                        <p className="text-sm font-bold text-[#1A1A1A]">
                          {inventoryView === 'low' ? 'No items are below their reorder level.' : inventoryView === 'recent' ? 'No items have activity in the last 30 days.' : inventoryView === 'general' ? 'General Kitchen is empty.' : inventoryView === 'area_items' ? 'No items are listed for this storage area.' : search ? 'No items match this search.' : 'This group is empty.'}
                        </p>
                        <p className="mt-1 text-xs text-[#6B7280]">Items remain searchable across Kitchen, even when they are inside a group.</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>}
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
                      <td className="px-6 py-4 font-bold text-[#1A1A1A]">{new Date(t.transaction_date).toLocaleDateString()}</td>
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
                          <span className="font-bold text-[#1A1A1A] uppercase tracking-tight text-sm">{m.item_name}</span>
                        </td>
                        <td className="px-6 py-4 max-w-[200px]">
                          <span className="text-[13px] text-[#6B7280] line-clamp-2">{m.description}</span>
                          {m.status === 'resolved' && m.resolution_notes && (
                            <div className="text-[11px] text-[#15803D] mt-1 font-medium bg-[#F0FDF4] px-2 py-0.5 rounded-lg w-fit">Notes: {m.resolution_notes}</div>
                          )}
                        </td>
                        <td className="hidden md:table-cell px-6 py-4">
                          <span className="text-[11px] font-bold text-[#9CA3AF] uppercase tracking-widest block">{m.logged_by_name || 'Staff'}</span>
                          {m.status === 'resolved' && m.technician_name && (
                            <span className="text-[10px] font-black text-[#A0604E] uppercase tracking-widest block mt-0.5">By: {m.technician_name}</span>
                          )}
                        </td>
                        <td className="hidden md:table-cell px-6 py-4">
                          {m.status === 'resolved' ? (
                            <span className="text-xs text-[#9CA3AF]">{m.resolved_at ? new Date(m.resolved_at).toLocaleDateString() : 'Resolved'}</span>
                          ) : (
                            <span className="font-black text-[#1A1A1A]">{Math.floor((Date.now() - new Date(m.created_at)) / 86400000)}d</span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          {m.status === 'resolved' ? (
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

          <button type="submit" disabled={submitting} className="btn-primary w-full h-16 text-[13px] font-black uppercase tracking-widest">
            {submitting ? <Loader2 className="animate-spin" /> : `Confirm ${stockModal.type}`}
          </button>
        </form>
      </Modal>

      <StockHistoryModal isOpen={!!historyItem} item={historyItem} endpoint="/kitchen/transactions" onClose={() => setHistoryItem(null)} />

      <Modal isOpen={itemModal.open} onClose={() => setItemModal({ ...itemModal, open: false })} title={itemForm.is_folder ? (itemModal.mode === 'add' ? 'Create Kitchen Group' : 'Edit Kitchen Group') : (itemModal.mode === 'add' ? 'Add Kitchen Item' : 'Edit Kitchen Item')}>
        <form onSubmit={handleSaveItem} className="space-y-6">
          <div className="grid grid-cols-2 gap-6">
            {!itemForm.is_folder && <InformationalKgField value={itemForm.kg_on_hand} onChange={e => setItemForm(prev => ({ ...prev, kg_on_hand: e.target.value }))} />}
            <div className="space-y-1.5 col-span-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">{itemForm.is_folder ? 'Group name' : 'Item name'}</label>
              <input className="input-field" value={itemForm.name} onChange={e => setItemForm({...itemForm, name: e.target.value})} required placeholder={itemForm.is_folder ? 'e.g. Food & Ingredients' : 'e.g. Basmati Rice'} />
            </div>

            <div className="space-y-1.5 col-span-2 flex items-center gap-3 bg-gray-50 p-4 rounded-2xl border border-gray-100/80">
              <input
                type="checkbox"
                id="is_folder"
                className="w-5 h-5 rounded border-gray-300 text-[#A0604E] focus:ring-[#A0604E] transition-all cursor-pointer"
                checked={itemForm.is_folder}
                onChange={e => setItemForm({
                  ...itemForm,
                  is_folder: e.target.checked,
                })}
              />
              <label htmlFor="is_folder" className="text-xs font-bold text-[#1A1A1A] cursor-pointer select-none">
                Create a group for organizing items
              </label>
            </div>

            {itemForm.is_folder ? (
              itemModal.mode === 'add' && (
                <div className="space-y-1.5 col-span-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Parent group (optional)</label>
                  <select className="input-field" value={itemForm.parent_id || ''} onChange={e => setItemForm({ ...itemForm, parent_id: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Main Kitchen level</option>
                    {items.filter(i => i.is_folder && i.id !== itemModal.data?.id).map(folder => <option key={folder.id} value={folder.id}>{getGroupPath(folder) ? `${getGroupPath(folder)} / ${folder.name}` : folder.name}</option>)}
                  </select>
                  <p className="px-1 text-xs text-[#6B7280]">Leave this empty for a main group, or choose any group to create a nested folder.</p>
                </div>
              )
            ) : (
              <>
                <div className="space-y-1.5 col-span-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Group (optional)</label>
                  <select
                    className="input-field"
                    value={itemForm.parent_id || ''}
                    onChange={e => setItemForm({...itemForm, parent_id: e.target.value ? parseInt(e.target.value) : null})}
                  >
                    <option value="">General Kitchen (default)</option>
                    {items.filter(i => i.is_folder && i.id !== itemModal.data?.id).map(f => (
                      <option key={f.id} value={f.id}>{getGroupPath(f) ? `${getGroupPath(f)} / ${f.name}` : f.name}</option>
                    ))}
                  </select>
                  <p className="px-1 text-xs text-[#6B7280]">No group is required. If you leave this blank, the item appears in General Kitchen.</p>
                </div>

                <div className="space-y-1.5 col-span-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Extra label (optional)</label>
                  <input className="input-field" value={itemForm.classification || ''} onChange={e => setItemForm({...itemForm, classification: e.target.value})} placeholder="e.g. local supplier, opened pack" />
                </div>

                <div className="space-y-1.5 col-span-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Storage area (optional)</label>
                  <input className="input-field" list="kitchen-storage-areas" maxLength={120} value={itemForm.storage_area || ''} onChange={e => setItemForm({ ...itemForm, storage_area: e.target.value })} placeholder="e.g. Chiller, dry store, shelf 2" />
                  <datalist id="kitchen-storage-areas">{storageAreas.map(([area]) => <option key={area} value={area} />)}</datalist>
                  <p className="px-1 text-xs text-[#6B7280]">Type any location name. Leave blank to show it under Kitchen-wide.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Unit</label>
                  <input className="input-field" value={itemForm.unit} onChange={e => setItemForm({...itemForm, unit: e.target.value})} required placeholder="kg, liters, pcs" />
                </div>
                {!itemForm.is_folder && <PurchaseConversionFields
                  baseUnit={itemForm.base_unit || itemForm.unit}
                  purchaseUnit={itemForm.default_purchase_unit || itemForm.unit}
                  factor={itemForm.conversion_factor || '1'}
                  onChange={patch => setItemForm(current => ({ ...current, ...patch }))}
                />}
                {!itemForm.is_folder && <InventoryQuantityFields
                  quantity={itemForm.quantity}
                  openedQuantityRemaining={itemForm.opened_quantity_remaining}
                  unit={itemForm.unit}
                  onQuantityChange={e => setItemForm({...itemForm, quantity: e.target.value})}
                  onOpenedQuantityChange={e => setItemForm({...itemForm, opened_quantity_remaining: e.target.value})}
                />}
                <StaffMemberInput value={staffMemberName} onChange={event => setStaffMemberName(event.target.value)} />



                <div className="space-y-1.5 col-span-2">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Unit Cost Price (KES) <span className="text-[9px] font-normal normal-case text-[#9CA3AF]">— optional</span></label>
                  <input type="number" step="0.01" min="0" className="input-field" placeholder="0.00" value={itemForm.unit_price} onChange={e => setItemForm({...itemForm, unit_price: e.target.value})} />
                </div>
              </>
            )}
          </div>
          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black">{submitting ? 'Saving…' : itemForm.is_folder ? (itemModal.mode === 'add' ? 'Create group' : 'Save group') : (itemModal.mode === 'add' ? 'Add item' : 'Save changes')}</button>
        </form>
      </Modal>

      {/* Resolve Maintenance Modal */}
      <Modal isOpen={resolveModal.open} onClose={() => setResolveModal({ open: false, data: null })} title="Resolve Maintenance Issue">
        <form onSubmit={handleResolveMaintenance} className="space-y-6">
          <div className="space-y-1 bg-[#F9FAFB] p-5 rounded-2xl border border-[#F3F4F6]">
            <span className="text-[9px] font-black uppercase tracking-[0.2em] text-[#9CA3AF]">Equipment Item</span>
            <div className="font-bold text-[#1A1A1A] uppercase tracking-tight">{resolveModal.data?.item_name}</div>
            <p className="text-xs text-slate-500 mt-1">{resolveModal.data?.description}</p>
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
