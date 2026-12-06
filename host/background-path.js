// The PATH a background process should have. launchd hands an agent /usr/bin:/bin:/usr/sbin:/sbin, so a
// tool installed in ~/.local/bin or homebrew is not found — `agy` was dropped from the usage cache whole
// for exactly that (2026-12-06, both Macs: the Herdr.app dialog, whose PATH has ~/.local/bin, kept putting
// it back). Answered once, at the process boundary: `install` writes this into the LaunchAgent plist and
// every tool the host runs — agy today, whatever comes next — is found by name.
// DESIGN.md「用量（wayne-usage）」
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where tools live when the shell cannot be asked: the usual macOS install dirs. */
export const STANDARD_DIRS = () => [join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'];

/** The person's own PATH as their login shell has it; null when that shell cannot be asked. */
function shellPath() {
  const shell = process.env.SHELL || '/bin/zsh';
  try {
    const said = execFileSync(shell, ['-lic', 'printf "__PATH__%s__END__" "$PATH"'],
      { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] });
    return /__PATH__(.*?)__END__/s.exec(said)?.[1] ?? null;
  } catch {
    return null; // the caller says which of the two it used, so the dirs above are not a silent stand-in
  }
}

/** What the shell said, then the standard dirs, in order and without repeats. Pure: tests pass the text. */
export function composePath(shellSaid) {
  const dirs = [...(shellSaid?.split(':') ?? []), ...STANDARD_DIRS()];
  return [...new Set(dirs.filter(Boolean))].join(':');
}

/** The PATH to give the host, and whether it came from the person's own shell. */
export function backgroundPath() {
  const said = shellPath();
  return { path: composePath(said), fromShell: said != null };
}
