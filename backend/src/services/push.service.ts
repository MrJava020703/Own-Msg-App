import { sendNotification } from 'web-push';
import { env } from '../config/env.js';
import { prisma } from '../config/database.js';
import type { NotificationType } from '@prisma/client';

export const pushConfigured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);

export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    const hosts = ['fcm.googleapis.com', 'push.services.mozilla.com', 'web.push.apple.com', 'notify.windows.com'];
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      hosts.some((host) => url.hostname === host || url.hostname.endsWith('.' + host));
  } catch { return false; }
}

export async function sendBrowserPush(userId: string, type: NotificationType, title: string, body: string, data: unknown) {
  if (!pushConfigured) return;
  const [settings, subscriptions] = await Promise.all([
    prisma.userSettings.findUnique({ where: { userId } }),
    prisma.pushSubscription.findMany({ where: { userId } }),
  ]);
  if ((type === 'MESSAGE' || type === 'MENTION') && settings?.notifyMessages === false) return;
  if (type === 'GROUP_MESSAGE' && settings?.notifyGroups === false) return;
  if (type === 'CALL_MISSED' && settings?.notifyCalls === false) return;
  const payload = JSON.stringify({ title, body: settings?.messagePreviews === false ? 'New activity on Relay' : body, data });
  await Promise.all(subscriptions.filter((s) => isPushEndpoint(s.endpoint)).map((s) =>
    sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
      vapidDetails: { subject: env.VAPID_SUBJECT!, publicKey: env.VAPID_PUBLIC_KEY!, privateKey: env.VAPID_PRIVATE_KEY! },
      TTL: 60,
    }).catch(() => undefined)
  ));
}
