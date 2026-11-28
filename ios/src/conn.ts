/**
 * The connection to the active Mac, shared by every screen: the PWA's own Link (app/src/link.js)
 * and E2E code (shared/e2e.js), unchanged, running on QuickJS. Supports multiple paired Macs in
 * nsh Storage under key "herdr-relay" while staying backward-compatible with the single-Mac shape,
 * and watches terminal state transitions across paired Macs to post native iOS notifications.
 */
import "./shim";
import { batch, effect, host, lifecycle, signal, Storage } from "nsh";
import { b64, boxKeysFromSecret, decodePairLink, newBoxKeys, unb64 } from "../../shared/e2e.js";
import { Link } from "../../app/src/link.js";
import { KIND_TEXT } from "./inbox";
import { LanDuo } from "./lan-duo";
import { initIosMetrics, onAppLifecycle, resetIosMetrics, watchActiveLink } from "./metrics";
export { flushMetrics, recordOp, termDrawn, termOpening, termOutputArrived, termRpcOpened, termTyped, termWebReady } from "./metrics";

export type Terminal = {
  address: string; program?: string; app?: string; icon?: string; where?: string; cwd?: string;
  state?: "blocked" | "working" | "done" | "idle" | "error"; kind?: string; msg?: string;
  statusMs?: number | null; cols: number; rows: number;
};
export type Space = { id: string; name?: string; folder?: string; tabs: { id: string; name?: string; terminals: string[] }[] };
export type List = { core?: string; terminals: Terminal[]; layout: Space[]; icons?: Record<string, any> };
export type Saved = { relay: string; desktopId: string; desktopKey: string; desktopName?: string; deviceSecret: string; pairedAt?: number; lan?: string[] };

const KEY = "herdr-relay";
export const status = signal<string>("idle"); // idle | connecting | offline | ready | error
export const connVia = signal<"direct" | "relay">("relay");
export const macStatuses = signal<Record<string, string>>({}); // desktopId -> status
export const problem = signal<string>("");
export const sas = signal<string>("");
export const paired = signal<Saved | null>(null);
export const desktops = signal<Saved[]>([]);
export const addingMac = signal<boolean>(false);
export const list = signal<List>({ terminals: [], layout: [] });
/** Every paired Mac's last terminal list (desktopId -> list), active and background: the home's Mac cards count from it. */
export const lists = signal<Record<string, List>>({});
export const info = signal<any>(null);
export const activeTermAddress = signal<string | null>(null);
/** +1 each time the link is ready on a new connection (with `status`, in one batch): streams on the old one are gone. */
export const linkEpoch = signal(0);
export const notifyPermission = signal<"prompt" | "granted" | "denied">("prompt");
export const notifyEnabled = signal<boolean>(false);

/** Events for the open terminal page: { ev: 'out' | 'size' | 'closed', s, ... } */
let onStream: ((msg: any) => void) | null = null;
export const setStreamListener = (fn: ((msg: any) => void) | null) => { onStream = fn; };
export const clearStreamListener = (expected: (msg: any) => void) => {
  if (onStream === expected) onStream = null;
};

let link: any = null;
const bgLinks = new Map<string, { link: any; timer: any }>();

// ---- Persistent & E2E-synced diagnostic logger (writes to iOS herdr-ios.log + Mac ios-client.log)
type LogEntry = { ts: number; level: "info" | "warn" | "error"; event: string; detail: Record<string, any> };
const pendingLogs: LogEntry[] = [];
let loggingGuard = false;

