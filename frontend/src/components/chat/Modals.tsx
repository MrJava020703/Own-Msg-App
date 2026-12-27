import React, { useEffect, useState } from 'react';
import { Check, Lock, Search, Users } from 'lucide-react';
import { api } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, Button, Input, Modal } from '../common/UI';
import type { Conversation, User } from '../../types';

export function CreateGroupModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (conversationId: string) => void;
}) {
  const toast = useAppStore((s) => s.toast);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<User[]>([]);
  const [selected, setSelected] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      api<User[]>(`/users/search?q=${encodeURIComponent(search)}`)
        .then(setResults)
        .catch(() => setResults([]));
    }, 200);
    return () => window.clearTimeout(t);
  }, [open, search]);

  const toggle = (u: User) => {
    setSelected((prev) => (prev.some((x) => x.id === u.id) ? prev.filter((x) => x.id !== u.id) : [...prev, u]));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setLoading(true);
    try {
      const group = await api<any>('/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          isPublic,
          requireApproval: isPublic ? false : requireApproval,
          memberIds: selected.map((u) => u.id),
        }),
      });
      toast({ title: `Created "${group.name}"`, tone: 'success' });
      setName('');
      setDescription('');
      setSelected([]);
      onClose();
      if (group.conversation?.id) onCreated(group.conversation.id);
    } catch (err) {
      toast({ title: 'Could not create group', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Create Group" subtitle="Bring people together with invite links & roles">
      <form onSubmit={submit} className="space-y-4">
        <Input label="Group Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Weekend Builders" required />
        <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What's this group about?" />

        <div className="flex flex-wrap gap-4 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--text-secondary)]">
            <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="accent-blue-600" />
            Public group
          </label>
          {!isPublic && (
            <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--text-secondary)]">
              <input type="checkbox" checked={requireApproval} onChange={(e) => setRequireApproval(e.target.checked)} className="accent-blue-600" />
              Require admin approval for invite links
            </label>
          )}
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-[var(--text-secondary)]">Add Members ({selected.length})</span>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search users by name, @username, email..."
              className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] pl-8 pr-3 py-2 text-xs outline-none"
            />
          </div>
          {selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selected.map((u) => (
                <button
                  type="button"
                  key={u.id}
                  onClick={() => toggle(u)}
                  className="px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-blue-400 text-xs font-medium cursor-pointer"
                >
                  {u.displayName} ×
                </button>
              ))}
            </div>
          )}
          <div className="max-h-44 overflow-y-auto space-y-1 rounded-xl border border-[var(--border)] p-1.5">
            {results.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] text-center py-4">No users found.</p>
            ) : (
              results.map((u) => {
                const active = selected.some((x) => x.id === u.id);
                return (
                  <button
                    type="button"
                    key={u.id}
                    onClick={() => toggle(u)}
                    className={`w-full flex items-center gap-2.5 p-2 rounded-lg text-left cursor-pointer ${
                      active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Avatar name={u.displayName} src={u.avatar} size="xs" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate">{u.displayName}</p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">@{u.username}</p>
                    </div>
                    {active && <Check className="w-4 h-4 text-blue-400" />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={loading}>
            <Users className="w-4 h-4" /> Create Group
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ForwardModal({
  open,
  messageId,
  conversations,
  onClose,
}: {
  open: boolean;
  messageId: string | null;
  conversations: Conversation[];
  onClose: () => void;
}) {
  const user = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);

  const forward = async (targetId: string) => {
    if (!messageId) return;
    try {
      await api(`/messages/${messageId}/forward`, {
        method: 'POST',
        body: JSON.stringify({ conversationId: targetId }),
      });
      toast({ title: 'Message forwarded', tone: 'success' });
      onClose();
    } catch (err) {
      toast({ title: 'Forward failed', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Forward Message" subtitle="Choose a conversation">
      <div className="space-y-1.5">
        {conversations.map((c) => {
          const peer = c.type === 'PRIVATE' ? c.participants.find((p) => p.userId !== user?.id)?.user : undefined;
          const label = c.type === 'GROUP' ? c.group?.name || 'Group' : peer?.displayName || 'Chat';
          return (
            <button
              key={c.id}
              onClick={() => forward(c.id)}
              className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-[var(--bg-hover)] text-left cursor-pointer"
            >
              <Avatar name={label} src={c.type === 'GROUP' ? c.group?.avatar : peer?.avatar} size="sm" />
              <span className="text-sm font-medium flex-1 truncate">{label}</span>
              <span className="text-xs text-blue-400">Send</span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

export function LockPinModal({
  open,
  mode,
  onClose,
  onSuccess,
}: {
  open: boolean;
  mode: 'set' | 'unlock' | 'recover';
  onClose: () => void;
  onSuccess: () => void;
}) {
  const toast = useAppStore((s) => s.toast);
  const [pin, setPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [activeMode, setActiveMode] = useState(mode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setActiveMode(mode);
    setPin('');
    setCurrentPin('');
    setAccountPassword('');
    setError('');
  }, [mode, open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (activeMode === 'set') {
        await api('/chat-lock/pin', {
          method: 'POST',
          body: JSON.stringify({ pin, ...(currentPin ? { currentPin } : {}) }),
        });
        toast({ title: 'Chat lock PIN saved', tone: 'success' });
      } else if (activeMode === 'unlock') {
        await api('/chat-lock/unlock', { method: 'POST', body: JSON.stringify({ pin }) });
        toast({ title: 'Locked chats unlocked', tone: 'success' });
      } else {
        await api('/chat-lock/recover', {
          method: 'POST',
          body: JSON.stringify({ accountPassword, newPin: pin }),
        });
        toast({ title: 'Chat lock PIN reset', tone: 'success' });
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid PIN');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={activeMode === 'unlock' ? 'Unlock Locked Chats' : activeMode === 'recover' ? 'Recover Lock PIN' : 'Set Chat Lock PIN'}
      subtitle="PINs are bcrypt-hashed and verified on the server"
      maxWidth="max-w-sm"
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-blue-400 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        {activeMode === 'recover' && (
          <Input
            label="Account Password"
            type="password"
            value={accountPassword}
            onChange={(e) => setAccountPassword(e.target.value)}
            required
          />
        )}
        <Input
          label={activeMode === 'unlock' ? 'Enter PIN' : 'New 4–8 Digit PIN'}
          type="password"
          inputMode="numeric"
          pattern="\d{4,8}"
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          placeholder="••••"
          required
          autoFocus
        />
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <Button type="submit" loading={loading} className="w-full">
          {activeMode === 'unlock' ? 'Unlock' : 'Save PIN'}
        </Button>
        {activeMode === 'unlock' && (
          <button
            type="button"
            onClick={() => setActiveMode('recover')}
            className="block w-full text-center text-xs text-blue-400 hover:underline cursor-pointer"
          >
            Forgot PIN? Recover with account password
          </button>
        )}
      </form>
    </Modal>
  );
}
