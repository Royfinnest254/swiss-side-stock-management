import { useState, useEffect } from 'react';
import api from '../lib/api';
import toast from 'react-hot-toast';
import Modal from '../components/Modal';
import DeleteConfirmModal from '../components/DeleteConfirmModal';
import { ClipboardList, Plus, Search, Loader2, CheckCircle2, Clock, AlertCircle, ShoppingCart, ArrowRight, Trash2, Package, Wrench, HelpCircle, DollarSign, Eye, EyeOff, Filter, Folder, CheckCircle, Archive, Settings, ArrowLeft, ShoppingBag, ListChecks, Printer, Download, Edit, Calendar, Share2, FileText, FlaskConical } from 'lucide-react';
import NeedsPlanningDemo from './NeedsPlanningDemo';

export default function Needs() {
  const [activeTab, setActiveTab] = useState('requisitions'); // requisitions, manual shopping, or generated reorder draft

  // Requisitions (Existing operational needs) states
  const [needs, setNeeds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterDept, setFilterDept] = useState('all');
  const [filterType, setFilterType] = useState('all');

  const userRole = localStorage.getItem('swiss_side_role') || 'staff';
  const isAdmin = userRole === 'admin';

  // Requisitions Modals
  const [needModal, setNeedModal] = useState({ open: false, mode: 'add', data: null });
  const [statusModal, setStatusModal] = useState({ open: false, action: '', data: null });
  const [addToListModal, setAddToListModal] = useState({ open: false, need: null, listId: '', newListName: '', isCreatingNew: false });
  const [adminNotes, setAdminNotes] = useState('');

  // Requisitions Inline Shopping List States
  const [shopItems, setShopItems] = useState([]);
  const [shopTitle, setShopTitle] = useState('Requisition Shopping List');
  const [shopCurrency, setShopCurrency] = useState('KES');
  const [shopForm, setShopForm] = useState({ name: '', quantity: 1, unit: 'pcs', price: 0 });

  // Requisition Form
  const [needForm, setNeedForm] = useState({ 
    request_type: 'Purchase', 
    item: '', 
    quantity: 1, 
    unit: 'pcs', 
    department: 'General', 
    urgency: 'Medium', 
    estimated_price: 0, 
    notes: '' 
  });

  // Shopping Lists State
  const [lists, setLists] = useState([]);
  const [listsLoading, setListsLoading] = useState(false);
  const [reorderLoading, setReorderLoading] = useState(false);
  const [reorderRefreshing, setReorderRefreshing] = useState(false);
  const [reorderCandidates, setReorderCandidates] = useState([]);
  const [reorderDrafts, setReorderDrafts] = useState([]);
  const [reorderList, setReorderList] = useState(null);
  const [reorderDraftOpen, setReorderDraftOpen] = useState(false);
  const [reorderDraftName, setReorderDraftName] = useState('');
  const [reorderLibrarySearch, setReorderLibrarySearch] = useState('');
  const [reorderSearch, setReorderSearch] = useState('');
  const [showExcludedReorderLines, setShowExcludedReorderLines] = useState(false);
  const [inventoryPickerOpen, setInventoryPickerOpen] = useState(false);
  const [inventoryPickerSearch, setInventoryPickerSearch] = useState('');
  const [inventoryPickerResults, setInventoryPickerResults] = useState([]);
  const [inventoryPickerSelection, setInventoryPickerSelection] = useState(new Set());
  const [inventoryPickerLoading, setInventoryPickerLoading] = useState(false);
  const [reorderDepartment, setReorderDepartment] = useState('all');
  const [reorderAddForm, setReorderAddForm] = useState({ name: '', department: 'General', quantity: 1, unit: 'pcs', price_per_unit: 0, notes: '' });
  const [selectedList, setSelectedList] = useState(null);
  const [listItems, setListItems] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(false);

  // Shopping Lists Modals & Actions
  const [listModal, setListModal] = useState({ open: false, mode: 'add', data: null });
  const [deleteListModal, setDeleteListModal] = useState({ open: false, data: null });
  const [deleteItemModal, setDeleteItemModal] = useState({ open: false, data: null });
  const [purchaseModal, setPurchaseModal] = useState({ open: false, listId: null, item: null });
  const [pricePaid, setPricePaid] = useState('');
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().split('T')[0]);
  const [customDateEnabled, setCustomDateEnabled] = useState(false);

  // Shopping Lists Forms
  const [listForm, setListForm] = useState({ name: '' });
  const [itemForm, setItemForm] = useState({ name: '', department: 'General', quantity: 1, unit: 'pcs', price_per_unit: 0, notes: '' });

  // Edit Item Form
  const [editItemModal, setEditItemModal] = useState({ open: false, data: null });
  const [editItemForm, setEditItemForm] = useState({ name: '', department: 'General', quantity: 1, unit: 'pcs', price_per_unit: 0, notes: '' });

  const reorderDepartments = [...new Set([...(reorderList?.items || []).map(item => item.department), ...reorderCandidates.map(item => item.department)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const visibleReorderItems = (reorderList?.items || []).filter(item => {
    if (!showExcludedReorderLines && Number(item.is_included) === 0) return false;
    if (reorderDepartment !== 'all' && item.department !== reorderDepartment) return false;
    const term = reorderSearch.trim().toLocaleLowerCase();
    return !term || [item.name, item.department, item.unit, item.notes].some(value => String(value || '').toLocaleLowerCase().includes(term));
  });
  const visibleReorderDrafts = reorderDrafts.filter(draft => {
    const term = reorderLibrarySearch.trim().toLocaleLowerCase();
    return !term || String(draft.name || '').toLocaleLowerCase().includes(term);
  });

  useEffect(() => {
    fetchData();
    fetchLists();
  }, []);

  // Fetch Requisitions
  const fetchData = async () => {
    setLoading(true);
    try {
      const data = await api.get('/needs');
      setNeeds(data.results || data);
    } catch (err) {
      toast.error('Failed to sync requisitions');
    } finally {
      setLoading(false);
    }
  };

  // Fetch All Historical Shopping Lists
  const fetchLists = async () => {
    setListsLoading(true);
    try {
      const data = await api.get('/reports/shopping-lists');
      setLists(Array.isArray(data) ? data : data.results || []);
    } catch (err) {
      toast.error('Failed to load shopping lists');
    } finally {
      setListsLoading(false);
    }
  };

  const fetchReorderDraft = async () => {
    setReorderLoading(true);
    try {
      const data = await api.get('/reports/reorder-drafts');
      setReorderDrafts(data.results || []);
      setReorderDraftOpen(false);
      setReorderList(null);
      setSelectedList(null);
    } catch (err) { toast.error('Failed to load saved reorder drafts'); }
    finally { setReorderLoading(false); }
  };

  const openReorderDraft = async (draft) => {
    setReorderLoading(true);
    try {
      const data = await api.get(`/reports/reorder-drafts/${draft.id}`);
      setReorderList(data.list || null);
      setSelectedList(data.list || null);
      setReorderCandidates(data.candidates || []);
      setReorderDraftOpen(true);
      setReorderDepartment('all');
      setReorderSearch('');
      setShowExcludedReorderLines(false);
    } catch (err) { toast.error(err.response?.data?.error || 'Could not open this reorder draft'); }
    finally { setReorderLoading(false); }
  };

  const createReorderDraft = async (e) => {
    e.preventDefault();
    const name = reorderDraftName.trim();
    if (!name) return toast.error('Give this draft a name first.');
    setSubmitting(true);
    try {
      const draft = await api.post('/reports/reorder-drafts', { name });
      setReorderDraftName('');
      await fetchReorderDraft();
      await openReorderDraft(draft);
      toast.success('Reorder draft created');
    } catch (err) { toast.error(err.response?.data?.error || 'Could not create reorder draft'); }
    finally { setSubmitting(false); }
  };

  const saveReorderDraftName = async () => {
    if (!reorderList?.id || !String(reorderList.name || '').trim()) return toast.error('Draft name is required.');
    try {
      const name = reorderList.name.trim();
      await api.put(`/reports/shopping-lists/${reorderList.id}`, { name });
      setReorderList(prev => ({ ...prev, name }));
      setReorderDrafts(prev => prev.map(draft => draft.id === reorderList.id ? { ...draft, name } : draft));
      toast.success('Draft name saved');
    } catch (err) { toast.error(err.response?.data?.error || 'Could not save the draft name'); }
  };

  const refreshReorderDraft = async () => {
    if (!reorderList?.id) return toast.error('Open a saved draft before refreshing inventory.');
    setReorderRefreshing(true);
    try {
      const data = await api.post(`/reports/reorder-drafts/${reorderList.id}/refresh`, {});
      setReorderList(data.list || null);
      setSelectedList(data.list || null);
      setReorderCandidates(data.candidates || []);
      await fetchReorderDraft();
      setReorderDraftOpen(true);
      setReorderList(data.list || null);
      setSelectedList(data.list || null);
      toast.success(`${data.added || 0} new low-stock suggestion${data.added === 1 ? '' : 's'} added; your manual edits and exclusions are kept.`);
    } catch (err) { toast.error(err.response?.data?.error || 'Could not synchronize reorder draft'); }
    finally { setReorderRefreshing(false); }
  };

  const addReorderLine = async (e) => {
    e.preventDefault();
    try {
      if (!reorderList?.id) return toast.error('Open a saved draft before adding an item.');
      await api.post(`/reports/shopping-lists/${reorderList.id}/items`, { ...reorderAddForm, suggested_quantity: reorderAddForm.quantity });
      setReorderAddForm({ name: '', department: 'General', quantity: 1, unit: 'pcs', price_per_unit: 0, notes: '' });
      const refreshed = await api.get(`/reports/reorder-drafts/${reorderList.id}`);
      setReorderList(refreshed.list || null);
      toast.success('Item added to reorder draft');
    } catch (err) { toast.error(err.response?.data?.error || 'Could not add item to reorder draft'); }
  };

  const searchInventoryPicker = async (query) => {
    const term = query ?? inventoryPickerSearch;
    setInventoryPickerSearch(term);
    setInventoryPickerLoading(true);
    try {
      const params = new URLSearchParams({ search: term });
      const data = await api.get(`/reports/reorder-drafts/inventory-picker?${params}`);
      setInventoryPickerResults(data.results || []);
    } catch (err) { toast.error(err.response?.data?.error || 'Could not search inventory'); }
    finally { setInventoryPickerLoading(false); }
  };

  const addSelectedInventoryItems = async () => {
    if (!reorderList?.id || !inventoryPickerSelection.size) return;
    setSubmitting(true);
    try {
      const selected = inventoryPickerResults.filter(item => inventoryPickerSelection.has(`${item.source_table}:${item.id}`));
      for (const item of selected) {
        await api.post(`/reports/shopping-lists/${reorderList.id}/items`, {
          source_table: item.source_table,
          inventory_item_id: item.id,
          suggested_quantity: 1,
          price_per_unit: item.unit_price ?? 0,
          notes: item.reorder_level > 0 && Number(item.quantity) < Number(item.reorder_level)
            ? `Below minimum (${item.reorder_level} ${item.unit || ''}); manually added to this draft.`
            : 'Manually selected from inventory.'
        });
      }
      const refreshed = await api.get(`/reports/reorder-drafts/${reorderList.id}`);
      setReorderList(refreshed.list || null);
      setInventoryPickerSelection(new Set());
      setInventoryPickerOpen(false);
      toast.success(`${selected.length} inventory item${selected.length === 1 ? '' : 's'} added to draft`);
    } catch (err) { toast.error(err.response?.data?.error || 'Could not add selected inventory items'); }
    finally { setSubmitting(false); }
  };

  // Open Details of a Single Shopping List
  const selectList = async (list) => {
    setSelectedList(list);
    setItemsLoading(true);
    try {
      const data = await api.get(`/reports/shopping-lists/${list.id}`);
      setListItems(data.items || []);
      if (data.list_type === 'reorder') setReorderList(data);
      setSelectedList(data);
    } catch (err) {
      toast.error('Failed to load list details');
    } finally {
      setItemsLoading(false);
    }
  };

  // Create or Rename List
  const handleSaveList = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (listModal.mode === 'add') {
        const response = await api.post('/reports/shopping-lists', { name: listForm.name });
        toast.success('Procurement list created successfully');
        setListModal({ open: false, mode: 'add', data: null });
        await fetchLists();
        if (response && response.id) {
          selectList(response);
        }
      } else {
        await api.put(`/reports/shopping-lists/${listModal.data.id}`, { name: listForm.name });
        toast.success('Procurement list renamed successfully');
        setListModal({ open: false, mode: 'add', data: null });
        await fetchLists();
        if (selectedList?.id === listModal.data.id) {
          setSelectedList(prev => ({ ...prev, name: listForm.name }));
        }
      }
    } catch (err) {
      toast.error('Failed to save list');
    } finally {
      setSubmitting(false);
    }
  };

  // Update Status of Selected List
  const handleUpdateListStatus = async (status) => {
    if (!selectedList) return;
    try {
      await api.put(`/reports/shopping-lists/${selectedList.id}`, { name: selectedList.name, status });
      toast.success(`List status updated to ${status}`);
      setSelectedList(prev => ({ ...prev, status }));
      setLists(prev => prev.map(l => l.id === selectedList.id ? { ...l, status } : l));
    } catch (err) {
      toast.error('Failed to update status');
    }
  };

  // Add Item to Single List
  const handleSaveItem = async (e) => {
    e.preventDefault();
    if (!selectedList) return;
    setSubmitting(true);
    try {
      await api.post(`/reports/shopping-lists/${selectedList.id}/items`, {
        name: itemForm.name,
        department: itemForm.department,
        suggested_quantity: parseFloat(itemForm.quantity) || 1,
        unit: itemForm.unit,
        price_per_unit: parseFloat(itemForm.price_per_unit) || 0,
        notes: itemForm.notes
      });
      toast.success('Item added to procurement list');
      setItemForm({ name: '', department: 'General', quantity: 1, unit: 'pcs', price_per_unit: 0, notes: '' });
      selectList(selectedList); // Refresh detail
    } catch (err) {
      toast.error('Failed to add item');
    } finally {
      setSubmitting(false);
    }
  };

  // Delete Shopping List
  const handleDeleteList = async () => {
    if (!deleteListModal.data) return;
    setSubmitting(true);
    try {
      await api.delete(`/reports/shopping-lists/${deleteListModal.data.id}`);
      toast.success('Procurement list deleted');
      if (selectedList?.id === deleteListModal.data.id) {
        setSelectedList(null);
        setListItems([]);
      }
      setDeleteListModal({ open: false, data: null });
      fetchLists();
    } catch (err) {
      toast.error('Failed to delete list');
    } finally {
      setSubmitting(false);
    }
  };

  // Download Shopping List as PDF Statement
  const handleDownloadListPDF = async () => {
    if (!selectedList) return;
    const toastId = toast.loading('Compiling shopping list PDF...');
    try {
      const response = await api.get(`/reports/shopping-lists/${selectedList.id}/pdf`, { responseType: 'blob' });
      const blob = response instanceof Blob ? response : new Blob([response.data || response], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const safeListName = (selectedList.name || 'procurement').replace(/[^a-zA-Z0-9]/g, '_');
      link.setAttribute('download', `Swiss_Side_Shopping_List_${safeListName}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Shopping list PDF downloaded successfully!', { id: toastId });
    } catch (err) {
      console.error(err);
      toast.error('Failed to compile and download shopping list.', { id: toastId });
    }
  };

  const handleDownloadReorderPDF = async () => {
    if (!reorderList?.items?.some(item => Number(item.is_included) !== 0 && !item.purchased)) return;
    const toastId = toast.loading('Preparing reorder draft PDF...');
    try {
      const response = await api.get(`/reports/reorder-drafts/${reorderList.id}/pdf`, { responseType: 'blob' });
      const blob = response instanceof Blob ? response : new Blob([response.data || response], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const safeName = String(reorderList.name || 'Draft').replace(/[^a-z0-9-_]+/gi, '_');
      link.download = `Swiss_Side_Reorder_${safeName}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Reorder draft PDF downloaded.', { id: toastId });
    } catch (err) {
      console.error(err);
      toast.error(err.error || 'Could not download the reorder draft PDF.', { id: toastId });
    }
  };

  const handleShareReorderWhatsApp = () => {
    const items = (reorderList?.items || []).filter(item => Number(item.is_included) !== 0 && !item.purchased);
    if (!items.length) return toast.error('There are no unpurchased items to share.');

    const grouped = items.reduce((groups, item) => {
      const department = item.department || 'General';
      groups[department] ||= [];
      groups[department].push(item);
      return groups;
    }, {});
    const lines = [
      'SWISS SIDE — REORDER SHOPPING LIST',
      reorderList.name,
      `Prepared ${new Date().toLocaleDateString()}`,
      '',
      ...Object.keys(grouped).sort((a, b) => a.localeCompare(b)).flatMap(department => [
        department.toUpperCase(),
        ...grouped[department].map(item => {
          const quantity = Number(item.suggested_quantity);
          const formattedQuantity = Number.isFinite(quantity) ? quantity.toLocaleString(undefined, { maximumFractionDigits: 3 }) : item.suggested_quantity;
          return `• ${item.name} — ${formattedQuantity}${item.unit ? ` ${item.unit}` : ''}`;
        }),
        '',
      ]),
    ];
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n').trim())}`, '_blank', 'noopener,noreferrer');
  };

  const setReorderLineIncluded = async (item, included) => {
    try {
      await api.put(`/reports/shopping-lists/${reorderList.id}/items/${item.id}`, { is_included: included });
      setReorderList(prev => ({ ...prev, items: prev.items.map(line => line.id === item.id ? { ...line, is_included: included ? 1 : 0 } : line) }));
      toast.success(included ? 'Line included in draft' : 'Line removed from this draft');
    } catch (err) { toast.error(err.response?.data?.error || 'Could not update draft selection'); }
  };

  const setAllVisibleReorderIncluded = async (included) => {
    const lines = visibleReorderItems.filter(item => !item.purchased && (Number(item.is_included) !== 0) !== included);
    if (!lines.length) return;
    try {
      await Promise.all(lines.map(item => api.put(`/reports/shopping-lists/${reorderList.id}/items/${item.id}`, { is_included: included })));
      setReorderList(prev => ({ ...prev, items: prev.items.map(item => lines.some(line => line.id === item.id) ? { ...item, is_included: included ? 1 : 0 } : item) }));
      toast.success(`${lines.length} draft line${lines.length === 1 ? '' : 's'} ${included ? 'included' : 'removed'}`);
    } catch (err) { toast.error(err.response?.data?.error || 'Could not update the selected draft lines'); }
  };

  const openInventoryPicker = () => {
    setInventoryPickerSelection(new Set());
    setInventoryPickerOpen(true);
    searchInventoryPicker('');
  };

  // Delete Item from Single List
  const handleDeleteItem = async () => {
    if (!deleteItemModal.data) return;
    setSubmitting(true);
    try {
      await api.delete(`/reports/shopping-lists/${selectedList.id}/items/${deleteItemModal.data.id}`);
      toast.success('Item removed from list');
      setDeleteItemModal({ open: false, data: null });
      selectList(selectedList);
    } catch (err) {
      toast.error('Failed to remove item');
    } finally {
      setSubmitting(false);
    }
  };

  // Trigger Edit Item Modal
  const triggerEditItem = (item) => {
    setEditItemModal({ open: true, data: item });
    setEditItemForm({
      name: item.name,
      department: item.department || 'General',
      quantity: item.suggested_quantity || item.quantity || 1,
      unit: item.unit || 'pcs',
      price_per_unit: item.price_per_unit || 0,
      notes: item.notes || ''
    });
  };

  // Submit Edited Item
  const handleEditItem = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.put(`/reports/shopping-lists/${selectedList.id}/items/${editItemModal.data.id}`, {
        name: editItemForm.name,
        department: editItemForm.department,
        suggested_quantity: parseFloat(editItemForm.quantity) || 1,
        unit: editItemForm.unit,
        price_per_unit: parseFloat(editItemForm.price_per_unit) || 0,
        notes: editItemForm.notes
      });
      toast.success('Item updated successfully');
      setEditItemModal({ open: false, data: null });
      selectList(selectedList); // Refresh list items
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update item');
    } finally {
      setSubmitting(false);
    }
  };

  // Mark Item as Purchased & Auto-Restock
  const handleConfirmPurchase = async (e) => {
    e.preventDefault();
    if (!purchaseModal.item) return;
    setSubmitting(true);
    try {
      await api.patch(`/reports/shopping-lists/${purchaseModal.listId}/items/${purchaseModal.item.id}/purchase`, {
        actual_price_paid: parseFloat(pricePaid),
        notes: purchaseNotes,
        transaction_date: customDateEnabled ? purchaseDate : undefined
      });
      toast.success(`${purchaseModal.item.name} checked off & restocked successfully!`);
      setPurchaseModal({ open: false, listId: null, item: null });
      setPricePaid('');
      setPurchaseNotes('');
      setPurchaseDate(new Date().toISOString().split('T')[0]);
      setCustomDateEnabled(false);
      selectList(selectedList); // Refresh
    } catch (err) {
      toast.error(err.response?.data?.error || 'Purchase logging failed');
    } finally {
      setSubmitting(false);
    }
  };

  // Trigger Edit Requisition Modal
  const triggerEditNeed = (need) => {
    setNeedForm({
      request_type: need.request_type || 'Purchase',
      item: need.item || '',
      quantity: need.quantity || 1,
      unit: need.unit || 'pcs',
      department: need.department || 'General',
      urgency: need.urgency || 'Medium',
      estimated_price: need.estimated_price || 0,
      notes: need.notes || ''
    });
    setNeedModal({ open: true, mode: 'edit', data: need });
  };

  // Requisitions Handlers
  const handleSaveNeed = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (needModal.mode === 'add') {
        await api.post('/needs', needForm);
        toast.success('Request logged successfully');
      } else {
        await api.put(`/needs/${needModal.data.id}`, needForm);
        toast.success('Request updated successfully');
      }
      setNeedModal({ open: false, mode: 'add', data: null });
      fetchData();
    } catch (err) { 
      toast.error('Saving request failed'); 
    } finally { 
      setSubmitting(false); 
    }
  };

  const handleUpdateStatus = async () => {
    setSubmitting(true);
    try {
      let nextStatus = 'pending';
      if (statusModal.action === 'Approve') nextStatus = 'approved';
      else if (statusModal.action === 'Order') nextStatus = 'ordered';
      else if (statusModal.action === 'Fulfill') nextStatus = 'fulfilled';
      else if (statusModal.action === 'Dismiss') nextStatus = 'dismissed';

      await api.patch(`/needs/${statusModal.data.id}/status`, { 
        status: nextStatus,
        notes: adminNotes
      });
      toast.success(`Request marked as ${nextStatus}`);
      
      setNeeds(prev => prev.map(n => 
        n.id === statusModal.data.id ? { ...n, status: nextStatus, resolution_notes: adminNotes } : n
      ));
      setStatusModal({ open: false, action: '', data: null });
      setAdminNotes('');
    } catch (err) { 
      toast.error('Failed to update status'); 
    } finally { 
      setSubmitting(false); 
    }
  };

  const handleAddToShoppingList = (need) => {
    // Filter active draft/ordered shopping lists
    const activeLists = lists.filter(l => l.status === 'Draft' || l.status === 'Ordered');
    
    if (activeLists.length === 0) {
      setAddToListModal({
        open: true,
        need,
        listId: '',
        newListName: `${need.department} Restock Run - ${new Date().toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`,
        isCreatingNew: true
      });
    } else {
      setAddToListModal({
        open: true,
        need,
        listId: activeLists[0].id.toString(),
        newListName: '',
        isCreatingNew: false
      });
    }
  };

  const handleConfirmAddToList = async (e) => {
    e.preventDefault();
    if (!addToListModal.need) return;

    setSubmitting(true);
    const toastId = toast.loading('Adding request to procurement checklist...');
    try {
      let targetListId = addToListModal.listId;

      // 1. If creating a new procurement list on the fly
      if (addToListModal.isCreatingNew) {
        if (!addToListModal.newListName.trim()) {
          toast.error('Please enter a shopping list name', { id: toastId });
          setSubmitting(false);
          return;
        }
        const response = await api.post('/reports/shopping-lists', { name: addToListModal.newListName });
        targetListId = response.id.toString();
      }

      // 2. Add the item to the database-stored shopping list items
      await api.post(`/reports/shopping-lists/${targetListId}/items`, {
        name: addToListModal.need.item,
        department: addToListModal.need.department,
        suggested_quantity: parseFloat(addToListModal.need.quantity) || 1,
        unit: addToListModal.need.unit || 'pcs',
        price_per_unit: parseFloat(addToListModal.need.estimated_price) || 0,
        notes: `Linked from operational need requisition #${addToListModal.need.id}`
      });

      // 3. Automatically advance status of this need to 'ordered' and log reference list
      await api.patch(`/needs/${addToListModal.need.id}/status`, {
        status: 'ordered',
        notes: `Auto-dispatched to procurement list ID #${targetListId}`
      });

      toast.success('Successfully added to procurement checklist and marked as ordered!', { id: toastId });
      setAddToListModal({ open: false, need: null, listId: '', newListName: '', isCreatingNew: false });
      
      // Refresh local page tables and lists
      fetchData();
      fetchLists();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.error || 'Failed to dispatch request to shopping list', { id: toastId });
    } finally {
      setSubmitting(false);
    }
  };

  // Draft print window export
  const handleExportPDF = () => {
    if (shopItems.length === 0) {
      toast.error('Please add at least one item to the shopping list first.');
      return;
    }
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      toast.error('Popup blocked! Please allow popups for this site.');
      return;
    }
    const totalCost = shopItems.reduce((acc, item) => acc + (item.quantity * item.price), 0);
    const htmlContent = `
      <html>
        <head>
          <title>${shopTitle}</title>
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;800;900&display=swap');
            body { font-family: 'Outfit', sans-serif; color: #1A1A1A; margin: 0; padding: 40px; }
            .header-container { display: flex; justify-content: space-between; border-bottom: 2px solid #F3F4F6; padding-bottom: 20px; }
            .camp-details { text-align: right; font-size: 11px; color: #4B5563; }
            table { width: 100%; border-collapse: collapse; margin-top: 30px; }
            th { background: #F9FAFB; font-size: 10px; font-weight: 900; text-transform: uppercase; padding: 14px; border-bottom: 1px solid #E5E7EB; text-align: left; }
            td { padding: 14px; font-size: 12px; border-bottom: 1px solid #F3F4F6; }
            .right { text-align: right; }
            .totals { display: flex; justify-content: flex-end; margin-top: 30px; }
            .totals-card { width: 300px; background: #FDF5F3; border-radius: 12px; padding: 20px; border: 1px solid rgba(160, 96, 78, 0.1); }
            .totals-row { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 8px; }
            .totals-row.grand { border-top: 1px solid rgba(160, 96, 78, 0.2); padding-top: 8px; font-weight: 900; color: #A0604E; font-size: 14px; }
          </style>
        </head>
        <body>
          <div class="header-container">
            <img src="/logo.png" style="height:44px;object-fit:contain;" />
            <div class="camp-details">
              <strong>SWISS SIDE ITEN</strong><br/>
              Premier Endurance Camp • 2,400m altitude
            </div>
          </div>
          <h2>${shopTitle}</h2>
          <p style="font-size:11px;color:#9CA3AF;">Created: ${new Date().toLocaleDateString()}</p>
          <table>
            <thead>
              <tr><th>Item</th><th class="right">Qty</th><th>Unit</th><th class="right">Unit Price</th><th class="right">Total</th></tr>
            </thead>
            <tbody>
              ${shopItems.map(i => `
                <tr>
                  <td>${i.name}</td><td class="right">${i.quantity}</td><td>${i.unit}</td>
                  <td class="right">${shopCurrency} ${i.price.toLocaleString()}</td>
                  <td class="right">${shopCurrency} ${(i.quantity * i.price).toLocaleString()}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <div class="totals">
            <div class="totals-card">
              <div class="totals-row"><span>Subtotal</span><span>${shopCurrency} ${totalCost.toLocaleString()}</span></div>
              <div class="totals-row grand"><span>EST. TOTAL</span><span>${shopCurrency} ${totalCost.toLocaleString()}</span></div>
            </div>
          </div>
          <script>window.onload = function() { window.print(); setTimeout(window.close, 500); };</script>
        </body>
      </html>`;
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  const filteredNeeds = needs.filter(n => {
    const matchesSearch = (n.item || '').toLowerCase().includes(search.toLowerCase()) || (n.notes || '').toLowerCase().includes(search.toLowerCase());
    const matchesStatus = filterStatus === 'all' || n.status === filterStatus;
    const matchesDept = filterDept === 'all' || n.department === filterDept;
    const matchesType = filterType === 'all' || n.request_type === filterType;
    return matchesSearch && matchesStatus && matchesDept && matchesType;
  });

  const totalItems = listItems.length;
  const getListItemQuantity = (item) => parseFloat(item.suggested_quantity ?? item.quantity ?? 0) || 0;
  const getListItemTotal = (item) => {
    const savedTotal = Number(item.total_cost);
    return Number.isFinite(savedTotal) ? savedTotal : getListItemQuantity(item) * (parseFloat(item.price_per_unit) || 0);
  };
  const calculateListTotal = () => listItems.reduce((sum, item) => sum + getListItemTotal(item), 0);

  if (loading && !needs.length) return (
    <div className="h-[60vh] flex items-center justify-center">
      <Loader2 className="animate-spin text-[#A0604E]" size={32} />
    </div>
  );

  return (
    <div className="space-y-10 animate-in fade-in duration-500">
      {/* Print Overlay Styles */}
      <style>{`
        @media print {
          body { background: white !important; color: black !important; }
          aside, nav, header, button, .no-print, select { display: none !important; }
          .print-area { width: 100% !important; max-width: 100% !important; margin: 0 !important; border: none !important; box-shadow: none !important; padding: 0 !important; }
        }
      `}</style>

      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-[#F3F4F6] no-print">
        <div>
          <span className="text-[10px] font-black uppercase tracking-[0.4em] text-[#A0604E] block mb-2">Resource Procurement</span>
          <h1 className="text-3xl font-black text-[#1A1A1A] tracking-tight uppercase">Operational Needs</h1>
        </div>
        <div className="flex flex-wrap gap-3">
          {activeTab === 'requisitions' ? (
            <>
              <button onClick={() => {
                setNeedForm({ request_type: 'Purchase', item: '', quantity: 1, unit: 'pcs', department: 'General', urgency: 'Medium', estimated_price: 0, notes: '' });
                setNeedModal({ open: true, mode: 'add', data: null });
              }} className="btn-primary h-12 px-8 shadow-premium">
                <Plus size={18} /> NEW REQUEST
              </button>
            </>
          ) : activeTab === 'shopping-lists' ? (
            selectedList ? (
              <button onClick={() => setSelectedList(null)} className="btn-primary h-12 px-6 bg-slate-100 hover:bg-slate-200 text-slate-800 font-black uppercase text-[11px] tracking-widest flex items-center gap-2">
                <ArrowLeft size={16} /> BACK TO DIRECTORY
              </button>
            ) : (
              <button onClick={() => {
                setListForm({ name: '' });
                setListModal({ open: true, mode: 'add', data: null });
              }} className="btn-primary h-12 px-8 shadow-premium">
                <Plus size={18} /> CREATE NEW LIST
              </button>
            )
          ) : activeTab === 'planning-demo' ? (
            <span className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E8DED9] bg-[#FFFCFA] px-4 text-[10px] font-black uppercase tracking-[0.16em] text-[#A0604E]">
              <FlaskConical size={15} /> Demo preview · sample data
            </span>
          ) : (
            <button onClick={refreshReorderDraft} disabled={reorderRefreshing} className="btn-primary h-12 px-6 shadow-premium disabled:opacity-60">
              {reorderRefreshing ? <Loader2 size={16} className="animate-spin" /> : <ShoppingCart size={16} />}
              {reorderRefreshing ? 'SYNCING…' : 'SYNC LOW STOCK'}
            </button>
          )}
        </div>
      </div>

      {/* Tab Selector sub-navigation */}
      <div className="flex flex-wrap border-b border-[#F3F4F6] gap-5 md:gap-8 no-print">
        <button
          onClick={() => setActiveTab('requisitions')}
          className={`pb-4 text-xs font-black uppercase tracking-[0.2em] transition-all relative ${
            activeTab === 'requisitions' ? 'text-[#A0604E]' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          Requisitions
          {activeTab === 'requisitions' && (
            <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#A0604E] animate-in slide-in-from-left duration-250" />
          )}
        </button>
        <button
          onClick={() => {
            setActiveTab('shopping-lists');
            if (selectedList?.list_type === 'reorder') setSelectedList(null);
            fetchLists();
          }}
          className={`pb-4 text-xs font-black uppercase tracking-[0.2em] transition-all relative ${
            activeTab === 'shopping-lists' ? 'text-[#A0604E]' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          Shopping Lists (Procurement)
          {activeTab === 'shopping-lists' && (
            <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#A0604E] animate-in slide-in-from-left duration-250" />
          )}
        </button>
        <button
          onClick={() => {
            setActiveTab('reorder-draft');
            fetchReorderDraft();
          }}
          className={`pb-4 text-xs font-black uppercase tracking-[0.2em] transition-all relative ${activeTab === 'reorder-draft' ? 'text-[#A0604E]' : 'text-slate-400 hover:text-slate-600'}`}
        >
          Reorder Draft
          {activeTab === 'reorder-draft' && <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#A0604E] animate-in slide-in-from-left duration-250" />}
        </button>
        <button
          onClick={() => {
            setActiveTab('planning-demo');
            setSelectedList(null);
          }}
          className={`pb-4 text-xs font-black uppercase tracking-[0.16em] transition-all relative ${activeTab === 'planning-demo' ? 'text-[#A0604E]' : 'text-slate-400 hover:text-slate-600'}`}
          aria-label="Open stock count and demand planning demo"
        >
          <span className="inline-flex items-center gap-2"><FlaskConical size={14} /> Stock &amp; Demand <span className="rounded-full bg-[#F7EEEB] px-2 py-0.5 text-[8px] tracking-wider text-[#A0604E]">DEMO</span></span>
          {activeTab === 'planning-demo' && <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#A0604E] animate-in slide-in-from-left duration-250" />}
        </button>
      </div>

      {activeTab === 'planning-demo' && <NeedsPlanningDemo />}

      {/* ======================= TAB 1: REQUISITIONS ======================= */}
      {activeTab === 'requisitions' && (
        <div className="space-y-10 animate-in fade-in duration-300">
          {/* Advanced Filter Panel */}
          <div className="bg-white border border-[#F3F4F6] rounded-[32px] p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap gap-4 items-center">
              <div className="flex-1 min-w-[280px] flex items-center gap-3 bg-[#F9FAFB] border border-[#F3F4F6] rounded-2xl px-6 py-1">
                <Search className="text-[#9CA3AF]" size={18} />
                <input 
                  className="bg-transparent border-none focus:ring-0 w-full h-11 text-[14px] placeholder:text-[#9CA3AF]" 
                  placeholder="Filter requests..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap gap-3">
                <div className="flex flex-col">
                  <span className="text-[9px] font-black text-[#9CA3AF] uppercase ml-1 mb-1">Status</span>
                  <select className="bg-white border border-[#F3F4F6] rounded-xl px-4 h-11 text-[11px] font-black uppercase tracking-wider outline-none" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
                    <option value="all">All Statuses</option>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="ordered">Ordered</option>
                    <option value="fulfilled">Fulfilled</option>
                    <option value="dismissed">Dismissed</option>
                  </select>
                </div>

                <div className="flex flex-col">
                  <span className="text-[9px] font-black text-[#9CA3AF] uppercase ml-1 mb-1">Department</span>
                  <select className="bg-white border border-[#F3F4F6] rounded-xl px-4 h-11 text-[11px] font-black uppercase tracking-wider outline-none" value={filterDept} onChange={(e) => setFilterDept(e.target.value)}>
                    <option value="all">All Depts</option>
                    <option value="General">General</option>
                    <option value="Kitchen">Kitchen</option>
                    <option value="Spa">Spa</option>
                    <option value="Gym">Gym</option>
                    <option value="Supplies">Supplies</option>
                    <option value="Laundry">Laundry</option>
                    <option value="Accommodation">Accommodation</option>
                  </select>
                </div>

                <div className="flex flex-col">
                  <span className="text-[9px] font-black text-[#9CA3AF] uppercase ml-1 mb-1">Type</span>
                  <select className="bg-white border border-[#F3F4F6] rounded-xl px-4 h-11 text-[11px] font-black uppercase tracking-wider outline-none" value={filterType} onChange={(e) => setFilterType(e.target.value)}>
                    <option value="all">All Types</option>
                    <option value="Purchase">Purchase</option>
                    <option value="Maintenance">Maintenance</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Requisitions List Table */}
          <div className="system-card p-0 overflow-hidden shadow-sm">
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th className="px-6 py-4">Request Detail</th>
                    <th className="px-6 py-4">Department</th>
                    <th className="px-6 py-4">Urgency</th>
                    <th className="px-6 py-4">Price</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="text-right px-6 py-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {filteredNeeds.map(need => (
                    <tr key={need.id} className="hover:bg-[#F9FAFB] transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-start gap-4">
                          <div className="w-10 h-10 bg-[#FDF5F3] text-[#A0604E] rounded-xl flex items-center justify-center shrink-0">
                            {need.request_type === 'Maintenance' ? <Wrench size={20} /> : <ClipboardList size={20} />}
                          </div>
                          <div>
                            <span className="font-bold text-[#1A1A1A] block uppercase tracking-tight">{need.item}</span>
                            <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest block mb-1">
                              {need.quantity} {need.unit || 'pcs'} &bull; {need.request_type}
                            </span>
                            {need.notes && <p className="text-xs text-[#6B7280] italic max-w-sm mt-1">{need.notes}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="text-[11px] font-black text-[#6B7280] uppercase tracking-widest">{need.department || 'General'}</span>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`text-[9px] font-black uppercase tracking-[0.2em] px-2 py-1 rounded-lg ${
                          need.urgency === 'High' ? 'bg-[#FCEBEB] text-[#A32D2D]' : 
                          need.urgency === 'Medium' ? 'bg-[#FAEEDA] text-[#854F0B]' : 'bg-[#EAF3DE] text-[#3B6D11]'
                        }`}>
                          {need.urgency || 'Medium'}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <span className="text-sm font-black text-[#1A1A1A]">
                          KES {parseFloat(need.estimated_price || 0).toLocaleString()}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <span className={`text-[9px] font-black uppercase tracking-[0.2em] px-2.5 py-1 rounded-lg ${
                          need.status === 'fulfilled' ? 'bg-[#EAF3DE] text-[#3B6D11]' : 
                          need.status === 'ordered' ? 'bg-orange-50 text-orange-700' :
                          need.status === 'approved' ? 'bg-indigo-50 text-indigo-700' :
                          need.status === 'dismissed' ? 'bg-red-50 text-red-700' :
                          'bg-gray-100 text-gray-500'
                        }`}>
                          {need.status || 'pending'}
                        </span>
                      </td>
                      <td className="text-right px-6 py-4">
                        <div className="flex justify-end gap-1.5 items-center">
                          <button 
                            onClick={() => handleAddToShoppingList(need)} 
                            title="Add to Shopping List draft"
                            className="h-8 w-8 bg-[#FAEEDA] hover:bg-[#854F0B] hover:text-white text-[#854F0B] rounded-lg flex items-center justify-center transition-all shrink-0"
                          >
                            <ShoppingCart size={13} />
                          </button>
                          {(need.status === 'pending' || isAdmin) && (
                            <button 
                              onClick={() => triggerEditNeed(need)} 
                              title="Edit Requisition Details"
                              className="h-8 w-8 bg-amber-50 hover:bg-amber-100 text-[#BA7517] rounded-lg flex items-center justify-center transition-all shrink-0"
                            >
                              <Edit size={13} />
                            </button>
                          )}
                          {isAdmin && (
                            <>
                              {need.status === 'pending' && (
                                <button onClick={() => setStatusModal({ open: true, action: 'Approve', data: need })} className="h-8 px-2 bg-indigo-50 text-indigo-700 text-[9px] font-black uppercase tracking-widest rounded-lg hover:scale-105 transition-transform shrink-0">
                                  Approve
                                </button>
                              )}
                              {(need.status === 'approved' || need.status === 'pending') && (
                                <button onClick={() => setStatusModal({ open: true, action: 'Order', data: need })} className="h-8 px-2 bg-orange-50 text-orange-700 text-[9px] font-black uppercase tracking-widest rounded-lg hover:scale-105 transition-transform shrink-0">
                                  Order
                                </button>
                              )}
                              {need.status !== 'fulfilled' && need.status !== 'dismissed' && (
                                <button onClick={() => setStatusModal({ open: true, action: 'Fulfill', data: need })} className="h-8 px-2 bg-[#EAF3DE] text-[#3B6D11] text-[9px] font-black uppercase tracking-widest rounded-lg hover:scale-105 transition-transform shrink-0">
                                  Fulfill
                                </button>
                              )}
                              {need.status !== 'fulfilled' && need.status !== 'dismissed' && (
                                <button onClick={() => setStatusModal({ open: true, action: 'Dismiss', data: need })} className="h-8 px-2 bg-red-50 text-[#A32D2D] text-[9px] font-black uppercase tracking-widest rounded-lg hover:scale-105 transition-transform shrink-0">
                                  Dismiss
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredNeeds.length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-[#9CA3AF] uppercase text-[10px] font-black tracking-widest">No matching requests found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================= GENERATED LOW-STOCK REORDER DRAFT ======================= */}
      {activeTab === 'reorder-draft' && (
        <div className="space-y-8 animate-in fade-in duration-300 print-area">
          {!reorderDraftOpen ? (
            <div className="space-y-6">
              <form onSubmit={createReorderDraft} className="system-card flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between">
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-black text-[#1A1A1A]">Saved reorder drafts</h2>
                  <p className="mt-1 text-sm text-slate-600">Each draft is saved separately. Refreshing one draft won’t replace another.</p>
                  <label className="mt-4 block text-xs font-bold text-slate-500" htmlFor="new-reorder-draft-name">New draft name</label>
                  <input id="new-reorder-draft-name" className="input-field mt-1" maxLength={255} required placeholder="e.g. Kitchen weekly order" value={reorderDraftName} onChange={event => setReorderDraftName(event.target.value)} />
                </div>
                <button type="submit" disabled={submitting} className="btn-primary h-11 shrink-0"><Plus size={16} /> Create draft</button>
              </form>
              <div className="flex items-center gap-3 rounded-2xl border border-[#F3F4F6] bg-white px-4 shadow-sm">
                <Search className="shrink-0 text-slate-400" size={18} />
                <input className="h-12 w-full border-0 bg-transparent text-sm focus:ring-0" aria-label="Search saved reorder drafts" placeholder="Search draft names" value={reorderLibrarySearch} onChange={event => setReorderLibrarySearch(event.target.value)} />
              </div>
              {reorderLoading ? <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-[#A0604E]" size={30} /></div> : (
                <div className="system-card divide-y divide-slate-100 p-0">
                  {visibleReorderDrafts.map(draft => (
                    <button key={draft.id} type="button" onClick={() => openReorderDraft(draft)} className="flex w-full flex-col gap-3 p-5 text-left transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                      <span className="min-w-0"><span className="block truncate font-bold text-[#1A1A1A]">{draft.name}</span><span className="mt-1 block text-xs text-slate-500">{Number(draft.line_count || 0)} lines · Updated {draft.last_synced_at ? new Date(draft.last_synced_at).toLocaleString() : new Date(draft.created_at).toLocaleDateString()}</span></span>
                      <span className="flex items-center justify-between gap-4 sm:justify-end"><span className="text-sm font-bold tabular-nums text-slate-700">KES {Number(draft.estimated_total || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span><span className="rounded-full bg-amber-50 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-amber-700">{draft.status}</span><ArrowRight size={16} className="text-slate-400" /></span>
                    </button>
                  ))}
                  {visibleReorderDrafts.length === 0 && <p className="p-8 text-center text-sm text-slate-500">{reorderDrafts.length ? 'No draft names match your search.' : 'No saved reorder drafts yet. Create one above to get started.'}</p>}
                </div>
              )}
            </div>
          ) : (
          <>
          <div className="rounded-[28px] border border-[#E8DED9] bg-[#FFFCFA] p-6 md:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div>
              <span className="text-[10px] font-black uppercase tracking-[0.25em] text-[#A0604E]">Separate from manual shopping lists</span>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                <button type="button" onClick={() => fetchReorderDraft()} className="inline-flex items-center gap-1 self-start text-xs font-bold text-[#A0604E]"><ArrowLeft size={15} /> All drafts</button>
                <input aria-label="Draft name" className="input-field max-w-xl font-bold" maxLength={255} value={reorderList?.name || ''} onChange={event => setReorderList(prev => ({ ...prev, name: event.target.value }))} />
                <button type="button" onClick={saveReorderDraftName} className="btn-secondary h-10 shrink-0">Save name</button>
              </div>
              <p className="mt-2 max-w-2xl text-sm text-slate-600">Review system suggestions, add registered items from any department, or add a one-time custom line. Refresh affects only this draft and preserves your edits and exclusions.</p>
              {reorderList?.last_synced_at && <p className="mt-2 text-xs text-slate-400">Last synced {new Date(reorderList.last_synced_at).toLocaleString()}</p>}
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button onClick={openInventoryPicker} className="btn-secondary h-12 px-5"><Package size={15} /> Add inventory</button>
              <button onClick={handleShareReorderWhatsApp} disabled={!reorderList?.items?.some(item => Number(item.is_included) !== 0 && !item.purchased)} className="h-12 px-5 rounded-xl bg-[#25D366] text-white text-[10px] font-black uppercase tracking-widest flex items-center gap-2 hover:bg-[#1DB954] transition-all disabled:opacity-50 disabled:cursor-not-allowed">
                <Share2 size={15} /> Share to WhatsApp
              </button>
              <button onClick={handleDownloadReorderPDF} disabled={!reorderList?.items?.some(item => Number(item.is_included) !== 0 && !item.purchased)} className="h-12 px-5 rounded-xl bg-white text-[#1A1A1A] border border-[#E5E7EB] text-[10px] font-black uppercase tracking-widest flex items-center gap-2 hover:bg-[#F9FAFB] transition-all disabled:opacity-50 disabled:cursor-not-allowed">
                <FileText size={15} /> Download PDF
              </button>
              <button onClick={refreshReorderDraft} disabled={reorderRefreshing} className="btn-primary h-12 px-5 shadow-premium disabled:opacity-60">
                {reorderRefreshing ? <Loader2 size={16} className="animate-spin" /> : <ShoppingCart size={16} />}
                {reorderRefreshing ? 'SYNCING…' : 'SYNC INVENTORY'}
              </button>
            </div>
          </div>
          {reorderLoading ? <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-[#A0604E]" size={30} /></div> : (
            <>
              {reorderCandidates.length === 0 && <div className="system-card p-6 text-sm text-slate-600">No eligible items are currently below their reorder minimum. Items must be marked as stocked and have automatic reorder enabled with a minimum and target.</div>}
              <div className="system-card p-0 overflow-hidden shadow-sm">
                 <div className="space-y-4 border-b border-gray-100 p-5">
                   <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                     <h3 className="text-sm font-black uppercase tracking-widest">Review draft items</h3>
                     <div className="flex flex-wrap items-center gap-2">
                       <label className="sr-only" htmlFor="reorder-department-filter">Filter reorder draft by department</label>
                       <select id="reorder-department-filter" value={reorderDepartment} onChange={event => setReorderDepartment(event.target.value)} className="input-field h-10 min-w-[160px] py-1 text-xs">
                         <option value="all">All departments</option>
                         {reorderDepartments.map(department => <option key={department} value={department}>{department}</option>)}
                       </select>
                       <button type="button" onClick={() => setAllVisibleReorderIncluded(true)} className="btn-secondary h-10 px-3 text-xs">Include visible</button>
                       <button type="button" onClick={() => setAllVisibleReorderIncluded(false)} className="btn-secondary h-10 px-3 text-xs">Remove visible</button>
                       <label className="flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={showExcludedReorderLines} onChange={event => setShowExcludedReorderLines(event.target.checked)} /> Show removed</label>
                     </div>
                   </div>
                   <div className="flex items-center gap-3 rounded-xl border border-slate-200 px-3">
                     <Search className="shrink-0 text-slate-400" size={17} />
                     <input className="h-10 w-full border-0 bg-transparent text-sm focus:ring-0" aria-label="Search items in this draft" placeholder="Search this draft by item, department, unit, or note" value={reorderSearch} onChange={event => setReorderSearch(event.target.value)} />
                     <span className="shrink-0 text-xs font-bold text-slate-500">{visibleReorderItems.length} lines</span>
                   </div>
                 </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left"><thead><tr><th className="px-5 py-3">Item</th><th className="px-5 py-3">Department</th><th className="px-5 py-3">Quantity</th><th className="px-5 py-3">Unit</th><th className="px-5 py-3">Reason / Notes</th><th className="px-5 py-3 text-right">Actions</th></tr></thead>
                    <tbody className="divide-y divide-gray-100">
                       {visibleReorderItems.map(item => <tr key={item.id} className={Number(item.is_included) === 0 ? 'opacity-55' : ''}>
                         <td className="px-5 py-4 font-bold"><label className="flex items-center gap-3"><input aria-label={`${Number(item.is_included) === 0 ? 'Include' : 'Remove'} ${item.name}`} type="checkbox" checked={Number(item.is_included) !== 0} disabled={!!item.purchased} onChange={event => setReorderLineIncluded(item, event.target.checked)} /><span>{item.name}{item.is_manual ? <span className="ml-2 text-[9px] text-slate-400 uppercase">Manual</span> : null}</span></label></td>
                        <td className="px-5 py-4 text-xs uppercase text-slate-500">{item.department}</td>
                        <td className="px-5 py-4">{item.suggested_quantity}</td><td className="px-5 py-4">{item.unit}</td>
                        <td className="px-5 py-4 text-xs text-slate-500">{item.notes || 'Added manually'}</td>
                        <td className="px-5 py-4"><div className="flex justify-end gap-2">
                           {!item.purchased && <><button type="button" onClick={() => triggerEditItem(item)} title="Edit line" aria-label={`Edit ${item.name}`} className="h-10 min-w-10 rounded-lg bg-amber-50 px-3 text-amber-700 flex items-center justify-center"><Edit size={14} /><span className="ml-1 text-xs font-semibold">Edit</span></button><button type="button" onClick={() => setReorderLineIncluded(item, false)} title="Remove from draft" aria-label={`Remove ${item.name} from draft`} className="h-10 min-w-10 rounded-lg bg-red-50 px-3 text-red-600 flex items-center justify-center"><Trash2 size={14} /><span className="ml-1 text-xs font-semibold">Remove</span></button>{Number(item.is_included) !== 0 && <button onClick={() => setPurchaseModal({ open: true, listId: reorderList.id, item })} title="Record purchase and restock" className="h-10 px-3 rounded-lg bg-green-50 text-green-700 text-xs font-black uppercase">Received</button>}</>}
                          {item.purchased && <span className="text-[9px] font-black uppercase text-green-700">Restocked</span>}
                        </div></td>
                      </tr>)}
                      {visibleReorderItems.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-sm text-slate-400">{reorderSearch ? 'No draft lines match your search.' : reorderDepartment !== 'all' ? `No items in ${reorderDepartment}.` : 'Refresh low-stock suggestions or add an item from inventory.'}</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
              <form onSubmit={addReorderLine} className="system-card p-6 grid gap-3 md:grid-cols-2 xl:grid-cols-6 items-end">
                <div className="md:col-span-2"><label className="text-xs font-bold text-slate-500">Custom one-time item</label><input className="input-field mt-1" required placeholder="Item or cash note" value={reorderAddForm.name} onChange={e => setReorderAddForm({ ...reorderAddForm, name: e.target.value })} /></div>
                <div><label className="text-xs font-bold text-slate-500">Department</label><input className="input-field mt-1" value={reorderAddForm.department} onChange={e => setReorderAddForm({ ...reorderAddForm, department: e.target.value })} /></div>
                <div><label className="text-xs font-bold text-slate-500">Quantity</label><input type="number" step="0.001" min="0.001" className="input-field mt-1" value={reorderAddForm.quantity} onChange={e => setReorderAddForm({ ...reorderAddForm, quantity: e.target.value })} /></div>
                <div><label className="text-xs font-bold text-slate-500">Unit</label><input className="input-field mt-1" value={reorderAddForm.unit} onChange={e => setReorderAddForm({ ...reorderAddForm, unit: e.target.value })} /></div>
                <div><label className="text-xs font-bold text-slate-500">Estimated unit price</label><input type="number" step="0.01" min="0" className="input-field mt-1" value={reorderAddForm.price_per_unit} onChange={e => setReorderAddForm({ ...reorderAddForm, price_per_unit: e.target.value })} /></div>
                <div className="md:col-span-2 xl:col-span-5"><label className="text-xs font-bold text-slate-500">Notes</label><input className="input-field mt-1" value={reorderAddForm.notes} onChange={e => setReorderAddForm({ ...reorderAddForm, notes: e.target.value })} placeholder="Optional details" /></div>
                <button className="btn-primary h-11"><Plus size={15} /> Add custom line</button>
              </form>
            </>
          )}
          </>
          )}
        </div>
      )}

      {/* ======================= TAB 2: MANUAL SHOPPING LISTS ======================= */}
      {activeTab === 'shopping-lists' && (
        <div className="space-y-10 animate-in fade-in duration-300 print-area">
          {listsLoading ? (
            <div className="py-20 flex justify-center">
              <Loader2 className="animate-spin text-[#A0604E]" size={32} />
            </div>
          ) : !selectedList ? (
            /* DIRECTORY VIEW: LIST ALL REQUISITION LISTS */
            <div className="system-card p-0 overflow-hidden shadow-sm">
              <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-white">
                <h2 className="text-sm font-black uppercase tracking-[0.2em] text-[#1A1A1A]">Historical Shopping Records</h2>
                <span className="text-xs text-slate-400 font-bold uppercase">{lists.length} Lists Saved</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr>
                      <th className="px-6 py-4">Shopping List Name</th>
                      <th className="px-6 py-4">Current Status</th>
                      <th className="px-6 py-4">Date Created</th>
                      <th className="text-right px-6 py-4">Action Options</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {lists.map(list => (
                      <tr 
                        key={list.id} 
                        onClick={() => selectList(list)}
                        className="hover:bg-slate-50/50 cursor-pointer transition-all"
                      >
                        <td className="px-6 py-5">
                          <div className="flex items-center gap-3">
                            <Folder className="text-[#A0604E]" size={18} />
                            <span className="font-bold text-[#1A1A1A] uppercase tracking-tight text-[14px]">{list.name}</span>
                          </div>
                        </td>
                        <td className="px-6 py-5">
                          {list.status === 'Completed' && (
                            <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest bg-[#EAF3DE] text-[#3B6D11] px-2.5 py-1 rounded-lg">
                              <CheckCircle2 size={10} /> FULFILLED
                            </span>
                          )}
                          {list.status === 'Ordered' && (
                            <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest bg-orange-50 text-orange-700 px-2.5 py-1 rounded-lg">
                              <Clock size={10} /> ORDERED
                            </span>
                          )}
                          {list.status === 'Draft' && (
                            <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest bg-blue-50 text-blue-700 px-2.5 py-1 rounded-lg">
                              <Folder size={10} /> DRAFT
                            </span>
                          )}
                          {list.status === 'Archived' && (
                            <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-widest bg-gray-100 text-gray-400 px-2.5 py-1 rounded-lg">
                              <Archive size={10} /> ARCHIVED
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-5">
                          <span className="text-xs font-semibold text-slate-500">
                            {new Date(list.created_at).toLocaleString()}
                          </span>
                        </td>
                        <td className="text-right px-6 py-5" onClick={e => e.stopPropagation()}>
                          <div className="flex justify-end gap-3">
                            <button
                              onClick={() => {
                                setListForm({ name: list.name });
                                setListModal({ open: true, mode: 'edit', data: list });
                              }}
                              className="text-xs font-black uppercase tracking-wider text-slate-400 hover:text-[#A0604E] px-2 py-1"
                            >
                              Rename
                            </button>
                            <button
                              onClick={() => setDeleteListModal({ open: true, data: list })}
                              className="text-red-500 hover:text-red-700 p-1"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {lists.length === 0 && (
                      <tr>
                        <td colSpan={4} className="text-center py-20 text-[#9CA3AF] uppercase text-[10px] font-black tracking-widest">
                          No active procurement shopping lists recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* DETAILED WORKSPACE VIEW FOR SELECTED LIST */
            <div className="bg-white border border-[#F3F4F6] rounded-[32px] p-8 space-y-8 shadow-sm print:border-none print:shadow-none print:p-0">
              {/* Back to Lists trigger */}
              <button 
                onClick={() => setSelectedList(null)} 
                className="text-xs font-black text-slate-400 uppercase tracking-widest hover:text-[#A0604E] flex items-center gap-2 mb-4 no-print"
              >
                <ArrowLeft size={14} /> Back to All Lists
              </button>

              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-gray-100 pb-6 print:border-b-2 print:pb-4">
                <div>
                  <h2 className="text-2xl font-black text-[#1A1A1A] uppercase tracking-tight print:text-3xl">{selectedList.name}</h2>
                  <p className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest mt-1 print:text-black">
                    Procurement List Ledger &bull; Created: {new Date(selectedList.created_at).toLocaleDateString()}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 no-print">
                  <div className="flex items-center gap-2">
                    <span className="text-[9px] font-black text-slate-400 uppercase">Status:</span>
                    <select 
                      className="bg-[#F9FAFB] border border-[#F3F4F6] rounded-xl px-3 h-10 text-[10px] font-black uppercase tracking-wider outline-none cursor-pointer"
                      value={selectedList.status}
                      onChange={e => handleUpdateListStatus(e.target.value)}
                    >
                      <option value="Draft">Draft</option>
                      <option value="Ordered">Ordered</option>
                      <option value="Completed">Completed</option>
                      <option value="Archived">Archived</option>
                    </select>
                  </div>

                  <button 
                    onClick={handleDownloadListPDF}
                    className="h-10 px-4 bg-gray-50 border border-gray-100 rounded-xl text-[10px] font-black uppercase tracking-widest text-[#1A1A1A] flex items-center gap-2 hover:bg-gray-100"
                  >
                    <Download size={14} /> Download PDF
                  </button>
                </div>
              </div>



              {/* Add New Item Inline Form */}
              <form onSubmit={handleSaveItem} className="bg-[#FAF9F7] p-6 rounded-[24px] border border-[#E0DBD6] space-y-4 no-print">
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#A0604E] block">Add Item to List</span>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase tracking-widest text-[#9CA3AF]">Item Name</label>
                    <input 
                      type="text" 
                      className="input-field h-11" 
                      placeholder="e.g. Bulk Rice" 
                      value={itemForm.name}
                      onChange={e => setItemForm({...itemForm, name: e.target.value})}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase tracking-widest text-[#9CA3AF]">Department</label>
                    <select 
                      className="input-field h-11 cursor-pointer" 
                      value={itemForm.department}
                      onChange={e => setItemForm({...itemForm, department: e.target.value})}
                    >
                      <option value="General">General</option>
                      <option value="Kitchen">Kitchen</option>
                      <option value="Spa">Spa</option>
                      <option value="Gym">Gym</option>
                      <option value="Supplies">Supplies</option>
                      <option value="Laundry">Laundry</option>
                      <option value="Accommodation">Accommodation</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase tracking-widest text-[#9CA3AF]">Qty</label>
                    <div className="flex gap-2">
                      <input 
                        type="number" 
                        className="input-field h-11 w-24 shrink-0" 
                      value={itemForm.quantity}
                      onChange={e => setItemForm({...itemForm, quantity: e.target.value})}
                        required
                        min="0.01"
                        step="0.01"
                      />
                      <input 
                        type="text" 
                        className="input-field h-11" 
                        placeholder="pcs, kg, box" 
                        value={itemForm.unit}
                        onChange={e => setItemForm({...itemForm, unit: e.target.value})}
                        required
                      />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase tracking-widest text-[#9CA3AF]">Est. Unit Price (KES)</label>
                    <input 
                      type="number" 
                      className="input-field h-11" 
                      placeholder="0.00" 
                      value={itemForm.price_per_unit}
                      onChange={e => setItemForm({...itemForm, price_per_unit: e.target.value})}
                      required
                      min="0"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase tracking-widest text-[#9CA3AF]">Item Notes (Optional)</label>
                    <input 
                      type="text" 
                      className="input-field h-11" 
                      placeholder="e.g. Brand preference..." 
                      value={itemForm.notes}
                      onChange={e => setItemForm({...itemForm, notes: e.target.value})}
                    />
                  </div>
                  <button type="submit" disabled={submitting} className="btn-primary h-11 w-full uppercase tracking-widest text-[10px] font-black shadow-premium">
                    {submitting ? 'Adding...' : 'Add Item to List'}
                  </button>
                </div>
              </form>

              {/* Shopping List Items Table */}
              {itemsLoading ? (
                <div className="py-20 flex justify-center"><Loader2 className="animate-spin text-[#A0604E]" size={24} /></div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left print:text-xs">
                    <thead>
                      <tr className="border-b border-gray-100 print:border-b-2">
                        <th className="py-4">Item Description</th>
                        <th className="py-4">Department</th>
                        <th className="py-4">Qty</th>
                        <th className="py-4">Est. Price</th>
                        <th className="py-4 text-right">Total (KES)</th>
                        <th className="py-4 text-right no-print">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {listItems.map(item => (
                        <tr key={item.id} className={`transition-colors ${item.purchased ? 'bg-green-50/40 hover:bg-green-50/60' : 'hover:bg-gray-50/50'}`}>
                          <td className="py-4 font-bold text-[#1A1A1A] uppercase tracking-tight flex items-center gap-2">
                            {item.purchased ? (
                              <CheckCircle className="text-green-600 shrink-0" size={16} />
                            ) : (
                              <button
                                onClick={() => {
                                  setPurchaseModal({ open: true, listId: selectedList.id, item });
                                  setPricePaid(item.price_per_unit || 0);
                                  setPurchaseNotes('');
                                  setPurchaseDate(new Date().toISOString().split('T')[0]);
                                  setCustomDateEnabled(false);
                                }}
                                className="w-5 h-5 rounded-full border-2 border-slate-300 hover:border-slate-500 shrink-0 flex items-center justify-center transition-colors group cursor-pointer"
                                title="Log Purchase"
                              >
                                <div className="w-2.5 h-2.5 rounded-full bg-slate-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                              </button>
                            )}
                            <div>
                              <span className={item.purchased ? 'line-through text-slate-400 font-medium' : ''}>{item.name}</span>
                              {item.notes && (
                                <span className="text-[10px] text-slate-500 font-bold block mt-0.5 normal-case tracking-normal">
                                  Note: {item.notes}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-4 text-[11px] font-black text-slate-400 uppercase tracking-widest">{item.department || 'General'}</td>
                          <td className="py-4">
                            <span className="font-black text-[15px]">{item.suggested_quantity || item.quantity}</span> <span className="text-[10px] font-bold text-slate-400 uppercase">{item.unit || 'pcs'}</span>
                          </td>
                          <td className="py-4 font-semibold text-slate-600">
                            KES {parseFloat(item.price_per_unit || 0).toLocaleString()}
                          </td>
                          <td className="py-4 font-black text-right text-[#1A1A1A]">
                            {item.purchased ? (
                              <div className="text-right">
                                <span className="text-[9px] font-black uppercase tracking-widest text-green-600 block">PAID TOTAL</span>
                                <span className="text-green-700 text-sm">KES {parseFloat((item.actual_price_paid || item.price_paid || 0) * (item.suggested_quantity || item.quantity || 1)).toLocaleString()}</span>
                              </div>
                            ) : (
                            <span>KES {getListItemTotal(item).toLocaleString()}</span>
                            )}
                          </td>
                          <td className="py-4 text-right no-print">
                            <div className="flex justify-end gap-2">
                              {!item.purchased ? (
                                <>
                                  <button 
                                    onClick={() => triggerEditItem(item)}
                                    className="w-8 h-8 flex items-center justify-center bg-amber-50 text-[#BA7517] hover:bg-amber-100 rounded-full transition-transform"
                                    title="Edit Item"
                                  >
                                    <Edit size={14} />
                                  </button>
                                  <button 
                                    onClick={() => setDeleteItemModal({ open: true, data: item })}
                                    className="w-8 h-8 flex items-center justify-center bg-red-50 text-red-600 hover:text-red-700 rounded-full transition-transform"
                                    title="Delete Item"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </>
                              ) : (
                                <span className="text-[9px] font-black uppercase tracking-[0.15em] bg-[#EAF3DE] text-[#3B6D11] px-2.5 py-1 rounded-lg">RESTOCKED</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {listItems.length === 0 && (
                        <tr>
                          <td colSpan={6} className="text-center py-12 text-[#9CA3AF] uppercase text-[10px] font-black tracking-widest">
                            No items added to this procurement list yet.
                          </td>
                        </tr>
                      )}
                      {listItems.length > 0 && (
                        <tr className="bg-[#FAF9F7] border-t-2 border-[#E0DBD6]">
                          <td colSpan={4} className="py-5 font-black text-right uppercase tracking-widest text-xs text-[#1A1A1A]">Shopping List Total</td>
                          <td className="py-5 font-black text-right text-[#A0604E] text-lg">KES {calculateListTotal().toLocaleString()}</td>
                          <td className="no-print" />
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Totals Panel bottom banner */}
              <div className="bg-[#F9FAFB] rounded-[24px] p-6 flex flex-col md:flex-row justify-between items-center gap-4 print:bg-white print:border-t-2 print:rounded-none">
                <div className="text-center md:text-left">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">Total Procurement Cost</span>
                  <p className="text-[11px] text-slate-500 font-medium">Summed value of all active list lines</p>
                </div>
                <div className="text-2xl font-black text-[#A0604E] tracking-tighter print:text-black">
                  KES {calculateListTotal().toLocaleString()}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/*                       SHARED MODALS                          */}
      {/* ============================================================ */}

      {/* Log Requisition Form Modal */}
      <Modal isOpen={needModal.open} onClose={() => setNeedModal({ ...needModal, open: false })} title={needModal.mode === 'add' ? 'Log Request' : 'Modify Request'}>
        <form onSubmit={handleSaveNeed} className="space-y-6">
          <div className="grid grid-cols-2 gap-6">
            <div className="space-y-1.5 col-span-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Type</label>
              <select className="input-field cursor-pointer" value={needForm.request_type} onChange={e => setNeedForm({...needForm, request_type: e.target.value})}>
                <option value="Purchase">Purchase Request</option>
                <option value="Maintenance">Maintenance Request</option>
              </select>
            </div>

            <div className="space-y-1.5 col-span-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Item Name</label>
              <input className="input-field" value={needForm.item} onChange={e => setNeedForm({...needForm, item: e.target.value})} required placeholder="e.g. Bulk laundry soap" />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Quantity</label>
              <input type="number" className="input-field" value={needForm.quantity} onChange={e => setNeedForm({...needForm, quantity: parseFloat(e.target.value)})} required />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Unit</label>
              <input className="input-field" value={needForm.unit} onChange={e => setNeedForm({...needForm, unit: e.target.value})} required placeholder="pcs, liters, boxes" />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Department</label>
              <select className="input-field cursor-pointer" value={needForm.department} onChange={e => setNeedForm({...needForm, department: e.target.value})}>
                <option>General</option>
                <option>Kitchen</option>
                <option>Spa</option>
                <option>Gym</option>
                <option>Supplies</option>
                <option>Laundry</option>
                <option>Accommodation</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Urgency</label>
              <select className="input-field cursor-pointer" value={needForm.urgency} onChange={e => setNeedForm({...needForm, urgency: e.target.value})}>
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
              </select>
            </div>

            <div className="space-y-1.5 col-span-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Estimated Price (KES)</label>
              <input type="number" className="input-field" value={needForm.estimated_price} onChange={e => setNeedForm({...needForm, estimated_price: parseFloat(e.target.value)})} required />
            </div>

            <div className="space-y-1.5 col-span-2">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Notes / Details</label>
              <textarea className="input-field py-4 min-h-[100px]" value={needForm.notes} onChange={e => setNeedForm({...needForm, notes: e.target.value})} placeholder="Specify links, model details, or priority justifications..." />
            </div>
          </div>
          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black">SAVE REQUEST</button>
        </form>
      </Modal>

      {/* Administrative Requisition Transition Modal */}
      <Modal isOpen={statusModal.open} onClose={() => setStatusModal({ open: false, action: '', data: null })} title={`${statusModal.action} Requisition`}>
        <div className="space-y-8 text-center py-4">
          <div className="w-20 h-20 bg-orange-50 text-orange-600 rounded-full flex items-center justify-center mx-auto animate-bounce">
            <CheckCircle2 size={40} />
          </div>
          <div className="space-y-4">
            <h3 className="text-xl font-black text-[#1A1A1A] uppercase tracking-tight">{statusModal.action} Request?</h3>
            <p className="text-[14px] text-slate-500 mt-2">
              Confirming will transition <strong>{statusModal.data?.item}</strong> state.
            </p>
            <div className="space-y-1.5 text-left">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Administrative Notes (Reason / Feedback)</label>
              <textarea 
                className="input-field min-h-[80px] py-3 text-sm" 
                value={adminNotes} 
                onChange={e => setAdminNotes(e.target.value)} 
                placeholder="Provide reasoning or action details (this will be emailed to the requesting staff member)..."
              />
            </div>
          </div>
          <div className="flex gap-4">
            <button onClick={() => setStatusModal({ open: false, action: '', data: null })} className="btn-secondary flex-1 h-14">Cancel</button>
            <button onClick={handleUpdateStatus} disabled={submitting} className="btn-primary flex-1 h-14 uppercase tracking-wider">Confirm</button>
          </div>
        </div>
      </Modal>      {/* Requisitions Database Sourcing List Selector Modal */}
      <Modal isOpen={addToListModal.open} onClose={() => setAddToListModal({ ...addToListModal, open: false })} title="Add Request to Procurement List">
        <div className="space-y-6">
          {addToListModal.need && (
            <div className="bg-[#FAF7F2] p-5 rounded-2xl border border-[#FAEEDA] space-y-3">
              <span className="text-[9px] font-black uppercase tracking-widest text-[#A0604E] block">Target Request Details</span>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="text-[8px] font-black uppercase tracking-widest text-[#9CA3AF] block mb-0.5">Item Description</span>
                  <span className="text-xs font-black text-[#1A1A1A] uppercase tracking-tight">{addToListModal.need.item}</span>
                </div>
                <div>
                  <span className="text-[8px] font-black uppercase tracking-widest text-[#9CA3AF] block mb-0.5">Department Module</span>
                  <span className="text-xs font-black text-[#854F0B] uppercase tracking-tight">{addToListModal.need.department}</span>
                </div>
                <div>
                  <span className="text-[8px] font-black uppercase tracking-widest text-[#9CA3AF] block mb-0.5">Required Quantity</span>
                  <span className="text-xs font-black text-[#1A1A1A]">{addToListModal.need.quantity} {addToListModal.need.unit}</span>
                </div>
                <div>
                  <span className="text-[8px] font-black uppercase tracking-widest text-[#9CA3AF] block mb-0.5">Est. Price per Unit</span>
                  <span className="text-xs font-black text-[#1A1A1A]">KES {(parseFloat(addToListModal.need.estimated_price) || 0).toLocaleString()}</span>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-4">
            {/* Conditional Dropdown Selection */}
            {!addToListModal.isCreatingNew ? (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] block mb-1">Select Active Procurement List</label>
                <select 
                  className="input-field cursor-pointer h-12 text-sm font-semibold text-[#1A1A1A]"
                  value={addToListModal.listId}
                  onChange={e => {
                    if (e.target.value === 'NEW') {
                      setAddToListModal(prev => ({
                        ...prev,
                        isCreatingNew: true,
                        newListName: `${prev.need?.department || 'General'} Restock Run - ${new Date().toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`
                      }));
                    } else {
                      setAddToListModal(prev => ({ ...prev, listId: e.target.value }));
                    }
                  }}
                >
                  {lists.filter(l => l.status === 'Draft' || l.status === 'Ordered').map(list => (
                    <option key={list.id} value={list.id}>{list.name} ({list.status})</option>
                  ))}
                  <option value="NEW" className="font-bold text-[#A0604E]">+ Create a Brand New List...</option>
                </select>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] block mb-1">New Procurement List Name</label>
                  <input 
                    type="text"
                    className="input-field h-12 text-sm font-semibold text-[#1A1A1A]"
                    placeholder="e.g. May Food Sourcing Run..."
                    value={addToListModal.newListName}
                    onChange={e => setAddToListModal(prev => ({ ...prev, newListName: e.target.value }))}
                    autoFocus
                  />
                </div>
                {lists.filter(l => l.status === 'Draft' || l.status === 'Ordered').length > 0 && (
                  <button 
                    type="button"
                    onClick={() => setAddToListModal(prev => ({ ...prev, isCreatingNew: false }))}
                    className="text-[10px] font-black uppercase tracking-widest text-[#A0604E] hover:underline block"
                  >
                    ← Select an existing active list
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex gap-4 pt-4 border-t border-slate-100">
            <button 
              type="button"
              onClick={() => setAddToListModal({ open: false, need: null, listId: '', newListName: '', isCreatingNew: false })} 
              className="btn-secondary flex-1 h-12 text-xs font-black uppercase tracking-widest"
              disabled={submitting}
            >
              Cancel
            </button>
            <button 
              type="button"
              onClick={handleConfirmAddToList} 
              disabled={submitting} 
              className="btn-primary flex-1 h-12 text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2"
            >
              {submitting ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Adding...
                </>
              ) : (
                'Confirm Add'
              )}
            </button>
          </div>
        </div>
      </Modal>

      {/* Create / Rename Procurement Shopping List Modal */}
      <Modal isOpen={listModal.open} onClose={() => setListModal({ ...listModal, open: false })} title={listModal.mode === 'add' ? 'Create Procurement List' : 'Rename Procurement List'}>
        <form onSubmit={handleSaveList} className="space-y-6">
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">List Name / Target Title</label>
            <input 
              className="input-field" 
              value={listForm.name} 
              onChange={e => setListForm({...listForm, name: e.target.value})} 
              required 
              placeholder="e.g. May Food Procurement" 
              autoFocus 
            />
          </div>
          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black shadow-premium">
            {submitting ? 'Processing...' : 'Confirm List'}
          </button>
        </form>
      </Modal>

      {/* Buy / Purchase Prompt Modal */}
      <Modal isOpen={purchaseModal.open} onClose={() => { setPurchaseModal({ open: false, listId: null, item: null }); setCustomDateEnabled(false); }} title="Log Item Purchase">
        <form onSubmit={handleConfirmPurchase} className="space-y-6">
          <div className="space-y-1 bg-[#F9FAFB] p-5 rounded-2xl border border-[#F3F4F6]">
            <span className="text-[9px] font-black uppercase tracking-[0.2em] text-[#9CA3AF]">Procured Line Item</span>
            <div className="font-bold text-[#1A1A1A] uppercase tracking-tight">{purchaseModal.item?.name}</div>
            <div className="text-xs text-slate-500 mt-1">
              Quantity to auto-restock: <span className="font-bold text-[#1A1A1A]">{purchaseModal.item?.suggested_quantity || purchaseModal.item?.quantity} {purchaseModal.item?.unit}</span> inside the <span className="font-bold text-[#1A1A1A]">{purchaseModal.item?.department}</span> inventory module.
            </div>
          </div>
          
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Actual Price Paid per Unit (KES)</label>
            <div className="relative">
              <input 
                type="number" 
                step="0.01" 
                className="input-field pl-12 font-black text-lg h-14" 
                value={pricePaid} 
                onChange={e => setPricePaid(e.target.value)} 
                required 
                min="0" 
                placeholder="0.00" 
                autoFocus
              />
              <span className="absolute left-4 top-1/2 -translate-y-1/2 font-black text-slate-400 text-sm">KES</span>
            </div>
            <p className="text-[11px] text-slate-400 font-medium ml-1">Defaulted to target budget price. Correct this value to log exact ledger cost.</p>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <label className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">Purchase Date</label>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" className="rounded border-slate-300 text-[#A0604E] focus:ring-[#A0604E] h-3.5 w-3.5" checked={customDateEnabled} onChange={e => setCustomDateEnabled(e.target.checked)} />
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Edit Date</span>
              </label>
            </div>
            
            {customDateEnabled ? (
              <div className="relative animate-in fade-in zoom-in-95 duration-150">
                <input type="date" className="input-field h-14 pl-12" value={purchaseDate} onChange={e => setPurchaseDate(e.target.value)} max={new Date().toISOString().split('T')[0]} required />
                <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 text-[#9CA3AF]" size={18} />
              </div>
            ) : (
              <div className="p-4 bg-[#F9FAFB] rounded-xl flex items-center gap-3 border border-slate-100">
                <Clock className="text-[#9CA3AF]" size={18} />
                <span className="text-[11px] font-black text-[#9CA3AF] uppercase tracking-widest">Date will be recorded as today automatically.</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Transaction notes / Reference (Optional)</label>
            <textarea 
              className="input-field py-3 min-h-[80px]" 
              placeholder="e.g. Purchased from Iten Supermarket, receipt #425" 
              value={purchaseNotes}
              onChange={e => setPurchaseNotes(e.target.value)}
            />
          </div>

          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black flex items-center justify-center gap-2">
            {submitting ? <Loader2 className="animate-spin" size={18} /> : 'Complete Transaction & Restock'}
          </button>
        </form>
      </Modal>

      {/* Edit Shopping List Item Modal */}
      <Modal isOpen={editItemModal.open} onClose={() => setEditItemModal({ open: false, data: null })} title="Edit Shopping List Item">
        <form onSubmit={handleEditItem} className="space-y-6">
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Item Name</label>
            <input 
              className="input-field" 
              value={editItemForm.name} 
              onChange={e => setEditItemForm({...editItemForm, name: e.target.value})} 
              required 
              placeholder="e.g. Bulk Rice" 
              autoFocus 
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Department</label>
              <select 
                className="input-field cursor-pointer"
                value={editItemForm.department}
                onChange={e => setEditItemForm({...editItemForm, department: e.target.value})}
              >
                <option value="General">General</option>
                <option value="Kitchen">Kitchen</option>
                <option value="Spa">Spa</option>
                <option value="Gym">Gym</option>
                <option value="Supplies">Supplies</option>
                <option value="Laundry">Laundry</option>
                <option value="Accommodation">Accommodation</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Est. Unit Price (KES)</label>
              <input 
                type="number" 
                className="input-field" 
                value={editItemForm.price_per_unit} 
                onChange={e => setEditItemForm({...editItemForm, price_per_unit: e.target.value})}
                min="0"
                required 
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Quantity</label>
              <input 
                type="number" 
                className="input-field" 
                value={editItemForm.quantity} 
                onChange={e => setEditItemForm({...editItemForm, quantity: e.target.value})}
                min="0.01"
                step="0.01"
                required 
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Unit</label>
              <input 
                className="input-field" 
                value={editItemForm.unit} 
                onChange={e => setEditItemForm({...editItemForm, unit: e.target.value})} 
                required 
                placeholder="e.g. kg, box, pcs" 
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] ml-1">Item Notes (Brand preference, details)</label>
            <input 
              className="input-field" 
              value={editItemForm.notes} 
              onChange={e => setEditItemForm({...editItemForm, notes: e.target.value})} 
              placeholder="e.g. Hostess brand preferable" 
            />
          </div>

          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black shadow-premium">
            {submitting ? 'Saving Changes...' : 'Save Changes'}
          </button>
        </form>
      </Modal>

      <DeleteConfirmModal isOpen={deleteListModal.open} onClose={() => setDeleteListModal({ open: false, data: null })} onConfirm={handleDeleteList} loading={submitting} title="Remove Procurement List" />
      <DeleteConfirmModal isOpen={deleteItemModal.open} onClose={() => setDeleteItemModal({ open: false, data: null })} onConfirm={handleDeleteItem} loading={submitting} title="Remove Item from List" />
      <Modal isOpen={inventoryPickerOpen} onClose={() => setInventoryPickerOpen(false)} title="Add registered inventory">
        <div className="space-y-5">
          <p className="text-sm text-slate-600">Search active items across departments, select the ones to add, then edit quantities in the draft.</p>
          <form onSubmit={event => { event.preventDefault(); searchInventoryPicker(); }} className="flex gap-2">
            <input autoFocus className="input-field min-w-0 flex-1" placeholder="Search inventory by item name or department" value={inventoryPickerSearch} onChange={event => setInventoryPickerSearch(event.target.value)} />
            <button type="submit" className="btn-primary h-12 px-4"><Search size={16} /> Search</button>
          </form>
          <div className="max-h-[45dvh] overflow-y-auto rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {inventoryPickerLoading ? <div className="flex justify-center p-10"><Loader2 className="animate-spin text-[#A0604E]" /></div> : inventoryPickerResults.map(item => {
              const key = `${item.source_table}:${item.id}`;
              return <label key={key} className="flex cursor-pointer items-start gap-3 p-4 hover:bg-slate-50">
                <input type="checkbox" className="mt-1" checked={inventoryPickerSelection.has(key)} onChange={event => setInventoryPickerSelection(previous => { const next = new Set(previous); event.target.checked ? next.add(key) : next.delete(key); return next; })} />
                <span className="min-w-0 flex-1"><span className="block font-bold text-slate-800">{item.name}</span><span className="mt-1 block text-xs text-slate-500">{item.department} · Current stock: {item.quantity} {item.unit}{item.group_name ? ` · ${item.group_name}` : ''}</span></span>
                <span className="shrink-0 text-xs text-slate-500">{item.item_type === 'stocked' ? 'Stocked' : 'Purchase only'}</span>
              </label>;
            })}
            {!inventoryPickerLoading && inventoryPickerResults.length === 0 && <p className="p-8 text-center text-sm text-slate-500">Search to find registered items.</p>}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <span className="text-xs font-semibold text-slate-500">{inventoryPickerSelection.size} selected</span>
            <button type="button" onClick={addSelectedInventoryItems} disabled={!inventoryPickerSelection.size || submitting} className="btn-primary h-12 px-5"><Plus size={16} /> Add selected</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
