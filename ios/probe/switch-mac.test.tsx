// The home screen shows one Mac at a time, and switching Macs in Settings changes it, on a real
// platform (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」). Two fake Macs; only MacBook Pro has the
// storyforge workspaces, so its rows tell the two apart. Screenshots for the design review.
//   npm run relay:dev
//   FAKE_NAME='MacBook Pro' node dev/fake-desktop.mjs
//   FAKE_SESSION=relay-ui-2 FAKE_NAME='Mac mini' node dev/fake-desktop.mjs
//   node dev/many-spaces.mjs                          (adds the storyforge workspaces to MacBook Pro)
//   write both LINK lines to probe/link.json as { "link": MacBook Pro's, "link2": Mac mini's } (each pairs once)
//   cd ios && nsh test probe/switch-mac.test.tsx --target ios   → /tmp/shots-switch/*.png
import { expect, open, test } from "nsh/test";
import cfg from "./link.json";

const SHOTS = "/tmp/shots-switch";

test("home shows the Mac chosen in Settings, and only it", async () => {
  const app = await open("../App.tsx", { network: "live" });
  const proRows = () => app.texts().some((s) => s.startsWith("storyforge"));

  await app.waitFor("id:pair-link", { timeout: 15000 });
  await app.paste("id:pair-link", { text: cfg.link });
  await app.submit("id:pair-link");
  await app.waitFor("text:收件箱", { timeout: 20000 });
  await app.waitUntil(proRows, { timeout: 20000 });
  await app.screenshot(`${SHOTS}/1-pro.png`);

  // Pairing a second Mac makes it the current one: home now shows Mac mini, and none of MacBook Pro's rows.
  await app.press("id:settings");
  await app.waitFor("id:add-mac", { timeout: 5000 });
  await app.press("id:add-mac");
  await app.waitFor("id:pair-link", { timeout: 10000 });
  await app.paste("id:pair-link", { text: (cfg as any).link2 });
  await app.submit("id:pair-link");
  await app.waitFor("id:settings-back", { timeout: 20000 });
  await app.press("id:settings-back");
  await app.waitFor("text:需要你", { timeout: 20000 });
  await app.wait(2500);
  expect(proRows()).toBe(false);
  expect(app.texts().some((s) => s.startsWith("Mac mini"))).toBe(true);
  expect(app.texts().some((s) => s.startsWith("MacBook Pro"))).toBe(false);
  await app.screenshot(`${SHOTS}/2-mini.png`);

  // Switch back to MacBook Pro in Settings: home follows.
  await app.press("id:settings");
  await app.waitFor("text:当前电脑", { timeout: 5000 });
  await app.press("text:当前电脑");
  await app.wait(900);
  await app.screenshot(`${SHOTS}/3-picker.png`);
  await app.press("text:MacBook Pro");
  await app.wait(700);
  await app.press("id:settings-back");
  await app.waitUntil(proRows, { timeout: 20000 });
  expect(app.texts().some((s) => s.startsWith("MacBook Pro"))).toBe(true);
  expect(app.texts().some((s) => s.startsWith("Mac mini"))).toBe(false);
  await app.screenshot(`${SHOTS}/4-pro-again.png`);

  // New terminal lists this Mac's workspaces only.
  await app.press("id:new-term");
  await app.wait(900);
  await app.screenshot(`${SHOTS}/5-new-term.png`);
  await app.back();
  await app.wait(700);

  await app.press("id:settings");
  await app.waitFor("id:settings-appearance", { timeout: 5000 });
  await app.press("id:settings-appearance");
  await app.wait(700);
  await app.press("id:appearance-light");
  await app.wait(700);
  await app.press("id:settings-back");
  await app.wait(900);
  await app.screenshot(`${SHOTS}/6-pro-light.png`);
}, 150000);
