// The busy circle turns on iOS, and is left out with reduced motion (test/ios-spinner.test.mjs checks
// every busy circle is this one). 2026-11-27 the user saw it sit still as a quarter circle.
//   cd ios && nsh test probe/spinner.test.tsx --target ios   → /tmp/shots-spin/{a,b}.png (must differ)
import { expect, open, test } from "nsh/test";

test("the busy circle turns", async () => {
  const app = await open("./SpinnerProbe.tsx");
  await app.waitFor("id:spinner", { timeout: 10000 });
  await app.wait(300);
  await app.screenshot("/tmp/shots-spin/a.png");
  await app.wait(230);
  await app.screenshot("/tmp/shots-spin/b.png");
}, 30000);

test("with reduced motion it is left out, not frozen", async () => {
  const app = await open("./SpinnerProbe.tsx", { reducedMotion: true });
  await app.waitFor("id:spinner-probe", { timeout: 10000 });
  await app.wait(300);
  expect(app.shows("id:spinner")).toBe(false);
}, 30000);
