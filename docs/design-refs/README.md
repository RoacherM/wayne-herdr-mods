# iOS design references: agent / terminal companion app

> **Scope (2026-11-27).** Reference material, not a decision. Where it disagrees with a decision the user already made, the decision wins: the home groups sessions by the Mac's workspaces in the Mac's order (not by status), one Mac at a time with the Mac card on top, new terminal on each workspace header (AGENTS.md「教训」). Borrow the form, not the grouping.


Research for a dark-mode-first native iOS companion to a desktop terminal multiplexer. The app lists agent terminals on paired Macs, grouped by workspace and showing status, and opens a full-screen xterm WebView with a key strip, voice input and file browsing.

**Method.** Every screenshot comes from the app's current US App Store listing. I found each app through the public iTunes lookup API and downloaded the full-size listing image. The images were resized with `sips -Z 1200` and live in `docs/design-refs/`. I looked at every image before writing about it. Hex values were sampled from the JPEG pixels, so treat them as close estimates (about ±3 per channel). Sizes are in points, converted from the device frame in the marketing shot (about 1.05–1.3 px per pt depending on the frame), so read them as ±2 pt. Text marked *documented* comes from the listing description, release notes or the official site, not from pixels.

Minimum iOS on the current listings: Herdr **26.0**, Prompt 3 **26.0**, the rest 16.4–18.6. Herdr, Linear, Termius, Claude, ChatGPT, Things and Prompt 3 all show iOS 26 Liquid Glass chrome: circular glass bar buttons, floating capsule tab bars and glass toolbar groups.

---

## 1. Herdr (official iOS app): required

Listing: apps.apple.com/us/app/herdr/id6828898364 · v1.0.7 · min iOS 26

![Herdr inbox](./herdr-1.jpg)
![Herdr terminal with approval prompt](./herdr-2.jpg)

**Layout and navigation**
- Two tabs, **Inbox** and **Spaces**, in a *floating* Liquid Glass capsule centred at the bottom, about 180 pt wide. It is not a full-width tab bar. The selected tab sits on a darker inner pill, and Inbox carries a red numeric badge ("1").
- "Inbox" is a large title (about 34 pt bold, left at the 16 pt margin). The only nav-bar control is a settings gear in a 44 pt glass circle at the top right.
- Under the title is a capsule search field, "Jump to a terminal…", about 48 pt tall and fully rounded. *Documented:* pulling down also opens search across every terminal on every machine.
- The list is grouped by **status, not by machine**: `Needs you` → `Done` → `Working` → `Idle`. Each group is an inset rounded card of about 20 pt radius. Section labels are about 13 pt, regular, mid grey, with no uppercase.
- Rows are about 56 pt tall. Each has a **32 pt rounded-square letter avatar** (radius about 8) in a project colour: teal `#26A79A`, orange `#DF824F`, blue `#5A91EE`. The title line is **project name (semibold, white) followed by the task title (regular, grey) on the same line**. The second line is the machine or workspace ("studio", "laptop", "2 helpers · 1 working · studio") at about 12 pt grey. Trailing items: status glyph, then relative time ("3m", "40m", "1h"), then a chevron.
- Rows inside a group are split by a hairline inset to the text column.

**Status language**
- *Needs you*: an amber text pill ("Needs you") with amber text on a dark brown fill of about `#40301B`. It is the only saturated element in the list.
- *Done*: a small blue unread dot (`#80A4FF`) before the time. *Documented:* the dot means it finished since you last looked.
- *Working*: a small system activity spinner in place of the dot.
- *Idle*: no glyph, only the time.

**Colour and spacing**
- Screen background `#111214`, group cards and search field `#1D1E22`. The lift comes from a one-step luminance change with no borders or shadows.
- Side margin about 16 pt, gap between groups about 30 pt (header included), and roughly 12 pt between the label and its card.

