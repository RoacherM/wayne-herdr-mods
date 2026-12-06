// wayne-usage: each coding plan's limits, one bar per window (`mod.open wayne-usage`, ⌘⇧P「Usage」).
// Reads `wayne-herdr-mods usage --json`: the cached figures at once, then a refresh, then every
// minute while open. The bar is what is used; the tick on it is how far through its clock the
// window is, so a fill past the tick is spending faster than an even pace. DESIGN.md「用量（wayne-usage）」

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, home, theme, checking } from "herdr";
import { ago, note, state, windowName } from "../../../shared/usage-words.js";

const BIN = () => `${home()}/.local/bin/wayne-herdr-mods`;
const EVERY_MS = 60_000;

async function usage(args) {
  const r = await exec(BIN(), ["usage", "--json", ...args], { timeout: 60_000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `usage: exit ${r.code}`);
  return JSON.parse(r.stdout);
}

export default class Usage extends View {
  init(_props, cx) {
    this.report = null;
    this.error = "";
    this.closed = false;
    if (checking()) return;
    cx.spawn(async (cx) => {
      await this.load(["--cached"]);
      if (this.closed) return;
      cx.notify();
      while (!this.closed) {
        await this.load([]);
        if (this.closed) return;
        cx.notify();
        await new Promise((r) => cx.timer.after(EVERY_MS, () => r()));
      }
    });
  }

  async load(args) {
    try {
      this.report = await usage(args);
      this.error = "";
    } catch (e) {
      this.error = e.message;
    }
  }

  close() {
    this.closed = true;
  }

  render() {
    const t = theme();
    const r = this.report;
    const root = v_flex().id("wayne-usage").size_full().min_h(0).p(18).gap(14).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(div().text_size(15).font_semibold().child("Usage"));
    if (this.error) root.child(div().text_size(12).text_color(t.blocked).child(this.error));
    if (!r) return this.error ? root : root.child(div().text_color(t.muted).child("Loading…"));
    if (!r.accounts.length) return root.child(div().text_color(t.dim).child("No signed-in coding plans"));
    return root.child(v_flex().id("usage-list").flex_1().min_h(0).gap(16).overflow_y_scrollbar()
      .children(r.accounts.map((a) => this.account(a, r.generatedAt))));
  }

  account(a, now) {
    const t = theme();
    return v_flex().gap(8)
      .child(h_flex().gap(8).items_baseline()
        .child(div().font_semibold().child(a.label))
        .child(div().flex_1().truncate().text_size(12).text_color(t.dim).child([a.plan, a.credit].filter(Boolean).join(" · ")))
        .child(div().text_size(11.5).text_color(t.dim).child(ago(a.ageSeconds))))
      .when(Boolean(a.error), (el) => el.child(div().text_size(12).text_color(a.error.kind === "login" ? t.blocked : t.muted).child(a.error.message)))
      .children(a.windows.map((w) => this.window(a.id, w, now)));
  }

  window(account, w, now) {
    const t = theme();
    const tone = { ok: t.muted, hot: t.ansi3, spent: t.blocked }[state(w)];
    const bar = div().relative().flex_1().h(6).rounded(3).bg(t.raised)
      .child(div().h_full().rounded(3).bg(tone).w(`${w.percent}%`))
      .when(w.elapsed != null, (el) => el.child(div().absolute().top(-3).h(12).w(2).ml(-1).rounded(1).bg(t.foreground).left(`${w.elapsed * 100}%`)));
    return v_flex().id(`w-${account}-${w.id}`).gap(4)
      .child(h_flex().gap(8).text_size(12)
        .child(div().flex_1().truncate().text_color(t.muted).child(windowName(w)))
        .child(div().text_color(state(w) === "ok" ? t.dim : tone).child(note(w, now))))
      .child(h_flex().gap(10).items_center()
        .child(bar)
        .child(div().w(38).flex_none().text_right().font_semibold().child(`${w.percent}%`)));
  }
}
