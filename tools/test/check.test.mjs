import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, checkFile, MAX_BYTES } from '../lib.mjs';

const folder = (path) => fileURLToPath(new URL(path, import.meta.url));
const examples = folder('../../examples/');
const invalid = folder('./invalid/');

// Why each file must be refused, and the line the message has to point at.
const expected = {
  alias: [/Anchors|Aliases/, 3],
  anchor: [/Anchors/, 3],
  'bad-muscle': [/must be one of/],
  'bad-range': [/E006/],
  'custom-tag': [/Tags|tag/, 7],
  directive: [/directives/],
  'duplicate-key': [/unique/, 4],
  empty: [/empty|must be a map/],
  'name-and-id': [/OpenSet schema/],
  'newer-major': [/OpenSet schema/, 1],
  'no-sets': [/sets/],
  'not-a-map': [/must be a map/],
  'not-finite': [/\.inf and \.nan/],
  'number-key': [/plain text/],
  'plain-set-type': [/E015/],
  syntax: [/YAML/],
  tag: [/Tags/, 7],
  'too-deep': [/Nested too deeply/],
  'two-documents': [/Only one YAML document/],
  'unknown-field': [/unknown field "weight"|E013/],
  'unknown-set-type': [/Guide schema/],
  'unquoted-version': [/openset_version/, 1],
  'wrong-type': [/type must be/, 2],
};

test('every example is accepted', () => {
  const files = readdirSync(examples).filter((name) => name.endsWith('.workoutplan'));
  assert.equal(files.length, 4);
  for (const name of files) {
    const { errors, warnings } = checkFile(join(examples, name));
    assert.deepEqual(errors, [], name);
    // Only the two warnings that SPEC.md explains.
    assert.deepEqual(warnings.filter((w) => !['W006', 'W009'].includes(w.code)), [], name);
  }
});

test('every invalid file has an expectation', () => {
  const names = readdirSync(invalid).map((name) => name.replace('.workoutplan', ''));
  assert.deepEqual(names.sort(), Object.keys(expected).sort());
});

for (const [name, [message, line]] of Object.entries(expected)) {
  test(`refuses ${name}`, () => {
    const { errors } = checkFile(join(invalid, `${name}.workoutplan`));
    const found = errors.find((e) => message.test(e.message));
    assert.ok(found, `got: ${errors.map((e) => e.message).join(' | ') || 'no errors'}`);
    if (line) assert.equal(found.line, line);
  });
}

test('refuses hostile nesting without crashing', () => {
  for (const text of ['['.repeat(100_000), '{a: '.repeat(100_000), '- '.repeat(10_000)]) {
    assert.ok(check(text).errors.length > 0);
  }
});

test('refuses a large file and a file that is not UTF-8', () => {
  const temp = mkdtempSync(join(tmpdir(), 'openset-yaml-'));
  try {
    writeFileSync(join(temp, 'big'), '#'.repeat(MAX_BYTES + 1));
    writeFileSync(join(temp, 'latin1'), Buffer.from([0x61, 0x3a, 0x20, 0xe9]));
    assert.match(checkFile(join(temp, 'big')).errors[0].message, /larger/);
    assert.match(checkFile(join(temp, 'latin1')).errors[0].message, /UTF-8/);
  } finally {
    rmSync(temp, { recursive: true });
  }
});

test('accepts JSON, and a standalone workout', () => {
  const set = { dimensions: ['reps'], reps: { type: 'fixed', value: 5 } };
  const workout = {
    openset_version: '1.4',
    type: 'workout',
    blocks: [{ series: [{ execution_mode: 'SEQUENTIAL', exercises: [{ name: 'Push-Up', sets: [set] }] }] }],
  };
  assert.deepEqual(check(JSON.stringify(workout)).errors, []);
  workout.blocks[0].series[0].exercises[0].extra = 1;
  assert.match(check(JSON.stringify(workout)).errors[0].message, /unknown field "extra"/);
});

test('converts an example to JSON with the same content', () => {
  const file = join(examples, 'strong-start.workoutplan');
  const json = execFileSync(process.execPath, [folder('../to-json.mjs'), file], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(json), checkFile(file).data);
});

const plan = readFileSync(join(examples, 'minimal.workoutplan'), 'utf8');

test('survives a file full of mistakes, quickly', { timeout: 30_000 }, () => {
  const header = 'openset_version: "1.4"\ntype: program\nname: x\n';
  assert.ok(check(`${header}phases: [${'1,'.repeat(150_000)}1]\n`).errors.length > 0);
  const keys = Array.from({ length: 80_000 }, (_, i) => `k${i}: 1\n`).join('');
  assert.ok(check(`${header}${keys}`).errors.length > 0);
  assert.ok(check(`${plan}x_exercises: [null, null]\n`).errors.length > 0);
});

test('refuses empty entries and negative numbers', () => {
  const empty = plan.slice(0, plan.indexOf('x_exercises:\n  - id')) + 'x_exercises: [null, null]\n';
  assert.match(check(empty).errors[0].message, /must be object/);
  assert.match(check(plan.replace('value: 10', 'value: -5')).errors[0].message, /must not be negative/);
});

test('warns about what a writer should not do', () => {
  const messages = (text) => check(text).warnings.map((w) => w.message).join('\n');
  const changed = plan
    .replace('name: Full Body', 'name: Full Body\n        date: "2026-01-01"')
    .replace('                      - dimensions:', '                      - app_x:\n                          type: any\n                        dimensions:');
  assert.match(messages(changed), /"date" does not belong/);
  assert.match(messages(changed), /"app_x" is used but not listed/);
  assert.match(messages(`${plan.slice(0, plan.indexOf('x_exercises:\n  - id'))}`), /"Bodyweight_Squat" is not listed/);
});

test('allows app fields in x_exercises', () => {
  assert.deepEqual(check(plan.replace('name: Bodyweight Squat', 'name: Bodyweight Squat\n    app_x: 1')).errors, []);
});
