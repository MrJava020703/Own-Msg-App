import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Globe2,
  Link2,
  Lock,
  Plus,
  Search,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, Button, Input, Modal } from '../common/UI';
import type { CommunityDetail, CommunitySummary } from '../../types';

const CATEGORIES = ['General', 'Tech', 'Design', 'Gaming', 'Education', 'Music', 'Sports', 'Friends'];

export function CommunitiesPanel({
  onOpenConversationId,
}: {
  onOpenConversationId: (conversationId: string) => void;
}) {
  const user = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);
  const [communities, setCommunities] = useState<CommunitySummary[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<CommunityDetail | null>(null);

  // Create form
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [category, setCategory] = useState('General');
  const [isPublic, setIsPublic] = useState(true);
  const [requireApproval, setRequireApproval] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');

  const load = async (search = q) => {
    setLoading(true);
    try {
      const data = await api<CommunitySummary[]>(`/communities${search.trim() ? `?q=${encodeURIComponent(search.trim())}` : ''}`);
      setCommunities(data);
    } catch {
      setCommunities([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => void load(q), 200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const openDetail = async (id: string) => {
    try {
      const detail = await api<CommunityDetail>(`/communities/${id}`);
      setSelected(detail);
    } catch (err) {
      toast({ title: 'Could not open community', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const createCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const created = await api<CommunityDetail>('/communities', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), description: desc.trim(), category, isPublic, requireApproval }),
      });
      toast({ title: `Community "${created.name}" created!`, tone: 'success' });
      setCreateOpen(false);
      setName('');
      setDesc('');
      setSelected(created);
      void load('');
    } catch (err) {
      toast({ title: 'Failed to create community', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const joinCommunity = async (id: string) => {
    try {
      const res = await api<{ status: string }>(`/communities/${id}/join`, { method: 'POST' });
      toast({
        title: res.status === 'PENDING' ? 'Join request sent' : 'Joined community!',
        tone: res.status === 'PENDING' ? 'info' : 'success',
      });
      void load();
      void openDetail(id);
    } catch (err) {
      toast({ title: 'Could not join', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const leaveCommunity = async (id: string) => {
    try {
      await api(`/communities/${id}/leave`, { method: 'POST' });
      toast({ title: 'Left community', tone: 'info' });
      setSelected(null);
      void load();
    } catch (err) {
      toast({ title: 'Could not leave', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const deleteCommunity = async (id: string) => {
    if (!window.confirm('Delete this community? Linked groups remain intact.')) return;
    await api(`/communities/${id}`, { method: 'DELETE' });
    toast({ title: 'Community deleted', tone: 'info' });
    setSelected(null);
    void load();
  };

  const addGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !newGroupName.trim()) return;
    try {
      await api(`/communities/${selected.id}/groups`, {
        method: 'POST',
        body: JSON.stringify({ name: newGroupName.trim(), isPublic: selected.isPublic }),
      });
      setNewGroupName('');
      toast({ title: 'Group added to community!', tone: 'success' });
      void openDetail(selected.id);
    } catch (err) {
      toast({ title: 'Could not add group', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const createInvite = async () => {
    if (!selected) return;
    const inv = await api<{ url: string }>(`/communities/${selected.id}/invitations`, { method: 'POST', body: '{}' });
    navigator.clipboard?.writeText(inv.url).catch(() => null);
    toast({ title: 'Invite link copied!', description: inv.url, tone: 'success' });
    void openDetail(selected.id);
  };

  const manageMember = async (uid: string, action: 'promote' | 'demote' | 'remove' | 'approve' | 'reject') => {
    if (!selected) return;
    const updated = await api<CommunityDetail>(`/communities/${selected.id}/members/${uid}`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setSelected(updated);
  };

  return (
    <div className="space-y-2 px-1 py-1">
      <div className="flex items-center gap-1.5 px-1">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find communities..."
            className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] pl-8 pr-2.5 py-1.5 text-xs outline-none"
          />
        </div>
        <button
          onClick={() => setCreateOpen(true)}
          className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" /> New
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-[var(--text-muted)] text-center py-6">Loading communities...</p>
      ) : communities.length === 0 ? (
        <div className="text-center py-8 px-4 space-y-2">
          <Globe2 className="w-8 h-8 text-blue-400 mx-auto opacity-80" />
          <p className="text-xs text-[var(--text-secondary)] font-medium">No communities yet</p>
          <p className="text-[11px] text-[var(--text-muted)]">Create a community to organize related groups together.</p>
        </div>
      ) : (
        communities.map((c) => (
          <button
            key={c.id}
            onClick={() => openDetail(c.id)}
            className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[var(--bg-hover)] text-left cursor-pointer transition"
          >
            <Avatar name={c.name} src={c.avatar} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-semibold truncate">{c.name}</p>
                {c.isPublic ? <Globe2 className="w-3 h-3 text-emerald-400 shrink-0" /> : <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
              </div>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {c.category} · {c.memberCount} members · {c.groupCount} groups
              </p>
            </div>
            {c.myStatus === 'ACTIVE' && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 shrink-0">Joined</span>
            )}
          </button>
        ))
      )}

      {/* Create Community Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Community" subtitle="Bring multiple related groups under one roof">
        <form onSubmit={createCommunity} className="space-y-3.5">
          <Input label="Community Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Open Source Builders" required />
          <Input label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What brings this community together?" />
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Category</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)] outline-none"
            >
              {CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="accent-blue-600" />
              Public community
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={requireApproval} onChange={(e) => setRequireApproval(e.target.checked)} className="accent-blue-600" />
              Require admin approval
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit">Create Community</Button>
          </div>
        </form>
      </Modal>

      {/* Community Detail Modal */}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.name || ''} subtitle={selected?.category} maxWidth="max-w-xl">
        {selected && (() => {
          const isAdmin = selected.myRole === 'OWNER' || selected.myRole === 'ADMIN';
          return (
            <div className="space-y-5">
              <div className="flex items-start gap-3.5">
                <Avatar name={selected.name} src={selected.avatar} size="lg" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-[var(--text-secondary)]">{selected.description || 'No description yet.'}</p>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    {selected.members.filter((m) => m.status === 'ACTIVE').length} members · {selected.groups.length} groups · {selected.isPublic ? 'Public' : 'Private'}
                  </p>
                </div>
                {selected.myStatus !== 'ACTIVE' ? (
                  <Button size="sm" onClick={() => joinCommunity(selected.id)}>
                    {selected.myStatus === 'PENDING' ? 'Pending' : 'Join'}
                  </Button>
                ) : selected.myRole !== 'OWNER' ? (
                  <Button size="sm" variant="secondary" onClick={() => leaveCommunity(selected.id)}>Leave</Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => deleteCommunity(selected.id)} className="text-rose-400">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </div>

              {/* Linked Groups */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" /> Groups in this Community
                </h4>
                {isAdmin && (
                  <form onSubmit={addGroup} className="flex gap-2">
                    <input
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="New group name (e.g. Announcements)"
                      className="flex-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] px-3 py-1.5 text-xs outline-none"
                    />
                    <Button size="sm" type="submit">Add Group</Button>
                  </form>
                )}
                {selected.groups.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No groups added yet.</p>
                ) : (
                  selected.groups.map((g) => (
                    <div key={g.id} className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border)]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar name={g.name} src={g.avatar} size="xs" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{g.name}</p>
                          <p className="text-[10px] text-[var(--text-muted)]">{g._count?.members ?? 0} members</p>
                        </div>
                      </div>
                      {g.conversation?.id && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            onOpenConversationId(g.conversation!.id);
                            setSelected(null);
                          }}
                        >
                          Open
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Invitations */}
              {isAdmin && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Invite Links</h4>
                    <button onClick={createInvite} className="text-xs text-blue-400 hover:underline flex items-center gap-1 cursor-pointer">
                      <Link2 className="w-3.5 h-3.5" /> Generate
                    </button>
                  </div>
                  {selected.invitations.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] text-[11px]">
                      <span className="font-mono truncate">{inv.url}</span>
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(inv.url);
                          toast({ title: 'Copied!', tone: 'success' });
                        }}
                        className="text-blue-400 hover:underline flex items-center gap-0.5 shrink-0 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Copy
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Members */}
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Members</h4>
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {selected.members.map((m) => (
                    <div key={m.id} className="flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-[var(--bg-hover)]">
                      <Avatar name={m.user.displayName} src={m.user.avatar} size="xs" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium truncate flex items-center gap-1">
                          {m.user.displayName}
                          {(m.role === 'OWNER' || m.role === 'ADMIN') && <Shield className="w-3 h-3 text-blue-400" />}
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)] capitalize">
                          {m.status === 'PENDING' ? 'Pending approval' : m.role.toLowerCase()}
                        </p>
                      </div>
                      {isAdmin && m.status === 'PENDING' && (
                        <div className="flex gap-1">
                          <button onClick={() => manageMember(m.userId, 'approve')} className="p-1 rounded bg-emerald-500/20 text-emerald-400 cursor-pointer"><Check className="w-3 h-3" /></button>
                          <button onClick={() => manageMember(m.userId, 'reject')} className="p-1 rounded bg-rose-500/20 text-rose-400 cursor-pointer"><X className="w-3 h-3" /></button>
                        </div>
                      )}
                      {isAdmin && m.status === 'ACTIVE' && m.role !== 'OWNER' && m.userId !== user?.id && (
                        <div className="flex gap-2 text-[10px]">
                          <button onClick={() => manageMember(m.userId, m.role === 'ADMIN' ? 'demote' : 'promote')} className="text-blue-400 hover:underline cursor-pointer">
                            {m.role === 'ADMIN' ? 'Demote' : 'Admin'}
                          </button>
                          <button onClick={() => manageMember(m.userId, 'remove')} className="text-rose-400 hover:underline cursor-pointer">Remove</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
