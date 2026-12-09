// The startup file for bot hosts: point the host's "main file" here (rendconomy/start.js).
// It installs what's missing, builds the TypeScript, then starts the bot. Plain JavaScript on purpose,
// because it has to run before anything is built.
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Memory: run the bot with Node told to keep its memory around 512 MB, so it cleans up sooner instead of
// growing past 1 GB. Hosts start "node start.js" with no options, so this file starts itself again with
// the option. The console (stdin) and the output pass straight through, and stopping it stops the bot.
if (!process.execArgv.some((a) => a.startsWith('--max-old-space-size'))) {
  const { spawn } = require('node:child_process');
  const child = spawn(process.execPath, ['--max-old-space-size=512', ...process.execArgv, __filename, ...process.argv.slice(2)], { stdio: 'inherit' });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
  return;
}

const dir = __dirname;
const run = (cmd) => execSync(cmd, { cwd: dir, stdio: 'inherit' });

// node:sqlite still prints an "experimental" warning on every start; it's expected, so hide just that one
const emit = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  const text = typeof warning === 'string' ? warning : warning && warning.message;
  const type = typeof rest[0] === 'string' ? rest[0] : rest[0] && rest[0].type;
  if (type === 'ExperimentalWarning' && /SQLite/.test(text || '')) return;
  return emit.call(process, warning, ...rest);
};

// Which version is running, so the console shows whether the host pulled the latest code
try {
  const commit = execSync('git log -1 --format="%h %s (%cr)"', { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  console.log(`[start] version: ${commit}`);
} catch { console.log('[start] version: unknown (no git here)'); }

const lock = path.join(dir, 'package-lock.json');
const stamp = path.join(dir, 'node_modules', '.installed-from');
const want = fs.existsSync(lock) ? String(fs.statSync(lock).mtimeMs) : 'none';
if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== want) {
  console.log('[start] installing packages...');
  // npm ci installs exactly what package-lock.json says and never edits it, so the host's git pull can't be blocked
  run(fs.existsSync(lock) ? 'npm ci --include=dev --no-audit --no-fund' : 'npm install --include=dev --no-audit --no-fund');
  fs.writeFileSync(stamp, want);
}

console.log('[start] building...');
run(`"${process.execPath}" node_modules/typescript/bin/tsc -p .`);

require('./dist/src/index.js');
