export type UserStatus = 'ONLINE' | 'OFFLINE' | 'AWAY' | 'IN_CALL';
export type LastSeenPrivacy = 'EVERYONE' | 'CONTACTS' | 'NOBODY';
export type StoryPrivacy = 'EVERYONE' | 'CONTACTS' | 'SELECTED' | 'EXCLUDE';
export type ThemePreference = 'DARK' | 'LIGHT' | 'SYSTEM';
export type FontSizePreference = 'SMALL' | 'MEDIUM' | 'LARGE';
export type MemberRole = 'OWNER' | 'ADMIN' | 'MEMBER';
export type MessageType =
  | 'TEXT'
  | 'EMOJI'
  | 'STICKER'
  | 'GIF'
  | 'IMAGE'
  | 'VIDEO'
  | 'AUDIO'
  | 'VOICE'
  | 'FILE'
  | 'MUSIC'
  | 'STORY_REPLY'
  | 'CALL'
  | 'SYSTEM';

export interface UserSettings {
  id: string;
  showOnlineStatus: boolean;
  showLastSeen: LastSeenPrivacy;
  readReceiptsEnabled: boolean;
  typingIndicatorsEnabled: boolean;
  storyPrivacy: StoryPrivacy;
  storyAllowedUserIds?: string[];
  storyHiddenUserIds?: string[];
  theme: ThemePreference;
  chatWallpaper: string;
  fontSize: FontSizePreference;
  enterToSend: boolean;
  messagePreviews: boolean;
  mediaAutoDownload: boolean;
  notifyMessages: boolean;
  notifyCalls: boolean;
  notifyGroups: boolean;
  notifyStories: boolean;
  notifySounds: boolean;
  autoLockMinutes: number;
}

export interface User {
  id: string;
  displayName: string;
  username?: string | null;
  email?: string | null;
  avatar?: string | null;
  bio?: string;
  statusMessage?: string;
  status: UserStatus;
  lastSeen?: string | null;
  isOnlineHidden?: boolean;
}

export interface AuthUser extends User {
  email: string | null;
  emailVerified: boolean;
  phone?: string | null;
  website?: string;
  location?: string;
  createdAt: string;
  settings: UserSettings | null;
  hasPassword: boolean;
  hasChatLockPin: boolean;
  connectedProviders: { provider: string; email: string | null; connectedAt: string }[];
}

export interface Attachment {
  id: string;
  url: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  thumbnailUrl?: string | null;
  waveform?: number[] | null;
}

export interface MessageReceipt {
  userId: string;
  status: 'SENT' | 'DELIVERED' | 'READ';
  deliveredAt?: string | null;
  readAt?: string | null;
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  receiverId?: string | null;
  type: MessageType;
  content: string;
  metadata?: Record<string, any> | null;
  replyToId?: string | null;
  replyTo?: {
    id: string;
    content: string;
    type: MessageType;
    senderId: string;
    sender: { id: string; displayName: string };
    deletedAt?: string | null;
    attachments?: { url: string; fileName: string; mimeType: string }[];
  } | null;
  forwardedFromId?: string | null;
  isPinned?: boolean;
  createdAt: string;
  updatedAt?: string;
  editedAt?: string | null;
  deletedAt?: string | null;
  sender: User;
  receiver?: User | null;
  attachments: Attachment[];
  reactions: { id: string; userId: string; emoji: string }[];
  receipts: MessageReceipt[];
}

export interface GroupSummary {
  id: string;
  name: string;
  description: string;
  avatar?: string | null;
  isPublic: boolean;
  requireApproval: boolean;
  onlyAdminsMessage: boolean;
  createdById: string;
  _count?: { members: number };
}

export interface GroupInvitation {
  id: string;
  groupId: string;
  token: string;
  url: string;
  expiresAt?: string | null;
  maxUses?: number | null;
  useCount: number;
  isRevoked: boolean;
  createdAt: string;
}

export interface GroupDetail extends GroupSummary {
  myRole: MemberRole | null;
  conversation?: { id: string; pinnedMessageId?: string | null } | null;
  members: {
    id: string;
    userId: string;
    role: MemberRole;
    status: 'ACTIVE' | 'PENDING' | 'REMOVED';
    joinedAt: string;
    user: User;
  }[];
  invitations: GroupInvitation[];
}

export interface Conversation {
  id: string;
  type: 'PRIVATE' | 'GROUP';
  groupId?: string | null;
  group?: GroupSummary | null;
  pinnedMessageId?: string | null;
  createdAt: string;
  updatedAt: string;
  isArchived?: boolean;
  isMuted?: boolean;
  isPinned?: boolean;
  isLocked?: boolean;
  isBlocked?: boolean;
  blockedByMe?: boolean;
  myRole?: MemberRole;
  unreadCount?: number;
  participants: { userId: string; role: MemberRole; joinedAt: string; user: User }[];
  messages: Message[];
}

export interface StoryItem {
  id: string;
  userId: string;
  type: 'IMAGE' | 'VIDEO' | 'TEXT';
  mediaUrl?: string | null;
  content?: string | null;
  backgroundColor?: string | null;
  textColor?: string | null;
  privacy: StoryPrivacy;
  expiresAt: string;
  createdAt: string;
  viewCount?: number;
  viewedByMe: boolean;
  reactions: { userId: string; emoji: string }[];
}

export interface StoryGroup {
  user: User;
  stories: StoryItem[];
  hasUnviewed: boolean;
}

export interface StickerItem {
  id: string;
  name: string;
  category: string;
  imageUrl: string;
  isAnimated: boolean;
  isCustom: boolean;
  isFavorite: boolean;
}

export interface GifItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
}

export interface Track {
  id: string;
  playlistId?: string;
  title: string;
  artist: string;
  album?: string | null;
  url: string;
  coverUrl?: string | null;
  duration?: number | null;
  source: 'UPLOAD' | 'LINK' | 'PREVIEW';
}

export interface Playlist {
  id: string;
  name: string;
  description?: string | null;
  coverUrl?: string | null;
  tracks: Track[];
}

export interface CallRecord {
  id: string;
  conversationId?: string | null;
  callerId: string;
  receiverId?: string | null;
  groupId?: string | null;
  type: 'VOICE' | 'VIDEO';
  isGroup: boolean;
  status: string;
  startedAt?: string | null;
  endedAt?: string | null;
  duration?: number | null;
  createdAt: string;
  caller?: User;
  receiver?: User | null;
  group?: { id: string; name: string; avatar?: string | null } | null;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, any> | null;
  isRead: boolean;
  createdAt: string;
}

export interface MentionData {
  userId?: string;
  username: string;
  displayName: string;
  isEveryone?: boolean;
}

export interface CommunitySummary {
  id: string;
  name: string;
  description: string;
  avatar?: string | null;
  category: string;
  isPublic: boolean;
  requireApproval: boolean;
  createdById: string;
  createdAt: string;
  memberCount: number;
  groupCount: number;
  myRole: MemberRole | null;
  myStatus: 'ACTIVE' | 'PENDING' | 'REMOVED' | null;
}

export interface CommunityDetail extends Omit<CommunitySummary, 'memberCount' | 'groupCount'> {
  members: {
    id: string;
    userId: string;
    role: MemberRole;
    status: 'ACTIVE' | 'PENDING' | 'REMOVED';
    joinedAt: string;
    user: User;
  }[];
  groups: (GroupSummary & { conversation?: { id: string } | null })[];
  invitations: { id: string; token: string; url: string; useCount: number; expiresAt?: string | null }[];
}
