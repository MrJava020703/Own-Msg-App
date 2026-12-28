import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

// Ensure local upload directories exist (used only when STORAGE_DRIVER=local or serving legacy files)
const subdirs = ['images', 'videos', 'audio', 'voice', 'documents', 'stickers', 'avatars', 'stories', 'music'];
for (const dir of subdirs) {
  fs.mkdirSync(path.join(env.UPLOAD_PATH, dir), { recursive: true });
}

const ALLOWED_MIME_TYPES: Record<
  string,
  { ext: string; folder: string; category: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE' }
> = {
  'image/jpeg': { ext: '.jpg', folder: 'images', category: 'IMAGE' },
  'image/jpg': { ext: '.jpg', folder: 'images', category: 'IMAGE' },
  'image/png': { ext: '.png', folder: 'images', category: 'IMAGE' },
  'image/webp': { ext: '.webp', folder: 'images', category: 'IMAGE' },
  'image/gif': { ext: '.gif', folder: 'images', category: 'IMAGE' },
  'video/mp4': { ext: '.mp4', folder: 'videos', category: 'VIDEO' },
  'video/webm': { ext: '.webm', folder: 'videos', category: 'VIDEO' },
  'video/quicktime': { ext: '.mov', folder: 'videos', category: 'VIDEO' },
  'audio/mpeg': { ext: '.mp3', folder: 'audio', category: 'AUDIO' },
  'audio/mp3': { ext: '.mp3', folder: 'audio', category: 'AUDIO' },
  'audio/wav': { ext: '.wav', folder: 'audio', category: 'AUDIO' },
  'audio/ogg': { ext: '.ogg', folder: 'audio', category: 'AUDIO' },
  'audio/webm': { ext: '.webm', folder: 'voice', category: 'VOICE' },
  'audio/mp4': { ext: '.m4a', folder: 'audio', category: 'AUDIO' },
  'audio/x-m4a': { ext: '.m4a', folder: 'audio', category: 'AUDIO' },
  'audio/aac': { ext: '.aac', folder: 'audio', category: 'AUDIO' },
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

const diskStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const info = classifyMime(file.mimetype);
    if (!info) {
      return cb(new AppError(400, 'UNSUPPORTED_FILE', `Unsupported file type: ${file.mimetype}`), '');
    }
    const requestedFolder = typeof req.query.purpose === 'string' ? req.query.purpose : '';
    const allowedFolders = ['avatars', 'stories', 'stickers', 'music', 'voice', 'communities'];
    const folder = allowedFolders.includes(requestedFolder) ? requestedFolder : info.folder;
    const target = path.join(env.UPLOAD_PATH, folder);
    fs.mkdirSync(target, { recursive: true });
    cb(null, target);
  },
  filename: (_req, file, cb) => {
    const info = classifyMime(file.mimetype);
    const ext = info?.ext ?? path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 8);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const fileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
  if (!classifyMime(file.mimetype)) {
    return cb(new AppError(400, 'UNSUPPORTED_FILE', `File type not allowed: ${file.mimetype}`));
  }
  cb(null, true);
};

// Always use memory storage when STORAGE_DRIVER=db so files persist permanently in Neon PostgreSQL!
export const uploadMiddleware = multer({
  storage: env.STORAGE_DRIVER === 'db' ? multer.memoryStorage() : diskStorage,
  limits: {
    fileSize: Math.min(env.MAX_UPLOAD_SIZE_BYTES, env.STORAGE_DRIVER === 'db' ? 20 * 1024 * 1024 : env.MAX_UPLOAD_SIZE_BYTES),
    files: 5,
  },
  fileFilter,
});

export function publicUploadUrl(filePath: string): string {
  const rel = path.relative(env.UPLOAD_PATH, filePath).split(path.sep).join('/');
  return `/uploads/${rel}`;
}

export async function persistUploadedFile(
  uploaderId: string,
  file: Express.Multer.File,
  opts: { purpose?: string; isViewOnce?: boolean; expiresAt?: Date | null } = {}
) {
  const info = classifyMime(file.mimetype);
  const safeName = sanitizeFileName(file.originalname);
  const purpose = (opts.purpose || 'general').slice(0, 40);

  if (env.STORAGE_DRIVER === 'db' || opts.isViewOnce || purpose === 'stories') {
    const rawBuf = file.buffer ?? (file.path ? fs.readFileSync(file.path) : Buffer.alloc(0));
    const dataBytes = new Uint8Array(rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength)) as Uint8Array<ArrayBuffer>;
    if (file.path && (opts.isViewOnce || purpose === 'stories')) {
      fs.unlink(file.path, () => null);
    }
    const asset = await prisma.mediaAsset.create({
      data: {
        uploaderId,
        fileName: safeName,
        mimeType: file.mimetype.split(';')[0].trim(),
        fileSize: dataBytes.byteLength,
        purpose,
        data: dataBytes,
        isViewOnce: Boolean(opts.isViewOnce),
        expiresAt: opts.expiresAt ?? null,
      },
      select: { id: true, fileName: true, mimeType: true, fileSize: true, isViewOnce: true },
    });

    return {
      assetId: asset.id,
      url: asset.isViewOnce ? `/api/media/view-once/${asset.id}` : `/api/media/${asset.id}`,
      fileName: asset.fileName,
      mimeType: asset.mimeType,
      fileSize: asset.fileSize,
      category: info?.category ?? 'FILE',
      isViewOnce: asset.isViewOnce,
    };
  }

  return {
    assetId: null,
    url: publicUploadUrl(file.path),
    fileName: safeName,
    mimeType: file.mimetype,
    fileSize: file.size,
    category: info?.category ?? 'FILE',
    isViewOnce: false,
  };
}
