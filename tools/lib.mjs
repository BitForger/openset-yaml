import { readFileSync, statSync } from 'node:fs';
import { validate } from '@diby/openset-validator';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { Lexer, Parser, LineCounter, parseAllDocuments, visit, isAlias, isScalar } from 'yaml';

export const MAX_BYTES = 1_000_000;
export const MAX_DEPTH = 32;
// A broken file can have a mistake on every line. The first ones are enough.
const MAX_REPORTED = 100;

const readJSON = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const openset = readJSON('./vendor/openset.schema.json');
const extensions = readJSON('../schema/extensions.schema.json');

// Collecting every mistake takes minutes on a huge broken file, so a big one is stopped at its first.
function schemas(allErrors) {
  const ajv = new Ajv2020({ strict: false, allErrors });
  addFormats(ajv);
  ajv.addSchema(openset);
  return {
    program: ajv.getSchema(`${openset.$id}#/$defs/ProgramDocument`),
    extensions: ajv.compile(extensions),
  };
}
const thorough = schemas(true);
const quick = schemas(false);
const BIG = 200_000;

const problem = (message, line, column, code) => ({ message, line, column, code });
const tooDeep = `Nested too deeply: at most ${MAX_DEPTH} levels are allowed.`;
const collections = new Set(['block-map', 'block-seq', 'flow-collection']);

/** Looks at the raw tokens first, so a hostile file is refused before anything recurses into it. */
function precheck(text) {
  const parser = new Parser();
  try {
    for (const lexeme of new Lexer().lex(text)) {
      for (const token of parser.next(lexeme)) {
        if (token.type === 'directive') return 'YAML directives (lines starting with %) are not allowed.';
      }
      if (parser.stack.length > MAX_DEPTH && parser.stack.filter((t) => collections.has(t.type)).length > MAX_DEPTH) {
        return tooDeep;
      }
    }
  } catch (error) {
    if (error instanceof RangeError) return tooDeep;
    throw error;
  }
  return null;
}

/** Reads the YAML. Returns `{ data, doc, lines }`, or `{ errors }` if the file is refused. */
export function parse(text) {
  const early = precheck(text);
  if (early) return { errors: [problem(early)] };

  const lines = new LineCounter();
  const documents = parseAllDocuments(text, { lineCounter: lines, version: '1.2', prettyErrors: false, uniqueKeys: false });
  const at = (offset) => lines.linePos(offset);
  const failure = (message, offset) => problem(message, at(offset).line, at(offset).col);

  if (!Array.isArray(documents) || documents.length === 0) return { errors: [problem('The file is empty.')] };
  if (documents.length > 1) {
    return { errors: [failure('Only one YAML document is allowed. Remove the extra "---".', documents[1].range[0])] };
  }

  const [doc] = documents;
  const errors = [...doc.errors, ...doc.warnings].map((e) => failure(`YAML: ${e.message}`, e.pos[0]));
  if (errors.length) return { errors: errors.slice(0, MAX_REPORTED) };

  visit(doc, {
    Node(_, node) {
      const offset = node.range?.[0] ?? 0;
      if (isAlias(node)) errors.push(failure('Aliases (*name) are not allowed.', offset));
      else {
        if (node.anchor) errors.push(failure('Anchors (&name) are not allowed.', offset));
        if (node.tag) errors.push(failure('Tags (!name) are not allowed.', offset));
        if (isScalar(node) && typeof node.value === 'number' && !Number.isFinite(node.value)) {
          errors.push(failure('.inf and .nan are not allowed.', offset));
        }
      }
    },
    // The library's own check for repeated keys takes minutes on a hostile file.
    Map(_, map) {
      const seen = new Set();
      for (const { key } of map.items) {
        if (seen.has(key?.value)) errors.push(failure('YAML: Map keys must be unique', key.range[0]));
        seen.add(key?.value);
      }
    },
    Pair(_, pair) {
      if (!isScalar(pair.key) || typeof pair.key.value !== 'string') {
        errors.push(failure('Every key must be plain text.', pair.key?.range?.[0] ?? 0));
      }
    },
  });
  if (errors.length) return { errors: errors.slice(0, MAX_REPORTED) };

  return { data: doc.toJS(), doc, lines };
}

