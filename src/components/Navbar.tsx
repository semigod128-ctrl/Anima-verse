import { useEffect, useRef, useState } from 'react';
import { Bell, LogOut, Menu, Moon, Settings, Shield, Sun, User, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { getUserNotifications, markAllNotificationsRead } from '../lib/firestoreService.ts';
import type { AppView, NotificationItem } from '../types.ts';
import { DEFAULT_AVATAR_IMAGE } from '../types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface NavbarProps {
  activeView: AppView;
  onNavigate: (view: AppView, param?: string) => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'home', label: 'Discover' },
  { id: 'daily', label: 'Daily Feed' },
  { id: 'watch', label: 'Watch' },
  { id: 'manga', label: 'Manga' },
  { id: 'browse', label: 'Browse' },
  { id: 'list', label: 'My List' },
  { id: 'social', label: 'Social' },
  { id: 'stats', label: 'Stats' },
];

export function Navbar({ activeView, onNavigate }: NavbarProps) {
  const { theme, toggleTheme } = useTheme();
  const { user, unreadNotifications, refreshUser, logout, openAuthModal } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const openNotifications = async () => {
    const nextState = !notifOpen;
    setNotifOpen(nextState);
    setAccountMenuOpen(false);
    if (nextState && user) {
      setLoadingNotifs(true);
      try {
        const items = await getUserNotifications(user.id);
        setNotifications(items);
      } catch {
        setNotifications([]);
      } finally {
        setLoadingNotifs(false);
      }
    }
  };

  const markAllRead = async () => {
    if (!user) return;
    try {
      await markAllNotificationsRead(user.id);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      await refreshUser();
    } catch {
      // ignore
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/90 dark:border-slate-800/80 bg-white/90 dark:bg-[#0B0F17]/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="font-display text-xl font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4"
        >
          Anime<span className="text-rose-600 dark:text-rose-500">Verse</span>
        </button>

        {/* Zone 2: Primary Navigation Links */}
        <nav className="hidden md:flex items-center gap-5" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const isActive =
              activeView === item.id ||
              (item.id === 'home' && activeView === 'detail') ||
              (item.id === 'watch' && activeView === 'watch-room');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'text-slate-950 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-0.5 bg-rose-600 dark:bg-rose-500" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Install App + Theme Toggle + Primary Account Action */}
        <div ref={menuRef} className="flex items-center gap-2.5 shrink-0 relative">
          <PWAInstallButton compact />

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          {user && (
            <button
              type="button"
              onClick={openNotifications}
              aria-label="Notifications"
              className="relative h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white font-mono text-[10px] font-medium flex items-center justify-center tabular-nums">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              )}
            </button>
          )}

          {user ? (
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen((o) => !o);
                setNotifOpen(false);
              }}
              className="h-9 pl-1.5 pr-3 inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium text-slate-900 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <img
                src={user.avatarUrl || DEFAULT_AVATAR_IMAGE}
                alt={user.username}
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-md object-cover bg-slate-200 dark:bg-slate-800"
              />
              <span className="max-w-[100px] truncate hidden sm:inline">{user.username}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="h-9 px-4 inline-flex items-center justify-center rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="md:hidden h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>

          {/* Notifications Dropdown */}
          {notifOpen && user && (
            <div className="absolute right-0 top-12 w-80 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] shadow-xl overflow-hidden z-50">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  Notifications
                </span>
                {notifications.some((n) => !n.read) && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                {loadingNotifs ? (
                  <div className="p-4 text-xs text-slate-500 dark:text-slate-400">Loading...</div>
                ) : notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No notifications yet.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        if (n.linkView === 'profile' && n.linkId) {
                          onNavigate('profile', n.linkId);
                        } else if (n.linkView === 'detail' && n.linkId) {
                          onNavigate('detail', n.linkId);
                        } else if (n.linkView === 'social') {
                          onNavigate('social');
                        }
                      }}
                      className={`w-full text-left px-4 py-3 text-xs transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer ${
                        !n.read ? 'bg-rose-50/50 dark:bg-rose-500/5' : ''
                      }`}
                    >
                      <p className="text-slate-800 dark:text-slate-200 leading-relaxed">
                        {n.message}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {new Date(n.createdAt).toLocaleDateString()}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Account Menu Dropdown */}
          {accountMenuOpen && user && (
            <div className="absolute right-0 top-12 w-56 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121824] shadow-xl py-1.5 z-50">
              <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {user.username}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {user.emailVerified ? 'Verified account' : 'Email unverified'} ·{' '}
                  {user.role === 'admin' ? 'Admin' : 'Member'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onNavigate('profile', user.username);
                }}
                className="w-full px-3.5 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
              >
                <User className="w-4 h-4 text-slate-500" />
                My Profile
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onNavigate('settings');
                }}
                className="w-full px-3.5 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
              >
                <Settings className="w-4 h-4 text-slate-500" />
                Account Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onNavigate('admin');
                }}
                className="w-full px-3.5 py-2 text-left text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
              >
                <Shield className="w-4 h-4 text-slate-500" />
                Admin Console
              </button>
              <div className="my-1 border-t border-slate-200 dark:border-slate-800" />
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  void logout();
                }}
                className="w-full px-3.5 py-2 text-left text-sm text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 flex items-center gap-2.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0F17] px-4 py-3 flex flex-wrap gap-2">
          {NAV_ITEMS.map((item) => {
            const isActive =
              activeView === item.id || (item.id === 'watch' && activeView === 'watch-room');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate(item.id);
                }}
                className={`px-3 py-2 rounded-lg text-sm font-medium ${
                  isActive
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <PWAInstallButton onAction={() => setMobileMenuOpen(false)} />
        </div>
      )}
    </header>
  );
}