**Terminal screen (shot 2)**
- Full-bleed terminal on a cool slate background `#272B34`. Monospace text that looks like SF Mono. Claude Code diff output keeps the TUI's dark red `#3D0100` and dark green `#0A3007` bands.
- Notifications from other agents arrive as an **in-app glass capsule banner** at the top: "🔔 lumen-api · Flaky test **needs you**", with the status words in amber. *Documented:* a banner appears while the app is open whenever an agent needs you or finishes.
- **Key strip**: a glass capsule floating above the bottom edge holding `esc ctrl alt tab ⇧tab ✥ ^C`. The `✥` is an arrow-pad key, and page dots under the strip show it scrolls horizontally through more key pages. To its right sit two separate 44 pt glass circles: a keyboard toggle and **compose** (square-and-pencil).
- *Documented:* swipe a row left to send **Esc**, swipe right to **pin or mark read**. Swipe the terminal header to go to the next pane in the tab, or tap it to see all panes live. Compose takes text, paste, photos or on-device dictation (Apple speech, or a downloaded Parakeet/Whisper model) and sends everything as one paste followed by Enter. Photos are uploaded to the machine and their path is typed for the agent. The terminal uses your Ghostty theme, supports text select and copy, and shows inline images. Spaces show each tab as a mini-map of its splits. An Enter key appears next to the key bar while the keyboard is down. Every space, tab and terminal has a context menu, and closing one asks for confirmation. A "Try the demo" mode ships with fake machines.

**What makes it distinctive:** the inbox is sorted by what the agent needs from *you*, so one amber pill carries the whole urgency signal. Separately, the keyboard is a floating glass capsule plus a compose button instead of a full custom keyboard.

---

## 2. T3 Code (T3 Tools / Theo): required

Listing: apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824 · v2.4.0 · site t3.codes. The listing screenshots are **light mode only**.

![T3 Code inbox](./t3-code-1.jpg)
![T3 Code terminal](./t3-code-2.jpg)

**Layout and navigation**
- No large title. The top-left shows a small **"T3 Code" wordmark** with a tiny letter-spaced `ALPHA` tag, and the top-right has one `…` glass circle.
- The inbox is a **flat, full-bleed list with hairline separators and no cards**. Each row is three lines and about 80 pt tall:
  1. 14 pt project glyph and project name ("T3 Code", "React", "Linux") in 13 pt grey, with **right-aligned status text in colour**: `Working` blue, `Approval` orange, otherwise grey relative time ("9m", "40m").
  2. The thread title in 16 pt medium near-black, one line, truncated.
  3. **The git branch in monospace** (`feat/remote-command-center`), then "· Moonbase Terminal" (machine name) with a small machine glyph. A faint agent logo (OpenAI / Claude) sits at the trailing edge.
- An **"Unsent" divider** (label plus a rule running to the edge) separates threads whose status reads "Sends on reconnect", i.e. an offline outbox. At the bottom, **collapsed groups "Snoozed (2)" and "Settled (3)"** are drawn in lighter grey with a disclosure chevron.
- Background is near-white `#FCFCFC`, with almost no colour except the status words.

**Terminal screen (shot 2, an exploded marketing view)**
- The nav bar has a back glass circle, a two-line title ("Terminal" bold, "T3 Code" grey subtitle) and a trailing terminal glyph button.
- The terminal is light-themed and monospaced, with ANSI colour kept (green ✓ / amber ⚠ / red × counts, a green `READY` badge).
- **Key strip of individual keycaps**: `esc tab ctrl ↑ ↓ ← → | ~` as small rounded-rect keys about 32 pt tall. **`ctrl` latches with a green tint** when active.
- A **"Port 5173 is live · Moonbase Terminal · forwarded"** card appears with a black capsule `Open ↗` button. This is port detection turned into an action. The footer reads "Attach visible output", plus a keyboard glyph, which lets you pipe the screen contents into the agent prompt.
- *Documented:* pairing codes or managed "T3 Connect". Diff review with "Request changes / Approve & merge". Live Activity on the lock screen ("3 active agents · 2 need attention", with per-row status text Approval/Input/Working/Done). In-app localhost preview with a Safari-style bar. Select text in replies to quote it. A native image viewer modelled on Messages.

