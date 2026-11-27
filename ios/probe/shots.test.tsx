// Screens on a real platform, for design review:  nsh test probe/shots.test.tsx --target ios
import { open, test } from "nsh/test";
import cfg from "./link.json";

test("screens", async () => {
  const app = await open("../App.tsx", { network: "live" });
  await app.waitFor("id:pair-link", { timeout: 15000 });
  await app.screenshot("/tmp/shots/a-pair.png");
  await app.paste("id:pair-link", { text: cfg.link });
  await app.submit("id:pair-link");
  await app.waitFor("id:tab-sessions", { timeout: 20000 });
  await app.wait(1500);
  await app.screenshot("/tmp/shots/b-home.png");
  await app.press("text:zsh >> nth=0");
  await app.waitFor("id:composer");
  await app.wait(3000);
  await app.screenshot("/tmp/shots/c-term.png");
  await app.press("label:Back");
  await app.wait(1000);
  await app.press("id:settings");
  await app.wait(1000);
  await app.screenshot("/tmp/shots/d-settings.png");
}, 90000);
