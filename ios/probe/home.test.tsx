// The home inbox, headless, against dev/fake-desktop.mjs (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): terminals are
// grouped by what they need from you, in that order; a blocked one says what it waits for (to VoiceOver;
// on screen a dot); there is no search, and rows do not name the Mac.
//   npm run relay:dev; node dev/fake-desktop.mjs; node dev/many-spaces.mjs <its data dir>
//   cd ios && nsh test probe/home.test.tsx
import { expect, open, test } from "nsh/test";
import cfg from "./link.json";

test("inbox groups by what each terminal needs", async () => {
  const app = await open("../App.tsx", { network: "live" });
  await app.waitFor("id:pair-link", { timeout: 15000 });
  await app.paste("id:pair-link", { text: cfg.link });
  await app.submit("id:pair-link");
  await app.waitFor("text:需要你", { timeout: 20000 });
  await app.wait(500);

  const t = app.texts();
  const at = (s: string) => t.indexOf(s);
  // Groups in order: needs you → done → idle (fake-desktop has no working terminal left by now).
  expect(at("需要你")).toBeGreaterThan(-1);
  expect(at("完成")).toBeGreaterThan(at("需要你"));
  expect(at("空闲")).toBeGreaterThan(at("完成"));
  // A blocked permission prompt is a dot on screen and says so to VoiceOver; codex's finished message sits under 完成.
  expect(t).not.toContain("等你确认");
  expect(app.shows("label:herdr-relay · tmp，等你确认，要运行 npm test 吗？")).toBe(true);
  expect(at("测试全部通过")).toBeGreaterThan(at("完成"));
  expect(at("测试全部通过")).toBeLessThan(at("空闲"));
  // The address is not shown as a time.
  expect(t.some((s) => /^t(?=[0-9a-z]*[0-9])[0-9a-z]{2,4}$/.test(s))).toBe(false);

  // No search box, and with one Mac no row names it.
  expect(app.shows("id:home-search")).toBe(false);
  expect(t.some((s) => s.endsWith(" ·"))).toBe(false);
}, 60000);
