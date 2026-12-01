import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Camera, Check, ChevronRight, KeyRound, Loader2, LockKeyhole, Mail, ShieldCheck, Users, Eye, EyeOff, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../lib/api';

const emptyProfile = { display_name: '', phone: '', job_title: '' };

function emitProfileUpdated(profile) {
  window.dispatchEvent(new CustomEvent('swiss-side-profile-updated', { detail: profile }));
}

export default function Settings() {
  const [account, setAccount] = useState(null);
  const [profile, setProfile] = useState(emptyProfile);
  const [savedProfile, setSavedProfile] = useState(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [showPasswords, setShowPasswords] = useState({ current: false, next: false, confirm: false });
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const photoInput = useRef(null);

  const isAdmin = account?.role === 'admin' || localStorage.getItem('swiss_side_role') === 'admin';
  const profileDirty = useMemo(() => Object.keys(profile).some(key => profile[key] !== savedProfile[key]), [profile, savedProfile]);

  const loadAccount = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await api.get('/auth/me');
      const nextProfile = {
        display_name: data.display_name || '',
        phone: data.phone || '',
        job_title: data.job_title || '',
      };
      setAccount(data);
      setProfile(nextProfile);
      setSavedProfile(nextProfile);
      localStorage.setItem('swiss_side_user', data.email || '');
      localStorage.setItem('swiss_side_role', data.role || 'staff');
      localStorage.setItem('swiss_side_display_name', data.display_name || data.email?.split('@')[0] || '');
      if (data.profile_photo) localStorage.setItem('swiss_side_photo', data.profile_photo);
      else localStorage.removeItem('swiss_side_photo');
      emitProfileUpdated(data);
    } catch (error) {
      const message = error.error || 'Could not load your account details';
      setLoadError(message);
      toast.error(message);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadAccount(); }, [loadAccount]);

  const saveProfile = async event => {
    event.preventDefault();
    if (!profile.display_name.trim()) return toast.error('Enter a display name');
    setSavingProfile(true);
    try {
      const data = await api.patch('/auth/me', {
        displayName: profile.display_name.trim(),
        phone: profile.phone.trim(),
        jobTitle: profile.job_title.trim(),
      });
      const nextProfile = {
        display_name: data.display_name || '',
        phone: data.phone || '',
        job_title: data.job_title || '',
      };
      setProfile(nextProfile);
      setSavedProfile(nextProfile);
      setAccount(current => ({ ...current, ...data }));
      localStorage.setItem('swiss_side_display_name', nextProfile.display_name || account?.email?.split('@')[0] || '');
      emitProfileUpdated({ ...account, ...data });
      toast.success('Profile saved');
    } catch (error) {
      toast.error(error.error || 'Could not save your profile');
    } finally { setSavingProfile(false); }
  };

  const uploadPhoto = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Choose a JPEG, PNG, or WebP image');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Choose an image smaller than 2 MB');
      return;
    }
    setUploadingPhoto(true);
    try {
      const formData = new FormData();
      formData.append('photo', file);
      const result = await api.postForm('/auth/me/photo', formData);
      const nextAccount = { ...account, profile_photo: result.profile_photo };
      setAccount(nextAccount);
      localStorage.setItem('swiss_side_photo', result.profile_photo);
      emitProfileUpdated(nextAccount);
      toast.success('Profile photo updated');
    } catch (error) {
      toast.error(error.error || 'Could not upload the profile photo');
    } finally { setUploadingPhoto(false); }
  };

  const removePhoto = async () => {
    setRemovingPhoto(true);
    try {
      const result = await api.delete('/auth/me/photo');
      const nextAccount = { ...account, profile_photo: result.profile_photo };
      setAccount(nextAccount);
      localStorage.removeItem('swiss_side_photo');
      emitProfileUpdated(nextAccount);
      toast.success('Profile photo removed');
    } catch (error) {
      toast.error(error.error || 'Could not remove the profile photo');
    } finally { setRemovingPhoto(false); }
  };

  const changePassword = async event => {
    event.preventDefault();
    setPasswordChanged(false);
    if (passwords.next.length < 8) return toast.error('Use at least 8 characters for your new password');
    if (passwords.next !== passwords.confirm) return toast.error('The new passwords do not match');
    if (passwords.current === passwords.next) return toast.error('Choose a new password different from your current one');
    setChangingPassword(true);
    try {
      await api.post('/auth/change-password', { currentPassword: passwords.current, newPassword: passwords.next });
      setPasswords({ current: '', next: '', confirm: '' });
      setPasswordChanged(true);
      setResetSent(false);
      toast.success('Password changed');
    } catch (error) {
      toast.error(error.error || 'Could not change your password');
    } finally { setChangingPassword(false); }
  };

  const requestResetLink = async () => {
    setSendingReset(true);
    setResetSent(false);
    try {
      await api.post('/auth/request-password-change');
      setResetSent(true);
      toast.success(`Password reset link sent to ${account?.email}`);
    } catch (error) {
      toast.error(error.error || 'Could not send the reset link');
    } finally { setSendingReset(false); }
  };

  if (loading) return <div className="flex min-h-[55vh] items-center justify-center"><Loader2 className="animate-spin text-[#A0604E]" size={32}/></div>;
  if (loadError) return <div className="mx-auto mt-12 max-w-xl rounded-2xl border border-rose-100 bg-white p-8 text-center shadow-sm"><h1 className="text-xl font-black text-[#1A1A1A]">Settings could not load</h1><p className="mt-2 text-sm text-slate-500">{loadError}</p><button type="button" onClick={loadAccount} className="mt-5 h-11 rounded-xl bg-[#A0604E] px-5 text-xs font-bold text-white hover:bg-[#8B4D36]">Try again</button></div>;

  const avatar = account?.profile_photo;
  const displayName = profile.display_name || account?.email?.split('@')[0] || 'User';

  return <div className="mx-auto max-w-[1160px] space-y-8 animate-in fade-in duration-300">
    <header className="border-b border-[#F3F4F6] pb-6">
      <span className="mb-2 block text-[10px] font-black uppercase tracking-[0.35em] text-[#A0604E]">Your account</span>
      <h1 className="text-3xl font-black tracking-tight text-[#1A1A1A]">Settings</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-500">Update the details people see and manage how you sign in.</p>
    </header>

    <nav aria-label="Settings sections" className="flex flex-wrap gap-2">
      <a href="#profile" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-600 hover:border-[#A0604E]/40 hover:text-[#A0604E]">Profile</a>
      <a href="#password" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-600 hover:border-[#A0604E]/40 hover:text-[#A0604E]">Password & sign-in</a>
      {isAdmin && <a href="#staff-access" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-600 hover:border-[#A0604E]/40 hover:text-[#A0604E]">Staff access</a>}
    </nav>

    <section id="profile" className="scroll-mt-24 rounded-[28px] border border-[#F0EDEA] bg-white p-5 shadow-sm md:p-8">
      <div className="mb-7 flex items-start gap-4">
        <div className="rounded-2xl bg-[#FDF5F3] p-3 text-[#A0604E]"><Users size={20}/></div>
        <div><h2 className="text-lg font-black text-[#1A1A1A]">Profile</h2><p className="mt-1 text-sm text-slate-500">These details identify you in the app and activity records.</p></div>
      </div>

      <div className="mb-8 flex flex-col gap-4 rounded-2xl bg-[#FAF9F7] p-4 sm:flex-row sm:items-center">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white bg-[#FDF5F3] text-2xl font-black text-[#A0604E] shadow-sm">
          {avatar ? <img src={avatar} alt={`${displayName} profile`} className="h-full w-full object-cover"/> : displayName[0]?.toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-[#1A1A1A]">Profile photo</p>
          <p className="mt-1 text-sm text-slate-500">JPEG, PNG or WebP. Maximum 2 MB. The new photo saves as soon as the upload finishes.</p>
        </div>
        <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={uploadPhoto}/>
        <div className="flex shrink-0 flex-wrap gap-2">
        <button type="button" onClick={() => photoInput.current?.click()} disabled={uploadingPhoto || removingPhoto} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:border-[#A0604E]/40 hover:text-[#A0604E] disabled:opacity-60">
          {uploadingPhoto ? <Loader2 size={16} className="animate-spin"/> : <Camera size={16}/>} {uploadingPhoto ? 'Uploading…' : 'Change photo'}
        </button>
        {avatar && <button type="button" onClick={removePhoto} disabled={uploadingPhoto || removingPhoto} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60">
          {removingPhoto ? <Loader2 size={16} className="animate-spin"/> : <Trash2 size={15}/>} {removingPhoto ? 'Removing…' : 'Remove photo'}
        </button>}
        </div>
      </div>

      <form onSubmit={saveProfile} className="space-y-6">
        <div className="grid gap-5 md:grid-cols-2">
          <label className="block text-sm font-semibold text-slate-700">Display name
            <input className="input-field mt-2" autoComplete="name" maxLength={100} required value={profile.display_name} onChange={event => setProfile(current => ({ ...current, display_name: event.target.value }))} placeholder="Your name"/>
          </label>
          <label className="block text-sm font-semibold text-slate-700">Phone number <span className="font-normal text-slate-400">optional</span>
            <input className="input-field mt-2" type="tel" autoComplete="tel" maxLength={30} value={profile.phone} onChange={event => setProfile(current => ({ ...current, phone: event.target.value }))} placeholder="e.g. +254 712 345 678"/>
          </label>
          <label className="block text-sm font-semibold text-slate-700">Job title <span className="font-normal text-slate-400">optional</span>
            <input className="input-field mt-2" autoComplete="organization-title" maxLength={100} value={profile.job_title} onChange={event => setProfile(current => ({ ...current, job_title: event.target.value }))} placeholder="e.g. Kitchen manager"/>
          </label>
          <div className="block text-sm font-semibold text-slate-700">Email address
            <div className="mt-2 flex h-[52px] items-center gap-2 truncate rounded-[18px] border border-slate-200 bg-slate-50 px-5 text-sm font-medium text-slate-500"><Mail size={15} className="shrink-0"/>{account?.email}</div>
            <p className="mt-1 text-xs font-normal text-slate-400">To change this email, ask an administrator.</p>
          </div>
        </div>
        <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-slate-500" aria-live="polite">{profileDirty ? 'You have unsaved profile changes.' : 'Your profile is up to date.'}</div>
          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            {profileDirty && <button type="button" onClick={() => setProfile(savedProfile)} className="h-11 rounded-xl px-4 text-xs font-bold text-slate-500 hover:bg-slate-50">Discard changes</button>}
            <button type="submit" disabled={savingProfile || !profileDirty} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#A0604E] px-5 text-xs font-bold text-white transition hover:bg-[#8B4D36] disabled:cursor-not-allowed disabled:opacity-50">
              {savingProfile ? <Loader2 size={16} className="animate-spin"/> : <Check size={16}/>} {savingProfile ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </div>
      </form>
    </section>

    <section id="password" className="scroll-mt-24 rounded-[28px] border border-[#F0EDEA] bg-white p-5 shadow-sm md:p-8">
      <div className="mb-7 flex items-start gap-4">
        <div className="rounded-2xl bg-[#FDF5F3] p-3 text-[#A0604E]"><LockKeyhole size={20}/></div>
        <div><h2 className="text-lg font-black text-[#1A1A1A]">Password & sign-in</h2><p className="mt-1 text-sm text-slate-500">Change your password here, or email yourself a secure reset link if you can’t remember it.</p></div>
      </div>

      <form onSubmit={changePassword} className="max-w-2xl space-y-5">
        {[
          ['current', 'Current password', 'current-password'],
          ['next', 'New password', 'new-password'],
          ['confirm', 'Confirm new password', 'new-password'],
        ].map(([key, label, autocomplete]) => (
          <label key={key} className="block text-sm font-semibold text-slate-700">{label}
            <span className="relative mt-2 block">
              <input type={showPasswords[key] ? 'text' : 'password'} autoComplete={autocomplete} minLength={key === 'current' ? undefined : 8} maxLength={100} required className="input-field pr-14" value={passwords[key]} onChange={event => setPasswords(current => ({ ...current, [key]: event.target.value }))} placeholder={key === 'current' ? 'Enter your current password' : 'At least 8 characters'} aria-describedby={key === 'next' ? 'password-guidance' : undefined}/>
              <button type="button" aria-label={showPasswords[key] ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`} onClick={() => setShowPasswords(current => ({ ...current, [key]: !current[key] }))} className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-50 hover:text-slate-700">{showPasswords[key] ? <EyeOff size={17}/> : <Eye size={17}/>}</button>
            </span>
            {key === 'next' && <span id="password-guidance" className="mt-1 block text-xs font-normal text-slate-400">Use a password you haven’t used for another account. Passphrases are okay.</span>}
          </label>
        ))}
        {passwordChanged && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Your password was changed successfully.</p>}
        <button type="submit" disabled={changingPassword || !passwords.current || !passwords.next || !passwords.confirm} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#A0604E] px-5 text-xs font-bold text-white hover:bg-[#8B4D36] disabled:cursor-not-allowed disabled:opacity-50">
          {changingPassword ? <Loader2 size={16} className="animate-spin"/> : <KeyRound size={16}/>} {changingPassword ? 'Changing password…' : 'Change password'}
        </button>
      </form>

      <div className="mt-7 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="text-sm font-semibold text-slate-700">Forgot your current password?</p><p className="mt-1 text-xs text-slate-500">We’ll send a one-time reset link to {account?.email}.</p></div>
        <button type="button" onClick={requestResetLink} disabled={sendingReset} className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-700 hover:border-[#A0604E]/40 hover:text-[#A0604E] disabled:opacity-60">
          {sendingReset ? <Loader2 size={16} className="animate-spin"/> : <Mail size={16}/>} {sendingReset ? 'Sending…' : 'Email me a reset link'}
        </button>
      </div>
      {resetSent && <p role="status" className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">The reset link was sent. Check your inbox and spam folder.</p>}
    </section>

    {isAdmin && <section id="staff-access" className="scroll-mt-24 rounded-[28px] border border-[#F0EDEA] bg-white p-5 shadow-sm md:p-8">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className="rounded-2xl bg-[#FDF5F3] p-3 text-[#A0604E]"><ShieldCheck size={20}/></div>
        <div className="flex-1"><h2 className="text-lg font-black text-[#1A1A1A]">Staff access</h2><p className="mt-1 text-sm text-slate-500">Invite staff, update roles, or review account status in the staff directory.</p></div>
        <Link to="/admin/users" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-700 hover:border-[#A0604E]/40 hover:text-[#A0604E]">Open user management <ChevronRight size={16}/></Link>
      </div>
    </section>}

    <p className="pb-4 text-center text-xs text-slate-400"><Activity className="mr-1 inline" size={13}/>Changes are saved to your Swiss Side account.</p>
  </div>;
}
