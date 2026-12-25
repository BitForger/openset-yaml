#!/usr/bin/env node
// Usage: node validate.mjs file.workoutplan [more files]
import { checkFile, format } from './lib.mjs';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: node validate.mjs file.workoutplan [more files]');
  process.exit(2);
}

let failed = false;
for (const file of files) {
  const { errors, warnings } = checkFile(file);
  for (const error of errors) console.log(format(file, 'error', error));
  // The same warning on many sets is shown once, with a count.
  const groups = new Map();
  for (const w of warnings) groups.set(w.message, [...(groups.get(w.message) ?? []), w]);
  for (const [message, found] of groups) {
    const first = found[0];
    const code = first.code && first.code !== 'guide' ? `${first.code}: ` : '';
    const count = found.length > 1 ? ` (${found.length} places, first shown)` : '';
    console.log(format(file, 'warning', { ...first, message: `${code}${message}${count}` }));
  }
  if (errors.length) failed = true;
  console.log(`${file}: ${errors.length ? 'NOT OK' : 'OK'} (${errors.length} errors, ${warnings.length} warnings)`);
}
process.exit(failed ? 1 : 0);
