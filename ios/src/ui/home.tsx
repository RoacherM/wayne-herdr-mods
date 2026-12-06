// The home screen's parts (DESIGN.md「原生 App 的样子（2026-11-27）」): a workspace is an inset group as a
// Notes folder, a session a two-line row in it (the name; the time, then what the agent says), the Macs a glass
// segmented control. Colour is only in the trailing mark: amber needs you, blue done, the system spinner
// working, nothing when idle.
import { Text, View } from "nsh";
import type { JSX } from "nsh/types";
import { Button, Toggle, ToggleGroup } from "nsh/base";
import type { IconNode } from "lucide";
import { Spinner } from "@/components/ui/spinner";
import { Icon } from "@/lib/ui/icons";
import { colors, font } from "@/lib/ui/theme";
import type { Terminal } from "../conn";
import { glassFallbackClass, glassStyle, ProgIcon } from "./controls";

/** The system tab bar's room under a tab's content (its 49 pt and the space it floats in), over the safe area. */
export const TAB_BAR_ROOM = 72;
/** The page's side margin, where the groups start; group titles and rows start further in. */
export const EDGE = 16;
/** A group's corner and its inner padding; a pressed row inside it rounds by the difference (concentric). */
const GROUP_RADIUS = 24;
const GROUP_PAD = 6;
/**
 * From a group title's trailing edge to where its rows' text ends: a figure in the title (a plan) then lines up
 * with the figures in the rows (the title row ends 4 pt short of the card, the rows GROUP_PAD + 12 inside it).
 */
export const HEADER_TO_ROW_END = 4 + GROUP_PAD + 12;
/** A row's corner inside a group (concentric with the group's). */
export const GROUP_ROW_RADIUS = GROUP_RADIUS - GROUP_PAD - 4;

/** The hairline above every row but a group's first, from `start` (where the row's text starts) to the row's end. */
export function RowLine(props: { show: boolean; start?: number }) {
  return (
    <If when={props.show}>
      <View
        style={{
          pointerEvents: "none",
          position: "absolute",
          top: 0,
          left: props.start ?? 12,
          right: 12,
          height: 0.5,
          backgroundColor: colors.line,
        }}
      />
    </If>
  );
}

/** A small round mark in one colour: the state a word would say, where a row has no room for the word. */
function Dot(props: { color: string; size?: number; label?: string }) {
  const n = props.size ?? 8;
  return (
    <View
      accessibilityLabel={props.label}
      style={{ width: n, height: n, borderRadius: n / 2, backgroundColor: props.color }}
    />
  );
}

/**
 * A workspace (or a provider, on the Usage tab): its name, after its icon when it has one, and what acts on
 * it at the trailing edge, over its rows in one inset group.
 */
export function WorkspaceGroup(props: { title: string; leading?: JSX.Element; action?: JSX.Element; children?: JSX.Element }) {
  return (
    <View style={{ paddingTop: 20 }}>
      <View style={{ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 8, paddingStart: EDGE + 20, paddingEnd: EDGE - 4, paddingBottom: 2 }}>
        {props.leading}
        <Text
          role="header"
          style={{
            flex: 1,
            fontSize: font.size("body"),
            fontWeight: font.weight("title"),
            color: colors.mutedForeground,
            numberOfLines: 1,
          }}
        >
          {props.title}
        </Text>
        {props.action}
      </View>
      <View
        style={{
          marginHorizontal: EDGE,
          padding: GROUP_PAD,
          borderRadius: GROUP_RADIUS,
          borderCurve: "continuous",
          backgroundColor: colors.card,
        }}
      >
        {props.children}
      </View>
    </View>
  );
}

/** The trailing mark: what a session waits for or is doing, in colour only here. */
function StateMark(props: { badge?: { label: string; tone: "warn" | "bad" } | null; mark?: "unread" | "working" | null }) {
  return (
    <View style={{ width: 16, alignItems: "center", justifyContent: "center" }}>
      {props.badge ? (
        <Dot color={props.badge.tone === "bad" ? colors.destructive : colors.warn} label={props.badge.label} />
      ) : props.mark === "unread" ? (
        <Dot color={colors.brand} label="Done" />
      ) : props.mark === "working" ? (
        <Spinner size="sm" tint={colors.mutedForeground} accessibilityLabel="Working" />
      ) : null}
    </View>
  );
}