/** The line of the value at `path`, or of its closest parent. */
function position({ doc, lines }, path) {
  for (let length = path.length; length >= 0; length--) {
    const node = length ? doc.getIn(path.slice(0, length), true) : doc.contents;
    if (node?.range) return lines.linePos(node.range[0]);
  }
  return { line: 1, col: 1 };
}

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (value) => (Array.isArray(value) ? value : []);
const show = (path) => path.reduce((out, key) => (typeof key === 'number' ? `${out}[${key}]` : out ? `${out}.${key}` : key), '');

function pointer(text) {
  return text.split('/').slice(1).map((part) => {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
    return /^\d+$/.test(key) ? Number(key) : key;
  });
}

/** One message per place. A failed `oneOf` hides the noise from each of its choices. */
function schemaProblems(errors, rewrite) {
  const choices = errors.filter((e) => e.keyword === 'oneOf').map((e) => e.instancePath);
  const seen = new Set();
  const out = [];
  for (const e of errors) {
    const choice = choices.find((p) => e.instancePath === p || e.instancePath.startsWith(`${p}/`));
    const place = choice ?? e.instancePath;
    let message = e.message;
    if (choice !== undefined) message = 'does not have an allowed shape';
    else if (e.keyword === 'additionalProperties') message = `has an unknown field "${e.params.additionalProperty}"`;
    else if (e.keyword === 'enum') message = `must be one of: ${e.params.allowedValues.join(', ')}`;
    const path = rewrite(pointer(place));
    const text = `${show(path) || 'document'} ${message}`;
    if (!seen.has(text)) out.push({ path, text });
    seen.add(text);
    if (out.length === MAX_REPORTED) break;
  }
  return out;
}

/** OpenSet's schema rejects every standalone workout (see SPEC.md), so one is checked inside a program. */
function officialSchema(checkProgram, data) {
  if (data.type !== 'workout') {
    checkProgram(data);
    return schemaProblems(checkProgram.errors ?? [], (path) => path);
  }
  const { openset_version, type, x_extensions, ...workout } = data;
  checkProgram({ openset_version, type: 'program', name: 'workout', x_extensions, phases: [{ name: 'workout', workouts: [workout] }] });
  return schemaProblems(checkProgram.errors ?? [], (path) =>
    path[0] === 'phases' ? path.slice(4) : path);
}

/** Every set with its path, in file order. */
function walk(data) {
  const workouts = data.type === 'workout'
    ? [{ workout: data, path: [] }]
    : list(data.phases).flatMap((phase, p) =>
        list(phase?.workouts).map((workout, w) => ({ workout, path: ['phases', p, 'workouts', w] })));
  const blocks = [];
  const exercises = [];
  for (const { workout, path } of workouts) {
    list(workout?.blocks).forEach((block, b) => {
      const blockPath = [...path, 'blocks', b];
      blocks.push(blockPath);
      list(block?.series).forEach((series, s) => {
        list(series?.exercises).forEach((exercise, e) => {
          exercises.push({ exercise, path: [...blockPath, 'series', s, 'exercises', e] });
        });
      });
    });
  }
  return { workouts, blocks, exercises };
}

const isExtension = (key) => /^(x_|app_|[a-z]+_[a-z]+_)/.test(key) && key !== 'x_extensions';

