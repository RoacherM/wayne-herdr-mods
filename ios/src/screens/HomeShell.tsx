// The home screen (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): a dock with two tabs. Sessions: a card
// per paired Mac across the top, and under it the chosen Mac's terminals under its workspaces, in the Mac's
// order; ✎ on a workspace opens a new terminal in it. Settings: SettingsTab.
import { computed, effect, lifecycle, safeArea, Scroll, signal, Text, View } from "nsh";
import { NavPage } from "nsh/base";
import {
  consumePendingNotificationTap, desktops, list, lists, macStatuses, paired, problem, refresh, refreshNotifyStatus,
  rpc, status, switchDesktop, type Space,
} from "../conn";
import { emptyText, macIcon, needsCount, shortName, type InboxRow, workspaces } from "../inbox";
import { GlassCapsule, tapHaptic } from "../ui/controls";
import { DockTab, MacCard, SessionRow } from "../ui/home";
import { EDGE, ListGroup, PageTitle } from "../ui/list";
import { type AppearancePref, SettingsTab } from "./SettingsScreen";
import { Laptop, MessageSquare, Monitor, Settings, SquarePen } from "lucide";
import { IconButton } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { colors, font } from "@/lib/ui/theme";

const MAC_ICON = { laptop: Laptop, desktop: Monitor };

export function HomeShell(props: {
  onOpenTerm: (address: string, reason?: string) => void;
  appearance: () => AppearancePref;
  onChangeAppearance: (next: AppearancePref) => void;
}) {
  const tab = signal<"sessions" | "settings">("sessions");
  const creating = signal<boolean>(false);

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
    return {
      id: d.desktopId,
      full: name,
      name: shortName(name),
      icon: MAC_ICON[macIcon(name)],
      active,
      up: st === "ready" && (!l?.core || l.core === "online"),
      needs: needsCount(l),
    };
  }).sort((a, b) => a.name.localeCompare(b.name)));

  function openRow(row: InboxRow) {
    tapHaptic();
    props.onOpenTerm(row.term.address, "row");
  }

  function pickMac(id: string) {
    tapHaptic();
    switchDesktop(id);
  }

  async function createTerminalIn(sp: Space) {
    if (creating()) return;
    creating.set(true);
    tapHaptic();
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
    <NavPage title="Sessions" headerVisible={false}>
      <View class="relative flex-1 bg-background pt-[env(safe-area-inset-top)]">
        <If when={tab() === "sessions"}>
          <View class="flex-1">
            <Scroll class="flex-1" contentStyle={{ paddingBottom: safeArea().bottom + 104 }}>
              <PageTitle>Sessions</PageTitle>

              <Scroll horizontal class="pt-3.5 pb-1" contentClass="flex-row gap-2.5 px-4">
                {macs().map((m) => (
                  <MacCard
                    name={m.name}
                    icon={m.icon}
                    up={m.up}
                    needs={m.needs}
                    active={m.active}
                    onPress={() => pickMac(m.id)}
                    accessibilityLabel={[m.full, m.up ? "online" : "offline", m.needs ? `${m.needs} need you` : ""].filter(Boolean).join(", ")}
                    testID={`mac-card-${m.id}`}
                  />
                ))}
              </Scroll>

              {problem() && status() !== "error" ? (
                <Text
                  style={{ paddingHorizontal: EDGE + 4, paddingTop: 8, fontSize: font.size("detail"), color: colors.destructive, numberOfLines: 2 }}
                >
                  {problem()}
                </Text>
              ) : null}

              {view().length ? (
                view().map((g) => (
                  <ListGroup
                    title={g.title}
                    action={
                      g.space ? (
                        <IconButton
                          variant="ghost"
                          size="xs"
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
                        title={row.title}
                        note={row.note}
                        noteTone={row.badge?.tone ?? "muted"}
                        term={row.term}
                        badge={row.badge}
                        mark={row.term.state === "done" ? "unread" : row.term.state === "working" ? "working" : null}
                        time={row.time}
                        onPress={() => openRow(row)}
                        testID={`row-${row.term.address}`}
                      />
                    ))}
                  </ListGroup>
                ))
              ) : (
                <Empty style={{ paddingTop: 80 }}>
                  <EmptyHeader>
                    <EmptyTitle style={{ color: colors.mutedForeground }}>{empty()}</EmptyTitle>
                  </EmptyHeader>
                </Empty>
              )}
            </Scroll>
          </View>
        </If>

        <If when={tab() === "settings"}>
          <SettingsTab appearance={props.appearance} onChangeAppearance={props.onChangeAppearance} />
        </If>

        <View class="absolute right-0 left-0 items-center" style={{ bottom: safeArea().bottom + 10 }}>
          <GlassCapsule class="h-[62px] w-[208px] gap-1 p-[5px]">
            <DockTab
              icon={MessageSquare}
              label="Sessions"
              active={tab() === "sessions"}
              onPress={() => { tapHaptic(); tab.set("sessions"); }}
              testID="tab-sessions"
            />
            <DockTab
              icon={Settings}
              label="Settings"
              active={tab() === "settings"}
              onPress={() => { tapHaptic(); refreshNotifyStatus(); tab.set("settings"); }}
              testID="settings"
            />
          </GlassCapsule>
        </View>

      </View>
    </NavPage>
  );
}
