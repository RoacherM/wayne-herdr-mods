// The Usage tab (DESIGN.md「手机上的用量（2026-12-06）」): the chosen Mac's coding plans, one inset group per
// provider, one row per limit window. The Mac asks the providers with its own logins; only figures, plan names
// and messages come over (`usage.cached`, then `usage.read`). The figures are the Mac's at once, fresh ones
// after, then every minute while the tab shows and the app is in front; pulling down asks now.
import { computed, effect, lifecycle, safeArea, Scroll, signal, Text, untracked } from "nsh";
import { desktops, paired, problem, rpc, status, wake } from "../conn";
import { accountNote, asOf, planText, providerIcon, usageBanner, usageEmpty, windowRow, type UsageReport } from "../usage";
import { ProgIcon } from "../ui/controls";
import { EDGE, HEADER_TO_ROW_END, TAB_BAR_ROOM, WorkspaceGroup } from "../ui/home";
import { CardNote, UsageWindowRow } from "../ui/usage";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { colors, font } from "@/lib/ui/theme";

const EVERY_MS = 60_000;
/** A pass on the Mac waits for its slowest provider (`agy` alone takes about 7 s). */
const READ_MS = 45_000;

/** Each Mac's last report, kept across visits to the tab and Mac switches: the tab opens on figures. */
const reports = signal<Record<string, UsageReport>>({});

export function UsageTab() {
  const error = signal<string>("");
  const refreshing = signal<boolean>(false);
  const mac = computed(() => paired()?.desktopId ?? "");
  /** The phone's clock, a minute at a time: a kept report keeps ageing while nothing new comes (offline). */
  const now = signal(Date.now());
  // The chosen Mac's last report, as of now (ios/src/usage.ts asOf): never older figures dressed as current.
  const report = computed(() => {
    const r = reports()[mac()];
    return r ? asOf(r, now()) : null;
  });
  /** A Mac with an older wayne-herdr-mods has no usage methods: it is not asked again. */
  const unsupported = () => /usage\.(cached|read)/.test(untracked(error));

  /**
   * One answer from the chosen Mac; true when it came. An answer for a Mac no longer chosen is still kept;
   * its error is not (it is not this Mac's), nor one from a pass that has ended (`live()` false).
   */
  async function load(method: "usage.cached" | "usage.read", live: () => boolean = () => true): Promise<boolean> {
    const id = untracked(mac);
    const mine = () => live() && id === untracked(mac);
    try {
      const r = (await rpc(method, {}, READ_MS)) as UsageReport;
      reports.set({ ...untracked(reports), [id]: r });
      if (mine()) error.set("");
      return true;
    } catch (e: any) {
      if (mine()) error.set(String(e?.message ?? e));
      return false;
    }
  }

  // Connected, in front, this Mac: what it has at once, then fresh figures, then every minute.
  effect(() => {
    if (status() !== "ready" || lifecycle() !== "active") return;
    mac();
    error.set("");
    let gone = false;
    const live = () => !gone;
    (async () => {
      // A cached answer lost to the link moving (relay → direct) still goes on to fresh figures.
      if (await load("usage.cached", live) || (live() && !unsupported())) await load("usage.read", live);
    })();
    const timer = setInterval(() => {
      if (!unsupported()) load("usage.read", live);
    }, EVERY_MS);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  });

  // The clock moves while the tab shows, connected or not.
  effect(() => {
    if (lifecycle() !== "active") return;
    now.set(Date.now());
    const tick = setInterval(() => now.set(Date.now()), EVERY_MS);
    return () => clearInterval(tick);
  });

  async function pullToRefresh() {
    refreshing.set(true);
    try {
      if (status() === "ready") await load("usage.read");
      else wake();
      now.set(Date.now());
    } finally {
      refreshing.set(false);
    }
  }

  const empty = computed(() => usageEmpty({ status: status(), problem: problem(), report: report(), error: error() }));
  const banner = computed(() =>
    usageBanner({ status: status(), problem: problem(), error: error(), hasFigures: Boolean(report()?.accounts.length) }),
  );
  const macName = computed(() => (desktops().length > 1 ? paired()?.desktopName ?? "" : ""));

  return (
    <Scroll
      class="flex-1 bg-background"
      contentStyle={{ paddingTop: 4, paddingBottom: safeArea().bottom + TAB_BAR_ROOM + 16 }}
      refreshing={refreshing()}
      onRefresh={pullToRefresh}
    >
      {report()?.accounts.length ? (
        <>
          <If when={banner()}>
            <Text style={{ paddingHorizontal: EDGE + 20, paddingTop: 4, fontSize: font.size("detail"), color: colors.mutedForeground, numberOfLines: 2 }}>
              {banner()}
            </Text>
          </If>
          {report()!.accounts.map((a) => {
            const plan = planText(a);
            const said = accountNote(a);
            return (
              <WorkspaceGroup
                title={a.label}
                leading={<ProgIcon icon={providerIcon(a.id)} size={18} tone="muted" />}
                action={
                  plan ? (
                    <Text style={{ marginEnd: HEADER_TO_ROW_END, fontSize: font.size("body"), color: colors.mutedForeground, numberOfLines: 1 }}>
                      {plan}
                    </Text>
                  ) : undefined
                }
              >
                {a.windows.map((w, i) => (
                  <UsageWindowRow first={i === 0} row={windowRow(w, now())} testID={`usage-${a.id}-${w.id}`} />
                ))}
                {said ? <CardNote first={a.windows.length === 0} text={said.text} tone={said.tone} /> : null}
              </WorkspaceGroup>
            );
          })}
          <If when={macName()}>
            <Text style={{ paddingHorizontal: EDGE + 20, paddingTop: 16, fontSize: font.size("detail"), color: colors.mutedForeground }}>
              {`From ${macName()}`}
            </Text>
          </If>
        </>
      ) : empty() ? (
        <Empty style={{ paddingTop: 80 }}>
          <EmptyHeader>
            <EmptyTitle style={{ color: colors.mutedForeground }}>{empty()}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Empty style={{ paddingTop: 80 }}>
          <Spinner tint={colors.mutedForeground} accessibilityLabel="Loading usage" />
        </Empty>
      )}
    </Scroll>
  );
}
