import { api } from './api';
import type { Message } from '../types';

function decodePublicKey(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const bytes = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return Uint8Array.from(bytes, (c) => c.charCodeAt(0));
}

export async function enablePushNotifications(): Promise<'enabled' | 'local-only' | 'denied' | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported';
  if (await Notification.requestPermission() !== 'granted') return 'denied';
  const { publicKey } = await api<{ publicKey: string | null }>('/push/config');
  if (!publicKey || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'local-only';
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription() ??
    await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodePublicKey(publicKey) });
  await api('/push/subscribe', { method: 'POST', body: JSON.stringify(subscription.toJSON()) });
  localStorage.setItem('relay-push-subscribed', '1');
  return 'enabled';
}

export async function disablePushForLogout() {
  localStorage.removeItem('relay-push-subscribed');
  if (!('serviceWorker' in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await api('/push/subscribe', { method: 'DELETE', body: JSON.stringify({ endpoint: subscription.endpoint }) }).catch(() => null);
  await subscription.unsubscribe().catch(() => false);
}

export async function showBrowserMessage(message: Message, preview: boolean) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const options: NotificationOptions = {
    body: preview ? (message.content || `Sent a ${message.type.toLowerCase()}`) : 'New message on Relay',
    tag: message.id,
    data: { conversationId: message.conversationId },
  };
  try {
    const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration('/') : undefined;
    if (registration) await registration.showNotification(message.sender.displayName, options);
    else new Notification(message.sender.displayName, options);
  } catch { /* Browser may restrict notifications in this context. */ }
}
