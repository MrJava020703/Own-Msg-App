import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Info,
  Mic,
  Paperclip,
  Pause,
  Phone,
  Pin,
  Play,
  Search,
  Send,
  Smile,
  Trash2,
  Video,
  X,
  Loader2,
  Square,
  Heart,
  Camera,
  Image,
  FileText,
  Eye,
} from 'lucide-react';
import { api, resolveMediaUrl, uploadFileWithProgress } from '../../services/api';
import { socket } from '../../services/socket';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, Button, Modal, formatDuration } from '../common/UI';
import { ProfilePhoto } from '../common/ProfilePhoto';
import { MessageBubble } from './MessageBubble';
import type { Conversation, GifItem, MentionData, Message, StickerItem, User } from '../../types';

const EMOJI_GROUPS = [
  { label: 'Smileys', items: ['😀','😂','🥰','😎','😍','🤩','🤔','😅','😭','🥳','😴','🤯','😇','🙃','🤗','😏','😬','🥲','😤','🤝'] },
  { label: 'Gestures', items: ['👍','👎','👏','🙏','🔥','💯','❤️','💙','💜','💖','🎉','🚀','✨','⭐','🎵','🎧','☕','🌟','✅','⚡'] },
];

function dateSeparatorLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

function dateKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatLastSeen(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const dayDifference = Math.round((dayStart(now) - dayStart(date)) / (24 * 60 * 60 * 1000));
  if (dayDifference === 0) return time;
  if (dayDifference === 1) return `Yesterday at ${time}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`;
}

