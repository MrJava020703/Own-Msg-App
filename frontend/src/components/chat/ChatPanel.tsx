import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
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
  Image as ImageIcon,
  FileText,
  Music2,
  Loader2,
  Square,
  Heart,
} from 'lucide-react';
import { api, resolveMediaUrl, uploadFileWithProgress } from '../../services/api';
import { socket } from '../../services/socket';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, formatDuration } from '../common/UI';
import { MessageBubble } from './MessageBubble';
import type { Conversation, GifItem, Message, StickerItem, User } from '../../types';

const EMOJI_GROUPS = [
  { label: 'Smileys', items: ['😀','😂','🥰','😎','😍','🤩','🤔','😅','😭','🥳','😴','🤯','😇','🙃','🤗','😏','😬','🥲','😤','🤝'] },
  { label: 'Gestures', items: ['👍','👎','👏','🙏','🔥','💯','❤️','💙','💜','💖','🎉','🚀','✨','⭐','🎵','🎧','☕','🌟','✅','⚡'] },
];

export function ChatPanel({
  conversation,
  messages,
  hasMore,
  loadingMore,
  typingLabel,
  onLoadMore,
  onBackMobile,
  onToggleInfo,
  onMessageChange,
  onMessageRemoved,
  onOpenForward,
  onStartCall,
}: {
  conversation: Conversation | null;
  messages: Message[];
  hasMore: boolean;
  loadingMore: boolean;
  typingLabel: string | null;
  onLoadMore: () => void;
  onBackMobile: () => void;
  onToggleInfo: () => void;
  onMessageChange: (m: Message) => void;
  onMessageRemoved: (messageId: string) => void;
  onOpenForward: (messageId: string) => void;
  onStartCall: (type: 'VOICE' | 'VIDEO') => void;
}) {
  const user = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const wallpaper = user?.settings?.chatWallpaper || 'default';
  const enterToSend = user?.settings?.enterToSend ?? true;

  const [text, setText] = useState('');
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Message[]>([]);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Voice recording state
  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [recSeconds, setRecSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const isTypingRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
    : peer?.lastSeen
    ? `Last seen ${new Date(peer.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : 'Offline';

  const pinnedMessage = messages.find((m) => m.isPinned && !m.deletedAt);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, conversation?.id]);

  useEffect(() => {
    if (pickerTab === 'stickers' && stickers.length === 0) {
      api<StickerItem[]>('/stickers').then(setStickers).catch(() => setStickers([]));
    }
    if (pickerTab === 'gifs') {
      const endpoint = gifQuery.trim()
        ? `/gifs/search?q=${encodeURIComponent(gifQuery.trim())}`
        : '/gifs/trending';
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

  if (!conversation || !user) {
    return (
      <section className={`flex-1 flex flex-col items-center justify-center p-8 text-center chat-wallpaper-${wallpaper}`}>
        <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 border border-blue-500/20 flex items-center justify-center mb-4">
          <Send className="w-7 h-7 text-blue-400" />
        </div>
        <h2 className="font-display text-xl font-bold">Welcome to Relay</h2>
        <p className="text-sm text-[var(--text-secondary)] max-w-sm mt-1.5">
          Select a conversation on the left or search for a user by name, @username, or email to start messaging in real time.
        </p>
      </section>
    );
  }

  const emitTyping = (value: string) => {
    if (!conversation) return;
    if (value.trim() && !isTypingRef.current) {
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
    sendMessage({ type: 'TEXT', content: trimmed });
    setText('');
    setPickerTab(null);
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || !files.length) return;
    for (const file of Array.from(files).slice(0, 5)) {
      setUploadPct(0);
      try {
        const res = await uploadFileWithProgress(file, undefined, (p) => setUploadPct(p));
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
          content: res.fileName,
          attachments: [
            {
              url: res.url,
              fileName: res.fileName,
              mimeType: res.mimeType,
              fileSize: res.fileSize,
            },
          ],
        });
      } catch (err) {
        toast({ title: 'Upload failed', description: err instanceof Error ? err.message : undefined, tone: 'error' });
      } finally {
        setUploadPct(null);
      }
    }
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

  const handlePin = (messageId: string, pinned: boolean) => {
    socket.emit('message:pin', { messageId, pinned }, (res: { success: boolean; data?: unknown }) => {
      if (res.success) onMessageChange(res.data as unknown as Message);
    });
  };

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
      {/* Drag overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-40 bg-blue-600/20 backdrop-blur-sm border-2 border-dashed border-blue-400 flex items-center justify-center">
          <div className="px-6 py-4 rounded-2xl bg-[var(--bg-panel)] border border-blue-500/40 text-sm font-semibold">
            Drop files here to share
          </div>
        </div>
      )}

      {/* Header */}
      <header className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border)] bg-[var(--bg-panel)]/95 backdrop-blur-md z-10">
        <button onClick={onBackMobile} className="md:hidden p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer" aria-label="Back">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <button onClick={onToggleInfo} className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer">
          <Avatar
            name={headerTitle}
            src={conversation.type === 'GROUP' ? conversation.group?.avatar : peer?.avatar}
            status={peer?.status}
            showStatus={conversation.type === 'PRIVATE' && !peer?.isOnlineHidden}
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold truncate">{headerTitle}</h2>
            <p className={`text-xs truncate ${typingLabel || peer?.status === 'ONLINE' ? 'text-emerald-400' : 'text-[var(--text-muted)]'}`}>
              {headerSubtitle}
            </p>
          </div>
        </button>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setSearchOpen((v) => !v)}
            title="Search in conversation"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            onClick={() => onStartCall('VOICE')}
            title="Voice call"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Phone className="w-4 h-4" />
          </button>
          <button
            onClick={() => onStartCall('VIDEO')}
            title="Video call"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Video className="w-4 h-4" />
          </button>
          <button
            onClick={onToggleInfo}
            title="Conversation details"
            className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Search bar */}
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
                  <div key={r.id} className="p-2 rounded-lg bg-[var(--bg-hover)]">
                    <span className="font-semibold text-blue-400">{r.sender.displayName}: </span>
                    <span>{r.content}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Pinned banner */}
      {pinnedMessage && (
        <div className="flex items-center gap-2.5 px-4 py-2 border-b border-[var(--border)] bg-[var(--bg-elevated)]/90 text-xs">
          <Pin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <div className="flex-1 min-w-0 truncate">
            <span className="font-semibold text-blue-400 mr-1.5">Pinned:</span>
            <span className="text-[var(--text-secondary)]">{pinnedMessage.content || pinnedMessage.type}</span>
          </div>
          <button
            onClick={() => handlePin(pinnedMessage.id, false)}
            className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {hasMore && (
          <div className="text-center mb-3">
            <button
              onClick={onLoadMore}
              disabled={loadingMore}
              className="px-3.5 py-1.5 rounded-full text-xs border border-[var(--border)] bg-[var(--bg-panel)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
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
          messages.map((m) => (
            <MessageBubble
              key={m.id}
              message={m}
              me={user}
              isGroup={conversation.type === 'GROUP'}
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
              onCallBack={onStartCall}
            />
          ))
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

      {/* Reply / Edit Bar */}
      {(replyTo || editing) && (
        <div className="px-4 py-2 border-t border-[var(--border)] bg-[var(--bg-elevated)] flex items-center gap-3 text-xs">
          <div className="w-1 h-8 rounded-full bg-blue-500 shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-blue-400">
              {editing ? 'Editing message' : `Replying to ${replyTo?.sender?.displayName}`}
            </p>
            <p className="text-[var(--text-secondary)] truncate">{editing?.content || replyTo?.content || replyTo?.type}</p>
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

      {/* Emoji / Sticker / GIF Drawer */}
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
                    <div className="grid grid-cols-10 gap-1">
                      {g.items.map((e) => (
                        <button
                          key={e}
                          onClick={() => setText((t) => t + e)}
                          className="text-xl p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          {e}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {pickerTab === 'stickers' && (
              stickers.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-6">
                  No stickers loaded yet. Run the sticker seed script to load built-in stickers.
                </p>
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
                          api<{ isFavorite: boolean }>(`/stickers/${s.id}/favorite`, { method: 'POST' })
                            .then((r) => setStickers((prev) => prev.map((x) => (x.id === s.id ? { ...x, isFavorite: r.isFavorite } : x))));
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
              )
            )}

            {pickerTab === 'gifs' && (
              <div className="space-y-2.5">
                <input
                  value={gifQuery}
                  onChange={(e) => {
                    setGifQuery(e.target.value);
                    setGifPreview(null);
                  }}
                  placeholder="Search GIFs (e.g. happy, applause, laugh)..."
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
                          gifQuery === cat
                            ? 'bg-[var(--accent-soft)] border-blue-500/40 text-blue-400'
                            : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {cat || 'Trending'}
                      </button>
                    ))}
                  </div>
                )}

                {gifPreview ? (
                  <div className="space-y-2 text-center">
                    <img
                      src={gifPreview.url}
                      alt={gifPreview.title}
                      className="max-h-40 mx-auto rounded-xl border border-[var(--border)]"
                    />
                    <p className="text-[11px] text-[var(--text-muted)] truncate">{gifPreview.title}</p>
                    <div className="flex justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setGifPreview(null)}
                        className="px-3 py-1.5 rounded-lg text-xs border border-[var(--border)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sendMessage({ type: 'GIF', content: gifPreview.url, metadata: { title: gifPreview.title } });
                          setGifPreview(null);
                          setPickerTab(null);
                        }}
                        className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                      >
                        Send GIF
                      </button>
                    </div>
                  </div>
                ) : !gifConfigured ? (
                  <div className="text-xs text-[var(--text-muted)] text-center py-5 space-y-1.5 px-3">
                    <p className="font-medium text-[var(--text-secondary)]">GIF API key not configured yet</p>
                    <p>
                      Add <code className="text-blue-400">GIPHY_API_KEY</code> or{' '}
                      <code className="text-blue-400">TENOR_API_KEY</code> to your root <code>.env</code> file and restart the backend server to enable live trending & search GIFs.
                    </p>
                  </div>
                ) : gifLoading ? (
                  <div className="grid grid-cols-3 gap-2">
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <div key={n} className="aspect-video rounded-xl bg-[var(--bg-hover)] animate-pulse" />
                    ))}
                  </div>
                ) : gifError ? (
                  <div className="text-center py-5 space-y-2">
                    <p className="text-xs text-rose-400">{gifError}</p>
                    <button
                      type="button"
                      onClick={() => setGifReloadTick((v) => v + 1)}
                      className="text-xs text-blue-400 hover:underline cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                ) : gifs.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] text-center py-6">No GIFs found for "{gifQuery}".</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {gifs.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setGifPreview(g)}
                        title={`Preview: ${g.title}`}
                        className="rounded-xl overflow-hidden hover:ring-2 hover:ring-blue-500 cursor-pointer aspect-video bg-black/20 transition"
                      >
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
      <div className="px-3 pb-3 pt-2 border-t border-[var(--border)] bg-[var(--bg-panel)]/95 backdrop-blur-md">
        {recState !== 'idle' ? (
          <div className="flex items-center gap-3 rounded-2xl bg-[var(--bg-input)] border border-rose-500/40 px-3.5 py-2.5">
            <span className={`w-2.5 h-2.5 rounded-full bg-rose-500 ${recState === 'recording' ? 'animate-pulse' : ''}`} />
            <span className="text-sm font-medium tabular-nums">{formatDuration(recSeconds)}</span>
            <span className="text-xs text-[var(--text-muted)] flex-1">
              {recState === 'recording' ? 'Recording voice note...' : 'Paused'}
            </span>
            <button onClick={pauseResumeRecording} className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text)] cursor-pointer">
              {recState === 'recording' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>
            <button onClick={cancelRecording} className="p-2 rounded-xl hover:bg-rose-500/15 text-rose-400 cursor-pointer" title="Cancel">
              <Trash2 className="w-4 h-4" />
            </button>
            <button onClick={sendRecording} className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
              <Square className="w-3 h-3 fill-current" /> Send
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex items-end gap-1.5">
            <button
              type="button"
              onClick={() => setPickerTab((p) => (p ? null : 'emoji'))}
              title="Emoji, stickers & GIFs"
              className="p-2.5 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer shrink-0"
            >
              <Smile className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach image, video, document or audio"
              className="p-2.5 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer shrink-0"
            >
              <Paperclip className="w-5 h-5" />
            </button>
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
              onChange={(e) => {
                setText(e.target.value);
                emitTyping(e.target.value);
              }}
              onKeyDown={(e) => {
                if (enterToSend && e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder={editing ? 'Edit your message...' : 'Type a message...'}
              className="flex-1 max-h-32 min-h-[42px] resize-none rounded-2xl bg-[var(--bg-input)] border border-[var(--border)] focus:border-blue-500 px-4 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] outline-none transition"
            />

            {text.trim() ? (
              <button
                type="submit"
                aria-label="Send message"
                className="p-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-md cursor-pointer shrink-0"
              >
                <Send className="w-5 h-5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                title="Record voice message"
                aria-label="Record voice message"
                className="p-2.5 rounded-xl bg-[var(--accent-soft)] hover:bg-blue-600 text-blue-400 hover:text-white transition cursor-pointer shrink-0"
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
          </form>
        )}
      </div>

      {/* Image Lightbox */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-6 cursor-zoom-out"
        >
          <img src={lightboxUrl} alt="Preview" className="max-w-full max-h-full rounded-2xl shadow-2xl" />
          <button
            onClick={() => setLightboxUrl(null)}
            className="absolute top-5 right-5 p-2.5 rounded-full bg-white/10 text-white hover:bg-white/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Suppress unused icon warnings */}
      <span className="hidden"><ImageIcon /><FileText /><Music2 /></span>
    </section>
  );
}
