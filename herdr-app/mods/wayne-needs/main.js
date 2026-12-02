// wayne-needs: a hotkey overlay (cmd-shift-b, `mod.open wayne-needs`) with what waits on you.
// Needs you / Sessions / Herd; ↑↓ pick, ↵ go there, u reply, ⇥ next view, esc close.
// Herd draws the picked ~/herd project as a swimlane flowchart (flow.js), live while open.
// DESIGN.md「Needs You 浮层」

import { View, div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, ScrollHandle } from "gpui-base";
import { agents, terminals, panes, run, hc, exec, home, readTextFile, theme, settings, props, closeOverlay, notify, checking } from "herdr";
import * as fs from "fs/promises";
import { herdProject, needsYou, sessions, herdList, screenTail, ago, replyCommand } from "./model.js";
import { events, phases, graph, layout, gist, wrap, alertWords, BOX } from "./flow.js";

const VIEWS = [
  { key: "needs", label: "Needs you" },
  { key: "sessions", label: "Sessions" },
  { key: "herd", label: "Herd" },
];
const PREVIEW_LINES = 30;
const HERD_POST = () => `${home()}/.agents/skills/herd/bin/herd-post`;

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Needs extends View {
  init(_props, cx) {
    this.view = "needs";
    this.at = { needs: 0, sessions: 0, herd: 0 };
    this.projects = [];
    this.screen = { id: null, lines: [] };
    this.replying = false;
    this.busy = false;
    this.note = "";
    this.flowW = 0;
    this.flowPick = {};   // project name -> event index shown in the note
    this.flowSeen = {};   // project name -> event count last drawn (new ones scroll into view)
    this.flowPendingScroll = false;
    this.flowScroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Reply" });
    this.input.on("submit", (_e, cx) => this.send(cx));
    this.handle.focus();
    if (checking()) return;
    cx.timer.after(300, () => this.handle.focus());
    this.loadHerd(cx);
    cx.timer.every(3000, (cx) => this.loadHerd(cx));
    cx.timer.every(1500, (cx) => this.loadScreen(cx));
  }

  loadHerd(cx) {
    cx.spawn(async (cx) => {
      const root = `${home()}/herd`;
      const names = (await fs.readdir(root).catch(() => [])).filter((n) => !n.startsWith(".") && n !== "bin");
      const out = [];
      for (const name of names) {
        const board = await readTextFile(`${root}/${name}/board.jsonl`).catch(() => null);
        if (board == null) continue;
        const rosterText = await readTextFile(`${root}/${name}/roster.json`).catch(() => null);
        let roster = null;
        try { roster = rosterText ? JSON.parse(rosterText) : null; } catch { roster = null; }
        const alerts = await readTextFile(`${root}/${name}/alerts.jsonl`).catch(() => null);
        out.push(herdProject(name, { roster, board, alerts }));
      }
      this.projects = out;
      cx.notify();
    });
  }

  loadScreen(cx) {
    const item = this.selected();
    const addr = item?.kind === "term" ? item.address : null;
    if (!addr) return;
    cx.spawn(async (cx) => {
      const r = await hc(["read", "--lines", "0", addr]).catch(() => null);
      if (this.selected()?.address !== addr) return;
      this.screen = { id: addr, lines: r?.code === 0 ? screenTail(r.stdout, PREVIEW_LINES) : [] };
      cx.notify();
    });
  }

  list() {
    const terms = terminals();
    const a = agents();
    if (this.view === "needs") return needsYou(terms, a, this.projects);
    if (this.view === "sessions") return sessions(terms, a);
    return herdList(this.projects);
  }

  selected() {
    const l = this.list();
    return l[Math.min(this.at[this.view], l.length - 1)] ?? null;
  }

  move(d, cx) {
    const n = this.list().length;
    if (!n) return;
    this.at[this.view] = (Math.min(this.at[this.view], n - 1) + d + n) % n;
    this.loadScreen(cx);
  }

  switchView(d, cx) {
    const i = VIEWS.findIndex((v) => v.key === this.view);
    this.view = VIEWS[(i + d + VIEWS.length) % VIEWS.length].key;
    this.loadScreen(cx);
  }

  close() {
    closeOverlay(props().overlay);
  }

  go(item) {
    if (!item) return;
    const addr = item.kind === "term" ? item.address : item.coordinator;
    if (!addr || !terminals().some((t) => t.address === addr && t.state === "live")) {
      this.note = item.kind === "herd" ? "Coordinator is gone" : "Terminal is gone";
      return;
    }
    this.close();
    if (panes().some((p) => p.terminal === addr)) run("pane.focus", { terminal: addr });
    else run("terminal.peek", { terminal: addr });
  }

  startReply(cx) {
    if (!this.selected()) return;
    this.replying = true;
    this.note = "";
    this.input.focus();
    cx.notify();
  }

  stopReply(cx) {
    this.replying = false;
    this.input.set_value("");
    this.handle.focus();
    cx.notify();
  }

  send(cx) {
    const item = this.selected();
    const text = this.input.value().trim();
    if (!item || !text || this.busy) return;
    const [cmd, args] = replyCommand(item, text, HERD_POST());
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(cmd, args).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      this.busy = false;
      if (r.code === 0) {
        notify({ title: item.kind === "term" ? `Sent to ${item.address}` : `Posted to ${item.name}`, level: "success", timeout: 2500 });
        this.stopReply(cx);
        this.loadHerd(cx);
      } else {
        this.note = (r.stderr || r.stdout || `exit ${r.code}`).trim().split("\n").pop();
        cx.notify();
      }
    });
  }

  onKey(e, cx) {
    const k = e.keystroke;
    if (this.replying) {
      if (k === "escape") { this.stopReply(cx); cx.stop_propagation(); }
      return;
    }
    if (k === "escape") return this.close();
    if (k === "down" || k === "j") this.move(1, cx);
    else if (k === "up" || k === "k") this.move(-1, cx);
    else if (k === "tab") this.switchView(1, cx);
    else if (k === "shift-tab") this.switchView(-1, cx);
    else if (k === "enter") this.go(this.selected());
    else if (k === "u") this.startReply(cx);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  glyph(t, st) {
    if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900);
    const color = st === "error" ? t.blocked : (t[st] ?? t.dim);
    return div().w(11).flex_none().text_size(10).text_color(color).child(st === "idle" ? "○" : st ? "●" : "·");
  }

  row(t, item, on, now) {
    const base = h_flex().id(`nd-${item.id}`).h(30).flex_none().px(10).gap(8).items_center().rounded(6).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((ev, cx) => {
        this.at[this.view] = this.list().findIndex((x) => x.id === item.id);
        if (ev.click_count > 1) this.go(item);
        this.loadScreen(cx);
        cx.notify();
      });
    if (item.kind === "herd") {
      return base.h(44)
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().truncate().text_color(on ? t.foreground : t.muted).child(item.name))
          .child(div().text_size(11).text_color(t.dim).child(`${item.lanes.length - 1} agents · ${ago(item.at, now)}`)))
        .when(item.pending.length > 0, (el) => el.child(div().size(6).rounded_full().flex_none().bg(t.blocked)))
        .when(item.open && !item.pending.length, (el) => el.child(div().size(6).rounded_full().flex_none().bg(t.working)));
    }
    return base
      .child(div().w((item.depth ?? 0) * 14).flex_none())
      .child(this.glyph(t, item.status))
      .child(icon(item.program, 14, t.muted) ?? div().w(14).flex_none())
      .child(div().flex_1().min_w(0).truncate().child(item.title))
      .child(div().max_w(150).flex_none().truncate().text_size(11).text_color(t.dim).child(item.where ?? ""))
      .child(div().w(84).flex_none().truncate().text_size(11).text_color(t.dim).text_right().child(item.address))
      .when(item.at > 0, (el) => el.child(div().w(30).flex_none().text_size(11).text_color(t.dim).text_right().child(ago(item.at, now))));
  }

  // A herd member's live terminal: roster name in hc, <machine>/<name> on another machine.
  laneTerm(p, lane) {
    const spec = lane === "coordinator" ? { machine: p.coordinatorMachine, agent: p.coordinator } : { agent: lane, ...p.specs[lane] };
    if (!spec.agent) return null;
    const remote = spec.machine && spec.machine !== "local";
    return terminals().find((x) => x.state === "live" && (remote
      ? x.address === `${spec.machine}/${spec.agent}` || (x.address.startsWith(`${spec.machine}/`) && x.name === spec.agent)
      : x.address === spec.agent || (!x.address.includes("/") && x.name === spec.agent))) ?? null;
  }

  flow(t, p, now) {
    const col = v_flex().id("nd-flow").flex_1().h_full().min_w(0).min_h(0)
      .on_size_change((size, cx) => {
        const w = size.width / (Number(settings().zoom) || 1);
        if (Math.abs(w - this.flowW) > 1) { this.flowW = w; cx.notify(); }
      });
    if (!p || !this.flowW) return col;
    const ev = events(p);
    if (!ev.length) return col;
    const { state, since } = phases(p, ev);
    const g = graph(p, ev);
    const L = layout(g, this.flowW);
    const closed = state.coordinator === "closed";
    const clockAt = closed ? ev.at(-1).t : now;
    const PH = { working: t.working, rework: t.blocked, delivered: t.done, accepted: t.ansi2, closed: t.ansi2 };
    const KIND = { reply: t.done, rework: t.blocked, close: t.ansi2, alert: t.ansi1, waiting: t.working };
    const dur = (ms) => { const s = Math.max(0, ms / 1000 | 0); return s < 3600 ? `${Math.max(1, s / 60 | 0)}m` : s < 86400 ? `${s / 3600 | 0}h ${s % 3600 / 60 | 0}m` : `${s / 86400 | 0}d`; };
    const mono = { font: settings().font_family ?? "JetBrains Mono" };

    // Header: name, how long it has run (or that it closed), deadline, delivered count.
    const delivered = p.lanes.filter((n) => n !== "coordinator" && (state[n] === "delivered" || state[n] === "accepted")).length;
    const dl = p.deadline && !closed ? Date.parse(p.deadline) - now : null;
    const when = closed ? `closed · ${dur(clockAt - ev[0].t)}` : dl == null ? dur(now - ev[0].t)
      : dl < 0 ? `${dur(now - ev[0].t)} · ${dur(-dl)} past deadline` : `${dur(now - ev[0].t)} · ${dur(dl)} to deadline`;
    const header = h_flex().h(44).flex_none().px(BOX.pad).gap(12).items_center()
      .child(div().text_size(14).font_weight(500).child(p.name))
      .child(div().font_family(mono.font).text_size(11).text_color(t.dim).child(when))
      .child(div().flex_1())
      .child(div().font_family(mono.font).text_size(11).text_color(t.dim).child(`${delivered} / ${p.lanes.length - 1} delivered`));

    // Lane heads: name, then what the board says about the lane and for how long.
    const WORD = { working: "working", rework: "rework", delivered: "done", accepted: "accepted", closed: "closed" };
    const heads = div().relative().h(40).flex_none().children(p.lanes.map((n) => {
      const st = state[n], term = this.laneTerm(p, n);
      const timed = (st === "working" || st === "rework") && clockAt - since[n] >= 60e3 ? ` ${dur(clockAt - since[n])}` : "";
      return v_flex().id(`nd-lane-${n}`).absolute().top(0).left(L.cx(n) - L.colW / 2).w(L.colW).items_center().gap(2)
        .child(h_flex().gap(6).items_center().max_w(L.colW - 12)
          .when(Boolean(term), (el) => el.child(div().size(5).rounded_full().flex_none()
            .bg(term.status === "working" ? t.working : term.status === "blocked" ? t.blocked : t.dim)))
          .child(div().truncate().text_size(12.5).font_weight(500).text_color(st ? t.foreground : t.dim).child(n)))
        .when(Boolean(st), (el) => el.child(div().font_family(mono.font).text_size(10.5).text_color(PH[st]).child(WORD[st] + timed)));
    }));

    const alpha = (c, a) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c + Math.round(a * 255).toString(16).padStart(2, "0") : c);
    const content = div().id(`nd-flow-canvas-${p.name}`).relative().flex_none().w(this.flowW).h(L.height)
      .on_size_change((_s, cx) => {
        if (this.flowPendingScroll) { this.flowPendingScroll = false; this.flowScroll.scroll_to_item(1); cx.notify(); }
      });
    for (const lane of p.lanes) {
      const x = L.cx(lane);
      content.child(window.paint_path(PathBuilder.stroke(1).move_to(x, 0).line_to(x, L.height).build(), alpha(t.border, 0.6)).absolute().top(0).left(0).size_full());
    }
    for (const e of g.edges) {
      const color = e.to.kind === "waiting" ? t.working : KIND[e.from.kind] ?? t.muted;
      const pb = PathBuilder.stroke(1.2);
      if (e.to.kind === "waiting") pb.dash_array([3, 3]);
      const pts = e.pts;
      pb.move_to(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {   // rounded corners
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
        const r = Math.min(6, Math.hypot(x1 - x0, y1 - y0) / 2, Math.hypot(x2 - x1, y2 - y1) / 2);
        if (r < 0.5) { pb.line_to(x1, y1); continue; }
        pb.line_to(x1 - Math.sign(x1 - x0) * r, y1 - Math.sign(y1 - y0) * r);
        pb.curve_to(x1 + Math.sign(x2 - x1) * r, y1 + Math.sign(y2 - y1) * r, x1, y1);
      }
      const [tx, ty] = pts.at(-1);
      pb.line_to(tx, ty);
      const lineColor = alpha(color, e.from.kind === "call" ? 0.5 : 0.85);
      content.child(window.paint_path(pb.build(), lineColor).absolute().top(0).left(0).size_full());
      const head = PathBuilder.stroke(1.2).move_to(tx - 4, ty - 6).line_to(tx, ty - 1).line_to(tx + 4, ty - 6).build();
      content.child(window.paint_path(head, alpha(color, 0.9)).absolute().top(0).left(0).size_full());
    }
    const pick = this.flowPick[p.name] ?? ev.length - 1;
    for (const n of g.nodes) {
      const box = div().id(`nd-box-${n.id}`).absolute().left(n.x).top(n.y).w(L.boxW).h(n.h);
      if (n.kind === "waiting") {
        content.child(box.rounded(8).border_1().border_dashed().border_color(alpha(t.working, 0.5)).px(12).flex().items_center().gap(8)
          .child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900))
          .child(div().flex_1().text_size(12).text_color(t.muted).child("working"))
          .when(clockAt - n.since >= 60e3, (el) => el.child(div().font_family(mono.font).text_size(10.5).text_color(t.dim).child(dur(clockAt - n.since)))));
        continue;
      }
      const choose = (_e, cx) => { this.flowPick[p.name] = n.i; cx.notify(); };
      if (n.kind === "alert") {
        content.child(box.flex().items_center().gap(8).px(8).cursor_pointer().on_click(choose)
          .child(div().text_size(9).text_color(KIND.alert).child("◆"))
          .child(div().truncate().text_size(11).text_color(KIND.alert).child(alertWords(n.e))));
        continue;
      }
      const lines = wrap(gist(n.e.text) || "·", L.boxW - 24, 12, 2);
      const tag = { reply: "done", rework: "rework", close: "closed" }[n.kind];
      const meta = `${new Date(n.e.t).toTimeString().slice(0, 5)}${tag && L.boxW < 190 ? "" : ` · #${n.e.seq}`}`;
      content.child(box.rounded(8).border_1().border_color(pick === n.i ? t.input : t.border).bg(t.raised)
        .px(12).py(8).flex().flex_col().justify_center().gap(lines.length > 1 ? 0 : 4).cursor_pointer()
        .hover((s) => s.border_color(t.input)).on_click(choose)
        .children(lines.map((l) => div().h(18).line_height("18px").flex_none().whitespace_nowrap().overflow_x_hidden().text_size(12).text_color(t.foreground).child(l)))
        .child(h_flex().h(16).line_height("16px").flex_none().mt(lines.length > 1 ? 2 : 0).items_center().font_family(mono.font).text_size(10.5).text_color(t.dim)
          .child(div().flex_1().child(meta)).when(Boolean(tag), (el) => el.child(div().text_color(KIND[n.kind]).child(tag)))));
    }
    // New posts scroll into view; otherwise the scroll stays where it was put.
    if (this.flowSeen[p.name] !== ev.length) {
      this.flowSeen[p.name] = ev.length;
      this.flowPendingScroll = true;
      this.flowScroll.scroll_to_item(1);
    }
    const body = v_flex().id("nd-flow-body").flex_1().min_h(0).overflow_y_scroll().track_scroll(this.flowScroll)
      .child(content).child(div().h(1).flex_none());

    const e = ev[Math.min(pick, ev.length - 1)];
    const who = e.kind === "alert" ? `herd-watch · ${e.alert}` : e.from + (e.to.length ? `  →  ${e.to.join(", ")}` : "");
    const note = v_flex().id("nd-flow-note").h(84).flex_none().px(BOX.pad).py(10).gap(4).border_t(1).border_color(t.border).overflow_y_scroll()
      .child(h_flex().gap(8).text_size(12)
        .child(div().text_color(t.foreground).child(who))
        .child(div().font_family(mono.font).text_size(11).text_color(t.dim).child(`${new Date(e.t).toTimeString().slice(0, 5)}${e.seq != null ? ` · #${e.seq}` : ""}`)))
      .child(div().whitespace_normal().text_size(12).text_color(t.muted).child(e.text));
    return col.child(header).child(heads).child(body).child(note);
  }

  preview(t, item, now) {
    const mono = settings().font_family ?? settings().font ?? "JetBrains Mono";
    const box = v_flex().id("nd-preview").flex_1().h_full().min_w(0).min_h(0).p(12).gap(1).overflow_y_scroll().font_family(mono).text_size(11.5).text_color(t.muted);
    if (!item) return box;
    if (item.kind === "term") {
      const lines = this.screen.id === item.address ? this.screen.lines : [];
      return box.children(lines.map((l, i) => div().id(`ln-${i}`).whitespace_nowrap().overflow_hidden().child(l || " ")));
    }
    const pending = item.pending.map((a, i) => h_flex().id(`al-${i}`).gap(8).text_color(t.blocked)
      .child(div().w(36).flex_none().child(ago(Date.parse(a.time), now))).child(div().flex_1().min_w(0).child(a.text ?? a.kind)));
    const posts = item.posts.slice(-14).reverse().map((p) => v_flex().id(`po-${p.seq}`).gap(1).pb(6)
      .child(h_flex().gap(8).text_color(t.dim).child(div().child(`#${p.seq}`)).child(div().text_color(t.foreground).child(p.agent)).child(div().child(ago(Date.parse(p.time), now))))
      .child(div().whitespace_normal().child(p.text ?? "")));
    return box.gap(4).children([...pending, ...posts]);
  }

  render() {
    const t = theme();
    const now = Date.now();
    const list = this.list();
    const at = Math.min(this.at[this.view], Math.max(0, list.length - 1));
    const sel = list[at] ?? null;
    const counts = {
      needs: needsYou(terminals(), agents(), this.projects).length,
      sessions: terminals().filter((x) => x.state === "live").length,
      herd: this.projects.length,
    };
    const tabs = h_flex().h(40).flex_none().px(10).gap(2).items_center().border_b(1).border_color(t.border)
      .children(VIEWS.map((v) => h_flex().id(`nd-v-${v.key}`).h(26).px(10).gap(6).items_center().rounded(6).cursor_pointer()
        .text_color(v.key === this.view ? t.foreground : t.muted).when(v.key === this.view, (el) => el.bg(t.raised))
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { this.view = v.key; this.loadScreen(cx); cx.notify(); })
        .child(v.label)
        .child(div().text_size(11).text_color(v.key === "needs" && counts.needs ? t.blocked : t.dim).child(String(counts[v.key])))));
    const herd = this.view === "herd";
    const rows = v_flex().id("nd-list").w(herd ? 232 : 440).h_full().flex_none().min_h(0).p(6).gap(1).overflow_y_scroll().border_r(1).border_color(t.border)
      .children(list.map((item, i) => this.row(t, item, i === at, now)));
    const footer = h_flex().h(40).flex_none().px(12).gap(10).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim);
    if (this.replying) {
      footer.child(div().text_color(t.muted).flex_none().child(sel?.kind === "herd" ? sel.name : sel?.address ?? ""))
        .child(div().id("nd-reply").flex_1().min_w(0).h(28).px(8).flex().items_center().rounded(6).border_1().border_color(t.accent)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
        .child(div().flex_none().child(this.busy ? "…" : "↵ send  esc"));
    } else {
      footer.child(div().flex_1().text_color(this.note ? t.blocked : t.dim).truncate().child(this.note))
        .child(div().flex_none().child("↵ go   u reply   ⇥ view   esc"));
    }
    return v_flex().id("wayne-needs").size_full().min_h(0).bg(t.popover).text_size(13).text_color(t.foreground)
      .track_focus(this.handle).on_key_down((e, cx) => this.onKey(e, cx))
      .child(tabs)
      .child(h_flex().flex_1().min_h(0).items_start().overflow_hidden().child(rows).child(herd ? this.flow(t, sel, now) : this.preview(t, sel, now)))
      .child(footer);
  }
}
