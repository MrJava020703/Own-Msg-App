# Relay API & Socket.IO Documentation

Base URL: `http://localhost:5000/api`  
All authenticated routes require a valid `relay_access` HTTP-only cookie (or `Authorization: Bearer <token>` header). Responses follow:

```json
{ "success": true, "data": { ... } }
{ "success": false, "error": { "code": "ERROR_CODE", "message": "Human-readable error" } }
```

## REST Endpoints

### Authentication (`/api/auth`)
| Method | Path | Description |
| --- | --- | --- |
| GET | `/config` | Returns whether Google OAuth is enabled |
| GET | `/check-username?username=` | Live username availability check |
| GET | `/check-email?email=` | Live email availability check |
| POST | `/register` | Register account, hash password (bcrypt 12), set cookies, send verification |
| POST | `/login` | Sign in with email OR username + password |
| POST | `/refresh` | Rotate refresh token cookie and issue new access cookie |
| POST | `/logout` | Revoke active session and clear cookies |
| GET | `/me` | Get authenticated user profile, settings, and connected providers |
| POST | `/verify-email` | Verify email or email-change token |
| POST | `/resend-verification` | Resend verification email |
| POST | `/forgot-password` | Request password reset email (non-enumerating response) |
| POST | `/reset-password` | Reset password and revoke all existing sessions |
| POST | `/change-password` | Change password (requires current password if set) |
| GET | `/sessions` | List active device sessions |
| DELETE | `/sessions/:id` | Revoke a specific device session |
| POST | `/google` | Google OAuth via ID token (supports secure account linking) |
| GET | `/google/start` | Start Google OAuth 2.0 redirect flow with CSRF state cookie |
| GET | `/google/callback` | Exchange code, link/create user, redirect to `/app` |

### Users, Contacts, Blocking & Reports
- `GET /users/search?q=` — Search users by name, `@username`, or email (blocked users excluded, presence sanitized)
- `GET /users/:id` — Public profile (respects online/last-seen privacy)
- `PATCH /users/profile` — Update display name, username, bio, phone, avatar
- `POST /users/request-email-change` — Sends verification token to new email
- `DELETE /users/me` — Soft-deactivate account & revoke sessions
- `GET / POST /users/contacts`, `DELETE /contacts/:userId`
- `GET / POST /blocked`, `DELETE /blocked/:userId`
- `POST /reports` — Report user, message, or group

### Conversations & Chat Lock
- `GET /conversations?filter=active|archived|locked|all`
- `POST /conversations` — Get or create private chat (`{ receiverId }`)
- `GET /conversations/:id` — Details (`423 CHAT_LOCKED` if locked and not unlocked)
- `PATCH /conversations/:id/preferences` — `{ isArchived, isMuted, isPinned }`
- `DELETE /conversations/:id` — Clear chat history for current user
- `GET /conversations/:id/media?kind=media|files|music|all`
- `GET /conversations/:id/pinned`
- `GET /conversations/:id/search?q=`
- `GET /chat-lock/status`
- `POST /chat-lock/pin` — Set or change 4–8 digit PIN (bcrypt-hashed)
- `POST /chat-lock/unlock` — Verify PIN and issue short-lived `relay_lock` HTTP-only cookie
- `POST /chat-lock/relock` — Clear unlock cookie immediately
- `POST /chat-lock/recover` — Recover PIN using account password
- `POST / DELETE /conversations/:id/lock`

### Messages & Uploads
- `GET /conversations/:id/messages?cursor=&limit=40` (alias `GET /messages/:conversationId`)
- `POST /messages`
- `PATCH /messages/:id` — Edit own text message
- `DELETE /messages/:id?scope=ME|EVERYONE`
- `POST /messages/:id/reactions` — Toggle emoji reaction
- `POST /messages/:id/forward` — Forward to another conversation
- `POST /messages/:id/pin` — Pin / unpin
- `POST /uploads?purpose=avatars|stories|stickers|music|voice` — Validated multipart upload (max 50MB default)

### Groups & Invitations
- `POST /groups` — Create group & linked group conversation
- `GET / PATCH / DELETE /groups/:id`
- `POST /groups/:id/members` — Add members
- `DELETE /groups/:id/members/:userId` — Remove member or leave group
- `PATCH /groups/:id/members/:userId/role` — Promote/demote admin
- `POST /groups/:id/members/:userId/approve` — Approve/reject pending invite join
- `POST /groups/:id/invitations` — Generate token link (expiry, max uses)
- `DELETE /groups/:id/invitations/:invitationId` — Revoke link
- `GET /groups/invite/:token/preview` — Public preview card
- `POST /groups/join/:token` — Join group via invite link

### Stories, Stickers, GIFs, Music, Calls, Notifications & Settings
- `GET / POST /stories`, `POST /stories/:id/view`, `GET /stories/:id/views`, `POST /stories/:id/react`, `DELETE /stories/:id`
- `GET / POST /stickers`, `POST /stickers/:id/favorite`
- `GET /gifs/trending`, `GET /gifs/search?q=`
- `GET / POST /music/playlists`, `DELETE /music/playlists/:id`, `POST /music/playlists/:id/tracks`, `DELETE /music/tracks/:id`, `GET /music/recent`, `POST /music/share`
- `GET /calls/config` (STUN/TURN + LiveKit status), `GET /calls` (call history)
- `GET /notifications`, `POST /notifications/read`, `POST /push/subscribe`
- `GET /settings`, `PATCH /settings/privacy`, `PATCH /settings/appearance`, `PATCH /settings/notifications`

## Socket.IO Events

Every connection is authenticated via the `relay_access` HTTP-only cookie during handshake (`io.use`).

### Client → Server
- `conversation:join`, `conversation:leave`, `conversation:create`
- `message:send`, `message:delivered`, `message:read`, `message:edit`, `message:delete`, `message:react`, `message:pin`
- `typing:start` (`{ conversationId, state: 'TYPING' | 'RECORDING' }`), `typing:stop`
- `presence:heartbeat`
- `call:initiate`, `call:accept`, `call:reject`, `call:end`, `call:join-group`, `call:leave-group`
- `webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`

### Server → Client
- `presence:updated` (filtered per viewer according to privacy settings!)
- `message:new`, `message:sent`, `message:updated`, `message:deleted`, `message:reaction`, `message:pinned`, `message:delivered`, `message:read`
- `typing:start`, `typing:stop`
- `group:created`, `group:member-added`, `group:member-removed`, `group:updated`
- `notification:new`
- `call:incoming`, `call:accepted`, `call:rejected`, `call:ended`, `call:group-participant`
- `webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`

## Production Deployment Checklist

1. Serve both API and frontend over **HTTPS** (`SECURE_COOKIES` enables automatically when `NODE_ENV=production`).
2. Set strong unique `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (32+ bytes).
3. Configure managed **TURN** credentials for reliable WebRTC calls across NAT/firewalls.
4. Run `prisma db push` (or `prisma migrate deploy`) and `npm run prisma:seed -w backend`.
5. Build with `npm run build` and serve `backend/dist/server.js` behind Nginx/Caddy with WebSocket upgrade headers.
6. Set `CLIENT_URL` and `PUBLIC_APP_URL` to your production HTTPS origin.
