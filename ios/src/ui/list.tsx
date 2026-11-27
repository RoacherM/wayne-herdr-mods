// Lists on shadcn-nsh's parts (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): a page's large title, a titled
// group on a padded section surface, and the rows in it — `listRow` for a row that takes a press, `plainRow`
// for one that does not (a value, a switch).
import { Text, View } from "nsh";
import type { JSX } from "nsh/types";
import { Button } from "nsh/base";
import { ChevronRight, type IconNode } from "lucide";
import { ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";
import { Icon } from "@/lib/ui/icons";
import { density, listRow, plainRow, RowDivider, sectionSurface } from "@/lib/ui/surface";
import { colors, font, stroke } from "@/lib/ui/theme";

/** The page's side margin: where the cards start. Group titles and rows start `density.pad` further in. */
export const EDGE = 16;

/** A tab's large title, in the theme's display type. */
export function PageTitle(props: { children: string }) {
  return (
    <Text
      role="header"
      style={{
        paddingHorizontal: EDGE + 4,
        paddingTop: 12,
        fontSize: font.size("display"),
        fontWeight: font.weight("display"),
        letterSpacing: font.letterSpacing("display"),
        color: colors.foreground,
      }}
    >
      {props.children}
    </Text>
  );
}

/**
 * A group of rows on one card: its title on the rows' leading edge (and the count, when given and more than
 * one), and what acts on the whole group (`action`, a button) at the trailing edge.
 */
export function ListGroup(props: { title?: string; count?: number; action?: JSX.Element; children?: JSX.Element }) {
  return (
    <View style={{ gap: 6, paddingTop: props.title ? 18 : 16 }}>
      <If when={props.title}>
        <View
          style={{
            minHeight: 32,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingStart: EDGE + density.pad,
            paddingEnd: EDGE + 4,
          }}
        >
          <Text
            role="header"
            style={{
              flexShrink: 1,
              fontSize: font.size("detail"),
              fontWeight: font.weight("title"),
              color: colors.mutedForeground,
              numberOfLines: 1,
            }}
          >
            {props.title}
          </Text>
          <If when={(props.count ?? 0) > 1}>
            <Text style={{ fontSize: font.size("detail"), color: colors.faint, fontVariant: ["tabular-nums"] }}>
              {String(props.count)}
            </Text>
          </If>
          <View style={{ flex: 1 }} />
          {props.action}
        </View>
      </If>
      <View style={[sectionSurface({ padded: true }), { marginHorizontal: EDGE, paddingVertical: 4 }]}>
        {props.children}
      </View>
    </View>
  );
}

/** A row's label ink: the text's, the accent's (an action that adds), or the danger tone's (one that removes). */
const INK = {
  default: () => colors.foreground,
  brand: () => colors.brand,
  danger: () => colors.destructive,
} as const;
type Ink = keyof typeof INK;

/** A row's icon at the leading edge, in the label's ink. */
export function RowIcon(props: { icon: IconNode; tone?: Ink }) {
  return <Icon icon={props.icon} size={20} tint={INK[props.tone ?? "default"]()} />;
}

/** A row's label, a quieter line under it, and a value at the trailing edge. */
function RowText(props: { label: string; detail?: string; value?: string; tone?: Ink }) {
  return (
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12 }}>
      <ItemContent>
        <ItemTitle style={{ color: INK[props.tone ?? "default"](), numberOfLines: 1 }}>{props.label}</ItemTitle>
        <If when={props.detail}>
          <ItemDescription style={{ numberOfLines: 1 }}>{props.detail}</ItemDescription>
        </If>
      </ItemContent>
      <If when={props.value}>
        <Text
          style={{
            maxWidth: 180,
            fontSize: font.size("body"),
            color: colors.mutedForeground,
            numberOfLines: 1,
            fontVariant: ["tabular-nums"],
          }}
        >
          {props.value}
        </Text>
      </If>
    </View>
  );
}

/**
 * A row that takes a press: what it leads with (an icon, an avatar), its words, and what it ends with — a
 * check, or a chevron when it opens something (`chevron`).
 */
export function ListRow(props: {
  first: boolean;
  leading?: JSX.Element;
  label: string;
  detail?: string;
  value?: string;
  trailing?: JSX.Element;
  chevron?: boolean;
  tone?: Ink;
  onPress: () => void;
  testID?: string;
}) {
  const row = listRow({ first: props.first, style: { gap: 12 } });
  return (
    <Button
      onPress={props.onPress}
      testID={props.testID}
      accessibilityLabel={[props.label, props.value, props.detail].filter(Boolean).join(", ")}
      style={row.style}
      hoverStyle={row.hoverStyle}
      activeStyle={row.activeStyle}
      focusVisibleStyle={row.focusVisibleStyle}
    >
      <RowDivider show={!props.first} />
      {props.leading}
      <RowText label={props.label} detail={props.detail} value={props.value} tone={props.tone} />
      {props.trailing}
      <If when={props.chevron}>
        <Icon icon={ChevronRight} size={16} tint={colors.faint} />
      </If>
    </Button>
  );
}

/** `plainRow`'s line above, at the theme's hairline like `RowDivider`'s (its own is a full point), and the row's gap. */
const quietRow = (first: boolean) => ({ gap: 12, borderTopWidth: first ? 0 : stroke.hairline });

/** A row that only shows a value. */
export function ValueRow(props: { first: boolean; leading?: JSX.Element; label: string; value: string }) {
  return (
    <View style={[plainRow({ first: props.first }), quietRow(props.first)]}>
      {props.leading}
      <RowText label={props.label} value={props.value} />
    </View>
  );
}

/** A row with a switch at its trailing edge: the switch takes the press, as in iOS Settings. */
export function SwitchRow(props: {
  first: boolean;
  leading?: JSX.Element;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testID?: string;
}) {
  return (
    <View style={[plainRow({ first: props.first }), quietRow(props.first)]}>
      {props.leading}
      <RowText label={props.label} />
      <Switch
        checked={props.checked}
        onChange={(e) => props.onChange(e.checked)}
        accessibilityLabel={props.label}
        testID={props.testID}
      />
    </View>
  );
}
