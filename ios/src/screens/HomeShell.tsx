// The first screen: the inbox of every paired Mac's terminals, grouped by what they need from you
// (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」). ✎ opens a new terminal, ⚙ pushes Settings.
import { computed, effect, lifecycle, safeArea, Scroll, signal, Text, View } from "nsh";
import { Button, NavPage } from "nsh/base";
import {
  consumePendingNotificationTap, desktops, lists, macStatuses, paired, problem, refresh, refreshNotifyStatus,
  rpcOn, status, switchDesktop, type Space,
} from "../conn";
import { inbox, type InboxRow, type Mac, spaceName } from "../inbox";
import {
  BottomSheet, CardDivider, fitDetent, GlassCircle, Icon, ListCard, MonogramBadge, SectionHeader, SessionRow,
  STATUS_TEXT, tapHaptic,
} from "../ui/controls";
import composeIcon from "../../assets/compose.svg";
import gearIcon from "../../assets/gear.svg";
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

  /** Every paired Mac with its link status (the active link's, or its background link's) and last list. */
  const macs = computed<Mac[]>(() => desktops().map((d) => ({
    id: d.desktopId,
    name: d.desktopName || "Mac",
    status: d.desktopId === paired()?.desktopId ? status() : (macStatuses()[d.desktopId] ?? "connecting"),
    list: lists()[d.desktopId],
  })));
  const view = computed(() => inbox(macs()));
  /** Name each row's Mac only when there is more than one. */
  const manyMacs = computed(() => desktops().length > 1);

  /** The workspaces a new terminal can go in: those of every Mac that is up. */
  const newTermSpaces = computed(() => macs().flatMap((m) => {
    if (m.status !== "ready" || !m.list || (m.list.core && m.list.core !== "online")) return [];
    const byAddr = new Map(m.list.terminals.map((t) => [t.address, t]));
    return m.list.layout.map((sp) => ({ macId: m.id, mac: m.name, space: sp, name: spaceName(sp, byAddr) }));
  }));

  async function openRow(row: InboxRow) {
    tapHaptic();
    if (row.macId !== paired()?.desktopId) await switchDesktop(row.macId);
    props.onOpenTerm(row.term.address, "row");
  }

  async function createTerminalIn(macId: string, sp: Space) {
    if (creating()) return;
    creating.set(true);
    tapHaptic();
    newTermOpen.set(false);
    try {
      const { address } = (await rpcOn(macId, "term.new", { space: sp.id }, 15_000)) as { address: string };
      if (macId !== paired()?.desktopId) await switchDesktop(macId);
      else await refresh();
      props.onOpenTerm(address, "term.new");
    } catch (e: any) {
      problem.set(e.message || "新建终端失败");
    } finally {
      creating.set(false);
    }
  }

  const emptyText = computed(() => {
    if (macs().some((m) => m.status === "ready")) return "暂无终端";
    return STATUS_TEXT[status()] ?? "连接中…";
  });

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
            {view().down.map((line) => (
              <View class="flex-row items-center gap-1.5" testID="mac-down">
                <Icon src={wifiOffIcon} size={14} class="tint-muted-foreground" />
                <Text class="text-[14px] text-muted-foreground" style={{ numberOfLines: 1 }}>{line}</Text>
              </View>
            ))}
            {problem() ? <Text class="text-[14px] text-bad" style={{ numberOfLines: 2 }}>{problem()}</Text> : null}
          </View>

          {view().groups.length ? (
            view().groups.map((g) => (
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
                        mac={manyMacs() ? row.mac : undefined}
                        term={row.term}
                        badge={row.badge}
                        mark={g.id === "done" ? "unread" : g.id === "working" ? "working" : null}
                        time={row.time}
                        onPress={() => openRow(row)}
                        testID={`row-${row.key}`}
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
          detents={fitDetent(newTermSpaces().length, manyMacs() ? 58 : 50)}
        >
          <Scroll class="flex-1" contentClass="pb-8">
            {newTermSpaces().map((s) => (
              <Button
                onPress={() => createTerminalIn(s.macId, s.space)}
                class={`${manyMacs() ? "min-h-[58px]" : "min-h-[50px]"} flex-row items-center gap-3 px-5 active:bg-secondary/60`}
                testID={`add-${s.macId}-${s.space.id}`}
              >
                <MonogramBadge label={s.name} />
                <View class="min-w-0 flex-1 gap-0.5">
                  <Text class="text-[16.5px] text-foreground" style={{ numberOfLines: 1 }}>{s.name}</Text>
                  {manyMacs() ? (
                    <Text class="text-[13px] text-muted-foreground" style={{ numberOfLines: 1 }}>{s.mac}</Text>
                  ) : null}
                </View>
              </Button>
            ))}
          </Scroll>
        </BottomSheet>
      </View>
    </NavPage>
  );
}
