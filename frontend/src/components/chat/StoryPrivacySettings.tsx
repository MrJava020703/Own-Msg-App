import { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import type { StoryPrivacy, User, UserSettings } from '../../types';

export function StoryPrivacySettings({ onUpdated }: { onUpdated?: (settings: UserSettings) => void }) {
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const toast = useAppStore((s) => s.toast);
  const [contacts, setContacts] = useState<User[]>([]);
  const [results, setResults] = useState<User[]>([]);
  const [selected, setSelected] = useState<User[]>([]);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const settings = user?.settings;
  const policy = settings?.storyPrivacy === 'EVERYONE' ? 'CONTACTS' : settings?.storyPrivacy ?? 'CONTACTS';
  const key = policy === 'EXCLUDE' ? 'storyHiddenUserIds' : 'storyAllowedUserIds';
  const ids = settings?.[key] ?? [];

  useEffect(() => {
    if (policy !== 'SELECTED' && policy !== 'EXCLUDE') return;
    api<{ user: User }[]>('/contacts').then((rows) => setContacts(rows.map((r) => r.user))).catch(() => null);
  }, [policy]);
  useEffect(() => {
    let active = true;
    Promise.all(ids.map((id) => api<User>(`/users/${id}`).catch(() => null)))
      .then((rows) => { if (active) setSelected(rows.filter((r): r is User => Boolean(r))); });
    return () => { active = false; };
  }, [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let active = true;
    setResults([]);
    if (policy !== 'SELECTED' || !query.trim()) return;
    const timer = window.setTimeout(() => {
      api<User[]>(`/users/search?q=${encodeURIComponent(query.trim())}`)
        .then((rows) => { if (active) setResults(rows); }).catch(() => null);
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, policy]);

  const save = async (patch: Record<string, unknown>) => {
    if (!user || saving) return;
    setSaving(true);
    try {
      const updated = await api<UserSettings>('/settings/privacy', { method: 'PATCH', body: JSON.stringify(patch) });
      setUser({ ...user, settings: updated });
      onUpdated?.(updated);
    } catch {
      toast({ title: 'Could not save story privacy', tone: 'error' });
    } finally { setSaving(false); }
  };
  const toggle = (id: string) => void save({ [key]: ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id] });
  const choices = [...new Map([...selected, ...(policy === 'EXCLUDE' ? contacts : query.trim() ? results : contacts)]
    .filter((u) => u.id !== user?.id).map((u) => [u.id, u])).values()];
  return (
    <div className="space-y-2 text-sm">
      <label className="block">Story privacy
        <select value={policy} disabled={saving} onChange={(e) => { setQuery(''); void save({ storyPrivacy: e.target.value as StoryPrivacy }); }}
          className="mt-1 block w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] px-3 py-2 text-[var(--text)]">
          <option value="CONTACTS">My contacts</option>
          <option value="SELECTED">Selected users</option>
          <option value="EXCLUDE">Hide from selected users</option>
        </select>
      </label>
      {policy === 'SELECTED' && <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search users"
        autoComplete="off" className="w-full rounded-xl bg-[var(--bg-input)] border border-[var(--border)] px-3 py-2" />}
      {(policy === 'SELECTED' || policy === 'EXCLUDE') && (
        <div className="max-h-40 overflow-y-auto space-y-1">
          {choices.length ? choices.map((u) => (
            <label key={u.id} className="flex items-center gap-2">
              <input type="checkbox" checked={ids.includes(u.id)} disabled={saving} onChange={() => toggle(u.id)} />
              <span>{u.displayName} {u.username && `@${u.username}`}</span>
            </label>
          )) : <p className="text-xs text-[var(--text-muted)]">No users to select.</p>}
        </div>
      )}
      <p className="text-xs text-[var(--text-muted)]">Applies to existing and new stories.</p>
    </div>
  );
}
