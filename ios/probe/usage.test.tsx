// The Usage tab on a real platform, against dev/fake-desktop.mjs (DESIGN.md「手机上的用量（2026-12-06）」): it
// opens on the Mac's figures, one group per provider, and reads in dark and light. The fake Mac runs the real
// service, so the figures are this Mac's own (its logins); screenshots go to /tmp/shots-usage/. It opens
// UsageProbe.tsx: `nsh test` cannot press the system tab bar.
//   npm run relay:dev; node dev/fake-desktop.mjs (its link into probe/link.json)
//   cd ios && nsh test probe/usage.test.tsx --target ios
import { expect, open, test } from "nsh/test";
import cfg from "./link.json";

const SHOTS = "/tmp/shots-usage";

test("the Usage tab shows each plan's limits", async () => {
  const app = await open("./UsageProbe.tsx", { network: "live", colorScheme: "dark" });
  await app.waitFor("id:pair-link", { timeout: 15000 });
  await app.paste("id:pair-link", { text: cfg.link });
  await app.submit("id:pair-link");
  await app.waitFor("text:Claude Code", { timeout: 45000 });
  await app.wait(2000);
  const t = app.texts();
  expect(t).toContain("Codex");
  expect(t.some((s) => /^(Resets in|Runs out|Used up)/.test(s))).toBe(true);
  // An unstarted window (Antigravity's untouched Claude and GPT bucket) is left out.
  expect(t.some((s) => s.includes("Claude and GPT"))).toBe(false);
  await app.screenshot(`${SHOTS}/1-dark.png`);
  await app.scroll("text:Codex", 900);
  await app.wait(500);
  await app.screenshot(`${SHOTS}/2-dark-end.png`);
  await app.scroll("text:Codex", -900);
  await app.press("id:probe-light");
  await app.wait(800);
  await app.screenshot(`${SHOTS}/3-light.png`);
}, 150000);
