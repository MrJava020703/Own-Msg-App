import { useEffect, useState } from 'react';
import { Plus, Eye, Trash2, X, ChevronLeft, ChevronRight, Upload } from 'lucide-react';
import { api, resolveMediaUrl, uploadFileWithProgress } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, Button, Modal } from '../common/UI';
import type { StoryGroup, StoryPrivacy } from '../../types';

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
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [viewingGroup, setViewingGroup] = useState<StoryGroup | null>(null);
  const [viewingIdx, setViewingIdx] = useState(0);
  const [progress, setProgress] = useState(0);

  // Creator state
  const [storyType, setStoryType] = useState<'TEXT' | 'IMAGE' | 'VIDEO'>('TEXT');
  const [content, setContent] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [bg, setBg] = useState(BG_SWATCHES[0]);
  const [privacy, setPrivacy] = useState<StoryPrivacy>('EVERYONE');
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loadStories = async () => {
    try {
      const data = await api<StoryGroup[]>('/stories');
      setGroups(data);
    } catch {
      // Ignore silent failure
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadStories();
    }, 180);
    return () => window.clearTimeout(t);
  }, []);

  // Auto-advance progress bar while viewing a story
  useEffect(() => {
    if (!viewingGroup) return;
    const activeStory = viewingGroup.stories[viewingIdx];
    if (!activeStory) return;

    setProgress(0);
    if (!activeStory.viewedByMe && activeStory.userId !== user?.id) {
      api(`/stories/${activeStory.id}/view`, { method: 'POST' }).catch(() => null);
    }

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
  }, [viewingGroup, viewingIdx, user?.id]);

  const handleUpload = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await uploadFileWithProgress(file, 'stories');
      setMediaUrl(res.url);
      setStoryType(res.category === 'VIDEO' ? 'VIDEO' : 'IMAGE');
    } catch (err) {
      toast({ title: 'Upload failed', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handlePublish = async () => {
    setSubmitting(true);
    try {
      await api('/stories', {
        method: 'POST',
        body: JSON.stringify({
          type: storyType,
          content: content.trim() || undefined,
          mediaUrl: mediaUrl || undefined,
          backgroundColor: bg,
          privacy,
        }),
      });
      toast({ title: 'Story published (expires in 24h)', tone: 'success' });
      setCreatorOpen(false);
      setContent('');
      setMediaUrl('');
      setStoryType('TEXT');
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
      // Ignore
    }
  };

  const handleDelete = async (storyId: string) => {
    try {
      await api(`/stories/${storyId}`, { method: 'DELETE' });
      toast({ title: 'Story deleted', tone: 'success' });
      setViewingGroup(null);
      void loadStories();
    } catch {
      // Ignore
    }
  };

  const currentStory = viewingGroup?.stories[viewingIdx];

  return (
    <>
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-[var(--border)] overflow-x-auto no-scrollbar bg-[var(--bg-elevated)]/60">
        <button
          onClick={() => setCreatorOpen(true)}
          className="flex flex-col items-center gap-1 shrink-0 group cursor-pointer"
        >
          <div className="relative">
            <Avatar name={user?.displayName ?? 'Me'} src={user?.avatar} size="md" />
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-blue-600 text-white border-2 border-[var(--bg-elevated)] flex items-center justify-center group-hover:scale-110 transition">
              <Plus className="w-3 h-3" />
            </span>
          </div>
          <span className="text-[11px] text-[var(--text-secondary)] max-w-[60px] truncate">Add Story</span>
        </button>

        {groups.map((g) => (
          <button
            key={g.user.id}
            onClick={() => {
              setViewingGroup(g);
              setViewingIdx(0);
            }}
            className="flex flex-col items-center gap-1 shrink-0 cursor-pointer group"
          >
            <div
              className={`p-[2px] rounded-full ${
                g.hasUnviewed
                  ? 'bg-gradient-to-tr from-blue-500 via-indigo-500 to-fuchsia-500'
                  : 'bg-[var(--border-strong)]'
              }`}
            >
              <div className="p-[2px] rounded-full bg-[var(--bg-elevated)]">
                <Avatar name={g.user.displayName} src={g.user.avatar} size="sm" />
              </div>
            </div>
            <span className="text-[11px] text-[var(--text-secondary)] max-w-[64px] truncate">
              {g.user.id === user?.id ? 'You' : g.user.displayName.split(' ')[0]}
            </span>
          </button>
        ))}
      </div>

      {/* Create Story Modal */}
      <Modal
        open={creatorOpen}
        onClose={() => setCreatorOpen(false)}
        title="New Story"
        subtitle="Visible for 24 hours with your chosen privacy"
      >
        <div className="space-y-4">
          <div className="flex gap-2">
            {(['TEXT', 'IMAGE', 'VIDEO'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setStoryType(t)}
                className={`flex-1 py-2 rounded-xl text-xs font-medium border cursor-pointer ${
                  storyType === t
                    ? 'bg-[var(--accent-soft)] border-blue-500 text-blue-400'
                    : 'border-[var(--border)] text-[var(--text-secondary)]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {storyType === 'TEXT' ? (
            <>
              <div
                style={{ background: bg }}
                className="h-44 rounded-2xl p-5 flex items-center justify-center text-center shadow-inner"
              >
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  maxLength={300}
                  placeholder="Share a quick thought..."
                  className="w-full h-full bg-transparent text-white placeholder:text-white/60 text-center text-lg font-semibold resize-none outline-none flex items-center"
                />
              </div>
              <div className="flex items-center gap-2">
                {BG_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    style={{ background: swatch }}
                    onClick={() => setBg(swatch)}
                    className={`w-7 h-7 rounded-full cursor-pointer border-2 ${
                      bg === swatch ? 'border-white scale-110' : 'border-transparent'
                    }`}
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              {mediaUrl ? (
                storyType === 'VIDEO' ? (
                  <video src={resolveMediaUrl(mediaUrl)} controls className="w-full max-h-60 rounded-2xl bg-black" />
                ) : (
                  <img src={resolveMediaUrl(mediaUrl)} alt="Story preview" className="w-full max-h-60 object-cover rounded-2xl" />
                )
              ) : (
                <label className="h-40 rounded-2xl border-2 border-dashed border-[var(--border-strong)] flex flex-col items-center justify-center gap-2 text-sm text-[var(--text-secondary)] cursor-pointer hover:border-blue-500 transition">
                  <Upload className="w-6 h-6 text-blue-400" />
                  <span>{uploading ? 'Uploading...' : `Upload ${storyType.toLowerCase()}`}</span>
                  <input
                    type="file"
                    accept={storyType === 'VIDEO' ? 'video/mp4,video/webm' : 'image/png,image/jpeg,image/webp'}
                    className="hidden"
                    onChange={(e) => handleUpload(e.target.files?.[0])}
                  />
                </label>
              )}
              <input
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Add a caption (optional)"
                className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] px-3.5 py-2 text-sm outline-none"
              />
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Who can view this story?</span>
            <select
              value={privacy}
              onChange={(e) => setPrivacy(e.target.value as StoryPrivacy)}
              className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)] outline-none"
            >
              <option value="EVERYONE">Everyone</option>
              <option value="CONTACTS">My contacts only</option>
              <option value="SELECTED">Selected users</option>
              <option value="EXCLUDE">Hide from selected users</option>
            </select>
          </label>

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCreatorOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handlePublish} loading={submitting} disabled={uploading}>
              Publish Story
            </Button>
          </div>
        </div>
      </Modal>

      {/* Story Viewer */}
      {viewingGroup && currentStory && (
        <div className="fixed inset-0 z-[90] bg-black/92 backdrop-blur-md flex items-center justify-center p-4">
          <div className="relative w-full max-w-md h-[min(82vh,700px)] rounded-3xl overflow-hidden bg-slate-950 border border-white/15 flex flex-col">
            {/* Progress bars */}
            <div className="absolute top-3 inset-x-3 z-20 flex gap-1.5">
              {viewingGroup.stories.map((st, idx) => (
                <div key={st.id} className="h-1 flex-1 bg-white/25 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-100"
                    style={{
                      width: idx < viewingIdx ? '100%' : idx === viewingIdx ? `${progress}%` : '0%',
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Header */}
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
                    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/40 text-xs">
                      <Eye className="w-3.5 h-3.5" /> {currentStory.viewCount ?? 0}
                    </span>
                    <button
                      onClick={() => handleDelete(currentStory.id)}
                      className="p-2 rounded-full bg-black/40 hover:bg-rose-600/80 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  onClick={() => setViewingGroup(null)}
                  className="p-2 rounded-full bg-black/40 hover:bg-white/20 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Story Body */}
            <div
              className="flex-1 flex items-center justify-center p-6 text-center"
              style={currentStory.type === 'TEXT' ? { background: currentStory.backgroundColor || BG_SWATCHES[0] } : undefined}
            >
              {currentStory.type === 'TEXT' ? (
                <p className="text-2xl font-bold text-white leading-snug whitespace-pre-wrap">{currentStory.content}</p>
              ) : currentStory.type === 'VIDEO' ? (
                <video src={resolveMediaUrl(currentStory.mediaUrl)} autoPlay playsInline controls className="max-h-full max-w-full rounded-xl" />
              ) : (
                <img src={resolveMediaUrl(currentStory.mediaUrl)} alt="Story" className="max-h-full max-w-full object-contain rounded-xl" />
              )}
            </div>

            {/* Caption & Reactions */}
            <div className="p-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent space-y-2.5">
              {currentStory.type !== 'TEXT' && currentStory.content && (
                <p className="text-sm text-white text-center">{currentStory.content}</p>
              )}
              {currentStory.userId !== user?.id && (
                <div className="flex items-center justify-center gap-2">
                  {QUICK_REACTIONS.map((e) => (
                    <button
                      key={e}
                      onClick={() => handleReact(currentStory.id, e)}
                      className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/25 text-lg transition hover:scale-110 cursor-pointer"
                    >
                      {e}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Prev / Next tap zones */}
            {viewingIdx > 0 && (
              <button
                onClick={() => setViewingIdx((i) => i - 1)}
                className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white hover:bg-black/70 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {viewingIdx < viewingGroup.stories.length - 1 && (
              <button
                onClick={() => setViewingIdx((i) => i + 1)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/40 text-white hover:bg-black/70 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
