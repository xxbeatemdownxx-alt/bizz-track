// Lock-screen notification while the timer runs. Web apps cannot show a live, ticking Live Activity,
// so this posts one ordinary notification ("On the clock since 7:02 AM") and removes it on Stop.
// Works on iPhone (iOS 16.4+) only when the app is opened from the Home Screen. No server is involved.
import { formatClock } from './hours';
import type { RunningTimer } from './types';

const TAG = 'timesheet-timer';

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

/** Must be called straight from a tap (iPhone only asks then). */
export function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return Promise.resolve('unsupported');
  if (Notification.permission !== 'default') return Promise.resolve(Notification.permission);
  return Notification.requestPermission();
}

function minutesOfDay(d: Date) {
  return d.getHours() * 60 + d.getMinutes();
}

export async function showTimerNotification(timer: RunningTimer, clientName?: string) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.ready;
  const started = formatClock(minutesOfDay(new Date(timer.startedAt)));
  const body = [timer.note || clientName, 'Tap to open and stop the timer.'].filter(Boolean).join('\n');
  await reg.showNotification(`⏱ On the clock since ${started}`, {
    body,
    tag: TAG,
    icon: './icon-192.png',
    badge: './icon-192.png',
    data: { url: './' },
  });
}

export async function clearTimerNotification() {
  if (!notificationsSupported()) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    for (const n of await reg.getNotifications({ tag: TAG })) n.close();
  } catch {
    /* nothing to clear */
  }
}

/** If the timer is running but its notification was swiped away, put it back. */
export async function restoreTimerNotification(timer: RunningTimer | undefined, clientName?: string) {
  if (!timer || !notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    if ((await reg.getNotifications({ tag: TAG })).length === 0) await showTimerNotification(timer, clientName);
  } catch {
    /* ignore */
  }
}
