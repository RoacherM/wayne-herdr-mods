// Settings, a page of its own pushed from the inbox's ⚙ (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」):
// which Mac, pairing and removing Macs, notifications, appearance.
import { computed, safeArea, Scroll, signal, Text, View } from "nsh";
import { AlertDialog, Button, Input, NavPage } from "nsh/base";
import {
  addingMac, connVia, desktops, disableNotifications, enableNotifications, forget, info, macStatuses,
  notifyEnabled, notifyPermission, paired, refreshNotifyStatus, sendTestNotification, status, switchDesktop,
  type Saved,
} from "../conn";
import {
  AppSwitch, BottomSheet, fitDetent, GlassCapsule, GlassCircle, Icon, RowDivider, SettingsGroup, SettingsRow,
  STATUS_TEXT, tapHaptic,
} from "../ui/controls";
import bellIcon from "../../assets/bell.svg";
import brushIcon from "../../assets/brush.svg";
import checkIcon from "../../assets/check.svg";
import chevronIcon from "../../assets/chevron.svg";
import clockIcon from "../../assets/clock.svg";
import globeIcon from "../../assets/globe.svg";
import monitorIcon from "../../assets/monitor.svg";
import scanIcon from "../../assets/scan.svg";
import searchIcon from "../../assets/search.svg";
import slidersIcon from "../../assets/sliders.svg";
import trashIcon from "../../assets/trash.svg";
import userIcon from "../../assets/user.svg";

export type AppearancePref = "system" | "dark" | "light";

const APPEARANCE_LABEL: Record<AppearancePref, string> = {
  system: "跟随系统",
  dark: "深色",
  light: "浅色",
};

