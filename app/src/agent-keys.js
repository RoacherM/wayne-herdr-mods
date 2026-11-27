/**
 * The shortcuts of each coding agent that a phone needs, and key combos by name. herdr-core's
 * terminal.keys turns a name (ctrl+enter, alt+m) into the bytes the program asked for: legacy,
 * modifyOtherKeys or the kitty keyboard protocol (probe/keys.mjs). DESIGN.md「每个 agent 的快捷键」
 *
 * Each entry: [label, key names, what it does]. Taken from the programs themselves (2026-11-06):
 * Claude Code 2.1.316 its default keybinding table; agy (Antigravity CLI) its release notes and
 * hints; droid 1.5.0 its hints. None of them had a user keybindings file on this Mac.
 */
export const AGENT_KEYS = {
  claude: [
    ['^⏎', ['ctrl+enter'], 'Send now'], ['^O', ['ctrl+o'], 'Expand transcript'], ['^T', ['ctrl+t'], 'Todos'], ['^B', ['ctrl+b'], 'Background'],
    ['⌥P', ['alt+p'], 'Model'], ['⌥T', ['alt+t'], 'Thinking'], ['^G', ['ctrl+g'], 'Editor'], ['^S', ['ctrl+s'], 'Stash input'],
  ],
  antigravity: [
    ['⌥M', ['alt+m'], 'Send now / queue (opposite of setting)'], ['^O', ['ctrl+o'], 'Expand'], ['^G', ['ctrl+g'], 'Full command'], ['^R', ['ctrl+r'], 'Review artifacts'],
    ['⌥S', ['alt+s'], 'Swarm board'], ['⇧⏎', ['shift+enter'], 'Newline'],
  ],
  droid: [
    ['^N', ['ctrl+n'], 'Model'], ['^L', ['ctrl+l'], 'Autonomy'], ['^O', ['ctrl+o'], 'Details'], ['^T', ['ctrl+t'], 'Mission Control'],
    ['^R', ['ctrl+r'], 'Edit queue'], ['^X', ['ctrl+x'], 'Clear queue'], ['⇧⏎', ['shift+enter'], 'Newline'],
  ],
};
const ALIASES = { 'claude-code': 'claude', agy: 'antigravity', factory: 'droid' };

/** The terminal's agent shortcuts: by the icon key Herdr.app gives it, else by the program's name. */
export function agentKeys(t) {
  for (const k of [t?.icon, t?.app, t?.program]) {
    const key = ALIASES[k] ?? k;
    if (key && AGENT_KEYS[key]) return AGENT_KEYS[key];
  }
  return [];
}

export const MODS = ['ctrl', 'alt', 'shift'];
/** A key name with the held modifiers, in herdr-core's order: ctrl+alt+shift+enter. */
export const combo = (mods, key) => [...MODS.filter((m) => mods.has(m)), key].join('+');

/** What a typed character is called as a key, or null (a Chinese character has no key). */
export function keyOfChar(ch) {
  if (ch === ' ') return 'space';
  if (/^[a-z0-9]$/i.test(ch)) return ch.toLowerCase();
  if (/^[-=[\]\;',./`]$/.test(ch)) return ch;
  return null;
}