/** Writer rules of the guide that a schema can't express. */
function guideAdvice(data) {
  const errors = [];
  const warnings = [];
  const listed = new Set();
  list(data.x_exercises).forEach((entry, i) => {
    if (typeof entry?.id !== 'string') return;
    if (listed.has(entry.id)) errors.push({ path: ['x_exercises', i], text: `x_exercises lists "${entry.id}" twice` });
    listed.add(entry.id);
  });

  const used = new Map();
  const leftOut = (value, key, path) => {
    if (value?.[key] !== undefined) {
      warnings.push({ path: [...path, key], text: `"${key}" does not belong in a plan file (see Privacy in SPEC.md)` });
    }
  };
  const note = (value, path) => {
    if (!isMap(value)) return;
    for (const key of Object.keys(value).filter(isExtension)) {
      if (!used.has(key)) used.set(key, [...path, key]);
    }
  };

  note(data, []);
  const { exercises, workouts } = walk(data);
  for (const { workout, path } of workouts) {
    note(workout, path);
    leftOut(workout, 'date', path);
    leftOut(workout?.metadata, 'author', [...path, 'metadata']);
  }
  leftOut(data.metadata, 'author', ['metadata']);

  const unlisted = new Set();
  for (const { exercise, path } of exercises) {
    const id = exercise?.exercise_id;
    if (typeof id === 'string' && !listed.has(id) && !unlisted.has(id)) {
      unlisted.add(id);
      warnings.push({ path, text: `"${id}" is not listed in x_exercises` });
    }
    list(exercise?.sets).forEach((set, i) => {
      const setPath = [...path, 'sets', i];
      note(set, setPath);
      leftOut(set, 'load', setPath);
      for (const target of ['reps', 'duration', 'distance']) {
        if (['value', 'min', 'max'].some((key) => set?.[target]?.[key] < 0)) {
          errors.push({ path: [...setPath, target], text: `${target} must not be negative` });
        }
      }
    });
  }

  const declared = new Set(list(data.x_extensions));
  for (const [name, path] of used) {
    if (!declared.has(name)) warnings.push({ path, text: `"${name}" is used but not listed in x_extensions` });
  }
  for (const name of declared) {
    if (!used.has(name)) warnings.push({ path: ['x_extensions'], text: `"${name}" is listed in x_extensions but not used` });
  }
  return { errors: errors.slice(0, MAX_REPORTED), warnings: warnings.slice(0, MAX_REPORTED) };
}

/** Checks the text of a file. It is fine to use when `errors` is empty. */
export function check(text) {
  const parsed = parse(text);
  if (parsed.errors) return { errors: parsed.errors, warnings: [] };
  const { data } = parsed;
  const locate = (message, path, code) => {
    const { line, col } = position(parsed, path);
    return problem(message, line, col, code);
  };

  if (!isMap(data)) return { errors: [locate('The file must be a map of keys and values.', [])], warnings: [] };
  if (data.type !== 'program' && data.type !== 'workout') {
    return { errors: [locate('type must be "program" or "workout".', ['type'])], warnings: [] };
  }

  const rules = text.length > BIG ? quick : thorough;
  const errors = officialSchema(rules.program, data).map((p) => locate(`OpenSet schema: ${p.text}`, p.path));
  rules.extensions(data);
  errors.push(...schemaProblems(rules.extensions.errors ?? [], (path) => path)
    .map((p) => locate(`Guide schema: ${p.text}`, p.path)));
  const advice = guideAdvice(data);
  errors.push(...advice.errors.map((p) => locate(p.text, p.path)));
  const warnings = advice.warnings.map((p) => locate(p.text, p.path, 'guide'));

  // The validator numbers blocks across all workouts, so its paths are mapped back to the file.
  const { blocks } = walk(data);
  const real = (path) => {
    const parts = [...path.matchAll(/[^.[\]]+/g)].map(([part]) => (/^\d+$/.test(part) ? Number(part) : part));
    return parts[0] === 'blocks' && blocks[parts[1]] ? [...blocks[parts[1]], ...parts.slice(2)] : parts;
  };
  try {
    const result = validate(data);
    errors.push(...result.errors.slice(0, MAX_REPORTED).map((e) => locate(`${e.code}: ${e.message}`, real(e.path), e.code)));
    warnings.push(...result.warnings.slice(0, MAX_REPORTED).map((w) => locate(w.message, real(w.path), w.code)));
  } catch (error) {
    // It expects the right shapes. The schema errors above already say what is wrong.
    if (errors.length === 0) errors.push(problem(`The OpenSet validator failed: ${error.message}`));
  }
  return { errors, warnings, data };
}

/** Reads a file and checks it. */
export function checkFile(path) {
  const refuse = (message) => ({ errors: [problem(message)], warnings: [] });
  let text;
  try {
    const info = statSync(path);
    if (!info.isFile()) return refuse('Not a file.');
    if (info.size > MAX_BYTES) return refuse(`The file is larger than ${MAX_BYTES} bytes.`);
    text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
  } catch (error) {
    return refuse(error instanceof TypeError ? 'The file is not UTF-8.' : error.message);
  }
  return check(text);
}

export const format = (file, level, p) =>
  `${file}${p.line ? `:${p.line}:${p.column}` : ''}: ${level}: ${p.message}`;
