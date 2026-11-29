// Token launch radar entry (Node 22.18+, standard library only).
//
// Reads the sealed snapshot, scores every pre-token protocol with lib/model.ts, writes the ranked board to
// board.json and the dashboard's data to data.js, copies dashboard/ and screenshots/ to the output and writes
// dossier.json last with the vendored make.fun library. Outside the grader, run it with:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const NAME_OK = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function option(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1]! : fallback;
}

function fail(message: string, code = 1): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

function copyPlain(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.') || !statSync(join(from, name)).isFile()) continue;
    copyFileSync(join(from, name), join(to, name));
    names.push(name);
  }
  return names;
}

const given = option('input', '/input');
const file = given.endsWith('.json') ? given : join(given, 'snapshot.json');
if (!existsSync(file)) fail(`no snapshot at ${file}`, 2);
const out = option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(file, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the board is refused: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ model_version: radar.model_version, as_of: radar.as_of, rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));
copyPlain(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyPlain(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} images: the gate wants 3 or 4`);
for (const n of shots) if (!NAME_OK.test(n)) fail(`screenshots/${n} is not a plain name`);

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);
process.stdout.write(`token radar: ${radar.counts.rows} rows (${radar.counts.watchlist} watchlist, ${radar.counts.early} early), ${radar.counts.live_tokens} live-token protocols set apart; wrote ${out}\n`);