function safeDetailString(detail?: Record<string, any>): string {
  if (!detail) return "";
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

export function clientLog(level: "info" | "warn" | "error", event: string, detail: Record<string, any> = {}) {
  if (loggingGuard) return;
  loggingGuard = true;
  try {
    const entry: LogEntry = { ts: Date.now(), level, event, detail };
    const detailStr = safeDetailString(detail);
    if (host.available()) {
      try {
        host.post("log.write", { level, event, detail: detailStr });
      } catch {}
    }
    // link.status, not the status() signal: a log call must not subscribe the calling effect.
    if (link?.status === "ready") {
      try {
        link.notify("client.log", entry);
      } catch {}
    } else {
      if (pendingLogs.length >= 200) pendingLogs.shift();
      pendingLogs.push(entry);
    }
  } finally {
    loggingGuard = false;
  }
}

function flushPendingLogs() {
  if (link?.status !== "ready" || !pendingLogs.length) return;
  const batchEntries = pendingLogs.splice(0, 100);
  for (const entry of batchEntries) {
    try {
      link.notify("client.log", entry);
    } catch {}
  }
}

const origWarn = console.warn?.bind(console);
const origError = console.error?.bind(console);
console.warn = (...args: any[]) => {
  origWarn?.(...args);
  clientLog("warn", "console.warn", { msg: args.map((a) => String(a)).join(" ").slice(0, 500) });
};
console.error = (...args: any[]) => {
  origError?.(...args);
  clientLog("error", "console.error", { msg: args.map((a) => String(a)).join(" ").slice(0, 500) });
};
(globalThis as any).onerror = (msg: any, src?: any, line?: any, col?: any, err?: any) => {
  clientLog("error", "js.onerror", {
    msg: String(msg ?? ""),
    src: String(src ?? ""),
    line,
    col,
    stack: String(err?.stack ?? "").slice(0, 800),
  });
};
(globalThis as any).onunhandledrejection = (ev: any) => {
  const reason = ev?.reason;
  clientLog("error", "js.unhandledrejection", {
    msg: String(reason?.message ?? reason ?? ""),
    stack: String(reason?.stack ?? "").slice(0, 800),
  });
};

const TRACKED_RPC = new Set([
  "files.roots", "files.list", "files.open", "files.slice",
  "term.open", "term.close", "term.new", "voice.done", "image.put", "file.put",
]);

const RPC_SUMMARIZERS: Record<string, (p: any, res: any, ms: number) => Record<string, any> | null> = {
  "term.open": (p, res, ms) => ({
    address: p?.address, fit: p?.fit ?? null, lead: p?.lead,
    s: res?.s, cols: res?.cols, rows: res?.rows, sized: res?.sized, ms,
  }),
  "files.open": (p, res, ms) => ({ rootId: p?.rootId, path: p?.path, kind: res?.kind, size: res?.size, total: res?.total ?? res?.rawTotal, truncated: res?.truncated, ms }),
  "files.list": (p, res, ms) => ({ rootId: p?.rootId, path: p?.path, items: res?.items?.length ?? 0, ms }),
  "files.slice": (p, res, ms) => ((p?.offset ?? 0) !== 0 && !res?.eof && ms <= 1000
    ? null
    : { previewId: p?.previewId, offset: p?.offset, len: res?.length, total: res?.total, eof: res?.eof, ms }),
};

function summarizeRpcResult(m: string, p: any, res: any, ms: number): Record<string, any> | null {
  const fn = RPC_SUMMARIZERS[m];
  return fn ? fn(p, res, ms) : { p, ms };
}

export const rpc = async (m: string, p: any = {}, ms?: number) => {
  if (!link) {
    clientLog("warn", "rpc.no_link", { m });
    throw new Error("Not connected");
  }
  const t0 = Date.now();
  try {
    const res = await link.rpc(m, p, ms);
    if (TRACKED_RPC.has(m)) {
      const summary = summarizeRpcResult(m, p, res, Date.now() - t0);
      if (summary) clientLog("info", `rpc.${m}`, summary);
    }
    return res;
  } catch (err: any) {
    clientLog("error", `rpc.${m}.err`, {
      p: m === "upload.put" ? { offset: p?.offset, total: p?.total } : p,
      err: String(err?.message ?? err),
      ms: Date.now() - t0,
    });
    throw err;
  }
};
export const notify = (m: string, p: object = {}) => link?.notify(m, p);

function setMacList(desktopId: string, l: List) {
  lists.set({ ...lists(), [desktopId]: l });
}

function setMacStatus(desktopId: string, st: string) {
  const cur = macStatuses();
  if (cur[desktopId] === st) return;
  macStatuses.set({ ...cur, [desktopId]: st });
}

// ---- Native iOS Notification Bridge & Agent Status Watcher (matching host/notify.js)
type WatchedEntry = { state?: string | null; workingSince?: number; label: string };
const watchedByMac = new Map<string, Map<string, WatchedEntry>>();
const MIN_RUN_MS = 10_000;

function termLabel(t: Partial<Terminal>) {
  return [t.app || t.program, t.where].filter(Boolean).join(" · ") || t.address || "Terminal";
}

async function postLocalNotification(payload: { title: string; body: string; tag: string; desktopId: string; address: string }) {
  if (!host.available() || !notifyEnabled() || notifyPermission() !== "granted") return;
  // Skip banner if the user is actively looking at this exact terminal on the active Mac in foreground
  if (
    lifecycle() === "active" &&
    paired()?.desktopId === payload.desktopId &&
    activeTermAddress() === payload.address
  ) {
    return;
  }
  try {
    await host.call("notify.send", payload);
  } catch {}
}

function observeTerminals(desktopId: string, desktopName: string | undefined, terminals: Terminal[]) {
  const hostSuffix = desktops().length > 1 ? ` · ${desktopName || "Mac"}` : "";
  const prevMap = watchedByMac.get(desktopId);
  const now = Date.now();

  if (!prevMap) {
    // First snapshot for this Mac: seed current states without firing notifications for existing states
    const seeded = new Map<string, WatchedEntry>();
    for (const t of terminals) {
      seeded.set(t.address, {
        state: t.state ?? null,
        workingSince: t.state === "working" ? now : undefined,
        label: termLabel(t),
      });
    }
    watchedByMac.set(desktopId, seeded);
    return;
  }

  const nextMap = new Map<string, WatchedEntry>();
  const currentAddrs = new Set<string>();

  for (const t of terminals) {
    currentAddrs.add(t.address);
    const prev = prevMap.get(t.address);
    const was = prev?.state ?? null;
    const is = t.state ?? null;
    const label = termLabel(t);

    let workingSince = prev?.workingSince;
    if (is === "working" && was !== "working") {
      workingSince = now;
    } else if (is !== "working") {
      workingSince = undefined;
    }
    nextMap.set(t.address, { state: is, workingSince, label });

    if (is === was || !is) continue;

    if (is === "blocked") {
      const what = KIND_TEXT[t.kind ?? ""] ?? "Needs you";
      postLocalNotification({
        title: `${what}${hostSuffix}`,
        body: [label, t.msg].filter(Boolean).join(" — ").slice(0, 160),
        tag: `need-${desktopId}-${t.address}`,
        desktopId,
        address: t.address,
      });
    } else if (is === "error") {
      postLocalNotification({
        title: `Error${hostSuffix}`,
        body: [label, t.msg].filter(Boolean).join(" — ").slice(0, 160),
        tag: `err-${desktopId}-${t.address}`,
        desktopId,
        address: t.address,
      });
    } else if (is === "done" && was === "working") {
      const ranMs = prev?.workingSince ? now - prev.workingSince : MIN_RUN_MS;
      if (ranMs >= MIN_RUN_MS || lifecycle() !== "active" || paired()?.desktopId !== desktopId) {
        postLocalNotification({
          title: `Done${hostSuffix}`,
          body: label,
          tag: `done-${desktopId}-${t.address}`,
          desktopId,
          address: t.address,
        });
      }
    }
  }

  // Check if an agent terminal exited
  for (const [addr, prev] of prevMap.entries()) {
    if (!currentAddrs.has(addr) && prev.state && prev.state !== "idle") {
      postLocalNotification({
        title: `Exited${hostSuffix}`,
        body: prev.label,
        tag: `exit-${desktopId}-${addr}`,
        desktopId,
        address: addr,
      });
    }
  }

  watchedByMac.set(desktopId, nextMap);
}

export async function refreshNotifyStatus() {
  if (!host.available()) return notifyPermission();
  try {
    const r = await host.call<{ permission: "prompt" | "granted" | "denied" }>("notify.status");
    if (r?.permission) notifyPermission.set(r.permission);
  } catch {}
  return notifyPermission();
}

export async function enableNotifications(): Promise<boolean> {
  if (!host.available()) return false;
  const r = await host.call<{ granted: boolean; permission: "prompt" | "granted" | "denied" }>("notify.request");
  const granted = Boolean(r?.granted);
  notifyPermission.set(r?.permission ?? (granted ? "granted" : "denied"));
  notifyEnabled.set(granted);
  await saveAll(paired(), desktops());
  return granted;
}

export async function disableNotifications() {
  notifyEnabled.set(false);
  await saveAll(paired(), desktops());
}

export async function sendTestNotification() {
  if (!host.available()) throw new Error("Notifications aren't supported here");
  if (notifyPermission() !== "granted") {
    const ok = await enableNotifications();
    if (!ok) throw new Error("Notifications are off. Turn them on in Settings ▸ Herdr ▸ Notifications");
  } else if (!notifyEnabled()) {
    notifyEnabled.set(true);
    await saveAll(paired(), desktops());
  }
  const active = paired();
  const firstAddr = list().terminals[0]?.address ?? "";
  await host.call("notify.send", {
    title: `Needs approval · ${active?.desktopName || "Mac"}`,
    body: "claude · herdr-anywhere — tap to open this terminal",
    tag: `test-${Date.now()}`,
    desktopId: active?.desktopId ?? "",
    address: firstAddr,
  });
}

export async function consumePendingNotificationTap(): Promise<{ desktopId?: string; address?: string } | null> {
  if (!host.available()) return null;
  try {
    const tap = await host.call<{ desktopId?: string; address?: string } | null>("notify.consumeTap");
    if (tap && tap.address) return tap;
  } catch {}
  return null;
}

const CHUNK = 48 * 1024;

/** Upload raw bytes to the Mac in 48 KB E2E chunks. Returns the upload id. */
async function uploadBytes(bytes: Uint8Array, mime: string): Promise<string> {
  if (!bytes.length) throw new Error("The file is empty");
  let id: string | null = null;
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    const r = await rpc("upload.put", { id, offset, total: bytes.length, mime, data: b64(bytes.subarray(offset, offset + CHUNK)) });
    id = r.id;
  }
  return id as string;
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/**
 * A picked image → a file beside the terminal on the Mac (upload.put in chunks, then image.put).
 * Returns the path on the Mac.
 */
export async function sendImage(file: Blob & { name?: string }, address: string, name?: string) {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("Image is over 8 MB");
  return sendImageBytes(new Uint8Array(await file.arrayBuffer()), file.type || "image/jpeg", address, name || file.name || "image");
}

/** An image's bytes (a paste: no file) → a file beside the terminal on the Mac. Returns the path on the Mac. */
export async function sendImageBytes(bytes: Uint8Array, mime: string, address: string, name: string) {
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error("Image is over 8 MB");
  const id = await uploadBytes(bytes, mime);
  const { path } = await rpc("image.put", { id, address, name }, 30_000);
  return path as string;
}

/**
 * Any picked file (up to 8 MB) → uploaded in E2E chunks → `file.put` beside the terminal on Mac.
 * Returns the path on the Mac.
 */
export async function sendFile(file: Blob & { name?: string }, address: string, name?: string) {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("File is over 8 MB");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error("File is over 8 MB");
  const mime = file.type || "application/octet-stream";
  const fileName = name || file.name || "file";
  const id = await uploadBytes(bytes, mime);
  try {
    const { path } = await rpc("file.put", { id, address, name: fileName }, 30_000);
    return path as string;
  } catch (err: any) {
    if (String(err?.message ?? "").includes("未知方法 file.put")) {
      if (/^image\//.test(mime)) {
        const { path } = await rpc("image.put", { id, address, name: fileName }, 30_000);
        return path as string;
      }
      rpc("upload.drop", { id }).catch(() => {});
      throw new Error("Update Herdr on the Mac to upload files");
    }
    throw err;
  }
}

/**
 * Recorded audio (base64 from Swift host) → uploaded in chunks → Volcengine flash ASR on the Mac.
 */
export async function transcribeAudio(b64Data: string, mime: string, address: string): Promise<{ text: string; ms?: number }> {
  const bytes = unb64(b64Data);
  if (!bytes.length) throw new Error("Didn't hear anything. Hold and speak again");
  const id = await uploadBytes(bytes, mime || "audio/mp4");
  return await rpc("voice.done", { id, address }, 70_000);
}

async function saveAll(active: Saved | null, all: Saved[]) {
  if (!active || !all.length) {
    await Storage.removeItem(KEY);
    for (const bg of bgLinks.values()) {
      clearTimeout(bg.timer);
      bg.link?.close();
    }
    bgLinks.clear();
    batch(() => { paired.set(null); desktops.set([]); addingMac.set(false); macStatuses.set({}); lists.set({}); });
    return;
  }
  await Storage.setItem(KEY, JSON.stringify({ ...active, desktops: all, push: notifyEnabled() }));
  batch(() => { paired.set(active); desktops.set(all); });
  syncBackgroundLinks(active.desktopId, all);
}

function upsertDesktop(entry: Saved): Saved[] {
  const cur = desktops().filter((d) => d.desktopId !== entry.desktopId);
  return [entry, ...cur];
}

function syncBackgroundLinks(activeId: string | undefined, all: Saved[]) {
  // Close background links that are no longer secondary Macs
  const keepIds = new Set(all.filter((d) => d.desktopId !== activeId).map((d) => d.desktopId));
  for (const [id, bg] of bgLinks.entries()) {
    if (!keepIds.has(id)) {
      clearTimeout(bg.timer);
      bg.link?.close();
      bgLinks.delete(id);
    }
  }
  // Open background watcher links for secondary paired Macs so their online status and notifications stay live
  for (const d of all) {
    if (d.desktopId === activeId || bgLinks.has(d.desktopId)) continue;
    const entry = { link: null as any, timer: null as any };
    const bl = new Link({
      relay: d.relay,
      desktopId: d.desktopId,
      desktopKey: d.desktopKey,
      deviceKeys: boxKeysFromSecret(unb64(d.deviceSecret)),
    });
    entry.link = bl;
    bgLinks.set(d.desktopId, entry);

    const pollBgList = async () => {
      if (bgLinks.get(d.desktopId)?.link !== bl) return;
      try {
        const res = (await bl.rpc("terminals.list")) as List;
        if (Array.isArray(res?.terminals)) {
          setMacList(d.desktopId, res);
          observeTerminals(d.desktopId, d.desktopName, res.terminals);
        }
      } catch {}
    };

    bl.addEventListener("status", (e: any) => {
      if (bgLinks.get(d.desktopId)?.link === bl) {
        setMacStatus(d.desktopId, e.detail.status);
      }
    });
    bl.addEventListener("ready", () => {
      if (bgLinks.get(d.desktopId)?.link === bl) {
        setMacStatus(d.desktopId, "ready");
        pollBgList();
      }
    });
    bl.addEventListener("ev", (e: any) => {
      if (bgLinks.get(d.desktopId)?.link !== bl) return;
      if (e.detail?.ev === "terminals") {
        clearTimeout(entry.timer);
        entry.timer = setTimeout(pollBgList, 200);
      }
    });
  }
}

/**
 * Coalesces overlapping async refreshes so at most one request is in flight at a time, collapsing
 * any burst of triggers into a single trailing follow-up call.
 */
export function coalesceAsync(run: () => Promise<void>, canRetry: () => boolean = () => true) {
  let inFlight = false;
  let dirty = false;
  let cancelled = false;
  let current: Promise<void> | null = null;

  const trigger = (): Promise<void> => {
    if (cancelled) return Promise.resolve();
    if (inFlight) {
      dirty = true;
      return current ?? Promise.resolve();
    }
    inFlight = true;
    current = (async () => {
      try {
        await run();
      } finally {
        inFlight = false;
        current = null;
        const again = dirty && !cancelled && canRetry();
        dirty = false;
        if (again) trigger();
      }
    })();
    return current;
  };

  return {
    trigger,
    cancel() { cancelled = true; },
  };
}

let refreshTimer: any = null;
const refreshLoader = coalesceAsync(async () => {
  try {
    const res = (await rpc("terminals.list")) as List;
    list.set(res);
    const cur = paired();
    if (cur && Array.isArray(res?.terminals)) {
      setMacList(cur.desktopId, res);
      observeTerminals(cur.desktopId, cur.desktopName, res.terminals);
    }
  } catch { /* next terminals event or reconnect will refresh */ }
}, () => link?.status === "ready");
export const refresh = () => refreshLoader.trigger();

function start(saved: Saved, pair?: { token: string; name: string }) {
  // Ensure no background link is open for the Mac becoming primary
  const existingBg = bgLinks.get(saved.desktopId);
  if (existingBg) {
    clearTimeout(existingBg.timer);
    existingBg.link?.close();
    bgLinks.delete(saved.desktopId);
  }
  link?.close();
  problem.set("");
  sas.set("");
  connVia.set("relay");
  const relayLink = new Link({
    relay: saved.relay,
    desktopId: saved.desktopId,
    desktopKey: saved.desktopKey,
    deviceKeys: boxKeysFromSecret(unb64(saved.deviceSecret)),
    pair,
  });
  const l = pair
    ? relayLink
    : new LanDuo(relayLink, {
        cachedLan: saved.lan,
        onLanUrls(urls) {
          const cur = paired();
          if (!cur || cur.desktopId !== saved.desktopId) return;
          const next = { ...cur, lan: urls };
          saveAll(next, upsertDesktop(next)).catch(() => {});
        },
      });
  link = l;
  watchActiveLink(l);
  console.log(`link: start ${pair ? "pairing" : "resume"} → ${saved.relay} desktop ${saved.desktopId}`);
  l.addEventListener("status", (e: any) => {
    if (link === l) {
      const nextStatus = e.detail?.status ?? l.status;
      batch(() => {
        status.set(nextStatus);
        connVia.set((l as any).via === "direct" ? "direct" : "relay");
        if (nextStatus === "ready") linkEpoch.set(linkEpoch() + 1);
      });
      if (nextStatus === "ready" || nextStatus === "connecting") problem.set("");
      setMacStatus(saved.desktopId, nextStatus);
    }
  });
  l.addEventListener("confirm", (e: any) => {
    if (link === l) sas.set(e.detail.sas);
  });
  l.addEventListener("ready", async (e: any) => {
    if (link !== l) return;
    const r = e.detail;
    const via = (l as any).via === "direct" ? "direct" : "relay";
    setMacStatus(saved.desktopId, "ready");
    batch(() => {
      connVia.set(via);
      info.set(r);
      sas.set("");
      problem.set("");
      addingMac.set(false);
    });
    const lanList = Array.isArray(r.lan) ? r.lan : saved.lan;
    const updated: Saved = {
      ...saved,
      desktopName: r.desktopName || saved.desktopName,
      pairedAt: saved.pairedAt ?? Date.now(),
      ...(lanList?.length ? { lan: lanList } : { lan: undefined }),
    };
    const all = upsertDesktop(updated);
    if (pair || saved.desktopName !== r.desktopName || !paired() || JSON.stringify(saved.lan ?? []) !== JSON.stringify(lanList ?? [])) {
      await saveAll(updated, all);
    } else {
      syncBackgroundLinks(updated.desktopId, all);
    }
    refresh();
    flushPendingLogs();
    clientLog("info", "link.ready", { desktopId: saved.desktopId, desktopName: updated.desktopName, via });
    // After pairing succeeds on plain relayLink, upgrade to LanDuo right away if Mac advertised LAN.
    if (pair && lanList?.length) {
      start(updated);
    }
  });
  l.addEventListener("fatal", async (e: any) => {
    if (link !== l) return;
    console.warn(`link: fatal ${JSON.stringify(e.detail)}`);
    problem.set(e.detail.message ?? e.detail.code);
    if (["unknown-device", "revoked"].includes(e.detail.code)) {
      const rest = desktops().filter((d) => d.desktopId !== saved.desktopId);
      if (rest.length) {
        await saveAll(rest[0], rest);
        start(rest[0]);
      } else {
        await saveAll(null, []);
      }
    }
  });
  l.addEventListener("ev", (e: any) => {
    if (link !== l) return;
    const msg = e.detail;
    if (msg.ev === "terminals") {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refresh, 150);
    } else {
      onStream?.(msg);
    }
  });
}

