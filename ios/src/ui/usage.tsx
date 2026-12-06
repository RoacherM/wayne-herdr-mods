// The Usage tab's parts (DESIGN.md「手机上的用量（2026-12-06）」): one limit window as a row in a provider's
// inset group (its name and figure, a bar, one quiet line), and the line a card ends with. The bar stays
// neutral: amber and red live only in the small mark before the line, as on the Sessions rows.
import { reduceMotion, Text, View } from "nsh";
import { cssMotion } from "@/lib/ui/motion";
import { colors, font, motion } from "@/lib/ui/theme";
import type { Tone, WindowRow } from "../usage";
import { GROUP_ROW_RADIUS, RowLine } from "./home";

const BAR = 6;
/** The clock mark stands out of the bar by this much above and below, so it reads over the fill too. */
const MARK_OVER = 3;

/** A small round mark: amber runs out before it resets, red is used up; nothing when all is well. */
function ToneMark(props: { tone: Tone | "warn" }) {
  const color = props.tone === "spent" ? colors.destructive : props.tone === "ok" ? null : colors.warn;
  return color ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} /> : null;
}

/**
 * What is used, as a fill from the leading edge, and how far through its clock the window is, as a mark
 * across the bar: a fill past the mark spends faster than an even pace. The fill is a full-width layer scaled
 * from its leading edge, so a new figure slides there natively (a width cannot transition).
 */
function UsageBar(props: { fill: number; elapsed: number | null }) {
  return (
    <View style={{ height: BAR + MARK_OVER * 2, justifyContent: "center" }}>
      <View style={{ height: BAR, borderRadius: BAR / 2, overflow: "hidden", backgroundColor: colors.track }}>
        <View
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            backgroundColor: colors.mutedForeground,
            transformOrigin: "left",
            transform: [{ scaleX: props.fill }],
            transitionProperty: reduceMotion() ? "none" : "transform",
            ...cssMotion(motion.default),
          }}
        />
      </View>
      <If when={props.elapsed != null}>
        <View
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            // Physical left, as the fill's origin: the bar reads left to right (the app is English only).
            left: `${(props.elapsed ?? 0) * 100}%`,
            width: 2,
            marginLeft: -1,
            borderRadius: 1,
            backgroundColor: colors.foreground,
          }}
        />
      </If>
    </View>
  );
}

/** One limit window: its name and figure, the bar, and what it comes to (resets in…, runs out in…). */
export function UsageWindowRow(props: { first: boolean; row: WindowRow; testID?: string }) {
  const r = props.row;
  return (
    <View
      accessible
      role="progressbar"
      accessibilityLabel={r.label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(r.fill * 100) }}
      testID={props.testID}
      style={{ gap: 6, paddingVertical: 12, paddingHorizontal: 12, borderRadius: GROUP_ROW_RADIUS }}
    >
      <RowLine show={!props.first} />
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 12 }}>
        <Text style={{ flex: 1, fontSize: font.size("body"), color: colors.foreground, numberOfLines: 1 }}>{r.name}</Text>
        <Text style={{ fontSize: font.size("body"), fontWeight: font.weight("title"), color: colors.foreground, fontVariant: ["tabular-nums"] }}>
          {r.percent}
        </Text>
      </View>
      <UsageBar fill={r.fill} elapsed={r.elapsed} />
      <If when={r.note}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <ToneMark tone={r.tone} />
          <Text style={{ flexShrink: 1, fontSize: font.size("detail"), color: colors.mutedForeground, numberOfLines: 1, fontVariant: ["tabular-nums"] }}>
            {r.note}
          </Text>
        </View>
      </If>
    </View>
  );
}

/** The line a card ends with: a login to renew (amber mark), or why or since when the figures are as they are. */
export function CardNote(props: { first: boolean; text: string; tone: "warn" | "muted" }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 12, paddingHorizontal: 12 }}>
      <RowLine show={!props.first} />
      <ToneMark tone={props.tone === "warn" ? "warn" : "ok"} />
      <Text
        style={{
          flexShrink: 1,
          fontSize: font.size(props.tone === "warn" ? "body" : "detail"),
          color: props.tone === "warn" ? colors.foreground : colors.mutedForeground,
          numberOfLines: 2,
        }}
      >
        {props.text}
      </Text>
    </View>
  );
}
