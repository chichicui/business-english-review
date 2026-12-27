/*
 * 记忆算法（类墨墨背单词 / SM-2 的简化变体）
 * ------------------------------------------------------------
 * 卡片状态：
 *   - 无记录                    → 新卡
 *   - st = 'learn'              → 新卡首次评分忘记 / 模糊后的短时学习步（当天再次出现）
 *   - st = 'review'             → 已毕业，按天安排复习
 *   - st = 'relearn'            → 复习时忘记后的重学步（当天再次出现）
 *
 * 评分：0 忘记 / 1 模糊 / 2 认识
 *   - 忘记：回到当天短时队列；难度 ease 下调；复习卡 lapses+1、间隔缩到原来的 1/4
 *   - 模糊：缩短增长（间隔 ×1.2）；难度小幅下调
 *   - 认识：间隔 × ease 增长（至少 +1 天）；难度小幅上调（上限 3.0）
 * 新卡 / 学习卡：
 *   - 忘记 → 5 分钟后；模糊 → 10 分钟后；认识 → 毕业为 1 天后复习
 * 复习卡：
 *   - 忘记 → 10 分钟后重学，重学阶段认识后按缩短后的间隔复习
 */
(function (global) {
  'use strict';

  var MIN = 60 * 1000;
  var DAY = 24 * 60 * MIN;
  var AGAIN = 0, HARD = 1, GOOD = 2;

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
        return { st: 'learn', due: now + 5 * MIN, ivl: 0, ease: 2.0, reps: 0, lapses: 0, first: now, last: now };
      }
      if (rating === HARD) {
        return { st: 'learn', due: now + 10 * MIN, ivl: 0, ease: 2.2, reps: 0, lapses: 0, first: now, last: now };
      }
      return { st: 'review', due: addDays(day0, 1), ivl: 1, ease: 2.4, reps: 1, lapses: 0, first: now, last: now };
    }

    q = {};
    for (var k in p) { if (Object.prototype.hasOwnProperty.call(p, k)) q[k] = p[k]; }
    q.last = now;

    if (q.st === 'learn') {
      if (rating === AGAIN) {
        q.due = now + 5 * MIN;
        q.ease = clamp((q.ease || 2.2) - 0.15, 1.3, 3.0);
      } else if (rating === HARD) {
        q.due = now + 10 * MIN;
        q.ease = clamp((q.ease || 2.2) - 0.05, 1.3, 3.0);
      } else {
        q.st = 'review';
        q.ivl = 1;
        q.ease = clamp(q.ease || 2.4, 1.3, 3.0);
        q.reps = (q.reps || 0) + 1;
        q.due = addDays(day0, 1);
      }
      return q;
    }

    if (q.st === 'relearn') {
      if (rating === AGAIN) {
        q.due = now + 5 * MIN;
        q.ease = clamp((q.ease || 2.4) - 0.15, 1.3, 3.0);
      } else if (rating === HARD) {
        q.due = now + 10 * MIN;
      } else {
        q.st = 'review';
        q.ivl = Math.max(1, q.ivl || 1);
        q.reps = (q.reps || 0) + 1;
        q.due = addDays(day0, q.ivl);
      }
      return q;
    }

    // st === 'review'
    var ivl = Math.max(1, q.ivl || 1);
    var ease = clamp(q.ease || 2.4, 1.3, 3.0);

    if (rating === AGAIN) {
      q.st = 'relearn';
      q.due = now + 10 * MIN;
      q.ivl = Math.max(1, Math.round(ivl * 0.25));
      q.ease = clamp(ease - 0.2, 1.3, 3.0);
      q.lapses = (q.lapses || 0) + 1;
    } else if (rating === HARD) {
      q.ivl = Math.max(1, Math.round(ivl * 1.2));
      q.ease = clamp(ease - 0.15, 1.3, 3.0);
      q.due = addDays(day0, q.ivl);
    } else {
      q.ivl = Math.max(ivl + 1, Math.round(ivl * ease));
      q.ease = clamp(ease + 0.05, 1.3, 3.0);
      q.reps = (q.reps || 0) + 1;
      q.due = addDays(day0, q.ivl);
    }
    return q;
  }

  /** 评分按钮上的下次间隔预览文案 */
  function previewLabel(p, rating, now) {
    var n = nextProgress(p, rating, now);
    if (n.st === 'review') {
      var days = Math.round((startOfDay(n.due) - startOfDay(now)) / DAY);
      return days + ' 天后';
    }
    var mins = Math.max(1, Math.round((n.due - now) / MIN));
    return mins + ' 分钟后';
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
    LABELS: ['忘记', '模糊', '认识'],
    startOfDay: startOfDay,
    endOfDay: endOfDay,
    addDays: addDays,
    dateKey: dateKey,
    nextProgress: nextProgress,
    previewLabel: previewLabel,
    isDueToday: isDueToday,
    retention: retention
  };
})(window);
