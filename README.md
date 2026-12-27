# Relay — Full-Stack Real-Time Messaging Platform

Relay is a modern, secure, full-stack messaging web application built with **React 19, Vite, TypeScript, Tailwind CSS v4, Framer Motion, Zustand, Node.js, Express 5, Socket.IO, WebRTC, Prisma ORM, and PostgreSQL (Neon)**.

## Key Features

- **Authentication & Account Security**
  - Email/username + password registration and login (`bcryptjs` 12 rounds)
  - Live username and email availability checks
  - HTTP-only cookie JWT access tokens + rotating refresh tokens with reuse detection
  - Google OAuth 2.0 (authorization code redirect flow + ID token endpoint + safe account linking)
  - Email verification, forgot password, reset password, change password
  - Active session tracking & revocation, account deactivation
- **Real-Time Private & Group Messaging**
  - Instant delivery via Socket.IO with cursor pagination
  - Sent / Delivered / Read receipts (respecting Read Receipt privacy)
  - Typing & recording audio indicators (respecting Typing Indicator privacy)
  - Reply, forward, edit, pin, copy, search within conversation
  - Delete for me & delete for everyone
  - Arbitrary Unicode emoji reactions
  - Group chats with Owner/Admin/Member roles, only-admins-message toggle, member management
  - Group invitation links (`/invite/:token`) with expiry, max uses, revocation, and admin approval
- **Multimedia & Voice Notes**
  - Images, videos, PDFs, Word, Excel, ZIP, audio uploads with real progress bar & drag-and-drop
  - Built-in vector sticker library, favorites, and custom sticker support
  - Backend-proxied GIF search & trending (GIPHY or Tenor API)
  - MediaRecorder voice notes with pause/resume/cancel, waveform rendering, playback speed (1x/1.5x/2x), and download
- **Voice & Video Calling**
  - Peer-to-peer WebRTC 1:1 calling with Socket.IO signaling
  - Group call rooms (with LiveKit SFU env configuration hooks for massive scale)
  - Dynamic STUN/TURN ICE server configuration from `/api/calls/config`
  - Mute, camera toggle, switch camera, fullscreen, Picture-in-Picture, call timer, audio unblock, and call history
- **Stories / Status Updates (24h)**
  - Text, image, and video stories with color themes
  - Server-enforced privacy (Everyone, Contacts, Selected, Hide from Selected)
  - Progress bar viewer, view counts, quick reactions, and delete
- **Integrated Music Dock**
  - Persistent mini-player & playlist drawer (play/pause, next/prev, seek, volume, shuffle, repeat)
  - Upload user-owned audio files (MP3/WAV/OGG/M4A) or add direct audio links
  - Share tracks directly into active conversations
- **Privacy, Chat Lock, Blocking & Reporting**
  - Show Online Status, Show Last Seen (Everyone/Contacts/Nobody), Read Receipts, Typing Indicators
  - Privacy enforcement happens server-side on REST endpoints and Socket.IO broadcasts
  - PIN-locked conversations (bcrypt-hashed PIN, hidden from normal list, server-enforced `423 CHAT_LOCKED`, password recovery)
  - Block/unblock users and report users, messages, or groups
- **Notifications, Appearance & Settings**
  - In-app notifications + Web Push service worker (`/sw.js`)
  - Dark, Light, and System themes, 5 chat wallpapers, font sizes, enter-to-send

## Local Setup

1. **Copy environment config:**
   ```bash
   cp .env.example .env
   ```
   Set `DATABASE_URL` to your PostgreSQL / Neon connection string and generate strong `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values (32+ chars each).

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Generate Prisma client, push schema & seed built-in stickers:**
   ```bash
   npm run prisma:generate -w backend
   npx prisma db push --schema=backend/prisma/schema.prisma
   npm run prisma:seed -w backend
   ```

4. **Start both backend (`:5000`) and frontend (`:5173`):**
   ```bash
   npm run dev
   ```

5. **Run build & tests:**
   ```bash
   npm run build
   npm test
   ```

## External Integrations (Optional)

All optional integrations degrade cleanly with clear UI messages when credentials are omitted:

- **Google OAuth 2.0**: Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL=http://localhost:5000/api/auth/google/callback` in Google Cloud Console & `.env`.
- **Email Verification / Reset**: Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`. In development without SMTP, links are logged cleanly to the backend terminal.
- **GIF Search**: Set `GIPHY_API_KEY` or `TENOR_API_KEY`.
- **WebRTC TURN**: Set `TURN_SERVER_URL`, `TURN_USERNAME`, `TURN_PASSWORD` for reliable calls across strict NATs.
- **LiveKit SFU (Group Video Scale)**: Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
- **Object Storage (Production)**: Local validated disk storage is active by default under `uploads/`. Configure `S3_*` or `CLOUDINARY_*` env vars when migrating to cloud storage.

## Documentation

See [API_DOCS.md](./API_DOCS.md) for REST endpoint specs, Socket.IO event contracts, security model, and deployment notes.
