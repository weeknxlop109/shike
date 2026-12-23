import fs from 'node:fs';

// 1) 脚注字号 12.5（和 micro 同一档）
let c = fs.readFileSync('web/css/shike.css', 'utf8');
const a = '.footnote { font-size: 11.5px;';
if (c.split(a).length - 1 !== 1) { console.log('footnote miss'); process.exit(1); }
c = c.replace(a, '.footnote { font-size: 12.5px;');
fs.writeFileSync('web/css/shike.css', c);

// 2) 搜索索引补页号：搜「第 3 页 / 板书」也能找到那一段
let s = fs.readFileSync('web/js/app.js', 'utf8');
const from = `    state.segments.forEach((s, i) =>
      out.push({
        id: 'seg:' + i,
        kind: '转写',
        text: s.text,
        meta: SK.mmss(s.startMs) + '–' + SK.mmss(s.endMs) + ' · 置信 ' + SK.pct(s.conf),
        go: 'timeline',
      }),
    );`;
const to = `    state.segments.forEach((s, i) => {
      const a = state.anchors.filter((x) => x.tMs <= s.startMs).pop();
      out.push({
        id: 'seg:' + i,
        kind: '转写',
        text: s.text,
        meta: SK.mmss(s.startMs) + '–' + SK.mmss(s.endMs) + (a && a.page ? ' · 板书 第 ' + a.page + ' 页' : '') + ' · 置信 ' + SK.pct(s.conf),
        go: 'timeline',
      });
    });`;
if (s.split(from).length - 1 !== 1) { console.log('searchIndex miss'); process.exit(1); }
s = s.replace(from, to);
fs.writeFileSync('web/js/app.js', s);

// 3) 自检：用「罗尔」验高亮；字号量 meta
let t = fs.readFileSync('tools/web_check.mjs', 'utf8');
t = t.split("i.value='板书'; i.dispatchEvent(new Event('input',{bubbles:true}))").join("i.value='罗尔'; i.dispatchEvent(new Event('input',{bubbles:true}))");
t = t.split("const fs1 = await evalJS(`parseFloat(getComputedStyle(document.querySelector('#s-timeline .micro')).fontSize)`);").join(
  "const fs1 = await evalJS(`parseFloat(getComputedStyle(document.querySelector('#s-timeline .rail .meta')).fontSize)`);",
);
// 搜索「板书」也真的能命中（索引里有页号）
if (!t.includes('搜「板书」能找到那一段')) {
  t = t.replace(
    "  await click('[data-act=ovlClose]');\n\n  // ---- 16.",
    `  await evalJS(\`(function(){var i=document.getElementById('qInput'); i.value='板书'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()\`);
  await sleep(250);
  check('搜「板书」能找到那一段（索引里有页号）', /板书/.test(await text('#qResults')));
  check('搜「板书」时按相关度看', /按相关度/.test(await text('#qResults')));
  await click('[data-act=ovlClose]');

  // ---- 16.`,
  );
}
fs.writeFileSync('tools/web_check.mjs', t);
console.log('patched search + fonts');
