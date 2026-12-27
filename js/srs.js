/*
 * 记忆算法（类墨墨背单词 / SM-2 的简化变体）
 * ------------------------------------------------------------
 * 卡片状态：
 *   - 无记录                    → 新卡
 *   - st = 'learn'              → 新卡第一次没答对（忘记 / 模糊）后的当天巩固状态
 *   - st = 'review'             → 已过关，按天安排复习
 *   - st = 'relearn'            → 复习卡没答对（忘记 / 模糊）后的当天巩固状态
 *   - need                      → 当天还需再答对（选“认识”）的次数：忘记 3 次 / 模糊 2 次
 *
 * 评分：0 忘记 / 1 模糊 / 2 认识
 *   - 忘记：当天还需再答对 3 次（且这 3 次都必须选“认识”才算当天过关）；再出现时机随机
 *   - 模糊：当天还需再答对 2 次（且这 2 次都必须选“认识”才算当天过关）；再出现时机随机
 *   - 认识：如果还有欠账，need −1 并继续在当天随机时刻出现；还清欠账 → 当天过关（毕业 / 进入复习）
 *   - 在巩固过程中再次选 忘记 / 模糊，会把欠账重置为 3 / 2 次
 * 当天过关后的间隔：
 *   - 新卡：1 天后复习
 *   - 复习卡忘记：间隔缩为原来的 1/4（至少 1 天），lapses +1；ease −0.2
 *   - 复习卡模糊：间隔 ×1.2（至少 1 天）；ease −0.15
 *   - 复习卡认识：间隔 ×ease（至少 +1 天）；ease +0.05（初始 2.4，范围 1.3–3.0）
 *
 * “不定什么时候再出现”：
 *   - 数据层：due 设为当天稍后的随机时刻（5–35 分钟后，最晚当天结束），界面不显示具体分钟；
 *     只要 due 落在今天，首页“待复习”和下一次进入学习都会包含它。
 *   - 队列层：app.js 会把还需要巩固的卡片随机插到本次队列靠后的位置（至少隔 1 张）。
 */
