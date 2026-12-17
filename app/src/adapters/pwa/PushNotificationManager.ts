/**
 * @file PushNotificationManager.ts
 * @description W3C Web Push and notification alert manager for Tappy Heroes Companion PWA.
 * Dispatches audit ready reminders, milestone unlock notifications, and Hub status alerts.
 */

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: Record<string, any>;
}

export class PushNotificationManager {
  private static instance: PushNotificationManager | null = null;

  public static getInstance(): PushNotificationManager {
    if (!this.instance) {
      this.instance = new PushNotificationManager();
    }
    return this.instance;
  }

  public isSupported(): boolean {
    return 'Notification' in window && 'serviceWorker' in navigator;
  }

  public getPermission(): NotificationPermission {
    if (!('Notification' in window)) return 'denied';
    return Notification.permission;
  }

  public async requestPermission(): Promise<NotificationPermission> {
    if (!('Notification' in window)) return 'denied';
    const permission = await Notification.requestPermission();
    return permission;
  }

  public async dispatchLocalNotification(payload: PushNotificationPayload): Promise<boolean> {
    if (!this.isSupported() || this.getPermission() !== 'granted') {
      console.log('[Push Notification Mock/Fallback]', payload.title, payload.body);
      return false;
    }

    try {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(payload.title, {
        body: payload.body,
        icon: payload.icon || '/icons/icon-192x192.png',
        badge: payload.badge || '/icons/icon-192x192.png',
        tag: payload.tag || 'kidoji-alert',
        data: payload.data
      });
      return true;
    } catch (e) {
      // Fallback to standard Notification constructor
      new Notification(payload.title, {
        body: payload.body,
        icon: payload.icon || '/icons/icon-192x192.png'
      });
      return true;
    }
  }
}
