import { create } from 'zustand';
import type { AuthUser, CallRecord, Conversation, NotificationItem, ThemePreference, Track } from '../types';

const CACHE_USER_KEY = 'relay-cache-user';
const CACHE_CONVS_KEY = 'relay-cache-convs';
const AUTH_CHANNEL_NAME = 'relay-auth-sync';

export const authBroadcast =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(AUTH_CHANNEL_NAME) : null;

export function notifyAuthChange(type: 'login' | 'logout') {
  try {
    authBroadcast?.postMessage({ type, ts: Date.now() });
  } catch {
    // ignore
  }
}

function readCachedUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(CACHE_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    return parsed?.id ? parsed : null;
  } catch {
    return null;
  }
}

function readCachedConvs(): Conversation[] {
  try {
    const raw = localStorage.getItem(CACHE_CONVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearAppCache() {
  try {
    localStorage.removeItem(CACHE_USER_KEY);
    localStorage.removeItem(CACHE_CONVS_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface Toast {
  id: string;
  title: string;
  description?: string;
  tone?: 'info' | 'success' | 'error' | 'warning';
}

interface AppState {
  user: AuthUser | null;
  authChecked: boolean;
  setUser: (u: AuthUser | null) => void;
  setAuthChecked: (v: boolean) => void;

  theme: ThemePreference;
  setTheme: (t: ThemePreference) => void;

  conversations: Conversation[];
  setConversations: (c: Conversation[] | ((prev: Conversation[]) => Conversation[])) => void;

  callHistory: CallRecord[];
  setCallHistory: (items: CallRecord[]) => void;

  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;

  notifications: NotificationItem[];
  unreadNotifications: number;
  setNotifications: (items: NotificationItem[], unread: number) => void;
  setUnreadNotifications: (count: number) => void;
  pushNotification: (n: NotificationItem) => void;

  // Integrated Music Player
  musicQueue: Track[];
  currentTrack: Track | null;
  isPlaying: boolean;
  musicDrawerOpen: boolean;
  setMusicQueue: (tracks: Track[]) => void;
  playTrack: (track: Track, queue?: Track[]) => void;
  togglePlay: () => void;
  setIsPlaying: (v: boolean) => void;
  setMusicDrawerOpen: (v: boolean) => void;
  nextTrack: () => void;
  prevTrack: () => void;

  // Toasts
  toasts: Toast[];
  toast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
}

function applyTheme(theme: ThemePreference) {
  const root = document.documentElement;
  if (theme === 'SYSTEM') {
    const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
    root.dataset.theme = prefersLight ? 'light' : 'dark';
  } else {
    root.dataset.theme = theme === 'LIGHT' ? 'light' : 'dark';
  }
}

const initialTheme = (localStorage.getItem('relay-theme') as ThemePreference) || 'DARK';
if (typeof document !== 'undefined') applyTheme(initialTheme);

const cachedUser = typeof window !== 'undefined' ? readCachedUser() : null;
const cachedConvs = cachedUser && typeof window !== 'undefined' ? readCachedConvs() : [];

export const useAppStore = create<AppState>((set, get) => ({
  user: cachedUser,
  authChecked: Boolean(cachedUser),
  setUser: (user) => {
    set({ user });
    try {
      if (user) {
        // Store only non-sensitive display shell for instant reload hydration
        localStorage.setItem(CACHE_USER_KEY, JSON.stringify(user));
      } else {
        clearAppCache();
      }
    } catch {
      // ignore quota errors
    }
    if (user?.settings?.theme) {
      applyTheme(user.settings.theme);
      localStorage.setItem('relay-theme', user.settings.theme);
      set({ theme: user.settings.theme });
    }
    if (user?.settings?.fontSize) {
      document.documentElement.dataset.fontSize = user.settings.fontSize;
      localStorage.setItem('relay-font-size', user.settings.fontSize);
    }
  },
  setAuthChecked: (authChecked) => set({ authChecked }),

  theme: initialTheme,
  setTheme: (theme) => {
    applyTheme(theme);
    localStorage.setItem('relay-theme', theme);
    set({ theme });
  },

  conversations: cachedConvs,
  setConversations: (c) =>
    set((s) => {
      const next = typeof c === 'function' ? c(s.conversations) : c;
      try {
        // Only cache non-locked active conversations for instant reload preview
        const safe = next.filter((conv) => !conv.isLocked).slice(0, 40);
        localStorage.setItem(CACHE_CONVS_KEY, JSON.stringify(safe));
      } catch {
        // ignore quota errors
      }
      return { conversations: next };
    }),

  callHistory: [],
  setCallHistory: (callHistory) => set({ callHistory }),

  activeConversationId: null,
  setActiveConversationId: (activeConversationId) => set({ activeConversationId }),

  notifications: [],
  unreadNotifications: 0,
  setNotifications: (notifications, unreadNotifications) => set({ notifications, unreadNotifications }),
  setUnreadNotifications: (unreadNotifications) => set({ unreadNotifications }),
  pushNotification: (n) =>
    set((s) => ({
      notifications: [n, ...s.notifications].slice(0, 60),
      unreadNotifications: s.unreadNotifications + 1,
    })),

  musicQueue: [],
  currentTrack: null,
  isPlaying: false,
  musicDrawerOpen: false,
  setMusicQueue: (musicQueue) => set({ musicQueue }),
  playTrack: (track, queue) =>
    set((s) => ({
      currentTrack: track,
      musicQueue: queue ?? (s.musicQueue.some((t) => t.id === track.id) ? s.musicQueue : [track, ...s.musicQueue]),
      isPlaying: true,
    })),
  togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setMusicDrawerOpen: (musicDrawerOpen) => set({ musicDrawerOpen }),
  nextTrack: () => {
    const { musicQueue, currentTrack } = get();
    if (!musicQueue.length) return;
    const idx = musicQueue.findIndex((t) => t.id === currentTrack?.id);
    const next = musicQueue[(idx + 1) % musicQueue.length];
    set({ currentTrack: next, isPlaying: true });
  },
  prevTrack: () => {
    const { musicQueue, currentTrack } = get();
    if (!musicQueue.length) return;
    const idx = musicQueue.findIndex((t) => t.id === currentTrack?.id);
    const prev = musicQueue[(idx - 1 + musicQueue.length) % musicQueue.length];
    set({ currentTrack: prev, isPlaying: true });
  },

  toasts: [],
  toast: (t) => {
    const id = Math.random().toString(36).slice(2);
    set((s) => ({ toasts: [...s.toasts, { ...t, id }] }));
    window.setTimeout(() => get().dismissToast(id), 4200);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
