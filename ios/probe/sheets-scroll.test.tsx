// Every list reaches its last row, on a real platform (design review + regression for the 2026-11-27 bug:
// half-height sheets cut off the bottom rows and could not scroll to them). The home list scrolls to the
// Mac's last workspace; the Paired Macs sheet shows its last row.
//   npm run relay:dev; node dev/fake-desktop.mjs; node dev/many-spaces.mjs <its data dir>
//   cd ios && nsh test probe/sheets-scroll.test.tsx --target ios   → /tmp/shots/*.png
import { expect, open, test } from "nsh/test";
import cfg from "./link.json";

const LAST_SPACE = "story-forge-agent";

test("lists reach their last row", async () => {
  const app = await open("../App.tsx", { network: "live" });
  await app.waitFor("id:pair-link", { timeout: 15000 });
  await app.paste("id:pair-link", { text: cfg.link });
  await app.submit("id:pair-link");
  await app.waitFor("id:tab-sessions", { timeout: 20000 });
  await app.waitFor("text:herdr-relay", { timeout: 20000 });
  await app.wait(1500);
  await app.screenshot("/tmp/shots/home.png");
  for (let i = 0; i < 6; i++) await app.scroll("text:Sessions", 900);
  await app.wait(600);
  await app.screenshot("/tmp/shots/home-end.png");
  expect(app.shows(`text:${LAST_SPACE}`)).toBe(true);

  await app.press("id:settings");
  await app.wait(800);
  await app.screenshot("/tmp/shots/settings.png");
  await app.press("text:Paired Macs");
  await app.waitFor("text:Pair a Mac >> nth=1", { timeout: 5000 });
  await app.wait(700);
  await app.screenshot("/tmp/shots/paired-macs.png");
  await app.press("id:sheet-close");
  await app.wait(700);

  await app.press("id:settings-appearance");
  await app.wait(700);
  await app.press("id:appearance-light");
  await app.wait(900);
  await app.screenshot("/tmp/shots/settings-light.png");
  await app.press("id:tab-sessions");
  await app.wait(800);
  await app.screenshot("/tmp/shots/home-light.png");
  await app.press("id:settings");
  await app.wait(800);
  await app.press("id:settings-appearance");
  await app.wait(700);
  await app.press("id:appearance-dark");
  await app.wait(500);
}, 180000);