**What makes it distinctive:** dense, typographic three-line rows where the monospace branch name *is* the identity, a queued-offline state shown inline, and terminal output promoted to actions (open port, attach output).

---

## 3. Termius

Listing: apps.apple.com/us/app/termius-modern-ssh-client/id549039908 · v8.2.0

![Termius hosts](./termius-1.jpg)
![Termius extra keyboard](./termius-2.jpg)

**Layout and navigation**
- A floating glass capsule tab bar (Vaults / Connections / Profile) with icon over label. The selected tab gets a lighter pill.
- Hosts screen: centred inline title "Hosts" with "All vaults" subtitle. A back glass circle sits on the left, and `+` and `…` glass circles on the right.
- Capsule search, then sections "Groups" and "Hosts" (13 pt grey). Overlapping member avatars at the trailing end of the Groups header show sharing.
- **Every row is its own rounded card** (about 12 pt radius, 50 pt tall, 8–10 pt gap). Each has a 30 pt rounded-square OS icon (orange Ubuntu glyph, navy group glyph), a 15 pt host name and a 10–11 pt grey tag line ("ssh, stan, ubuntu, sudo").

**Terminal and keyboard (shot 2)**
- Terminal background is navy `#14172A`, with green monospace output.
- Above the keyboard is a **session tab strip**: `<`, then session chips, where the active one is a green-tinted chip `#004829` with the OS icon, truncated host name and an ⊗ close. Then `+` and an `ABC` switch back to the system keyboard.
- A **full custom keyboard replaces the system one**: two 4-column grids of dark keys (`#24293E` on `#23283D`) holding `shift-tab ? / |`, `esc tab ctrl alt`, `^C ^L ^S ^Z`, `home pgUp pgDn end`, punctuation, `paste del ins @`, and F1–F12. "Customize" and "Password" pills sit at the top.
- A bottom bar switches keyboard modes: keys (selected, green), `{}` snippets, history (clock), themes (palette), help, and system keyboard.
- *Documented:* gestures or shaking the device emulate Tab, arrows, PgUp/PgDn. **OSC 7501 "Program Status Protocol"** is shown on the Connections screen as *working / waiting for your input / done / failed* with progress. FaceID per connection.

**What makes it distinctive:** a host list made of cards, and the most complete key layer of the set. It also shows the cost: the custom keyboard takes 45% of the screen.

---

## 4. Prompt 3 (Panic)

Listing: apps.apple.com/us/app/prompt-3/id1594420480 · v3.5.3 · min iOS 26

![Prompt 3 super keyboard](./prompt-3-1.jpg)
![Prompt 3 settings sheet](./prompt-3-2.jpg)

**Terminal (shot 1)**
- A toolbar above the terminal, in Panic purple: a tab switcher with a count badge ("2"), keyboard, clips (asterisk), disconnect (eject), info, settings and new connection. The accent goes on icons only, never on fills.
- The key bar is one row of white rounded keys: grid menu, history, `^` (ctrl, **drawn pressed-in grey while latched**), tab, and ▲▼◀▶.
- Below it is an expanded **"Super Keyboard"**: large tiles (about 45 pt tall, 4 per row) with arrow keys and `Ctrl-R`, `Ctrl-C`, `Ctrl-A`, `Ctrl-E` written out as whole chords, so they are one tap each.

**Settings (shot 2)**
- A standard iOS 26 sheet with large top corners (about 32 pt). The title "Settings" is centred and the confirm is a **purple filled circular ✓ glass button** instead of a "Done" text button.
- Inset grouped list (group radius about 20 pt). Rows are about 52 pt with 29 pt colour squircle icons, a value in grey plus a chevron ("Dark ›", "Off ›"), and a system toggle.
- *Documented:* Clips (snippets per server or global, one tap from the key bar), Mosh / Eternal Terminal, GPU text engine, a "very configurable iOS keyboard", and multibyte-safe copy to the pasteboard.

