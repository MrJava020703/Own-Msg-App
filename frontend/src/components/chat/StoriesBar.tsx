import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Eye, Trash2, X, ChevronLeft, ChevronRight, ImagePlus, Type, Send } from 'lucide-react';
import { api, resolveMediaUrl } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, Button, Modal } from '../common/UI';
import { StoryEditorModal } from './StoryEditorModal';
import { StoryPrivacySettings } from './StoryPrivacySettings';
import type { StoryGroup, User } from '../../types';

const BG_SWATCHES = [
  'linear-gradient(135deg,#0f766e,#2563eb)',
  'linear-gradient(135deg,#7c3aed,#db2777)',
  'linear-gradient(135deg,#ea580c,#eab308)',
  'linear-gradient(135deg,#1d4ed8,#06b6d4)',
  'linear-gradient(135deg,#1e293b,#475569)',
];

const QUICK_REACTIONS = ['❤️', '🔥', '😂', '😮', '👏', '💯'];

export function StoriesBar() {
  const user = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const [groups, setGroups] = useState<StoryGroup[]>([]);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [textCreatorOpen, setTextCreatorOpen] = useState(false);
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [viewingGroup, setViewingGroup] = useState<StoryGroup | null>(null);
  const [viewingIdx, setViewingIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [mediaFailed, setMediaFailed] = useState(false);

  // Text story state
  const [content, setContent] = useState('');
  const [bg, setBg] = useState(BG_SWATCHES[0]);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<{ viewer: User; viewedAt: string }[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadStories = async () => {
    try {
      const data = await api<StoryGroup[]>('/stories');
      setGroups(data);
    } catch {
      // Ignore silent failure
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => void loadStories(), 180);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const storyId = viewingGroup?.stories[viewingIdx]?.id;
    if (!viewersOpen || !storyId) return;
    let active = true;
    const refresh = () => {
      void api<{ viewer: User; viewedAt: string }[]>(`/stories/${storyId}/views`)
        .then((rows) => { if (active) setViewers(rows); }).catch(() => null);
    };
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [viewersOpen, viewingGroup, viewingIdx]);

  useEffect(() => {
    setMediaFailed(false);
    if (!viewingGroup) return;
    const activeStory = viewingGroup.stories[viewingIdx];
    if (!activeStory) return;

    setProgress(0);
    if (!activeStory.viewedByMe && activeStory.userId !== user?.id) {
      api(`/stories/${activeStory.id}/view`, { method: 'POST' }).catch(() => null);
    }
    if (viewersOpen) return;

    const step = 100 / 50; // 5 seconds
    const timer = window.setInterval(() => {
      setProgress((p) => {
        if (p + step >= 100) {
          if (viewingIdx < viewingGroup.stories.length - 1) {
            setViewingIdx((i) => i + 1);
            return 0;
          }
          setViewingGroup(null);
          return 100;
        }
        return p + step;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [viewingGroup, viewingIdx, user?.id, viewersOpen]);

  const handlePublishText = async () => {
    if (!content.trim()) return;
    setSubmitting(true);
    try {
      await api('/stories', {
        method: 'POST',
        body: JSON.stringify({
          type: 'TEXT',
          content: content.trim(),
          backgroundColor: bg,
        }),
      });
      toast({ title: 'Story published (24h)', tone: 'success' });
      setTextCreatorOpen(false);
      setContent('');
      void loadStories();
    } catch (err) {
      toast({ title: 'Could not publish story', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReact = async (storyId: string, emoji: string) => {
    try {
      await api(`/stories/${storyId}/react`, { method: 'POST', body: JSON.stringify({ emoji }) });
      toast({ title: `Reacted ${emoji}`, tone: 'success' });
    } catch {
      // ignore
    }
  };

  const handleStoryReply = async () => {
    if (!currentStory || !replyText.trim()) return;
    try {
      const conv = await api<{ id: string }>('/conversations', {
        method: 'POST',
        body: JSON.stringify({ receiverId: currentStory.userId }),
      });
      await api('/messages', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: conv.id,
          type: 'TEXT',
          content: replyText.trim(),
          metadata: {
            storyId: currentStory.id,
            storyPreview: {
              type: currentStory.type,
              content: currentStory.content || '',
              backgroundColor: currentStory.backgroundColor || null,
            },
          },
        }),
      });
      setReplyText('');
      toast({ title: 'Reply sent!', tone: 'success' });
    } catch {
      toast({ title: 'Could not send reply', tone: 'error' });
    }
  };

  const handleDelete = async (storyId: string) => {
    try {
      await api(`/stories/${storyId}`, { method: 'DELETE' });
      toast({ title: 'Story deleted', tone: 'success' });
      setViewingGroup(null);
      void loadStories();
    } catch {
      // ignore
    }
  };

  const currentStory = viewingGroup?.stories[viewingIdx];

  return (
    <>
      <div className="flex items-center gap-2.5 px-3 py-2.5 border-b border-[var(--border)] overflow-x-auto no-scrollbar">
        <button
          onClick={() => setChooserOpen(true)}
          className="flex flex-col items-center gap-1 shrink-0 group cursor-pointer"
        >
          <div className="relative">
            <Avatar name={user?.displayName ?? 'Me'} src={user?.avatar} size="md" />
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-blue-600 text-white border-2 border-[var(--bg-panel)] flex items-center justify-center group-hover:scale-110 transition">
              <Plus className="w-3 h-3" />
            </span>
          </div>
          <span className="text-[10px] text-[var(--text-secondary)] max-w-[54px] truncate">Add Story</span>
        </button>

        {groups.map((g) => (
          <button
            key={g.user.id}
            onClick={() => {
              setViewingGroup(g);
              setViewingIdx(0);
            }}
            className="flex flex-col items-center gap-1 shrink-0 cursor-pointer"
          >
            <div
              className={`p-[2px] rounded-full ${
                g.hasUnviewed
                  ? 'bg-gradient-to-tr from-blue-500 via-indigo-500 to-fuchsia-500'
                  : 'bg-[var(--border-strong)]'
              }`}
            >
              <div className="p-[2px] rounded-full bg-[var(--bg-panel)]">
                <Avatar name={g.user.displayName} src={g.user.avatar} size="sm" />
              </div>
            </div>
            <span className="text-[10px] text-[var(--text-secondary)] max-w-[56px] truncate">
              {g.user.id === user?.id ? 'You' : g.user.displayName.split(' ')[0]}
            </span>
          </button>
        ))}
      </div>

      {/* Story Type Chooser */}
      <Modal open={chooserOpen} onClose={() => setChooserOpen(false)} title="Create Story" subtitle="Share a moment for 24 hours" maxWidth="max-w-xs">
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] hover:border-blue-500 cursor-pointer transition">
            <ImagePlus className="w-6 h-6 text-blue-400" />
            <span className="text-xs font-medium">Photo / Video</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,video/mp4,video/webm"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) {
                  setChooserOpen(false);
                  setEditorFile(f);
                }
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setChooserOpen(false);
              setTextCreatorOpen(true);
            }}
            className="flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] hover:border-blue-500 cursor-pointer transition"
          >
            <Type className="w-6 h-6 text-fuchsia-400" />
            <span className="text-xs font-medium">Text Status</span>
          </button>
        </div>
      </Modal>

      {/* Instagram-style Photo & Video Editor */}
      <StoryEditorModal
        open={Boolean(editorFile)}
        file={editorFile}
        onClose={() => setEditorFile(null)}
        onPublished={() => void loadStories()}
      />

      {/* Text Story Modal */}
      <Modal open={textCreatorOpen} onClose={() => setTextCreatorOpen(false)} title="Text Story" subtitle="Visible for 24 hours">
        <div className="space-y-4">
          <div style={{ background: bg }} className="h-44 rounded-2xl p-5 flex items-center justify-center text-center">
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              maxLength={300}
              placeholder="Share a thought..."
              className="w-full h-full bg-transparent text-white placeholder:text-white/60 text-center text-lg font-semibold resize-none outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            {BG_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                style={{ background: swatch }}
                onClick={() => setBg(swatch)}
                className={`w-7 h-7 rounded-full cursor-pointer border-2 ${bg === swatch ? 'border-white scale-110' : 'border-transparent'}`}
              />
            ))}
          </div>
          <StoryPrivacySettings />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setTextCreatorOpen(false)}>Cancel</Button>
            <Button onClick={handlePublishText} loading={submitting}>Publish</Button>
          </div>
        </div>
      </Modal>

      {/* Story Viewer */}
      {viewingGroup && currentStory && (
        <div className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-md flex items-center justify-center p-3">
          <div className="relative w-full max-w-[min(90vw,680px)] h-[min(92dvh,900px)] rounded-3xl overflow-hidden bg-slate-950 border border-white/15 flex flex-col">
            <div className="absolute top-3 inset-x-3 z-20 flex gap-1.5">
              {viewingGroup.stories.map((st, idx) => (
                <div key={st.id} className="h-1 flex-1 bg-white/25 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-100"
                    style={{ width: idx < viewingIdx ? '100%' : idx === viewingIdx ? `${progress}%` : '0%' }}
                  />
                </div>
              ))}
            </div>

            <div className="absolute top-7 inset-x-4 z-20 flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5">
                <Avatar name={viewingGroup.user.displayName} src={viewingGroup.user.avatar} size="sm" />
                <div>
                  <p className="text-sm font-semibold">{viewingGroup.user.displayName}</p>
                  <p className="text-[11px] text-white/70">
                    {new Date(currentStory.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {currentStory.userId === user?.id && (
                  <>
                    <button aria-label="Story viewers" onClick={() => {
                      setViewers(null);
                      setViewersOpen(true);
                      api<{ viewer: User; viewedAt: string }[]>(`/stories/${currentStory.id}/views`)
                        .then(setViewers).catch(() => { setViewers([]); toast({ title: 'Could not load viewers', tone: 'error' }); });
                    }} className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/40 text-xs cursor-pointer">
                      <Eye className="w-3.5 h-3.5" /> {currentStory.viewCount ?? 0}
                    </button>
                    <button onClick={() => handleDelete(currentStory.id)} className="p-2 rounded-full bg-black/40 hover:bg-rose-600/80 cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button onClick={() => setViewingGroup(null)} className="p-2 rounded-full bg-black/40 hover:bg-white/20 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              className="flex-1 min-h-0 flex items-center justify-center p-2 text-center overflow-hidden"
              style={currentStory.type === 'TEXT' ? { background: currentStory.backgroundColor || BG_SWATCHES[0] } : undefined}
            >
              {currentStory.type === 'TEXT' ? (
                <p className="text-2xl font-bold text-white leading-snug whitespace-pre-wrap">{currentStory.content}</p>
              ) : mediaFailed ? (
                <div className="space-y-2 text-slate-300 text-sm px-6">
                  <p className="font-semibold">Media unavailable</p>
                  <p className="text-xs text-slate-400">This older story file was stored on temporary disk before persistent DB storage was enabled. Newly published stories stay visible for the full 24 hours.</p>
                </div>
              ) : currentStory.type === 'VIDEO' ? (
                <StoryMedia key={currentStory.id} url={currentStory.mediaUrl} video onError={() => setMediaFailed(true)} />
              ) : (
                <StoryMedia key={currentStory.id} url={currentStory.mediaUrl} onError={() => setMediaFailed(true)} />
              )}
            </div>

            <div className="shrink-0 p-3 bg-gradient-to-t from-black/90 via-black/65 to-transparent space-y-2.5">
              {currentStory.type !== 'TEXT' && currentStory.content && (
                <p className="text-sm text-white text-center">{currentStory.content}</p>
              )}
              {currentStory.userId !== user?.id && (
                <>
                  <div className="flex items-center justify-center gap-2">
                    {QUICK_REACTIONS.map((e) => (
                      <button
                        key={e}
                        onClick={() => handleReact(currentStory.id, e)}
                        className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/25 text-lg transition hover:scale-110 cursor-pointer"
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleStoryReply();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Reply to this story..."
                      className="flex-1 rounded-full bg-white/15 border border-white/20 px-4 py-2 text-xs text-white placeholder:text-white/60 outline-none"
                    />
                    <button type="submit" className="p-2 rounded-full bg-blue-600 hover:bg-blue-500 text-white cursor-pointer">
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </>
              )}
            </div>

            {viewingIdx > 0 && (
              <button onClick={() => setViewingIdx((i) => i - 1)} className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white cursor-pointer">
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {viewingIdx < viewingGroup.stories.length - 1 && (
              <button onClick={() => setViewingIdx((i) => i + 1)} className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white cursor-pointer">
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}
      {viewersOpen && createPortal(
        <div className="fixed inset-0 z-[160] bg-black/65 flex items-center justify-center p-4" onClick={() => setViewersOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label="Story viewers" onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[var(--bg-panel)] border border-[var(--border-strong)] shadow-2xl overflow-hidden">
            <header className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
              <h3 className="font-semibold">Story viewers</h3>
              <button aria-label="Close viewers" onClick={() => setViewersOpen(false)} className="p-2"><X className="w-4 h-4" /></button>
            </header>
        <div className="space-y-3 max-h-[60dvh] overflow-y-auto p-5">
          {viewers === null ? <p>Loading viewers...</p> : viewers.length ? viewers.map(({ viewer, viewedAt }) => (
            <div key={viewer.id} className="flex items-center gap-3">
              <Avatar name={viewer.displayName} src={viewer.avatar} size="sm" />
              <div><p className="font-medium">{viewer.displayName}</p>
                <p className="text-xs text-[var(--text-muted)]">{viewer.username ? `@${viewer.username} · ` : ''}{new Date(viewedAt).toLocaleString()}</p>
              </div>
            </div>
          )) : <p className="text-sm text-[var(--text-muted)]">Nobody has viewed this story yet.</p>}
        </div>
          </section>
        </div>, document.body
      )}
    </>
  );
}

function StoryMedia({ url, video, onError }: { url?: string | null; video?: boolean; onError: () => void }) {
  const [src, setSrc] = useState('');
  const errorRef = useRef(onError);
  errorRef.current = onError;
  useEffect(() => {
    if (!url) { errorRef.current(); return; }
    const controller = new AbortController();
    let objectUrl = '';
    fetch(resolveMediaUrl(url), { credentials: 'include', signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error('Media unavailable'); return r.blob(); })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      }).catch(() => { if (!controller.signal.aborted) errorRef.current(); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url]);
  if (!src) return <span className="text-sm text-white">Loading media...</span>;
  return video
    ? <video src={src} autoPlay playsInline controls onError={onError} className="w-full h-full object-contain rounded-xl" />
    : <img src={src} alt="Story" onError={onError} className="w-full h-full object-contain rounded-xl" />;
}
