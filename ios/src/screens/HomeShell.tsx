// The first screen: the current Mac's terminals, grouped by what they need from you
// (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」). ✎ opens a new terminal, ⚙ pushes Settings, where
// the Mac is changed.
import { computed, effect, lifecycle, safeArea, Scroll, signal, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import {
  consumePendingNotificationTap, info, list, paired, problem, refresh, refreshNotifyStatus, rpc, status,
  switchDesktop, type Space,
} from "../conn";
import { inbox, macLine, type InboxRow, spaceName } from "../inbox";
import {
  BottomSheet, CardDivider, fitDetent, GlassCircle, Icon, ListCard, MonogramBadge, SectionHeader, SessionRow,
  Spinner, STATUS_TEXT, tapHaptic,
} from "../ui/controls";
import composeIcon from "../../assets/compose.svg";
import gearIcon from "../../assets/gear.svg";
import wifiIcon from "../../assets/wifi.svg";
import wifiOffIcon from "../../assets/wifi-off.svg";

export function HomeShell(props: {
  onOpenTerm: (address: string, reason?: string) => void;
  onOpenSettings: () => void;
}) {
  const newTermOpen = signal<boolean>(false);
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

  const view = computed(() => inbox(list()));
  const line = computed(() => macLine({
    name: paired()?.desktopName ?? info()?.desktopName ?? "Mac",
    status: status(),
    core: list().core,
    problem: problem(),
  }));

  /** The workspaces a new terminal can go in. */
  const newTermSpaces = computed(() => {
    const byAddr = new Map(list().terminals.map((t) => [t.address, t]));
    return list().layout.map((sp) => ({ space: sp, name: spaceName(sp, byAddr) }));
  });

  function openRow(row: InboxRow) {
    tapHaptic();
    props.onOpenTerm(row.term.address, "row");
  }

  async function createTerminalIn(sp: Space) {
    if (creating()) return;
    creating.set(true);
    tapHaptic();
    newTermOpen.set(false);
    try {
      const { address } = (await rpc("term.new", { space: sp.id }, 15_000)) as { address: string };
      await refresh();
      props.onOpenTerm(address, "term.new");
    } catch (e: any) {
      problem.set(e.message || "新建终端失败");
    } finally {
      creating.set(false);
    }
  }

  const emptyText = computed(() => (status() === "ready" ? "暂无终端" : STATUS_TEXT[status()] ?? "连接中…"));

  return (
    <NavPage title="收件箱" headerVisible={false}>
      <View class="relative flex-1 bg-background pt-[env(safe-area-inset-top)]">
        <View class="flex-row items-center justify-end gap-3 pt-2 pr-4 pl-5">
          <GlassCircle
            onPress={() => { tapHaptic(); newTermOpen.set(true); }}
            size={44}
            accessibilityLabel="新建终端"
            testID="new-term"
          >
            <Icon src={composeIcon} size={20} class="tint-foreground" />
          </GlassCircle>
          <GlassCircle
            onPress={() => { tapHaptic(); props.onOpenSettings(); }}
            size={44}
            accessibilityLabel="设置"
            testID="settings"
          >
            <Icon src={gearIcon} size={20} class="tint-foreground" />
          </GlassCircle>
        </View>

        <Scroll class="flex-1" contentStyle={{ paddingBottom: safeArea().bottom + 24 }}>
          <View class="gap-1.5 px-5 pt-1 pb-2">
            <Text class="text-[32px] font-bold tracking-[-0.02em] text-foreground" role="header">收件箱</Text>
            <View class="flex-row items-center gap-1.5" testID="mac-line">
              {line().state === "busy" ? (
                <Spinner size={14} />
              ) : (
                <Icon src={line().state === "up" ? wifiIcon : wifiOffIcon} size={14} class={line().state === "up" ? "tint-ok" : "tint-muted-foreground"} />
              )}
              <Text class="flex-1 text-[14px] text-muted-foreground" style={{ numberOfLines: 1 }}>{line().text}</Text>
            </View>
            {problem() && status() !== "error" ? (
              <Text class="text-[14px] text-bad" style={{ numberOfLines: 2 }}>{problem()}</Text>
            ) : null}
          </View>

          {view().length ? (
            view().map((g) => (
              <View>
                <SectionHeader title={g.title} count={g.rows.length} />
                <ListCard>
                  {g.rows.map((row, i) => (
                    <View>
                      {i > 0 ? <CardDivider /> : null}
                      <SessionRow
                        avatar={row.spaceTitle}
                        title={row.title}
                        note={row.note}
                        noteTone={row.badge?.tone ?? "muted"}
                        where={row.where}
                        term={row.term}
                        badge={row.badge}
                        mark={g.id === "done" ? "unread" : g.id === "working" ? "working" : null}
                        time={row.time}
                        onPress={() => openRow(row)}
                        testID={`row-${row.term.address}`}
                      />
                    </View>
                  ))}
                </ListCard>
              </View>
            ))
          ) : (
            <View class="items-center justify-center gap-2 py-20">
              <Text class="text-[15px] text-muted-foreground">{emptyText()}</Text>
            </View>
          )}
        </Scroll>

        <BottomSheet
          open={newTermOpen()}
          onClose={() => newTermOpen.set(false)}
          title="新建终端"
          detents={fitDetent(newTermSpaces().length, 50)}
        >
          <Scroll class="flex-1" contentClass="pb-8">
            {newTermSpaces().map((s) => (
              <Button
                onPress={() => createTerminalIn(s.space)}
                class="min-h-[50px] flex-row items-center gap-3 px-5 active:bg-secondary/60"
                testID={`add-${s.space.id}`}
              >
                <MonogramBadge label={s.name} />
                <Text class="min-w-0 flex-1 text-[16.5px] text-foreground" style={{ numberOfLines: 1 }}>{s.name}</Text>
              </Button>
            ))}
          </Scroll>
        </BottomSheet>
      </View>
    </NavPage>
  );
}