**What makes it distinctive:** a strictly stock iOS settings surface paired with a fully custom terminal, and chords labelled as whole commands (`Ctrl-C`) instead of modifier+key.

---

## 5. La Terminal (Xibbon)

Listing: apps.apple.com/us/app/la-terminal-mosh-ssh-client/id1629902861 · v2.0.10. *Documented positioning:* "your mobile command center for AI coding agents" (Codex, Claude Code, Copilot CLI). Built on SwiftTerm.

![La Terminal command search](./la-terminal-1.jpg)
![La Terminal file manager](./la-terminal-2.jpg)

**Command input (shot 1)**
- A **separate native command line above the keyboard** (a "Command" text field with a clear button) instead of typing straight into the terminal. Above it sit a host chip ("Linux", blue-tinted pill with an ⊗) plus `…` and grid circle buttons.
- The key row is **flat text keys with no keycaps**: `esc tab ctrl ~ | / - ◀ ▼ ▲ ▶`. It is lighter than any keycap row and sits directly above the system keyboard.
- "Command Search" is a card over the terminal. Its title is about 28 pt *regular* weight with an `✕`. Scopes appear as blue monospace tokens with SF Symbols (history, `$ workflows`, `⚡ AI command suggestions`), and example queries are in monospace.

**File manager (shot 2)**
- A sheet with **two glass toolbar groups** (`… / new-folder` and `Edit / Dismiss`), a search field and a segmented control `remote host | Local`.
- The host picker row has an Apple logo and a blue host name with ⌃⌄, which means it opens a menu.
- File rows: grey 20 pt SF Symbol folder or document, then **filename in monospace** with the size below in grey monospace and the date right-aligned in monospace. Inset hairlines, rows about 48–56 pt.
- A **breadcrumb path bar** at the bottom with back/forward chevrons and folder-icon path segments ("Users › openclaw ›").
- *Documented:* terminal thumbnails with load-over-time in the Terminals view, inline images (Sixel/iTerm), dictation, and international IMEs.

**What makes it distinctive:** a monospace-first file browser, and a composer line separated from the raw terminal.

---

## 6. Secure ShellFish (Anders Borum)

Listing: apps.apple.com/us/app/ssh-client-secure-shellfish/id1336634154 · v2026.35. The **screenshots are old** (iPhone 8 frame, pre-glass chrome). The app itself is current, so read the interactions here, not the visual style.

![Secure ShellFish terminal with file drag](./secure-shellfish-1.jpg)
![Secure ShellFish tmux session picker](./secure-shellfish-2.jpg)

- **Shot 1:** a pure-black terminal with a short header: close ✕, monospace title "localhost: ~", gear, chevron-down. **A filename dragged out of the terminal output becomes a real file** (a drag preview card "README.md · My Server/highlight.js" with a green + badge). The key bar is a keycap row: `esc ⇥ ⇧ ^ ⌥ ◀ ▶ ▲ ▼ ⌨︎`.
- **Shot 2:** a **tmux session picker as a grid of live thumbnails** of each session's screen. Each thumbnail carries a large white process label (`mc`, `bash`, `vi`, `top`, `emacs`) and the session name underneath, and the selected one has a green outline. "Select" and `+` sit at the top. **The header bar takes the per-server colour** (bright green here), so you always know which host you're on.
- *Documented:* "Native Terminal: using system components instead of web technologies you get better accessibility, performance and **text selection**". Standard text-editing gestures for selection and copy. Dragging the cursor is mapped to arrow keys. Taps go to mouse-aware programs (tmux, vim) only with ⌥ latched, and long-pressing ⌥ makes that the default. Terminal output is scanned for filenames to preview or share. Widget, Live Activity and PiP for long-running tasks. "Affordances to make agentic coding work well on a small screen."

**What makes it distinctive:** terminal output treated as objects (files, sessions), and a careful policy for when a touch means *select text* versus *send to the program*.

---

## 7. Claude (Anthropic)

Listing: apps.apple.com/us/app/claude-by-anthropic/id6473753684

