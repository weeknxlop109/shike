import fs from 'node:fs';

const FILE = 'tools/web_check.mjs';
let src = fs.readFileSync(FILE, 'utf8');

function rep(from, to, label) {
  const i = src.indexOf(from);
  if (i < 0) throw new Error('anchor not found: ' + label);
  if (src.indexOf(from, i + 1) >= 0) throw new Error('anchor not unique: ' + label);
  src = src.slice(0, i) + to + src.slice(i + from.length);
  console.log('patched', label);
}

rep(
  `  const nav = async (tab) => {
    loaded = false;
    await send('Page.navigate', { url: \`\${PAGE}?s=\${Date.now()}&nolive=1#\${tab}\` });
    for (let i = 0; i < 80 && !loaded; i++) await sleep(100);
    await sleep(300);
  };`,
  `  // keep=true：不清本机保存（用来验「刷新不丢」）；默认 reset=1 每次回到演示初态
  const nav = async (tab, keep) => {
    loaded = false;
    await send('Page.navigate', {
      url: \`\${PAGE}?s=\${Date.now()}&nolive=1\${keep ? '' : '&reset=1'}#\${tab}\`,
    });
    for (let i = 0; i < 80 && !loaded; i++) await sleep(100);
    await sleep(300);
  };`,
  'nav-reset',
);

rep(
  `  check('1910×915 桌面：比例没变形、无横向溢出', Math.abs(desk.h / desk.w - 844 / 390) < 0.02 && desk.bleed === false, desk.w + '×' + desk.h);`,
  `  check('1910×915 桌面：比例没变形、无横向溢出', Math.abs(desk.h / desk.w - 844 / 390) < 0.02 && desk.bleed === false, desk.w + '×' + desk.h);

  // ---- 10. 评审 ①：刷新 / 关页 / 换屏都不丢（本机保存） ----
  await nav('today');
  const storeOk = await evalJS(
    \`(function(){try{localStorage.setItem('__probe','1');localStorage.removeItem('__probe');return true}catch(e){return false}})()\`,
  );
  check('这个浏览器允许本机保存（localStorage 可用）', storeOk === true);
  await click('#s-today [data-act=todo]');
  await sleep(250);
  await nav('check', true);
  await click('#s-check [data-act=pass]');
  await sleep(250);
  await nav('today', true);
  const keep = JSON.parse(
    await evalJS(\`JSON.stringify({
      done: Object.keys(window.__shike.state.todoDone).filter(function(k){return window.__shike.state.todoDone[k]}).length,
      pass: window.__shike.state.checklist.filter(function(c){return c.state==='pass'}).length,
      pressed: document.querySelector('#s-today [data-act=todo]').getAttribute('aria-pressed'),
      saved: window.__shike.state.savedAt || 0
    })\`),
  );
  check(
    '刷新 / 换屏回来：待办勾选还在（本机存了一份）',
    keep.done === 1 && keep.pressed === 'true' && keep.saved > 0,
    JSON.stringify(keep),
  );
  check('刷新回来：待确认那条仍是「采纳」，不用重干', keep.pass === 1, JSON.stringify(keep));
  await nav('today', true);
  const again = await evalJS(
    \`Object.keys(window.__shike.state.todoDone).filter(function(k){return window.__shike.state.todoDone[k]}).length\`,
  );
  check('再打开一次也还在（不是只活一次）', again === 1, 'done=' + again);
  await nav('today');
  const wiped = await evalJS(\`Object.keys(window.__shike.state.todoDone).length\`);
  check('?reset=1 能回到演示初态（自检和“重来”都靠它）', wiped === 0, 'done=' + wiped);

  // ---- 11. 评审 ②：第一次用有 30 秒引导，看过就记住 ----
  await nav('mine');
  await click('[data-act=openGuide]');
  await sleep(300);
  const g1 = (await evalJS(\`(document.querySelector('#ovlHead')||{}).innerText || ''\`)).replace(/\\n/g, ' ');
  check('「我的」能打开第一次引导（第 1 / 4 步）', /1 \\/ 4/.test(g1), g1.slice(0, 60));
  await click('[data-act=guideNext]');
  await sleep(120);
  await click('[data-act=guideNext]');
  await sleep(120);
  await click('[data-act=guideNext]');
  await sleep(200);
  const g4 = (await evalJS(\`(document.querySelector('#ovlHead')||{}).innerText || ''\`)).replace(/\\n/g, ' ');
  check('一步步走到第 4 步（今天 / 时间轴 / 待确认 / 复习）', /4 \\/ 4/.test(g4), g4.slice(0, 60));
  await click('[data-act=guideNext]');
  await sleep(300);
  check(
    '走完自动收起，并记住「看过了」',
    (await evalJS(\`window.__shike.state.seenGuide\`)) === true &&
      (await evalJS(\`!document.querySelector('#ovl').classList.contains('on')\`)) === true,
  );
  await nav('today', true);
  const noGuide = await evalJS(\`window.__shike.state.seenGuide === true && !document.querySelector('#ovl').classList.contains('on')\`);
  check('下次打开不再拦住（只有第一次讲）', noGuide === true);

  // ---- 12. 空状态：做完了要告诉人去哪，不是摊一张空表 ----
  await nav('today');
  await evalJS(
    \`(function(){for(;;){var b=document.querySelector('#s-today [data-act=todo][aria-pressed=false]');if(!b)break;b.click();}return 1})()\`,
  );
  await sleep(300);
  const todayDone = await text('#s-today');
  check('今天全做完 → 空状态给出下一步（复习 / 回看）', /今天的都做完了/.test(todayDone) && /去复习|回看时间轴/.test(todayDone));
  await nav('check', true);
  await evalJS(
    \`(function(){for(;;){var b=document.querySelector('#s-check [data-act=pass]');if(!b)break;b.click();}return 1})()\`,
  );
  await sleep(350);
  const checkDone = await text('#s-check');
  check('待确认全处理完 → 空状态，不再让人对着筛选发呆', /都处理完了/.test(checkDone) && /去复习/.test(checkDone));
  check(
    '全处理完 → 底栏「待确认」角标消失',
    (await evalJS(\`!document.querySelector('#tabbar [data-tab=check] .badge')\`)) === true,
  );
  await evalJS(\`window.__shike.openOverlay('settings'); 1\`);
  check('设置里写明本机保存开着（刷新不丢）', /刷新不丢：开/.test(await text('#ovlBody')));
  await click('[data-act=ovlClose]');`,
  'tests-p0',
);

fs.writeFileSync(FILE, src);
console.log('done');
