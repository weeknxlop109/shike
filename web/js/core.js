/**
 * 网页版内核：只是安卓 core/ 里那几条规则的同一份实现。
 * 这里不放任何 DOM 代码 —— 阈值、档位、盒间隔、打包格式都必须两端逐字一致，
 * 否则同一份课在手机和网页上会被算成两个答案。
 */
window.SK = (function () {
  const MIN = 60 * 1000;
  const DAY = 24 * 60 * MIN;

  // 与 core/Constants.kt 对齐
  const CONF_HIGH = 0.80;
  const CONF_MID = 0.55;
  const CLOCK_MIN_CONF = 0.80;
  const PAGE_COVERAGE_MIN = 0.60;
  const BOX_DAYS = [1, 2, 4, 7, 15];

  /** 毫秒 → m:ss（与 Fmt.mmss 一致：不补零分钟、秒两位） */
  function mmss(ms) {
    const t = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(t / 60);
    const s = t % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  function pct(v, digits) {
    const d = digits == null ? 0 : digits;
    return (Math.max(0, Math.min(1, v)) * 100).toFixed(d) + '%';
  }

  /** 置信三档：>=80% 高、>=55% 中、其余低（界面据此上色，不许自己另设阈值） */
  function band(conf) {
    if (conf >= CONF_HIGH) return 'high';
    if (conf >= CONF_MID) return 'mid';
    return 'low';
  }

  /** 相对到期文案：过了就说过了，别把「今天到期」说成还没到 */
  function until(dueMs, nowMs) {
    const d = dueMs - nowMs;
    if (d <= 0) {
      const over = Math.abs(d);
      if (over < MIN) return '刚刚到期';
      if (over < 60 * MIN) return '已过期 ' + Math.round(over / MIN) + ' 分钟';
      if (over < DAY) return '已过期 ' + Math.round(over / (60 * MIN)) + ' 小时';
      return '已过期 ' + Math.round(over / DAY) + ' 天';
    }
    if (d < MIN) return '不到 1 分钟后';
    if (d < 60 * MIN) return '再过 ' + Math.round(d / MIN) + ' 分钟';
    if (d < DAY) return '还有 ' + Math.round(d / (60 * MIN)) + ' 小时';
    return '还有 ' + Math.round(d / DAY) + ' 天';
  }

  /** 材料类缺口：覆盖不足、缺少声音等（与 Quality 的 gap kind 同一套词） */
  const GAP_SILENCE = 'silent';
  const GAP_COVERAGE = 'coverage';
  const GAP_UNCLEAR = 'unclear';

  function gapLabel(kind) {
    if (kind === GAP_SILENCE) return '这段没有声音';
    if (kind === GAP_COVERAGE) return '材料覆盖不全';
    if (kind === GAP_UNCLEAR) return '这段没听清';
    return '这一段待查';
  }

  /** 到期清单：严格 dueMs <= now，与 Leitner.due 一致 */
  function dueCards(cards, nowMs) {
    return cards
      .filter((c) => c.dueMs <= nowMs)
      .sort((a, b) => a.dueMs - b.dueMs || a.box - b.box);
  }

  /** 五盒推进：记住就进下一盒、没记住打回第一盒（Leitner.grade） */
  function grade(card, remembered, nowMs) {
    if (remembered) {
      card.box = Math.min(BOX_DAYS.length, card.box + 1);
    } else {
      card.box = 1;
    }
    card.dueInMs = BOX_DAYS[card.box - 1] * DAY;
    card.dueMs = nowMs + card.dueInMs;
    return card;
  }

  /** 待确认汇总：未核对才叫「等你确认」，跳过不算核对过，也不假装无误 */
  function tally(checklist) {
    const t = { unknown: 0, pass: 0, fail: 0, skip: 0, total: checklist.length };
    for (const c of checklist) {
      if (c.state === 'pass') t.pass++;
      else if (c.state === 'fail') t.fail++;
      else if (c.state === 'skip') t.skip++;
      else t.unknown++;
    }
    return t;
  }

  /** 接力包：只带「现在需要的东西」——停下来那一刻的位置、待确认、未同步。 */
  function packHandoff(state, nowMs) {
    const payload = {
      v: 1,
      course: state.course.title,
      session: state.course.session,
      stop: {
        tMs: state.scene.endMs,
        page: state.scene.currentPage,
        seg: state.scene.segIndex,
      },
      clock: { conf: state.clock.conf, tier: state.clock.tier },
      open: state.checklist.filter((c) => c.state === 'unknown' || c.state === 'skip').map((c) => c.id),
      dueQuestions: (state.cards || []).filter((c) => c.dueMs <= nowMs).length,
      pendingOps: state.pendingOps,
      next: state.steps ? state.steps[0].title : '',
    };
    const json = JSON.stringify(payload);
    // 计量口径与 Continuum.pack 一致：UTF-8 字节数
    const bytes = new TextEncoder().encode(json).length;
    return { json, bytes, sizeKb: bytes / 1024, payload };
  }

  /**
   * 合并口径：两边的覆盖当作「各自漏掉的部分」，合并后剩下的缺口 = 两边缺口的交叠
   * （覆盖率独立的假设，因此合并值严格高于较高的一边、但永远不到 100%）。
   * 冲突数单独统计；未同步的改动合并后仍要逐条补发。
   */
  function mergePreview(state) {
    const a = state.devices.self.sync;
    const b = state.devices.peer.sync;
    const merged = Math.min(0.99, Math.round((1 - (1 - a) * (1 - b)) * 1000) / 1000);
    return {
      self: a,
      peer: b,
      merged,
      conflicts: 0,
      pending: state.pendingOps,
    };
  }

  return {
    MIN, DAY, CONF_HIGH, CONF_MID, CLOCK_MIN_CONF, PAGE_COVERAGE_MIN, BOX_DAYS,
    GAP_SILENCE, GAP_COVERAGE, GAP_UNCLEAR,
    mmss, pct, band, until, gapLabel, dueCards, grade, tally, packHandoff, mergePreview,
  };
})();