![Claude Code sessions on mobile](./claude-1.jpg)
![Claude chat](./claude-2.jpg)

**Agent session list (shot 1, "Review, approve, ship from anywhere")**
- Warm off-white background `#FAF9F5`. Hamburger in a glass circle on the left. **The single accent is a coral filled circle** (`#D57A5F`) for "new session" on the right.
- A horizontal **filter chip row with inline counts**: `All 300` (selected: grey fill), `Blocked 12`, `In progress 3`, `Done`. The counts are in lighter grey inside the chip.
- Session cards are white, about 20 pt radius, with a hairline border. Each has a **48 pt rounded-square status tile**: grey with a spinner for running, **yellow with a ✋ hand for blocked / needs approval**, green with a PR-branch glyph for review. A **blue unread dot** sits on the tile's top-right corner. The title is about 17 pt and truncated, the time is grey on the right, and the subtitle is a glyph plus text ("💻 Connected" in green, "☁ claudeai/web-app" repo).
- **A blocked card expands in place**: the agent's question sits in a grey inset bubble ("I found 3 more components… Change them?"), with a full-width outlined capsule **Approve** button. You can approve without opening the session.

**Chat (shot 2)**
- **The assistant reply is set in a serif; the user's bubble is sans** on a beige fill (radius about 20 pt). Glass button group (`new chat` + `…`) at top right.
- Rich results (map, place cards) come in as edge-to-edge cards with an SF Symbol header row.

**What makes it distinctive:** status shown with *tile colour and glyph* (✋ means blocked) instead of text pills, and approve-in-list.

---

## 8. ChatGPT (OpenAI)

Listing: apps.apple.com/us/app/chatgpt/id6448311069

![ChatGPT chat](./chatgpt-1.jpg)
![ChatGPT voice](./chatgpt-2.jpg)

- Pure white canvas. Top-left: a glass circle with a two-line "sidebar" glyph. Top-right: a glass capsule with `new chat` and `…`.
- **User message**: right-aligned bubble with a light blue fill and *blue* text, about 20 pt radius. **Assistant reply**: no bubble, full-width 16 pt text, then a row of 16 pt grey action icons (copy, read aloud, 👍, 👎, regenerate, share).
- **Composer**: a floating capsule with `+`, the placeholder "Ask ChatGPT", a mic (dictate into the field) and a **filled blue circle with a waveform** (start voice mode). That gives two distinct voice entry points: transcribe versus converse.
- **Voice mode (shot 2)**: the composer shrinks to the left. A blue gradient orb sits centred above it, with a mic-mute circle and a **black filled ✕** to end. The transcript of the conversation stays visible above.
- (The pastel gradient is store-art background only. The app UI itself is flat white.)

**What makes it distinctive:** the composer as one floating capsule that holds every input mode, and the asymmetric treatment of messages (bubble for the user, none for the assistant).

---

## 9. Linear Mobile

Listing: apps.apple.com/us/app/linear-mobile/id1645587184 · site linear.app/mobile ("Fully native… Swift and Kotlin")

![Linear inbox with swipe](./linear-1.jpg)
![Linear diff review](./linear-2.jpg)

**Inbox (shot 1)**
- Near-black background `#171719`. A large-ish title "Inbox" (about 28 pt semibold, smaller than the system large title) with a glass capsule holding `compose` and `…`.
- A segmented filter as chips: `Priority 1` (selected) and `Other`.
- Rows are about 64–72 pt: a **40 pt avatar with a small badge glyph at the bottom-right** that gives the event type (quote = comment, @ = mention, ✓ = completed, `</>` = review). **Agents (Cursor, Codex) appear as avatars like people do**, e.g. "Codex needs input: Would you like to proceed with option 1 or option 2? · 4d".
- **Unread rows show a blue dot and white text, read rows drop to grey.** Brightness is the read-state signal.
- **Swipe action**: a full-height `#7C7FE8` indigo "Unread" action with a rounded leading edge, and the row slides over it.
- Bottom: a floating glass capsule with **four icon-only tabs** and a separate glass circle for "new issue". No tab labels.
- *Documented:* tap to act, swipe to delete, snooze to deal with it later. A notification schedule (quiet hours).

