import fs from 'node:fs';
const f = 'tools/web_check.mjs';
let s = fs.readFileSync(f, 'utf8');
if (s.includes('AI 服务没连上')) { console.log('already'); process.exit(0); }
const add = `
  // ---- 14. 问这一讲：降级要说出来 + 下一句能接着问 ----
  await evalJS(\`(__shike.state.qa.status = 'down', __shike.openOverlay('ask'), 1)\`);
  const fb = await text('#ovlBody');
  check('AI 断开时明说是「本地材料」，不装成 AI', /AI 服务没连上/.test(fb) && /本地材料/.test(fb));
  check('降级时给「重试连接」，不是死路', /重试连接/.test(fb));
  await evalJS(\`(function(){document.getElementById('askInput').value = '罗尔定理的 ξ 在开区间还是闭区间'; return 1})()\`);
  await click('[data-act=askSend]');
  await sleep(700);
  const asked = await text('#ovlBody');
  check('答完给「接着问」的下一句', /接着问/.test(asked));
  const chipN = await evalJS(\`document.querySelectorAll('[data-follow] [data-act=askSeed]').length\`);
  check('下一句是完整问题（2–3 条）', chipN >= 2 && chipN <= 3);
  await click('[data-follow] [data-act=askSeed]');
  await sleep(700);
  check('点下一句真的又答了一轮', (await evalJS(\`__shike.state.ask.log.length\`)) >= 2);
  await evalJS(\`(__shike.state.qa.status = 'ready', __shike.closeOverlay(), 1)\`);

  // ---- 15. 搜索：高亮 / 相关度 / 浏览入口 ----
  await evalJS(\`__shike.openOverlay('search'); 1\`);
  await evalJS(\`(function(){var i=document.getElementById('qInput'); i.value='板书'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()\`);
  await sleep(250);
  const hl = await evalJS(\`document.querySelectorAll('#qResults mark[data-hl]').length\`);
  check('搜索命中高亮关键词（<mark>）', hl > 0);
  check('结果写明「按相关度」而不是按条目顺序', /按相关度/.test(await text('#qResults')));
  await evalJS(\`(function(){var i=document.getElementById('qInput'); i.value=''; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()\`);
  await sleep(250);
  const browse = await text('#qResults');
  check('空搜索给「按类型 / 按日期看讲次」的浏览入口', /按类型看/.test(browse) && /按日期看讲次/.test(browse));
  await click('[data-act=ovlClose]');

  // ---- 16. 可读性：置信度有字 · 小字不小于 12px · 键盘有焦点 ----
  await nav('timeline');
  const tl = await text('#s-timeline');
  check('没听清的那段有字（低可信/中可信），不只靠颜色', /低可信|中可信/.test(tl));
  const fs1 = await evalJS(\`parseFloat(getComputedStyle(document.querySelector('#s-timeline .micro')).fontSize)\`);
  check('小字不小于 12px', fs1 >= 12);
  const ol = await evalJS(\`(function(){var b=document.querySelector('#tabbar [data-tab=today]'); b.focus(); return getComputedStyle(b).outlineStyle;})()\`);
  check('键盘聚焦有可见焦点框', ol !== 'none');

  // ---- 17. 长讲座：先渲染 8 段，按需再展开 ----
  const firstN = await evalJS(\`(function(){
    var segs = __shike.state.segments; var proto = segs[0]; var arr = [];
    for (var i = 0; i < 30; i++) arr.push(Object.assign({}, proto, {startMs: i*60000, endMs: (i+1)*60000, text: '第 ' + (i+1) + ' 段：' + proto.text.slice(0, 8)}));
    __shike.state.segments = arr; __shike.render();
    return document.querySelectorAll('#s-timeline .rail').length;})()\`);
  check('30 段的讲座先渲染 8 段（不一次摊 30 张卡）', firstN === 8);
  await click('[data-act=railMore]');
  const secondN = await evalJS(\`document.querySelectorAll('#s-timeline .rail').length\`);
  check('「再展开」按需加载下一批', secondN === 16);
  await nav('timeline');

} catch (e) {`;
const marker = '\n} catch (e) {';
const n = s.split(marker).length - 1;
if (n !== 1) { console.log('marker', n); process.exit(1); }
s = s.replace(marker, add);
fs.writeFileSync(f, s);
console.log('checks 14-17 added');
