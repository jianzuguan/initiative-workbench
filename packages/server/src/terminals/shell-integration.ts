import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { EngineCli } from '../engines/types.ts';
import { REPORT_COMMAND } from './claude-sessions.ts';

/**
 * Lets the workbench know which Claude Code session runs in a terminal. The user's own startup files run first; then
 * `claude` becomes a function that adds a settings file with two hooks (Claude Code merges it with the user's own
 * settings), which report the session id. Nothing in the user's home is changed.
 */
export type ShellIntegration = {
  shell: string;
  args: string[];
  /** Environment for the shell of one node. */
  env(nodeId: string): Record<string, string>;
  /** What to type in the shell to run the engine's command line with these arguments. */
  line(args: string[]): string;
};

const quote = (text: string) => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);

type Options = {
  /** The user's shell (`$SHELL`). */
  shell: string;
  /** Where the startup files go (`paths.shell`). */
  folder: string;
  /** Where Claude Code reports its session (`paths.claudeSessions`). */
  reports: string;
  cli: EngineCli;
  /** The user's own ZDOTDIR, if set. */
  zdotdir?: string | undefined;
};

/** Writes the startup files for the user's shell. bash, zsh and fish are supported; others run as they are. */
export function installShellIntegration({ shell, folder, reports, cli, zdotdir }: Options): ShellIntegration {
  const settings = join(folder, 'claude-settings.json');
  const zsh = join(folder, 'zsh');
  mkdirSync(zsh, { recursive: true });
  const report = [{ hooks: [{ type: 'command', command: REPORT_COMMAND }] }];
  writeFileSync(settings, JSON.stringify({ hooks: { SessionStart: report, UserPromptSubmit: report } }, null, 2));

  const clean = ['env', ...cli.unsetEnv.flatMap((name) => ['-u', name])].join(' ');
  const own = [clean, ...[cli.file, ...cli.args, '--settings', settings].map(quote)].join(' ');
  const installed = cli.installed && `${clean} ${cli.installed} --settings ${quote(settings)}`;

  writeFileSync(join(folder, 'bashrc'), `[ -f ~/.bashrc ] && . ~/.bashrc\n${posixFunction('type -P')}`);
  // zsh reads its startup files from ZDOTDIR: ours first, each handing over to the user's.
  writeFileSync(
    join(zsh, '.zshenv'),
    `_iw_zdotdir=$ZDOTDIR
ZDOTDIR=\${IW_USER_ZDOTDIR:-$HOME}
[ -f "$ZDOTDIR/.zshenv" ] && . "$ZDOTDIR/.zshenv"
IW_USER_ZDOTDIR=$ZDOTDIR
ZDOTDIR=$_iw_zdotdir
`,
  );
  writeFileSync(
    join(zsh, '.zshrc'),
    `ZDOTDIR=$IW_USER_ZDOTDIR
[ "$HISTFILE" = "$_iw_zdotdir/.zsh_history" ] && HISTFILE=$ZDOTDIR/.zsh_history
[ -f "$ZDOTDIR/.zshrc" ] && . "$ZDOTDIR/.zshrc"
${posixFunction('whence -p')}`,
  );
  const fish = join(folder, 'claude.fish');
  writeFileSync(
    fish,
    `if not functions -q claude
  function claude --wraps claude
${installed ? `    if command -sq ${cli.installed}\n      ${installed} $argv\n      return\n    end\n` : ''}    ${own} $argv
  end
end
`,
  );

  /** The `claude` function for bash and zsh. An alias for claude is kept, inside the function. */
  function posixFunction(findOnPath: string): string {
    const body = installed
      ? `  if [ -n "$_iw_claude" ]; then
    eval "${clean} $_iw_claude --settings ${quote(settings)} \\"\\$@\\""
  elif ${findOnPath} ${cli.installed} >/dev/null; then
    ${installed} "$@"
  else
    ${own} "$@"
  fi`
      : `  ${own} "$@"`;
    // A function of the user's own is left alone: it may do more than run claude.
    return `if ! typeset -f claude >/dev/null; then
  _iw_claude=$(alias claude 2>/dev/null) && eval "_iw_claude=\${_iw_claude#*=}"
  unalias claude 2>/dev/null
  eval 'claude() { _iw_run_claude "$@"; }'
fi
_iw_run_claude() {
${body}
}
`;
  }

  const kind = basename(shell);
  const args: Record<string, string[]> = {
    bash: ['--rcfile', join(folder, 'bashrc')],
    zsh: [],
    fish: ['--init-command', `source ${quote(fish)}`],
  };
  const supported = kind in args;
  return {
    shell,
    args: args[kind] ?? [],
    env: (nodeId) => ({
      IW_CLAUDE_SESSION_FILE: join(reports, nodeId),
      ...(kind === 'zsh' ? { ZDOTDIR: zsh, ...(zdotdir ? { IW_USER_ZDOTDIR: zdotdir } : {}) } : {}),
    }),
    line: (extra) => [supported ? 'claude' : own, ...extra.map(quote)].join(' '),
  };
}
