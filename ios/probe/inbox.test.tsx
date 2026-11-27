// The inbox across two Macs, on a real platform (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): pair
// one, add a second from Settings, and both Macs' terminals share one set of groups, each row naming
// its Mac. Screenshots for the design review, dark and light.
//   npm run relay:dev
//   FAKE_NAME='MacBook Pro' node dev/fake-desktop.mjs
//   FAKE_SESSION=relay-ui-2 FAKE_NAME='Mac mini' node dev/fake-desktop.mjs
//   write both LINK lines to probe/link.json as { "link": …, "link2": … } (each pairs once)
//   cd ios && nsh test probe/inbox.test.tsx --target ios   → /tmp/shots-inbox/*.png
import { expect, open, test } from "nsh/test";
import cfg from "./link.json";

const SHOTS = "/tmp/shots-inbox";

test("one inbox for two Macs", async () => {
  const app = await open("../App.tsx", { network: "live" });
  await app.waitFor("id:pair-link", { timeout: 15000 });
  await app.paste("id:pair-link", { text: cfg.link });
  await app.submit("id:pair-link");
  await app.waitFor("text:收件箱", { timeout: 20000 });
  await app.wait(1500);
  // One Mac: rows do not name it.
  expect(app.texts().some((s) => s.endsWith(" ·"))).toBe(false);
  expect(app.shows("id:home-search")).toBe(false);
  await app.screenshot(`${SHOTS}/1-one-mac.png`);

  await app.press("id:settings");
  await app.waitFor("id:add-mac", { timeout: 5000 });
  await app.screenshot(`${SHOTS}/2-settings.png`);
  await app.press("id:add-mac");
  await app.waitFor("id:pair-link", { timeout: 10000 });
  await app.paste("id:pair-link", { text: (cfg as any).link2 });
  await app.submit("id:pair-link");
  await app.waitFor("id:settings-back", { timeout: 20000 });
  await app.press("id:settings-back");
  await app.waitFor("text:Mac mini ·", { timeout: 20000 });
  await app.waitFor("text:MacBook Pro ·", { timeout: 20000 });
  await app.wait(1500);

  const t = app.texts();
  expect(t.indexOf("完成")).toBeGreaterThan(t.indexOf("需要你"));
  expect(t.filter((s) => s === "Mac mini ·").length).toBeGreaterThan(0);
  expect(t.filter((s) => s === "MacBook Pro ·").length).toBeGreaterThan(0);
  await app.screenshot(`${SHOTS}/3-two-macs.png`);

  // A row on the other Mac (the one paired first is not the active one now) opens its terminal.
  await app.press("text:MacBook Pro · >> nth=0");
  await app.waitFor("id:term-web", { timeout: 20000 });
  await app.wait(1500);
  await app.screenshot(`${SHOTS}/3b-other-mac-term.png`);
  await app.press("id:term-back");
  await app.waitFor("text:收件箱", { timeout: 10000 });
  await app.waitFor("text:Mac mini ·", { timeout: 20000 });

  await app.press("id:new-term");
  await app.wait(900);
  await app.screenshot(`${SHOTS}/4-new-term.png`);
  await app.back();
  await app.wait(700);

  await app.press("id:settings");
  await app.waitFor("id:settings-appearance", { timeout: 5000 });
  await app.press("id:settings-appearance");
  await app.wait(700);
  await app.press("id:appearance-light");
  await app.wait(700);
  await app.screenshot(`${SHOTS}/5-settings-light.png`);
  await app.press("id:settings-back");
  await app.wait(900);
  await app.screenshot(`${SHOTS}/6-two-macs-light.png`);
}, 120000);
