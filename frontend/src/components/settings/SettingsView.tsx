import { useEffect, useState } from 'react';
import {
  Bell,
  Lock,
  Palette,
  Shield,
  Trash2,
  User as UserIcon,
  X,
  Laptop,
  Upload,
} from 'lucide-react';
import { api, API_BASE, uploadFileWithProgress } from '../../services/api';
import { enablePushNotifications } from '../../services/notifications';
import { socket } from '../../services/socket';
import { useAppStore } from '../../store/useAppStore';
import { Avatar, Button, Input } from '../common/UI';
import { ProfilePhoto } from '../common/ProfilePhoto';
import { StoryPrivacySettings } from '../chat/StoryPrivacySettings';
import type { AuthUser, FontSizePreference, LastSeenPrivacy, ThemePreference, UserSettings } from '../../types';

type Tab = 'account' | 'privacy' | 'appearance' | 'notifications' | 'sessions';

export function SettingsView({
  open,
  onClose,
  onOpenSetPin,
  onDeletedAccount,
}: {
  open: boolean;
  onClose: () => void;
  onOpenSetPin: () => void;
  onDeletedAccount: () => void;
}) {
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const setTheme = useAppStore((s) => s.setTheme);
  const toast = useAppStore((s) => s.toast);

  const [tab, setTab] = useState<Tab>('account');
  const [settings, setSettings] = useState<UserSettings | null>(user?.settings ?? null);
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [sessions, setSessions] = useState<any[]>([]);
  const [blocked, setBlocked] = useState<any[]>([]);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    api<UserSettings>('/settings').then(setSettings).catch(() => null);
    api<any[]>('/auth/sessions').then(setSessions).catch(() => []);
    api<any[]>('/blocked').then(setBlocked).catch(() => []);
    api<{ googleRedirectEnabled: boolean }>('/auth/config')
      .then((c) => setGoogleEnabled(c.googleRedirectEnabled))
      .catch(() => setGoogleEnabled(false));
    setDisplayName(user?.displayName ?? '');
    setUsername(user?.username ?? '');
    setBio(user?.bio ?? '');
    setPhone(user?.phone ?? '');
  }, [open, user]);

  if (!open || !user) return null;

  const saveProfile = async () => {
    setSaving(true);
    try {
      await api('/users/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, username, bio, phone: phone || null }),
      });
      const me = await api<{ user: AuthUser }>('/auth/me');
      setUser(me.user);
      toast({ title: 'Profile updated', tone: 'success' });
    } catch (err) {
      toast({ title: 'Could not update profile', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (file?: File) => {
    if (!file) return;
    try {
      const res = await uploadFileWithProgress(file, 'avatars');
      await api('/users/profile', { method: 'PATCH', body: JSON.stringify({ avatar: res.url }) });
      const me = await api<{ user: AuthUser }>('/auth/me');
      setUser(me.user);
      toast({ title: 'Avatar updated', tone: 'success' });
    } catch (err) {
      toast({ title: 'Avatar upload failed', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const updateSetting = async (group: 'privacy' | 'appearance' | 'notifications', patch: Record<string, any>) => {
    const updated = await api<UserSettings>(`/settings/${group}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setSettings(updated);
    setUser({ ...user, settings: updated });
    if (typeof patch.showOnlineStatus === 'boolean' && socket.connected) {
      socket.emit('presence:refresh');
    }
    if (patch.theme) setTheme(patch.theme as ThemePreference);
    if (patch.fontSize) {
      document.documentElement.dataset.fontSize = patch.fontSize;
      localStorage.setItem('relay-font-size', patch.fontSize);
    }
    toast({ title: 'Preference saved', tone: 'success' });
  };

  const changePassword = async () => {
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: currentPassword || undefined, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      toast({ title: 'Password updated', tone: 'success' });
    } catch (err) {
      toast({ title: 'Password change failed', description: err instanceof Error ? err.message : undefined, tone: 'error' });
    }
  };

  const enableBrowserNotifications = async () => {
    try {
      const result = await enablePushNotifications();
      toast({
        title: result === 'enabled' ? 'Browser push enabled' : result === 'local-only'
          ? 'Alerts enabled while Relay is open. Server push keys are required for closed-browser alerts.'
          : result === 'denied' ? 'Notification permission denied' : 'Notifications not supported',
        tone: result === 'enabled' || result === 'local-only' ? 'success' : 'warning',
      });
    } catch { toast({ title: 'Could not enable browser push', tone: 'error' }); }
  };

  const revokeSession = async (id: string) => {
    await api(`/auth/sessions/${id}`, { method: 'DELETE' });
    setSessions((prev) => prev.filter((s) => s.id !== id));
    toast({ title: 'Session revoked', tone: 'info' });
  };

  const unblock = async (uid: string) => {
    await api(`/blocked/${uid}`, { method: 'DELETE' });
    setBlocked((prev) => prev.filter((b) => b.user.id !== uid));
    toast({ title: 'User unblocked', tone: 'info' });
  };

  const deleteAccount = async () => {
    if (!window.confirm('Are you sure you want to permanently deactivate your Relay account?')) return;
    await api('/users/me', { method: 'DELETE' });
    onDeletedAccount();
  };

  const ToggleRow = ({
    label,
    desc,
    value,
    onChange,
  }: {
    label: string;
    desc: string;
    value: boolean;
    onChange: (v: boolean) => void;
  }) => (
    <div className="flex items-center justify-between gap-4 py-3 border-b border-[var(--border)] last:border-0">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-[var(--text-muted)]">{desc}</p>
      </div>
      <button
        type="button"
        onClick={() => onChange(!value)}
        className={`w-11 h-6 rounded-full p-0.5 transition cursor-pointer shrink-0 ${
          value ? 'bg-blue-600' : 'bg-slate-600/60'
        }`}
      >
        <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${value ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-2 sm:p-4 bg-black/65 backdrop-blur-sm">
      <div className="w-full max-w-3xl h-[min(94dvh,680px)] rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-panel)] shadow-2xl flex flex-col md:flex-row overflow-hidden">
        {/* Nav */}
        <div className="md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-[var(--border)] bg-[var(--bg-elevated)] p-3 flex md:flex-col gap-1 overflow-x-auto">
          <div className="hidden md:flex items-center justify-between px-3 py-2 mb-2">
            <h3 className="font-display font-bold text-base">Settings</h3>
          </div>
          {[
            { id: 'account', label: 'Account', icon: UserIcon },
            { id: 'privacy', label: 'Privacy & Lock', icon: Shield },
            { id: 'appearance', label: 'Appearance', icon: Palette },
            { id: 'notifications', label: 'Notifications', icon: Bell },
            { id: 'sessions', label: 'Sessions', icon: Laptop },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as Tab)}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer transition ${
                tab === item.id ? 'bg-[var(--accent-soft)] text-blue-400' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <item.icon className="w-4 h-4 shrink-0" /> {item.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="shrink-0 flex items-center justify-between px-4 sm:px-6 py-4 border-b border-[var(--border)]">
            <h4 className="font-semibold capitalize">{tab === 'privacy' ? 'Privacy & Security' : tab}</h4>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5">
            {tab === 'account' && (
              <>
                <div className="flex items-center gap-4">
                  <ProfilePhoto name={user.displayName} src={user.avatar} size="xl" />
                  <div>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer hover:bg-[var(--bg-hover)]">
                      <Upload className="w-3.5 h-3.5" /> Change Photo
                      <input type="file" accept="image/*" className="hidden" onChange={(e) => handleAvatarUpload(e.target.files?.[0])} />
                    </label>
                    <p className="text-xs text-[var(--text-muted)] mt-1.5">
                      {user.email} · {user.emailVerified ? 'Verified' : 'Unverified'}
                    </p>
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <Input label="Display Name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
                  <Input label="Username" value={username} onChange={(e) => setUsername(e.target.value)} />
                  <Input label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
                  <Input label="Bio / About" value={bio} onChange={(e) => setBio(e.target.value)} />
                </div>
                <Button onClick={saveProfile} loading={saving}>Save Profile</Button>

                <div className="pt-4 border-t border-[var(--border)] flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--bg-elevated)]">
                  <div>
                    <p className="text-sm font-medium">Google Account</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {user.connectedProviders?.some((p) => p.provider === 'GOOGLE')
                        ? `Connected: ${user.connectedProviders.find((p) => p.provider === 'GOOGLE')?.email || 'Google'}`
                        : googleEnabled
                        ? 'Link Google to sign in with either method.'
                        : 'Configure GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in .env to enable.'}
                    </p>
                  </div>
                  {!user.connectedProviders?.some((p) => p.provider === 'GOOGLE') && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        if (!googleEnabled) {
                          toast({
                            title: 'Google OAuth not configured',
                            description: 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env first.',
                            tone: 'warning',
                          });
                          return;
                        }
                        window.location.href = `${API_BASE}/api/auth/google/start?mode=link`;
                      }}
                    >
                      Link Google
                    </Button>
                  )}
                </div>

                <div className="pt-4 border-t border-[var(--border)] space-y-3">
                  <h5 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">Change Password</h5>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {user.hasPassword && (
                      <Input label="Current Password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
                    )}
                    <Input label="New Password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                  </div>
                  <Button variant="secondary" size="sm" onClick={changePassword} disabled={newPassword.length < 8}>
                    Update Password
                  </Button>
                </div>

                <div className="pt-4 border-t border-[var(--border)]">
                  <button onClick={deleteAccount} className="inline-flex items-center gap-2 text-xs text-rose-400 hover:underline cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" /> Delete Account
                  </button>
                </div>
              </>
            )}

            {tab === 'privacy' && settings && (
              <>
                <ToggleRow
                  label="Show Online Status"
                  desc="When off, others cannot see when you are online."
                  value={settings.showOnlineStatus}
                  onChange={(v) => updateSetting('privacy', { showOnlineStatus: v })}
                />
                <div className="py-3 border-b border-[var(--border)] flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium">Show Last Seen</p>
                    <p className="text-xs text-[var(--text-muted)]">Control who can see your last active timestamp.</p>
                  </div>
                  <select
                    value={settings.showLastSeen}
                    onChange={(e) => updateSetting('privacy', { showLastSeen: e.target.value as LastSeenPrivacy })}
                    className="rounded-xl bg-[var(--bg-input)] border border-[var(--border)] px-3 py-1.5 text-xs outline-none"
                  >
                    <option value="EVERYONE">Everyone</option>
                    <option value="CONTACTS">Contacts</option>
                    <option value="NOBODY">Nobody</option>
                  </select>
                </div>
                <ToggleRow
                  label="Read Receipts"
                  desc="Let others know when you have read their messages."
                  value={settings.readReceiptsEnabled}
                  onChange={(v) => updateSetting('privacy', { readReceiptsEnabled: v })}
                />
                <ToggleRow
                  label="Typing Indicators"
                  desc="Show when you are typing or recording audio."
                  value={settings.typingIndicatorsEnabled}
                  onChange={(v) => updateSetting('privacy', { typingIndicatorsEnabled: v })}
                />
                <div className="py-3 border-b border-[var(--border)]">
                  <StoryPrivacySettings onUpdated={setSettings} />
                </div>
                <div className="pt-4 flex items-center justify-between p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)]">
                  <div>
                    <p className="text-sm font-medium flex items-center gap-1.5"><Lock className="w-4 h-4 text-blue-400" /> Chat Lock PIN</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {user.hasChatLockPin ? 'PIN is active and securely hashed.' : 'Set a 4–8 digit PIN to hide private chats.'}
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={onOpenSetPin}>
                    {user.hasChatLockPin ? 'Change PIN' : 'Set PIN'}
                  </Button>
                </div>

                <div className="pt-4 space-y-2">
                  <h5 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Blocked Users ({blocked.length})
                  </h5>
                  {blocked.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">You haven't blocked anyone.</p>
                  ) : (
                    blocked.map((b) => (
                      <div key={b.id} className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--bg-elevated)]">
                        <span className="text-xs font-medium">{b.user.displayName}</span>
                        <button onClick={() => unblock(b.user.id)} className="text-xs text-blue-400 hover:underline cursor-pointer">
                          Unblock
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {tab === 'appearance' && settings && (
              <>
                <div>
                  <p className="text-sm font-medium mb-2">Theme</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['DARK', 'LIGHT', 'SYSTEM'] as ThemePreference[]).map((t) => (
                      <button
                        key={t}
                        onClick={() => updateSetting('appearance', { theme: t })}
                        className={`py-2.5 rounded-xl border text-xs font-medium cursor-pointer ${
                          settings.theme === t ? 'bg-[var(--accent-soft)] border-blue-500 text-blue-400' : 'border-[var(--border)]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-sm font-medium mb-2">Chat Wallpaper</p>
                  <div className="grid grid-cols-5 gap-2">
                    {['default', 'midnight', 'aurora', 'sunset', 'grid'].map((w) => (
                      <button
                        key={w}
                        onClick={() => updateSetting('appearance', { chatWallpaper: w })}
                        className={`h-14 rounded-xl border-2 text-[10px] capitalize flex items-end justify-center pb-1 cursor-pointer chat-wallpaper-${w} ${
                          settings.chatWallpaper === w ? 'border-blue-500' : 'border-[var(--border)]'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-sm font-medium mb-2">Message Font Size</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['SMALL', 'MEDIUM', 'LARGE'] as FontSizePreference[]).map((f) => (
                      <button
                        key={f}
                        onClick={() => updateSetting('appearance', { fontSize: f })}
                        className={`py-2 rounded-xl border text-xs font-medium cursor-pointer ${
                          settings.fontSize === f ? 'bg-[var(--accent-soft)] border-blue-500 text-blue-400' : 'border-[var(--border)]'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
                <ToggleRow
                  label="Enter to Send"
                  desc="Press Enter to send messages, Shift+Enter for newline."
                  value={settings.enterToSend}
                  onChange={(v) => updateSetting('appearance', { enterToSend: v })}
                />
              </>
            )}

            {tab === 'notifications' && settings && (
              <>
                <div className="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border)] flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Browser Push Alerts</p>
                    <p className="text-xs text-[var(--text-muted)]">Receive desktop notifications for incoming messages & calls.</p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={enableBrowserNotifications}>Enable</Button>
                </div>
                <ToggleRow label="Message Alerts" desc="Notify on new private messages." value={settings.notifyMessages} onChange={(v) => updateSetting('notifications', { notifyMessages: v })} />
                <ToggleRow label="Call Alerts" desc="Ring and alert for incoming calls." value={settings.notifyCalls} onChange={(v) => updateSetting('notifications', { notifyCalls: v })} />
                <ToggleRow label="Group Alerts" desc="Notify on group activity." value={settings.notifyGroups} onChange={(v) => updateSetting('notifications', { notifyGroups: v })} />
                <ToggleRow label="Story Notifications" desc="Alert on story replies and reactions." value={settings.notifyStories} onChange={(v) => updateSetting('notifications', { notifyStories: v })} />
                <ToggleRow label="Notification Sounds" desc="Play a subtle chime for incoming messages." value={settings.notifySounds} onChange={(v) => updateSetting('notifications', { notifySounds: v })} />
              </>
            )}

            {tab === 'sessions' && (
              <div className="space-y-2.5">
                {sessions.map((s) => (
                  <div key={s.id} className="flex items-center justify-between p-3.5 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]">
                    <div>
                      <p className="text-sm font-medium">
                        {s.deviceName || 'Web Browser'}{' '}
                        {s.isCurrent && <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 ml-1">This device</span>}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {s.ipAddress || 'Unknown IP'} · Active {new Date(s.lastActiveAt).toLocaleString()}
                      </p>
                    </div>
                    {!s.isCurrent && (
                      <button onClick={() => revokeSession(s.id)} className="text-xs text-rose-400 hover:underline cursor-pointer">
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