export function SettingsScreen(props: {
  appearance: () => AppearancePref;
  onChangeAppearance: (next: AppearancePref) => void;
  onBack: () => void;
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
      testResult.set("已发送");
      setTimeout(() => testResult.set(""), 1800);
    } catch (e: any) {
      testResult.set(e.message ? "失败" : "");
      setTimeout(() => testResult.set(""), 2000);
    }
  }

  async function confirmForget(desktopId?: string) {
    tapHaptic();
    const target = desktops().find((d) => d.desktopId === desktopId) ?? paired();
    const name = target?.desktopName || "Mac";
    const res = await AlertDialog.show({
      title: "移除当前电脑？",
      description: `需要重新扫码才能连接 ${name}。`,
      actions: [
        { id: "cancel", label: "取消", role: "cancel" },
        { id: "remove", label: "移除", role: "destructive" },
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

  return (
    <NavPage title="设置" headerVisible={false}>
      <View class="relative flex-1 bg-background pt-[env(safe-area-inset-top)]">
        <View class="flex-row items-center justify-between pt-2 pr-4 pb-1 pl-3.5">
          <GlassCircle onPress={() => { tapHaptic(); props.onBack(); }} size={42} accessibilityLabel="返回" testID="settings-back">
            <View style={{ rotate: "180deg" }}>
              <Icon src={chevronIcon} size={20} class="tint-foreground" />
            </View>
          </GlassCircle>
          <GlassCapsule class="h-[42px] gap-0.5 px-1">
            <Button
              onPress={() => { tapHaptic(); picker.set("appearance"); }}
              class="h-9 w-10 items-center justify-center rounded-full active:bg-secondary"
              accessibilityLabel="外观"
            >
              <Icon src={slidersIcon} size={19} class="tint-foreground" />
            </Button>
            <Button
              onPress={() => {
                tapHaptic();
                const next = !setSearchOpen();
                setSearchOpen.set(next);
                if (!next) setQuery.set("");
              }}
              class="h-9 w-10 items-center justify-center rounded-full active:bg-secondary"
              accessibilityLabel="搜索设置"
            >
              <Icon src={searchIcon} size={19} class="tint-foreground" />
            </Button>
          </GlassCapsule>
        </View>
        <Text class="pt-2 pr-4 pb-3 pl-5 text-[32px] font-bold tracking-[-0.02em] text-foreground">设置</Text>

        <If when={setSearchOpen()}>
          <View class="px-[18px] pb-3">
            <GlassCapsule class="h-11 gap-2.5 px-3.5">
              <Icon src={searchIcon} size={17} class="tint-muted-foreground" />
              <Input
                value={setQuery()}
                onChange={(e) => setQuery.set(e.value)}
                placeholder="搜索设置"
                autoCapitalize="none"
                autoCorrect={false}
                class="flex-1 text-[16px] text-foreground"
              />
            </GlassCapsule>
          </View>
        </If>

        <Scroll class="flex-1" contentClass="gap-5 px-4 pt-1" contentStyle={{ paddingBottom: safeArea().bottom + 24 }}>
          <SettingsGroup title="连接">
            {matchSetting("当前电脑 mac") ? (
              <SettingsRow
                icon={userIcon}
                label="当前电脑"
                value={macName()}
                onPress={() => { tapHaptic(); picker.set("macs"); }}
              />
            ) : null}
            {matchSetting("当前电脑 mac") && matchSetting("已配对电脑 环境") ? <RowDivider /> : null}
            {matchSetting("已配对电脑 环境") ? (
              <SettingsRow
                icon={monitorIcon}
                label="已配对电脑"
                value={String(desktops().length)}
                onPress={() => { tapHaptic(); picker.set("macs"); }}
              />
            ) : null}
            {matchSetting("已配对电脑 环境") && matchSetting("通知 推送") ? <RowDivider /> : null}
            {matchSetting("通知 推送") ? (
              <SettingsRow
                icon={bellIcon}
                label="通知"
                trailing={
                  <AppSwitch
                    checked={pushOn()}
                    onChange={toggleNotify}
                    accessibilityLabel="状态通知"
                    testID="toggle-notify"
                  />
                }
              />
            ) : null}
          </SettingsGroup>

          <SettingsGroup>
            {matchSetting("外观 深色 浅色 主题") ? (
              <SettingsRow
                icon={brushIcon}
                label="外观"
                value={APPEARANCE_LABEL[props.appearance()]}
                onPress={() => { tapHaptic(); picker.set("appearance"); }}
                testID="settings-appearance"
              />
            ) : null}
            {matchSetting("外观 深色 浅色 主题") && matchSetting("中继 直连 通道") ? <RowDivider /> : null}
            {matchSetting("中继 直连 通道") ? (
              <SettingsRow
                icon={globeIcon}
                label="连接通道"
                value={connVia() === "direct" ? "局域网直连" : (paired()?.relay ?? "中继").replace(/^https?:\/\//, "")}
                showChevron={false}
              />
            ) : null}
            {matchSetting("中继 直连 通道") && matchSetting("发送测试通知") ? <RowDivider /> : null}
            {matchSetting("发送测试通知") ? (
              <SettingsRow
                icon={clockIcon}
                label="发送测试通知"
                value={testResult()}
                onPress={runTestNotify}
                testID="test-notify"
              />
            ) : null}
          </SettingsGroup>

          <SettingsGroup title="设备">
            {matchSetting("配对新电脑 扫码") ? (
              <SettingsRow
                icon={scanIcon}
                label="配对新电脑"
                onPress={() => { tapHaptic(); addingMac.set(true); }}
                testID="add-mac"
              />
            ) : null}
            {matchSetting("配对新电脑 扫码") && matchSetting("移除当前电脑 解绑") ? <RowDivider /> : null}
            {matchSetting("移除当前电脑 解绑") ? (
              <SettingsRow
                icon={trashIcon}
                label="移除当前电脑"
                tone="danger"
                onPress={() => confirmForget()}
                testID="forget-mac"
              />
            ) : null}
          </SettingsGroup>
        </Scroll>

        <BottomSheet
          open={picker() === "macs"}
          onClose={() => picker.set(null)}
          title="已配对电脑"
          detents={fitDetent(desktops().length, 52, 58)}
        >
          <Scroll class="flex-1" contentClass="pb-8">
            {desktops().map((d: Saved) => {
              const active = d.desktopId === paired()?.desktopId;
              const st = active ? status() : (macStatuses()[d.desktopId] ?? "idle");
              return (
                <Button
                  onPress={() => { tapHaptic(); switchDesktop(d.desktopId); picker.set(null); }}
                  class="min-h-[52px] flex-row items-center justify-between gap-3 px-5 active:bg-secondary/60"
                  testID={`mac-${d.desktopId}`}
                >
                  <View class="flex-1 gap-0.5">
                    <Text class="text-[16.5px] font-medium text-foreground" style={{ numberOfLines: 1 }}>
                      {d.desktopName || "Mac"}
                    </Text>
                    <Text class="text-[13px] text-muted-foreground">
                      {STATUS_TEXT[st] ?? st}
                    </Text>
                  </View>
                  {active ? <Icon src={checkIcon} size={18} class="tint-accent" /> : null}
                </Button>
              );
            })}
            <Button
              onPress={() => { tapHaptic(); picker.set(null); addingMac.set(true); }}
              class="mt-2 min-h-[50px] flex-row items-center gap-3 px-5 active:bg-secondary/60"
            >
              <Icon src={scanIcon} size={18} class="tint-accent" />
              <Text class="text-[16px] font-medium text-accent">配对新电脑</Text>
            </Button>
          </Scroll>
        </BottomSheet>

        <BottomSheet
          open={picker() === "appearance"}
          onClose={() => picker.set(null)}
          title="外观"
          detents={[{ fraction: 0.36 }]}
        >
          <View class="pb-6">
            {(["system", "dark", "light"] as AppearancePref[]).map((mode) => (
              <Button
                onPress={() => {
                  tapHaptic();
                  props.onChangeAppearance(mode);
                  picker.set(null);
                }}
                class="min-h-[50px] flex-row items-center justify-between px-5 active:bg-secondary/60"
                testID={`appearance-${mode}`}
              >
                <Text class="text-[16.5px] text-foreground">{APPEARANCE_LABEL[mode]}</Text>
                {props.appearance() === mode ? <Icon src={checkIcon} size={18} class="tint-accent" /> : null}
              </Button>
            ))}
          </View>
        </BottomSheet>
      </View>
    </NavPage>
  );
}