/** Called once at startup: reconnect to the saved Mac, if any, and sync notification state. */
export async function boot() {
  const perm = await refreshNotifyStatus();
  const raw = await Storage.getItem(KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.push === "boolean") {
      notifyEnabled.set(parsed.push && perm === "granted");
    } else if (perm === "granted") {
      notifyEnabled.set(true);
    }
    const all: Saved[] = Array.isArray(parsed.desktops) && parsed.desktops.length
      ? parsed.desktops
      : parsed.desktopId ? [parsed] : [];
    const active = all.find((d) => d.desktopId === parsed.desktopId) ?? all[0] ?? null;
    if (active) {
      batch(() => { desktops.set(all); paired.set(active); });
      start(active);
      syncBackgroundLinks(active.desktopId, all);
    }
  } catch {}
}

/** Pair with a link from `wayne-herdr-mods pair`. Reuses the phone's device key across Macs. */
export async function pairWith(text: string, deviceName: string) {
  const offer = decodePairLink(text.trim());
  if (offer.e && offer.e < Date.now()) throw new Error("This pairing link has expired. Open pairing again in Herdr.app on the Mac");
  const secret = paired()?.deviceSecret ?? desktops()[0]?.deviceSecret ?? b64(newBoxKeys().secretKey);
  const saved: Saved = {
    relay: offer.r,
    desktopId: offer.i,
    desktopKey: offer.k,
    desktopName: offer.n,
    deviceSecret: secret,
    pairedAt: Date.now(),
  };
  start(saved, { token: offer.t, name: deviceName });
}

