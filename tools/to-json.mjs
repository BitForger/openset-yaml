#!/usr/bin/env node
// Usage: node to-json.mjs file.workoutplan [output.json]
// Without an output file, the JSON is printed. A file with errors is not converted.
import { writeFileSync } from 'node:fs';
import { checkFile, format } from './lib.mjs';

const [input, output, ...rest] = process.argv.slice(2);
if (!input || rest.length) {
  console.error('Usage: node to-json.mjs file.workoutplan [output.json]');
  process.exit(2);
}

const { errors, data } = checkFile(input);
if (errors.length) {
  for (const error of errors) console.error(format(input, 'error', error));
  process.exit(1);
}
const json = `${JSON.stringify(data, null, 2)}\n`;
if (output) writeFileSync(output, json, { flag: 'wx' });
else process.stdout.write(json);