/**
 * A session: its program's icon, the program (and folder) in bold, then the time and what the agent says.
 * A question it waits on is in the text colour, not a warning colour: the mark already says it waits.
 */
export function SessionRow(props: {
  first: boolean;
  title: string;
  folder?: string;
  note?: string;
  term: Terminal;
  badge?: { label: string; tone: "warn" | "bad" } | null;
  mark?: "unread" | "working" | null;
  time: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Button
      onPress={props.onPress}
      testID={props.testID}
      accessibilityLabel={[props.folder ? `${props.title} · ${props.folder}` : props.title, props.badge?.label, props.note].filter(Boolean).join(", ")}
      style={{
        minHeight: 58,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 9,
        paddingHorizontal: 12,
        borderRadius: GROUP_ROW_RADIUS,
        borderCurve: "continuous",
      }}
      activeStyle={{ backgroundColor: colors.muted }}
    >
      <RowLine show={!props.first} start={46} />
      <View style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
        <ProgIcon t={props.term} size={22} tone="muted" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text style={{ fontSize: font.size("label"), fontWeight: font.weight("title"), color: colors.foreground, numberOfLines: 1 }}>
          {props.title}
          <If when={props.folder}>
            <Text style={{ fontWeight: font.weight("body"), color: colors.mutedForeground }}>{` · ${props.folder}`}</Text>
          </If>
        </Text>
        <If when={props.time || props.note}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
            <If when={props.time}>
              <Text style={{ flexShrink: 0, fontSize: font.size("body"), color: colors.foreground, opacity: 0.72, fontVariant: ["tabular-nums"] }}>
                {props.time}
              </Text>
            </If>
            <If when={props.note}>
              <Text
                style={{
                  flexShrink: 1,
                  fontSize: font.size("body"),
                  color: props.badge ? colors.foreground : colors.mutedForeground,
                  numberOfLines: 1,
                }}
              >
                {props.note}
              </Text>
            </If>
          </View>
        </If>
      </View>
      <StateMark badge={props.badge} mark={props.mark} />
    </Button>
  );
}

/** One Mac of the switcher: its picture, short name, whether it is up, and how many sessions need you. */
export type MacChoice = {
  id: string;
  name: string;
  icon: IconNode;
  up: boolean;
  needs: number;
  active: boolean;
  label: string;
};

/**
 * The Macs as a glass segmented control (Peek's "Changes | Files"): one Mac at a time, the chosen one on a
 * lifted segment. Wraps `ToggleGroup`, so screen readers and the keyboard see one toolbar of toggles.
 */
export function MacSwitch(props: { macs: MacChoice[]; onPick: (id: string) => void }) {
  return (
    <ToggleGroup
      class={`mx-4 h-10 flex-row rounded-full p-[3px] ${glassFallbackClass()}`}
      style={glassStyle("default")}
    >
      {props.macs.map((m) => (
        <Toggle
          pressed={m.active}
          onChange={() => { if (!m.active) props.onPick(m.id); }}
          accessibilityLabel={m.label}
          testID={`mac-card-${m.id}`}
          class="h-full flex-1 flex-row items-center justify-center gap-1.5 rounded-full px-2 transition-colors duration-150 aria-pressed:bg-glass-active"
        >
          <Icon icon={m.icon} size={16} tint={m.active ? colors.foreground : colors.mutedForeground} />
          <Text
            style={{
              flexShrink: 1,
              fontSize: font.size("body"),
              fontWeight: m.active ? font.weight("title") : font.weight("body"),
              color: m.active ? colors.foreground : colors.mutedForeground,
              numberOfLines: 1,
            }}
          >
            {m.name}
          </Text>
          <Dot color={m.up ? colors.up : colors.faint} size={6} />
          <If when={m.needs > 0}>
            <Text style={{ fontSize: font.size("body"), fontWeight: font.weight("title"), color: colors.warn, fontVariant: ["tabular-nums"] }}>
              {String(m.needs)}
            </Text>
          </If>
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
