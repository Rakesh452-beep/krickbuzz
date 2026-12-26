"use client";

export type WicketAlert = {
  title: string;
  body: string;
  tag: string;
  url: string;
};

export async function registerPwa(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

export function pushSupportMessage(): string | null {
  if (typeof window === "undefined") return "Notifications are only available in the browser.";
  if (!window.isSecureContext) {
    return "Wicket alerts need HTTPS (or localhost). Open Krikbuzz over HTTPS to enable push notifications.";
  }
  if (typeof Notification === "undefined") return "This browser does not support notifications.";
  if (!("serviceWorker" in navigator) || typeof PushManager === "undefined") {
    return "This browser does not support Web Push notifications.";
  }
  return null;
}

function normalizeKey(key: unknown): string {
  if (typeof key === "string") return key.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const bytes = key instanceof ArrayBuffer
    ? new Uint8Array(key)
    : ArrayBuffer.isView(key)
      ? new Uint8Array(key.buffer, key.byteOffset, key.byteLength)
      : null;
  if (!bytes) return "";
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function subscriptionMatchesKey(sub: PushSubscription, publicKey: string): boolean {
  const current = normalizeKey(sub.options?.applicationServerKey);
  const expected = normalizeKey(publicKey);
  return Boolean(current && expected && current === expected);
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeToPush(publicKey: string): Promise<PushSubscription> {
  if (!("serviceWorker" in navigator) || typeof PushManager === "undefined") {
    throw new Error("This browser does not support Web Push notifications.");
  }
  const reg = await registerPwa();
  if (!reg) throw new Error("Could not register the offline service worker.");
  const active = await navigator.serviceWorker.ready;
  const existing = await active.pushManager.getSubscription();
  if (existing) {
    if (subscriptionMatchesKey(existing, publicKey)) return existing;
    // Server VAPID key changed: replace the stale subscription.
    await existing.unsubscribe().catch(() => {});
  }
  try {
    return await active.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
    });
  } catch (err: any) {
    if (err?.name === "NotAllowedError") {
      throw new Error("Notifications are blocked for this site. Allow them in browser site settings and try again.");
    }
    throw new Error(err?.message || "Could not create a push subscription.");
  }
}

export async function unsubscribeFromPush(): Promise<void> {
  const reg = await registerPwa();
  if (!reg) return;
  try {
    const sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch {}
}

export async function showWicketNotification(alert: WicketAlert): Promise<void> {
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(alert.title, {
      body: alert.body,
      tag: alert.tag,
      icon: "/icon.svg",
      data: { url: alert.url },
    });
    return;
  } catch (err) {
    console.error("[push] could not show wicket notification", err);
  }
  try {
    new Notification(alert.title, { body: alert.body, tag: alert.tag, icon: "/icon.svg" });
  } catch (err) {
    console.error("[push] browser notification fallback failed", err);
  }
}
