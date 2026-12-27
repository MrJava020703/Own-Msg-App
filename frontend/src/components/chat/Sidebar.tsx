import { useEffect, useState } from 'react';
import {
  Archive,
  Bell,
  Lock,
  LogOut,
  MessageSquarePlus,
  Moon,
  Music2,
  Pin,
  Search,
  Settings,
  Sun,
  Users,
  VolumeX,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Video,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, BrandLogo, SkeletonRow, formatDuration, formatShortTime } from '../common/UI';
import type { CallRecord, Conversation, User } from '../../types';

export type SidebarTab = 'all' | 'groups' | 'calls' | 'contacts' | 'archived' | 'locked';

export function Sidebar({
  conversations,
  loading,
  activeId,
  tab,
  onTabChange,
  onSelectConversation,
  onStartPrivateChat,
  onOpenNewGroup,
  onOpenSettings,
  onOpenNotifications,
  onOpenCalls,
  onCallBackRecord,
  onLogout,
  lockedUnlocked,
  onRequestUnlock,
  onRelock,
}: {
  conversations: Conversation[];
  loading: boolean;
  activeId: string | null;
  tab: SidebarTab;
  onTabChange: (t: SidebarTab) => void;
  onSelectConversation: (c: Conversation) => void;
  onStartPrivateChat: (u: User) => void;
  onOpenNewGroup: () => void;
  onOpenSettings: () => void;
  onOpenNotifications: () => void;
  onOpenCalls: () => void;
  onCallBackRecord: (record: CallRecord) => void;
  onLogout: () => void;
  lockedUnlocked: boolean;
  onRequestUnlock: () => void;
  onRelock: () => void;
}) {
  const user = useAppStore((s) => s.user);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const unreadNotifications = useAppStore((s) => s.unreadNotifications);
  const setMusicDrawerOpen = useAppStore((s) => s.setMusicDrawerOpen);
  const callHistory = useAppStore((s) => s.callHistory);
  const setCallHistory = useAppStore((s) => s.setCallHistory);

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const [contacts, setContacts] = useState<{ id: string; user: User }[]>([]);
  const [loadingCalls, setLoadingCalls] = useState(false);

  useEffect(() => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    const t = window.setTimeout(() => {
      api<User[]>(`/users/search?q=${encodeURIComponent(query.trim())}`)
        .then(setSearchResults)
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 220);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (tab === 'contacts') {
      api<{ id: string; user: User }[]>('/contacts')
        .then(setContacts)
        .catch(() => setContacts([]));
    }
    if (tab === 'calls') {
      setLoadingCalls(true);
      api<CallRecord[]>('/calls')
        .then(setCallHistory)
        .catch(() => null)
        .finally(() => setLoadingCalls(false));
    }
  }, [tab, setCallHistory]);

  const displayedChats = conversations.filter((c) => {
    if (tab === 'groups') return c.type === 'GROUP';
    return true;
  });

  const peerOf = (c: Conversation) =>
    c.type === 'PRIVATE' ? c.participants.find((p) => p.userId !== user?.id)?.user : undefined;

  const titleOf = (c: Conversation) =>
    c.type === 'GROUP' ? c.group?.name || 'Group' : peerOf(c)?.displayName || 'Conversation';

  const previewOf = (c: Conversation) => {
    const last = c.messages?.[0];
    if (!last) return c.type === 'GROUP' ? `${c.group?._count?.members ?? c.participants.length} members` : 'No messages yet';
    if (last.deletedAt) return 'Message deleted';
    if (last.type === 'IMAGE') return '📷 Photo';
    if (last.type === 'VIDEO') return '🎥 Video';
    if (last.type === 'VOICE' || last.type === 'AUDIO') return '🎤 Voice message';
    if (last.type === 'STICKER') return '✨ Sticker';
    if (last.type === 'GIF') return 'GIF';
    if (last.type === 'MUSIC') return `🎵 ${last.metadata?.title || 'Music track'}`;
    if (last.type === 'FILE') return `📎 ${last.content || 'Attachment'}`;
    return last.content;
  };

  return (
    <aside className="flex flex-col h-full bg-[var(--bg-panel)] border-r border-[var(--border)] select-none">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size={32} />
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold tracking-tight truncate">Relay</h2>
            <p className="text-[11px] text-[var(--text-muted)] truncate">@{user?.username || user?.displayName}</p>
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => setTheme(theme === 'LIGHT' ? 'DARK' : 'LIGHT')}
            title="Toggle theme"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            {theme === 'LIGHT' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
          <button
            onClick={onOpenNotifications}
            title="Notifications"
            className="relative p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifications > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
            )}
          </button>
          <button
            onClick={onOpenNewGroup}
            title="New group"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <MessageSquarePlus className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="px-3.5 pt-3 pb-2">
        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people, @username or email..."
            aria-label="Search users"
            className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] focus:border-blue-500 pl-9 pr-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none transition"
          />
        </div>
      </div>

      {/* Tabs */}
      {!query && (
        <div className="flex items-center gap-1 px-3 pb-2 overflow-x-auto no-scrollbar">
          {[
            { id: 'all', label: 'Chats' },
            { id: 'groups', label: 'Groups', icon: Users },
            { id: 'calls', label: 'Calls', icon: Phone },
            { id: 'contacts', label: 'Contacts' },
            { id: 'archived', label: 'Archive', icon: Archive },
            { id: 'locked', label: 'Locked', icon: Lock },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => onTabChange(item.id as SidebarTab)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer transition inline-flex items-center gap-1 ${
                tab === item.id
                  ? 'bg-[var(--accent-soft)] text-blue-400'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {item.icon && <item.icon className="w-3 h-3" />}
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* List Content */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5">
        {query ? (
          <div>
            <p className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              People on Relay
            </p>
            {searching ? (
              <>
                <SkeletonRow />
                <SkeletonRow />
              </>
            ) : searchResults.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-[var(--text-muted)]">No matching users found.</p>
            ) : (
              searchResults.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-[var(--bg-hover)] transition"
                >
                  <Avatar name={u.displayName} src={u.avatar} status={u.status} showStatus={!u.isOnlineHidden} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{u.displayName}</p>
                    <p className="text-xs text-[var(--text-muted)] truncate">
                      {u.username ? `@${u.username}` : u.status === 'ONLINE' ? 'Online' : 'Offline'}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onStartPrivateChat(u);
                      setQuery('');
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white cursor-pointer shrink-0"
                  >
                    Chat
                  </button>
                </div>
              ))
            )}
          </div>
        ) : tab === 'locked' && !lockedUnlocked ? (
          <div className="px-5 py-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-blue-400 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-semibold">Locked Conversations</p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Protected by your server-hashed PIN.
              </p>
            </div>
            <button
              onClick={onRequestUnlock}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
            >
              Unlock with PIN
            </button>
          </div>
        ) : tab === 'calls' ? (
          loadingCalls && callHistory.length === 0 ? (
            <>
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </>
          ) : callHistory.length === 0 ? (
            <div className="px-5 py-12 text-center space-y-2">
              <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] text-blue-400 flex items-center justify-center mx-auto">
                <Phone className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-[var(--text-secondary)]">No calls yet</p>
              <p className="text-xs text-[var(--text-muted)]">
                Your incoming, outgoing, and missed voice & video calls will appear here.
              </p>
            </div>
          ) : (
            callHistory.map((c) => {
              const outgoing = c.callerId === user?.id;
              const other = outgoing ? c.receiver : c.caller;
              const name = c.group?.name || other?.displayName || 'Unknown Caller';
              const avatar = c.group?.avatar || other?.avatar;
              const isMissed = c.status === 'MISSED' || c.status === 'REJECTED';
              const directionLabel =
                c.status === 'MISSED'
                  ? outgoing
                    ? 'Unanswered'
                    : 'Missed'
                  : c.status === 'REJECTED'
                  ? 'Declined'
                  : outgoing
                  ? 'Outgoing'
                  : 'Incoming';

              return (
                <div
                  key={c.id}
                  className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-[var(--bg-hover)] transition"
                >
                  <Avatar name={name} src={avatar} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className={`text-sm font-semibold truncate ${isMissed ? 'text-rose-400' : ''}`}>
                        {name}
                      </p>
                      <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                        {formatShortTime(c.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {isMissed ? (
                        <PhoneMissed className="w-3 h-3 text-rose-400 shrink-0" />
                      ) : outgoing ? (
                        <PhoneOutgoing className="w-3 h-3 text-emerald-400 shrink-0" />
                      ) : (
                        <PhoneIncoming className="w-3 h-3 text-blue-400 shrink-0" />
                      )}
                      <span className="truncate">
                        {directionLabel} · {c.type === 'VIDEO' ? 'Video' : 'Voice'}
                        {c.duration && c.duration > 0 ? ` · ${formatDuration(c.duration)}` : ''}
                      </span>
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      {new Date(c.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCallBackRecord(c)}
                    title={`Call back (${c.type.toLowerCase()})`}
                    className="p-2 rounded-xl hover:bg-[var(--accent-soft)] text-blue-400 cursor-pointer shrink-0"
                  >
                    {c.type === 'VIDEO' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                  </button>
                </div>
              );
            })
          )
        ) : tab === 'contacts' ? (
          contacts.length === 0 ? (
            <p className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
              No saved contacts yet. Search for users above to connect.
            </p>
          ) : (
            contacts.map(({ id, user: cu }) => (
              <button
                key={id}
                onClick={() => onStartPrivateChat(cu)}
                className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[var(--bg-hover)] text-left cursor-pointer transition"
              >
                <Avatar name={cu.displayName} src={cu.avatar} status={cu.status} showStatus={!cu.isOnlineHidden} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{cu.displayName}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {cu.status === 'ONLINE' && !cu.isOnlineHidden ? 'Online' : cu.username ? `@${cu.username}` : 'Offline'}
                  </p>
                </div>
              </button>
            ))
          )
        ) : loading ? (
          <>
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </>
        ) : displayedChats.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              {tab === 'groups'
                ? 'No group chats yet'
                : tab === 'archived'
                ? 'No archived chats'
                : tab === 'locked'
                ? 'No locked chats'
                : 'No conversations yet'}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {tab === 'groups'
                ? 'Create a group to invite friends via link.'
                : 'Search a name, username, or email above to start chatting.'}
            </p>
            {tab === 'locked' && lockedUnlocked && (
              <button onClick={onRelock} className="mt-2 text-xs text-blue-400 hover:underline cursor-pointer">
                Lock again now
              </button>
            )}
          </div>
        ) : (
          <>
            {tab === 'locked' && lockedUnlocked && (
              <div className="flex items-center justify-between px-3 py-1.5 mb-1 rounded-lg bg-[var(--accent-soft)] text-xs text-blue-400">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3 h-3" /> Unlocked
                </span>
                <button onClick={onRelock} className="font-semibold hover:underline cursor-pointer">
                  Re-lock
                </button>
              </div>
            )}
            {displayedChats.map((c) => {
              const peer = peerOf(c);
              const selected = c.id === activeId;
              const last = c.messages?.[0];
              return (
                <button
                  key={c.id}
                  onClick={() => onSelectConversation(c)}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left cursor-pointer transition ${
                    selected ? 'bg-[var(--accent-soft)] border border-blue-500/25' : 'hover:bg-[var(--bg-hover)] border border-transparent'
                  }`}
                >
                  <Avatar
                    name={titleOf(c)}
                    src={c.type === 'GROUP' ? c.group?.avatar : peer?.avatar}
                    status={peer?.status}
                    showStatus={c.type === 'PRIVATE' && !peer?.isOnlineHidden}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold truncate flex items-center gap-1.5">
                        {titleOf(c)}
                        {c.isPinned && <Pin className="w-3 h-3 text-blue-400 shrink-0" />}
                        {c.isMuted && <VolumeX className="w-3 h-3 text-[var(--text-muted)] shrink-0" />}
                      </p>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                        {formatShortTime(last?.createdAt || c.updatedAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-xs text-[var(--text-secondary)] truncate">{previewOf(c)}</p>
                      {(c.unreadCount ?? 0) > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </>
        )}
      </div>

      {/* Bottom Dock */}
      <div className="px-3 py-2.5 border-t border-[var(--border)] flex items-center justify-between gap-1 bg-[var(--bg-elevated)]/60">
        <button
          onClick={onOpenSettings}
          className="flex items-center gap-2 min-w-0 px-2 py-1.5 rounded-xl hover:bg-[var(--bg-hover)] text-left cursor-pointer flex-1"
        >
          <Avatar name={user?.displayName ?? 'Me'} src={user?.avatar} size="xs" status="ONLINE" showStatus />
          <span className="text-xs font-medium truncate">{user?.displayName}</span>
        </button>
        <button onClick={() => setMusicDrawerOpen(true)} title="Music Player" className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
          <Music2 className="w-4 h-4" />
        </button>
        <button onClick={onOpenCalls} title="Call History" className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
          <Phone className="w-4 h-4" />
        </button>
        <button onClick={onOpenSettings} title="Settings" className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
          <Settings className="w-4 h-4" />
        </button>
        <button onClick={onLogout} title="Log out" className="p-2 rounded-xl hover:bg-rose-500/15 text-[var(--text-secondary)] hover:text-rose-400 cursor-pointer">
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
}
