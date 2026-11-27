// The home list, headless, against dev/fake-desktop.mjs (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): the
// chosen Mac's terminals sit under its workspaces, both in the Mac's order; a blocked one says what it waits
// for (to VoiceOver; on screen a dot); ✎ is on each workspace, not in the top corner.
//   npm run relay:dev; node dev/fake-desktop.mjs; node dev/many-spaces.mjs <its data dir>
//   cd ios && nsh test probe/home.test.tsx
import { expect, open, test } from "nsh/test";
import cfg from "./link.json";

test("terminals sit under the Mac's workspaces, in its order", async () => {
  const app = await open("../App.tsx", { network: "live" });
  await app.waitFor("id:pair-link", { timeout: 15000 });
  await app.paste("id:pair-link", { text: cfg.link });
  await app.submit("id:pair-link");
  await app.waitFor("text:herdr-relay", { timeout: 20000 });
  await app.wait(500);

  const t = app.texts();
  const at = (s: string) => t.indexOf(s);
  // Workspaces in the Mac's order: fake-desktop's two, then many-spaces' storyforge.
  expect(at("herdr-relay")).toBeGreaterThan(-1);
  expect(at("site")).toBeGreaterThan(at("herdr-relay"));
  expect(at("storyforge")).toBeGreaterThan(at("site"));
  // herdr-relay's tab in order: claude (blocked: a dot on screen, the wait in its VoiceOver label), then the shell.
  expect(t).not.toContain("Needs approval");
  expect(app.shows("label:claude · tmp, Needs approval, 要运行 npm test 吗？")).toBe(true);
  expect(at("claude · tmp")).toBeLessThan(at("zsh · byronwayne"));
  expect(at("zsh · byronwayne")).toBeLessThan(at("site"));
  // codex's finished message sits under site, its own workspace.
  expect(at("测试全部通过")).toBeGreaterThan(at("site"));
  expect(at("测试全部通过")).toBeLessThan(at("storyforge"));
  // No state groups; ✎ on each workspace and none in the top corner.
  for (const word of ["Needs you", "Done", "Working", "Idle"]) expect(t).not.toContain(word);
  expect(app.shows("id:add-s1")).toBe(true);
  expect(app.shows("id:add-s2")).toBe(true);
  expect(app.shows("id:new-term")).toBe(false);
  // The address is not shown as a time.
  expect(t.some((s) => /^t(?=[0-9a-z]*[0-9])[0-9a-z]{2,4}$/.test(s))).toBe(false);
}, 60000);
