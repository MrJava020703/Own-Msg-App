import React, { useEffect, useRef, useState } from 'react';
import {
  Music2,
  Pause,
  Play,
  Plus,
  Repeat,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { api, resolveMediaUrl, uploadFileWithProgress } from '../../services/api';
import { socket } from '../../services/socket';
import { useAppStore } from '../../store/useAppStore';
import { Button, Input, formatDuration } from '../common/UI';
import type { Playlist, Track } from '../../types';

export function MusicPlayer() {
  const {
    currentTrack,
    isPlaying,
    togglePlay,
    setIsPlaying,
    nextTrack,
    prevTrack,
    playTrack,
    musicDrawerOpen,
    setMusicDrawerOpen,
    activeConversationId,
    toast,
  } = useAppStore();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [repeat, setRepeat] = useState(false);
  const [shuffle, setShuffle] = useState(false);

  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [trackTitle, setTrackTitle] = useState('');
  const [trackArtist, setTrackArtist] = useState('');
  const [trackUrl, setTrackUrl] = useState('');
  const [uploading, setUploading] = useState(false);

  const loadPlaylists = async () => {
    try {
      const data = await api<Playlist[]>('/music/playlists');
      setPlaylists(data);
      if (!selectedPlaylistId && data.length > 0) setSelectedPlaylistId(data[0].id);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (musicDrawerOpen) void loadPlaylists();
  }, [musicDrawerOpen]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a || !currentTrack) return;
    a.volume = volume;
    if (isPlaying) a.play().catch(() => setIsPlaying(false));
    else a.pause();
  }, [currentTrack, isPlaying, volume, setIsPlaying]);

  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) ?? playlists[0] ?? null;

  const createPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    const p = await api<Playlist>('/music/playlists', {
      method: 'POST',
      body: JSON.stringify({ name: newPlaylistName.trim() }),
    });
    setNewPlaylistName('');
    setPlaylists((prev) => [p, ...prev]);
    setSelectedPlaylistId(p.id);
    toast({ title: `Playlist "${p.name}" created`, tone: 'success' });
  };

  const addTrack = async (url: string, title: string, artist: string, source: 'UPLOAD' | 'LINK') => {
    if (!activePlaylist) {
      toast({ title: 'Create a playlist first', tone: 'warning' });
      return;
    }
    const track = await api<Track>(`/music/playlists/${activePlaylist.id}/tracks`, {
      method: 'POST',
      body: JSON.stringify({ title: title || 'Untitled Track', artist: artist || 'Unknown Artist', url, source }),
    });
    setPlaylists((prev) =>
      prev.map((p) => (p.id === activePlaylist.id ? { ...p, tracks: [...p.tracks, track] } : p))
    );
    setTrackTitle('');
    setTrackArtist('');
    setTrackUrl('');
    toast({ title: 'Track added to playlist', tone: 'success' });
  };

  const handleUploadAudio = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await uploadFileWithProgress(file, 'music');
      await addTrack(res.url, file.name.replace(/\.[^/.]+$/, ''), trackArtist || 'Uploaded Audio', 'UPLOAD');
    } catch (err) {
      toast({ title: 'Upload failed', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const shareToActiveChat = (t: Track) => {
    if (!activeConversationId) {
      toast({ title: 'Open a chat first to share a track', tone: 'warning' });
      return;
    }
    socket.emit(
      'message:send',
      {
        conversationId: activeConversationId,
        type: 'MUSIC',
        content: t.title,
        metadata: { title: t.title, artist: t.artist, url: t.url, coverUrl: t.coverUrl },
      },
      (res: { success: boolean }) => {
        if (res.success) toast({ title: `Shared "${t.title}"`, tone: 'success' });
      }
    );
    void api('/music/share', {
      method: 'POST',
      body: JSON.stringify({ conversationId: activeConversationId, title: t.title, artist: t.artist, url: t.url, source: t.source }),
    }).catch(() => null);
  };

  const deleteTrack = async (trackId: string) => {
    await api(`/music/tracks/${trackId}`, { method: 'DELETE' });
    setPlaylists((prev) => prev.map((p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== trackId) })));
  };

  return (
    <>
      <audio
        ref={audioRef}
        src={currentTrack ? resolveMediaUrl(currentTrack.url) : undefined}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => {
          if (repeat && audioRef.current) {
            audioRef.current.currentTime = 0;
            void audioRef.current.play();
          } else {
            nextTrack();
          }
        }}
      />

      {/* Persistent Mini Dock */}
      {currentTrack && !musicDrawerOpen && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(560px,calc(100vw-2rem))] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)]/95 backdrop-blur-xl shadow-2xl px-4 py-2.5 flex items-center gap-3">
          <button
            onClick={() => setMusicDrawerOpen(true)}
            className="w-9 h-9 rounded-xl bg-gradient-to-br from-fuchsia-500 to-indigo-600 text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Music2 className="w-4 h-4" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold truncate">{currentTrack.title}</p>
            <p className="text-[11px] text-[var(--text-muted)] truncate">{currentTrack.artist}</p>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={prevTrack} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"><SkipBack className="w-4 h-4" /></button>
            <button onClick={togglePlay} className="w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center cursor-pointer">
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button onClick={nextTrack} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"><SkipForward className="w-4 h-4" /></button>
            <button onClick={() => setMusicDrawerOpen(true)} className="text-[11px] text-blue-400 px-2 hover:underline cursor-pointer">Queue</button>
          </div>
        </div>
      )}

      {/* Full Music Drawer */}
      {musicDrawerOpen && (
        <div className="fixed inset-0 z-[80] flex justify-end">
          <div onClick={() => setMusicDrawerOpen(false)} className="absolute inset-0 bg-black/55 backdrop-blur-sm" />
          <div className="relative z-10 w-full max-w-md h-full bg-[var(--bg-panel)] border-l border-[var(--border-strong)] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
              <div className="flex items-center gap-2">
                <Music2 className="w-5 h-5 text-fuchsia-400" />
                <h3 className="font-semibold">Music & Playlists</h3>
              </div>
              <button onClick={() => setMusicDrawerOpen(false)} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Now Playing */}
            <div className="p-5 border-b border-[var(--border)] bg-[var(--bg-elevated)]/60 space-y-3">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-fuchsia-500 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-lg">
                  <Music2 className="w-7 h-7" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm truncate">{currentTrack?.title || 'Nothing playing'}</p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {currentTrack?.artist || 'Upload audio files you own or add a direct audio URL'}
                  </p>
                </div>
                {currentTrack && (
                  <button
                    onClick={() => shareToActiveChat(currentTrack)}
                    title="Share to active chat"
                    className="p-2 rounded-xl hover:bg-[var(--bg-hover)] text-blue-400 cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={0.5}
                  value={time}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setTime(v);
                    if (audioRef.current) audioRef.current.currentTime = v;
                  }}
                  className="w-full accent-blue-500"
                />
                <div className="flex justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                  <span>{formatDuration(time)}</span>
                  <span>{formatDuration(duration)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <button onClick={() => setShuffle((v) => !v)} className={`p-2 rounded-lg cursor-pointer ${shuffle ? 'text-blue-400' : 'text-[var(--text-muted)]'}`}>
                    <Shuffle className="w-4 h-4" />
                  </button>
                  <button onClick={prevTrack} className="p-2 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"><SkipBack className="w-4 h-4" /></button>
                  <button onClick={togglePlay} className="w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center cursor-pointer">
                    {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
                  </button>
                  <button onClick={nextTrack} className="p-2 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"><SkipForward className="w-4 h-4" /></button>
                  <button onClick={() => setRepeat((v) => !v)} className={`p-2 rounded-lg cursor-pointer ${repeat ? 'text-blue-400' : 'text-[var(--text-muted)]'}`}>
                    <Repeat className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5 w-24">
                  <Volume2 className="w-4 h-4 text-[var(--text-muted)]" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(e) => setVolume(Number(e.target.value))}
                    className="w-full accent-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* Playlists */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <form onSubmit={createPlaylist} className="flex gap-2">
                <Input
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="New playlist name..."
                />
                <Button type="submit" size="sm" className="shrink-0">
                  <Plus className="w-4 h-4" />
                </Button>
              </form>

              {playlists.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                  {playlists.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setSelectedPlaylistId(p.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer ${
                        activePlaylist?.id === p.id ? 'bg-[var(--accent-soft)] text-blue-400' : 'bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {p.name} ({p.tracks.length})
                    </button>
                  ))}
                </div>
              )}

              {activePlaylist && (
                <div className="space-y-3">
                  <div className="p-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] space-y-2">
                    <p className="text-xs font-semibold">Add user-owned audio or direct link</p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={trackTitle}
                        onChange={(e) => setTrackTitle(e.target.value)}
                        placeholder="Track title"
                        className="rounded-lg bg-[var(--bg-input)] border border-[var(--border)] px-2.5 py-1.5 text-xs outline-none"
                      />
                      <input
                        value={trackArtist}
                        onChange={(e) => setTrackArtist(e.target.value)}
                        placeholder="Artist"
                        className="rounded-lg bg-[var(--bg-input)] border border-[var(--border)] px-2.5 py-1.5 text-xs outline-none"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        value={trackUrl}
                        onChange={(e) => setTrackUrl(e.target.value)}
                        placeholder="https://example.com/audio.mp3"
                        className="flex-1 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] px-2.5 py-1.5 text-xs outline-none"
                      />
                      <Button
                        size="sm"
                        type="button"
                        onClick={() => trackUrl.trim() && addTrack(trackUrl.trim(), trackTitle, trackArtist, 'LINK')}
                      >
                        Add
                      </Button>
                    </div>
                    <label className="flex items-center justify-center gap-1.5 py-2 rounded-xl border border-dashed border-[var(--border-strong)] text-xs text-blue-400 hover:bg-[var(--bg-hover)] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {uploading ? 'Uploading...' : 'Upload MP3 / WAV / OGG / M4A'}
                      <input
                        type="file"
                        accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac"
                        className="hidden"
                        onChange={(e) => handleUploadAudio(e.target.files?.[0])}
                      />
                    </label>
                  </div>

                  <div className="space-y-1">
                    {activePlaylist.tracks.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)] text-center py-6">No tracks in this playlist yet.</p>
                    ) : (
                      activePlaylist.tracks.map((t) => (
                        <div
                          key={t.id}
                          className={`flex items-center gap-2.5 p-2 rounded-xl hover:bg-[var(--bg-hover)] ${
                            currentTrack?.id === t.id ? 'bg-[var(--accent-soft)]' : ''
                          }`}
                        >
                          <button
                            onClick={() => playTrack(t, activePlaylist.tracks)}
                            className="w-8 h-8 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 ml-0.5" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium truncate">{t.title}</p>
                            <p className="text-[11px] text-[var(--text-muted)] truncate">{t.artist}</p>
                          </div>
                          <button onClick={() => shareToActiveChat(t)} title="Share to chat" className="p-1.5 text-[var(--text-muted)] hover:text-blue-400 cursor-pointer">
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => deleteTrack(t.id)} title="Remove" className="p-1.5 text-[var(--text-muted)] hover:text-rose-400 cursor-pointer">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
