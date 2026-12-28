import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, X, Eye, EyeOff, MailCheck, Users, ShieldCheck, Upload } from 'lucide-react';
import { api, API_BASE, resolveMediaUrl, uploadFileWithProgress } from '../services/api';
import { notifyAuthChange, useAppStore } from '../store/useAppStore';
import { Avatar, BrandLogo, Button, Input } from '../components/common/UI';
import type { AuthUser } from '../types';

function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-4 relative overflow-hidden">
      <div className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[720px] h-[420px] rounded-full bg-gradient-to-r from-blue-600/18 via-indigo-600/15 to-violet-600/18 blur-3xl" />
      <div className="relative z-10 w-full max-w-[440px]">
        <Link to="/" className="flex items-center justify-center gap-2.5 mb-7 no-underline text-[var(--text)]">
          <BrandLogo size={38} />
          <span className="font-display text-xl font-bold tracking-tight">Relay</span>
        </Link>
        <div className="rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-7 shadow-2xl">
          <div className="mb-6 text-center">
            <h1 className="font-display text-2xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">{subtitle}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function GoogleButton({ label = 'Continue with Google' }: { label?: string }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const toast = useAppStore((s) => s.toast);

  useEffect(() => {
    api<{ googleEnabled: boolean; googleRedirectEnabled: boolean }>('/auth/config')
      .then((c) => setEnabled(c.googleRedirectEnabled))
      .catch(() => setEnabled(false));
  }, []);

  const onClick = () => {
    if (!enabled) {
      toast({
        title: 'Google OAuth not configured',
        description: 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env to enable Google Sign-In.',
        tone: 'warning',
      });
      return;
    }
    window.location.href = `${API_BASE}/api/auth/google/start`;
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center justify-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] py-2.5 px-4 text-sm font-medium text-[var(--text)] transition cursor-pointer"
    >
      <svg className="w-4 h-4" viewBox="0 0 24 24">
        <path
          fill="#4285F4"
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        />
        <path
          fill="#34A853"
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        />
        <path
          fill="#FBBC05"
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        />
        <path
          fill="#EA4335"
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        />
      </svg>
      {label}
    </button>
  );
}

