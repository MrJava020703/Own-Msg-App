import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Lock,
  MessageSquareText,
  Music2,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  Users,
  Mic,
  Sun,
  Moon,
} from 'lucide-react';
import { BrandLogo, Button } from '../components/common/UI';
import { useAppStore } from '../store/useAppStore';

const FEATURES = [
  {
    icon: MessageSquareText,
    title: 'Instant Private & Group Chats',
    desc: 'Real-time Socket.IO messaging with delivery/read receipts, replies, forwards, edits, pins, and reactions.',
  },
  {
    icon: PhoneCall,
    title: 'HD Voice & Video Calling',
    desc: 'Peer-to-peer WebRTC voice and video calls with live controls, PiP, camera switch, and group call rooms.',
  },
  {
    icon: Lock,
    title: 'PIN-Locked Conversations',
    desc: 'Hide and protect private chats behind server-enforced bcrypt-hashed PIN authentication.',
  },
  {
    icon: Mic,
    title: 'Rich Multimedia & Voice Notes',
    desc: 'Share images, videos, PDFs, Office docs, stickers, GIFs, and waveform voice notes with playback speed control.',
  },
  {
    icon: Sparkles,
    title: '24-Hour Stories',
    desc: 'Post text, photo, or video status updates with granular privacy controls, reactions, and view counts.',
  },
  {
    icon: Music2,
    title: 'Built-In Music Dock',
    desc: 'Organize playlists, upload audio files you own, listen continuously while chatting, and share tracks directly.',
  },
];

export function LandingPage() {
  const { theme, setTheme } = useAppStore();
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] relative overflow-hidden">
      {/* Ambient gradient backdrop */}
      <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[520px] rounded-full bg-gradient-to-r from-blue-600/20 via-indigo-600/20 to-violet-600/20 blur-3xl" />

      <header className="relative z-10 max-w-6xl mx-auto px-6 py-5 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5 no-underline text-[var(--text)]">
          <BrandLogo size={36} />
          <span className="font-display text-lg font-bold tracking-tight">Relay</span>
        </Link>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setTheme(theme === 'LIGHT' ? 'DARK' : 'LIGHT')}
            aria-label="Toggle theme"
            className="p-2 rounded-xl border border-[var(--border)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            {theme === 'LIGHT' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
          <Link to="/login">
            <Button variant="ghost" size="sm">
              Sign in
            </Button>
          </Link>
          <Link to="/register">
            <Button size="sm">
              Get started <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-6 pt-12 pb-24">
        <div className="grid lg:grid-cols-12 gap-12 items-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-6 space-y-6"
          >
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-[var(--accent-soft)] text-blue-400 border border-blue-500/20">
              <ShieldCheck className="w-3.5 h-3.5" /> Private by design · Real-time WebSockets & WebRTC
            </span>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight leading-[1.08]">
              Conversations that feel{' '}
              <span className="bg-gradient-to-r from-blue-400 via-indigo-400 to-violet-400 bg-clip-text text-transparent">
                instant & yours.
              </span>
            </h1>
            <p className="text-base sm:text-lg text-[var(--text-secondary)] max-w-xl leading-relaxed">
              Relay brings private messaging, group channels with invite links, HD voice & video calls,
              24-hour stories, voice notes, music sharing, and PIN-locked chats into one refined workspace.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link to="/register">
                <Button size="lg">
                  Create free account <ArrowRight className="w-4 h-4" />
                </Button>
              </Link>
              <Link to="/login">
                <Button variant="secondary" size="lg">
                  Sign in to Relay
                </Button>
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-6 pt-4 text-xs text-[var(--text-muted)]">
              <span className="flex items-center gap-1.5">
                <Users className="w-4 h-4 text-blue-400" /> Invite links & group admins
              </span>
              <span className="flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-emerald-400" /> HTTP-only session cookies
              </span>
              <span className="flex items-center gap-1.5">
                <PhoneCall className="w-4 h-4 text-violet-400" /> Live WebRTC calling
              </span>
            </div>
          </motion.div>

          {/* Interactive-style product preview */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="lg:col-span-6"
          >
            <div className="rounded-3xl border border-[var(--border-strong)] bg-[var(--bg-panel)]/95 shadow-2xl overflow-hidden backdrop-blur-xl">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)] bg-[var(--bg-elevated)]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-xs font-bold text-white">
                    AM
                  </div>
                  <div>
                    <p className="text-sm font-semibold">Design Studio</p>
                    <p className="text-[11px] text-emerald-400">6 members · 3 online</p>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
                </div>
              </div>
              <div className="p-5 space-y-3.5">
                <div className="max-w-[78%] rounded-2xl rounded-tl-md bg-[var(--bubble-other)] px-4 py-2.5 text-sm">
                  <p className="text-[11px] font-semibold text-blue-400 mb-0.5">Maya</p>
                  Just shipped the new voice-note waveform player. Ready for a quick video walkthrough?
                </div>
                <div className="max-w-[76%] ml-auto rounded-2xl rounded-tr-md bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-4 py-2.5 text-sm shadow-md">
                  Yes! Starting a group call in 2 minutes 🚀
                  <p className="text-[10px] text-blue-100/80 text-right mt-1">11:42 · ✓✓</p>
                </div>
                <div className="max-w-[74%] rounded-2xl rounded-tl-md bg-[var(--bubble-other)] px-4 py-3 text-sm flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                    <Mic className="w-4 h-4" />
                  </div>
                  <div className="flex items-end gap-0.5 h-6 flex-1">
                    {[35, 65, 90, 45, 78, 52, 95, 60, 40, 82, 55, 70, 42, 62, 30, 50].map((h, i) => (
                      <span
                        key={i}
                        style={{ height: `${h}%` }}
                        className={`flex-1 rounded-full ${i < 9 ? 'bg-blue-400' : 'bg-slate-500/40'}`}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">0:18</span>
                </div>
                <div className="flex items-center gap-2 pt-2">
                  <span className="text-xs px-2.5 py-1 rounded-full bg-[var(--bg-hover)] border border-[var(--border)]">
                    🔥 4
                  </span>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-[var(--bg-hover)] border border-[var(--border)]">
                    ❤️ 2
                  </span>
                  <span className="text-xs text-[var(--text-muted)] ml-auto">Alex is typing...</span>
                </div>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Features Grid */}
        <section className="mt-24">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Built like a complete modern messenger
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-secondary)] mt-2">
              Real PostgreSQL persistence, WebSocket delivery, granular privacy, and zero bloated clutter.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURES.map((f, i) => (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.05 }}
                className="rounded-2xl border border-[var(--border)] bg-[var(--bg-panel)] p-6 hover:border-[var(--border-strong)] transition"
              >
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-blue-400 flex items-center justify-center mb-4">
                  <f.icon className="w-5 h-5" />
                </div>
                <h3 className="font-semibold text-[var(--text)] mb-1.5">{f.title}</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{f.desc}</p>
              </motion.div>
            ))}
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-[var(--border)] py-8 text-center text-xs text-[var(--text-muted)]">
        Relay Messaging Platform · Real-time WebSockets, WebRTC, and PostgreSQL
      </footer>
    </div>
  );
}