**Diff (shot 2)**
- Two-line nav title (`ridershare/rider-app#482` small grey above **Add local payment…** bold) with glass buttons.
- A horizontally scrolling tab row (Overview, Comments, Agent, **Diffs +22 −14**). The selected tab is a glass capsule with green/red counts.
- File headers are sticky (`FocusPage.tsx` + grey path + `+1` + collapse). The code is monospace with line numbers and **muted** diff fills: removed `#372227`, added `#1F3C20`. `↑ 879 / ↓ 885` rows expand the context.
- Floating star and compose glass circles over the content at the bottom.

**What makes it distinctive:** dark mode that sits a few steps off black, read state carried by text brightness, and glass chrome that floats over content instead of bars.

---

## 10. Things 3 (Cultured Code)

Listing: apps.apple.com/us/app/things-3/id904237743

![Things 3 dark mode project](./things-3-1.jpg)
![Things 3 Today list](./things-3-2.jpg)

- **Dark mode is blue-tinted charcoal `#1C2127`**, not black or neutral grey.
- Header: back and `…` in 44 pt glass circles. Project title about 26 pt bold with a **pie-chart progress glyph** in blue, the project's notes in 16 pt grey, then sections.
- **Headings are blue (`#7BA8E9`) 17 pt semibold with a hairline rule beneath** and a blue `…` at the right. That gives structure without cards.
- Rows are about 52 pt with an 18 pt rounded-square checkbox outline and a 17 pt title. Trailing **tiny metadata glyphs** (note, tag) sit inline after the title. A checklist count `1/24` appears in a subtle grey chip *before* the title.
- Today (light): calendar events grouped in one grey rounded block with coloured times. To-dos show the parent project in 13 pt grey under the title. The deadline is a red flag plus "today". "This Evening" is a sub-section with a moon glyph.
- The **floating blue "+" (Magic Plus)** at the bottom right can be dragged into the list to insert at a position (*documented:* "insert new to-dos with drag and drop", "re-scheduling is as easy as drag and drop").

**What makes it distinctive:** almost no containers. Hierarchy comes from type size, one accent colour and hairlines, and the dark palette has a deliberate hue.

---

## What to borrow for our app

