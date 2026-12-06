import { colorScheme, host, Image, platform, safeArea, Text, token, View, windowSize } from "nsh";
import type { JSX, SheetDetent, ViewStyle } from "nsh/types";
import { Button, Sheet } from "nsh/base";
import { Haptics, isAvailable as mobileAvailable } from "nsh/mobile";
import { list, type Terminal } from "../conn";
import { agentKey, isAgent } from "../../../shared/agents.js";
import { base, formatRelTime, KIND_TEXT, spaceName } from "../inbox";
import { PROG_ICONS } from "../prog-icons";

export { base, formatRelTime, KIND_TEXT, spaceName };
import xIcon from "../../assets/x.svg";

const MAJOR_OS = Number(String(platform.version ?? "0").split(".")[0]) || 0;
export const HAS_NATIVE_GLASS = (platform.os === "ios" || platform.os === "macos") && MAJOR_OS >= 26;

/**
 * Pure Apple Liquid Glass on iOS 26+ / macOS 26+: zero opaque fill and zero double border so
 * native `UIGlassEffect` refraction and Fresnel specular rim show unobstructed. Older OSes
 * fall back to frosted blur + subtle translucent surface classes.
 */
export const GLASS_STYLE: ViewStyle = {
  glassEffect: "regular",
  borderCurve: "continuous",
  backdropFilter: "blur(24px)",
};

/**
 * Keeps terminal Liquid Glass smoked dark even if the user explicitly switches the app to Light
 * Mode in Settings (so native `UIGlassEffect` never turns milky white over `#000000`).
 */
export function glassStyle(tone: "default" | "term" = "default", extra?: ViewStyle): ViewStyle {
  const needsDarkTint = HAS_NATIVE_GLASS && tone === "term" && colorScheme() === "light";
  return {
    ...GLASS_STYLE,
    ...(needsDarkTint ? { glassTintColor: token("term-glass-tint") } : {}),
    ...extra,
  };
}

export const CARD_CURVE: ViewStyle = {
  borderCurve: "continuous",
};

export const STATUS_TEXT: Record<string, string> = {
  connecting: "Connecting…",
  offline: "Offline",
  ready: "Connected",
  error: "Can't connect",
  idle: "Not connected",
};

const SHELLS = new Set([
  "zsh", "bash", "fish", "sh", "dash", "nu", "pwsh", "powershell",
  "cmd", "elvish", "xonsh", "tcsh", "csh", "ksh", "ion",
]);

export const tapHaptic = () => {
  if (mobileAvailable) {
    try { Haptics.impact("light"); return; } catch {}
  }
  if (host.available()) try { host.post("haptic"); } catch {}
};