/** Cancel an in-progress pairing and return to the previous Mac if one is saved. */
export function cancelPair() {
  sas.set("");
  problem.set("");
  addingMac.set(false);
  const cur = paired();
  if (cur) start(cur);
  else { link?.close(); link = null; status.set("idle"); }
}

/** Switch to another paired Mac. */
export async function switchDesktop(desktopId: string) {
  const target = desktops().find((d) => d.desktopId === desktopId);
  if (!target) return;
  if (paired()?.desktopId === desktopId && status() === "ready") return;
  batch(() => {
    status.set("connecting");
    list.set({ terminals: [], layout: [] });
    info.set(null);
    problem.set("");
  });
  const all = upsertDesktop(target);
  await saveAll(target, all);
  start(target);
}

/** Forget a paired Mac (default: the active one). Switches to the next Mac if any remain. */
export async function forget(desktopId?: string) {
  const targetId = desktopId ?? paired()?.desktopId;
  if (!targetId) return;
  const isCurrent = paired()?.desktopId === targetId;
  if (isCurrent) {
    try { await rpc("device.forget"); } catch {}
    link?.close();
    link = null;
  } else {
    const bg = bgLinks.get(targetId);
    if (bg) {
      try { await bg.link?.rpc("device.forget"); } catch {}
      clearTimeout(bg.timer);
      bg.link?.close();
      bgLinks.delete(targetId);
    }
  }
  watchedByMac.delete(targetId);
  const { [targetId]: _gone, ...keptLists } = lists();
  lists.set(keptLists);
  const rest = desktops().filter((d) => d.desktopId !== targetId);
  if (rest.length) {
    const next = isCurrent ? rest[0] : (paired() ?? rest[0]);
    await saveAll(next, rest);
    if (isCurrent) {
      batch(() => { status.set("connecting"); list.set({ terminals: [], layout: [] }); info.set(null); });
      start(next);
    }
  } else {
    resetIosMetrics();
    batch(() => { status.set("idle"); list.set({ terminals: [], layout: [] }); info.set(null); });
    await saveAll(null, []);
  }
}

