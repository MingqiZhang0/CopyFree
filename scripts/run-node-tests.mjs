import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
const cwd = process.cwd();
const tests = readdirSync(resolve(cwd,'tests')).filter(f=>f.endsWith('.test.cjs')).sort();
for (const file of tests) {
  console.log(`\n=== tests/${file} ===`);
  const run = spawnSync(process.execPath, [resolve(cwd,'tests',file)], {stdio:'inherit',cwd});
  if (run.error) { console.error(run.error); process.exit(1); }
  if (run.status !== 0) process.exit(run.status || 1);
}
console.log(`\nPASS: ${tests.length} Node test files`);
