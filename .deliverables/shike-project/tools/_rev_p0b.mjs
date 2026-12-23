import fs from 'node:fs';

const FILE = 'web/js/app.js';
let src = fs.readFileSync(FILE, 'utf8');

function rep(from, to, label) {
  const i = src.indexOf(from);
  if (i < 0) throw new Error('anchor not found: ' + label);
  if (src.indexOf(from, i + 1) >= 0) throw new Error('anchor not unique: ' + label);
  src = src.slice(0, i) + to + src.slice(i + from.length);
  console.log('patched', label);
}

// 全处理完：卡片放在最上面；每一条已处理的仍列在下面（可撤销）
rep(
  `    return (
      head +
      filters +
      '<p class="micro mt-12">这些都不用你填字，只点一下。</p>' +
      cards +`,
  `    const doneCall =
      t.unknown === 0
        ? \`<div class="card mt-12 tight-pad" data-done="1">
             <p class="body">这一讲的待确认都处理完了。</p>
             <p class="micro mt-4">\${due().length ? '接下来：把今天到期的 ' + due().length + ' 张卡过一遍。' : '去时间轴看看还有什么没听的。'}</p>
             <div class="row gap-8 mt-10">
               <button class="btn ghost-sm" data-act="go" data-go="review">去复习</button>
               <button class="btn ghost-sm" data-act="go" data-go="timeline">去时间轴</button>
             </div>
           </div>\`
        : '';

    return (
      head +
      doneCall +
      filters +
      '<p class="micro mt-12">这些都不用你填字，只点一下。</p>' +
      cards +`,
  'check-donecall',
);

// 具体筛选为空时的那一句：只说这一格为空，不再冒充「全处理完」
rep(
  `      (items.length
        ? ''
        : t.unknown === 0
          ? \`<div class="card dashed mt-16">
               <p class="body">这一讲的待确认都处理完了。</p>
               <p class="micro mt-4">\${due().length ? '接下来：把今天到期的 ' + due().length + ' 张卡过一遍。' : '去时间轴看看还有什么没听的。'}</p>
               <div class="row gap-8 mt-10">
                 <button class="btn ghost-sm" data-act="go" data-go="review">去复习</button>
                 <button class="btn ghost-sm" data-act="go" data-go="timeline">去时间轴</button>
               </div>
             </div>\`
          : '<div class="card dashed mt-16"><p class="body">这一类没有待确认项。</p><p class="micro mt-4">换一个筛选，或者点「看全部」。</p><button class="btn ghost-sm mt-10" data-act="filter" data-k="all">看全部</button></div>') +`,
  `      (items.length
        ? ''
        : '<div class="card dashed mt-16"><p class="body">这一类没有待确认项。</p><p class="micro mt-4">换一个筛选，或者点「看全部」。</p><button class="btn ghost-sm mt-10" data-act="filter" data-k="all">看全部</button></div>') +`,
  'check-empty-simple',
);

fs.writeFileSync(FILE, src);
console.log('done');
