import { useEffect, useState, type FormEvent } from 'react';
import { deleteUser } from 'firebase/auth';
import { CheckCircle2, Moon, Sun, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { auth } from '../lib/firebase.ts';
import { deleteUserAccountData, updateUserProfile } from '../lib/firestoreService.ts';
import {
  DEFAULT_AVATAR_IMAGE,
  DEFAULT_BANNER_IMAGE,
  HERO_FALLBACK_IMAGE,
} from '../types.ts';

interface SettingsPageProps {
  onAccountDeleted: () => void;
}

export function SettingsPage({ onAccountDeleted }: SettingsPageProps) {
  const { user, openAuthModal, refreshUser, logout } = useAuth();
  const { theme, setTheme } = useTheme();

  const [username, setUsername] = useState(user?.username ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? DEFAULT_AVATAR_IMAGE);
  const [bannerUrl, setBannerUrl] = useState(user?.bannerUrl ?? DEFAULT_BANNER_IMAGE);
  const [saving, setSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  // Account deletion confirmation
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setUsername(user.username);
    setBio(user.bio);
    setAvatarUrl(user.avatarUrl || DEFAULT_AVATAR_IMAGE);
    setBannerUrl(user.bannerUrl || DEFAULT_BANNER_IMAGE);
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="text-2xl font-bold text-slate-950 dark:text-white">Account Settings</h1>
        <p className="text-sm text-slate-500 mt-2">Sign in to manage your account and preferences.</p>
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="mt-5 h-10 px-5 rounded-lg bg-rose-600 text-white text-sm font-medium cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setProfileMsg(null);
    setProfileErr(null);
    try {
      await updateUserProfile(user.id, { username, bio, avatarUrl, bannerUrl });
      await refreshUser();
      setProfileMsg('Profile saved to Cloud Firestore.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    setDeleteErr(null);
    if (deleteConfirm.trim().toUpperCase() !== 'DELETE') {
      setDeleteErr('Please type DELETE to confirm permanent account removal.');
      return;
    }
    setDeleting(true);
    try {
      await deleteUserAccountData(user.id);
      if (auth.currentUser) {
        try {
          await deleteUser(auth.currentUser);
        } catch (authErr) {
          const code = (authErr as { code?: string })?.code ?? '';
          if (code === 'auth/requires-recent-login') {
            await logout();
            onAccountDeleted();
            return;
          }
        }
      }
      await logout();
      onAccountDeleted();
    } catch (err) {
      setDeleteErr(err instanceof Error ? err.message : 'Failed to delete account');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 pb-16 space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
          Account Settings
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Manage your public profile, appearance theme, Google authentication status, and account data.
        </p>
      </div>

      {/* Appearance Theme Switch */}
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-950 dark:text-white">Appearance</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Switch between Dark Mode (default) and Light Mode at any time.
          </p>
        </div>
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 self-start">
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              theme === 'dark'
                ? 'bg-white dark:bg-[#182030] text-slate-950 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            Dark
          </button>
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              theme === 'light'
                ? 'bg-white dark:bg-[#182030] text-slate-950 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            Light
          </button>
        </div>
      </section>

      {/* Google Account Verification Status */}
      <section className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Google Account & Security
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {user.email || 'Signed in with Google'} · Managed via Firebase Authentication
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
          <CheckCircle2 className="w-4 h-4" />
          {user.emailVerified ? 'Verified Email' : 'Connected'}
        </span>
      </section>

      {/* Profile Customization */}
      <form
        onSubmit={handleSaveProfile}
        className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] space-y-4"
      >
        <h2 className="text-base font-bold text-slate-950 dark:text-white">Profile Details</h2>
        {profileMsg && <p className="text-xs text-emerald-600 dark:text-emerald-400">{profileMsg}</p>}
        {profileErr && <p className="text-xs text-rose-500">{profileErr}</p>}

        <label className="block">
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Username
          </span>
          <input
            type="text"
            required
            minLength={3}
            maxLength={24}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm"
          />
        </label>

        <label className="block">
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Biography
          </span>
          <textarea
            rows={3}
            maxLength={400}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Favourite genres, studios, or current seasonal picks..."
            className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Avatar Image URL (https://)
            </span>
            <input
              type="text"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Cover Banner URL (https://)
            </span>
            <input
              type="text"
              value={bannerUrl}
              onChange={(e) => setBannerUrl(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => setBannerUrl(DEFAULT_BANNER_IMAGE)}
            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            Use Manga Archive Banner
          </button>
          <button
            type="button"
            onClick={() => setBannerUrl(HERO_FALLBACK_IMAGE)}
            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            Use Tokyo Dusk Banner
          </button>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-sm font-medium cursor-pointer"
        >
          {saving ? 'Saving...' : 'Save Profile'}
        </button>
      </form>

      {/* Account Deletion */}
      <form
        onSubmit={handleDeleteAccount}
        className="p-6 rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/40 dark:bg-rose-500/5 space-y-4"
      >
        <div>
          <h2 className="text-base font-bold text-rose-700 dark:text-rose-400">Delete Account</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Permanently remove your Firestore profile, watchlists, favourites, and custom collections. Type DELETE to confirm.
          </p>
        </div>
        {deleteErr && <p className="text-xs text-rose-600">{deleteErr}</p>}
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            required
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder="Type DELETE to confirm"
            className="flex-1 h-10 px-3 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-white dark:bg-[#0B0F17] text-sm font-mono"
          />
          <button
            type="submit"
            disabled={deleting}
            className="h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            {deleting ? 'Deleting...' : 'Delete Account'}
          </button>
        </div>
      </form>
    </div>
  );
}
