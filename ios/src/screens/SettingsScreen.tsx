// The Settings tab of the home dock (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): which Mac, pairing and
// removing Macs, notifications, appearance. Rows are list.tsx's, on shadcn-nsh's parts.
import { computed, safeArea, Scroll, signal, View } from "nsh";
import type { JSX } from "nsh/types";
import { AlertDialog, Button, Input } from "nsh/base";
import { Bell, BellRing, Check, Globe, Laptop, Monitor, ScanLine, Search, SlidersHorizontal, SunMoon, Trash } from "lucide";
import {
  addingMac, connVia, desktops, disableNotifications, enableNotifications, forget, info, macStatuses,
  notifyEnabled, notifyPermission, paired, refreshNotifyStatus, sendTestNotification, status, switchDesktop,
  type Saved,
} from "../conn";
import { BottomSheet, fitDetent, GlassCapsule, STATUS_TEXT, tapHaptic } from "../ui/controls";
import { ListGroup, ListRow, PageTitle, RowIcon, SwitchRow, ValueRow } from "../ui/list";
import { Icon } from "@/lib/ui/icons";
import { density } from "@/lib/ui/surface";
import { colors } from "@/lib/ui/theme";

export type AppearancePref = "system" | "dark" | "light";

const APPEARANCE_LABEL: Record<AppearancePref, string> = {
  system: "System",
  dark: "Dark",
  light: "Light",
};