export function ChatPanel({
  conversation,
  messages,
  hasMore,
  loadingMore,
  typingLabel,
  onLoadMore,
  onBackMobile,
  onToggleInfo,
  onOpenUserProfile,
  onMessageChange,
  onMessageRemoved,
  onMessagesBulkRemoved,
  onOpenForward,
  onStartCall,
  onConversationChanged,
  onConversationDeleted,
}: {
  conversation: Conversation | null;
  messages: Message[];
  hasMore: boolean;
  loadingMore: boolean;
  typingLabel: string | null;
  onLoadMore: () => void;
  onBackMobile: () => void;
  onToggleInfo: () => void;
  onOpenUserProfile?: (userId: string) => void;
  onMessageChange: (m: Message) => void;
  onMessageRemoved: (messageId: string) => void;
  onMessagesBulkRemoved: (ids: string[]) => void;
  onOpenForward: (messageId: string) => void;
  onStartCall: (type: 'VOICE' | 'VIDEO') => void;
  onConversationChanged: () => void;
  onConversationDeleted: () => void;
}) {
  const user = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const wallpaper = user?.settings?.chatWallpaper || 'default';
  const enterToSend = user?.settings?.enterToSend ?? true;

  const [text, setText] = useState('');
  const [mentions, setMentions] = useState<MentionData[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [pickerTab, setPickerTab] = useState<'emoji' | 'stickers' | 'gifs' | null>(null);
  const [stickers, setStickers] = useState<StickerItem[]>([]);
  const [gifs, setGifs] = useState<GifItem[]>([]);
  const [gifConfigured, setGifConfigured] = useState(true);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifError, setGifError] = useState<string | null>(null);
  const [gifQuery, setGifQuery] = useState('');
  const [gifPreview, setGifPreview] = useState<GifItem | null>(null);
  const [gifReloadTick, setGifReloadTick] = useState(0);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [viewOnceNext, setViewOnceNext] = useState(false);
  const [attachmentMenu, setAttachmentMenu] = useState(false);
  const [oncePreview, setOncePreview] = useState<{ file: File; url: string } | null>(null);
  const mobileFileRef = useRef<HTMLInputElement | null>(null);
  const mobileOnceRef = useRef(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Message[]>([]);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const blocked = conversation?.type === 'PRIVATE' && Boolean(conversation.isBlocked);

  const unblockPeer = async () => {
    if (!peer) return;
    try {
      await api(`/blocked/${peer.id}`, { method: 'DELETE' });
      toast({ title: `Unblocked ${peer.displayName}`, tone: 'success' });
      onConversationChanged();
    } catch (err) {
      toast({ title: 'Could not unblock person', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const deleteBlockedConversation = async () => {
    if (!conversation) return;
    try {
      await api(`/conversations/${conversation.id}`, { method: 'DELETE' });
      toast({ title: 'Conversation deleted from your list', tone: 'info' });
      onConversationDeleted();
    } catch (err) {
      toast({ title: 'Could not delete conversation', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  // Multi-select bulk delete
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const selectionMode = selectedIds.size > 0;

  // Voice recording state
  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [recSeconds, setRecSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const isTypingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Scroll anchoring refs — prevents jumping to bottom when loading older messages!
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevScrollHeightRef = useRef<number>(0);
  const prependingOlderRef = useRef<boolean>(false);
  const prevConvIdRef = useRef<string | null>(null);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const nearBottomRef = useRef<boolean>(true);

  const peer: User | undefined =
    conversation?.type === 'PRIVATE'
      ? conversation.participants.find((p) => p.userId !== user?.id)?.user
      : undefined;

  const headerTitle =
    conversation?.type === 'GROUP' ? conversation.group?.name || 'Group' : peer?.displayName || 'Chat';

  const headerSubtitle = typingLabel
    ? typingLabel
    : conversation?.type === 'GROUP'
    ? `${conversation.group?._count?.members ?? conversation.participants.length} members`
    : peer?.status === 'ONLINE' && !peer?.isOnlineHidden
    ? 'Online'
    : peer?.isOnlineHidden
    ? ''
    : peer?.lastSeen
    ? `Last seen ${formatLastSeen(peer.lastSeen)}`
    : 'Offline';

  const pinnedMessage = messages.find((m) => m.isPinned && !m.deletedAt);

  // Reset local selection/composer state on conversation change
  useEffect(() => {
    setSelectedIds(new Set());
    setMentionQuery(null);
    setMentions([]);
    setReplyTo(null);
    setEditing(null);
  }, [conversation?.id]);

  // Smart scroll anchoring: preserve position when older messages prepend!
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !conversation) return;
    const convChanged = prevConvIdRef.current !== conversation.id;
    const lastId = messages[messages.length - 1]?.id ?? null;
    const newMessageAtBottom = lastId && lastId !== prevLastMsgIdRef.current && !prependingOlderRef.current;

    if (prependingOlderRef.current) {
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      el.scrollTop = el.scrollTop + delta;
      prependingOlderRef.current = false;
    } else if (convChanged) {
      el.scrollTop = el.scrollHeight;
    } else if (newMessageAtBottom) {
      const lastMsg = messages[messages.length - 1];
      if (nearBottomRef.current || lastMsg?.senderId === user?.id) {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }

    prevConvIdRef.current = conversation.id;
    prevLastMsgIdRef.current = lastId;
  }, [messages, conversation?.id, user?.id]);

  const triggerLoadOlder = useCallback(() => {
    if (!hasMore || loadingMore || prependingOlderRef.current) return;
    const el = scrollRef.current;
    if (el) {
      prevScrollHeightRef.current = el.scrollHeight;
      prependingOlderRef.current = true;
    }
    onLoadMore();
  }, [hasMore, loadingMore, onLoadMore]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    if (el.scrollTop < 40 && hasMore && !loadingMore) {
      triggerLoadOlder();
    }
  };

  useEffect(() => {
    if (pickerTab === 'stickers' && stickers.length === 0) {
      api<StickerItem[]>('/stickers').then(setStickers).catch(() => setStickers([]));
    }
    if (pickerTab === 'gifs') {
      const endpoint = gifQuery.trim() ? `/gifs/search?q=${encodeURIComponent(gifQuery.trim())}` : '/gifs/trending';
      setGifLoading(true);
      setGifError(null);
      const t = window.setTimeout(() => {
        api<{ configured: boolean; items: GifItem[]; error?: string }>(endpoint)
          .then((r) => {
            setGifConfigured(r.configured);
            setGifs(r.items ?? []);
            setGifError(r.error ?? null);
          })
          .catch(() => {
            setGifs([]);
            setGifError('Failed to load GIFs. Please try again.');
          })
          .finally(() => setGifLoading(false));
      }, 220);
      return () => window.clearTimeout(t);
    }
  }, [pickerTab, gifQuery, stickers.length, gifReloadTick]);

  useEffect(() => {
    if (!searchOpen || !conversation || !searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const t = window.setTimeout(() => {
      api<Message[]>(`/conversations/${conversation.id}/search?q=${encodeURIComponent(searchQuery.trim())}`)
        .then(setSearchResults)
        .catch(() => setSearchResults([]));
    }, 240);
    return () => window.clearTimeout(t);
  }, [searchOpen, searchQuery, conversation]);

  const handleJumpToMessage = useCallback((messageId: string) => {
    const node = document.getElementById(`msg-${messageId}`);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedId(messageId);
      window.setTimeout(() => setHighlightedId((cur) => (cur === messageId ? null : cur)), 2000);
    } else {
      toast({ title: 'Message is further up', description: 'Scroll up to load older messages.', tone: 'info' });
    }
  }, [toast]);

  useEffect(() => () => { if (oncePreview) URL.revokeObjectURL(oncePreview.url); }, [oncePreview]);

  if (!conversation || !user) {
    return (
      <section className={`flex-1 flex flex-col items-center justify-center p-8 text-center chat-wallpaper-${wallpaper}`}>
        <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 border border-blue-500/20 flex items-center justify-center mb-4">
          <Send className="w-7 h-7 text-blue-400" />
        </div>
        <h2 className="font-display text-xl font-bold">Welcome to Relay</h2>
        <p className="text-sm text-[var(--text-secondary)] max-w-sm mt-1.5">
          Select a conversation or search for a user by name, @username, or email to start messaging in real time.
        </p>
      </section>
    );
  }

  // Mention candidates from conversation participants
  const mentionCandidates: MentionData[] = (() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const list: MentionData[] = [];
    if (conversation.type === 'GROUP' && 'everyone'.startsWith(q)) {
      list.push({ username: 'everyone', displayName: 'Everyone in group', isEveryone: true });
    }
    for (const p of conversation.participants) {
      if (p.userId === user.id) continue;
      const uname = p.user.username || p.user.displayName.toLowerCase().replace(/\s+/g, '');
      if (uname.toLowerCase().includes(q) || p.user.displayName.toLowerCase().includes(q)) {
        list.push({ userId: p.userId, username: uname, displayName: p.user.displayName });
      }
    }
    return list.slice(0, 6);
  })();

  const handleTextChange = (val: string) => {
    setText(val);
    const match = val.match(/(?:^|\s)@([a-zA-Z0-9_]*)$/);
    setMentionQuery(match ? match[1] : null);
    if (val.trim() && !isTypingRef.current) {
      isTypingRef.current = true;
      socket.emit('typing:start', { conversationId: conversation.id, state: 'TYPING' });
    }
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      if (isTypingRef.current) {
        isTypingRef.current = false;
        socket.emit('typing:stop', { conversationId: conversation.id });
      }
    }, 1800);
  };

  const insertMention = (cand: MentionData) => {
    const replaced = text.replace(/(^|\s)@[a-zA-Z0-9_]*$/, `$1@${cand.username} `);
    setText(replaced);
    setMentions((prev) => (prev.some((m) => m.username === cand.username) ? prev : [...prev, cand]));
    setMentionQuery(null);
  };

  const sendMessage = (payload: {
    type: Message['type'];
    content: string;
    attachments?: any[];
    metadata?: Record<string, unknown>;
  }) => {
    socket.emit(
      'message:send',
      {
        conversationId: conversation.id,
        receiverId: peer?.id ?? null,
        type: payload.type,
        content: payload.content,
        replyToId: replyTo?.id,
        attachments: payload.attachments,
        metadata: payload.metadata,
      },
      (res: { success: boolean; data?: unknown; error?: string }) => {
        if (!res.success) {
          toast({ title: 'Message failed', description: res.error, tone: 'error' });
        } else {
          onMessageChange(res.data as unknown as Message);
        }
      }
    );
    setReplyTo(null);
    setMentions([]);
    setMentionQuery(null);
    if (isTypingRef.current) {
      isTypingRef.current = false;
      socket.emit('typing:stop', { conversationId: conversation.id });
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    if (editing) {
      socket.emit('message:edit', { messageId: editing.id, content: trimmed }, (res: { success: boolean; data?: unknown; error?: string }) => {
        if (res.success) onMessageChange(res.data as unknown as Message);
        else toast({ title: 'Edit failed', description: res.error, tone: 'error' });
      });
      setEditing(null);
      setText('');
      return;
    }
    const activeMentions = mentions.filter((m) => trimmed.toLowerCase().includes(`@${m.username.toLowerCase()}`));
    sendMessage({
      type: 'TEXT',
      content: trimmed,
      metadata: activeMentions.length ? { mentions: activeMentions } : undefined,
    });
    setText('');
    setPickerTab(null);
  };

  const handleFileUpload = async (files: FileList | File[] | null, forceViewOnce = false) => {
    if (!files || !files.length) return;
    let nextIsViewOnce = forceViewOnce || viewOnceNext;
    for (const file of Array.from(files).slice(0, 5)) {
      const asViewOnce = nextIsViewOnce && (file.type.startsWith('image/') || file.type.startsWith('video/'));
      setUploadPct(0);
      try {
        const res = await uploadFileWithProgress(file, undefined, (p) => setUploadPct(p), { isViewOnce: asViewOnce });
        const type: Message['type'] =
          res.category === 'IMAGE'
            ? 'IMAGE'
            : res.category === 'VIDEO'
            ? 'VIDEO'
            : res.category === 'AUDIO' || res.category === 'VOICE'
            ? 'AUDIO'
            : 'FILE';
        sendMessage({
          type,
          content: asViewOnce ? 'View once media' : res.fileName,
          metadata: asViewOnce ? { viewOnce: true, openedBy: [] } : undefined,
          attachments: [
            {
              url: res.url,
              fileName: res.fileName,
              mimeType: res.mimeType,
              fileSize: res.fileSize,
            },
          ],
        });
        if (asViewOnce) { setViewOnceNext(false); nextIsViewOnce = false; }
      } catch (err) {
        toast({ title: 'Upload failed', description: err instanceof Error ? err.message : undefined, tone: 'error' });
      } finally {
        setUploadPct(null);
      }
    }
  };

  const chooseMobileAttachment = (kind: 'gallery' | 'camera' | 'video' | 'document' | 'once') => {
    const input = mobileFileRef.current;
    if (!input) return;
    mobileOnceRef.current = kind === 'once';
    input.accept = kind === 'document' ? '.pdf,.doc,.docx,.xls,.xlsx,.zip,.txt'
      : kind === 'video' ? 'video/*' : 'image/*,video/*';
    if (kind === 'camera') input.setAttribute('capture', 'environment');
    else input.removeAttribute('capture');
    input.multiple = kind === 'gallery' || kind === 'document';
    setAttachmentMenu(false);
    input.click();
  };

  // Voice Note Recording
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = rec;
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.start(200);
      setRecState('recording');
      setRecSeconds(0);
      socket.emit('typing:start', { conversationId: conversation.id, state: 'RECORDING' });
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch {
      toast({ title: 'Microphone access denied', description: 'Allow microphone permission to send voice notes.', tone: 'error' });
    }
  };

  const pauseResumeRecording = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (recState === 'recording') {
      rec.pause();
      setRecState('paused');
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
    } else if (recState === 'paused') {
      rec.resume();
      setRecState('recording');
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    }
  };

  const stopTracks = () => {
    if (recTimerRef.current) window.clearInterval(recTimerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    socket.emit('typing:stop', { conversationId: conversation.id });
  };

  const cancelRecording = () => {
    try {
      recorderRef.current?.stop();
    } catch {
      // ignore
    }
    chunksRef.current = [];
    stopTracks();
    setRecState('idle');
    setRecSeconds(0);
  };

  const sendRecording = () => {
    const rec = recorderRef.current;
    const duration = recSeconds;
    if (!rec) return;
    rec.onstop = async () => {
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
      stopTracks();
      setRecState('idle');
      setRecSeconds(0);
      if (blob.size < 200) return;
      const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
      setUploadPct(0);
      try {
        const res = await uploadFileWithProgress(file, 'voice', (p) => setUploadPct(p));
        const waveform = Array.from({ length: 24 }, () => Math.floor(25 + Math.random() * 70));
        sendMessage({
          type: 'VOICE',
          content: 'Voice message',
          metadata: { duration, waveform },
          attachments: [
            {
              url: res.url,
              fileName: res.fileName,
              mimeType: res.mimeType,
              fileSize: res.fileSize,
              duration,
              waveform,
            },
          ],
        });
      } catch (err) {
        toast({ title: 'Could not send voice note', description: err instanceof Error ? err.message : undefined, tone: 'error' });
      } finally {
        setUploadPct(null);
      }
    };
    rec.stop();
  };

  const handleReact = (messageId: string, emoji: string) => {
    socket.emit('message:react', { messageId, emoji }, (res: { success: boolean; data?: unknown }) => {
      if (res.success) onMessageChange(res.data as unknown as Message);
    });
  };

  const handleDelete = (m: Message, scope: 'ME' | 'EVERYONE') => {
    socket.emit('message:delete', { messageId: m.id, scope }, (res: { success: boolean; data?: { message?: unknown }; error?: string }) => {
      if (!res.success) toast({ title: 'Delete failed', description: res.error, tone: 'error' });
      else if (scope === 'ME') onMessageRemoved(m.id);
      else if (res.data?.message) onMessageChange(res.data.message as unknown as Message);
    });
  };

  const handleBulkDelete = (scope: 'ME' | 'EVERYONE') => {
    const ids = Array.from(selectedIds);
    socket.emit('message:bulk-delete', { messageIds: ids, scope }, (res: { success: boolean; data?: { removedIds?: string[] }; error?: string }) => {
      if (!res.success) {
        toast({ title: 'Bulk delete failed', description: res.error, tone: 'error' });
      } else {
        if (scope === 'ME') onMessagesBulkRemoved(res.data?.removedIds ?? ids);
        toast({ title: `Deleted ${ids.length} messages`, tone: 'info' });
      }
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
    });
  };

  const handlePin = (messageId: string, pinned: boolean) => {
    socket.emit('message:pin', { messageId, pinned }, (res: { success: boolean; data?: unknown }) => {
      if (res.success) onMessageChange(res.data as unknown as Message);
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Build rows with automatic calendar date separators (zero duplicates across pagination!)
  let lastDateKey = '';

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        void handleFileUpload(e.dataTransfer.files);
      }}
      className={`relative flex-1 flex flex-col min-w-0 h-full chat-wallpaper-${wallpaper}`}
    >
      {isDragging && (
        <div className="absolute inset-0 z-40 bg-blue-600/20 backdrop-blur-sm border-2 border-dashed border-blue-400 flex items-center justify-center">
          <div className="px-6 py-4 rounded-2xl bg-[var(--bg-panel)] border border-blue-500/40 text-sm font-semibold">
            Drop files here to share
          </div>
        </div>
      )}

      {/* Header (switches to multi-select toolbar when selecting messages) */}
      {selectionMode ? (
        <header className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] bg-[var(--bg-panel)] z-10">
          <div className="flex items-center gap-3">
            <button onClick={() => setSelectedIds(new Set())} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
              <X className="w-5 h-5" />
            </button>
            <span className="text-sm font-semibold">{selectedIds.size} selected</span>
          </div>
          <Button size="sm" variant="danger" onClick={() => setConfirmBulkDelete(true)}>
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </Button>
        </header>
      ) : (
        <header className="flex items-center gap-3 px-3.5 py-2.5 border-b border-[var(--border)] bg-[var(--bg-panel)]/95 backdrop-blur-md z-10">
          <button onClick={onBackMobile} className="md:hidden p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer" aria-label="Back">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-3 min-w-0 flex-1 text-left">
            <ProfilePhoto
              name={headerTitle}
              src={conversation.type === 'GROUP' ? conversation.group?.avatar : peer?.avatar}
            />
            <button onClick={onToggleInfo} className="min-w-0 text-left cursor-pointer">
              <h2 className="text-sm font-semibold truncate">{headerTitle}</h2>
              <p className={`text-xs truncate ${typingLabel || peer?.status === 'ONLINE' ? 'text-emerald-400' : 'text-[var(--text-muted)]'}`}>
                {headerSubtitle}
              </p>
            </button>
          </div>
          <div className="flex items-center gap-0.5">
            <button onClick={() => setSearchOpen((v) => !v)} title="Search" className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
              <Search className="w-4 h-4" />
            </button>
            <button onClick={() => onStartCall('VOICE')} title="Voice call" className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
              <Phone className="w-4 h-4" />
            </button>
            <button onClick={() => onStartCall('VIDEO')} title="Video call" className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
              <Video className="w-4 h-4" />
            </button>
            <button onClick={onToggleInfo} title="Profile & Info" className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
              <Info className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {searchOpen && (
        <div className="px-4 py-2 border-b border-[var(--border)] bg-[var(--bg-panel)] space-y-2">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-[var(--text-muted)]" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search messages in this chat..."
              autoFocus
              className="flex-1 bg-transparent text-sm outline-none"
            />
            <button onClick={() => { setSearchOpen(false); setSearchQuery(''); }} className="cursor-pointer text-[var(--text-muted)]">
              <X className="w-4 h-4" />
            </button>
          </div>
          {searchQuery && (
            <div className="max-h-36 overflow-y-auto space-y-1 text-xs">
              {searchResults.length === 0 ? (
                <p className="text-[var(--text-muted)] py-1">No matching messages.</p>
              ) : (
                searchResults.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => handleJumpToMessage(r.id)}
                    className="w-full text-left p-2 rounded-lg bg-[var(--bg-hover)] hover:bg-[var(--accent-soft)] cursor-pointer"
                  >
                    <span className="font-semibold text-blue-400">{r.sender.displayName}: </span>
                    <span>{r.content}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {pinnedMessage && (
        <div className="flex items-center gap-2.5 px-4 py-2 border-b border-[var(--border)] bg-[var(--bg-elevated)]/90 text-xs">
          <Pin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <button onClick={() => handleJumpToMessage(pinnedMessage.id)} className="flex-1 min-w-0 truncate text-left cursor-pointer">
            <span className="font-semibold text-blue-400 mr-1.5">Pinned:</span>
            <span className="text-[var(--text-secondary)]">{pinnedMessage.content || pinnedMessage.type}</span>
          </button>
          <button onClick={() => handlePin(pinnedMessage.id, false)} className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Messages Container */}
      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-3.5 py-3">
        {hasMore && (
          <div className="text-center mb-3">
            <button
              onClick={triggerLoadOlder}
              disabled={loadingMore}
              className="px-3.5 py-1.5 rounded-full text-xs border border-[var(--border)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer inline-flex items-center gap-1.5"
            >
              {loadingMore && <Loader2 className="w-3 h-3 animate-spin" />}
              {loadingMore ? 'Loading older messages...' : 'Load older messages'}
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-[var(--text-muted)] text-sm">
            <p className="font-medium text-[var(--text-secondary)]">No messages yet</p>
            <p className="text-xs mt-1">Say hello to start the conversation.</p>
          </div>
        ) : (
          messages.map((m) => {
            const dk = dateKey(m.createdAt);
            const showDate = dk !== lastDateKey;
            lastDateKey = dk;
            return (
              <React.Fragment key={m.id}>
                {showDate && (
                  <div className="flex justify-center my-3 sticky top-1 z-10 pointer-events-none">
                    <span className="px-3 py-1 rounded-full text-[11px] font-medium bg-[var(--bg-panel)]/95 backdrop-blur-sm border border-[var(--border-strong)] text-[var(--text-secondary)] shadow-sm">
                      {dateSeparatorLabel(m.createdAt)}
                    </span>
                  </div>
                )}
                <MessageBubble
                  message={m}
                  me={user}
                  isGroup={conversation.type === 'GROUP'}
                  highlighted={highlightedId === m.id}
                  selectionMode={selectionMode}
                  selected={selectedIds.has(m.id)}
                  onToggleSelect={toggleSelect}
                  onEnterSelect={(id) => setSelectedIds(new Set([id]))}
                  onReply={(msg) => {
                    setReplyTo(msg);
                    setEditing(null);
                  }}
                  onEdit={(msg) => {
                    setEditing(msg);
                    setReplyTo(null);
                    setText(msg.content);
                  }}
                  onDelete={handleDelete}
                  onReact={handleReact}
                  onPin={handlePin}
                  onForward={(msg) => onOpenForward(msg.id)}
                  onPreviewImage={setLightboxUrl}
                  onJumpToMessage={handleJumpToMessage}
                  onMentionClick={(uid) => uid && onOpenUserProfile?.(uid)}
                  onCallBack={onStartCall}
                />
              </React.Fragment>
            );
          })
        )}

        {typingLabel && (
          <div className="flex items-center gap-2 mt-2 text-xs text-[var(--text-muted)]">
            <span className="inline-flex gap-1 px-2.5 py-1.5 rounded-full bg-[var(--bg-panel)] border border-[var(--border)]">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-bounce [animation-delay:120ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-bounce [animation-delay:240ms]" />
            </span>
            <span>{typingLabel}</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Upload progress */}
      {uploadPct !== null && (
        <div className="px-4 py-1.5 bg-[var(--bg-panel)] border-t border-[var(--border)] flex items-center gap-3 text-xs">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
          <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-hover)] overflow-hidden">
            <div className="h-full bg-blue-500 transition-all" style={{ width: `${uploadPct}%` }} />
          </div>
          <span>{uploadPct}%</span>
        </div>
      )}

      {/* @Mention Dropdown */}
      {mentionCandidates.length > 0 && (
        <div className="mx-3 mb-1 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl overflow-hidden max-h-52 overflow-y-auto">
          {mentionCandidates.map((c) => (
            <button
              key={c.username}
              type="button"
              onClick={() => insertMention(c)}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-[var(--bg-hover)] text-left cursor-pointer"
            >
              <Avatar name={c.displayName} size="xs" />
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">@{c.username}</p>
                <p className="text-[11px] text-[var(--text-muted)] truncate">{c.displayName}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Reply / Edit Bar */}
      {(replyTo || editing) && (
        <div className="px-4 py-2 border-t border-[var(--border)] bg-[var(--bg-elevated)] flex items-center gap-3 text-xs">
          <div className="w-1 h-8 rounded-full bg-blue-500 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-blue-400">
              {editing ? 'Editing message' : `Replying to ${replyTo?.sender?.displayName}`}
            </p>
            <p className="text-[var(--text-secondary)] truncate">
              {editing?.content ||
                (replyTo?.type === 'IMAGE'
                  ? '📷 Photo'
                  : replyTo?.type === 'VIDEO'
                  ? '🎥 Video'
                  : replyTo?.type === 'VOICE' || replyTo?.type === 'AUDIO'
                  ? '🎤 Voice note'
                  : replyTo?.content || replyTo?.type)}
            </p>
          </div>
          <button
            onClick={() => {
              setReplyTo(null);
              setEditing(null);
              if (editing) setText('');
            }}
            className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Emoji / Sticker / GIF Picker */}
      {pickerTab && (
        <div className="mx-3 mb-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl overflow-hidden max-h-72 flex flex-col">
          <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--border)]">
            <div className="flex gap-1">
              {(['emoji', 'stickers', 'gifs'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setPickerTab(t)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                    pickerTab === t ? 'bg-[var(--accent-soft)] text-blue-400' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <button onClick={() => setPickerTab(null)} className="text-[var(--text-muted)] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-3 overflow-y-auto flex-1">
            {pickerTab === 'emoji' && (
              <div className="space-y-3">
                {EMOJI_GROUPS.map((g) => (
                  <div key={g.label}>
                    <p className="text-[11px] font-medium text-[var(--text-muted)] mb-1.5">{g.label}</p>
                    <div className="grid grid-cols-8 sm:grid-cols-10 gap-1">
                      {g.items.map((e) => (
                        <button key={e} onClick={() => setText((t) => t + e)} className="text-xl p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
                          {e}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {pickerTab === 'stickers' &&
              (stickers.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-6">No stickers loaded yet.</p>
              ) : (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {stickers.map((s) => (
                    <div key={s.id} className="relative group">
                      <button
                        onClick={() => {
                          sendMessage({ type: 'STICKER', content: s.imageUrl, metadata: { stickerName: s.name } });
                          setPickerTab(null);
                        }}
                        className="w-full aspect-square rounded-xl p-1 hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <img src={resolveMediaUrl(s.imageUrl)} alt={s.name} className="w-full h-full object-contain" />
                      </button>
                      <button
                        onClick={() => {
                          api<{ isFavorite: boolean }>(`/stickers/${s.id}/favorite`, { method: 'POST' }).then((r) =>
                            setStickers((prev) => prev.map((x) => (x.id === s.id ? { ...x, isFavorite: r.isFavorite } : x)))
                          );
                        }}
                        className={`absolute top-1 right-1 p-1 rounded-full bg-black/50 cursor-pointer ${
                          s.isFavorite ? 'text-rose-400' : 'text-white/60 opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        <Heart className="w-3 h-3" fill={s.isFavorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  ))}
                </div>
              ))}

            {pickerTab === 'gifs' && (
              <div className="space-y-2.5">
                <input
                  value={gifQuery}
                  onChange={(e) => {
                    setGifQuery(e.target.value);
                    setGifPreview(null);
                  }}
                  placeholder="Search GIFs..."
                  className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] px-3 py-1.5 text-xs outline-none"
                />
                {gifConfigured && (
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    {['', 'Reactions', 'Funny', 'Love', 'Celebrate', 'Thumbs Up', 'Hello'].map((cat) => (
                      <button
                        key={cat || 'trending'}
                        type="button"
                        onClick={() => setGifQuery(cat)}
                        className={`px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap cursor-pointer border ${
                          gifQuery === cat ? 'bg-[var(--accent-soft)] border-blue-500/40 text-blue-400' : 'border-[var(--border)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {cat || 'Trending'}
                      </button>
                    ))}
                  </div>
                )}
                {gifPreview ? (
                  <div className="space-y-2 text-center">
                    <img src={gifPreview.url} alt={gifPreview.title} className="max-h-40 mx-auto rounded-xl" />
                    <div className="flex justify-center gap-2">
                      <button onClick={() => setGifPreview(null)} className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border)] cursor-pointer">Back</button>
                      <button
                        onClick={() => {
                          sendMessage({ type: 'GIF', content: gifPreview.url, metadata: { title: gifPreview.title } });
                          setGifPreview(null);
                          setPickerTab(null);
                        }}
                        className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white cursor-pointer"
                      >
                        Send GIF
                      </button>
                    </div>
                  </div>
                ) : !gifConfigured ? (
                  <p className="text-xs text-[var(--text-muted)] text-center py-5">
                    Add <code className="text-blue-400">GIPHY_API_KEY</code> or <code className="text-blue-400">TENOR_API_KEY</code> to <code>.env</code> to enable GIF search.
                  </p>
                ) : gifLoading ? (
                  <div className="grid grid-cols-3 gap-2">{[1, 2, 3, 4, 5, 6].map((n) => <div key={n} className="aspect-video rounded-xl bg-[var(--bg-hover)] animate-pulse" />)}</div>
                ) : gifError ? (
                  <div className="text-center py-4 space-y-1">
                    <p className="text-xs text-rose-400">{gifError}</p>
                    <button onClick={() => setGifReloadTick((v) => v + 1)} className="text-xs text-blue-400 hover:underline cursor-pointer">Retry</button>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {gifs.map((g) => (
                      <button key={g.id} onClick={() => setGifPreview(g)} className="rounded-xl overflow-hidden cursor-pointer aspect-video bg-black/20">
                        <img src={g.previewUrl || g.url} alt={g.title} loading="lazy" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="px-2.5 pb-2.5 pt-2 border-t border-[var(--border)] bg-[var(--bg-panel)]/95 backdrop-blur-md">
        {blocked ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--bg-input)] border border-[var(--border)] px-3.5 py-3">
            <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <Ban className="w-4 h-4 text-rose-400" />
              <span>{conversation?.blockedByMe ? `You blocked ${peer?.displayName ?? 'this person'}.` : 'This person is blocked.'}</span>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <Button variant="danger" onClick={() => void deleteBlockedConversation()}>
                <Trash2 className="w-4 h-4" /> Delete chat
              </Button>
              {conversation?.blockedByMe && (
                <Button onClick={() => void unblockPeer()}>Unblock person</Button>
              )}
            </div>
          </div>
        ) : recState !== 'idle' ? (
          <div className="flex items-center gap-3 rounded-2xl bg-[var(--bg-input)] border border-rose-500/40 px-3.5 py-2.5">
            <span className={`w-2.5 h-2.5 rounded-full bg-rose-500 ${recState === 'recording' ? 'animate-pulse' : ''}`} />
            <span className="text-sm font-medium tabular-nums">{formatDuration(recSeconds)}</span>
            <span className="text-xs text-[var(--text-muted)] flex-1">{recState === 'recording' ? 'Recording...' : 'Paused'}</span>
            <button onClick={pauseResumeRecording} className="p-2 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer">
              {recState === 'recording' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button onClick={cancelRecording} className="p-2 rounded-xl hover:bg-rose-500/15 text-rose-400 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
            <button onClick={sendRecording} className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
              <Square className="w-3 h-3 fill-current" /> Send
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex items-end gap-1">
            <button type="button" onClick={() => setPickerTab((p) => (p ? null : 'emoji'))} className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer shrink-0">
              <Smile className="w-5 h-5" />
            </button>
            <button type="button" onClick={() => {
              if (window.matchMedia('(max-width: 767px)').matches) setAttachmentMenu(true);
              else fileInputRef.current?.click();
            }} title="Attach file" className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer shrink-0">
              <Paperclip className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setViewOnceNext((v) => !v)}
              title={viewOnceNext ? 'Next photo/video will be View Once' : 'Toggle View Once for next photo/video'}
              className={`w-8 h-8 mb-1 rounded-full border-2 text-[11px] font-bold hidden md:flex items-center justify-center shrink-0 cursor-pointer transition ${
                viewOnceNext
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-400'
                  : 'border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              1
            </button>
            <input
              ref={mobileFileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const files = e.target.files;
                if (files?.length && mobileOnceRef.current) {
                  const file = files[0];
                  if (file.type.startsWith('image/') || file.type.startsWith('video/')) {
                    setOncePreview({ file, url: URL.createObjectURL(file) });
                  }
                } else if (files?.length) void handleFileUpload(files);
                e.target.value = '';
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.zip,.txt"
              className="hidden"
              onChange={(e) => {
                void handleFileUpload(e.target.files);
                e.target.value = '';
              }}
            />

            <textarea
              rows={1}
              value={text}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (enterToSend && e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={editing ? 'Edit your message...' : viewOnceNext ? 'Attach a photo/video for View Once...' : 'Message (@ to mention)...'}
              className="flex-1 max-h-32 min-h-[40px] resize-none rounded-2xl bg-[var(--bg-input)] border border-[var(--border)] focus:border-blue-500 px-3.5 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none transition"
            />

            {text.trim() ? (
              <button type="submit" aria-label="Send message" className="p-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md cursor-pointer shrink-0">
                <Send className="w-5 h-5" />
              </button>
            ) : (
              <button type="button" onClick={startRecording} aria-label="Record voice message" className="p-2.5 rounded-xl bg-[var(--accent-soft)] hover:bg-blue-600 text-blue-400 hover:text-white transition cursor-pointer shrink-0">
                <Mic className="w-5 h-5" />
              </button>
            )}
          </form>
        )}
      </div>

      <Modal open={attachmentMenu} onClose={() => setAttachmentMenu(false)} title="Attach" maxWidth="max-w-xs">
        <div className="grid grid-cols-2 gap-2">
          {([
            ['gallery', 'Gallery / Photos', Image], ['camera', 'Camera', Camera],
            ['video', 'Video', Video], ['document', 'Documents', FileText], ['once', 'View Once', Eye],
          ] as const).map(([kind, label, Icon]) => (
            <button key={kind} type="button" onClick={() => chooseMobileAttachment(kind)}
              className="flex items-center gap-2 rounded-xl border border-[var(--border)] p-3 text-sm">
              <Icon className="w-4 h-4 text-blue-400" /> {label}
            </button>
          ))}
        </div>
      </Modal>
      <Modal open={Boolean(oncePreview)} onClose={() => setOncePreview(null)} title="View Once preview" maxWidth="max-w-sm">
        {oncePreview && <div className="space-y-3">
          {oncePreview.file.type.startsWith('video/')
            ? <video src={oncePreview.url} controls playsInline className="max-h-[55dvh] w-full object-contain" />
            : <img src={oncePreview.url} alt="View Once preview" className="max-h-[55dvh] w-full object-contain" />}
          <p className="text-xs text-[var(--text-muted)]">① View Once</p>
          <Button onClick={() => {
            const file = oncePreview.file;
            setOncePreview(null);
            void handleFileUpload([file], true);
          }}>Send</Button>
        </div>}
      </Modal>

      {/* Bulk Delete Confirmation */}
      <Modal
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        title={`Delete ${selectedIds.size} selected messages?`}
        subtitle="Choose whether to remove them for you only or for everyone (only your own messages can be deleted for everyone)."
        maxWidth="max-w-sm"
      >
        <div className="flex flex-col gap-2">
          <Button variant="secondary" onClick={() => handleBulkDelete('ME')}>Delete for me</Button>
          <Button variant="danger" onClick={() => handleBulkDelete('EVERYONE')}>Delete for everyone</Button>
          <Button variant="ghost" onClick={() => setConfirmBulkDelete(false)}>Cancel</Button>
        </div>
      </Modal>

      {lightboxUrl && (
        <div onClick={() => setLightboxUrl(null)} className="fixed inset-0 z-[105] bg-black/92 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out">
          <img src={lightboxUrl} alt="Preview" className="max-w-full max-h-full rounded-2xl shadow-2xl" />
          <button onClick={() => setLightboxUrl(null)} className="absolute top-4 right-4 p-2.5 rounded-full bg-white/10 text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </section>
  );
}
