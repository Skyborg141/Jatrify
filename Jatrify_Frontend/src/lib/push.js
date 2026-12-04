// Phone/desktop notifications and "install the app".
import { api, API_BASE } from "./api";

export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
}

const keyBytes = (b64) => {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

async function tellWorker(reg, inbox) {
  const sw = reg.active || reg.waiting || reg.installing || (await navigator.serviceWorker.ready).active;
  if (sw) sw.postMessage({ type: "push-config", api: API_BASE, inbox });
}

// "on" | "off" | "blocked" | "unsupported"
export async function pushStatus() {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  return sub && Notification.permission === "granted" ? "on" : "off";
}

export async function enablePush(email) {
  if (!pushSupported()) throw new Error("This browser can't show notifications. On iPhone, add Jatrify to your Home Screen first.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications are blocked. Allow them in your browser's site settings.");
  const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  const { publicKey } = await api("/push/key");
  if (!publicKey) throw new Error("Notifications aren't set up on the server yet.");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const { inboxId } = await api("/push/subscribe", { method: "POST", body: { email, subscription: sub.toJSON() } });
  await tellWorker(reg, inboxId);
}

export async function disablePush(email) {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (!sub) return;
  await api("/push/unsubscribe", { method: "POST", body: { email, endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}

// The browser's "Install app" prompt, kept until the user asks for it
let deferredPrompt = null;
const listeners = new Set();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; listeners.forEach((l) => l()); });
  window.addEventListener("appinstalled", () => { deferredPrompt = null; listeners.forEach((l) => l()); });
}
export const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const canPromptInstall = () => !!deferredPrompt;
export const onInstallChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export async function promptInstall() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  listeners.forEach((l) => l());
  return outcome === "accepted";
}
