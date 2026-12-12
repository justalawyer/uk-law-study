#!/usr/bin/env node
/*
  test-validator.mjs: proves that the validator accepts a good pack and rejects broken ones.

  Usage
    node tools/test-validator.mjs

  It starts from docs/example-pack.json, which must pass with no errors and no
  warnings. It then breaks a fresh copy in one way at a time and checks that the
  validator reports the expected error or warning. Nothing is written to disk.
  The exit code is 1 if any expectation fails.
*/
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const loaded = require('../js/validate.js');
const PackCheck = loaded && loaded.validate ? loaded : globalThis.PackCheck;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const exampleBytes = readFileSync(join(root, 'docs', 'example-pack.json'));
const fresh = () => JSON.parse(exampleBytes.toString('utf8'));

// The example holds, in order: a note, a card, an mcq, a scenario and an interview item.
const NOTE = 0, CARD = 1, MCQ = 2, SCENARIO = 3, INTERVIEW = 4;

let failed = 0;
function report(ok, name, detail) {
  if (!ok) failed += 1;
  console.log((ok ? 'pass  ' : 'FAIL  ') + name + (ok || !detail ? '' : '\n        ' + detail));
}

// Each case changes the pack and says which message must appear.
function expectError(name, change, fragment, options) {
  const pack = fresh();
  change(pack);
  const result = PackCheck.validate(pack, options || { fileName: 'example-pack.json' });
  const hit = result.errors.some((message) => message.includes(fragment));
  report(hit, 'error: ' + name, 'wanted an error containing "' + fragment + '", got: ' + JSON.stringify(result.errors));
}
function expectWarning(name, change, fragment, options) {
  const pack = fresh();
  change(pack);
  const result = PackCheck.validate(pack, options || { fileName: 'example-pack.json' });
  const hit = result.warnings.some((message) => message.includes(fragment)) && result.errors.length === 0;
  report(hit, 'warning: ' + name, 'wanted only a warning containing "' + fragment + '", got errors ' +
    JSON.stringify(result.errors) + ' and warnings ' + JSON.stringify(result.warnings));
}

// 1. The good pack passes cleanly.
const good = PackCheck.checkFile(exampleBytes, 'example-pack.json');
report(good.errors.length === 0 && good.warnings.length === 0, 'the example pack passes with no errors and no warnings',
  JSON.stringify(good.errors.concat(good.warnings)));

// 2. Pack fields.
expectError('format is not 1', (p) => { p.format = 2; }, 'format must be the number 1');
expectError('id has an upper case letter', (p) => { p.id = 'Example'; }, 'lower case letters');
expectError('file name differs from id', () => {}, 'the file should be named', { fileName: 'other.json' });
expectError('title missing', (p) => { delete p.title; }, 'title is missing');
expectError('subtitle missing', (p) => { delete p.subtitle; }, 'subtitle is missing');
expectError('audience is not public or private', (p) => { p.audience = 'everyone'; }, 'audience must be');
expectError('version is not a dotted date', (p) => { p.version = '1.0'; }, 'version must be');
expectError('asAt is not a real date', (p) => { p.asAt = '2026-02-30'; }, 'asAt must be a date');
expectError('topics empty', (p) => { p.topics = []; }, 'topics must list');
expectError('duplicate topic id', (p) => { p.topics.push({ id: 'liability', title: 'Again' }); }, 'more than one topic');
expectError('items empty', (p) => { p.items = []; }, 'items must list');

// 3. Item fields.
expectError('duplicate item id', (p) => { p.items[MCQ].id = p.items[CARD].id; }, 'used more than once');
expectError('unknown type', (p) => { p.items[CARD].type = 'flashcard'; }, 'type must be one of');
expectError('topic not in the list', (p) => { p.items[CARD].topic = 'missing'; }, 'is not in the topics list');
expectError('level out of range', (p) => { p.items[CARD].level = 4; }, 'level must be 1, 2 or 3');
expectError('q missing', (p) => { delete p.items[CARD].q; }, 'q is missing');
expectError('card with no answer', (p) => { delete p.items[CARD].a; }, 'a card needs an answer');
expectError('sources missing on a card', (p) => { delete p.items[CARD].sources; }, 'sources is required');
expectError('sources empty on a note', (p) => { p.items[NOTE].sources = []; }, 'at least one source');
expectError('check missing on a scenario', (p) => { delete p.items[SCENARIO].check; }, 'check is required');
expectError('source url is http', (p) => { p.items[CARD].sources[0].url = 'http://www.legislation.gov.uk/'; }, 'full https address');
expectError('source kind unknown', (p) => { p.items[CARD].sources[0].kind = 'blog'; }, 'kind must be one of');
expectError('source cite missing', (p) => { delete p.items[CARD].sources[0].cite; }, 'cite is missing');
expectError('check status unknown', (p) => { p.items[CARD].check.status = 'checked'; }, 'check status must be');
expectError('check date malformed', (p) => { p.items[CARD].check.on = '13/12/2026'; }, 'check on must be a date');
expectError('unverified with no note', (p) => { p.items[CARD].check = { status: 'unverified', on: '2026-12-13' }; }, 'needs a check note');
expectError('live tag with no asAt', (p) => { p.items[CARD].tags = ['live']; }, 'needs its own asAt');
expectError('tag with a space', (p) => { p.items[CARD].tags = ['NZ contrast']; }, 'each tag must use');
expectError('mcq with two options', (p) => { p.items[MCQ].options = ['a', 'b']; p.items[MCQ].answer = 0; }, 'options must have 3 to 5');
expectError('mcq answer out of range', (p) => { p.items[MCQ].answer = 3; }, 'does not point at one of the options');
expectError('mcq answer not a number', (p) => { p.items[MCQ].answer = 'a'; }, 'answer must be a whole number');
expectError('mcq with no explanation', (p) => { delete p.items[MCQ].explain; }, 'needs an explanation');
expectError('scenario with two points', (p) => { p.items[SCENARIO].points = ['one', 'two']; }, 'points must have 3 to 8');
expectError('interview with one point', (p) => { p.items[INTERVIEW].points = ['one']; }, 'points must have 2 to 8');
expectError('note with nine points', (p) => { p.items[NOTE].points = Array(9).fill('A point.'); }, 'points must have 1 to 8');
expectError('interview verified with no source', (p) => { p.items[INTERVIEW].check = { status: 'verified', on: '2026-12-13' }; }, 'must cite the source');

