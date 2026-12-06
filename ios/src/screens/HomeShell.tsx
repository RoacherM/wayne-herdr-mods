// The home screen (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」「原生 App 的样子（2026-11-27）」「手机上的用量（2026-12-06）」):
// the system tab bar with three tabs under the system header's large title. Sessions: the Macs as a segmented control, and
// under it the chosen Mac's terminals under its workspaces, in the Mac's order; ✎ on a workspace opens a new
// terminal in it; pulling down reloads the list. Usage: UsageTab. Settings: SettingsTab.
import { computed, effect, lifecycle, platform, safeArea, Scroll, signal, Text } from "nsh";
import { NavPage } from "nsh/base";
import { Haptics, isAvailable as mobileAvailable, TabBar } from "nsh/mobile";
import {
  consumePendingNotificationTap, desktops, list, lists, macStatuses, paired, problem, refresh, refreshNotifyStatus,
  rpc, status, switchDesktop, wake, type Space,
} from "../conn";
import { emptyText, macIcon, needsCount, shortName, type InboxRow, workspaces } from "../inbox";
import { EDGE, MacSwitch, SessionRow, TAB_BAR_ROOM, WorkspaceGroup } from "../ui/home";
import { type AppearancePref, SettingsTab } from "./SettingsScreen";
import { UsageTab } from "./UsageScreen";
import { Laptop, Monitor, SquarePen } from "lucide";
import { IconButton } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { colors, font } from "@/lib/ui/theme";

const MAC_ICON = { laptop: Laptop, desktop: Monitor };
const TABS = [
  { title: "Sessions", icon: platform.select({ ios: "bubble.left", android: "ic_sessions" }) },
  { title: "Usage", icon: platform.select({ ios: "gauge.with.needle", android: "ic_usage" }) },
  { title: "Settings", icon: platform.select({ ios: "gearshape", android: "ic_settings" }) },
];
const SETTINGS = 2;

export function HomeShell(props: {
  onOpenTerm: (address: string, reason?: string) => void;
  appearance: () => AppearancePref;
  onChangeAppearance: (next: AppearancePref) => void;
}) {
  const tab = signal<0 | 1 | 2>(0); // TABS: Sessions, Usage, Settings
  const creating = signal<boolean>(false);
  const refreshing = signal<boolean>(false);

  async function checkNotificationTap() {
    const tap = await consumePendingNotificationTap();
    if (!tap?.address) return;
    if (tap.desktopId && tap.desktopId !== paired()?.desktopId) {
      await switchDesktop(tap.desktopId);
    }
    props.onOpenTerm(tap.address, "notification");
  }

  effect(() => {
    if (lifecycle() === "active") {
      refreshNotifyStatus();
      checkNotificationTap();
    }
  });
  checkNotificationTap();

  const view = computed(() => workspaces(list()));

  /**
   * A card per paired Mac: the chosen one's state from the active link, the others' from their background
   * links. In name order, so a card stays put when it is chosen (switching moves the Mac to the front of
   * `desktops`).
   */
  const macs = computed(() => desktops().map((d) => {
    const active = d.desktopId === paired()?.desktopId;
    const st = active ? status() : macStatuses()[d.desktopId];
    const l = active ? list() : lists()[d.desktopId];
    const name = d.desktopName || "Mac";
    const up = st === "ready" && (!l?.core || l.core === "online");
    const needs = needsCount(l);
    return {
      id: d.desktopId,
      name: shortName(name),
      icon: MAC_ICON[macIcon(name)],
      active,
      up,
      needs,
      label: [name, up ? "online" : "offline", needs ? `${needs} need you` : ""].filter(Boolean).join(", "),
    };
  }).sort((a, b) => a.name.localeCompare(b.name)));

  function openRow(row: InboxRow) {
    props.onOpenTerm(row.term.address, "row");
  }

  /** A choice changing: the system's selection tick, as a segmented control gives. */
  function pickMac(id: string) {
    if (mobileAvailable) Haptics.selection();
    switchDesktop(id);
  }

  async function pullToRefresh() {
    refreshing.set(true);
    try {
      if (status() === "ready") await refresh();
      else wake(); // not connected: check the socket now rather than at its next timer
    } finally {
      refreshing.set(false);
    }
  }

  async function createTerminalIn(sp: Space) {
    if (creating()) return;
    creating.set(true);
    try {
      const { address } = (await rpc("term.new", { space: sp.id }, 15_000)) as { address: string };
      await refresh();
      props.onOpenTerm(address, "term.new");
    } catch (e: any) {
      problem.set(e.message || "Couldn't open a new terminal");
    } finally {
      creating.set(false);
    }
  }

  const empty = computed(() => emptyText({ status: status(), core: list().core, problem: problem() }));

  return (
    <NavPage title={TABS[tab()].title} headerLargeTitle>
      <If when={tab() === 0}>
        <Scroll
          class="flex-1 bg-background"
          contentStyle={{ paddingTop: 4, paddingBottom: safeArea().bottom + TAB_BAR_ROOM + 16 }}
          refreshing={refreshing()}
          onRefresh={pullToRefresh}
        >
          <MacSwitch macs={macs()} onPick={pickMac} />

          {problem() && status() !== "error" ? (
            <Text
              style={{ paddingHorizontal: EDGE + 4, paddingTop: 8, fontSize: font.size("detail"), color: colors.destructive, numberOfLines: 2 }}
            >
              {problem()}
            </Text>
          ) : null}

          {view().length ? (
            view().map((g) => (
              <WorkspaceGroup
                title={g.title}
                action={
                  g.space ? (
                    <IconButton
                      variant="ghost"
                      size="sm"
                      icon={SquarePen}
                      disabled={creating()}
                      onPress={() => createTerminalIn(g.space!)}
                      accessibilityLabel={`New terminal in ${g.title}`}
                      testID={`add-${g.space.id}`}
                    />
                  ) : undefined
                }
              >
                {g.rows.map((row, i) => (
                  <SessionRow
                    first={i === 0}
                    title={row.name}
                    folder={row.folder}
                    note={row.note}
                    term={row.term}
                    badge={row.badge}
                    mark={row.term.state === "done" ? "unread" : row.term.state === "working" ? "working" : null}
                    time={row.time}
                    onPress={() => openRow(row)}
                    testID={`row-${row.term.address}`}
                  />
                ))}
              </WorkspaceGroup>
            ))
          ) : (
            <Empty style={{ paddingTop: 80 }}>
              <EmptyHeader>
                <EmptyTitle style={{ color: colors.mutedForeground }}>{empty()}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </Scroll>
      </If>

      <If when={tab() === 1}>
        <UsageTab />
      </If>

      <If when={tab() === SETTINGS}>
        <SettingsTab appearance={props.appearance} onChangeAppearance={props.onChangeAppearance} />
      </If>

      <TabBar
        items={TABS}
        selectedIndex={tab()}
        onChange={({ index }) => {
          if (index === SETTINGS) refreshNotifyStatus();
          tab.set(index === 1 || index === SETTINGS ? index : 0);
        }}
        class="absolute inset-x-0 bottom-0"
        testID="tabs"
      />
    </NavPage>
  );
}
