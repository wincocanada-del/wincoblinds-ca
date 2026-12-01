// src/lib/desktopNotifications.js
var cacheName = "winco-desktop-notifications-v1";
var scope = new URL("/app/", location.origin).href;
var marker = new URL("push-device", scope).href;
function desktopPushSupported() {
  return /Windows|Win32/i.test(navigator.userAgentData?.platform || navigator.platform) && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && "caches" in window && Boolean(navigator.locks);
}
function watchDesktopInbox(setOpen, inbox) {
  if (!desktopPushSupported()) return;
  const show = (event) => {
    if (event.data?.type === "winco-open-notifications") {
      setOpen(true);
      inbox.current?.load();
    }
  };
  navigator.serviceWorker.addEventListener("message", show);
  const url = new URL(location.href);
  if (url.searchParams.get("notifications") === "1") {
    url.searchParams.delete("notifications");
    history.replaceState(history.state, "", url);
    setOpen(true);
  }
  return () => navigator.serviceWorker.removeEventListener("message", show);
}
var exclusive = (action) => navigator.locks.request(cacheName, action);
async function binding() {
  const cache = await caches.open(cacheName);
  return (await cache.match(marker))?.json();
}
async function subscription() {
  const reg = await navigator.serviceWorker.getRegistration(scope);
  return reg?.scope === scope ? reg.pushManager.getSubscription() : null;
}
async function forgetLocal() {
  await caches.delete(cacheName);
  const sub = await subscription();
  if (sub) await sub.unsubscribe();
}
async function resetDesktopNotifications(account) {
  if (!desktopPushSupported()) return;
  await exclusive(async () => {
    const saved = await binding();
    if (saved?.account === account) await forgetLocal();
  });
}
async function desktopEnabled(account) {
  return exclusive(async () => {
    const saved = await binding();
    if (saved && saved.account !== account) await forgetLocal();
    return saved?.account === account && Notification.permission === "granted" && Boolean(await subscription());
  });
}
async function changeDesktopPush(client, account, enabled) {
  if (enabled && await Notification.requestPermission() !== "granted") {
    throw new Error("Allow notifications for this site in your browser to turn them on.");
  }
  return exclusive(async () => {
    const saved = await binding();
    if (!enabled) {
      if (saved?.account !== account) return;
      await forgetLocal();
      const { error: error2 } = await client.rpc("winco_push_disable", { device: saved.device });
      if (error2) throw new Error("Turned off on this PC. The server could not confirm removal.");
      return;
    }
    if (saved && saved.account !== account) await forgetLocal();
    const { data: key, error } = await client.rpc("winco_push_public_key");
    if (error || !key) throw new Error("Desktop notifications are unavailable. Try again shortly.");
    const reg = await navigator.serviceWorker.register(new URL("desktop-push.js", scope), { scope });
    await navigator.serviceWorker.ready;
    const bytes = Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
    let sub = await reg.pushManager.getSubscription();
    if (sub && !saved) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    const { keys } = sub.toJSON();
    const result = await client.rpc("winco_push_register", { expected_account: account, url: sub.endpoint, client_key: keys.p256dh, auth_key: keys.auth });
    if (result.error || !result.data) throw new Error("Could not connect this PC. Try again after signing in.");
    await (await caches.open(cacheName)).put(marker, new Response(JSON.stringify({ account, device: result.data })));
  });
}

// live:react
import { i as load } from "./react-vendor-BwdJZ8ar.js";
var { useState, useEffect } = load();

// live:../lib/supabaseClient
import { n } from "./supabaseClient-861959cc8493ed46.js";

// live:react/jsx-runtime
import { t as load2 } from "./react-vendor-BwdJZ8ar.js";
var { jsx, jsxs } = load2();

// src/components/DesktopNotifications.jsx
function DesktopNotifications({ account }) {
  const [enabled, setEnabled] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    desktopEnabled(account).then((on) => {
      if (active) setEnabled(on);
    }, () => {
      if (active) setMessage("Desktop notifications are unavailable in this browser.");
    });
    return () => {
      active = false;
    };
  }, [account]);
  const toggle = async () => {
    setBusy(true);
    setMessage("");
    try {
      await changeDesktopPush(n, account, !enabled);
      setEnabled(!enabled);
    } catch (error) {
      setMessage(error.message || "Could not update desktop notifications.");
      setEnabled(await desktopEnabled(account).catch(() => false));
    } finally {
      setBusy(false);
    }
  };
  return /* @__PURE__ */ jsxs("div", { className: "notification-desktop", children: [
    /* @__PURE__ */ jsx("button", { type: "button", disabled: busy || enabled === null, "aria-pressed": Boolean(enabled), onClick: toggle, children: busy ? "Updating\u2026" : enabled ? "Turn off desktop notifications" : "Turn on desktop notifications" }),
    message && /* @__PURE__ */ jsx("p", { role: "status", children: message })
  ] });
}
export {
  DesktopNotifications as Control,
  changeDesktopPush,
  desktopEnabled,
  desktopPushSupported,
  resetDesktopNotifications,
  watchDesktopInbox
};
