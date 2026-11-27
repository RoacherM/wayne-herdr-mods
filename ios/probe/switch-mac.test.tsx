// The home screen's Mac cards, on a real platform (DESIGN.md「原生 App 首页（收件箱）（2026-11-27）」): a card per
// paired Mac, the list under them is the chosen card's Mac, and tapping another card switches. Two fake
// Macs; only MacBook Pro has the storyforge workspaces, so its rows tell the two apart. Screenshots for
// the design review.
//   npm run relay:dev
//   FAKE_NAME='ByronWayne的 MacBook Pro' node dev/fake-desktop.mjs
//   FAKE_SESSION=relay-ui-2 FAKE_NAME='ByronWayne’s Mac mini' node dev/fake-desktop.mjs
//   node dev/many-spaces.mjs                          (adds the storyforge workspaces to MacBook Pro)
//   write both LINK lines to probe/link.json as { "link": MacBook Pro's, "link2": Mac mini's } (each pairs once)
//   cd ios && nsh test probe/switch-mac.test.tsx --target ios   → /tmp/shots-switch/*.png
import { expect, open, test } from "nsh/test";
import cfg from "./link.json";

const SHOTS = "/tmp/shots-switch";

test("a card per Mac; the list is the chosen card's Mac", async () => {
  const app = await open("../App.tsx", { network: "live" });
  const proRows = () => app.texts().some((s) => s.startsWith("storyforge"));
  // The cards, by their short names, in screen order: it does not change when another one is chosen.
  const cards = () => app.texts().filter((s) => s === "Mac mini" || s === "MacBook Pro");

  await app.waitFor("id:pair-link", { timeout: 15000 });
  await app.paste("id:pair-link", { text: cfg.link });
  await app.submit("id:pair-link");
  await app.waitFor("text:Sessions", { timeout: 20000 });
  await app.waitUntil(proRows, { timeout: 20000 });
  await app.screenshot(`${SHOTS}/1-pro.png`);

  // Pair a second Mac from Settings: it becomes the chosen one, and the list is its own.
  await app.press("id:settings");
  await app.waitFor("id:add-mac", { timeout: 5000 });
  await app.press("id:add-mac");
  await app.waitFor("id:pair-link", { timeout: 10000 });
  await app.paste("id:pair-link", { text: (cfg as any).link2 });
  await app.submit("id:pair-link");
  await app.waitFor("text:herdr-relay", { timeout: 20000 });
  await app.wait(2500);
  expect(proRows()).toBe(false);
  expect(cards()).toEqual(["Mac mini", "MacBook Pro"]);
  await app.screenshot(`${SHOTS}/2-mini.png`);

  // Tap MacBook Pro's card: the list follows, and Mac mini's card keeps counting what needs you.
  await app.press("text:MacBook Pro");
  await app.waitUntil(proRows, { timeout: 20000 });
  await app.waitFor("label:ByronWayne’s Mac mini, online, 4 need you", { timeout: 20000 });
  expect(cards()).toEqual(["Mac mini", "MacBook Pro"]);
  await app.screenshot(`${SHOTS}/3-pro-again.png`);

  // ✎ on a workspace opens a new terminal in it, on this Mac.
  await app.press("id:add-s1");
  await app.waitFor("id:composer", { timeout: 15000 });
  await app.wait(1200);
  await app.screenshot(`${SHOTS}/4-new-term.png`);
  await app.press("label:Back");
  await app.waitFor("id:add-s1", { timeout: 10000 });

  await app.press("id:settings");
  await app.waitFor("id:settings-appearance", { timeout: 5000 });
  await app.screenshot(`${SHOTS}/5-settings.png`);
  await app.press("id:settings-appearance");
  await app.wait(700);
  await app.press("id:appearance-light");
  await app.wait(700);
  await app.press("id:tab-sessions");
  await app.wait(900);
  await app.screenshot(`${SHOTS}/6-pro-light.png`);
  await app.press("id:settings");
  await app.press("id:settings-appearance");
  await app.wait(700);
  await app.press("id:appearance-dark");
  await app.wait(500);
}, 150000);
