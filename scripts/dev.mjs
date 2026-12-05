import { spawn } from 'node:child_process';

const npm = process.env.npm_execpath;
const processes = ['dev:server', 'dev:client'].map(script =>
  spawn(process.execPath, [npm, 'run', script], { stdio: 'inherit' }),
);

function stop(code) {
  for (const child of processes) child.kill();
  process.exitCode = code;
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
for (const child of processes) child.on('exit', code => stop(code ?? 0));