1. **Sort the inbox by what the agent needs from you, not by machine.** Use sections `Needs you → Done (unread) → Working → Idle`, as Herdr does. Show workspace and machine as the row's second line ("studio", "laptop") and keep group-by-workspace as a secondary view or a Spaces tab. Collapse long-idle or settled items into a disclosure row ("Settled (3)", as in T3 Code).
2. **Spend colour on one state only.** Make "needs approval" the single saturated element: an amber text pill on a dark tinted fill (about `#40301B` / amber text), or a ✋ status tile as in Claude. Done is a small blue unread dot, working is a system spinner, idle shows only the time. No green "OK" badges.
3. **Dark palette with two surfaces and a hint of hue.** Background about `#111214`–`#171719`, grouped cards and fields one step up (about `#1D1E22`), no borders or shadows. Give the terminal its own slightly cooler surface (Herdr `#272B34`) so the list and the terminal feel like different places.
4. **Row anatomy.** About 56 pt rows with a 32 pt rounded-square (radius 8) letter or agent avatar, then **semibold project + regular grey task title on line one** and 12–13 pt grey machine, branch or helpers on line two. Put the status glyph, relative time and chevron on the trailing edge. Show the **git branch in monospace** (T3 Code) wherever a branch appears.
5. **Liquid Glass chrome only where it floats.** Use a floating capsule tab bar (2–4 tabs), 44 pt glass circle buttons in the nav bar, and an in-app glass capsule banner for "X needs you" while the user is inside another terminal. Keep lists and the terminal surface opaque.
6. **Swipe actions with meaning for agents.** Swipe left to **Esc** (interrupt), swipe right to **pin / mark read** (Herdr). A long-press context menu holds Rename, Close (with a confirmation), and Open in Spaces. Fire a light haptic when the swipe threshold is crossed. Pull down on the inbox opens global "jump to terminal" search.
7. **Key strip as one compact floating capsule, not a full custom keyboard.** Show `esc ctrl alt tab ⇧tab ✥(arrow pad) ^C` in a scrolling, paged capsule, with separate glass circles for the keyboard toggle and compose. Show **latched modifiers visibly** (tinted or pressed-in, as in T3 Code and Prompt 3). Offer multi-key chords written out in full (`Ctrl-C`, `Ctrl-R`) as one-tap keys (Prompt 3). Add Enter next to the strip while the keyboard is hidden.
8. **A separate compose sheet for anything longer than a keystroke.** Text, paste, photo and voice are sent as **one bracketed paste and then Enter** (Herdr), so dictation never streams half-words into a TUI. Give voice two entry points, as ChatGPT separates its mic from its voice-mode button: tapping the mic transcribes into the compose field for review, and press-and-hold on a key-strip mic is push-to-talk that sends on release. Show a visible "Listening…" state with a stop button.
9. **Terminal output as actions.** Detect open ports ("Port 5173 is live · Open ↗") and filenames (Secure ShellFish), and offer "Attach visible output" to the agent (T3 Code). Detect approval prompts so an approve button can appear in the inbox row, the way Claude expands the blocked card in place.
10. **Make the select-versus-send rule explicit for touches in the xterm WebView.** By default a long-press selects text with native handles and Copy/Paste. Taps go to mouse-aware TUIs only when a modifier is latched (Secure ShellFish's ⌥ rule). A drag over the prompt maps to arrow keys.
11. **Monospace-first file browser** (La Terminal): filename in mono, size and date in grey mono, SF Symbol folder/doc glyphs in grey, a breadcrumb path bar at the bottom, a segmented `Mac | Phone` switch, and rows about 52 pt with inset hairlines.
12. **Pane navigation inside a terminal**: swipe the header to move between panes of the same tab. Tap it for a **live thumbnail grid** of all panes, each labelled by process (`claude`, `codex`, `zsh`), like Secure ShellFish's tmux picker and Herdr's tab mini-maps. Tint the header with the workspace colour so you always know where you are.

## What these apps avoid

- **No purple or blue gradients in the UI.** Gradients appear only as App Store poster backgrounds (ChatGPT pastel, Herdr dark teal/brown). Every in-app surface is a flat colour.
- **No glowing or neon buttons, and no drop shadows on cards.** Elevation is a one-step luminance change (`#111214` to `#1D1E22`) or Liquid Glass on floating chrome only.
- **No dashboard stat-card rows** ("12 agents · 3 waiting · 98% uptime"). Counts live inline in a chip (`Blocked 12`), a tab badge, or a section header. La Terminal's system monitor is the one exception and sits on its own screen.
- **No Inter or other web UI font.** Everything uses SF Pro (or the platform system font) plus SF Mono or a terminal font for code, branches and paths. The only custom type is a brand's own (Claude's serif for assistant prose, Panic's mono in store art only).
- **No emoji as labels or status.** Status uses SF Symbols (spinner, dot, ✋, checkmark) and short words ("Needs you", "Working", "Approval"). Emoji appear only inside user content.
- **No "AI sparkle" iconography or rainbow accents.** Each app has one accent colour (Herdr amber for attention, Linear indigo, Things blue, Claude coral, Prompt purple) used on icons, not fills.
- **No full-width opaque tab bars or heavy nav bars** in the iOS 26 apps. They use a floating capsule plus glass circles, and the content scrolls under them.
- **No onboarding carousels or empty marketing hero areas in the product.** Herdr offers "Try the demo" with fake machines instead, and the first screen is the real inbox.
- **No full-screen custom keyboards by default** in the agent-focused apps (Herdr, T3 Code, La Terminal). They keep the system keyboard plus a single thin key row, because the agent's output needs the vertical space. Termius and Prompt 3 keep their big key grids as optional modes.
