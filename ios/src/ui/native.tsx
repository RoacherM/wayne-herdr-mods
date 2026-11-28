// The system's own controls the Swift host registers as native components (ios/host/Sources/NativeParts.swift,
// DESIGN.md「原生 App 的样子」第 2 批). The host lists what it has in `host.params.components`: an older host,
// the nsh dev host (`nsh run`) and the headless tests have none, and the app keeps its own drawn controls there.
import { host, nativeComponent } from "nsh";

/** Whether this host registered the native component `name`. */
export function hostHas(name: "herdr.paste" | "herdr.spinner"): boolean {
  if (!host.available()) return false;
  const list = host.params?.components;
  return Array.isArray(list) && list.includes(name);
}

/**
 * Whether this host's edit menu has the system's Paste, whether it shows the system magnifier, and whether it
 * takes a menu rect in the app's points (`space: "app"`: the key strip's paste key).
 */
export function hostCan(feature: "selection.paste" | "selection.loupe" | "selection.paste-key"): boolean {
  if (!host.available()) return false;
  const list = host.params?.features;
  return Array.isArray(list) && list.includes(feature);
}

/** What a paste brings: text, or an image (base64) and its type. */
export type PasteData = { text?: string; image?: string; mime?: string };

/**
 * The system's paste button (UIPasteControl): the system decides it is the user's paste, so iOS does not
 * ask "Allow Paste?". `fg` / `bg` are theme colours (`token(...)`); `label` adds the word "Paste".
 */
export const NativePaste = nativeComponent<
  { fg?: string; bg?: string; label?: boolean },
  { paste: PasteData; empty: Record<string, never> }
>("herdr.paste", { props: ["fg", "bg", "label"], events: ["paste", "empty"] });

/** The system's activity indicator, `side` points across, in `color`. */
export const NativeSpinner = nativeComponent<{ color?: string; side?: number }, Record<string, never>>(
  "herdr.spinner",
  { props: ["color", "side"] },
);

/** Base64 → bytes, for a pasted image. */
export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
