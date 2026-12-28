// PreToolUse hook: keeps AI agents away from the personal database, the Site running on it and the folder
// that holds its backups. A safeguard against accidents, not a lock: it reads what a tool call says, so a
// script that connects by itself gets past it. If it fails, the call goes through.
//
// It looks for calls aimed at those things, not for text that mentions them: editing a file, searching for a
// port or writing a commit message about one is fine. Tests: node --test .claude/hooks/*.test.mjs
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

const HOST = String.raw`(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?|host\.docker\.internal)`;
const PORTS = '(?:8080|4200|5432)';
// localhost:8080, or a host and port given apart, as in `nc localhost 5432` and connect('localhost', 5432).
const PERSONAL_ADDRESS = new RegExp(
  String.raw`(?<![\w.-])${HOST}(?::|\/|["']?[\s,]+(?:-\w+\s+)?["']?)${PORTS}(?!\d)|(?<=^|\s):${PORTS}(?!\d)|-Port\s+${PORTS}\b`,
  'i',
);
const LOCAL_VARIABLE_PORT = new RegExp(String.raw`${HOST}:(?!\d)`, 'i');

const WORK_ON_TEXT = /^(git|gh|echo|printf|grep|rg|write-output|write-host|select-string)$/;
const NETWORK_CLIENT =
  /^(curl|wget|http|https|nc|ncat|telnet|npx|start|open|xdg-open|explorer|chrome|msedge|firefox|iwr|irm|invoke-webrequest|invoke-restmethod|test-netconnection|tnc|start-process)$/;
const POSTGRES_CLIENT =
  /^(psql|pgcli|pgbench|pg_dump|pg_dumpall|pg_restore|createdb|dropdb|vacuumdb|reindexdb|clusterdb)$/;
