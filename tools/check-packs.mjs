#!/usr/bin/env node
/*
  check-packs.mjs: checks pack files against the pack format (docs/PACK-FORMAT.md).

  Usage
    node tools/check-packs.mjs                  check packs/*.json and docs/example-pack.json
    node tools/check-packs.mjs FILE_OR_FOLDER   check only what is named
    node tools/check-packs.mjs --index          check, then rewrite packs/index.json

  Plain Node with no dependencies. The rules themselves live in js/validate.js,
  which the app also uses, so the app and this tool can never disagree.

  The exit code is 1 if any file has an error, and 0 otherwise. Warnings do not
  change the exit code.
*/
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, basename, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const loaded = require('../js/validate.js');
const PackCheck = loaded && loaded.validate ? loaded : globalThis.PackCheck;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packsFolder = join(root, 'packs');
const indexFile = join(packsFolder, 'index.json');

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: node tools/check-packs.mjs [--index] [file or folder ...]');
  process.exit(0);
}
const writeIndex = args.includes('--index');
const named = args.filter((arg) => !arg.startsWith('--'));

// Work out which files to check.
function packFilesIn(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json') && name !== 'index.json')
    .sort()
    .map((name) => join(folder, name));
}

let files = [];
if (named.length === 0) {
  files = packFilesIn(packsFolder);
  const example = join(root, 'docs', 'example-pack.json');
  if (existsSync(example)) files.push(example);
} else {
  for (const name of named) {
    const path = resolve(name);
    if (!existsSync(path)) {
      console.error('Not found: ' + name);
      process.exit(1);
    }
    if (statSync(path).isDirectory()) files.push(...packFilesIn(path));
    else files.push(path);
  }
  // The index is always built from the whole packs folder.
  if (writeIndex) {
    for (const path of packFilesIn(packsFolder)) {
      if (!files.includes(path)) files.push(path);
    }
  }
}

// Check each file and print what was found.
const results = [];
const idsSeen = new Map();
let filesWithErrors = 0;
let warningCount = 0;

for (const path of files) {
  const shown = relative(root, path) || path;
  const result = PackCheck.checkFile(readFileSync(path), basename(path));
  const inPacksFolder = dirname(path) === packsFolder;

  if (result.pack && typeof result.pack.id === 'string') {
    if (idsSeen.has(result.pack.id)) {
      result.errors.push('pack: id "' + result.pack.id + '" is also used by ' + idsSeen.get(result.pack.id));
    } else {
      idsSeen.set(result.pack.id, shown);
    }
    // The packs folder is published with the app, so a private pack must never sit in it.
    if (inPacksFolder && result.pack.audience === 'private') {
      result.errors.push('pack: is marked private but sits in the published packs folder; move it out and add it in the app with "Add pack files"');
    }
  }

  console.log(shown);
  if (result.errors.length === 0) {
    const s = PackCheck.summarise(result.pack);
    const types = PackCheck.TYPES.filter((type) => s.byType[type] > 0)
      .map((type) => s.byType[type] + ' ' + type).join(', ');
    console.log('  ok       ' + s.count + ' items (' + types + '); ' + s.verified + ' verified, ' +
      s.unverified + ' unverified' + (s.unchecked ? ', ' + s.unchecked + ' with no check' : ''));
  } else {
    filesWithErrors += 1;
    for (const message of result.errors) console.log('  ERROR    ' + message);
  }
  for (const message of result.warnings) console.log('  warning  ' + message);
  warningCount += result.warnings.length;

  results.push({ path, inPacksFolder, pack: result.pack, ok: result.errors.length === 0 });
}

if (files.length === 0) console.log('No pack files found.');

// Rewrite packs/index.json: one entry for each public pack in the packs folder that passed.
if (writeIndex) {
  const entries = results
    .filter((r) => r.inPacksFolder && r.ok && r.pack.audience === 'public')
    .map((r) => ({
      id: r.pack.id,
      file: basename(r.path),
      title: r.pack.title,
      subtitle: r.pack.subtitle,
      version: r.pack.version,
      asAt: r.pack.asAt,
      count: r.pack.items.length
    }));
  writeFileSync(indexFile, JSON.stringify(entries, null, 2) + '\n', 'utf8');
  console.log('Wrote ' + relative(root, indexFile) + ' with ' + entries.length +
    (entries.length === 1 ? ' pack.' : ' packs.'));
  const leftOut = results.filter((r) => r.inPacksFolder && !r.ok).length;
  if (leftOut) console.log('Left out of the index because of errors: ' + leftOut + '.');
}

console.log('Checked ' + files.length + (files.length === 1 ? ' file: ' : ' files: ') +
  filesWithErrors + ' with errors, ' + warningCount + (warningCount === 1 ? ' warning.' : ' warnings.'));
process.exit(filesWithErrors > 0 ? 1 : 0);
