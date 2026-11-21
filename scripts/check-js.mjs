import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
const cwd = process.cwd();
const files = readdirSync(cwd).filter(f=>f.endsWith('.js'));
for (const f of files) {
 const res = spawnSync(process.execPath, ['--check', resolve(cwd,f)], {stdio:'inherit',cwd});
 if (res.error || res.status !== 0) { console.error(`Syntax FAIL: ${f}`); process.exit(1); }
}
console.log(`PASS: syntax ${files.length} JS files`);
