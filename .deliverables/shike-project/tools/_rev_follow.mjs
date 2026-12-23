import fs from 'node:fs';
const f = 'web/js/app.js';
let s = fs.readFileSync(f, 'utf8');
const from = "return `<div class=\"row wrap gap-6 mt-8\" data-follow=\"1\"><span class=\"micro\">接着问</span>${chips}</div>`;";
const to = "return `<div class=\"mt-8\" data-follow=\"1\"><p class=\"micro\">接着问</p><div class=\"row wrap gap-6 mt-6\">${chips}</div></div>`;";
if (s.split(from).length - 1 !== 1) { console.log('anchor count', s.split(from).length - 1); process.exit(1); }
fs.writeFileSync(f, s.replace(from, to));
console.log('follow row fixed');
