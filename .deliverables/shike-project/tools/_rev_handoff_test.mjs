import fs from 'node:fs';
const f = 'tools/web_check.mjs';
let s = fs.readFileSync(f, 'utf8');
if (s.includes('接力链接自带')) { console.log('already'); process.exit(0); }
const add = `
  // ---- 13. 接力：链接可解码；先预检；点了「接上」才挪位置 ----
  await nav('mine');
  const link = await evalJS(\`__shike.handoffLink()\`);
  check('接力链接自带 #handoff=', typeof link === 'string' && link.includes('#handoff='));
  const at = await evalJS(\`({t: __shike.state.scene.endMs, p: __shike.state.scene.currentPage})\`);
  // 先把位置挪走，再用旧链接接回来：证明位置确实是从链接里读的
  await evalJS(\`(__shike.state.scene.endMs = 300000, __shike.state.scene.currentPage = 1, __shike.render(), 1)\`);
  await click('[data-act=import]');
  await click('[data-act=handoffMode][data-k=import]');
  await evalJS(\`(function(){document.getElementById('handoffIn').value = \${JSON.stringify(link)}; return 1})()\`);
  await click('[data-act=handoffRead]');
  const prev = await text('#ovlBody');
  check('读一下 → 先给预检（停在哪儿、是不是同一讲）', /停在/.test(prev) && /和这一讲是同一讲/.test(prev));
  check('读一下 → 位置还没动（要你点「接上」）', (await evalJS(\`__shike.state.scene.endMs\`)) === 300000);
  await click('[data-act=handoffApply]');
  const after = await evalJS(\`({t: __shike.state.scene.endMs, p: __shike.state.scene.currentPage, ovl: __shike.state.overlay})\`);
  check('接上 → 回到链接里写的位置', after.t === at.t && after.p === at.p);
  check('接上 → 覆盖层关掉，人还在页面上', after.ovl === null);
  const bad = await evalJS(\`__shike.decodeHandoff('hello')\`);
  check('贴错东西 → 说清错在哪，不装接上了', bad.ok === false && /解不开|不是/.test(bad.why));
  const other = await evalJS(\`__shike.decodeHandoff(JSON.stringify({v:1, course:'别的讲', stop:{tMs:1000, page:2}}))\`);
  check('不同讲的接力 → 认出来并拒绝（不挪位置）', other.ok === true && other.sameCourse === false);

} catch (e) {`;
const marker = '\n} catch (e) {';
const n = s.split(marker).length - 1;
if (n !== 1) { console.log('marker count', n); process.exit(1); }
s = s.replace(marker, add);
fs.writeFileSync(f, s);
console.log('check block added');
