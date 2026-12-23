import fs from 'node:fs';
const f = 'tools/web_check.mjs';
let s = fs.readFileSync(f, 'utf8');
const from = `  const ol = await evalJS(\`(function(){var b=document.querySelector('#tabbar [data-tab=today]'); b.focus(); return getComputedStyle(b).outlineStyle;})()\`);
  check('键盘聚焦有可见焦点框', ol !== 'none');`;
const to = `  // 真的用 Tab 走一步：焦点框只在键盘操作时出现，所以这里发键盘事件而不是 .focus()
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const ol = await evalJS(\`(function(){var e=document.activeElement; return e && e !== document.body ? getComputedStyle(e).outlineStyle : 'no-focus';})()\`);
  check('键盘 Tab 走到哪，哪就有焦点框', ol !== 'none' && ol !== 'no-focus');`;
if (s.split(from).length - 1 !== 1) { console.log('miss', s.split(from).length - 1); process.exit(1); }
s = s.replace(from, to);
fs.writeFileSync(f, s);
console.log('focus test via Tab');
