import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import SlidePanel from '../../components/SlidePanel';
import Modal from '../../components/Modal';
import { Mail, User, Shield, Loader2, Trash2, Crown, Pencil, Search, SlidersHorizontal, Settings } from 'lucide-react';



export default function UserManagement() {
  const navigate = useNavigate();

  // Admin States
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [promoteModalOpen, setPromoteModalOpen] = useState(false);
  const [editUserModal, setEditUserModal] = useState({ open: false, data: null });
  const [selectedUser, setSelectedUser] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [formData, setFormData] = useState({ email: '' });
  const [editUserForm, setEditUserForm] = useState({ email: '', display_name: '', phone: '', job_title: '', role: 'staff' });
  const [me, setMe] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  useEffect(() => {
    fetchUsers();
    fetchMe();
  }, []);

  const fetchUsers = async () => {
    try {
      const data = await api.get('/users');
      setUsers(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(err.error || 'Failed to load users');
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchMe = async () => {
    try {
      const data = await api.get('/auth/me');
      setMe(data);
    } catch (err) {
      console.error('[Fetch Administrator Error]', err);
    }
  };

  const triggerEditUser = (user) => {
    setEditUserForm({
      email: user.email || '',
      display_name: user.display_name || '',
      phone: user.phone || '',
      job_title: user.job_title || '',
      role: user.role || 'staff'
    });
    setEditUserModal({ open: true, data: user });
  };

  const resendInvitation = async user => {
    setSubmitting(true);
    try {
      await api.post('/users/invite', { email: user.email });
      toast.success(`A fresh invitation link was sent to ${user.email}`);
      await fetchUsers();
    } catch (err) {
      toast.error(err.error || 'Could not resend invitation');
    } finally { setSubmitting(false); }
  };

  const handleSaveUserDetails = async (e) => {
    e.preventDefault();
    if (!editUserModal.data) return;
    setSubmitting(true);
    try {
      await api.put(`/users/${editUserModal.data.id}`, editUserForm);
      toast.success('User profile updated successfully');
      setEditUserModal({ open: false, data: null });
      fetchUsers();
    } catch (err) {
      toast.error(err.error || 'Failed to update user details');
    } finally {
      setSubmitting(false);
    }
  };

  const startDeleteFlow = (user) => {
    setSelectedUser(user);
    setDeleteConfirmText('');
    setDeleteModalOpen(true);
  };

  const executeDelete = async () => {
    setSubmitting(true);
    try {
      await api.delete(`/users/${selectedUser.id}`);
      toast.success('User access revoked');
      setDeleteModalOpen(false);
      setSelectedUser(null);
      fetchUsers();
    } catch (err) {
      toast.error(err.error || 'Removal failed');
      setDeleteModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const executePromotion = async () => {
    setSubmitting(true);
    try {
      await api.patch(`/users/${selectedUser.id}/promote`);
      toast.success(`${selectedUser.display_name || selectedUser.email} has been promoted to Administrator!`);
      setPromoteModalOpen(false);
      setSelectedUser(null);
      fetchUsers();
    } catch (err) {
      toast.error(err.error || 'Promotion failed');
      setPromoteModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const searchValue = searchTerm.trim().toLocaleLowerCase();
  const filteredUsers = (users || []).filter(user => {
    const matchesSearch = !searchValue || `${user.display_name || ''} ${user.email || ''} ${user.job_title || ''}`.toLocaleLowerCase().includes(searchValue);
    const matchesRole = roleFilter === 'all' || user.role === roleFilter;
    const isPending = user.password === 'PENDING';
    const matchesStatus = statusFilter === 'all' || (statusFilter === 'pending' ? isPending : !isPending);
    return matchesSearch && matchesRole && matchesStatus;
  });
  const pendingCount = users.filter(user => user.password === 'PENDING').length;
  const activeCount = users.length - pendingCount;

  if (loading) return (
    <div className="h-[60vh] flex items-center justify-center">
      <Loader2 className="animate-spin text-[#A0604E]" size={32} />
    </div>
  );

  // Staff directory only. Personal account settings live in the shared Settings page.
  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E5E7EB] pb-6 sm:flex-row sm:items-end">
        <div>
          <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.35em] text-[#A0604E]">Administration</span>
          <h1 className="text-3xl font-black tracking-tight text-[#1A1A1A]">User management</h1>
          <p className="mt-2 text-sm text-slate-500">Invite staff, maintain account details, and manage access.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => navigate('/settings')} className="inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 hover:text-[#A0604E]"><Settings size={15}/> My account</button>
          <button onClick={() => setPanelOpen(true)} className="btn-primary flex h-11 items-center gap-2 px-5"><Mail size={16} /> Invite staff</button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-100 bg-white p-4"><p className="text-xs font-semibold text-slate-500">Accounts shown</p><p className="mt-1 text-2xl font-black text-[#1A1A1A]">{users.length}</p></div>
        <div className="rounded-2xl border border-slate-100 bg-white p-4"><p className="text-xs font-semibold text-slate-500">Active accounts</p><p className="mt-1 text-2xl font-black text-emerald-700">{activeCount}</p></div>
        <div className="rounded-2xl border border-slate-100 bg-white p-4"><p className="text-xs font-semibold text-slate-500">Invitations pending</p><p className="mt-1 text-2xl font-black text-amber-700">{pendingCount}</p></div>
      </div>

      <section className="rounded-[24px] border border-slate-100 bg-white p-4 shadow-sm md:p-5">
        <div className="grid gap-3 md:grid-cols-[minmax(240px,1fr)_190px_190px]">
          <label className="relative block"><span className="sr-only">Search staff</span><Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/><input className="input-field pl-11" type="search" placeholder="Search name, email, or job title" value={searchTerm} onChange={event => setSearchTerm(event.target.value)}/></label>
          <label className="relative block"><span className="sr-only">Filter by role</span><SlidersHorizontal size={15} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"/><select className="input-field pl-10" value={roleFilter} onChange={event => setRoleFilter(event.target.value)}><option value="all">All roles</option><option value="admin">Administrators</option><option value="staff">Staff</option></select></label>
          <label><span className="sr-only">Filter by status</span><select className="input-field" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All account statuses</option><option value="active">Active</option><option value="pending">Invitation pending</option></select></label>
        </div>
        <p className="mt-3 text-xs text-slate-500" aria-live="polite">Showing {filteredUsers.length} of {users.length} accounts</p>
      </section>

      <div className="system-card p-0 overflow-hidden bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#F3F4F6]">
                <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-[#9CA3AF]">Name</th>
                <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-[#9CA3AF]">Access Level</th>
                <th className="px-6 py-4 text-[10px] font-black uppercase tracking-widest text-[#9CA3AF]">Registration</th>
                <th className="text-right px-6 py-4 text-[10px] font-black uppercase tracking-widest text-[#9CA3AF]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {filteredUsers.map((user) => (
                <tr key={user.id ?? user.email} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-4">
                      {user.profile_photo ? (
                        <div className="w-10 h-10 rounded-xl overflow-hidden border border-[#F3F4F6] shadow-sm flex-shrink-0">
                          <img src={user.profile_photo} alt="" className="w-full h-full object-cover" />
                        </div>
                      ) : (
                        <div className="w-10 h-10 bg-[#F9FAFB] border border-[#F3F4F6] rounded-xl flex items-center justify-center text-[#A0604E] font-black text-sm select-none shadow-sm flex-shrink-0">
                          {(user.display_name || user.email)[0]?.toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div className="text-sm font-bold text-[#1A1A1A]">
                          {user.password === 'PENDING' ? (
                            <span className="text-[#A0604E] font-extrabold italic">Pending Registration</span>
                          ) : (
                            user.display_name || 'No Name Set'
                          )}
                        </div>
                        <div className="text-[11px] font-medium text-[#6B7280]">{user.email ?? '—'}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 rounded text-[10px] font-black uppercase tracking-widest ${user.role === 'admin' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-[#A0604E]'}`}>
                        {(user.role === 'admin') ? <Shield size={10} className="inline mr-1" /> : null}
                        {(user.role ?? 'staff').replace(/_/g, ' ')}
                      </span>
                      {user.password === 'PENDING' && (
                        <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-widest bg-amber-50 text-amber-700 border border-amber-100 animate-pulse">
                          Pending
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-[12px] font-bold text-[#6B7280]">
                    {user.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2 items-center">
                      <button 
                        onClick={() => triggerEditUser(user)}
                        className="p-2 hover:bg-gray-100 text-gray-500 rounded-lg hover:scale-110 transition-all"
                        title="Edit User Details"
                        aria-label={`Edit ${user.display_name || user.email}`}
                      >
                        <Pencil size={16} />
                      </button>
                      {user.password === 'PENDING' && <button type="button" disabled={submitting} onClick={() => resendInvitation(user)} className="p-2 rounded-lg text-slate-500 transition-all hover:bg-amber-50 hover:text-amber-700 disabled:opacity-50" title="Resend invitation" aria-label={`Resend invitation to ${user.email}`}><Mail size={16}/></button>}
                      {user.role !== 'admin' && user.password !== 'PENDING' && (
                        <button 
                          onClick={() => {
                            setSelectedUser(user);
                            setPromoteModalOpen(true);
                          }}
                          className="p-2 hover:bg-amber-50 text-amber-600 rounded-lg hover:scale-110 transition-all"
                          title="Promote to Administrator"
                          aria-label={`Promote ${user.email} to administrator`}
                        >
                          <Crown size={18} />
                        </button>
                      )}
                      {user.role !== 'admin' && (
                        <button 
                          onClick={() => startDeleteFlow(user)}
                          className="p-2 hover:bg-red-50 text-[#A0604E] rounded-lg hover:scale-110 transition-all"
                          title="Remove Staff"
                          aria-label={`Revoke access for ${user.email}`}
                        >
                          <Trash2 size={18} />
                        </button>
                      )}
                      {user.role === 'admin' && user.id !== me?.id && (
                        <button 
                          onClick={async () => {
                            if (!window.confirm(`Are you sure you want to demote ${user.email} to Staff?`)) return;
                            setSubmitting(true);
                            try {
                              await api.put(`/users/${user.id}`, {
                                email: user.email,
                                display_name: user.display_name,
                                phone: user.phone,
                                job_title: user.job_title,
                                role: 'staff'
                              });
                              toast.success('User demoted to staff');
                              fetchUsers();
                            } catch (err) {
                              toast.error(err.error || 'Failed to demote user');
                            } finally {
                              setSubmitting(false);
                            }
                          }}
                          className="p-2 hover:bg-red-50 text-red-500 rounded-lg hover:scale-110 transition-all"
                          title="Demote to Staff"
                          aria-label={`Demote ${user.email} to staff`}
                        >
                          <Shield size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filteredUsers.length === 0 && (
            <div className="p-20 text-center">
              <User className="mx-auto text-[#E5E7EB] mb-4" size={48} />
              <p className="text-sm font-semibold text-slate-600">{users.length === 0 ? 'No staff accounts yet.' : 'No accounts match those filters.'}</p>
            </div>
          )}
        </div>
      </div>

      {/* Invite Staff Slide Panel */}
      <SlidePanel isOpen={panelOpen} onClose={() => setPanelOpen(false)} title="Invite Staff Member">
        <form onSubmit={async (e) => {
          e.preventDefault();
          setSubmitting(true);
          try {
            await api.post('/users/invite', { email: formData.email });
            toast.success('Invitation sent to ' + formData.email);
            setPanelOpen(false);
            setFormData({ ...formData, email: '' });
            fetchUsers();
          } catch (err) {
            toast.error(err.error || 'Failed to send invitation');
          } finally {
            setSubmitting(false);
          }
        }} className="space-y-6">
          <p className="text-[11px] text-[#6B7280] font-medium leading-relaxed">
            Send a magic-link invitation. The recipient will be able to set up their own name and password securely.
          </p>
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">Email Address</label>
            <input 
              type="email" 
              className="input-field" 
              placeholder="staff@swissside.store" 
              value={formData.email}
              onChange={(e) => setFormData({...formData, email: e.target.value})}
              required 
            />
          </div>

          <div className="pt-4">
            <button type="submit" disabled={submitting} className="btn-primary w-full flex items-center justify-center gap-2">
              {submitting ? <Loader2 className="animate-spin" size={18} /> : <><Mail size={18} /> Send Magic Link Invitation</>}
            </button>
          </div>
        </form>
      </SlidePanel>

      {/* Countdown Deletion Modal */}
      <Modal isOpen={deleteModalOpen} onClose={() => { if (!submitting) setDeleteModalOpen(false); }} title="Confirm Revocation">
        <div className="text-center py-6 space-y-6">
          <div className="w-16 h-16 bg-red-50 text-red-600 rounded-full flex items-center justify-center mx-auto hover:scale-110 transition-transform">
            <Trash2 size={28} />
          </div>
          <div>
            <h3 className="text-lg font-black text-[#1a1a1a] uppercase tracking-tight">Security Verification</h3>
            <p className="text-sm text-slate-500 mt-2">
              You are about to revoke database access and remove records for:<br/>
              <span className="font-bold text-[#1A1A1A]">{selectedUser?.display_name || selectedUser?.email}</span>
            </p>
          </div>

          <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-100 text-left">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#6B7280] block mb-1">
              Type the confirmation phrase below:
            </label>
            {/* Soft, beautiful beige/terracotta brand matching colors instead of solid black background */}
            <div className="bg-[#FDF5F3] border border-[#F1D8D2] text-[#A0604E] px-3 py-2.5 rounded-xl font-mono text-center text-xs font-bold select-none tracking-wider mb-3 uppercase">
              {`DELETE ${(selectedUser?.display_name || '').trim().split(/\s+/)[0]?.toUpperCase() || 'STAFF'}`}
            </div>
            <input 
              type="text" 
              className="input-field h-12 text-center text-sm font-black tracking-wide border-red-200 focus:border-red-500 uppercase"
              placeholder="Type phrase here..."
              value={deleteConfirmText}
              onChange={e => setDeleteConfirmText(e.target.value.toUpperCase())}
              disabled={submitting}
              autoFocus
            />
          </div>

          <div className="flex gap-4">
            <button 
              type="button" 
              disabled={submitting}
              onClick={() => setDeleteModalOpen(false)} 
              className="flex-1 h-14 bg-gray-100 hover:bg-gray-200 text-slate-700 text-xs font-black uppercase tracking-widest rounded-xl transition-all"
            >
              Cancel
            </button>
            <button 
              type="button" 
              disabled={submitting || deleteConfirmText.trim().toUpperCase() !== `DELETE ${(selectedUser?.display_name || '').trim().split(/\s+/)[0]?.toUpperCase() || 'STAFF'}`}
              onClick={executeDelete} 
              className={`flex-1 h-14 text-xs font-black uppercase tracking-widest rounded-xl transition-all flex items-center justify-center gap-2 ${
                deleteConfirmText.trim().toUpperCase() === `DELETE ${(selectedUser?.display_name || '').trim().split(/\s+/)[0]?.toUpperCase() || 'STAFF'}`
                  ? 'bg-red-600 hover:bg-red-700 text-white shadow-premium' 
                  : 'bg-gray-200 text-gray-400 cursor-not-allowed'
              }`}
            >
              {submitting ? <Loader2 className="animate-spin" size={16} /> : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Promoted Admin Modal */}
      <Modal isOpen={promoteModalOpen} onClose={() => { if (!submitting) setPromoteModalOpen(false); }} title="Confirm Administrative Promotion">
        <div className="text-center py-6 space-y-6">
          <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center mx-auto hover:scale-110 transition-transform">
            <Crown size={28} />
          </div>
          <div>
            <h3 className="text-lg font-black text-[#1a1a1a] uppercase tracking-tight">Grant Administrative Rights?</h3>
            <p className="text-sm text-slate-500 mt-2 leading-relaxed">
              You are about to promote <span className="font-black text-[#1A1A1A]">{selectedUser?.display_name || selectedUser?.email}</span> to an <span className="font-extrabold text-[#A0604E]">Administrator</span>.<br/>
              This gives them full operational control, financial logs access, database deletion permissions, and staff management authority.
            </p>
          </div>

          <div className="flex gap-4">
            <button 
              type="button" 
              disabled={submitting}
              onClick={() => setPromoteModalOpen(false)} 
              className="flex-1 h-14 bg-gray-100 hover:bg-gray-200 text-slate-700 text-xs font-black uppercase tracking-widest rounded-xl transition-all"
            >
              Cancel
            </button>
            <button 
              type="button" 
              disabled={submitting}
              onClick={executePromotion} 
              className="flex-1 h-14 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black uppercase tracking-widest rounded-xl transition-all shadow-premium flex items-center justify-center gap-2"
            >
              {submitting ? <Loader2 className="animate-spin" size={16} /> : 'Confirm Promotion'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Edit User Details Modal */}
      <Modal isOpen={editUserModal.open} onClose={() => setEditUserModal({ open: false, data: null })} title="Edit User Details">
        <form onSubmit={handleSaveUserDetails} className="space-y-6">
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] mb-2 block">Display Name</label>
            <input className="input-field" value={editUserForm.display_name} onChange={e => setEditUserForm({...editUserForm, display_name: e.target.value})} required placeholder="Full name of staff member..." autoFocus />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] mb-2 block">Email Address</label>
            <input type="email" className="input-field" value={editUserForm.email} onChange={e => setEditUserForm({...editUserForm, email: e.target.value})} required />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] mb-2 block">Phone Number</label>
            <input className="input-field" value={editUserForm.phone} onChange={e => setEditUserForm({...editUserForm, phone: e.target.value})} placeholder="e.g. +254 700 000 000" />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] mb-2 block">Job Title / Designation</label>
            <input className="input-field" value={editUserForm.job_title} onChange={e => setEditUserForm({...editUserForm, job_title: e.target.value})} placeholder="e.g. Laundry Head or Spa Manager" />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase tracking-widest text-[#9CA3AF] mb-2 block">Access level</label>
            <div className="input-field flex items-center bg-slate-50 text-sm font-semibold text-slate-600">{editUserForm.role === 'admin' ? 'Administrator' : 'Staff member'} <span className="ml-2 font-normal text-slate-400">Change roles from directory actions.</span></div>
          </div>
          <button type="submit" disabled={submitting} className="btn-primary w-full h-14 uppercase tracking-widest font-black flex items-center justify-center gap-2">
            {submitting ? <Loader2 className="animate-spin" size={18} /> : 'Save User Details'}
          </button>
        </form>
      </Modal>
    </div>
  );
}
