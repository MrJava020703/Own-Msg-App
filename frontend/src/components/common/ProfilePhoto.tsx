import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Avatar } from './UI';
import { resolveMediaUrl } from '../../services/api';
import type { UserStatus } from '../../types';

export function ProfilePhoto({ name, src, size = 'md', className = '', status, showStatus = false }: {
  name: string; src?: string | null; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; className?: string;
  status?: UserStatus; showStatus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!src) return <Avatar name={name} size={size} className={className} status={status} showStatus={showStatus} />;
  return <>
    <button type="button" aria-label={`Open ${name}'s profile photo`} onClick={() => setOpen(true)} className={`block shrink-0 ${className}`}>
      <Avatar name={name} src={src} size={size} status={status} showStatus={showStatus} />
    </button>
    {open && createPortal(
      <div role="dialog" aria-modal="true" aria-label="Profile photo" onClick={() => setOpen(false)}
        className="fixed inset-0 z-[160] bg-black/95 flex items-center justify-center p-4">
        <button type="button" aria-label="Close profile photo" onClick={() => setOpen(false)}
          className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white"><X className="w-5 h-5" /></button>
        <img src={resolveMediaUrl(src)} alt={`${name}'s profile photo`} onClick={(e) => e.stopPropagation()}
          className="max-w-full max-h-[90dvh] object-contain rounded-xl" />
      </div>, document.body
    )}
  </>;
}
