import type { Call, Conversation, Message, UserStatus } from '@prisma/client';

export type PublicUser = {
  id: string;
  displayName: string;
  username: string | null;
  email?: string | null;
  avatar: string | null;
  bio?: string;
  statusMessage?: string;
  status: UserStatus;
  lastSeen: Date | null;
  isOnlineHidden?: boolean;
};

export type FullAttachment = {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  duration: number | null;
  width: number | null;
  height: number | null;
  thumbnailUrl: string | null;
  waveform: unknown;
};

export type FullMessage = Omit<Message, 'createdAt' | 'updatedAt' | 'editedAt' | 'deletedAt'> & {
  createdAt: Date | string;
  updatedAt: Date | string;
  editedAt: Date | string | null;
  deletedAt: Date | string | null;
  sender: PublicUser;
  receiver: PublicUser | null;
  replyTo?: {
    id: string;
    content: string;
    type: Message['type'];
    senderId: string;
    sender: { id: string; displayName: string };
    deletedAt: Date | string | null;
    attachments?: { url: string; fileName: string; mimeType: string }[];
  } | null;
  attachments: FullAttachment[];
  reactions: { id: string; userId: string; emoji: string }[];
  receipts: { userId: string; status: 'SENT' | 'DELIVERED' | 'READ'; deliveredAt: Date | string | null; readAt: Date | string | null }[];
};

export type Ack<T> = (
  r: { success: true; data: T } | { success: false; error: string; code?: string }
) => void;

export interface ClientToServerEvents {
  'conversation:join': (p: { conversationId: string }, a?: Ack<true>) => void;
  'conversation:leave': (p: { conversationId: string }) => void;
  'conversation:create': (p: { receiverId: string }, a: Ack<Conversation>) => void;
  'message:send': (
    p: {
      conversationId: string;
      receiverId?: string | null;
      type?: Message['type'];
      content: string;
      replyToId?: string;
      forwardedFromId?: string;
      metadata?: Record<string, unknown>;
      attachments?: Omit<FullAttachment, 'id'>[];
    },
    a: Ack<FullMessage>
  ) => void;
  'message:delivered': (p: { messageId: string }, a?: Ack<true>) => void;
  'message:read': (p: { conversationId: string }, a?: Ack<true>) => void;
  'message:edit': (p: { messageId: string; content: string }, a: Ack<FullMessage>) => void;
  'message:delete': (p: { messageId: string; scope?: 'ME' | 'EVERYONE' }, a: Ack<{ id: string; scope: 'ME' | 'EVERYONE'; message?: FullMessage }>) => void;
  'message:bulk-delete': (p: { messageIds: string[]; scope?: 'ME' | 'EVERYONE' }, a: Ack<{ count: number; removedIds: string[] }>) => void;
  'message:view-once-opened': (p: { messageId: string; conversationId: string }) => void;
  'message:react': (p: { messageId: string; emoji: string }, a: Ack<FullMessage>) => void;
  'message:pin': (p: { messageId: string; pinned: boolean }, a: Ack<FullMessage>) => void;
  'typing:start': (p: { conversationId: string; state?: 'TYPING' | 'RECORDING' }) => void;
  'typing:stop': (p: { conversationId: string }) => void;
  'presence:heartbeat': () => void;
  'presence:visibility': (p: { visible: boolean }) => void;
  'presence:refresh': () => void;
  'call:initiate': (p: { receiverId?: string; groupId?: string; conversationId?: string; type: 'VOICE' | 'VIDEO' }, a: Ack<Call>) => void;
  'call:accept': (p: { callId: string }, a: Ack<Call>) => void;
  'call:reject': (p: { callId: string }, a: Ack<Call>) => void;
  'call:end': (p: { callId: string }, a?: Ack<Call>) => void;
  'call:join-group': (p: { callId: string }, a: Ack<Call>) => void;
  'call:leave-group': (p: { callId: string }, a?: Ack<true>) => void;
  'webrtc:offer': (p: { callId: string; targetId: string; sdp: RTCSessionDescriptionInit }) => void;
  'webrtc:answer': (p: { callId: string; targetId: string; sdp: RTCSessionDescriptionInit }) => void;
  'webrtc:ice-candidate': (p: { callId: string; targetId: string; candidate: RTCIceCandidateInit }) => void;
}

export interface ServerToClientEvents {
  'presence:updated': (p: { userId: string; status: UserStatus; lastSeen: Date | null; isOnlineHidden: boolean }) => void;
  'message:new': (m: FullMessage) => void;
  'message:sent': (m: FullMessage) => void;
  'message:updated': (m: FullMessage) => void;
  'message:deleted': (p: { messageId: string; conversationId: string; scope: 'ME' | 'EVERYONE'; message?: FullMessage }) => void;
  'message:view-once-opened': (p: { messageId: string; conversationId: string; userId: string }) => void;
  'conversation:deleted': (p: { conversationId: string }) => void;
  'message:reaction': (m: FullMessage) => void;
  'message:pinned': (m: FullMessage) => void;
  'message:delivered': (p: { messageId: string; conversationId: string; userId: string; deliveredAt: Date }) => void;
  'message:read': (p: { messageId: string; conversationId: string; userId: string; readAt: Date }) => void;
  'typing:start': (p: { conversationId: string; userId: string; displayName: string; state: 'TYPING' | 'RECORDING' }) => void;
  'typing:stop': (p: { conversationId: string; userId: string }) => void;
  'group:created': (p: { groupId: string; conversationId: string }) => void;
  'group:member-added': (p: { groupId: string; conversationId: string; userId: string }) => void;
  'group:member-removed': (p: { groupId: string; conversationId: string; userId: string }) => void;
  'group:updated': (p: { groupId: string; conversationId: string }) => void;
  'notification:new': (p: { id: string; type: string; title: string; body: string; data?: unknown; createdAt: Date }) => void;
  'call:incoming': (p: { call: Call; caller: PublicUser; groupName?: string }) => void;
  'call:accepted': (p: { call: Call }) => void;
  'call:rejected': (p: { call: Call }) => void;
  'call:ended': (p: { call: Call }) => void;
  'call:history-updated': (p: { call: Call }) => void;
  'call:group-participant': (p: { callId: string; user: PublicUser; action: 'joined' | 'left' }) => void;
  'webrtc:offer': (p: { callId: string; fromId: string; sdp: RTCSessionDescriptionInit }) => void;
  'webrtc:answer': (p: { callId: string; fromId: string; sdp: RTCSessionDescriptionInit }) => void;
  'webrtc:ice-candidate': (p: { callId: string; fromId: string; candidate: RTCIceCandidateInit }) => void;
}