/** Back in the foreground: check all sockets now instead of waiting for a timer. */
let lastWakeAt = 0;
export const wake = () => {
  const now = Date.now();
  if (now - lastWakeAt < 300) return;
  lastWakeAt = now;
  link?.wake();
  for (const bg of bgLinks.values()) bg.link?.wake?.();
};
initIosMetrics({ log: clientLog, fg: () => lifecycle() === "active" });
// On every screen (and with none): the sockets are checked as soon as the app is active again.
effect(() => {
  const st = lifecycle();
  if (st === "active") wake();
  onAppLifecycle(st);
});

// ---- Low-bandwidth 63 KB (multiple of 3 bytes) slice streaming for File / Video / QuickLook preview
const SLICE_ALIGNED_BYTES = 63 * 1024; // 64,512 bytes: divisible by 3 so base64 slices concatenate without padding
const dataUrlCache = new Map<string, string>();
const nativeFileCache = new Map<string, string>(); // previewId -> safeName

export async function fetchPreviewDataUrl(
  previewId: string,
  mime: string,
  total: number,
  onProgress?: (loaded: number, total: number) => void,
): Promise<string> {
  const cached = dataUrlCache.get(previewId);
  if (cached) {
    onProgress?.(total, total);
    clientLog("info", "preview.dataurl.cache_hit", { previewId, total });
    return cached;
  }
  const t0 = Date.now();
  clientLog("info", "preview.dataurl.start", { previewId, mime, total });
  const b64Parts: string[] = [];
  let offset = 0;
  let aligned = true;
  let slices = 0;
  try {
    while (offset < total) {
      const part = (await rpc(
        "files.slice",
        { previewId, offset, length: SLICE_ALIGNED_BYTES },
        30_000,
      )) as { data: string; length: number; total: number; eof: boolean };
      if (!part.length) break;
      if (!part.eof && part.length % 3 !== 0) aligned = false;
      b64Parts.push(part.data);
      offset += part.length;
      slices++;
      onProgress?.(offset, part.total || total);
      if (part.eof) break;
    }
    let fullB64 = b64Parts.join("");
    if (!aligned && b64Parts.length > 1) {
      const chunks = b64Parts.map((s) => unb64(s));
      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Uint8Array(totalLen);
      let pos = 0;
      for (const c of chunks) { merged.set(c, pos); pos += c.length; }
      fullB64 = b64(merged);
    }
    const url = `data:${mime || "application/octet-stream"};base64,${fullB64}`;
    if (dataUrlCache.size >= 16) {
      const oldest = dataUrlCache.keys().next().value;
      if (oldest) dataUrlCache.delete(oldest);
    }
    dataUrlCache.set(previewId, url);
    clientLog("info", "preview.dataurl.done", { previewId, loaded: offset, total, slices, ms: Date.now() - t0 });
    return url;
  } catch (err: any) {
    clientLog("error", "preview.dataurl.err", { previewId, offset, total, slices, err: String(err?.message ?? err), ms: Date.now() - t0 });
    throw err;
  }
}