// 4. Sets.
expectError('set with no include', (p) => { p.sets[0].include = []; }, 'include must list');
expectError('set entry with no pack', (p) => { delete p.sets[0].include[0].pack; }, 'pack must be a pack id');
expectError('set levelMax out of range', (p) => { p.sets[0].include[0].levelMax = 5; }, 'levelMax must be 1, 2 or 3');
expectError('set names a topic that is not in this pack', (p) => { p.sets[0].include[0].topics = ['missing']; }, 'is not in this pack');
expectError('duplicate set id', (p) => { p.sets.push(JSON.parse(JSON.stringify(p.sets[0]))); }, 'more than one set');

// 5. Text rules.
expectError('em dash in an answer', (p) => { p.items[CARD].a = 'No \u2014 never.'; }, 'em dash or en dash');
expectError('en dash in a citation', (p) => { p.items[CARD].sources[0].cite = 'UCTA 1977, ss 2\u20133'; }, 'em dash or en dash');
expectError('HTML tag in text', (p) => { p.items[CARD].a = 'No. <b>Never</b>.'; }, 'contains HTML');
expectError('HTML entity in text', (p) => { p.items[CARD].a = 'Terms &amp; conditions.'; }, 'contains HTML');
expectError('markdown link in text', (p) => { p.items[CARD].a = 'See [the Act](https://www.legislation.gov.uk/).'; }, 'contains a link');
expectError('bare web address in text', (p) => { p.items[CARD].tip = 'Read https://www.legislation.gov.uk/ first.'; }, 'contains a link');
expectError('table in text', (p) => { p.items[NOTE].points[0] = '| a | b |\n| --- | --- |\n| 1 | 2 |'; }, 'contains a table');
expectWarning('contraction', (p) => { p.items[CARD].a = 'No, it can\'t.'; }, 'contraction');
expectWarning('curly apostrophe contraction', (p) => { p.items[CARD].a = 'No, it\u2019s not possible.'; }, 'contraction');
expectWarning('card answer over 70 words', (p) => { p.items[CARD].a = Array(71).fill('word').join(' '); }, 'limit 70');
expectWarning('mcq explanation over 60 words', (p) => { p.items[MCQ].explain = Array(61).fill('word').join(' '); }, 'limit 60');
expectWarning('scenario point over 30 words', (p) => { p.items[SCENARIO].points[0] = Array(31).fill('word').join(' '); }, 'limit 30');
expectWarning('note point over 45 words', (p) => { p.items[NOTE].points[0] = Array(46).fill('word').join(' '); }, 'limit 45');
expectWarning('unmatched bold marker', (p) => { p.items[CARD].a = 'No. **Never.'; }, 'unmatched **');
expectWarning('misspelt optional field', (p) => { p.items[CARD].tipp = 'A tip.'; }, 'is not used by type card');
expectWarning('file name differs, pack added by hand', () => {}, 'the file should be named',
  { fileName: 'example-pack (1).json', fileNameIsWarning: true });

// 6. Possessives and ordinary punctuation must not be mistaken for problems.
{
  const pack = fresh();
  pack.items[CARD].a = 'The supplier\'s cap, the parties\' intentions and Lloyd\'s Rep [2015] UKSC 67 (SC) at [32]: 5 < 6 and R&D costs.';
  const result = PackCheck.validate(pack, { fileName: 'example-pack.json' });
  report(result.errors.length === 0 && result.warnings.length === 0, 'possessives, citations and symbols are accepted',
    JSON.stringify(result.errors.concat(result.warnings)));
}

// 7. File level problems.
{
  const withBom = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), exampleBytes]);
  const result = PackCheck.checkFile(withBom, 'example-pack.json');
  report(result.errors.some((m) => m.includes('byte-order mark')), 'error: byte-order mark', JSON.stringify(result.errors));
}
{
  const result = PackCheck.checkFile(Buffer.from([0x7B, 0x22, 0xC3, 0x28, 0x22, 0x7D]), 'example-pack.json');
  report(result.errors.some((m) => m.includes('not valid UTF-8')), 'error: bytes that are not UTF-8', JSON.stringify(result.errors));
}
{
  const result = PackCheck.checkFile(Buffer.from('{ "format": 1, '), 'example-pack.json');
  report(result.errors.some((m) => m.includes('not valid JSON')), 'error: broken JSON', JSON.stringify(result.errors));
}
{
  const result = PackCheck.checkFile(Buffer.from('[1, 2, 3]'), 'example-pack.json');
  report(result.errors.some((m) => m.includes('one JSON object')), 'error: JSON that is not an object', JSON.stringify(result.errors));
}

console.log(failed === 0 ? '\nAll checks passed.' : '\n' + failed + ' failed.');
process.exit(failed === 0 ? 0 : 1);
