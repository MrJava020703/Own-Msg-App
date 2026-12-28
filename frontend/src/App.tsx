import React, { Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { api, ApiError } from './services/api';
import { authBroadcast, useAppStore } from './store/useAppStore';
import { ToastContainer } from './components/common/UI';
import type { AuthUser } from './types';

// Lazy load routes so the initial chunk stays tiny and fast
const LandingPage = React.lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const DashboardPage = React.lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const LoginPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.LoginPage })));
const RegisterPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.ResetPasswordPage })));
const VerifyEmailPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.VerifyEmailPage })));
const InviteJoinPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.InviteJoinPage })));
const NotFoundPage = React.lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.NotFoundPage })));

function PageLoader() {
  return (
    <div className="h-[100dvh] flex items-center justify-center bg-[var(--bg)] text-[var(--text-secondary)] gap-2 text-sm">
      <Loader2 className="w-4 h-4 animate-spin text-blue-400" /> Loading Relay...
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const user = useAppStore((s) => s.user);
  const authChecked = useAppStore((s) => s.authChecked);
  if (!authChecked) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function GuestOnlyRoute({ children }: { children: React.ReactNode }) {
  const user = useAppStore((s) => s.user);
  const authChecked = useAppStore((s) => s.authChecked);
  if (!authChecked) return <PageLoader />;
  if (user) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

export function App() {
  const location = useLocation();
  const setUser = useAppStore((s) => s.setUser);
  const setAuthChecked = useAppStore((s) => s.setAuthChecked);
  const setConversations = useAppStore((s) => s.setConversations);
  const setActiveConversationId = useAppStore((s) => s.setActiveConversationId);

  // Sync login/logout cleanly across multiple browser tabs
  useEffect(() => {
    if (!authBroadcast) return;
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'logout') {
        setUser(null);
        setConversations([]);
        setActiveConversationId(null);
      } else if (ev.data?.type === 'login') {
        api<{ user: AuthUser }>('/auth/me')
          .then((data) => setUser(data.user))
          .catch(() => null);
      }
    };
    authBroadcast.addEventListener('message', onMsg);
    return () => authBroadcast?.removeEventListener('message', onMsg);
  }, [setUser, setConversations, setActiveConversationId]);

  useEffect(() => {
    // When entering /app, DashboardPage runs the single fast /api/bootstrap call
    // which verifies the session AND loads conversations in one round-trip.
    if (location.pathname.startsWith('/app') && useAppStore.getState().user) {
      setAuthChecked(true);
      return;
    }
    api<{ user: AuthUser }>('/auth/me')
      .then((data) => setUser(data.user))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
        }
      })
      .finally(() => setAuthChecked(true));
  }, [setUser, setAuthChecked]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<GuestOnlyRoute><LoginPage /></GuestOnlyRoute>} />
          <Route path="/register" element={<GuestOnlyRoute><RegisterPage /></GuestOnlyRoute>} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/invite/:token" element={<InviteJoinPage />} />
          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
      <ToastContainer />
    </>
  );
}