export async function openNativePreview(
  previewId: string,
  name: string,
  kind: string,
  total: number,
  onProgress?: (loaded: number, total: number) => void,
): Promise<void> {
  if (!host.available()) throw new Error("Preview isn't supported here");
  const safeName = `${previewId.replace(/[^A-Za-z0-9_-]/g, "")}-${name.replace(/[^A-Za-z0-9._-]/g, "_")}`;
  if (nativeFileCache.get(previewId) === safeName) {
    try {
      clientLog("info", "preview.native.cache_hit", { previewId, safeName, kind, total });
      await host.call("preview.open", { name: safeName, kind });
      onProgress?.(total, total);
      return;
    } catch {
      nativeFileCache.delete(previewId);
    }
  }
  const t0 = Date.now();
  clientLog("info", "preview.native.start", { previewId, safeName, kind, total });
  await host.call("preview.reset", { name: safeName });
  let offset = 0;
  let slices = 0;
  try {
    while (offset < total) {
      const part = (await rpc(
        "files.slice",
        { previewId, offset, length: SLICE_ALIGNED_BYTES },
        30_000,
      )) as { data: string; length: number; total: number; eof: boolean };
      if (!part.length) break;
      await host.call("preview.append", { name: safeName, data: part.data });
      offset += part.length;
      slices++;
      onProgress?.(offset, part.total || total);
      if (part.eof) break;
    }
    nativeFileCache.set(previewId, safeName);
    clientLog("info", "preview.native.done", { previewId, safeName, kind, loaded: offset, total, slices, ms: Date.now() - t0 });
    await host.call("preview.open", { name: safeName, kind });
  } catch (err: any) {
    clientLog("error", "preview.native.err", { previewId, safeName, kind, offset, total, slices, err: String(err?.message ?? err), ms: Date.now() - t0 });
    throw err;
  }
}
