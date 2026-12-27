import React, { useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Copy,
  Download,
  Edit3,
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
} from 'lucide-react';
import { motion } from 'framer-motion';
import { resolveMediaUrl } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, formatBytes, formatDuration } from '../common/UI';
import type { Message, User } from '../../types';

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
  const bars = Array.isArray(waveform) && waveform.length > 0
    ? waveform
    : [30, 55, 78, 42, 65, 92, 50, 74, 40, 86, 60, 48, 72, 35, 58, 80, 45, 62, 38, 52];

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
    } else {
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
    <div className="flex items-center gap-2.5 min-w-[230px] max-w-[300px] py-0.5">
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
            const pct = (i / bars.length) * 100;
            const active = pct <= progress;
            return (
              <span
                key={i}
                style={{ height: `${Math.max(18, Math.min(100, val))}%` }}
                className={`flex-1 rounded-full transition-colors ${
                  active
                    ? mine
                      ? 'bg-white'
                      : 'bg-blue-400'
                    : mine
                    ? 'bg-white/35'
                    : 'bg-slate-500/40'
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

export const MessageBubble = React.memo(function MessageBubble({
  message: m,
  me,
  isGroup,
  onReply,
  onEdit,
  onDelete,
  onReact,
  onPin,
  onForward,
  onPreviewImage,
  onCallBack,
}: {
  message: Message;
  me: User;
  isGroup: boolean;
  onReply: (m: Message) => void;
  onEdit: (m: Message) => void;
  onDelete: (m: Message, scope: 'ME' | 'EVERYONE') => void;
  onReact: (messageId: string, emoji: string) => void;
  onPin: (messageId: string, pinned: boolean) => void;
  onForward: (m: Message) => void;
  onPreviewImage: (url: string) => void;
  onCallBack?: (type: 'VOICE' | 'VIDEO') => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const toast = useAppStore((s) => s.toast);
  const playTrack = useAppStore((s) => s.playTrack);
  const mine = m.senderId === me.id;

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
      <div className={`flex my-2 ${mine ? 'justify-end' : 'justify-start'}`}>
        <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-sm min-w-[230px]">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              isMissed ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'
            }`}
          >
            {isMissed ? (
              <PhoneMissed className="w-4 h-4" />
            ) : isCaller ? (
              <PhoneOutgoing className="w-4 h-4" />
            ) : (
              <PhoneIncoming className="w-4 h-4" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className={`text-xs font-semibold truncate ${isMissed ? 'text-rose-400' : 'text-[var(--text)]'}`}>
              {label}
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              {duration > 0 ? ` · ${formatDuration(duration)}` : ''}
            </p>
          </div>
          {onCallBack && (
            <button
              type="button"
              onClick={() => onCallBack(callType)}
              title={`Call back (${callType.toLowerCase()})`}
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
    setMenuOpen(false);
  };

  const renderContent = () => {
    if (m.deletedAt) {
      return <p className="italic text-sm opacity-70">This message was deleted</p>;
    }

    const att = m.attachments?.[0];

    if (m.type === 'STICKER') {
      return (
        <img
          src={resolveMediaUrl(att?.url || m.content)}
          alt="Sticker"
          className="w-36 h-36 object-contain drop-shadow-md select-none"
        />
      );
    }

    if (m.type === 'GIF') {
      return (
        <div className="space-y-1">
          <img
            src={resolveMediaUrl(att?.url || m.content)}
            alt="GIF"
            onClick={() => onPreviewImage(resolveMediaUrl(att?.url || m.content))}
            className="max-w-[280px] rounded-xl cursor-zoom-in"
          />
          <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/30">
            GIF
          </span>
        </div>
      );
    }

    if (m.type === 'IMAGE' && att) {
      return (
        <div className="space-y-1.5">
          <img
            src={resolveMediaUrl(att.url)}
            alt={att.fileName}
            onClick={() => onPreviewImage(resolveMediaUrl(att.url))}
            className="max-w-[min(320px,68vw)] max-h-[340px] object-cover rounded-xl cursor-zoom-in border border-white/10"
          />
          {m.content && m.content !== att.fileName && <p className="chat-msg-text whitespace-pre-wrap">{m.content}</p>}
        </div>
      );
    }

    if (m.type === 'VIDEO' && att) {
      return (
        <div className="space-y-1.5">
          <video
            src={resolveMediaUrl(att.url)}
            controls
            playsInline
            className="max-w-[min(340px,70vw)] max-h-[320px] rounded-xl bg-black"
          />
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
        <div className="flex items-center gap-3 min-w-[230px] max-w-[300px] p-1">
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
            className="w-11 h-11 rounded-xl bg-gradient-to-br from-fuchsia-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md cursor-pointer hover:scale-105 transition"
          >
            <Play className="w-5 h-5 ml-0.5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate flex items-center gap-1">
              <Music2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
              {String(meta.title || att?.fileName || 'Shared Track')}
            </p>
            <p className="text-xs opacity-75 truncate">{String(meta.artist || 'Tap to play in Relay Dock')}</p>
          </div>
        </div>
      );
    }

    if (m.type === 'FILE' && att) {
      return (
        <a
          href={resolveMediaUrl(att.url)}
          download={att.fileName}
          className={`flex items-center gap-3 p-2.5 rounded-xl min-w-[220px] no-underline ${
            mine ? 'bg-white/15 hover:bg-white/25 text-white' : 'bg-[var(--bg-hover)] text-[var(--text)]'
          } transition`}
        >
          <div className="w-10 h-10 rounded-lg bg-blue-500/20 text-blue-300 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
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
        {m.content}
      </p>
    );
  };

  const rawSticker = m.type === 'STICKER' && !m.deletedAt;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      onMouseLeave={() => {
        setMenuOpen(false);
        setPickerOpen(false);
      }}
      className={`group flex gap-2 my-1.5 ${mine ? 'justify-end' : 'justify-start'}`}
    >
      {!mine && isGroup && (
        <Avatar name={m.sender?.displayName ?? 'User'} src={m.sender?.avatar} size="xs" className="mt-1" />
      )}
      <div className={`relative max-w-[min(78%,560px)] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
        {/* Hover action toolbar */}
        {!m.deletedAt && (
          <div
            className={`absolute -top-8 ${
              mine ? 'right-0' : 'left-0'
            } z-20 hidden group-hover:flex items-center gap-0.5 px-1 py-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-lg`}
          >
            <button onClick={() => setPickerOpen((v) => !v)} title="React" className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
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
            <button onClick={() => setMenuOpen((v) => !v)} title="Delete" className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-400 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Quick Emoji Picker */}
        {pickerOpen && (
          <div
            className={`absolute -top-11 ${
              mine ? 'right-0' : 'left-0'
            } z-30 flex items-center gap-0.5 px-2 py-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-xl`}
          >
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                onClick={() => {
                  onReact(m.id, emoji);
                  setPickerOpen(false);
                }}
                className="p-1 text-base hover:scale-125 transition cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Delete Menu */}
        {menuOpen && (
          <div
            className={`absolute top-2 ${
              mine ? 'right-0' : 'left-0'
            } z-30 w-44 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-xl py-1 text-xs`}
          >
            <button
              onClick={() => {
                onDelete(m, 'ME');
                setMenuOpen(false);
              }}
              className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] text-[var(--text)] cursor-pointer"
            >
              Delete for me
            </button>
            {mine && (
              <button
                onClick={() => {
                  onDelete(m, 'EVERYONE');
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 hover:bg-rose-500/15 text-rose-400 cursor-pointer"
              >
                Delete for everyone
              </button>
            )}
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

          {m.replyTo && !m.deletedAt && (
            <div
              className={`mb-1.5 px-2.5 py-1.5 rounded-lg border-l-2 text-xs ${
                mine ? 'bg-black/20 border-white/60 text-white/90' : 'bg-[var(--bg-input)] border-blue-500 text-[var(--text-secondary)]'
              }`}
            >
              <p className="font-semibold text-[10px]">{m.replyTo.sender?.displayName}</p>
              <p className="truncate opacity-80">
                {m.replyTo.deletedAt ? 'Deleted message' : m.replyTo.content || m.replyTo.type}
              </p>
            </div>
          )}

          {renderContent()}

          <div
            className={`flex items-center justify-end gap-1.5 mt-1 text-[10px] ${
              rawSticker ? 'text-[var(--text-muted)]' : mine ? 'text-blue-100/80' : 'text-[var(--text-muted)]'
            }`}
          >
            {m.isPinned && <Pin className="w-2.5 h-2.5" />}
            {m.editedAt && <span>edited</span>}
            <span>
              {m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
            </span>
            {mine &&
              !m.deletedAt &&
              (isRead ? (
                <CheckCheck className="w-3.5 h-3.5 text-sky-200" />
              ) : isDelivered ? (
                <CheckCheck className="w-3.5 h-3.5 opacity-75" />
              ) : (
                <Check className="w-3.5 h-3.5 opacity-75" />
              ))}
          </div>
        </div>

        {/* Reaction chips */}
        {reactionMap.size > 0 && (
          <div className={`flex flex-wrap gap-1 mt-1 ${mine ? 'justify-end' : 'justify-start'}`}>
            {Array.from(reactionMap.entries()).map(([emoji, info]) => (
              <button
                key={emoji}
                onClick={() => onReact(m.id, emoji)}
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
  );
});