export function SettingsTab(props: {
  appearance: () => AppearancePref;
  onChangeAppearance: (next: AppearancePref) => void;
}) {
  const setSearchOpen = signal<boolean>(false);
  const setQuery = signal<string>("");
  const picker = signal<null | "macs" | "appearance">(null);
  const testResult = signal<string>("");
  refreshNotifyStatus();

  const macName = computed(() => paired()?.desktopName ?? info()?.desktopName ?? "Mac");
  const pushOn = computed(() => notifyEnabled() && notifyPermission() === "granted");

  async function toggleNotify(want: boolean) {
    tapHaptic();
    try {
      if (want) await enableNotifications();
      else await disableNotifications();
    } catch {}
  }

  async function runTestNotify() {
    tapHaptic();
    try {
      await sendTestNotification();
      testResult.set("Sent");
      setTimeout(() => testResult.set(""), 1800);
    } catch (e: any) {
      testResult.set(e.message ? "Failed" : "");
      setTimeout(() => testResult.set(""), 2000);
    }
  }

  async function confirmForget(desktopId?: string) {
    tapHaptic();
    const target = desktops().find((d) => d.desktopId === desktopId) ?? paired();
    const name = target?.desktopName || "Mac";
    const res = await AlertDialog.show({
      title: "Remove this Mac?",
      description: `You'll need to scan again to connect ${name}.`,
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "remove", label: "Remove", role: "destructive" },
      ],
    });
    if (res.action === "remove") {
      await forget(desktopId);
    }
  }

  function matchSetting(keywords: string) {
    const q = setQuery().trim().toLowerCase();
    return !q || keywords.toLowerCase().includes(q);
  }

  /** A row of a group: the words a search matches, and the row, told whether it is the group's first. */
  type Setting = { keys: string; row: (first: boolean) => JSX.Element };

  /** The groups, each with the rows the search leaves; a group with none left is not drawn. */
  const groups = computed(() => {
    const all: { title?: string; rows: Setting[] }[] = [
      {
        title: "Connection",
        rows: [
          {
            keys: "current mac computer",
            row: (first) => (
              <ListRow
                first={first}
                leading={<RowIcon icon={Laptop} />}
                label="Current Mac"
                value={macName()}
                chevron
                onPress={() => { tapHaptic(); picker.set("macs"); }}
              />
            ),
          },
          {
            keys: "paired macs computers",
            row: (first) => (
              <ListRow
                first={first}
                leading={<RowIcon icon={Monitor} />}
                label="Paired Macs"
                value={String(desktops().length)}
                chevron
                onPress={() => { tapHaptic(); picker.set("macs"); }}
              />
            ),
          },
          {
            keys: "notifications push alerts",
            row: (first) => (
              <SwitchRow
                first={first}
                leading={<RowIcon icon={Bell} />}
                label="Notifications"
                checked={pushOn()}
                onChange={toggleNotify}
                testID="toggle-notify"
              />
            ),
          },
        ],
      },
      {
        rows: [
          {
            keys: "appearance dark light theme",
            row: (first) => (
              <ListRow
                first={first}
                leading={<RowIcon icon={SunMoon} />}
                label="Appearance"
                value={APPEARANCE_LABEL[props.appearance()]}
                chevron
                onPress={() => { tapHaptic(); picker.set("appearance"); }}
                testID="settings-appearance"
              />
            ),
          },
          {
            keys: "connected via relay direct lan network",
            row: (first) => (
              <ValueRow
                first={first}
                leading={<RowIcon icon={Globe} />}
                label="Connected via"
                value={connVia() === "direct" ? "Local network" : (paired()?.relay ?? "Relay").replace(/^https?:\/\//, "")}
              />
            ),
          },
          {
            keys: "send test notification",
            row: (first) => (
              <ListRow
                first={first}
                leading={<RowIcon icon={BellRing} />}
                label="Send test notification"
                value={testResult()}
                onPress={runTestNotify}
                testID="test-notify"
              />
            ),
          },
        ],
      },
      {
        title: "Devices",
        rows: [
          {
            keys: "pair new mac scan qr",
            row: (first) => (
              <ListRow
                first={first}
                leading={<RowIcon icon={ScanLine} tone="brand" />}
                label="Pair a Mac"
                tone="brand"
                onPress={() => { tapHaptic(); addingMac.set(true); }}
                testID="add-mac"
              />
            ),
          },
          {
            keys: "remove forget unpair mac",
            row: (first) => (
              <ListRow
                first={first}
                leading={<RowIcon icon={Trash} tone="danger" />}
                label="Remove this Mac"
                tone="danger"
                onPress={() => confirmForget()}
                testID="forget-mac"
              />
            ),
          },
        ],
      },
    ];
    return all
      .map((g) => ({ title: g.title, rows: g.rows.filter((r) => matchSetting(r.keys)) }))
      .filter((g) => g.rows.length);
  });

  return (
    <View class="relative flex-1">
      <View class="flex-row items-center justify-end pt-2 pr-4 pb-1 pl-3.5">
        <GlassCapsule class="h-[42px] gap-0.5 px-1">
          <Button
            onPress={() => { tapHaptic(); picker.set("appearance"); }}
            class="h-9 w-10 items-center justify-center rounded-full active:bg-secondary"
            accessibilityLabel="Appearance"
          >
            <Icon icon={SlidersHorizontal} size={19} tint={colors.foreground} />
          </Button>
          <Button
            onPress={() => {
              tapHaptic();
              const next = !setSearchOpen();
              setSearchOpen.set(next);
              if (!next) setQuery.set("");
            }}
            class="h-9 w-10 items-center justify-center rounded-full active:bg-secondary"
            accessibilityLabel="Search settings"
          >
            <Icon icon={Search} size={19} tint={colors.foreground} />
          </Button>
        </GlassCapsule>
      </View>
      <PageTitle>Settings</PageTitle>

      <If when={setSearchOpen()}>
        <View class="px-4 pt-3">
          <GlassCapsule class="h-11 gap-2.5 px-3.5">
            <Icon icon={Search} size={17} tint={colors.mutedForeground} />
            <Input
              value={setQuery()}
              onChange={(e) => setQuery.set(e.value)}
              placeholder="Search settings"
              autoCapitalize="none"
              autoCorrect={false}
              class="flex-1 text-[16px] text-foreground"
            />
          </GlassCapsule>
        </View>
      </If>

      <Scroll class="flex-1" contentStyle={{ paddingBottom: safeArea().bottom + 108 }}>
        {groups().map((g) => (
          <ListGroup title={g.title}>{g.rows.map((r, i) => r.row(i === 0))}</ListGroup>
        ))}
      </Scroll>

      <BottomSheet
        open={picker() === "macs"}
        onClose={() => picker.set(null)}
        title="Paired Macs"
        detents={fitDetent(desktops().length + 1, 62)}
      >
        <Scroll class="flex-1" contentStyle={{ paddingHorizontal: density.pad + 4, paddingBottom: 32 }}>
          {desktops().map((d: Saved, i) => {
            const active = d.desktopId === paired()?.desktopId;
            const st = active ? status() : (macStatuses()[d.desktopId] ?? "idle");
            return (
              <ListRow
                first={i === 0}
                label={d.desktopName || "Mac"}
                detail={STATUS_TEXT[st] ?? st}
                trailing={active ? <Icon icon={Check} size={18} tint={colors.brand} /> : undefined}
                onPress={() => { tapHaptic(); switchDesktop(d.desktopId); picker.set(null); }}
                testID={`mac-${d.desktopId}`}
              />
            );
          })}
          <ListRow
            first={false}
            leading={<RowIcon icon={ScanLine} tone="brand" />}
            label="Pair a Mac"
            tone="brand"
            onPress={() => { tapHaptic(); picker.set(null); addingMac.set(true); }}
          />
        </Scroll>
      </BottomSheet>

      <BottomSheet
        open={picker() === "appearance"}
        onClose={() => picker.set(null)}
        title="Appearance"
        detents={fitDetent(3, 50)}
      >
        <View style={{ paddingHorizontal: density.pad + 4, paddingBottom: 24 }}>
          {(["system", "dark", "light"] as AppearancePref[]).map((mode, i) => (
            <ListRow
              first={i === 0}
              label={APPEARANCE_LABEL[mode]}
              trailing={props.appearance() === mode ? <Icon icon={Check} size={18} tint={colors.brand} /> : undefined}
              onPress={() => {
                tapHaptic();
                props.onChangeAppearance(mode);
                picker.set(null);
              }}
              testID={`appearance-${mode}`}
            />
          ))}
        </View>
      </BottomSheet>
    </View>
  );
}
