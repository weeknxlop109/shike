import fs from 'node:fs';
const file = process.argv[2] || 'web/js/app.js';
const pats = process.argv.slice(3);
const needle = pats.length ? pats : ['handoff', 'import', 'devices'];
const L = fs.readFileSync(file, 'utf8').split('\n');
L.forEach((l, i) => {
  if (needle.some((p) => l.includes(p))) console.log(i + 1 + ': ' + l.trim().slice(0, 160));
});