(function (global) {
  'use strict';

  var MIN = 60 * 1000;
  var DAY = 24 * 60 * MIN;
  var AGAIN = 0, HARD = 1, GOOD = 2;
  var NEED_AGAIN = 3, NEED_HARD = 2;

  function startOfDay(ts) {
    var d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function endOfDay(ts) {
    var d = new Date(ts);
    d.setHours(23, 59, 59, 999);
    return d.getTime();
  }

  function addDays(dayStart, n) {
    var d = new Date(dayStart);
    d.setDate(d.getDate() + n);
    return d.getTime();
  }

  function dateKey(ts) {
    var d = new Date(ts);
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  /** 当天稍后的随机时刻（5–35 分钟后，最晚到当天 23:59:59） */
  function laterToday(now) {
    var mins = 5 + Math.floor(Math.random() * 31);
    return Math.min(endOfDay(now), now + mins * MIN);
  }

  /**
   * 计算评分后的新进度记录，不修改原对象。
   * @param {object|null} p 旧进度记录（新卡传 null）
   * @param {number} rating 0 忘记 / 1 模糊 / 2 认识
   * @param {number} now 时间戳
   */
  function nextProgress(p, rating, now) {
    var day0 = startOfDay(now);
    var q;

    if (!p) {
      if (rating === AGAIN) {
        return { st: 'learn', due: laterToday(now), ivl: 0, ease: 2.0, reps: 0, lapses: 0, need: NEED_AGAIN, first: now, last: now };
      }
      if (rating === HARD) {
        return { st: 'learn', due: laterToday(now), ivl: 0, ease: 2.2, reps: 0, lapses: 0, need: NEED_HARD, first: now, last: now };
      }
      return { st: 'review', due: addDays(day0, 1), ivl: 1, ease: 2.4, reps: 1, lapses: 0, need: 0, first: now, last: now };
    }

    q = {};
    for (var k in p) { if (Object.prototype.hasOwnProperty.call(p, k)) q[k] = p[k]; }
    q.last = now;
    q.need = Math.max(0, q.need || 0);
    q.ease = clamp(q.ease || 2.4, 1.3, 3.0);

    if (q.st === 'learn' || q.st === 'relearn') {
      if (rating === GOOD) {
        if (q.need > 0) q.need -= 1;
        if (q.need <= 0) {
          // 当天过关：进入（或回到）按天复习
          q.need = 0;
          q.st = 'review';
          q.ivl = Math.max(1, q.ivl || 1);
          q.reps = (q.reps || 0) + 1;
          q.due = addDays(day0, q.ivl);
        } else {
          // 还没还清欠账：当天稍后随机时刻再出现
          q.due = laterToday(now);
        }
      } else if (rating === AGAIN) {
        q.need = NEED_AGAIN;
        q.due = laterToday(now);
        q.ease = clamp(q.ease - 0.15, 1.3, 3.0);
      } else { // HARD
        q.need = NEED_HARD;
        q.due = laterToday(now);
        q.ease = clamp(q.ease - 0.05, 1.3, 3.0);
      }
      return q;
    }

    // st === 'review'
    var ivl = Math.max(1, q.ivl || 1);
    var ease = clamp(q.ease || 2.4, 1.3, 3.0);
    q.need = 0;

    if (rating === AGAIN) {
      q.st = 'relearn';
      q.need = NEED_AGAIN;
      q.due = laterToday(now);
      q.ivl = Math.max(1, Math.round(ivl * 0.25));
      q.ease = clamp(ease - 0.2, 1.3, 3.0);
      q.lapses = (q.lapses || 0) + 1;
    } else if (rating === HARD) {
      q.st = 'relearn';
      q.need = NEED_HARD;
      q.due = laterToday(now);
      q.ivl = Math.max(1, Math.round(ivl * 1.2));
      q.ease = clamp(ease - 0.15, 1.3, 3.0);
    } else {
      q.ivl = Math.max(ivl + 1, Math.round(ivl * ease));
      q.ease = clamp(ease + 0.05, 1.3, 3.0);
      q.reps = (q.reps || 0) + 1;
      q.due = addDays(day0, q.ivl);
    }
    return q;
  }

  /** 评分按钮上的下次间隔预览文案（巩固阶段不显示具体时间） */
  function previewLabel(p, rating, now) {
    var n = nextProgress(p, rating, now);
    if (n.st === 'review') {
      var days = Math.round((startOfDay(n.due) - startOfDay(now)) / DAY);
      return days + ' 天后';
    }
    if (n.need > 0) {
      // 认识且原本还有欠账 → 这是还账的一次
      if (rating === GOOD && p && (p.need || 0) > 0) return '还差 ' + n.need + ' 次';
      return '再出现 ' + n.need + ' 次';
    }
    return '稍后';
  }

  /** 是否属于「今天该复习」（今天结束前到期） */
  function isDueToday(p, now) {
    return !!p && p.due <= endOfDay(now);
  }

  /** 记忆保持率估算：间隔越长、距上次复习越久，保持率越低（仅用于统计展示） */
  function retention(p, now) {
    if (!p || p.st !== 'review') return 0;
    var ivl = Math.max(1, p.ivl || 1);
    var elapsed = Math.max(0, (now - (p.last || p.first || now)) / DAY);
    return clamp(Math.exp(-elapsed / (ivl * 1.5)), 0, 1);
  }

  global.SRS = {
    MIN: MIN,
    DAY: DAY,
    AGAIN: AGAIN,
    HARD: HARD,
    GOOD: GOOD,
    NEED_AGAIN: NEED_AGAIN,
    NEED_HARD: NEED_HARD,
    LABELS: ['忘记', '模糊', '认识'],
    startOfDay: startOfDay,
    endOfDay: endOfDay,
    addDays: addDays,
    dateKey: dateKey,
    laterToday: laterToday,
    nextProgress: nextProgress,
    previewLabel: previewLabel,
    isDueToday: isDueToday,
    retention: retention
  };
})(window);