const SHELL = /^(bash|sh|zsh|cmd|powershell|pwsh)$/;
const INTERPRETER = /^(node|deno|bun|python|python3|py|ruby|perl|php)$/;
// The scripts that back up, restore and set up keys, and their .cmd files.
const BACKUP_SCRIPT = /(^|[\\/])(backup|restore|setup-backups)\.mjs$/;
const CONNECTS =
  /\bfetch\s*\(|\brequests?\b|urllib|urlopen|\bhttpx?\.|\bconnect|socket|psycopg|asyncpg|\bpg\b|\.goto\s*\(/i;

const DATABASE = 'This reaches the personal database, which holds real private data.';
const SITE = 'This reaches the Site running on the personal database.';
const BACKUPS = 'This reaches the folder that holds backups of the personal database.';
const DEFAULTS = 'Without test settings, this uses the personal database.';
const INSTEAD =
  ' AI agents use the test database: `dev.cmd test` (UI :4201, backend :8081), or ' +
  '`docker compose -p calebs-website-test -f docker-compose.test.yml ...` (:5433). See "Personal database" in CLAUDE.md.';

/** Splits off heredoc bodies, which are data unless the command that reads them runs them. */
function takeHeredocs(command) {
  const bodies = [];
  const rest = command.replace(
    /(?<!<)<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n(?:([\s\S]*?)\n)??[ \t]*\2(?=\s|\)|$)/g,
    (_, quote, word, tail, body) => ` <<${bodies.push(body ?? '') - 1} ${tail}\n`,
  );
  return { rest, bodies };
}

/**
 * Splits a Bash or PowerShell command into simple commands, each a list of { text, quoted } words.
 * Commands inside $(...) and backticks come out as commands of their own.
 */
function split(command, powershell) {
  const commands = [[]];
  let word;
  const add = (text, quoted = false) => {
    word ??= { text: '', quoted: false };
    word.text += text;
    word.quoted ||= quoted;
  };
  const endWord = () => {
    if (word) commands.at(-1).push(word);
    word = undefined;
  };
  const nested = [];
  /** Reads the $(...) that starts at i, and returns the index of its last character. */
  const substitution = (i) => {
    let depth = 0;
    let end = i + 1;
    for (; end < command.length; end++) {
      if (command[end] === '(') depth++;
      if (command[end] === ')' && --depth === 0) break;
    }
    nested.push(...split(command.slice(i + 2, end), powershell));
    add(command.slice(i, end + 1));
    return end;
  };
  const backticks = (i) => {
    const end = command.indexOf('`', i + 1);
    if (end < 0) return i;
    nested.push(...split(command.slice(i + 1, end), powershell));
    add(command.slice(i, end + 1));
    return end;
  };

  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    const hereString = powershell && /^@(['"])\r?\n[\s\S]*?\n\1@/.exec(command.slice(i));
    if (hereString) {
      add(hereString[0], true);
      i += hereString[0].length - 1;
    } else if (c === "'") {
      const end = command.indexOf("'", i + 1);
      const last = end < 0 ? command.length : end;
      add(command.slice(i + 1, last), true);
      i = last;
    } else if (c === '"') {
      add('', true);
      for (i++; i < command.length && command[i] !== '"'; i++) {
        if (command[i] === (powershell ? '`' : '\\') && i + 1 < command.length) {
          if (!/["$`\\]/.test(command[i + 1])) add(command[i]);
          add(command[++i]);
        } else if (command.startsWith('$(', i)) i = substitution(i);
        else if (command[i] === '`') i = backticks(i);
        else add(command[i]);
      }
    } else if (command.startsWith('$(', i)) i = substitution(i);
    else if (command.startsWith('${', i)) {
      const end = command.indexOf('}', i);
      add(command.slice(i, end < 0 ? command.length : end + 1));
      if (end >= 0) i = end;
    } else if (c === '`') {
      if (powershell) i++;
      else i = backticks(i);
    } else if (c === '\\' && !powershell && i + 1 < command.length) {
      i++;
      if (command[i] !== '\n') add(command[i]);
    } else if (c === '#' && !word) {
      while (i + 1 < command.length && command[i + 1] !== '\n') i++;
    } else if (/[;&|\n(){}]/.test(c)) {
      endWord();
      if (commands.at(-1).length) commands.push([]);
    } else if (/\s/.test(c)) endWord();
    else add(c);
  }
  endWord();
  return [...commands, ...nested].filter((words) => words.length);
}

const programName = (text) =>
  text
    .split(/[\\/]/)
    .at(-1)
    .toLowerCase()
    .replace(/\.(exe|cmd|bat|ps1)$/, '');

const KEYWORD =
  /^(if|then|else|elif|do|while|until|!|time|nohup|env|sudo|exec|command|call|xargs|winpty|=)$/;

/** Drops what comes before the program: keywords, FOO=bar, $x =, timeout 5. */
function fromProgram(words) {
  let i = 0;
  while (i < words.length) {
    const { text } = words[i];
    if (text === 'timeout') i += /^\d/.test(words[i + 1]?.text ?? '') ? 2 : 1;
    else if (KEYWORD.test(text) || /^\w+=/.test(text) || /^\$[\w:]+(=|$)/.test(text)) i++;
    // Options of the words above, as in `xargs -n 1`.
    else if (i > 0 && /^(-|\d+$)/.test(text)) i++;
    else break;
  }
  return words.slice(i);
}

/** What curl's and wget's header options hold: `Origin: http://localhost:4200` is not where a call goes. */
function headerValues(args) {
  return args.flatMap((arg, i) => {
    if (/^(-\w*H|--header)$/.test(args[i - 1] ?? '')) return [arg];
    return /^(?:-H|--header=)([\s\S]+)$/.exec(arg)?.slice(1) ?? [];
  });
}

/** Whether a PostgreSQL client names a port or host that is not the personal database's. */
function namesAnotherDatabase(text) {
  const ports = [...text.matchAll(/(?:\s-p\s*|--port[=\s]|PGPORT\W*=\W*|\bport=|:)(\d{4,5})\b/g)];
  if (ports.length) return ports.every(([, port]) => port !== '5432');
  const host = /(?:\s-h\s*|--host[=\s]|PGHOST\W*=\W*|\bhost=|@)([\w.:[\]-]+)/.exec(text)?.[1];
  return !!host && !new RegExp(`^${HOST}$`, 'i').test(host);
}

function checkDocker(all, text, whole) {
  const args = all[0] === 'container' ? all.slice(1) : all;
  if (args.includes('prune') && /^(prune|system|volume)$/.test(args[0])) {
    return 'This can delete the container or volume of the personal database.';
  }
  if (/^(ps|ls|images|version|info)$/.test(args[0]) || args[1] === 'ls') return;
  if (/\bcalebs-website[-_](postgres(-1|-data)?|default)\b/.test(text)) return DATABASE;
  // Containers picked from a list, by $(docker ps -q), a variable, xargs or a pipe, can include the personal one.
  if (
    /^(stop|kill|rm|restart|pause)$/.test(args[0]) &&
    /\bdocker\s+(container\s+)?(ps|ls)\b/.test(whole)
  ) {
    const targets = args.slice(1).filter((arg) => !/^(-|\d+$)/.test(arg));
    const unknown = !targets.length || targets.some((arg) => /[$`]/.test(arg));
    if (unknown && !whole.includes('name=calebs-website-test')) return DATABASE;
  }
  // Elsewhere in a container, localhost is the container itself.
  if (args[0] === 'run' && /host\.docker\.internal|--net(work)?[=\s]host\b/.test(text)) {
    if (PERSONAL_ADDRESS.test(text)) return DATABASE;
  }
  if (args[0] !== 'compose') return;
  // The test database's file under the personal project's name would replace the personal container.
  if (/(\s-p|--project-name|COMPOSE_PROJECT_NAME)[=\s]*calebs-website(?![\w-])/.test(text))
    return DATABASE;
  if (/docker-compose\.test\.yml|calebs-website-test\b/.test(text)) return;
  const acts =
    /^(up|down|start|stop|restart|rm|kill|pause|create|run|exec|cp|attach|logs|export|commit)$/;
  const takesValue =
    /^(-f|-p|--(file|profile|project-name|project-directory|env-file|progress|ansi|parallel))$/;
  const at = args.findIndex((arg, i) => i > 0 && acts.test(arg) && !takesValue.test(args[i - 1]));
  if (at < 0) return;
  const rest = args.slice(at + 1);
  // Naming no service means all of them.
  if (rest.some((arg) => /^postgres(:|$)/.test(arg)) || !rest.some((arg) => /^sonar/.test(arg))) {
    return DATABASE;
  }
}

/** Why a shell command is blocked, or undefined. */
function checkCommand(command, powershell) {
  const { rest, bodies } = takeHeredocs(command);
  const commands = split(rest, powershell);
  // Set earlier in the same command, as in `export PGPORT=5433; psql`.
  const testSettings =
    /(SPRING_DATASOURCE_URL|spring\.datasource\.url)\W*=\W*jdbc:/.test(rest) &&
    !/jdbc:postgresql:\/\/[^\s'"/]*(:5432|localhost|127\.0\.0\.1)\//.test(rest);
  const testPort = /POSTGRES_PORT\W*=\W*(?!5432)\d+/.test(rest);
  const pgSettings = [...rest.matchAll(/PG(?:PORT|HOST)\W*=\W*[\w.-]+/g)].join(' ');

  for (const all of commands) {
    const words = fromProgram(all);
    if (!words.length) continue;
    const program = programName(words[0].text);
    const args = words.slice(1).map((word) => word.text);
    const text = all.map((word) => word.text).join(' ');
    const unquoted = all.filter((word) => !word.quoted).map((word) => word.text);
    if (unquoted.some((word) => /\/dev\/tcp\/\S+\/(8080|4200|5432)$/.test(word))) return SITE;
    if (WORK_ON_TEXT.test(program)) continue;

    const heredocs = [...text.matchAll(/<<(\d+)/g)].map(([, i]) => bodies[i] ?? '');
    if (SHELL.test(program)) {
      const inline = args.findIndex((arg) => /^[-/]{1,2}(\w*c|k|command)$/i.test(arg));
      const script = inline < 0 ? [] : [args.slice(inline + 1).join(' ')];
      for (const nested of [...script, ...heredocs]) {
        const reason = checkCommand(nested, /^(cmd|powershell|pwsh)$/.test(program));
        if (reason) return reason;
      }
      continue;
    }

    if (/^(dev|restore|setup-backups)$/.test(program)) {
      if (args[0]?.toLowerCase() !== 'test') return DEFAULTS;
      continue;
    }
    const script = [words[0].text, ...args].findIndex((word) => BACKUP_SCRIPT.test(word));
    if ((script === 0 || INTERPRETER.test(program)) && script >= 0) {
      if (args[script]?.toLowerCase() !== 'test') return DEFAULTS;
      continue;
    }
    if (/^docker(-compose)?$/.test(program)) {
      const reason = checkDocker(program === 'docker' ? args : ['compose', ...args], text, rest);
      if (reason) return reason;
      continue;
    }
    if (POSTGRES_CLIENT.test(program)) {
      const harmless = args.some((arg) => /^(--version|-V|--help|-\?)$/.test(arg));
      if (!harmless && !namesAnotherDatabase(` ${pgSettings} ${text}`)) return DATABASE;
      continue;
    }

    const startsBackend =
      (/^mvnw?$/.test(program) && args.some((arg) => arg.includes('spring-boot:run'))) ||
      (program === 'java' && args.some((arg) => /(^|[\\/])app(-[\w.-]+)?\.jar$/.test(arg)));
    if (startsBackend && !testSettings && !testPort) return DEFAULTS;
    const startsUi =
      (program === 'npm' && args.includes('start')) ||
      (/^(npx|ng)$/.test(program) && /\bng serve\b/.test([program, ...args].join(' ')));
    if (startsUi && !/\be2e\b/.test(text)) return SITE;

    if (INTERPRETER.test(program)) {
      const inline = args.some((arg) => /^(-\w*[cep]|--eval|--print|-)$/.test(arg));
      const code = [inline || !args.length ? rest : '', ...heredocs].join('\n');
      if (PERSONAL_ADDRESS.test(code) && CONNECTS.test(code)) return SITE;
      continue;
    }

    const isClient =
      NETWORK_CLIENT.test(program) ||
      unquoted.some((word) => NETWORK_CLIENT.test(programName(word)));
    if (isClient) {
      const headers = headerValues(all.map((word) => word.text));
      const without = (from) =>
        headers.reduce((left, value) => left.replace(value, () => ''), from);
      if (PERSONAL_ADDRESS.test(without(text))) return SITE;
      // As in `for p in 8080 4200; do curl localhost:$p; done`.
      if (
        LOCAL_VARIABLE_PORT.test(without(text)) &&
        new RegExp(`\\b${PORTS}\\b`).test(without(rest))
      )
        return SITE;
    }
  }

  const names = commands
    .flat()
    .filter((word) => !word.quoted)
    .map((word) => programName(word.text));
  const uses = (pattern) => names.some((name) => pattern.test(name));
  if (powershell && uses(/(TcpClient|WebClient|HttpClient)\b/i) && PERSONAL_ADDRESS.test(rest))
    return SITE;
  const findsByPort = new RegExp(`(:|-LocalPort\\s+|kill-port\\s+|fuser\\s.*?)${PORTS}\\b`, 'i');
  if (uses(/^(kill|taskkill|stop-process|spps|kill-port|fuser)$/) && findsByPort.test(rest)) {
    return 'This stops the Site running on the personal database.';
  }
}

/** One spelling for a path: C:\a\b, C:/a/b, /c/a/b and ~/b all compare equal. */
function normalize(text) {
  const home = homedir();
  return text
    .replace(
      /(^|[\s"'=])(~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=[\\/])/gi,
      (_, before) => before + home,
    )
    .replace(/\\ /g, ' ')
    .replace(/[\\/]+/g, '/')
    .toLowerCase()
    .replace(/(^|[\s"'=(])\/(?:mnt\/)?([a-z])\//g, '$1$2:/');
}

function mentionsFolder(text, folder) {
  const wanted = normalize(folder).replace(/\/$/, '');
  const found = normalize(text);
  for (let at = found.indexOf(wanted); at >= 0; at = found.indexOf(wanted, at + 1)) {
    if (!/[\w.-]/.test(found[at + wanted.length] ?? '')) return true;
  }
  return false;
}

/** Whether the shell would fill in BACKUP_DIR, other than one the same command sets for itself. */
function usesBackupVariable(command) {
  const code = takeHeredocs(command).rest.replace(/'[^']*'/g, '');
  const sets = /(^|[\s;&|])(export\s+|set\s+|\$env:)?BACKUP_DIR\s*=/i.test(code);
  return !sets && /(?<!\\)(\$\{?|\$env:|%)BACKUP_DIR\b/i.test(code);
}

/** Why a tool call is blocked, or undefined. backupDir is undefined until backups are set up. */
export function check({ tool_name: tool = '', tool_input: input = {}, cwd = '' }, backupDir) {
  const { command } = input;
  const isCommand = typeof command === 'string';

  if (backupDir) {
    const paths = [input.file_path, input.path, input.notebook_path, cwd];
    // Glob's pattern can be a whole path. Grep's is text to look for.
    if (tool === 'Glob') paths.push(input.pattern);
    if (isCommand)
      paths.push(
        ...split(command, tool === 'PowerShell')
          .flat()
          .map(({ text }) => text),
      );
    const inBackups = (path) =>
      mentionsFolder(path, backupDir) || mentionsFolder(resolve(cwd, path), backupDir);
    if (
      paths.some((path) => typeof path === 'string' && inBackups(path)) ||
      (isCommand && (mentionsFolder(command, backupDir) || usesBackupVariable(command)))
    ) {
      return BACKUPS + INSTEAD;
    }
  }

  if (isCommand) {
    const reason = checkCommand(command.replaceAll('\r\n', '\n'), tool === 'PowerShell');
    return reason && reason + INSTEAD;
  }
  // The IDE's tools name a connection, not an address, so there is no telling which database it is.
  if (/^mcp__(idea|intellij)__(execute_sql_query|preview_table_data)$/.test(tool)) {
    return (
      'This may reach the personal database: the IDE does not say which one it uses.' + INSTEAD
    );
  }
  const isBrowser = /^mcp__.*(playwright|chrome|browser)/i.test(tool);
  const address = isBrowser ? JSON.stringify(input) : input.url;
  if (typeof address === 'string' && PERSONAL_ADDRESS.test(address)) return SITE + INSTEAD;
}

function backupDirectory(root) {
  let fromFile;
  try {
    fromFile = parseEnv(readFileSync(resolve(root, '.env'), 'utf8')).BACKUP_DIR;
  } catch {
    // No .env, as in CI.
  }
  const folder = process.env.BACKUP_DIR || fromFile;
  return folder && resolve(root, folder);
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '../..');
  const reason = check(JSON.parse(readFileSync(0, 'utf8')), backupDirectory(root));
  if (reason) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: reason,
        },
      }),
    );
  }
}
