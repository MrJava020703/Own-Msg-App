import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PhoneIncoming, PhoneMissed, PhoneOutgoing } from 'lucide-react';
import { api, ApiError, tryRefresh } from '../services/api';
import { socket } from '../services/socket';
import { disablePushForLogout, showBrowserMessage } from '../services/notifications';
import { notifyAuthChange, useAppStore } from '../store/useAppStore';
import { Sidebar, type SidebarTab } from '../components/chat/Sidebar';
import { ChatPanel } from '../components/chat/ChatPanel';
import { RightPanel } from '../components/chat/RightPanel';
import { CreateGroupModal, ForwardModal, LockPinModal } from '../components/chat/Modals';
import { CallOverlay } from '../components/call/CallOverlay';
import { MusicPlayer } from '../components/music/MusicPlayer';
import { SettingsView } from '../components/settings/SettingsView';
import { Avatar, Modal, formatDuration } from '../components/common/UI';
import type { AuthUser, CallRecord, Conversation, Message, NotificationItem, User } from '../types';

function mergeSorted(existing: Message[], incoming: Message[]): Message[] {
  const map = new Map<string, Message>();
  for (const m of existing) map.set(m.id, m);
  for (const m of incoming) map.set(m.id, m);
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

const seenNotifIds = new Set<string>();

export function DashboardPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const {
    user,
    setUser,
    conversations,
    setConversations,
    activeConversationId,
    setActiveConversationId,
    notifications,
    setNotifications,
    setUnreadNotifications,
    callHistory,
    setCallHistory,
    pushNotification,
    toast,
  } = useAppStore();

  const [tab, setTab] = useState<SidebarTab>('all');
  const [loadingChats, setLoadingChats] = useState(() => useAppStore.getState().conversations.length === 0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [typingLabel, setTypingLabel] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');

  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [forwardMessageId, setForwardMessageId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [callsOpen, setCallsOpen] = useState(false);

  const [lockedUnlocked, setLockedUnlocked] = useState(false);
  const [lockModal, setLockModal] = useState<{ open: boolean; mode: 'set' | 'unlock' | 'recover' }>({
    open: false,
    mode: 'unlock',
  });

  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeConversationId;

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;

  // CRITICAL FIX: Push/pop browser history state on mobile navigation
  // so pressing the hardware/browser Back button returns to the chat list instead of leaving /app or logging out!
  useEffect(() => {
    const onPopState = () => {
      if (infoOpen) {
        setInfoOpen(false);
      } else if (settingsOpen) {
        setSettingsOpen(false);
      } else if (mobileView === 'chat') {
        setMobileView('list');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [infoOpen, settingsOpen, mobileView]);

  const loadConversations = useCallback(
    async (filterTab: SidebarTab = tab) => {
      setLoadingChats(true);
      try {
        const filter =
          filterTab === 'archived' ? 'archived' : filterTab === 'locked' ? 'locked' : 'active';
        const data = await api<Conversation[]>(`/conversations?filter=${filter}`);
        setConversations(data);
        return data;
      } catch (err: any) {
        if (err?.code === 'CHAT_LOCKED') {
          setLockedUnlocked(false);
          setConversations([]);
        }
        return [];
      } finally {
        setLoadingChats(false);
      }
    },
    [tab, setConversations]
  );

  const openConversation = useCallback(
    async (conv: Conversation) => {
      setActiveConversationId(conv.id);
      setMobileView('chat');
      setInfoOpen(false);
      setMessages([]);
      setNextCursor(null);
      setTypingLabel(null);
      window.history.pushState({ relayView: 'chat', convId: conv.id }, '');
      if (socket.connected) {
        socket.emit('conversation:join', { conversationId: conv.id }, () => {});
      }
      try {
        const page = await api<{ messages: Message[]; nextCursor: string | null }>(
          `/conversations/${conv.id}/messages?limit=40`
        );
        setMessages(page.messages);
        setNextCursor(page.nextCursor);
        setConversations((prev) =>
          prev.map((c) => (c.id === conv.id ? { ...c, unreadCount: 0 } : c))
        );
        if (socket.connected) {
          socket.emit('message:read', { conversationId: conv.id }, () => {});
        }
      } catch (err: any) {
        if (err?.code === 'CHAT_LOCKED') {
          setLockModal({ open: true, mode: 'unlock' });
        } else {
          toast({ title: 'Could not load messages', description: err?.message, tone: 'error' });
        }
      }
    },
    [setActiveConversationId, setConversations, toast]
  );

  const openConversationById = useCallback(
    async (id: string) => {
      const existing = conversations.find((c) => c.id === id);
      if (existing) {
        await openConversation(existing);
        return;
      }
      const list = await loadConversations('all');
      const found = list.find((c) => c.id === id);
      if (found) await openConversation(found);
    },
    [conversations, loadConversations, openConversation]
  );

  const loadCalls = useCallback(async () => {
    try {
      const data = await api<CallRecord[]>('/calls');
      setCallHistory(data);
    } catch {
      // ignore
    }
  }, [setCallHistory]);

  // Single fast bootstrap request on load/refresh
  useEffect(() => {
    if (params.get('googleLinked') === '1') {
      toast({ title: 'Google account linked!', tone: 'success' });
    }
    api<{
      user: AuthUser;
      conversations: Conversation[];
      unreadNotifications: number;
      lockStatus: { hasPin: boolean; isUnlocked: boolean; lockedCount: number };
    }>('/bootstrap')
      .then((boot) => {
        setUser(boot.user);
        setConversations(boot.conversations);
        setUnreadNotifications(boot.unreadNotifications);
        setLockedUnlocked(boot.lockStatus.isUnlocked);
        const targetId = params.get('c');
        if (targetId) {
          const found = boot.conversations.find((c) => c.id === targetId);
          if (found) void openConversation(found);
        }
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
          nav('/login', { replace: true });
        }
      })
      .finally(() => setLoadingChats(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const firstTabRender = useRef(true);
  useEffect(() => {
    if (firstTabRender.current) {
      firstTabRender.current = false;
      return;
    }
    if (tab === 'locked' && !lockedUnlocked) {
      setConversations([]);
      return;
    }
    if (tab === 'contacts' || tab === 'calls' || tab === 'communities') return;
    void loadConversations(tab);
  }, [tab, lockedUnlocked]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time Socket.IO connection with proactive token refresh on auth error
  useEffect(() => {
    if (!user) return;

    const reportVisibility = () => {
      const visible = document.visibilityState === 'visible' && document.hasFocus() && navigator.onLine;
      if (socket.connected) socket.emit('presence:visibility', { visible });
    };
    const onOnline = () => { if (!socket.connected) socket.connect(); else reportVisibility(); };
    const onOffline = () => { socket.disconnect(); };
    const onPageHide = () => {
      if (socket.connected) socket.emit('presence:visibility', { visible: false });
    };
    document.addEventListener('visibilitychange', reportVisibility);
    window.addEventListener('focus', reportVisibility);
    const onBlur = () => { if (socket.connected) socket.emit('presence:visibility', { visible: false }); };
    window.addEventListener('blur', onBlur);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', reportVisibility);
    socket.on('connect', reportVisibility);
    if (!navigator.onLine) socket.disconnect();

    const heartbeat = window.setInterval(() => {
      if (socket.connected) socket.emit('presence:heartbeat');
    }, 30_000);

    const onConnectError = (err: Error) => {
      if (err.message === 'UNAUTHORIZED') {
        void tryRefresh().then((ok) => {
          if (ok && !socket.connected) socket.connect();
        });
      }
    };
    const onDisconnect = (reason: string) => {
      if (reason === 'io server disconnect') {
        void tryRefresh().then((ok) => { if (ok && !socket.connected) socket.connect(); });
      }
    };

    const onNewMessage = (m: Message) => {
      setConversations((prev) => {
        const exists = prev.some((c) => c.id === m.conversationId);
        if (!exists) {
          void loadConversations(tab);
          return prev;
        }
        return prev
          .map((c) =>
            c.id === m.conversationId
              ? {
                  ...c,
                  updatedAt: m.createdAt,
                  messages: [m],
                  unreadCount: m.conversationId === activeIdRef.current ? 0 : (c.unreadCount ?? 0) + 1,
                }
              : c
          )
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      });

      const viewing = m.conversationId === activeIdRef.current &&
        document.visibilityState === 'visible' && document.hasFocus();
      if (m.conversationId === activeIdRef.current) {
        setMessages((prev) => mergeSorted(prev, [m]));
        socket.emit('message:delivered', { messageId: m.id }, () => {});
        if (viewing) socket.emit('message:read', { conversationId: m.conversationId }, () => {});
      } else {
        socket.emit('message:delivered', { messageId: m.id }, () => {});
      }
      if (!viewing && user.settings?.notifyMessages !== false &&
          !localStorage.getItem('relay-push-subscribed')) {
        void showBrowserMessage(m, user.settings?.messagePreviews !== false);
      }
    };

    const onMessageSent = (m: Message) => {
      if (m.conversationId === activeIdRef.current) {
        setMessages((prev) => mergeSorted(prev, [m]));
      }
      setConversations((prev) =>
        prev
          .map((c) => (c.id === m.conversationId ? { ...c, updatedAt: m.createdAt, messages: [m] } : c))
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      );
    };

    const onMessageUpdated = (m: Message) => {
      if (m.conversationId === activeIdRef.current) {
        setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
      }
    };

    const onMessageDeleted = (p: { messageId: string; conversationId: string; scope: 'ME' | 'EVERYONE'; message?: Message }) => {
      if (p.conversationId !== activeIdRef.current) return;
      if (p.scope === 'ME') {
        setMessages((prev) => prev.filter((x) => x.id !== p.messageId));
      } else if (p.message) {
        setMessages((prev) => prev.map((x) => (x.id === p.messageId ? p.message! : x)));
      }
    };

    const onViewOnceOpened = (p: { messageId: string; conversationId: string; userId: string }) => {
      if (p.conversationId !== activeIdRef.current) return;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== p.messageId) return m;
          const prevOpened = Array.isArray(m.metadata?.openedBy) ? (m.metadata!.openedBy as string[]) : [];
          if (prevOpened.includes(p.userId)) return m;
          return { ...m, metadata: { ...(m.metadata ?? {}), viewOnce: true, openedBy: [...prevOpened, p.userId] } };
        })
      );
    };

    const onDelivered = (p: { messageId: string; conversationId: string; userId: string; deliveredAt: string }) => {
      if (p.conversationId !== activeIdRef.current) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === p.messageId
            ? {
                ...m,
                receipts: [
                  ...m.receipts.filter((r) => r.userId !== p.userId),
                  { userId: p.userId, status: 'DELIVERED', deliveredAt: p.deliveredAt },
                ],
              }
            : m
        )
      );
    };

    const onRead = (p: { messageId: string; conversationId: string; userId: string; readAt: string }) => {
      if (p.conversationId !== activeIdRef.current) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === p.messageId
            ? {
                ...m,
                receipts: [
                  ...m.receipts.filter((r) => r.userId !== p.userId),
                  { userId: p.userId, status: 'READ', readAt: p.readAt },
                ],
              }
            : m
        )
      );
    };

    const onTypingStart = (p: { conversationId: string; displayName: string; state: 'TYPING' | 'RECORDING' }) => {
      if (p.conversationId === activeIdRef.current) {
        setTypingLabel(p.state === 'RECORDING' ? `${p.displayName} is recording audio...` : `${p.displayName} is typing...`);
      }
    };

    const onTypingStop = (p: { conversationId: string }) => {
      if (p.conversationId === activeIdRef.current) setTypingLabel(null);
    };

    const onPresence = (p: { userId: string; status: User['status']; lastSeen: string | null; isOnlineHidden: boolean }) => {
      setConversations((prev) =>
        prev.map((c) => ({
          ...c,
          participants: c.participants.map((part) =>
            part.userId === p.userId
              ? { ...part, user: { ...part.user, status: p.status, lastSeen: p.lastSeen, isOnlineHidden: p.isOnlineHidden } }
              : part
          ),
        }))
      );
    };

    const onNotification = (n: NotificationItem) => {
      if (seenNotifIds.has(n.id)) return;
      seenNotifIds.add(n.id);
      if (seenNotifIds.size > 200) seenNotifIds.clear();
      pushNotification({ ...n, isRead: false });
      toast({ title: n.title, description: n.body, tone: 'info' });
    };

    const onCallHistoryUpdated = () => void loadCalls();

    socket.on('connect_error', onConnectError);
    socket.on('disconnect', onDisconnect);
    socket.on('message:new', onNewMessage);
    socket.on('message:sent', onMessageSent);
    socket.on('message:updated', onMessageUpdated);
    socket.on('message:reaction', onMessageUpdated);
    socket.on('message:pinned', onMessageUpdated);
    socket.on('message:deleted', onMessageDeleted);
    socket.on('message:view-once-opened', onViewOnceOpened);
    socket.on('message:delivered', onDelivered);
    socket.on('message:read', onRead);
    socket.on('typing:start', onTypingStart);
    socket.on('typing:stop', onTypingStop);
    socket.on('presence:updated', onPresence);
    socket.on('notification:new', onNotification);
    socket.on('call:history-updated', onCallHistoryUpdated);
    socket.on('call:ended', onCallHistoryUpdated);
    socket.on('call:rejected', onCallHistoryUpdated);

    if (!socket.connected) socket.connect();

    return () => {
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', reportVisibility);
      window.removeEventListener('focus', reportVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', reportVisibility);
      socket.off('connect', reportVisibility);
      socket.off('connect_error', onConnectError);
      socket.off('disconnect', onDisconnect);
      socket.off('message:new', onNewMessage);
      socket.off('message:sent', onMessageSent);
      socket.off('message:updated', onMessageUpdated);
      socket.off('message:reaction', onMessageUpdated);
      socket.off('message:pinned', onMessageUpdated);
      socket.off('message:deleted', onMessageDeleted);
      socket.off('message:view-once-opened', onViewOnceOpened);
      socket.off('message:delivered', onDelivered);
      socket.off('message:read', onRead);
      socket.off('typing:start', onTypingStart);
      socket.off('typing:stop', onTypingStop);
      socket.off('presence:updated', onPresence);
      socket.off('notification:new', onNotification);
      socket.off('call:history-updated', onCallHistoryUpdated);
      socket.off('call:ended', onCallHistoryUpdated);
      socket.off('call:rejected', onCallHistoryUpdated);
      socket.disconnect();
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLoadMore = async () => {
    if (!activeConversation || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api<{ messages: Message[]; nextCursor: string | null }>(
        `/conversations/${activeConversation.id}/messages?cursor=${encodeURIComponent(nextCursor)}&limit=40`
      );
      setMessages((prev) => mergeSorted(page.messages, prev));
      setNextCursor(page.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleStartPrivateChat = async (target: User) => {
    try {
      const conv = await api<Conversation>('/conversations', {
        method: 'POST',
        body: JSON.stringify({ receiverId: target.id }),
      });
      setTab('all');
      setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
      await openConversation(conv);
    } catch (err) {
      toast({ title: 'Could not open chat', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const handleLogout = async () => {
    socket.disconnect();
    await disablePushForLogout().catch(() => null);
    await api('/auth/logout', { method: 'POST' }).catch(() => null);
    notifyAuthChange('logout');
    setUser(null);
    setConversations([]);
    setActiveConversationId(null);
    nav('/login');
  };

  const handleOpenCalls = () => {
    setTab('calls');
    setMobileView('list');
    void loadCalls();
  };

  const handleCallBackRecord = (record: CallRecord) => {
    if (!user) return;
    const outgoing = record.callerId === user.id;
    const other = outgoing ? record.receiver : record.caller;
    window.dispatchEvent(
      new CustomEvent('relay:start-call', {
        detail: {
          peer: record.isGroup ? undefined : other ?? undefined,
          groupId: record.groupId ?? undefined,
          groupName: record.group?.name,
          conversationId: record.conversationId ?? undefined,
          type: record.type,
        },
      })
    );
  };

  const handleOpenNotifications = async () => {
    setNotificationsOpen(true);
    const data = await api<{ items: NotificationItem[]; unreadCount: number }>('/notifications').catch(() => null);
    if (data) setNotifications(data.items, 0);
    await api('/notifications/read', { method: 'POST', body: '{}' }).catch(() => null);
  };

  const handleStartCall = (type: 'VOICE' | 'VIDEO') => {
    if (!activeConversation || !user) return;
    const peer = activeConversation.type === 'PRIVATE'
      ? activeConversation.participants.find((p) => p.userId !== user.id)?.user
      : undefined;
    window.dispatchEvent(
      new CustomEvent('relay:start-call', {
        detail: {
          peer,
          groupId: activeConversation.groupId ?? undefined,
          groupName: activeConversation.group?.name,
          conversationId: activeConversation.id,
          type,
        },
      })
    );
  };

  return (
    <div className="h-[100dvh] w-full flex overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Sidebar (contains Stories ABOVE conversations — outside chat interface) */}
      <div className={`${mobileView === 'chat' ? 'hidden md:block' : 'block'} w-full md:w-[340px] shrink-0 h-full`}>
        <Sidebar
          conversations={conversations}
          loading={loadingChats}
          activeId={activeConversationId}
          tab={tab}
          onTabChange={setTab}
          onSelectConversation={openConversation}
          onOpenConversationId={(id) => void openConversationById(id)}
          onStartPrivateChat={handleStartPrivateChat}
          onOpenNewGroup={() => setGroupModalOpen(true)}
          onOpenSettings={() => {
            window.history.pushState({ relayView: 'settings' }, '');
            setSettingsOpen(true);
          }}
          onOpenNotifications={() => void handleOpenNotifications()}
          onOpenCalls={handleOpenCalls}
          onCallBackRecord={handleCallBackRecord}
          onConversationChanged={() => {
            void loadConversations(tab);
            if (activeConversationId) {
              // If active conversation was deleted, reset cleanly
              api(`/conversations/${activeConversationId}`).catch(() => {
                setActiveConversationId(null);
                setMessages([]);
                setMobileView('list');
              });
            }
          }}
          onLogout={handleLogout}
          lockedUnlocked={lockedUnlocked}
          onRequestUnlock={() => setLockModal({ open: true, mode: user?.hasChatLockPin ? 'unlock' : 'set' })}
          onRelock={async () => {
            await api('/chat-lock/relock', { method: 'POST' });
            setLockedUnlocked(false);
            setActiveConversationId(null);
            toast({ title: 'Locked chats secured', tone: 'info' });
          }}
        />
      </div>

      {/* Clean Full-Screen Chat Area (NO Stories bar inside chat!) */}
      <div className={`${mobileView === 'list' ? 'hidden md:flex' : 'flex'} flex-1 flex-col min-w-0 h-full`}>
        <div className="flex-1 flex min-h-0 relative">
          <ChatPanel
            conversation={activeConversation}
            messages={messages}
            hasMore={Boolean(nextCursor)}
            loadingMore={loadingMore}
            typingLabel={typingLabel}
            onLoadMore={handleLoadMore}
            onBackMobile={() => setMobileView('list')}
            onToggleInfo={() => {
              if (!infoOpen) window.history.pushState({ relayView: 'profile' }, '');
              setInfoOpen((v) => !v);
            }}
            onOpenUserProfile={async (uid) => {
              if (uid === user?.id) {
                setSettingsOpen(true);
                return;
              }
              setInfoOpen(true);
            }}
            onMessageChange={(m) => {
              setMessages((prev) => mergeSorted(prev, [m]));
              setConversations((prev) =>
                prev.map((c) => (c.id === m.conversationId ? { ...c, messages: [m] } : c))
              );
            }}
            onMessageRemoved={(id) => setMessages((prev) => prev.filter((x) => x.id !== id))}
            onMessagesBulkRemoved={(ids) => {
              const s = new Set(ids);
              setMessages((prev) => prev.filter((x) => !s.has(x.id)));
            }}
            onOpenForward={(id) => setForwardMessageId(id)}
            onStartCall={handleStartCall}
            onConversationChanged={() => void loadConversations(tab)}
            onConversationDeleted={() => {
              setActiveConversationId(null);
              setMessages([]);
              setMobileView('list');
              void loadConversations(tab);
            }}
          />

          {/* Full-screen Profile / Group Info overlay on Mobile, side drawer on Desktop */}
          {infoOpen && activeConversation && (
            <div className="fixed inset-0 z-50 lg:static lg:z-auto h-full">
              <RightPanel
                conversation={activeConversation}
                onClose={() => setInfoOpen(false)}
                onConversationUpdated={() => void loadConversations(tab)}
                onLockRequested={() => setLockModal({ open: true, mode: 'set' })}
                onLeftOrCleared={() => {
                  setActiveConversationId(null);
                  setMessages([]);
                  setInfoOpen(false);
                  setMobileView('list');
                  void loadConversations(tab);
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Modals & Drawers */}
      <CreateGroupModal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        onCreated={async (convId) => {
          const list = await loadConversations('all');
          const conv = list.find((c) => c.id === convId);
          if (conv) await openConversation(conv);
        }}
      />

      <ForwardModal
        open={Boolean(forwardMessageId)}
        messageId={forwardMessageId}
        conversations={conversations}
        onClose={() => setForwardMessageId(null)}
      />

      <LockPinModal
        open={lockModal.open}
        mode={lockModal.mode}
        onClose={() => setLockModal((m) => ({ ...m, open: false }))}
        onSuccess={async () => {
          setLockedUnlocked(true);
          if (user) setUser({ ...user, hasChatLockPin: true });
          if (tab === 'locked') void loadConversations('locked');
        }}
      />

      <SettingsView
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenSetPin={() => setLockModal({ open: true, mode: 'set' })}
        onDeletedAccount={handleLogout}
      />

      <Modal open={notificationsOpen} onClose={() => setNotificationsOpen(false)} title="Notifications">
        <div className="space-y-2">
          {notifications.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] text-center py-8">You're all caught up.</p>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  setNotificationsOpen(false);
                  if (n.data?.conversationId) void openConversationById(String(n.data.conversationId));
                }}
                className="w-full flex items-start gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-left cursor-pointer transition"
              >
                <Avatar name={String(n.data?.senderName || n.title)} src={n.data?.senderAvatar} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{n.title}</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-2">{n.body}</p>
                  <p className="text-[10px] text-[var(--text-muted)] mt-1">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
              </button>
            ))
          )}
        </div>
      </Modal>

      <Modal open={callsOpen} onClose={() => setCallsOpen(false)} title="Call History">
        <div className="space-y-2">
          {callHistory.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] text-center py-8">No calls yet.</p>
          ) : (
            callHistory.map((c) => {
              const outgoing = c.callerId === user?.id;
              const name = c.group?.name || (outgoing ? c.receiver?.displayName : c.caller?.displayName) || 'Call';
              return (
                <div key={c.id} className="flex items-center gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]">
                  <div className={`p-2 rounded-xl ${c.status === 'MISSED' || c.status === 'REJECTED' ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'}`}>
                    {c.status === 'MISSED' ? <PhoneMissed className="w-4 h-4" /> : outgoing ? <PhoneOutgoing className="w-4 h-4" /> : <PhoneIncoming className="w-4 h-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{name}</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {c.type} · {c.status} {c.duration ? `· ${formatDuration(c.duration)}` : ''}
                    </p>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">{new Date(c.createdAt).toLocaleDateString()}</span>
                </div>
              );
            })
          )}
        </div>
      </Modal>

      <MusicPlayer />
      <CallOverlay />
    </div>
  );
}
