import { useLocation, useNavigate } from 'react-router-dom';
import { Menu, LogOut, ArrowLeft, Plus, MapPin, Pencil, Trash2, Building2 } from 'lucide-react';
import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../lib/api';
import Modal from './Modal';
import DeleteConfirmModal from './DeleteConfirmModal';

export default function TopBar({ onMenuClick, preview = false, previewTitle = null }) {
  const location = useLocation();
  const navigate = useNavigate();
  const userEmail = preview ? 'Roy Chumba' : localStorage.getItem('swiss_side_user') || 'Manager';
  const userRole = preview ? 'admin' : localStorage.getItem('swiss_side_role') || 'staff';
  const [profile, setProfile] = useState({
    displayName: preview ? 'Roy Chumba' : localStorage.getItem('swiss_side_display_name') || userEmail.split('@')[0],
    profilePhoto: preview ? null : localStorage.getItem('swiss_side_photo') || null,
  });
  const [locations, setLocations] = useState([]);
  const [locationId, setLocationId] = useState(localStorage.getItem('swiss_side_location_id') || '');
  const [manageOpen, setManageOpen] = useState(false);
  const [locationName, setLocationName] = useState('');
  const [editingLocation, setEditingLocation] = useState(null);
  const [savingLocation, setSavingLocation] = useState(false);
  const [deleteLocation, setDeleteLocation] = useState(null);
  const displayName = profile.displayName;
  const profilePhoto = profile.profilePhoto;

  useEffect(() => {
    if (preview) return undefined;
    // Silently fetch latest profile photo
    api.get('/auth/me').then(data => {
      const nextProfile = {
        displayName: data?.display_name || data?.email?.split('@')[0] || 'Manager',
        profilePhoto: data?.profile_photo || null,
      };
      setProfile(nextProfile);
      localStorage.setItem('swiss_side_display_name', nextProfile.displayName);
      if (nextProfile.profilePhoto) localStorage.setItem('swiss_side_photo', nextProfile.profilePhoto);
      else localStorage.removeItem('swiss_side_photo');
    }).catch(() => {});
  }, [preview]);

  useEffect(() => {
    if (preview) return undefined;
    let cancelled=false,attempt=0,timer;
    const load=()=>api.get('/locations').then(data=>{
      if(cancelled)return;
      const rows = data?.locations || [];
      setLocations(rows);
      const stored = localStorage.getItem('swiss_side_location_id');
      const central = rows.find(row => row.type === 'central');
      const selected = stored === 'all' || rows.some(row => String(row.id) === stored) ? stored : String(central?.id || rows[0]?.id || 'all');
      setLocationId(selected);
      localStorage.setItem('swiss_side_location_id', selected);
      if (stored !== selected) window.location.reload();
    }).catch(()=>{
      if(!cancelled&&attempt<4){attempt+=1;timer=window.setTimeout(load,1500);}
    });
    load();
    return()=>{cancelled=true;if(timer)window.clearTimeout(timer);};
  }, [preview]);

  const changeLocation = event => {
    const next = event.target.value;
    setLocationId(next);
    localStorage.setItem('swiss_side_location_id', next);
    window.location.reload();
  };

  const startLocationEdit = location => {
    setEditingLocation(location);
    setLocationName(location.name);
  };

  const saveLocation = async event => {
    event.preventDefault();
    const name = locationName.trim();
    if (!name || savingLocation) return;
    setSavingLocation(true);
    try {
      if (editingLocation) await api.put(`/locations/${editingLocation.id}`, { name, type: editingLocation.type });
      else await api.post('/locations', { name, type: 'building' });
      const data = await api.get('/locations');
      setLocations(data?.locations || []);
      setLocationName('');
      setEditingLocation(null);
      toast.success(editingLocation ? 'Location name updated' : 'Building saved');
      window.location.reload();
    } catch (error) {
      toast.error(error?.error || 'Could not save this building');
    } finally { setSavingLocation(false); }
  };

  const removeLocation = async () => {
    if (!deleteLocation || savingLocation) return;
    setSavingLocation(true);
    try {
      const result=await api.delete(`/locations/${deleteLocation.id}`);
      const data = await api.get('/locations');
      const rows = data?.locations || [];
      setLocations(rows);
      if (String(deleteLocation.id) === localStorage.getItem('swiss_side_location_id')) {
        const fallback = rows.find(row => row.type === 'central') || rows[0];
        const next = String(fallback?.id || 'all');
        localStorage.setItem('swiss_side_location_id', next);
        setLocationId(next);
      }
      setDeleteLocation(null);
      toast.success(result?.stock_preserved_as_unassigned?'Placeholder removed; stock was preserved for assignment':'Building removed');
      window.location.reload();
    } catch (error) {
      toast.error(error?.error || 'Could not remove this building');
    } finally { setSavingLocation(false); }
  };

  useEffect(() => {
    const handleProfileUpdate = event => {
      const next = event.detail || {};
      const nextDisplayName = next.display_name || localStorage.getItem('swiss_side_display_name') || userEmail.split('@')[0];
      const nextPhoto = next.profile_photo || null;
      setProfile({ displayName: nextDisplayName, profilePhoto: nextPhoto });
    };
    window.addEventListener('swiss-side-profile-updated', handleProfileUpdate);
    return () => window.removeEventListener('swiss-side-profile-updated', handleProfileUpdate);
  }, [userEmail]);

  const handleLogout = () => {
    if (preview) return;
    localStorage.removeItem('swiss_side_session');
    localStorage.removeItem('swiss_side_user');
    localStorage.removeItem('swiss_side_role');
    localStorage.removeItem('swiss_side_display_name');
    localStorage.removeItem('swiss_side_photo');
    toast.success('Session ended');
    navigate('/login');
  };

  const pageName = previewTitle || location.pathname.split('/')[1] || 'Dashboard';
  const atDashboard = location.pathname === '/dashboard';
  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/dashboard');
  };

  return (
    <header className="h-[64px] bg-white border-b border-[#F3F4F6] px-6 flex items-center justify-between sticky top-0 z-[100] shadow-sm">
      <div className="flex items-center gap-4">
        <button type="button" onClick={goBack} disabled={atDashboard} aria-label="Go back" className="h-10 px-3 flex items-center gap-2 rounded-xl border border-[#F3F4F6] text-[#6B7280] hover:text-[#A0604E] hover:bg-[#A0604E]/5 transition-all disabled:cursor-not-allowed disabled:opacity-40"><ArrowLeft size={18} /><span className="hidden sm:inline text-xs font-bold">Back</span></button>
        {/* Mobile: hamburger + logo image (no box wrapper) */}
        <button
          onClick={onMenuClick}
          aria-label="Open navigation"
          className="lg:hidden p-2 text-[#6B7280] hover:text-[#A0604E] hover:bg-[#A0604E]/5 rounded-xl transition-all"
        >
          <Menu size={24} />
        </button>
        
        {/* Mobile logo — actual image, no square wrapper */}
        <div className="lg:hidden flex items-center gap-2.5">
          <img src="/logo.png" alt="Swiss Side" className="h-8 w-auto object-contain" />
          <span className="text-[11px] font-black uppercase tracking-widest text-[#1A1A1A]">Swiss Side</span>
        </div>

        {/* Desktop: breadcrumb label */}
        <div className="hidden lg:flex flex-col">
          <span className="text-[10px] font-black uppercase tracking-[0.3em] text-[#A0604E]">Swiss Side Suite</span>
          <span className="text-[13px] font-bold text-[#1A1A1A] capitalize">{pageName}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 md:gap-4">
        {!preview && locations.length > 0 && <div className="flex items-center gap-1.5"><label className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7D9D1] bg-[#FFFCFA] px-2.5 py-1.5 text-xs font-bold text-[#704538]" title="Choose the building or store shown in inventory"><MapPin size={15}/><span className="hidden sm:inline">Location</span><select aria-label="Inventory location" value={locationId} onChange={changeLocation} className="max-w-32 bg-transparent text-xs font-bold outline-none sm:max-w-40"><option value="all">All Locations</option>{locations.map(row=><option key={row.id} value={String(row.id)}>{row.name}</option>)}</select></label><button type="button" onClick={()=>setManageOpen(true)} className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#E7D9D1] bg-white px-2.5 text-xs font-bold text-[#704538] hover:bg-[#FFF8F4]" title="Add or rename buildings"><Building2 size={15}/><span className="hidden xl:inline">Buildings</span></button></div>}
        {!preview&&<button type="button" onClick={()=>navigate('/needs?new=request')} className="btn-secondary inline-flex items-center gap-1 px-3 py-2" aria-label="Log request"><Plus size={16}/><span className="hidden sm:inline text-xs font-bold">Log request</span></button>}
        {/* Name + Role */}
        <div className="hidden md:flex flex-col text-right">
          <span className="text-[13px] font-bold text-[#1A1A1A] leading-tight">{displayName}</span>
          <span className="text-[10px] font-black text-[#9CA3AF] uppercase tracking-widest">{userRole.replace('_', ' ')}</span>
        </div>

        {/* Avatar — profile photo or initials */}
        {profilePhoto ? (
          <div className="w-10 h-10 rounded-xl overflow-hidden border border-[#F3F4F6] shadow-sm flex-shrink-0">
            <img
              src={profilePhoto}
              alt={displayName}
              className="w-full h-full object-cover"
              onError={() => setProfile(current => ({ ...current, profilePhoto: null }))}
            />
          </div>
        ) : (
          <div className="w-10 h-10 bg-[#F9FAFB] border border-[#F3F4F6] rounded-xl flex items-center justify-center text-[#A0604E] font-black text-sm shadow-sm select-none">
            {displayName[0]?.toUpperCase()}
          </div>
        )}

        <div className="w-px h-6 bg-[#F3F4F6] mx-1 md:mx-2 hidden md:block" />

        {!preview && <button
          onClick={handleLogout}
          className="w-10 h-10 flex items-center justify-center text-[#6B7280] hover:text-[#A0604E] hover:bg-[#A0604E]/5 rounded-xl transition-all"
          title="Sign Out"
        >
          <LogOut size={20} />
        </button>}
      </div>
      <Modal isOpen={manageOpen} onClose={()=>{if(!savingLocation){setManageOpen(false);setEditingLocation(null);setLocationName('');}}} title="Manage buildings">
        <div className="space-y-5">
          <p className="text-sm text-slate-600">Add and name the buildings your team actually uses, then transfer stock or move assets into them. The central receiving location is separate, and its name can also be edited.</p>
          <div className="space-y-2">
            {locations.map(row=><div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 px-4 py-3"><div className="min-w-0"><p className="truncate text-sm font-bold text-slate-800">{row.name}</p><p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{row.type==='central'?'Receiving location':'Building'}</p></div><div className="flex shrink-0 gap-1"><button type="button" onClick={()=>startLocationEdit(row)} title={`Edit ${row.name}`} className="rounded-lg p-2 text-slate-500 hover:bg-amber-50 hover:text-amber-700"><Pencil size={15}/></button>{row.type!=='central'&&<button type="button" onClick={()=>setDeleteLocation(row)} title={`Remove ${row.name}`} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 size={15}/></button>}</div></div>)}
          </div>
          <form onSubmit={saveLocation} className="rounded-2xl border border-[#E7D9D1] bg-[#FFFCFA] p-4">
            <label className="block text-xs font-bold text-slate-600">{editingLocation?(editingLocation.type==='central'?'Rename receiving location':'Rename building'):'New building name'}<input autoComplete="off" className="input-field mt-1" maxLength={120} required placeholder={editingLocation?.type==='central'?'Type the receiving location name':'Type the building name'} value={locationName} onChange={event=>setLocationName(event.target.value)}/></label>
            <div className="mt-3 flex justify-end gap-2">{editingLocation&&<button type="button" className="btn-secondary" disabled={savingLocation} onClick={()=>{setEditingLocation(null);setLocationName('');}}>Cancel rename</button>}<button type="submit" className="btn-primary" disabled={savingLocation||!locationName.trim()}><Plus size={15} className="mr-1 inline"/>{savingLocation?'Saving…':editingLocation?'Save building name':'Save building'}</button></div>
          </form>
        </div>
      </Modal>
      <DeleteConfirmModal isOpen={Boolean(deleteLocation)} onClose={()=>{if(!savingLocation)setDeleteLocation(null);}} onConfirm={removeLocation} loading={savingLocation} title={deleteLocation?`Remove “${deleteLocation.name}”?`:'Remove building'}>
        <p className="mb-4 text-sm text-slate-600">{['Main Building','Building 2'].includes(deleteLocation?.name)?'This was an automatically added placeholder. Its stock totals will be preserved as unassigned so you can assign them after creating the correct building.':'A building with assigned stock or assets cannot be removed. Move those items first.'}</p>
      </DeleteConfirmModal>
    </header>
  );
}
