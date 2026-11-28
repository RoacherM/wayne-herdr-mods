// The whole app, headless, against dev/fake-desktop.mjs on the local relay (live network):
// pair with a link, see the Herdr spaces, open a shell, send a message and a photo, go back.
//   npm run relay:dev; node dev/fake-desktop.mjs  → writes the link into probe/link.json
import { expect, open, test } from "nsh/test";
import cfg from "./probe/link.json";

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

test("pair, list, open a terminal, send, attach a photo, go back", async () => {
  const app = await open("./App.tsx", { network: "live" });
  await app.waitFor("text:Herdr");
  await app.paste("id:pair-link", { text: cfg.link });
  await app.press("id:pair-submit");
  // fake-desktop approves by itself; the home screen shows the spaces.
  await app.waitFor("text:herdr-relay", { timeout: 20000 });
  await app.wait(500);
  await app.screenshot("shots/1-home.png").catch(() => {}); // headless draws nothing
  expect(app.texts()).toContain("site");
  expect(app.storage()["herdr-relay"]).toContain("deviceSecret");
  await app.press("text:zsh · tmp"); // a row; the workspace name above it is a header
  await app.waitFor("id:composer");
  await app.wait(2500);
  await app.screenshot("shots/2-term.png").catch(() => {}); // headless draws nothing
  await app.type("id:composer", "echo FROM_NSH_APP");
  await app.press("id:send");
  await app.waitUntil(() => app.value("id:composer") === "", { timeout: 10000 });
  await app.wait(1500);
  await app.screenshot("shots/3-sent.png").catch(() => {}); // headless draws nothing
  // An image: picked → uploaded in chunks → a file beside the terminal → its path pasted into the line.
  app.onPick(() => [{ name: "截图 1.png", type: "image/png", data: PNG }]);
  await app.press("id:pick"); // the + menu
  await app.press("id:attach-photo");
  await app.waitUntil(() => app.picks().length === 1 && !app.texts().some((t) => t.startsWith("Uploading")), { timeout: 15000 });
  expect(app.picks()[0].maxDimension).toBe(2048);
  expect(app.texts().join(" ")).not.toContain("Image not sent");
  await app.back();
  await app.wait(1000);
  // Back on the list. Its Settings tab is the system tab bar's, which a headless run does not draw.
  expect(app.texts()).toContain("herdr-relay");
}, 60000);
