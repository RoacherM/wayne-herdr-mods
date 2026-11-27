import "./src/shim";
import { computed, effect, host, mount, setColorScheme, signal, Storage } from "nsh";
import { createNavStack, NavStack } from "nsh/base";
import { addingMac, boot, clientLog, paired } from "./src/conn";
import { HomeShell } from "./src/screens/HomeShell";
import { PairScreen } from "./src/screens/PairScreen";
import { PreviewScreen } from "./src/screens/PreviewScreen";
import { type AppearancePref, SettingsScreen } from "./src/screens/SettingsScreen";
import { TermScreen } from "./src/screens/TermScreen";

type Route =
  | { name: "home" }
  | { name: "settings" }
  | { name: "term"; address: string }
  | { name: "preview"; rootId: string; path: string; title: string };

const nav = createNavStack<Route>([{ name: "home" }]);
const APPEARANCE_KEY = "herdr-appearance";
const appearance = signal<AppearancePref>("dark");

function applyAppearance(next: AppearancePref) {
  appearance.set(next);
  setColorScheme(next);
  if (host.available()) host.call("ui.appearance", { mode: next }).catch(() => {});
}

applyAppearance("dark");

function routeDesc(r: Route): string {
  if (r.name === "term") return `term:${r.address}`;
  if (r.name === "preview") return `preview:${r.path}`;
  return r.name;
}

effect(() => {
  clientLog("info", "nav.routes", { stack: nav.routes().map(routeDesc) });
});

function openTerm(address: string, reason = "tap") {
  const routes = nav.routes();
  const top = routes[routes.length - 1];
  clientLog("info", "nav.openTerm", { address, reason, stack: routes.map(routeDesc) });
  if (top?.name === "term" && top.address === address && routes.length === 2) return;
  if (routes.length === 1 && routes[0]?.name === "home") {
    nav.push({ name: "term", address });
    return;
  }
  nav.setRoutes([{ name: "home" }, { name: "term", address }]);
}

function openSettings() {
  const routes = nav.routes();
  if (routes[routes.length - 1]?.name === "settings") return;
  nav.setRoutes([{ name: "home" }, { name: "settings" }]);
}

function openPreview(rootId: string, path: string, title: string) {
  const routes = nav.routes();
  const top = routes[routes.length - 1];
  if (top?.name === "preview" && top.rootId === rootId && top.path === path) return;
  clientLog("info", "nav.openPreview", { rootId, path, title });
  nav.push({ name: "preview", rootId, path, title });
}

async function initAppearance() {
  try {
    const saved = await Storage.getItem(APPEARANCE_KEY);
    if (saved === "dark" || saved === "light" || saved === "system") {
      applyAppearance(saved);
    }
  } catch {}
}

function updateAppearance(next: AppearancePref) {
  applyAppearance(next);
  Storage.setItem(APPEARANCE_KEY, next).catch(() => {});
}

function App() {
  const showHome = computed(() => Boolean(paired()) && !addingMac());
  return (
    <If when={showHome()} else={<PairScreen />}>
      <NavStack state={nav} style={{ flex: 1 }}>
        {(route) =>
          route.name === "home" ? (
            <HomeShell onOpenTerm={openTerm} onOpenSettings={openSettings} />
          ) : route.name === "settings" ? (
            <SettingsScreen
              appearance={appearance}
              onChangeAppearance={updateAppearance}
              onBack={() => nav.pop()}
            />
          ) : route.name === "preview" ? (
            <PreviewScreen
              rootId={route.rootId}
              path={route.path}
              title={route.title}
              onBack={() => nav.pop()}
            />
          ) : (
            <TermScreen
              address={route.address}
              onBack={() => nav.pop()}
              onOpenPreview={openPreview}
            />
          )
        }
      </NavStack>
    </If>
  );
}

initAppearance();
boot();
mount(App);