export function fmtBytes(n?: number) {
  if (!n || n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function Icon(props: { src: any; size?: number; class?: string }) {
  const n = props.size ?? 20;
  return (
    <Image
      src={props.src}
      class={props.class ?? "tint-muted-foreground"}
      style={{ width: n, height: n }}
    />
  );
}

/** The icon key: the Mac's (the host resolves it, DESIGN.md「agent 图标的映射」), else ours from the same table. */
export function resolveIconKey(t?: Terminal | null): string {
  if (!t) return "shell";
  if (t.icon) return t.icon;
  const raw = String(t.app || t.program || "").toLowerCase();
  if (!raw || SHELLS.has(raw)) return "shell";
  return agentKey(raw) ?? raw;
}

/**
 * An icon the app was not built with, as the Mac sent it (`terminals.list` `icons`): an SVG as a `data:`
 * URL, its ink made black first when it takes the tint (as build-term.mjs does for the bundled ones).
 */
const remoteIcons = new Map<string, { src: string; tint: boolean }>();
function fromMac(key: string): { src: string; tint: boolean } | null {
  const sent = list().icons?.[key];
  if (!sent?.svg) return null;
  const hit = remoteIcons.get(key);
  if (hit) return hit;
  const tint = Boolean(sent.tint);
  const svg = tint
    ? String(sent.svg).replace(/currentColor/g, "#000000").replace(/fill="(?:#fff|#ffffff|white)"/gi, 'fill="#000000"')
    : String(sent.svg);
  const entry = { src: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, tint };
  remoteIcons.set(key, entry);
  return entry;
}

/** A program's icon: the one a terminal runs (`t`), or one named outright (`icon`, a key of PROG_ICONS). */
export function ProgIcon(props: { t?: Terminal | null; icon?: string; size?: number; tone?: "muted" | "term" }) {
  const n = props.size ?? 16;
  const key = props.icon ?? resolveIconKey(props.t);
  const fallback = props.t?.app || isAgent(key) ? PROG_ICONS.agent : PROG_ICONS.program;
  const entry = PROG_ICONS[key] ?? fromMac(key) ?? fallback ?? PROG_ICONS.shell;
  const tintClass = entry.tint ? (props.tone === "term" ? "tint-term-fg" : "tint-muted-foreground") : undefined;
  return (
    <View class="items-center justify-center" style={{ width: n, height: n }}>
      <Image src={entry.src} class={tintClass} style={{ width: n, height: n }} />
    </View>
  );
}

export function glassFallbackClass(tone: "default" | "term" = "default"): string {
  if (HAS_NATIVE_GLASS) return "";
  return tone === "term"
    ? "border border-term-glass-border bg-term-glass"
    : "border border-glass-border bg-glass";
}

export function GlassCircle(props: {
  onPress: () => void;
  size?: number;
  tone?: "default" | "term";
  accessibilityLabel: string;
  testID?: string;
  disabled?: boolean;
  children?: JSX.Element;
}) {
  const sz = props.size ?? 44;
  return (
    <Button
      onPress={props.onPress}
      disabled={props.disabled}
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      class={`items-center justify-center rounded-full transition-transform duration-150 active:scale-95 ${glassFallbackClass(props.tone)}`}
      style={glassStyle(props.tone, { width: sz, height: sz })}
    >
      {props.children}
    </Button>
  );
}

export function GlassCapsule(props: {
  tone?: "default" | "term";
  class?: string;
  style?: ViewStyle;
  children?: JSX.Element;
}) {
  return (
    <View
      class={`flex-row items-center rounded-full ${glassFallbackClass(props.tone)} ${props.class ?? ""}`}
      style={glassStyle(props.tone, props.style)}
    >
      {props.children}
    </View>
  );
}

/** A sheet's header (grabber + title row) and the room under its last row, in points. */
const SHEET_CHROME = 86;

/**
 * One detent as tall as a list sheet's rows, at most 88% of the screen. A sheet whose panel is
 * taller than the detent it rests at hides the panel's bottom below the screen, and its list cannot
 * scroll there: with `[{ fraction: 0.52 }, "large"]` and 14 workspaces the last 5 could not be reached
 * (2026-11-27, iOS 27 simulator). A single detent makes the panel exactly what shows, so the list
 * scrolls only when its rows do not fit.
 */
export function fitDetent(rows: number, rowHeight: number, extra = 0): SheetDetent[] {
  const want = SHEET_CHROME + extra + rows * rowHeight + safeArea().bottom;
  const max = Math.round(windowSize().height * 0.88);
  return [{ height: Math.max(220, Math.min(want, max)) }];
}

export function BottomSheet(props: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  detents?: SheetDetent[];
  footer?: JSX.Element;
  accessibilityLabel?: string;
  children?: JSX.Element;
}) {
  return (
    <Sheet
      open={props.open}
      side="bottom"
      detents={props.detents}
      closeOnSwipe
      closeOnBackdropPress
      closeOnEscape
      grabber
      grabberClass="mx-auto mt-2.5 mb-1 h-1 w-9 rounded-full bg-idle/50"
      backdropClass="bg-scrim"
      popupClass="overflow-hidden rounded-t-[30px] bg-sheet"
      accessibilityLabel={props.accessibilityLabel ?? props.title}
      onOpenChange={(e) => { if (!e.open) props.onClose(); }}
      footer={props.footer}
    >
      <View class="min-h-0 flex-1 overflow-hidden">
        <View class="flex-none flex-row items-center justify-between gap-3 px-5 pt-1.5 pb-3.5">
          <View class="flex-1 gap-0.5">
            <Text class="text-[19px] font-semibold text-foreground" style={{ numberOfLines: 1 }}>
              {props.title}
            </Text>
            {props.subtitle ? (
              <Text class="text-[13.5px] text-muted-foreground" style={{ numberOfLines: 1 }}>
                {props.subtitle}
              </Text>
            ) : null}
          </View>
          <GlassCircle onPress={props.onClose} size={38} accessibilityLabel="Close" testID="sheet-close">
            <Icon src={xIcon} size={16} class="tint-foreground" />
          </GlassCircle>
        </View>
        {props.children}
      </View>
    </Sheet>
  );
}
