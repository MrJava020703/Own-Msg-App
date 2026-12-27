import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

// Ensure upload directories exist
const subdirs = ['images', 'videos', 'audio', 'voice', 'documents', 'stickers', 'avatars', 'stories', 'music'];
for (const dir of subdirs) {
  fs.mkdirSync(path.join(env.UPLOAD_PATH, dir), { recursive: true });
}

const ALLOWED_MIME_TYPES: Record<string, { ext: string; folder: string; category: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE' }> = {
  // Images
  'image/jpeg': { ext: '.jpg', folder: 'images', category: 'IMAGE' },
  'image/jpg': { ext: '.jpg', folder: 'images', category: 'IMAGE' },
  'image/png': { ext: '.png', folder: 'images', category: 'IMAGE' },
  'image/webp': { ext: '.webp', folder: 'images', category: 'IMAGE' },
  'image/gif': { ext: '.gif', folder: 'images', category: 'IMAGE' },
  // Videos
  'video/mp4': { ext: '.mp4', folder: 'videos', category: 'VIDEO' },
  'video/webm': { ext: '.webm', folder: 'videos', category: 'VIDEO' },
  'video/quicktime': { ext: '.mov', folder: 'videos', category: 'VIDEO' },
  // Audio / Voice
  'audio/mpeg': { ext: '.mp3', folder: 'audio', category: 'AUDIO' },
  'audio/mp3': { ext: '.mp3', folder: 'audio', category: 'AUDIO' },
  'audio/wav': { ext: '.wav', folder: 'audio', category: 'AUDIO' },
  'audio/ogg': { ext: '.ogg', folder: 'audio', category: 'AUDIO' },
  'audio/webm': { ext: '.webm', folder: 'voice', category: 'VOICE' },
  'audio/mp4': { ext: '.m4a', folder: 'audio', category: 'AUDIO' },
  'audio/x-m4a': { ext: '.m4a', folder: 'audio', category: 'AUDIO' },
  'audio/aac': { ext: '.aac', folder: 'audio', category: 'AUDIO' },
  // Documents
  'application/pdf': { ext: '.pdf', folder: 'documents', category: 'FILE' },
  'application/msword': { ext: '.doc', folder: 'documents', category: 'FILE' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: '.docx', folder: 'documents', category: 'FILE' },
  'application/vnd.ms-excel': { ext: '.xls', folder: 'documents', category: 'FILE' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: '.xlsx', folder: 'documents', category: 'FILE' },
  'application/zip': { ext: '.zip', folder: 'documents', category: 'FILE' },
  'application/x-zip-compressed': { ext: '.zip', folder: 'documents', category: 'FILE' },
  'text/plain': { ext: '.txt', folder: 'documents', category: 'FILE' },
};

export function classifyMime(mimeType: string) {
  return ALLOWED_MIME_TYPES[mimeType.toLowerCase().split(';')[0].trim()];
}

export function sanitizeFileName(name: string): string {
  return path
    .basename(name)
    .replace(/[^\w.\- ()]/g, '_')
    .slice(0, 120);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const info = classifyMime(file.mimetype);
    if (!info) {
      return cb(new AppError(400, 'UNSUPPORTED_FILE', `Unsupported file type: ${file.mimetype}`), '');
    }
    const requestedFolder = typeof req.query.purpose === 'string' ? req.query.purpose : '';
    const allowedFolders = ['avatars', 'stories', 'stickers', 'music', 'voice'];
    const folder = allowedFolders.includes(requestedFolder) ? requestedFolder : info.folder;
    cb(null, path.join(env.UPLOAD_PATH, folder));
  },
  filename: (_req, file, cb) => {
    const info = classifyMime(file.mimetype);
    const ext = info?.ext ?? path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 8);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: env.MAX_UPLOAD_SIZE_BYTES,
    files: 5,
  },
  fileFilter: (_req, file, cb) => {
    if (!classifyMime(file.mimetype)) {
      return cb(new AppError(400, 'UNSUPPORTED_FILE', `File type not allowed: ${file.mimetype}`));
    }
    cb(null, true);
  },
});

export function publicUploadUrl(filePath: string): string {
  const rel = path.relative(env.UPLOAD_PATH, filePath).split(path.sep).join('/');
  return `/uploads/${rel}`;
}
