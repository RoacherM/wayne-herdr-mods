// The home screen's controls (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」), built on shadcn-nsh's parts
// (components/ui, lib/ui): a session is an Item on a `listRow` (its group is list.tsx's ListGroup), a Mac is
// a pressable card. The floating chrome (dock, ✎, sheet close) stays Liquid
// Glass from controls.tsx.
import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { IconNode } from "lucide";
import { Avatar } from "@/components/ui/avatar";
import { ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Pressable } from "@/components/ui/pressable";
import { Spinner } from "@/components/ui/spinner";
import { Icon } from "@/lib/ui/icons";
import { listRow, RowDivider, sectionSurface } from "@/lib/ui/surface";
import { colors, font, tints } from "@/lib/ui/theme";
import type { Terminal } from "../conn";
import { monogramOf, ProgIcon } from "./controls";

/** A workspace's avatar: its initials on the identity hue of its name, beside the row's own words. */
export function SpaceAvatar(props: { name: string; side?: number }) {
  const side = props.side ?? 40;
  return (
    <Avatar
      name={monogramOf(props.name)}
      accessibilityLabel=""
      style={{ width: side, height: side }}
    />
  );
}

/** A small round mark in one color: the state a word would say, where a row has no room for the word. */
function Dot(props: { color: string; label?: string }) {
  return (
    <View
      accessibilityLabel={props.label}
      style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: props.color }}
    />
  );
}

/** What the second line says in, by what it says: the waiting question in the warning tone, an error in red. */
const NOTE_INK = {
  muted: () => colors.mutedForeground,
  warn: () => colors.warn,
  bad: () => colors.destructive,
} as const;

/** A terminal in the inbox: avatar · title over what it says (or where it runs) · a state mark and the time. */
export function SessionRow(props: {
  first: boolean;
  avatar: string;
  title: string;
  note?: string;
  noteTone?: keyof typeof NOTE_INK;
  where: string;
  term: Terminal;
  badge?: { label: string; tone: "warn" | "bad" } | null;
  mark?: "unread" | "working" | null;
  time: string;
  onPress: () => void;
  testID?: string;
}) {
  const row = listRow({ first: props.first, style: { gap: 12 } });
  return (
    <Button
      onPress={props.onPress}
      testID={props.testID}
      accessibilityLabel={[props.title, props.badge?.label, props.note].filter(Boolean).join(", ")}
      style={row.style}
      hoverStyle={row.hoverStyle}
      activeStyle={row.activeStyle}
      focusVisibleStyle={row.focusVisibleStyle}
    >
      <RowDivider show={!props.first} />
      <ItemMedia>
        <SpaceAvatar name={props.avatar} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle style={{ numberOfLines: 1 }}>{props.title}</ItemTitle>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <ProgIcon t={props.term} size={13} tone="muted" />
          <ItemDescription
            style={{ flex: 1, numberOfLines: 1, color: NOTE_INK[props.note ? props.noteTone ?? "muted" : "muted"]() }}
          >
            {props.note || props.where}
          </ItemDescription>
        </View>
      </ItemContent>
      <ItemActions>
        <If when={props.badge}>
          {(b) => <Dot color={b().tone === "bad" ? colors.destructive : colors.warn} />}
        </If>
        <If when={props.mark === "unread"}>
          <Dot color={colors.brand} label="Done" />
        </If>
        <If when={props.mark === "working"}>
          <Spinner size="sm" tint={colors.brand} accessibilityLabel="Working" />
        </If>
        <If when={props.time}>
          <Text
            style={{
              minWidth: 30,
              textAlign: "right",
              fontSize: font.size("detail"),
              color: colors.mutedForeground,
              fontVariant: ["tabular-nums"],
            }}
          >
            {props.time}
          </Text>
        </If>
      </ItemActions>
    </Button>
  );
}

/** One paired Mac: its picture and whether it is up, its short name and how many sessions need you. */
export function MacCard(props: {
  name: string;
  icon: IconNode;
  up: boolean;
  needs: number;
  active: boolean;
  onPress: () => void;
  accessibilityLabel: string;
  testID?: string;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      selected={props.active}
      accessibilityLabel={props.accessibilityLabel}
      testID={props.testID}
      style={{
        ...sectionSurface(),
        minWidth: 164,
        height: 76,
        paddingHorizontal: 14,
        paddingVertical: 12,
        justifyContent: "space-between",
        borderWidth: 1.5,
        borderColor: props.active ? colors.primary : "transparent",
        backgroundColor: props.active ? tints.brand : colors.card,
        transitionProperty: "colors",
        transitionDuration: 150,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <Icon icon={props.icon} size={20} tint={props.active ? colors.brand : colors.foreground} />
        <Dot color={props.up ? colors.up : colors.faint} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <Text
          style={{
            flexShrink: 1,
            fontSize: font.size("label"),
            fontWeight: font.weight("title"),
            color: colors.foreground,
            numberOfLines: 1,
          }}
        >
          {props.name}
        </Text>
        <If when={props.needs > 0}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Dot color={colors.warn} />
            <Text style={{ fontSize: font.size("detail"), color: colors.warn, fontVariant: ["tabular-nums"] }}>
              {String(props.needs)}
            </Text>
          </View>
        </If>
      </View>
    </Pressable>
  );
}

/** One tab of the floating dock: icon over label, the chosen one in the accent on a lifted pill. */
export function DockTab(props: {
  icon: IconNode;
  label: string;
  active: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const ink = () => (props.active ? colors.brand : colors.foreground);
  return (
    <Button
      onPress={props.onPress}
      testID={props.testID}
      accessibilityLabel={props.label}
      selected={props.active}
      class="h-[52px] flex-1 items-center justify-center gap-0.5 rounded-full transition-all duration-150 active:scale-95 selected:bg-glass-active"
    >
      <Icon icon={props.icon} size={21} tint={ink()} />
      <Text style={{ fontSize: font.size("caption"), fontWeight: font.weight("label"), color: ink() }}>
        {props.label}
      </Text>
    </Button>
  );
}
