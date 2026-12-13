import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, signInWithGoogle, signOutFirebase } from '../lib/firebase.ts';
import {
  ensureUserProfile,
  getUserListEntries,
  getUserNotifications,
} from '../lib/firestoreService.ts';
import type { ListEntry, PublicUser } from '../types.ts';

interface AuthContextValue {
  user: PublicUser | null;
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  loading: boolean;
  unreadNotifications: number;
  myListMap: Map<number, ListEntry>;
  refreshUser: () => Promise<void>;
  refreshMyList: () => Promise<void>;
  signInGoogle: () => Promise<void>;
  updateLocalUser: (user: PublicUser) => void;
  logout: () => Promise<void>;
  openAuthModal: (mode?: 'login' | 'register' | 'forgot') => void;
  authModalOpen: boolean;
  authModalMode: 'login' | 'register' | 'forgot';
  closeAuthModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [myListMap, setMyListMap] = useState<Map<number, ListEntry>>(new Map());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'forgot'>('login');

  const loadUserWorkspace = useCallback(async (fbUser: FirebaseUser) => {
    const profile = await ensureUserProfile(fbUser);
    setUser(profile);

    const [entries, notifs] = await Promise.all([
      getUserListEntries(fbUser.uid).catch(() => [] as ListEntry[]),
      getUserNotifications(fbUser.uid).catch(() => []),
    ]);

    const nextMap = new Map<number, ListEntry>();
    for (const entry of entries) {
      nextMap.set(entry.mediaId, entry);
    }
    setMyListMap(nextMap);
    setUnreadNotifications(notifs.filter((n) => !n.read).length);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        try {
          await loadUserWorkspace(fbUser);
        } catch (err) {
          console.error('Failed to hydrate Firebase user workspace:', err);
        }
      } else {
        setUser(null);
        setMyListMap(new Map());
        setUnreadNotifications(0);
      }
      setAuthReady(true);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [loadUserWorkspace]);

  const refreshMyList = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      setMyListMap(new Map());
      return;
    }
    try {
      const entries = await getUserListEntries(uid);
      const next = new Map<number, ListEntry>();
      for (const entry of entries) {
        next.set(entry.mediaId, entry);
      }
      setMyListMap(next);
    } catch {
      // keep existing state on transient error
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      setUser(null);
      setMyListMap(new Map());
      setUnreadNotifications(0);
      return;
    }
    await loadUserWorkspace(fbUser);
  }, [loadUserWorkspace]);

  const signInGoogle = useCallback(async () => {
    await signInWithGoogle();
    setAuthModalOpen(false);
  }, []);

  const updateLocalUser = useCallback((nextUser: PublicUser) => {
    setUser(nextUser);
  }, []);

  const logout = useCallback(async () => {
    await signOutFirebase();
    setUser(null);
    setFirebaseUser(null);
    setUnreadNotifications(0);
    setMyListMap(new Map());
  }, []);

  const openAuthModal = useCallback((mode: 'login' | 'register' | 'forgot' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        authReady,
        loading,
        unreadNotifications,
        myListMap,
        refreshUser,
        refreshMyList,
        signInGoogle,
        updateLocalUser,
        logout,
        openAuthModal,
        authModalOpen,
        authModalMode,
        closeAuthModal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
