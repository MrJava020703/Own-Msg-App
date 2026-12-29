import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Ban,
  Check,
  Copy,
  FileText,
  Flag,
  Link2,
  Lock,
  LogOut,
  Pin,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Shield,
  Trash2,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, resolveMediaUrl } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, Button, formatBytes, formatDuration } from '../common/UI';
import { ProfilePhoto } from '../common/ProfilePhoto';
import type { CallRecord, Conversation, GroupDetail, Message, User } from '../../types';

export function RightPanel({
  conversation,
  onClose,
  onConversationUpdated,
  onLockRequested,
  onLeftOrCleared,
}: {
  conversation: Conversation;
  onClose: () => void;
  onConversationUpdated: () => void;
  onLockRequested: () => void;
  onLeftOrCleared: () => void;
}) {
  const user = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);

  const [tab, setTab] = useState<'info' | 'media' | 'files' | 'calls'>('info');
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [media, setMedia] = useState<Message[]>([]);
  const [files, setFiles] = useState<Message[]>([]);
  const [convCalls, setConvCalls] = useState<CallRecord[]>([]);
  const [addQuery, setAddQuery] = useState('');
  const [addResults, setAddResults] = useState<User[]>([]);
  const [showAdd, setShowAdd] = useState(false);

  const peer = conversation.type === 'PRIVATE' ? conversation.participants.find((p) => p.userId !== user?.id)?.user : undefined;
  const isGroup = conversation.type === 'GROUP';

  useEffect(() => {
    if (isGroup && conversation.groupId) {
      api<GroupDetail>(`/groups/${conversation.groupId}`).then(setGroup).catch(() => setGroup(null));
    } else {
      setGroup(null);
    }
    if (tab === 'media') {
      api<Message[]>(`/conversations/${conversation.id}/media?kind=media`).then(setMedia).catch(() => setMedia([]));
    }
    if (tab === 'files') {
      api<Message[]>(`/conversations/${conversation.id}/media?kind=files`).then(setFiles).catch(() => setFiles([]));
    }
    if (tab === 'calls') {
      api<CallRecord[]>(`/calls?conversationId=${encodeURIComponent(conversation.id)}`)
        .then(setConvCalls)
        .catch(() => setConvCalls([]));
    }
  }, [conversation.id, conversation.groupId, isGroup, tab]);

  useEffect(() => {
    if (!showAdd || !addQuery.trim()) {
      setAddResults([]);
      return;
    }
    const t = window.setTimeout(() => {
      api<User[]>(`/users/search?q=${encodeURIComponent(addQuery)}`).then(setAddResults).catch(() => setAddResults([]));
    }, 220);
    return () => window.clearTimeout(t);
  }, [showAdd, addQuery]);

  const isAdmin = group?.myRole === 'OWNER' || group?.myRole === 'ADMIN';

  const togglePref = async (key: 'isArchived' | 'isMuted' | 'isPinned') => {
    try {
      await api(`/conversations/${conversation.id}/preferences`, {
        method: 'PATCH',
        body: JSON.stringify({ [key]: !conversation[key] }),
      });
      toast({ title: 'Updated conversation preference', tone: 'success' });
      onConversationUpdated();
    } catch (err) {
      toast({ title: 'Update failed', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const handleLockToggle = async () => {
    if (conversation.isLocked) {
      await api(`/conversations/${conversation.id}/lock`, { method: 'DELETE' });
      toast({ title: 'Chat removed from Locked Chats', tone: 'success' });
      onConversationUpdated();
    } else {
      if (!user?.hasChatLockPin) {
        onLockRequested();
        return;
      }
      await api(`/conversations/${conversation.id}/lock`, { method: 'POST' });
      toast({ title: 'Chat locked & hidden', tone: 'success' });
      onConversationUpdated();
      onLeftOrCleared();
    }
  };

  const createInvite = async () => {
    if (!group) return;
    const inv = await api<any>(`/groups/${group.id}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ expiresInHours: 168 }),
    });
    navigator.clipboard?.writeText(inv.url).catch(() => null);
    toast({ title: 'Invite link created & copied!', description: inv.url, tone: 'success' });
    const refreshed = await api<GroupDetail>(`/groups/${group.id}`);
    setGroup(refreshed);
  };

  const revokeInvite = async (invitationId: string) => {
    if (!group) return;
    await api(`/groups/${group.id}/invitations/${invitationId}`, { method: 'DELETE' });
    toast({ title: 'Invite revoked', tone: 'info' });
    setGroup(await api<GroupDetail>(`/groups/${group.id}`));
  };

  const addMember = async (uid: string) => {
    if (!group) return;
    await api(`/groups/${group.id}/members`, { method: 'POST', body: JSON.stringify({ userIds: [uid] }) });
    toast({ title: 'Member added', tone: 'success' });
    setShowAdd(false);
    setAddQuery('');
    setGroup(await api<GroupDetail>(`/groups/${group.id}`));
  };

  const removeMember = async (uid: string) => {
    if (!group) return;
    await api(`/groups/${group.id}/members/${uid}`, { method: 'DELETE' });
    if (uid === user?.id) {
      toast({ title: 'You left the group', tone: 'info' });
      onLeftOrCleared();
      onConversationUpdated();
    } else {
      setGroup(await api<GroupDetail>(`/groups/${group.id}`));
    }
  };

  const promoteMember = async (uid: string, role: 'ADMIN' | 'MEMBER') => {
    if (!group) return;
    await api(`/groups/${group.id}/members/${uid}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
    setGroup(await api<GroupDetail>(`/groups/${group.id}`));
  };

  const approveMember = async (uid: string, approve: boolean) => {
    if (!group) return;
    await api(`/groups/${group.id}/members/${uid}/approve`, { method: 'POST', body: JSON.stringify({ approve }) });
    setGroup(await api<GroupDetail>(`/groups/${group.id}`));
  };

  const handleBlock = async () => {
    if (!peer) return;
    await api('/blocked', { method: 'POST', body: JSON.stringify({ userId: peer.id }) });
    toast({ title: `Blocked ${peer.displayName}`, tone: 'info' });
    onConversationUpdated();
    onClose();
  };

  const handleReport = async () => {
    await api('/reports', {
      method: 'POST',
      body: JSON.stringify({
        ...(isGroup ? { targetGroupId: conversation.groupId } : { targetUserId: peer?.id }),
        reason: 'Inappropriate behavior',
      }),
    });
    toast({ title: 'Report submitted', description: 'Thank you for keeping Relay safe.', tone: 'success' });
  };

  const handleClear = async () => {
    await api(`/conversations/${conversation.id}`, { method: 'DELETE' });
    toast({ title: 'Conversation history cleared', tone: 'info' });
    onLeftOrCleared();
  };

  return (
    <aside className="w-full lg:w-80 shrink-0 h-full border-l border-[var(--border)] bg-[var(--bg-panel)] flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border)]">
        <div className="flex items-center gap-2">
          <button onClick={onClose} className="lg:hidden p-1.5 -ml-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer" aria-label="Back">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h3 className="text-sm font-semibold">{isGroup ? 'Group Details' : 'Contact Info'}</h3>
        </div>
        <button onClick={onClose} className="hidden lg:inline-flex p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Profile Header */}
        <div className="p-5 text-center border-b border-[var(--border)]">
          <ProfilePhoto
            name={isGroup ? group?.name || 'Group' : peer?.displayName || 'User'}
            src={isGroup ? group?.avatar : peer?.avatar}
            size="xl"
            className="mx-auto"
          />
          <h4 className="font-bold text-base mt-3">{isGroup ? group?.name : peer?.displayName}</h4>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {isGroup
              ? `${group?.members.filter((m) => m.status === 'ACTIVE').length ?? 0} members · ${group?.isPublic ? 'Public' : 'Private'}`
              : peer?.username
              ? `@${peer.username}`
              : peer?.status}
          </p>
          {(isGroup ? group?.description : peer?.bio) && (
            <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">
              {isGroup ? group?.description : peer?.bio}
            </p>
          )}
        </div>

        {/* Sub-tabs */}
        <div className="flex border-b border-[var(--border)] px-3 pt-2">
          {(['info', 'media', 'files', 'calls'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 pb-2.5 text-xs font-medium capitalize border-b-2 cursor-pointer ${
                tab === t ? 'border-blue-500 text-blue-400' : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === 'info' && (
          <div className="p-4 space-y-5">
            {/* Quick Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => togglePref('isMuted')}
                className="flex items-center justify-center gap-1.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs cursor-pointer"
              >
                {conversation.isMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                {conversation.isMuted ? 'Unmute' : 'Mute'}
              </button>
              <button
                onClick={() => togglePref('isPinned')}
                className="flex items-center justify-center gap-1.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs cursor-pointer"
              >
                <Pin className="w-3.5 h-3.5" /> {conversation.isPinned ? 'Unpin' : 'Pin'}
              </button>
              <button
                onClick={() => togglePref('isArchived')}
                className="flex items-center justify-center gap-1.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" /> {conversation.isArchived ? 'Unarchive' : 'Archive'}
              </button>
              <button
                onClick={handleLockToggle}
                className="flex items-center justify-center gap-1.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" /> {conversation.isLocked ? 'Unlock' : 'Lock Chat'}
              </button>
            </div>

            {/* Group Controls */}
            {isGroup && group && (
              <>
                {isAdmin && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Invite Links
                      </span>
                      <button onClick={createInvite} className="text-xs text-blue-400 hover:underline flex items-center gap-1 cursor-pointer">
                        <Link2 className="w-3.5 h-3.5" /> Generate
                      </button>
                    </div>
                    {group.invitations.length === 0 ? (
                      <p className="text-xs text-[var(--text-muted)]">No active invite links yet.</p>
                    ) : (
                      group.invitations.map((inv) => (
                        <div key={inv.id} className="p-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] space-y-1.5">
                          <p className="text-[11px] font-mono truncate text-[var(--text-secondary)]">{inv.url}</p>
                          <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                            <span>Uses: {inv.useCount}{inv.maxUses ? `/${inv.maxUses}` : ''}</span>
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => {
                                  navigator.clipboard?.writeText(inv.url);
                                  toast({ title: 'Invite link copied!', tone: 'success' });
                                }}
                                className="text-blue-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                              >
                                <Copy className="w-3 h-3" /> Copy
                              </button>
                              <button onClick={() => revokeInvite(inv.id)} className="text-rose-400 hover:underline cursor-pointer">
                                Revoke
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Members ({group.members.filter((m) => m.status === 'ACTIVE').length})
                    </span>
                    {isAdmin && (
                      <button onClick={() => setShowAdd((v) => !v)} className="text-xs text-blue-400 hover:underline flex items-center gap-1 cursor-pointer">
                        <UserPlus className="w-3.5 h-3.5" /> Add
                      </button>
                    )}
                  </div>

                  {showAdd && (
                    <div className="space-y-1.5 p-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
                      <input
                        value={addQuery}
                        onChange={(e) => setAddQuery(e.target.value)}
                        placeholder="Search user to add..."
                        className="w-full bg-transparent text-xs outline-none px-1 py-1"
                      />
                      {addResults.map((u) => (
                        <button
                          key={u.id}
                          onClick={() => addMember(u.id)}
                          className="w-full flex items-center justify-between p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-xs cursor-pointer"
                        >
                          <span className="truncate">{u.displayName}</span>
                          <span className="text-blue-400">+ Add</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {group.members.map((m) => (
                    <div key={m.id} className="flex items-center gap-2.5 py-1.5">
                      <Avatar name={m.user.displayName} src={m.user.avatar} size="xs" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium truncate flex items-center gap-1">
                          {m.user.displayName}
                          {(m.role === 'OWNER' || m.role === 'ADMIN') && (
                            <Shield className="w-3 h-3 text-blue-400" />
                          )}
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)] capitalize">
                          {m.status === 'PENDING' ? 'Pending approval' : m.role.toLowerCase()}
                        </p>
                      </div>
                      {isAdmin && m.status === 'PENDING' && (
                        <div className="flex gap-1">
                          <button onClick={() => approveMember(m.userId, true)} className="p-1 rounded bg-emerald-500/20 text-emerald-400 cursor-pointer">
                            <Check className="w-3 h-3" />
                          </button>
                          <button onClick={() => approveMember(m.userId, false)} className="p-1 rounded bg-rose-500/20 text-rose-400 cursor-pointer">
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      {isAdmin && m.status === 'ACTIVE' && m.role !== 'OWNER' && m.userId !== user?.id && (
                        <div className="flex gap-1">
                          <button
                            onClick={() => promoteMember(m.userId, m.role === 'ADMIN' ? 'MEMBER' : 'ADMIN')}
                            className="text-[10px] text-blue-400 hover:underline cursor-pointer"
                          >
                            {m.role === 'ADMIN' ? 'Demote' : 'Admin'}
                          </button>
                          <button onClick={() => removeMember(m.userId)} className="text-[10px] text-rose-400 hover:underline cursor-pointer">
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <Button variant="secondary" size="sm" onClick={() => removeMember(user!.id)} className="w-full text-rose-400">
                  <LogOut className="w-3.5 h-3.5" /> Leave Group
                </Button>
              </>
            )}

            {/* Danger Actions */}
            <div className="pt-2 border-t border-[var(--border)] space-y-1.5">
              {!isGroup && peer && (
                <button
                  onClick={handleBlock}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-rose-500/10 text-xs text-rose-400 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" /> Block {peer.displayName}
                </button>
              )}
              <button
                onClick={handleReport}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[var(--bg-hover)] text-xs text-[var(--text-secondary)] cursor-pointer"
              >
                <Flag className="w-3.5 h-3.5" /> Report {isGroup ? 'Group' : 'User'}
              </button>
              <button
                onClick={handleClear}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-rose-500/10 text-xs text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear chat history
              </button>
            </div>
          </div>
        )}

        {tab === 'media' && (
          <div className="p-3 grid grid-cols-3 gap-1.5">
            {media.length === 0 ? (
              <p className="col-span-3 text-center text-xs text-[var(--text-muted)] py-8">No shared photos or videos yet.</p>
            ) : (
              media.map((m) => {
                const url = resolveMediaUrl(m.attachments?.[0]?.url || m.content);
                return m.type === 'VIDEO' ? (
                  <video key={m.id} src={url} className="w-full aspect-square object-cover rounded-lg bg-black" />
                ) : (
                  <img key={m.id} src={url} alt="Shared media" className="w-full aspect-square object-cover rounded-lg" />
                );
              })
            )}
          </div>
        )}

        {tab === 'files' && (
          <div className="p-3 space-y-2">
            {files.length === 0 ? (
              <p className="text-center text-xs text-[var(--text-muted)] py-8">No shared files yet.</p>
            ) : (
              files.map((m) => {
                const att = m.attachments?.[0];
                if (!att) return null;
                return (
                  <a
                    key={m.id}
                    href={resolveMediaUrl(att.url)}
                    download={att.fileName}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[var(--border)] hover:bg-[var(--bg-hover)] no-underline text-[var(--text)]"
                  >
                    <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium truncate">{att.fileName}</p>
                      <p className="text-[10px] text-[var(--text-muted)]">{formatBytes(att.fileSize)}</p>
                    </div>
                  </a>
                );
              })
            )}
          </div>
        )}

        {tab === 'calls' && (
          <div className="p-3 space-y-2">
            {convCalls.length === 0 ? (
              <p className="text-center text-xs text-[var(--text-muted)] py-8">No calls in this conversation yet.</p>
            ) : (
              convCalls.map((c) => {
                const outgoing = c.callerId === user?.id;
                const missed = c.status === 'MISSED' || c.status === 'REJECTED';
                return (
                  <div
                    key={c.id}
                    className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]"
                  >
                    <div className={`p-2 rounded-lg shrink-0 ${missed ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'}`}>
                      {missed ? (
                        <PhoneMissed className="w-3.5 h-3.5" />
                      ) : outgoing ? (
                        <PhoneOutgoing className="w-3.5 h-3.5" />
                      ) : (
                        <PhoneIncoming className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-xs font-medium ${missed ? 'text-rose-400' : ''}`}>
                        {c.status === 'MISSED' ? 'Missed' : c.status === 'REJECTED' ? 'Declined' : outgoing ? 'Outgoing' : 'Incoming'} {c.type.toLowerCase()}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        {new Date(c.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        {c.duration && c.duration > 0 ? ` · ${formatDuration(c.duration)}` : ''}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
