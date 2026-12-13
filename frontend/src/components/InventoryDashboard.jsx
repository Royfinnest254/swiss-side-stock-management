import { AlertCircle, Folder, FolderOpen, Inbox, Package, Plus } from 'lucide-react';

function isBelowMinimum(item) {
  return !item.is_folder && (item.item_type || 'stocked') === 'stocked' &&
    Number(item.reorder_level) > 0 && Number(item.quantity) < Number(item.reorder_level);
}

function countDescendants(items, folderId, visited = new Set()) {
  const key = String(folderId);
  if (visited.has(key)) return 0;
  const nextVisited = new Set(visited);
  nextVisited.add(key);
  return items.filter(item => item.parent_id != null && String(item.parent_id) === key)
    .reduce((total, item) => total + (item.is_folder ? countDescendants(items, item.id, nextVisited) : 1), 0);
}

export default function InventoryDashboard({ items, view, currentFolder, onChangeView, onOpenFolder, onCreateFolder }) {
  const itemFolders = items.filter(item => item.is_folder);
  const folderIds = new Set(itemFolders.map(item => String(item.id)));
  const stockItems = items.filter(item => !item.is_folder);
  const rootFolders = itemFolders
    .filter(item => item.parent_id == null || !folderIds.has(String(item.parent_id)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const unfiledItems = stockItems.filter(item => item.parent_id == null || !folderIds.has(String(item.parent_id)));
  const lowStockCount = stockItems.filter(isBelowMinimum).length;
  const cards = [
    { id: 'browse', title: 'Browse folders', detail: 'Open a folder to see what is stored inside.', count: rootFolders.length + (unfiledItems.length ? 1 : 0), icon: FolderOpen },
    { id: 'all', title: 'All items', detail: 'Search or scan every item in this department.', count: stockItems.length, icon: Package },
    { id: 'low', title: 'Below minimum', detail: 'Stocked items below their reorder minimum.', count: lowStockCount, icon: AlertCircle },
    { id: 'unfiled', title: 'Unfiled items', detail: 'Items that are not inside a folder.', count: unfiledItems.length, icon: Inbox },
  ];

  return (
    <section className="space-y-4" aria-label="Inventory overview">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-black uppercase tracking-wider text-[#1A1A1A]">Inventory overview</h2>
          <p className="mt-1 text-xs text-[#6B7280]">Find stock quickly or browse your own folder structure.</p>
        </div>
        {onCreateFolder && (
          <button type="button" onClick={onCreateFolder} className="inline-flex items-center gap-2 rounded-xl border border-[#E7D5CF] bg-white px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-[#A0604E] transition-colors hover:bg-[#FDF5F3]">
            <Plus size={15} /> {currentFolder ? 'New subgroup' : 'New group'}
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(card => {
          const Icon = card.icon;
          const selected = view === card.id;
          return (
            <button key={card.id} type="button" aria-pressed={selected} onClick={() => onChangeView(card.id)} className={`rounded-2xl border p-4 text-left transition-all ${selected ? 'border-[#A0604E] bg-[#FDF5F3] shadow-sm' : 'border-[#F3F4F6] bg-white hover:border-[#E4C7BE]'}`}>
              <span className="flex items-center justify-between gap-3">
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${selected ? 'bg-white text-[#A0604E]' : 'bg-[#F9FAFB] text-[#6B7280]'}`}><Icon size={18} /></span>
                <span className="text-2xl font-black tabular-nums text-[#1A1A1A]">{card.count}</span>
              </span>
              <span className="mt-3 block text-xs font-black uppercase tracking-wider text-[#1A1A1A]">{card.title}</span>
              <span className="mt-1 block text-xs text-[#6B7280]">{card.detail}</span>
            </button>
          );
        })}
      </div>

      {view === 'browse' && !currentFolder && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Top-level folders">
          {rootFolders.map(folder => {
            const count = countDescendants(items, folder.id);
            return (
              <button key={folder.id} type="button" onClick={() => onOpenFolder(folder)} className="rounded-2xl border border-[#F3F4F6] bg-white p-5 text-left transition-all hover:border-[#A0604E] hover:shadow-sm">
                <span className="flex items-center justify-between gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FDF5F3] text-[#A0604E]"><Folder size={19} /></span><span className="text-2xl font-black tabular-nums text-[#1A1A1A]">{count}</span></span>
                <span className="mt-4 block truncate text-sm font-black text-[#1A1A1A]">{folder.name}</span>
                <span className="mt-1 block text-xs text-[#6B7280]">{count} {count === 1 ? 'item' : 'items'} inside · Open folder</span>
              </button>
            );
          })}
          <button type="button" onClick={() => onChangeView('unfiled')} className="rounded-2xl border border-[#E7D5CF] bg-[#FDF9F7] p-5 text-left transition-all hover:border-[#A0604E] hover:shadow-sm">
            <span className="flex items-center justify-between gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#A0604E]"><Inbox size={19} /></span><span className="text-2xl font-black tabular-nums text-[#1A1A1A]">{unfiledItems.length}</span></span>
            <span className="mt-4 block text-sm font-black text-[#1A1A1A]">Unfiled items</span>
            <span className="mt-1 block text-xs text-[#6B7280]">Open the items that are not in a folder.</span>
          </button>
          <button type="button" onClick={onCreateFolder} className="rounded-2xl border border-dashed border-[#D1D5DB] bg-white p-5 text-left transition-all hover:border-[#A0604E] hover:bg-[#FDF9F7]">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F9FAFB] text-[#6B7280]"><Folder size={19} /></span>
            <span className="mt-4 block text-sm font-black text-[#1A1A1A]">Create a group</span>
            <span className="mt-1 block text-xs text-[#6B7280]">Use your own folder names; nothing needs a forced category.</span>
          </button>
        </div>
      )}
    </section>
  );
}
