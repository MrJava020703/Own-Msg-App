export const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:5000';

export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

let refreshPromise: Promise<boolean> | null = null;

export async function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    const refresh = () => fetch(`${API_BASE}/api/auth/refresh`, {
      method: 'POST', credentials: 'include',
    }).then((r) => r.ok);
    // Cookie rotation is shared by every tab on this origin.
    refreshPromise = (async () => navigator.locks
      ? await navigator.locks.request('relay-session-refresh', refresh)
      : await refresh())()
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function api<T>(path: string, init?: RequestInit, retry = true): Promise<T> {
  const res = await fetch(`${API_BASE}/api${path}`, {
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (res.status === 401 && retry &&
      (!path.startsWith('/auth/') || path === '/auth/me' || path.startsWith('/auth/sessions'))) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      return api<T>(path, init, false);
    }
  }

  if (!res.ok || !json?.success) {
    throw new ApiError(
      res.status,
      json?.error?.code ?? 'REQUEST_FAILED',
      json?.error?.message ?? 'Request failed. Please try again.'
    );
  }

  return json.data as T;
}

export function uploadFileWithProgress(
  file: File,
  purpose?: 'avatars' | 'stories' | 'stickers' | 'music' | 'voice' | 'communities',
  onProgress?: (pct: number) => void,
  opts?: { isViewOnce?: boolean }
): Promise<{
  assetId?: string | null;
  url: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  category: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'VOICE' | 'FILE';
  isViewOnce?: boolean;
}> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const qs = new URLSearchParams();
    if (purpose) qs.set('purpose', purpose);
    if (opts?.isViewOnce) qs.set('viewOnce', 'true');
    const query = qs.toString() ? `?${qs.toString()}` : '';
    xhr.open('POST', `${API_BASE}/api/uploads${query}`);
    xhr.withCredentials = true;

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && json.success) {
          resolve(json.data);
        } else {
          reject(new ApiError(xhr.status, json.error?.code ?? 'UPLOAD_FAILED', json.error?.message ?? 'Upload failed'));
        }
      } catch {
        reject(new ApiError(xhr.status, 'UPLOAD_FAILED', 'Upload failed'));
      }
    };

    xhr.onerror = () => reject(new ApiError(0, 'NETWORK_ERROR', 'Network error during upload'));

    const fd = new FormData();
    fd.append('file', file);
    xhr.send(fd);
  });
}
