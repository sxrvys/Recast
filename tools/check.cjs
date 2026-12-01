const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const device = path.join(root, 'Next', 'dist', 'Recast Next');
const tests = path.join(root, 'Next', 'tests');
execFileSync('python3', ['Next/build.py'], { cwd: root, stdio: 'inherit' });
for (const name of fs.readdirSync(tests).filter(name => name.endsWith('.js')).sort()) {
  execFileSync(process.execPath, [path.join(tests, name), device], { cwd: root, stdio: 'inherit' });
}
