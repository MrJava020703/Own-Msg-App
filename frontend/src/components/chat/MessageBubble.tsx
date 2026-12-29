import React, { useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  CheckSquare,
  Copy,
  Download,
  Edit3,
  EyeOff,
  FileText,
  Forward,
  Music2,
  Pause,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  Play,
  Reply,
  SmilePlus,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { API_BASE, resolveMediaUrl } from '../../services/api';
import { socket } from '../../services/socket';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, formatBytes, formatDuration } from '../common/UI';
import type { MentionData, Message, User } from '../../types';

const QUICK_EMOJIS = ['❤️', '😂', '👍', '🔥', '😮', '😢', '🎉', '🙏'];

function VoiceNotePlayer({
  url,
  duration,
  waveform,
  mine,
}: {
  url: string;
  duration?: number | null;
  waveform?: number[] | null;
  mine: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [currentTime, setCurrentTime] = useState(0);
  const bars =
    Array.isArray(waveform) && waveform.length > 0
      ? waveform
      : [30, 55, 78, 42, 65, 92, 50, 74, 40, 86, 60, 48, 72, 35, 58, 80, 45, 62, 38, 52];

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) a.pause();
    else {
      a.playbackRate = speed;
      void a.play();
    }
  };

  const cycleSpeed = () => {
    const next: 1 | 1.5 | 2 = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  return (
    <div className="flex items-center gap-2.5 min-w-[220px] max-w-[290px] py-0.5">
      <audio
        ref={audioRef}
        src={resolveMediaUrl(url)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurrentTime(0);
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setCurrentTime(el.currentTime);
          if (el.duration) setProgress((el.currentTime / el.duration) * 100);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition ${
          mine ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-blue-600 hover:bg-blue-500 text-white'
        }`}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-end gap-[2px] h-7">
          {bars.map((val, i) => {
            const active = (i / bars.length) * 100 <= progress;
            return (
              <span
                key={i}
                style={{ height: `${Math.max(18, Math.min(100, val))}%` }}
                className={`flex-1 rounded-full transition-colors ${
                  active ? (mine ? 'bg-white' : 'bg-blue-400') : mine ? 'bg-white/35' : 'bg-slate-500/40'
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] opacity-80 mt-0.5">
          <span>{formatDuration(playing || currentTime > 0 ? currentTime : duration ?? 0)}</span>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={cycleSpeed} className="font-semibold hover:underline cursor-pointer">
              {speed}x
            </button>
            <a href={resolveMediaUrl(url)} download className="hover:opacity-100 opacity-80" title="Download">
              <Download className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

function renderTextWithMentions(
  content: string,
  mentions: MentionData[] | undefined,
  onMentionClick?: (userId?: string) => void
) {
  if (!content) return null;
  const parts = content.split(/(@[a-zA-Z0-9_]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('@')) {
      const token = part.slice(1).toLowerCase();
      const matched =
        token === 'everyone'
          ? { isEveryone: true }
          : mentions?.find((m) => m.username?.toLowerCase() === token);
      if (matched || token === 'everyone') {
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (matched && 'userId' in matched && matched.userId) onMentionClick?.(matched.userId);
            }}
            className="font-semibold underline decoration-dotted underline-offset-2 px-0.5 rounded bg-white/15 cursor-pointer hover:bg-white/25"
          >
            {part}
          </button>
        );
      }
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const MessageBubble = React.memo(function MessageBubble({
  message: m,
  me,
  isGroup,
  highlighted,
  selectionMode,
  selected,
  onToggleSelect,
  onEnterSelect,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onPin,
  onForward,
  onPreviewImage,
  onJumpToMessage,
  onMentionClick,
  onCallBack,
}: {
  message: Message;
  me: User;
  isGroup: boolean;
  highlighted?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (messageId: string) => void;
  onEnterSelect?: (messageId: string) => void;
  onReply: (m: Message) => void;
  onEdit: (m: Message) => void;
  onDelete: (m: Message, scope: 'ME' | 'EVERYONE') => void;
  onReact: (messageId: string, emoji: string) => void;
  onPin: (messageId: string, pinned: boolean) => void;
  onForward: (m: Message) => void;
  onPreviewImage: (url: string) => void;
  onJumpToMessage?: (messageId: string) => void;
  onMentionClick?: (userId?: string) => void;
  onCallBack?: (type: 'VOICE' | 'VIDEO') => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const [viewOnceBlob, setViewOnceBlob] = useState<{ url: string; isVideo: boolean } | null>(null);
  const [viewOnceLoading, setViewOnceLoading] = useState(false);
  const toast = useAppStore((s) => s.toast);
  const playTrack = useAppStore((s) => s.playTrack);
  const mine = m.senderId === me.id;
  const isStoryReply = Boolean(m.metadata?.storyId);
  const storyPreview = m.metadata?.storyPreview as { type?: string; content?: string; backgroundColor?: string | null } | undefined;
  const storyLabel = storyPreview?.content?.trim()
    || (storyPreview?.type === 'IMAGE' ? 'Photo story' : storyPreview?.type === 'VIDEO' ? 'Video story' : 'Story');
  const storyReplyText = isStoryReply && m.content.startsWith('Replied to story: ')
    ? m.content.slice('Replied to story: '.length)
    : m.content;

  // Touch gesture refs (swipe-to-reply + long-press action menu)
  const touchStartRef = useRef<{ x: number; y: number; timer: number | null; moved: boolean }>({
    x: 0,
    y: 0,
    timer: null,
    moved: false,
  });

  if (m.type === 'SYSTEM') {
    return (
      <div className="flex justify-center my-2">
        <span className="text-[11px] px-3 py-1 rounded-full bg-[var(--bg-hover)] text-[var(--text-muted)] border border-[var(--border)]">
          <strong className="font-medium text-[var(--text-secondary)]">{m.sender?.displayName}</strong> {m.content}
        </span>
      </div>
    );
  }

  if (m.type === 'CALL') {
    const meta = m.metadata ?? {};
    const callType: 'VOICE' | 'VIDEO' = meta.callType === 'VIDEO' ? 'VIDEO' : 'VOICE';
    const callStatus = String(meta.callStatus || 'ENDED');
    const duration = Number(meta.duration ?? 0);
    const isCaller = (meta.callerId || m.senderId) === me.id;
    const isMissed = callStatus === 'MISSED' || callStatus === 'REJECTED';
    const label =
      callStatus === 'MISSED'
        ? isCaller
          ? `No answer (${callType === 'VIDEO' ? 'video' : 'voice'} call)`
          : `Missed ${callType === 'VIDEO' ? 'video' : 'voice'} call`
        : callStatus === 'REJECTED'
        ? `Declined ${callType === 'VIDEO' ? 'video' : 'voice'} call`
        : `${isCaller ? 'Outgoing' : 'Incoming'} ${callType === 'VIDEO' ? 'video' : 'voice'} call`;

    return (
      <div id={`msg-${m.id}`} className={`flex my-2 ${mine ? 'justify-end' : 'justify-start'}`}>
        <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-sm min-w-[230px]">
          <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${isMissed ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'}`}>
            {isMissed ? <PhoneMissed className="w-4 h-4" /> : isCaller ? <PhoneOutgoing className="w-4 h-4" /> : <PhoneIncoming className="w-4 h-4" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className={`text-xs font-semibold truncate ${isMissed ? 'text-rose-400' : 'text-[var(--text)]'}`}>{label}</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              {duration > 0 ? ` · ${formatDuration(duration)}` : ''}
            </p>
          </div>
          {onCallBack && (
            <button
              type="button"
              onClick={() => onCallBack(callType)}
              className="p-2 rounded-xl bg-[var(--accent-soft)] hover:bg-blue-600 text-blue-400 hover:text-white transition cursor-pointer shrink-0"
            >
              {callType === 'VIDEO' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>
    );
  }

  const reactionMap = new Map<string, { count: number; mine: boolean }>();
  for (const r of m.reactions ?? []) {
    const entry = reactionMap.get(r.emoji) ?? { count: 0, mine: false };
    entry.count += 1;
    if (r.userId === me.id) entry.mine = true;
    reactionMap.set(r.emoji, entry);
  }

  const isRead = (m.receipts ?? []).some((r) => r.status === 'READ' && r.userId !== me.id);
  const isDelivered = (m.receipts ?? []).some((r) => (r.status === 'DELIVERED' || r.status === 'READ') && r.userId !== me.id);

  const handleCopy = () => {
    if (m.content) {
      navigator.clipboard?.writeText(m.content).catch(() => null);
      toast({ title: 'Copied to clipboard', tone: 'success' });
    }
    setSheetOpen(false);
  };

  // Touch handlers: swipe right to reply + long-press for reactions/actions
  const onTouchStart = (e: React.TouchEvent) => {
    if (selectionMode) return;
    const t = e.touches[0];
    const timer = window.setTimeout(() => {
      if (!touchStartRef.current.moved) {
        if (navigator.vibrate) navigator.vibrate(25);
        setSheetOpen(true);
      }
    }, 450);
    touchStartRef.current = { x: t.clientX, y: t.clientY, timer, moved: false };
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (selectionMode) return;
    const t = e.touches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = Math.abs(t.clientY - touchStartRef.current.y);
    if (Math.abs(dx) > 10 || dy > 10) {
      touchStartRef.current.moved = true;
      if (touchStartRef.current.timer) {
        window.clearTimeout(touchStartRef.current.timer);
        touchStartRef.current.timer = null;
      }
    }
    if (!m.deletedAt && dx > 12 && dy < 40) {
      setSwipeX(Math.min(72, dx));
    }
  };

  const onTouchEnd = () => {
    if (touchStartRef.current.timer) {
      window.clearTimeout(touchStartRef.current.timer);
      touchStartRef.current.timer = null;
    }
    if (swipeX >= 52) {
      if (navigator.vibrate) navigator.vibrate(15);
      onReply(m);
    }
    setSwipeX(0);
  };

  const openViewOnce = async () => {
    const att = m.attachments?.[0];
    if (!att) return;
    if (mine) {
      toast({ title: 'View Once sent', description: 'Only the recipient can open this once.', tone: 'info' });
      return;
    }
    setViewOnceLoading(true);
    try {
      const fullUrl = att.url.startsWith('http') ? att.url : `${API_BASE}${att.url}`;
      const resp = await fetch(fullUrl, { credentials: 'include', cache: 'no-store' });
      if (resp.status === 410) {
        toast({ title: 'Already opened', description: 'This view-once media is no longer available.', tone: 'warning' });
        return;
      }
      if (!resp.ok) throw new Error('Unable to open media.');
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      setViewOnceBlob({ url: objUrl, isVideo: att.mimeType.startsWith('video/') });
      socket.emit('message:view-once-opened', { messageId: m.id, conversationId: m.conversationId });
    } catch (err) {
      toast({ title: 'Could not open', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setViewOnceLoading(false);
    }
  };

  const closeViewOnce = () => {
    if (viewOnceBlob) URL.revokeObjectURL(viewOnceBlob.url);
    setViewOnceBlob(null);
  };

  const renderContent = () => {
    if (m.deletedAt) return <p className="italic text-sm opacity-70">This message was deleted</p>;

    const att = m.attachments?.[0];

    // View Once Media
    if (m.metadata?.viewOnce && att) {
      const openedBy = Array.isArray(m.metadata?.openedBy) ? (m.metadata.openedBy as string[]) : [];
      const opened = mine ? openedBy.length > 0 : openedBy.includes(me.id);
      return (
        <button
          type="button"
          onClick={openViewOnce}
          disabled={opened || viewOnceLoading}
          className={`flex items-center gap-2.5 px-3 py-2 rounded-xl min-w-[180px] text-left cursor-pointer disabled:opacity-60 disabled:cursor-default ${
            mine ? 'bg-white/15' : 'bg-[var(--bg-input)] border border-[var(--border)]'
          }`}
        >
          <span className={`w-7 h-7 rounded-full border-2 flex items-center justify-center text-xs font-bold shrink-0 ${opened ? 'border-slate-400 text-slate-400' : 'border-emerald-400 text-emerald-400'}`}>
            {opened ? <EyeOff className="w-3.5 h-3.5" /> : '1'}
          </span>
          <span className="text-xs font-semibold">
            {viewOnceLoading ? 'Opening...' : opened ? 'Opened' : `View once ${att.mimeType.startsWith('video/') ? 'video' : 'photo'}`}
          </span>
        </button>
      );
    }

    if (m.type === 'STICKER') {
      return <img src={resolveMediaUrl(att?.url || m.content)} alt="Sticker" loading="lazy" className="w-36 h-36 object-contain drop-shadow-md select-none" />;
    }

    if (m.type === 'GIF') {
      return (
        <div className="space-y-1">
          <img
            src={resolveMediaUrl(att?.url || m.content)}
            alt="GIF"
            loading="lazy"
            onClick={() => onPreviewImage(resolveMediaUrl(att?.url || m.content))}
            className="max-w-[260px] rounded-xl cursor-zoom-in"
          />
          <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/30">GIF</span>
        </div>
      );
    }

    if (m.type === 'IMAGE' && att) {
      return (
        <div className="space-y-1.5">
          <img
            src={resolveMediaUrl(att.url)}
            alt={att.fileName}
            loading="lazy"
            onClick={() => onPreviewImage(resolveMediaUrl(att.url))}
            className="max-w-[min(300px,68vw)] max-h-[340px] object-cover rounded-xl cursor-zoom-in border border-white/10"
          />
          {m.content && m.content !== att.fileName && <p className="chat-msg-text whitespace-pre-wrap">{m.content}</p>}
        </div>
      );
    }

    if (m.type === 'VIDEO' && att) {
      return (
        <div className="space-y-1.5">
          <video src={resolveMediaUrl(att.url)} controls playsInline preload="metadata" className="max-w-[min(320px,70vw)] max-h-[320px] rounded-xl bg-black" />
          {m.content && m.content !== att.fileName && <p className="chat-msg-text whitespace-pre-wrap">{m.content}</p>}
        </div>
      );
    }

    if ((m.type === 'VOICE' || m.type === 'AUDIO') && att) {
      return (
        <VoiceNotePlayer
          url={att.url}
          duration={att.duration ?? (m.metadata?.duration as number | undefined)}
          waveform={(att.waveform as number[] | null) ?? (m.metadata?.waveform as number[] | undefined)}
          mine={mine}
        />
      );
    }

    if (m.type === 'MUSIC') {
      const meta = m.metadata ?? {};
      const trackUrl = att?.url || String(meta.url || m.content);
      return (
        <div className="flex items-center gap-3 min-w-[220px] max-w-[290px] p-1">
          <button
            type="button"
            onClick={() =>
              playTrack({
                id: m.id,
                title: String(meta.title || att?.fileName || 'Shared Track'),
                artist: String(meta.artist || 'Shared in Relay'),
                url: trackUrl,
                coverUrl: meta.coverUrl ? String(meta.coverUrl) : undefined,
                source: 'LINK',
              })
            }
            className="w-10 h-10 rounded-xl bg-gradient-to-br from-fuchsia-500 to-indigo-600 text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Play className="w-5 h-5 ml-0.5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate flex items-center gap-1">
              <Music2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
              {String(meta.title || att?.fileName || 'Shared Track')}
            </p>
            <p className="text-xs opacity-75 truncate">{String(meta.artist || 'Tap to play')}</p>
          </div>
        </div>
      );
    }

    if (m.type === 'FILE' && att) {
      return (
        <a
          href={resolveMediaUrl(att.url)}
          download={att.fileName}
          className={`flex items-center gap-3 p-2.5 rounded-xl min-w-[210px] no-underline ${
            mine ? 'bg-white/15 hover:bg-white/25 text-white' : 'bg-[var(--bg-hover)] text-[var(--text)]'
          } transition`}
        >
          <div className="w-9 h-9 rounded-lg bg-blue-500/20 text-blue-300 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate">{att.fileName}</p>
            <p className="text-[11px] opacity-70">{formatBytes(att.fileSize)}</p>
          </div>
          <Download className="w-4 h-4 shrink-0 opacity-80" />
        </a>
      );
    }

    const isBigEmoji = m.type === 'EMOJI' || (/^[\p{Emoji}\s]{1,8}$/u.test(m.content) && !/[a-zA-Z0-9]/.test(m.content));
    return (
      <p className={isBigEmoji ? 'text-4xl leading-tight py-1' : 'chat-msg-text whitespace-pre-wrap break-words'}>
        {renderTextWithMentions(storyReplyText, m.metadata?.mentions as MentionData[] | undefined, onMentionClick)}
      </p>
    );
  };

  const rawSticker = m.type === 'STICKER' && !m.deletedAt;

  return (
    <>
      <motion.div
        id={`msg-${m.id}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14 }}
        onContextMenu={(e) => {
          e.preventDefault();
          setSheetOpen(true);
        }}
        onClick={() => {
          if (selectionMode && !m.deletedAt) onToggleSelect?.(m.id);
          else if (m.deletedAt) setSheetOpen(true);
        }}
        className={`group relative flex items-start gap-2 my-1.5 rounded-2xl transition-colors ${
          highlighted ? 'bg-blue-500/20 ring-2 ring-blue-400/70 px-1 py-0.5' : selected ? 'bg-blue-500/15 px-1 py-0.5' : ''
        } ${mine ? 'justify-end' : 'justify-start'}`}
      >
        {/* Multi-select checkbox */}
        {selectionMode && (
          <input
            type="checkbox"
            checked={Boolean(selected)}
            onChange={() => onToggleSelect?.(m.id)}
            className="mt-3 w-4 h-4 accent-blue-600 shrink-0 cursor-pointer"
          />
        )}

        {/* Swipe-to-reply visual icon */}
        {swipeX > 16 && (
          <div
            style={{ opacity: Math.min(1, swipeX / 52) }}
            className="self-center w-8 h-8 rounded-full bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0"
          >
            <Reply className="w-4 h-4" />
          </div>
        )}

        {!mine && isGroup && !selectionMode && (
          <button type="button" onClick={() => onMentionClick?.(m.sender?.id)} className="mt-1 cursor-pointer">
            <Avatar name={m.sender?.displayName ?? 'User'} src={m.sender?.avatar} size="xs" />
          </button>
        )}

        <div
          style={{ transform: swipeX ? `translateX(${swipeX}px)` : undefined }}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          className={`relative max-w-[min(80%,560px)] ${mine ? 'items-end' : 'items-start'} flex flex-col transition-transform duration-100`}
        >
          {/* Desktop hover quick toolbar */}
          {!m.deletedAt && !selectionMode && (
            <div
              className={`absolute -top-8 ${mine ? 'right-0' : 'left-0'} z-20 hidden md:group-hover:flex items-center gap-0.5 px-1 py-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-lg`}
            >
              <button onClick={() => setSheetOpen(true)} title="React / More" className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
                <SmilePlus className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => onReply(m)} title="Reply" className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
                <Reply className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => onForward(m)} title="Forward" className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
                <Forward className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => onPin(m.id, !m.isPinned)} title={m.isPinned ? 'Unpin' : 'Pin'} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
                <Pin className={`w-3.5 h-3.5 ${m.isPinned ? 'text-blue-400' : ''}`} />
              </button>
              <button onClick={handleCopy} title="Copy" className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
                <Copy className="w-3.5 h-3.5" />
              </button>
              {mine && m.type === 'TEXT' && (
                <button onClick={() => onEdit(m)} title="Edit" className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
              <button onClick={() => setSheetOpen(true)} title="Delete" className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Bubble */}
          <div
            style={rawSticker ? undefined : mine ? { background: 'var(--bubble-mine)' } : { background: 'var(--bubble-other)' }}
            className={
              rawSticker
                ? 'p-1'
                : `px-3.5 py-2 rounded-2xl shadow-sm ${
                    mine ? 'text-white rounded-tr-md' : 'text-[var(--text)] rounded-tl-md border border-[var(--border)]'
                  }`
            }
          >
            {!mine && isGroup && !rawSticker && (
              <p className="text-[11px] font-semibold text-blue-400 mb-0.5">{m.sender?.displayName}</p>
            )}

            {m.forwardedFromId && !m.deletedAt && (
              <p className="text-[10px] italic opacity-70 mb-1 flex items-center gap-1">
                <Forward className="w-3 h-3" /> Forwarded
              </p>
            )}

            {isStoryReply && !m.deletedAt && (
              <div className="mb-1.5 min-w-[160px] max-w-[280px] rounded-lg border-l-2 border-fuchsia-300 bg-black/15 px-2.5 py-1.5">
                <p className="text-[10px] font-semibold opacity-80">Replied to your story</p>
                <p className="mt-0.5 truncate text-xs opacity-90">{storyLabel}</p>
              </div>
            )}

            {/* Clickable Reply Preview */}
            {m.replyTo && !m.deletedAt && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onJumpToMessage?.(m.replyTo!.id);
                }}
                className={`w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg border-l-2 text-xs cursor-pointer transition ${
                  mine
                    ? 'bg-black/20 hover:bg-black/30 border-white/70 text-white/90'
                    : 'bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border-blue-500 text-[var(--text-secondary)]'
                }`}
              >
                <p className="font-semibold text-[10px]">{m.replyTo.sender?.displayName}</p>
                <p className="truncate opacity-85">
                  {m.replyTo.deletedAt
                    ? 'Deleted message'
                    : m.replyTo.type === 'IMAGE'
                    ? '📷 Photo'
                    : m.replyTo.type === 'VIDEO'
                    ? '🎥 Video'
                    : m.replyTo.type === 'VOICE' || m.replyTo.type === 'AUDIO'
                    ? '🎤 Voice message'
                    : m.replyTo.type === 'GIF'
                    ? 'GIF'
                    : m.replyTo.type === 'FILE'
                    ? `📎 ${m.replyTo.attachments?.[0]?.fileName || m.replyTo.content}`
                    : m.replyTo.content || m.replyTo.type}
                </p>
              </button>
            )}

            {renderContent()}

            <div className={`flex items-center justify-end gap-1.5 mt-1 text-[10px] ${rawSticker ? 'text-[var(--text-muted)]' : mine ? 'text-blue-100/80' : 'text-[var(--text-muted)]'}`}>
              {m.isPinned && <Pin className="w-2.5 h-2.5" />}
              {m.editedAt && <span>edited</span>}
              <span>{m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
              {mine && !m.deletedAt && (isRead ? <CheckCheck className="w-3.5 h-3.5 text-sky-200" /> : isDelivered ? <CheckCheck className="w-3.5 h-3.5 opacity-75" /> : <Check className="w-3.5 h-3.5 opacity-75" />)}
            </div>
          </div>

          {/* Reaction chips */}
          {reactionMap.size > 0 && (
            <div className={`flex flex-wrap gap-1 mt-1 ${mine ? 'justify-end' : 'justify-start'}`}>
              {Array.from(reactionMap.entries()).map(([emoji, info]) => (
                <button
                  key={emoji}
                  onClick={(e) => {
                    e.stopPropagation();
                    onReact(m.id, emoji);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border cursor-pointer transition ${
                    info.mine
                      ? 'bg-[var(--accent-soft)] border-blue-500/50 text-blue-400'
                      : 'bg-[var(--bg-panel)] border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span>{emoji}</span>
                  <span className="text-[11px] font-medium">{info.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </motion.div>

      {/* Mobile Long-Press / Desktop Action & Reaction Sheet */}
      {sheetOpen && (
        <div
          onClick={() => setSheetOpen(false)}
          className="fixed inset-0 z-[95] bg-black/55 backdrop-blur-[2px] flex items-end md:items-center justify-center p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl overflow-hidden"
          >
            {/* Quick Emoji Reaction Bar */}
            {!m.deletedAt && <div className="flex items-center justify-between gap-1 px-3 py-3 border-b border-[var(--border)] overflow-x-auto no-scrollbar">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => {
                    onReact(m.id, emoji);
                    setSheetOpen(false);
                  }}
                  className="w-9 h-9 rounded-full hover:bg-[var(--bg-hover)] text-xl shrink-0 cursor-pointer transition hover:scale-125"
                >
                  {emoji}
                </button>
              ))}
            </div>}

            <div className="p-2 grid grid-cols-1 gap-0.5 text-sm">
              {!m.deletedAt && <>
              <button onClick={() => { onReply(m); setSheetOpen(false); }} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer text-left">
                <Reply className="w-4 h-4 text-blue-400" /> Reply
              </button>
              <button onClick={() => { onForward(m); setSheetOpen(false); }} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer text-left">
                <Forward className="w-4 h-4 text-indigo-400" /> Forward
              </button>
              <button onClick={() => { onPin(m.id, !m.isPinned); setSheetOpen(false); }} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer text-left">
                <Pin className="w-4 h-4 text-amber-400" /> {m.isPinned ? 'Unpin' : 'Pin'} message
              </button>
              {m.content && (
                <button onClick={handleCopy} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer text-left">
                  <Copy className="w-4 h-4 text-[var(--text-secondary)]" /> Copy text
                </button>
              )}
              {mine && m.type === 'TEXT' && (
                <button onClick={() => { onEdit(m); setSheetOpen(false); }} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer text-left">
                  <Edit3 className="w-4 h-4 text-emerald-400" /> Edit message
                </button>
              )}
              {onEnterSelect && (
                <button onClick={() => { onEnterSelect(m.id); setSheetOpen(false); }} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer text-left">
                  <CheckSquare className="w-4 h-4 text-cyan-400" /> Select multiple
                </button>
              )}
              </>}
              <button onClick={() => { onDelete(m, 'ME'); setSheetOpen(false); }} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-rose-500/10 text-rose-400 cursor-pointer text-left">
                <Trash2 className="w-4 h-4" /> {m.deletedAt ? 'Remove deleted message' : 'Delete for me'}
              </button>
              {mine && !m.deletedAt && (
                <button onClick={() => { onDelete(m, 'EVERYONE'); setSheetOpen(false); }} className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl hover:bg-rose-500/15 text-rose-400 font-medium cursor-pointer text-left">
                  <Trash2 className="w-4 h-4" /> Delete for everyone
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* View Once Media Viewer Modal */}
      {viewOnceBlob && (
        <div className="fixed inset-0 z-[115] bg-black/95 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-md flex items-center justify-between text-white mb-3">
            <span className="text-xs px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 font-medium">
              ① View Once · Cannot be reopened after closing
            </span>
            <button onClick={closeViewOnce} className="p-2 rounded-full bg-white/10 hover:bg-white/25 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
          {viewOnceBlob.isVideo ? (
            <video src={viewOnceBlob.url} autoPlay controls playsInline className="max-h-[75vh] max-w-full rounded-2xl" />
          ) : (
            <img src={viewOnceBlob.url} alt="View once" className="max-h-[75vh] max-w-full object-contain rounded-2xl select-none" />
          )}
          <p className="text-[11px] text-slate-400 mt-3 text-center max-w-sm">
            Closing removes access permanently from this app. Note: web browsers cannot guarantee protection against device screenshots or external cameras.
          </p>
        </div>
      )}
    </>
  );
});