export function LoginPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const setUser = useAppStore((s) => s.setUser);
  const toast = useAppStore((s) => s.toast);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(
    params.get('error') === 'google_not_configured'
      ? 'Google OAuth is not configured on this server yet.'
      : params.get('error')
      ? 'Google authentication could not be completed.'
      : ''
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await api<{ user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password, rememberMe }),
      });
      setUser(data.user);
      notifyAuthChange('login');
      toast({ title: `Welcome back, ${data.user.displayName}`, tone: 'success' });
      const next = params.get('next');
      nav(next && next.startsWith('/') ? next : '/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to continue your conversations">
      <div className="space-y-4">
        <GoogleButton />
        <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
          <div className="flex-1 h-px bg-[var(--border)]" />
          <span>or sign in with credentials</span>
          <div className="flex-1 h-px bg-[var(--border)]" />
        </div>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <Input
            label="Email or Username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="you@example.com or @username"
            required
            autoFocus
          />
          <div className="relative">
            <Input
              label="Password"
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              required
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              aria-label="Toggle password visibility"
              className="absolute right-3 top-[31px] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="flex items-center justify-between text-xs">
            <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded accent-blue-600"
              />
              Remember me
            </label>
            <Link to="/forgot-password" className="text-blue-400 hover:underline">
              Forgot password?
            </Link>
          </div>
          {error && (
            <div role="alert" className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-400">
              {error}
            </div>
          )}
          <Button type="submit" loading={loading} className="w-full" size="lg">
            Sign in
          </Button>
        </form>
        <p className="text-center text-xs text-[var(--text-secondary)] pt-1">
          New to Relay?{' '}
          <Link to="/register" className="text-blue-400 font-medium hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}

export function RegisterPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const setUser = useAppStore((s) => s.setUser);
  const toast = useAppStore((s) => s.toast);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [avatar, setAvatar] = useState<string>('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [usernameState, setUsernameState] = useState<'idle' | 'ok' | 'taken'>('idle');
  const [emailState, setEmailState] = useState<'idle' | 'ok' | 'taken'>('idle');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const clean = username.trim().replace(/^@/, '');
    if (clean.length < 3 || !/^[a-zA-Z0-9_]+$/.test(clean)) {
      setUsernameState('idle');
      return;
    }
    const t = window.setTimeout(() => {
      api<{ available: boolean }>(`/auth/check-username?username=${encodeURIComponent(clean)}`)
        .then((r) => setUsernameState(r.available ? 'ok' : 'taken'))
        .catch(() => setUsernameState('idle'));
    }, 300);
    return () => window.clearTimeout(t);
  }, [username]);

  useEffect(() => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setEmailState('idle');
      return;
    }
    const t = window.setTimeout(() => {
      api<{ available: boolean }>(`/auth/check-email?email=${encodeURIComponent(email.trim())}`)
        .then((r) => setEmailState(r.available ? 'ok' : 'taken'))
        .catch(() => setEmailState('idle'));
    }, 350);
    return () => window.clearTimeout(t);
  }, [email]);

  const strength =
    (password.length >= 8 ? 1 : 0) +
    (/[A-Z]/.test(password) ? 1 : 0) +
    (/[0-9]/.test(password) ? 1 : 0) +
    (/[^A-Za-z0-9]/.test(password) ? 1 : 0);

  const handleAvatarUpload = async (file?: File) => {
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.length < 400_000) {
          setAvatar(reader.result);
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!termsAccepted) {
      setError('Please accept the terms and conditions.');
      return;
    }
    setLoading(true);
    try {
      const data = await api<{ user: AuthUser }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          username: username.replace(/^@/, ''),
          email,
          password,
          avatar: avatar || undefined,
          termsAccepted,
        }),
      });
      setUser(data.user);
      notifyAuthChange('login');
      toast({
        title: 'Account created!',
        description: 'Check your email (or backend console in dev) to verify your address.',
        tone: 'success',
      });
      const next = params.get('next');
      nav(next && next.startsWith('/') ? next : '/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Create your account" subtitle="Join Relay for private & real-time messaging">
      <div className="space-y-4">
        <GoogleButton label="Sign up with Google" />
        <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
          <div className="flex-1 h-px bg-[var(--border)]" />
          <span>or register with email</span>
          <div className="flex-1 h-px bg-[var(--border)]" />
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex items-center gap-3 pb-1">
            <Avatar name={fullName || 'New User'} src={avatar || null} size="lg" />
            <label className="text-xs font-medium text-blue-400 hover:underline cursor-pointer inline-flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5" />
              {uploadingAvatar ? 'Loading...' : 'Add profile photo (optional)'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
              />
            </label>
          </div>
          <Input label="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Alex Morgan" required />
          <div className="relative">
            <Input
              label="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
              placeholder="alex_morgan"
              minLength={3}
              maxLength={30}
              required
              hint={usernameState === 'ok' ? 'Username is available' : undefined}
              error={usernameState === 'taken' ? 'This username is already taken' : undefined}
            />
            {usernameState === 'ok' && <Check className="w-4 h-4 text-emerald-400 absolute right-3 top-[31px]" />}
            {usernameState === 'taken' && <X className="w-4 h-4 text-rose-400 absolute right-3 top-[31px]" />}
          </div>
          <div className="relative">
            <Input
              label="Email Address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@example.com"
              required
              error={emailState === 'taken' ? 'An account with this email already exists' : undefined}
            />
            {emailState === 'ok' && <Check className="w-4 h-4 text-emerald-400 absolute right-3 top-[31px]" />}
          </div>
          <Input
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            minLength={8}
            required
          />
          {password && (
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4].map((lvl) => (
                <div
                  key={lvl}
                  className={`h-1 flex-1 rounded-full ${
                    strength >= lvl
                      ? strength <= 1
                        ? 'bg-rose-500'
                        : strength === 2
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                      : 'bg-[var(--bg-hover)]'
                  }`}
                />
              ))}
            </div>
          )}
          <Input
            label="Confirm Password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter your password"
            required
          />
          <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              className="mt-0.5 rounded accent-blue-600"
            />
            <span>I agree to the Relay Terms of Service and Privacy Policy.</span>
          </label>
          {error && (
            <div role="alert" className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-400">
              {error}
            </div>
          )}
          <Button type="submit" loading={loading} className="w-full" size="lg">
            Create Account
          </Button>
        </form>
        <p className="text-center text-xs text-[var(--text-secondary)] pt-1">
          Already have an account?{' '}
          <Link to="/login" className="text-blue-400 font-medium hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset link');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Reset your password" subtitle="We'll send a secure link to your inbox">
      {sent ? (
        <div className="text-center space-y-4 py-2">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto">
            <MailCheck className="w-6 h-6" />
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            If an account exists for <strong className="text-[var(--text)]">{email}</strong>, a password reset link has been sent.
          </p>
          <Link to="/login">
            <Button variant="secondary" className="w-full">
              Back to Sign in
            </Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input label="Email Address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required autoFocus />
          {error && <p className="text-xs text-rose-400">{error}</p>}
          <Button type="submit" loading={loading} className="w-full" size="lg">
            Send reset link
          </Button>
          <p className="text-center text-xs text-[var(--text-secondary)]">
            <Link to="/login" className="text-blue-400 hover:underline">
              Back to sign in
            </Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const nav = useNavigate();
  const toast = useAppStore((s) => s.toast);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setError('Passwords do not match.');
    setLoading(true);
    setError('');
    try {
      await api('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) });
      toast({ title: 'Password updated', description: 'Sign in with your new password.', tone: 'success' });
      nav('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell title="Choose a new password" subtitle="Make it strong and unique">
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <Input label="New Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
        <Input label="Confirm New Password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        {error && <p className="text-xs text-rose-400">{error}</p>}
        <Button type="submit" loading={loading} className="w-full" size="lg">
          Update Password
        </Button>
      </form>
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [message, setMessage] = useState('Verifying your email...');

  useEffect(() => {
    if (!token) {
      setStatus('error');
      setMessage('Missing verification token.');
      return;
    }
    api<{ message: string }>('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) })
      .then((r) => {
        setStatus('ok');
        setMessage(r.message);
      })
      .catch((err) => {
        setStatus('error');
        setMessage(err instanceof Error ? err.message : 'Invalid or expired link.');
      });
  }, [token]);

  return (
    <AuthShell title="Email Verification" subtitle="Confirming your Relay account">
      <div className="text-center space-y-4 py-2">
        <div
          className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center ${
            status === 'ok'
              ? 'bg-emerald-500/15 text-emerald-400'
              : status === 'error'
              ? 'bg-rose-500/15 text-rose-400'
              : 'bg-blue-500/15 text-blue-400'
          }`}
        >
          {status === 'ok' ? <ShieldCheck className="w-6 h-6" /> : <MailCheck className="w-6 h-6" />}
        </div>
        <p className="text-sm text-[var(--text-secondary)]">{message}</p>
        <Link to="/app">
          <Button className="w-full">Open Relay</Button>
        </Link>
      </div>
    </AuthShell>
  );
}

export function InviteJoinPage() {
  const { token } = useParams();
  const nav = useNavigate();
  const user = useAppStore((s) => s.user);
  const toast = useAppStore((s) => s.toast);

  const [preview, setPreview] = useState<any>(null);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    if (!token) return;
    api(`/groups/invite/${encodeURIComponent(token)}/preview`)
      .then(setPreview)
      .catch((err) => setError(err instanceof Error ? err.message : 'Invalid invite link'));
  }, [token]);

  const handleJoin = async () => {
    if (!user) {
      nav(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
      return;
    }
    setJoining(true);
    try {
      const res = await api<{ status: string; conversationId: string }>(`/groups/join/${encodeURIComponent(token!)}`, {
        method: 'POST',
      });
      if (res.status === 'PENDING') {
        toast({ title: 'Request sent', description: 'Waiting for a group admin to approve your request.', tone: 'info' });
        nav('/app');
      } else {
        toast({ title: 'Joined group!', tone: 'success' });
        nav(`/app?c=${encodeURIComponent(res.conversationId)}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join group');
    } finally {
      setJoining(false);
    }
  };

  return (
    <AuthShell title="Group Invitation" subtitle="You've been invited to join a conversation">
      {error ? (
        <div className="text-center space-y-4">
          <p className="text-sm text-rose-400">{error}</p>
          <Link to="/app">
            <Button variant="secondary" className="w-full">
              Go to Relay
            </Button>
          </Link>
        </div>
      ) : !preview ? (
        <p className="text-center text-sm text-[var(--text-secondary)] py-6">Loading invitation...</p>
      ) : (
        <div className="text-center space-y-4">
          <Avatar name={preview.group.name} src={preview.group.avatar ? resolveMediaUrl(preview.group.avatar) : null} size="xl" className="mx-auto" />
          <div>
            <h2 className="text-lg font-bold">{preview.group.name}</h2>
            {preview.group.description && <p className="text-sm text-[var(--text-secondary)] mt-1">{preview.group.description}</p>}
            <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] mt-2">
              <Users className="w-3.5 h-3.5" /> {preview.group._count?.members ?? 0} members ·{' '}
              {preview.group.isPublic ? 'Public group' : preview.group.requireApproval ? 'Approval required' : 'Private group'}
            </p>
          </div>
          <Button onClick={handleJoin} loading={joining} className="w-full" size="lg">
            {user ? (preview.group.requireApproval && !preview.group.isPublic ? 'Request to Join' : 'Join Group') : 'Sign in to Join'}
          </Button>
        </div>
      )}
    </AuthShell>
  );
}

export function NotFoundPage() {
  return (
    <AuthShell title="Page not found" subtitle="That link doesn't exist or may have moved.">
      <div className="flex flex-col gap-2">
        <Link to="/app">
          <Button className="w-full">Go to Messages</Button>
        </Link>
        <Link to="/">
          <Button variant="ghost" className="w-full">
            Back to Home
          </Button>
        </Link>
      </div>
    </AuthShell>
  );
}

// Keep unused upload helper import valid for avatar upgrade
void uploadFileWithProgress;
