import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutDashboard, TrendingDown, Wrench, ClipboardList, ArrowUpRight, ArrowDownRight, Package, AlertTriangle, History, CheckCircle2, ChevronRight, Loader2, Search, X } from 'lucide-react';
import api, { getApiErrorMessage } from '../lib/api';
import toast from 'react-hot-toast';

const StatCard = ({ label, value, description, color, loading }) => (
  <div style={{ borderLeftColor: color }} className="bg-white rounded-2xl p-6 shadow-sm border-l-[3px] border-t border-r border-b border-[#F3F4F6] transition-all hover:shadow-md animate-in fade-in duration-500">
    <div className="flex flex-col">
      <span className="text-[11px] font-black uppercase tracking-[0.2em] text-[#9CA3AF] mb-1">{label}</span>
      {loading ? (
        <div className="h-9 w-24 bg-gray-100 animate-pulse rounded-lg my-1"></div>
      ) : (
        <span className="text-3xl font-black text-[#1A1A1A] tracking-tight">{value}</span>
      )}
      <span className="text-[11px] font-bold text-[#6B7280] mt-1">{description}</span>
    </div>
  </div>
);

const DepartmentCard = ({ name, total, lowCount }) => {
  let status = 'Operational';
  let badgeColor = 'bg-[#EAF3DE] text-[#639922]';
  
  if (lowCount >= 4) {
    status = 'Urgent Restock';
    badgeColor = 'bg-red-50 text-[#E24B4A] border border-red-100';
  } else if (lowCount >= 1) {
    status = 'Attention Needed';
    badgeColor = 'bg-amber-50 text-[#BA7517] border border-amber-100';
  }

  return (
    <div className="bg-white border border-[#F3F4F6] rounded-2xl p-6 hover:shadow-md transition-all group">
      <div className="flex justify-between items-start mb-6">
        <div>
          <h3 className="font-black text-[13px] uppercase tracking-widest text-[#1A1A1A] group-hover:text-[#A0604E] transition-colors">{name}</h3>
          <p className="text-[11px] font-bold text-[#9CA3AF] uppercase mt-1">{total} Items Tracked</p>
        </div>
        <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${badgeColor}`}>
          {status}
        </span>
      </div>
      
      <div className="space-y-3 pt-2">
        <div className="flex items-center gap-4">
          <div className="flex flex-col">
            <span className="text-[14px] font-black text-[#1A1A1A]">{total - lowCount}</span>
            <span className="text-[9px] font-black text-[#9CA3AF] uppercase tracking-widest">In Stock</span>
          </div>
          <div className="w-px h-6 bg-[#F3F4F6]"></div>
          <div className="flex flex-col">
            <span className={`text-[14px] font-black ${lowCount > 0 ? 'text-[#E24B4A]' : 'text-[#639922]'}`}>{lowCount}</span>
            <span className="text-[9px] font-black text-[#9CA3AF] uppercase tracking-widest">Low Stock Alert</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default function Dashboard() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [inventoryQuery, setInventoryQuery] = useState('');
  const [inventoryResults, setInventoryResults] = useState([]);
  const [searchingInventory, setSearchingInventory] = useState(false);
  const [inventorySearchError, setInventorySearchError] = useState(false);
  const [planning, setPlanning] = useState(null);
  const [planningError, setPlanningError] = useState(false);
  const [loadErrors, setLoadErrors] = useState([]);
  const [data, setData] = useState({
    stock: { total: 0, low_stock: 0 },
    maintenance: { pending: 0 },
    needs: 0,
    metrics: {},
    lowStockItems: [],
    recentTransactions: [],
    pendingMaintenance: [],
    openNeeds: []
  });

  const fetchData = async () => {
    setLoading(true);
    api.get('/kitchen-planning/summary').then(p=>{setPlanning(p);setPlanningError(false);}).catch(()=>setPlanningError(true));
    const labels = ['dashboard summary', 'department metrics', 'low-stock alerts', 'maintenance', 'requests'];
    const results = await Promise.allSettled([
      api.get('/dashboard'),
      api.get('/dashboard/metrics'),
      api.get('/reports/low-stock'),
      api.get('/reports/maintenance'),
      api.get('/needs?status=pending')
    ]);
    const [summaryResult, metricsResult, lowStockResult, maintenanceResult, needsResult] = results;
    const errors = results.flatMap((result, index) => result.status === 'rejected'
      ? [`${labels[index]}: ${getApiErrorMessage(result.reason, 'could not load')}`]
      : []);
    setLoadErrors(errors);
    if (errors.length) toast.error('Some dashboard sections could not load. See the message on the page.');
    setData(current => ({
      stock: summaryResult.status === 'fulfilled' ? summaryResult.value.stock || { total: 0, low_stock: 0 } : current.stock,
      maintenance: summaryResult.status === 'fulfilled' ? summaryResult.value.maintenance || { pending: 0 } : current.maintenance,
      needs: summaryResult.status === 'fulfilled' ? summaryResult.value.requests?.pending || 0 : current.needs,
      metrics: metricsResult.status === 'fulfilled' ? metricsResult.value : current.metrics,
      lowStockItems: lowStockResult.status === 'fulfilled' ? lowStockResult.value || [] : current.lowStockItems,
      recentTransactions: summaryResult.status === 'fulfilled' ? summaryResult.value.recentTransactions || [] : current.recentTransactions,
      pendingMaintenance: maintenanceResult.status === 'fulfilled' ? (maintenanceResult.value || []).filter(m => m.status === 'pending').slice(0, 5) : current.pendingMaintenance,
      openNeeds: needsResult.status === 'fulfilled' ? (needsResult.value || []).slice(0, 5) : current.openNeeds
    }));
    setLoading(false);
  };

  useEffect(() => {
    const timer = setTimeout(fetchData, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const query = inventoryQuery.trim();
    if (!query) {
      const reset=setTimeout(()=>{
        setInventoryResults([]);setSearchingInventory(false);setInventorySearchError(false);
      },0);
      return ()=>clearTimeout(reset);
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingInventory(true);
      setInventorySearchError(false);
      try {
        const results = await api.get(`/dashboard/inventory-search?q=${encodeURIComponent(query)}`);
        if (!cancelled) setInventoryResults(Array.isArray(results) ? results : []);
      } catch {
        if (!cancelled) {
          setInventoryResults([]);
          setInventorySearchError(true);
        }
      } finally {
        if (!cancelled) setSearchingInventory(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [inventoryQuery]);

  const modules = [
    { name: 'Kitchen', key: 'kitchen' },
    { name: 'Spa', key: 'spa' },
    { name: 'Gym', key: 'gym' },
    { name: 'Shop', key: 'shop' },
    { name: 'Supplies', key: 'supplies' },
    { name: 'Laundry', key: 'laundry' }
  ];

  return (
    <div className="space-y-10 max-w-[1400px] mx-auto pb-10">
      {loadErrors.length > 0 && <section role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <h2 className="font-bold">Some dashboard information did not load</h2>
        <ul className="mt-2 list-inside list-disc space-y-1">{loadErrors.map(message => <li key={message}>{message}</li>)}</ul>
      </section>}
      <section className="bg-white rounded-2xl border border-[#F3F4F6] shadow-sm p-5 md:p-6">
        <div className="mb-4">
          <h2 className="text-[11px] font-black uppercase tracking-[0.3em] text-[#9CA3AF]">Search stock</h2>
          <p className="text-sm text-[#6B7280] mt-1">Find stock across every department.</p>
        </div>
        <div className="relative">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
          <input
            type="search"
            value={inventoryQuery}
            onChange={event => setInventoryQuery(event.target.value)}
            placeholder="Search by item name…"
            aria-label="Search all stock by item name"
            className="w-full h-12 pl-11 pr-11 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] text-sm font-medium text-[#1A1A1A] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#A0604E]/20 focus:border-[#A0604E]"
          />
          {inventoryQuery && (
            <button type="button" onClick={() => setInventoryQuery('')} aria-label="Clear stock search" className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-[#9CA3AF] hover:text-[#1A1A1A]">
              <X size={16} />
            </button>
          )}
        </div>
        {inventoryQuery.trim() && (
          <div className="mt-3 border border-[#F3F4F6] rounded-xl overflow-hidden">
            {searchingInventory ? (
              <div className="p-5 text-sm text-[#6B7280] flex items-center gap-2"><Loader2 size={16} className="animate-spin text-[#A0604E]" />Searching stock…</div>
            ) : inventorySearchError ? (
              <div className="p-5 text-sm text-[#B42318]">Could not search stock. Please try again.</div>
            ) : inventoryResults.length > 0 ? (
              <div className="divide-y divide-[#F3F4F6] max-h-80 overflow-y-auto">
                {inventoryResults.map(item => (
                  <button key={`${item.module}-${item.id}`} type="button" onClick={() => navigate(({ Kitchen: '/kitchen', Spa: '/spa', Shop: '/shop', Gym: '/gym', Supplies: '/supplies', Laundry: '/laundry', 'General Supplies': '/general-supplies' })[item.module] || '/dashboard')} className="w-full px-4 py-3 flex items-center justify-between gap-4 text-left hover:bg-[#F9FAFB] transition-colors">
                    <span className="min-w-0">
                      <span className="block font-bold text-sm text-[#1A1A1A] truncate">{item.name}</span>
                      <span className="block text-[10px] font-black uppercase tracking-widest text-[#A0604E] mt-1">{item.module}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-black text-sm text-[#1A1A1A]">{item.quantity} <span className="text-xs font-bold text-[#9CA3AF]">{item.unit || 'Units'}</span></span>
                      {Number(item.auto_reorder_enabled) === 1 && Number(item.reorder_level) > 0 && Number(item.quantity) < Number(item.reorder_level) && <span className="text-[9px] font-black uppercase tracking-widest text-[#E24B4A]">Low stock</span>}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="p-5 text-sm text-[#6B7280]">No stock items found for “{inventoryQuery.trim()}”.</div>
            )}
          </div>
        )}
      </section>

      {/* KPI Section */}
      <section>
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <h2 className="text-[11px] font-black uppercase tracking-[0.4em] text-[#9CA3AF]">Camp Overview</h2>
            <button 
              onClick={fetchData} 
              disabled={loading}
              className="px-3 py-1 text-[9px] font-black uppercase tracking-widest bg-white border border-[#F3F4F6] text-[#A0604E] hover:bg-[#A0604E] hover:text-white rounded-lg transition-all shadow-sm flex items-center gap-1.5 h-7"
              title="Refresh dashboard"
            >
              {loading ? <Loader2 className="animate-spin" size={10} /> : (
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                  <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
              <span>Refresh now</span>
            </button>
          </div>
          {loading && <Loader2 className="animate-spin text-[#A0604E]" size={16} />}
        </div>
        <div className="mb-6 grid gap-4 md:grid-cols-2">
          <div className="system-card space-y-2 p-5">
            <h2 className="font-black text-slate-800">Upcoming kitchen budget</h2>
            {planningError?<p className="text-sm text-amber-700">Planning summary unavailable.</p>:planning?.plan?
              <><p>{planning.plan.name} · {planning.plan.start} – {planning.plan.end}</p>
              <p className="font-bold">KES {Number(planning.plan.total||0).toLocaleString()} {planning.plan.incomplete?'· Needs review':planning.plan.sent?'· Shopping list created':'· Not sent yet'}</p></>:
              <p className="text-sm text-slate-500">No upcoming saved budget.</p>}
            <button className="btn-secondary" onClick={()=>navigate('/kitchen-planning')}>Open Weekly Shopping</button>
          </div>
          <div className="system-card space-y-2 p-5">
            <h2 className="font-black text-slate-800">Stock count & requests</h2>
            <p className="text-sm">Last count · {planning?.last_counted?new Date(planning.last_counted).toLocaleDateString():'No count recorded'}</p>
            <p className="text-sm">Pending requests · {planning?.pending_requests??'—'}</p>
            <div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={()=>navigate('/daily-entry?tab=counts')}>Enter counts</button>
            <button className="btn-secondary" onClick={()=>navigate('/needs')}>Open Needs</button></div>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <StatCard label="Total Items" value={data.stock.total} description="Items across suite" color="#639922" loading={loading} />
          <StatCard label="Low Stock" value={data.stock.low_stock} description="Items below threshold" color="#E24B4A" loading={loading} />
          <StatCard label="Maintenance" value={data.maintenance.pending} description="Pending repairs" color="#BA7517" loading={loading} />
          <StatCard label="Requests" value={data.needs} description="Open requests" color="#A0604E" loading={loading} />
        </div>
      </section>

      {/* Department Summary Grid */}
      <section>
        <h2 className="text-[11px] font-black uppercase tracking-[0.4em] text-[#9CA3AF] mb-6">Department Status</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {modules.map(mod => (
            <DepartmentCard 
              key={mod.key} 
              name={mod.name} 
              total={data.metrics[mod.key]?.total || 0} 
              lowCount={data.lowStockItems.filter(i => i.module === mod.name).length}
            />
          ))}
        </div>
      </section>

      {/* Activity & Alerts Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 bg-white rounded-[32px] p-8 border border-[#F3F4F6] shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h2 className="text-[11px] font-black uppercase tracking-[0.4em] text-[#9CA3AF] mb-1">Recent Activity</h2>
              <p className="text-[13px] font-bold text-[#1A1A1A]">Recent stock changes across departments</p>
            </div>
            <History size={20} className="text-[#A0604E]" />
          </div>
          <div className="space-y-6">
            {data.recentTransactions.length > 0 ? data.recentTransactions.map((tx, idx) => (
              <div key={idx} className="flex items-center justify-between group animate-in slide-in-from-bottom-2 duration-300" style={{ animationDelay: `${idx * 50}ms` }}>
                <div className="flex items-center gap-4">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs ${tx.action === 'RESTOCK' ? 'bg-[#EAF3DE] text-[#639922]' : 'bg-red-50 text-[#E24B4A]'}`}>
                    {tx.action === 'RESTOCK' ? 'R' : 'W'}
                  </div>
                  <div>
                    <div className="font-bold text-[14px] text-[#1A1A1A] group-hover:text-[#A0604E] transition-colors">{tx.item}</div>
                    <div className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">
                      {tx.module} &bull; {tx.action_by || 'System'}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className={`font-black text-[14px] ${tx.action === 'RESTOCK' ? 'text-[#639922]' : 'text-[#E24B4A]'}`}>
                    {tx.action === 'RESTOCK' ? '+' : '-'}{tx.quantity}
                  </div>
                  <div className="text-[10px] font-bold text-[#9CA3AF]">
                    {new Date(tx.created_at).toLocaleDateString()}
                  </div>
                </div>
              </div>
            )) : (
              <div className="py-12 text-center text-[#9CA3AF] font-bold text-[13px]">No recent stock changes found.</div>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#F3F4F6] rounded-[32px] p-8 shadow-sm space-y-8">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-black uppercase tracking-[0.4em] text-[#9CA3AF]">Critical Alerts</h2>
            <AlertTriangle size={18} className="text-[#E24B4A]" />
          </div>
          <div className="space-y-6">
            {data.lowStockItems.slice(0, 5).map((item, idx) => (
              <div key={idx} className="flex items-center justify-between">
                <div>
                  <div className="text-[9px] font-black uppercase tracking-widest text-[#A0604E] mb-0.5">{item.module}</div>
                  <div className="font-bold text-[14px] text-[#1A1A1A] tracking-tight">{item.name}</div>
                </div>
                <div className="text-right">
                  <div className="text-[#E24B4A] font-black text-lg tracking-tighter">{item.quantity}</div>
                  <div className="text-[9px] font-black text-[#9CA3AF] uppercase tracking-widest">{item.unit || 'Units'}</div>
                </div>
              </div>
            ))}
            {data.lowStockItems.length === 0 && (
              <div className="py-12 text-center text-[#639922] font-black uppercase tracking-[0.2em] text-[10px]">
                System Healthy
              </div>
            )}
          </div>
          <button 
            onClick={() => navigate('/reports')}
            className="w-full py-4 bg-slate-50 hover:bg-slate-100 text-[#1A1A1A] text-[10px] font-black uppercase tracking-[0.2em] rounded-2xl transition-all border border-slate-200"
          >
            View stock report
          </button>
        </div>
      </div>

      {/* Maintenance & Requests Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="bg-white rounded-[32px] p-8 border border-[#F3F4F6] shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-[11px] font-black uppercase tracking-[0.4em] text-[#9CA3AF]">Pending Maintenance</h2>
            <Wrench size={18} className="text-[#BA7517]" />
          </div>
          <div className="space-y-6">
            {data.pendingMaintenance.length > 0 ? data.pendingMaintenance.map((m, idx) => (
              <div key={idx} className="flex items-center justify-between">
                <div>
                  <div className="font-bold text-[14px] text-[#1A1A1A]">{m.item_name}</div>
                  <div className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">
                    {m.module} &bull; {m.logged_by_name || 'Staff'}
                  </div>
                </div>
                <span className="px-2.5 py-1 bg-amber-50 text-[#BA7517] rounded-full text-[9px] font-black uppercase tracking-widest border border-amber-100">
                  Pending
                </span>
              </div>
            )) : (
              <div className="py-8 text-center text-[#9CA3AF] font-bold text-[13px]">No active repairs needed.</div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-[32px] p-8 border border-[#F3F4F6] shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-[11px] font-black uppercase tracking-[0.4em] text-[#9CA3AF]">Open Requests</h2>
            <ClipboardList size={18} className="text-[#A0604E]" />
          </div>
          <div className="space-y-6">
            {data.openNeeds.length > 0 ? data.openNeeds.map((n, idx) => (
              <div key={idx} className="flex items-center justify-between">
                <div>
                  <div className="font-bold text-[14px] text-[#1A1A1A]">{n.item}</div>
                  <div className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">
                    {n.department} &bull; {n.requestor}
                  </div>
                </div>
                <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${
                  n.priority === 'High' ? 'bg-red-50 text-[#E24B4A] border-red-100' : 'bg-gray-50 text-[#6B7280] border-gray-100'
                }`}>
                  {n.status}
                </span>
              </div>
            )) : (
              <div className="py-8 text-center text-[#9CA3AF] font-bold text-[13px]">All requirements fulfilled.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
