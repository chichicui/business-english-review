/* 商英记忆 · 应用主逻辑（无框架、无构建，可直接静态部署） */
(function () {
  'use strict';

  // ------------------------------------------------------------------ 数据与常量
  var DATA = window.REVIEW_DATA || { sections: [], decks: [], cards: [], title: '商务英语期末复习' };
  var CARDS = DATA.cards || [];
  var SECTIONS = DATA.sections || [];
  var DECKS = DATA.decks || [];
  var STORE_KEY = 'ber.state.v1';
  var DEFAULT_SETTINGS = { dailyNew: 20, scope: 'all', theme: 'auto' };
  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  var cardById = {}, deckById = {}, sectionById = {}, deckCards = {}, deckCount = {}, sectionCount = {};
  CARDS.forEach(function (c) {
    cardById[c.id] = c;
    if (!deckCards[c.deck]) deckCards[c.deck] = [];
    deckCards[c.deck].push(c);
  });
  DECKS.forEach(function (d) {
    deckById[d.id] = d;
    deckCount[d.id] = (deckCards[d.id] || []).length;
  });
  SECTIONS.forEach(function (s) {
    sectionById[s.id] = s;
    sectionCount[s.id] = DECKS.reduce(function (n, d) { return d.section === s.id ? n + deckCount[d.id] : n; }, 0);
  });

  // ------------------------------------------------------------------ 工具函数
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clampInt(v, lo, hi, dflt) {
    v = parseInt(v, 10);
    if (!isFinite(v)) return dflt;
    return Math.max(lo, Math.min(hi, v));
  }
  /** 每日新卡：0 表示不限；其余为 1–100000 的整数 */
  function normalizeDailyNew(v) {
    var n = parseInt(v, 10);
    if (!isFinite(n)) return 20;
    if (n <= 0) return 0;
    return Math.min(100000, n);
  }
  function formatDateTime(ts) {
    if (!ts) return '—';
    var d = new Date(ts), nowY = new Date().getFullYear();
    var s = (d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (d.getFullYear() !== nowY) s = d.getFullYear() + '-' + s;
    return s;
  }
  function formatDateCN(ts) {
    var d = new Date(ts);
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }
  function formatDuration(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return sec + ' 秒';
    if (sec < 3600) return Math.floor(sec / 60) + ' 分 ' + (sec % 60) + ' 秒';
    return Math.floor(sec / 3600) + ' 小时 ' + Math.floor((sec % 3600) / 60) + ' 分';
  }

  // ------------------------------------------------------------------ 状态管理
  function freshState(now) {
    return {
      v: 1,
      updatedAt: now || Date.now(),
      createdAt: now || Date.now(),
      settings: Object.assign({}, DEFAULT_SETTINGS),
      progress: {},
      daily: {},
      checkin: {}
    };
  }

  function normalizeState(raw) {
    var now = Date.now();
    if (!raw || typeof raw !== 'object') return freshState(now);
    var s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    var settings = {
      dailyNew: normalizeDailyNew(s.dailyNew),
      scope: (typeof s.scope === 'string' && (s.scope === 'all' || deckById[s.scope] || sectionById[s.scope])) ? s.scope : 'all',
      theme: (s.theme === 'light' || s.theme === 'dark') ? s.theme : 'auto'
    };
    var progress = {};
    var rawP = raw.progress && typeof raw.progress === 'object' ? raw.progress : {};
    Object.keys(rawP).forEach(function (id) {
      if (!cardById[id]) return; // 忽略已经不存在的卡片
      var p = rawP[id];
      if (!p || typeof p !== 'object') return;
      var st = (p.st === 'learn' || p.st === 'relearn' || p.st === 'review') ? p.st : 'review';
      var ivl = Number(p.ivl); if (!isFinite(ivl) || ivl < 0) ivl = 0;
      var ease = Number(p.ease); if (!isFinite(ease)) ease = 2.4;
      ease = Math.max(1.3, Math.min(3.0, ease));
      var due = Number(p.due); if (!isFinite(due) || due <= 0) due = now;
      var first = Number(p.first) || now;
      var last = Number(p.last) || first;
      progress[id] = {
        st: st,
        due: due,
        ivl: Math.round(ivl * 100) / 100,
        ease: ease,
        reps: Math.max(0, parseInt(p.reps, 10) || 0),
        lapses: Math.max(0, parseInt(p.lapses, 10) || 0),
        need: Math.max(0, parseInt(p.need, 10) || 0),
        first: first,
        last: last
      };
    });
    var daily = {};
    var rawD = raw.daily && typeof raw.daily === 'object' ? raw.daily : {};
    Object.keys(rawD).forEach(function (k) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
      var d = rawD[k] || {};
      daily[k] = {
        r: Math.max(0, Number(d.r) || 0),
        n: Math.max(0, Number(d.n) || 0),
        ok: Math.max(0, Number(d.ok) || 0),
        hard: Math.max(0, Number(d.hard) || 0),
        again: Math.max(0, Number(d.again) || 0),
        sec: Math.max(0, Number(d.sec) || 0),
        extraNew: Math.max(0, Number(d.extraNew) || 0),
        e: Math.max(0, Number(d.e) || 0)
      };
    });
    var checkin = {};
    var rawC = raw.checkin && typeof raw.checkin === 'object' ? raw.checkin : {};
    Object.keys(rawC).forEach(function (k) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && rawC[k]) checkin[k] = Number(rawC[k]) || now;
    });
    var updatedAt = Number(raw.updatedAt) || now;
    return { v: 1, updatedAt: updatedAt, createdAt: Number(raw.createdAt) || updatedAt, settings: settings, progress: progress, daily: daily, checkin: checkin };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return freshState(Date.now());
      return normalizeState(JSON.parse(raw));
    } catch (e) {
      return freshState(Date.now());
    }
  }

  var state = loadState();
  var syncBusy = '';
  var tokenDraft = '';
  var currentTab = 'home';
  var libraryDeckId = null;
  var session = null;

  function saveState(touch) {
    if (touch !== false) state.updatedAt = Date.now();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      toast('保存失败：浏览器存储不可用或已满', 'error');
      return false;
    }
  }

  function ensureDay(now) {
    var k = SRS.dateKey(now);
    if (!state.daily[k]) state.daily[k] = { r: 0, n: 0, ok: 0, hard: 0, again: 0, sec: 0, extraNew: 0, e: 0 };
    return state.daily[k];
  }

  // ------------------------------------------------------------------ 计划 / 统计计算
  function cardInScope(card, scope) {
    if (!scope || scope === 'all') return true;
    if (scope === card.deck) return true;
    var d = deckById[card.deck];
    return !!d && d.section === scope;
  }
  function scopeCards(scope) {
    return CARDS.filter(function (c) { return cardInScope(c, scope); });
  }
  function scopeLabel(scope) {
    if (!scope || scope === 'all') return '全部专题（' + CARDS.length + ' 张）';
    if (deckById[scope]) return deckById[scope].name + '（' + deckCount[scope] + ' 张）';
    if (sectionById[scope]) return sectionById[scope].name + '（' + sectionCount[scope] + ' 张）';
    return String(scope);
  }
  function scopeOptions(current) {
    var html = '<option value="all"' + (current === 'all' ? ' selected' : '') + '>全部专题（' + CARDS.length + ' 张）</option>';
    html += '<optgroup label="按专项">';
    SECTIONS.forEach(function (s) {
      html += '<option value="' + esc(s.id) + '"' + (current === s.id ? ' selected' : '') + '>' + esc(s.icon + ' ' + s.name + '（' + sectionCount[s.id] + ' 张）') + '</option>';
    });
    html += '</optgroup><optgroup label="按小专题">';
    DECKS.forEach(function (d) {
      html += '<option value="' + esc(d.id) + '"' + (current === d.id ? ' selected' : '') + '>' + esc(d.name + '（' + deckCount[d.id] + ' 张）') + '</option>';
    });
    html += '</optgroup>';
    return html;
  }
  var lastFiniteDaily = (state.settings.dailyNew > 0 ? state.settings.dailyNew : 20); // 取消「不限」时恢复的数字

  function dailyInputHtml(prefix, current) {
    var n = normalizeDailyNew(current);
    var unlimited = n === 0;
    if (!unlimited) lastFiniteDaily = n;
    return '<div class="daily-ctrl">' +
      '<div class="num-wrap">' +
        '<input type="number" class="daily-input" id="' + prefix + '-daily" min="1" max="100000" step="1" inputmode="numeric" autocomplete="off" value="' + (unlimited ? '' : n) + '" placeholder="' + (unlimited ? '不限' : '') + '"' + (unlimited ? ' disabled' : '') + ' aria-label="每日新卡数量">' +
        (unlimited ? '' : '<span class="num-unit">张</span>') +
      '</div>' +
      '<label class="unlim-toggle' + (unlimited ? ' on' : '') + '"><input type="checkbox" id="' + prefix + '-daily-unlimited"' + (unlimited ? ' checked' : '') + '><span>不限</span></label>' +
    '</div>';
  }
  function newLearnedToday(now) {
    var sod = SRS.startOfDay(now), eod = SRS.endOfDay(now), n = 0;
    Object.keys(state.progress).forEach(function (id) {
      var p = state.progress[id];
      if (p && p.first >= sod && p.first <= eod) n++;
    });
    return n;
  }
  function planStats(now) {
    now = now || Date.now();
    var scope = state.settings.scope || 'all';
    var eod = SRS.endOfDay(now), sod = SRS.startOfDay(now);
    var d = state.daily[SRS.dateKey(now)] || {};
    var cards = scopeCards(scope);
    var dueCount = 0, doneToday = 0, availNew = 0, futureCount = 0;
    cards.forEach(function (c) {
      var p = state.progress[c.id];
      if (!p) { availNew++; return; }
      if (p.due <= eod) {
        dueCount++;
      } else {
        if (p.st === 'review') futureCount++;
        if (p.last >= sod && p.last <= eod) doneToday++;
      }
    });
    var newDone = newLearnedToday(now);
    var dailyNew = normalizeDailyNew(state.settings.dailyNew);
    var unlimitedNew = dailyNew === 0;
    var extra = Math.max(0, Number(d.extraNew) || 0);
    var newCap = unlimitedNew ? availNew : Math.max(0, dailyNew + extra - newDone);
    var newRemaining = Math.min(newCap, availNew);
    // 每日新卡额度用不完的部分（或「不限」且新卡已全部学完时）自动转为提前复习：
    // 提前复习对象 = 当前范围内将在以后到期（due > 今天结束）的复习卡，按到期先后取最近的。
    var earlyQuota;
    if (unlimitedNew) {
      earlyQuota = availNew === 0 ? futureCount : 0;
    } else {
      var leftover = Math.max(0, dailyNew + extra - newDone - availNew);
      earlyQuota = Math.min(leftover, futureCount);
    }
    var earlyDone = Math.max(0, Number(d.e) || 0);
    var earlyRemaining = Math.max(0, earlyQuota - earlyDone);
    var pending = dueCount + newRemaining + earlyRemaining;
    var total = doneToday + pending;
    return {
      scope: scope,
      dueCount: dueCount,
      newRemaining: newRemaining,
      availNew: availNew,
      doneToday: doneToday,
      pending: pending,
      total: total,
      ratio: total > 0 ? Math.min(1, doneToday / total) : 1,
      newDone: newDone,
      dailyNew: dailyNew,
      unlimitedNew: unlimitedNew,
      earlyQuota: earlyQuota,
      earlyDone: earlyDone,
      earlyRemaining: earlyRemaining,
      futureCount: futureCount,
      planDone: pending === 0
    };
  }
  function forecast(scope, days, now) {
    now = now || Date.now();
    days = days || 7;
    var cards = scopeCards(scope);
    var todayStart = SRS.startOfDay(now);
    var out = [];
    for (var i = 0; i < days; i++) {
      var dayStart = SRS.addDays(todayStart, i);
      var dayEnd = SRS.addDays(dayStart, 1) - 1;
      var prevEnd = dayStart - 1;
      var count = 0;
      for (var j = 0; j < cards.length; j++) {
        var p = state.progress[cards[j].id];
        if (!p) continue;
        if (i === 0) { if (p.due <= dayEnd) count++; }
        else if (p.due > prevEnd && p.due <= dayEnd) count++;
      }
      out.push({ ts: dayStart, count: count });
    }
    return out;
  }
  function maybeCheckIn(now) {
    now = now || Date.now();
    var k = SRS.dateKey(now);
    var d = state.daily[k];
    if (!d || (d.r || 0) <= 0) return false;
    if (state.checkin[k]) return false;
    if (!planStats(now).planDone) return false;
    state.checkin[k] = now;
    return true;
  }
  function computeStreaks(now) {
    now = now || Date.now();
    var keys = Object.keys(state.checkin).filter(function (k) { return !!state.checkin[k]; }).sort();
    var set = {};
    keys.forEach(function (k) { set[k] = true; });
    var cur = 0;
    var d = SRS.startOfDay(now);
    if (!set[SRS.dateKey(d)]) d = SRS.addDays(d, -1);
    while (set[SRS.dateKey(d)]) { cur++; d = SRS.addDays(d, -1); }
    var longest = 0, run = 0, prev = null;
    keys.forEach(function (k) {
      var parts = k.split('-');
      var ts = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getTime();
      if (prev !== null && Math.round((ts - prev) / SRS.DAY) === 1) run++; else run = 1;
      if (run > longest) longest = run;
      prev = ts;
    });
    return { current: cur, longest: longest, total: keys.length };
  }
  function deckStats(deckId) {
    var ids = deckCards[deckId] || [];
    var total = ids.length, seen = 0, learning = 0, review = 0, mastered = 0;
    ids.forEach(function (c) {
      var p = state.progress[c.id];
      if (!p) return;
      seen++;
      if (p.st === 'review') { review++; if ((p.ivl || 0) >= 7) mastered++; }
      else learning++;
    });
    return { total: total, seen: seen, unseen: total - seen, learning: learning, review: review, mastered: mastered, pct: total ? Math.round(seen / total * 100) : 0 };
  }
  function aggregateDeckStats(deckIds) {
    var t = { total: 0, seen: 0, unseen: 0, learning: 0, review: 0, mastered: 0, pct: 0 };
    deckIds.forEach(function (id) {
      var x = deckStats(id);
      t.total += x.total; t.seen += x.seen; t.unseen += x.unseen; t.learning += x.learning; t.review += x.review; t.mastered += x.mastered;
    });
    t.pct = t.total ? Math.round(t.seen / t.total * 100) : 0;
    return t;
  }
  function overallStats(now) {
    var total = CARDS.length, seen = 0, learning = 0, review = 0, mastered = 0, ivlSum = 0, retSum = 0;
    CARDS.forEach(function (c) {
      var p = state.progress[c.id];
      if (!p) return;
      seen++;
      if (p.st === 'review') {
        review++;
        if ((p.ivl || 0) >= 7) mastered++;
        ivlSum += (p.ivl || 1);
        retSum += SRS.retention(p, now);
      } else {
        learning++;
      }
    });
    var r = 0, ok = 0, hard = 0, again = 0, sec = 0;
    Object.keys(state.daily).forEach(function (k) {
      var d = state.daily[k];
      if (!d) return;
      r += d.r || 0; ok += d.ok || 0; hard += d.hard || 0; again += d.again || 0; sec += d.sec || 0;
    });
    return {
      total: total, seen: seen, unseen: total - seen, learning: learning, review: review, mastered: mastered,
      avgIvl: review ? ivlSum / review : 0,
      retention: review ? retSum / review : 0,
      ratings: r, ok: ok, hard: hard, again: again, sec: sec,
      accuracy: r ? ok / r : 0
    };
  }
  function buildHeatmap(now, weeks) {
    weeks = weeks || 16;
    var todayStart = SRS.startOfDay(now);
    var dow = (new Date(now).getDay() + 6) % 7; // 周一 = 0
    var start = SRS.addDays(todayStart, -dow - (weeks - 1) * 7);
    var cells = [];
    for (var w = 0; w < weeks; w++) {
      for (var d = 0; d < 7; d++) {
        var ts = SRS.addDays(start, w * 7 + d);
        var k = SRS.dateKey(ts);
        var dayData = state.daily[k];
        var count = dayData ? (dayData.r || 0) : 0;
        var future = ts > todayStart;
        var level = count <= 0 ? 0 : count < 15 ? 1 : count < 35 ? 2 : count < 70 ? 3 : 4;
        cells.push({
          ts: ts, key: k, count: count, level: level, future: future,
          title: future ? k : k + ' · 已答 ' + count + ' 次' + (state.checkin[k] ? ' · 已打卡' : '')
        });
      }
    }
    return { start: start, cells: cells };
  }
  // ------------------------------------------------------------------ 主题
  function resolveTheme() {
    var t = state.settings.theme || 'auto';
    if (t === 'auto') {
      return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    }
    return t;
  }
  function applyTheme() {
    var r = resolveTheme();
    document.documentElement.dataset.theme = r;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', r === 'dark' ? '#0d1512' : '#f3f6f1');
    var btn = $('#theme-toggle');
    if (btn) {
      btn.innerHTML = r === 'dark'
        ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/></svg>'
        : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>';
    }
  }

  // ------------------------------------------------------------------ 云同步状态（头部）
  function hasLocalData() {
    for (var id in state.progress) {
      if (Object.prototype.hasOwnProperty.call(state.progress, id)) return true;
    }
    for (var k in state.daily) {
      if (Object.prototype.hasOwnProperty.call(state.daily, k) && state.daily[k] && (state.daily[k].r || 0) > 0) return true;
    }
    return false;
  }
  function syncStatus() {
    var cfg = Sync.loadConfig();
    if (!cfg.token) return { cls: 'off', text: '本机', long: '未开启云同步，进度只保存在本机', cfg: cfg, dirty: false };
    if (!hasLocalData() && !cfg.lastSyncAt) {
      return { cls: 'off', text: '未同步', long: '已保存 Token，还没有上传或拉取过记录', cfg: cfg, dirty: false };
    }
    var last = cfg.lastSyncAt || 0;
    var dirty = hasLocalData() && state.updatedAt > last;
    return {
      cls: dirty ? 'dirty' : 'ok',
      text: dirty ? '未上传' : '已同步',
      long: dirty ? '本机有改动尚未上传' : '已与 GitHub 同步',
      cfg: cfg,
      dirty: dirty
    };
  }
  function updateHeaderSync() {
    var st = syncStatus();
    var pill = $('#sync-pill');
    if (!pill) return;
    pill.className = 'sync-pill ' + st.cls;
    var txt = pill.querySelector('.sync-pill-text');
    if (txt) txt.textContent = st.text;
    pill.title = st.long + (st.cfg.token && st.cfg.lastSyncAt ? ' · 上次同步 ' + formatDateTime(st.cfg.lastSyncAt) : '');
  }

  // ------------------------------------------------------------------ 首页
  function renderHome() {
    var view = $('#view-home');
    var now = Date.now();
    var ps = planStats(now);
    var st = overallStats(now);
    var streaks = computeStreaks(now);
    var d = state.daily[SRS.dateKey(now)] || {};
    var checkedToday = !!state.checkin[SRS.dateKey(now)];
    var hour = new Date(now).getHours();
    var greet = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    var todayDate = new Date(now);
    var todayLabel = (todayDate.getMonth() + 1) + ' 月 ' + todayDate.getDate() + ' 日 · ' + WEEKDAYS[todayDate.getDay()];
    var pct = Math.round(ps.ratio * 100);
    var R = 34, C = 2 * Math.PI * R;
    var dash = C * ps.ratio;
    var fc = forecast(ps.scope, 7, now);
    var maxFc = 1;
    fc.forEach(function (x) { if (x.count > maxFc) maxFc = x.count; });
    var unseenTotal = CARDS.length - st.seen;
    var etaText = '';
    if (unseenTotal <= 0) {
      etaText = ps.unlimitedNew
        ? '全部 ' + CARDS.length + ' 张卡片已学完；每日新卡不限时，会继续提前复习接下来的卡片。'
        : '全部 ' + CARDS.length + ' 张卡片已学完，接下来按记忆算法复习即可。';
    } else if (ps.unlimitedNew) {
      etaText = '每日新卡不限：今天会学习当前范围内全部 ' + ps.availNew + ' 张剩余新卡，学完后自动转入提前复习。';
    } else {
      var daysNeeded = Math.ceil(unseenTotal / ps.dailyNew);
      etaText = '还有 ' + unseenTotal + ' 张未学；按每日 ' + ps.dailyNew + ' 张新卡，预计 ' + formatDateCN(SRS.addDays(SRS.startOfDay(now), daysNeeded)) + ' 学完（不含复习）。';
    }
    if (ps.earlyRemaining > 0) {
      etaText += ' 每日新卡额度超出剩余新卡的部分已转为提前复习，还有 ' + ps.earlyRemaining + ' 张待提前复习。';
    }

    var syncSt = syncStatus();
    var syncDetail = '';
    if (!syncSt.cfg.token) syncDetail = '进度只保存在本机浏览器，换设备前请先开启云同步';
    else if (syncSt.cfg.lastSyncAt) syncDetail = '上次同步 ' + formatDateTime(syncSt.cfg.lastSyncAt) + (syncSt.dirty ? ' · 本机有新改动' : '');
    else syncDetail = '已保存 Token，还没有同步过';

    var primaryHtml;
    if (!ps.planDone) {
      var primaryLabel = ps.dueCount > 0 ? '开始复习' : (ps.newRemaining > 0 ? '开始学习新卡' : '开始提前复习');
      var subParts = [];
      if (ps.dueCount > 0) subParts.push('待复习 ' + ps.dueCount);
      if (ps.newRemaining > 0) subParts.push('待新学 ' + ps.newRemaining);
      if (ps.earlyRemaining > 0) subParts.push('提前复习 ' + ps.earlyRemaining);
      subParts.push('共 ' + ps.pending + ' 张');
      primaryHtml = '<button type="button" class="btn btn-primary btn-lg btn-block" data-action="start">' +
        primaryLabel + '<span class="btn-sub">' + subParts.join(' · ') + '</span></button>';
    } else {
      primaryHtml = '<div class="done-banner"><span class="done-check">✓</span><div><strong>今日任务已完成</strong><small>' + (checkedToday ? '已打卡，明天记得回来复习' : '今日已无到期任务') + '</small></div></div>';
      if (ps.availNew > 0) {
        primaryHtml += '<button type="button" class="btn btn-ghost btn-block" data-action="extra-new" data-n="10">再学 10 张新卡</button>';
      } else {
        primaryHtml += '<div class="done-note">本范围内所有卡片都已学完。</div>';
      }
    }

    var forecastHtml = '';
    if (fc.reduce(function (n, x) { return n + x.count; }, 0) === 0) {
      forecastHtml = '<div class="empty-note">未来 7 天暂无到期复习；新卡按每日计划逐步解锁。</div>';
    } else {
      forecastHtml = '<div class="forecast">' + fc.map(function (x, i) {
        var h = x.count ? Math.max(8, Math.round(x.count / maxFc * 58)) : 3;
        return '<div class="fc-col' + (i === 0 ? ' is-today' : '') + '">' +
          '<span class="fc-val">' + (x.count || '') + '</span>' +
          '<div class="fc-bar-wrap"><i style="height:' + h + 'px"></i></div>' +
          '<span class="fc-day">' + (i === 0 ? '今天' : WEEKDAYS[new Date(x.ts).getDay()]) + '</span></div>';
      }).join('') + '</div>';
    }

    view.innerHTML =
      '<section class="hero">' +
        '<div class="hero-kicker">' + todayLabel + '</div>' +
        '<h1>' + greet + '，' + (ps.planDone ? '今天的任务已经清空' : '稳稳记住今天的内容') + '</h1>' +
      '</section>' +
      '<section class="today-card">' +
        '<div class="today-top">' +
          '<div><div class="eyebrow">今日任务</div><div class="today-scope">范围：' + esc(scopeLabel(ps.scope)) + '</div></div>' +
          (checkedToday ? '<span class="checkin-badge">✓ 今日已打卡</span>' : '') +
        '</div>' +
        '<div class="today-main">' +
          '<div class="ring-wrap">' +
            '<svg viewBox="0 0 80 80" class="ring" aria-hidden="true">' +
              '<circle cx="40" cy="40" r="' + R + '" class="ring-bg"/>' +
              '<circle cx="40" cy="40" r="' + R + '" class="ring-fg" stroke-dasharray="' + dash.toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 40 40)" style="opacity:' + (ps.ratio > 0 ? 1 : 0) + '"/>' +
            '</svg>' +
            '<div class="ring-label"><strong>' + pct + '%</strong><span>' + (ps.planDone ? '已完成' : '今日进度') + '</span></div>' +
          '</div>' +
          '<div class="today-nums' + (ps.earlyRemaining > 0 ? ' three' : '') + '">' +
            '<div class="num-cell"><span class="num-label">待复习</span><strong class="num num-due">' + ps.dueCount + '</strong></div>' +
            '<div class="num-cell"><span class="num-label">待新学</span><strong class="num num-new">' + ps.newRemaining + '</strong></div>' +
            (ps.earlyRemaining > 0 ? '<div class="num-cell"><span class="num-label">提前复习</span><strong class="num num-early">' + ps.earlyRemaining + '</strong></div>' : '') +
          '</div>' +
        '</div>' +
        '<div class="today-sub">今日已学 ' + ps.doneToday + ' 张 · 今日已答 ' + (d.r || 0) + ' 次 · 每日新卡 ' + (ps.unlimitedNew ? '不限' : ps.dailyNew + ' 张') + '</div>' +
        '<div class="today-actions">' + primaryHtml + '</div>' +
      '</section>' +
      '<section class="mini-stats">' +
        '<div class="mini-stat"><span>连续打卡</span><strong>' + streaks.current + '<small> 天</small></strong></div>' +
        '<div class="mini-stat"><span>已学卡片</span><strong>' + st.seen + '<small> / ' + CARDS.length + '</small></strong></div>' +
        '<div class="mini-stat"><span>已掌握</span><strong>' + st.mastered + '<small> 张</small></strong></div>' +
      '</section>' +
      '<section class="panel">' +
        '<div class="panel-head"><h3>学习计划</h3><button type="button" class="link-btn" data-action="goto-settings">更多设置 →</button></div>' +
        '<div class="form-row">' +
          '<label class="field"><span>复习范围</span><select id="home-scope">' + scopeOptions(ps.scope) + '</select></label>' +
          '<div class="field"><span>每日新卡</span>' + dailyInputHtml('home', ps.dailyNew) + '</div>' +
        '</div>' +
        '<p class="hint">' + esc(etaText) + '</p>' +
      '</section>' +
      '<section class="panel">' +
        '<div class="panel-head"><h3>未来 7 天复习量</h3><span class="panel-meta">' + fc.reduce(function (n, x) { return n + x.count; }, 0) + ' 张待复习</span></div>' +
        forecastHtml +
      '</section>' +
      '<section class="sync-banner">' +
        '<div class="sync-banner-icon" aria-hidden="true">☁</div>' +
        '<div class="sync-banner-text"><strong>' + (!syncSt.cfg.token ? '尚未开启云同步' : !hasLocalData() && !syncSt.cfg.lastSyncAt ? '已连接 GitHub，尚未同步' : syncSt.cls === 'dirty' ? '有改动尚未上传' : '已与 GitHub 同步') + '</strong><span>' + esc(syncDetail) + '</span></div>' +
        '<button type="button" class="btn btn-sm btn-ghost" data-action="goto-settings">' + (!syncSt.cfg.token ? '去开启' : '手动同步') + '</button>' +
      '</section>';
  }

  // ------------------------------------------------------------------ 词库
  function renderLibrary() {
    var view = $('#view-library');
    if (libraryDeckId) { renderDeckDetail(view); return; }
    var scope = state.settings.scope || 'all';
    var html = '<div class="page-head"><h2>词库</h2><p>共 ' + CARDS.length + ' 张卡片 · ' + DECKS.length + ' 个小专题 · 按复习资料整理</p></div>';
    SECTIONS.forEach(function (s) {
      var decks = DECKS.filter(function (d) { return d.section === s.id; });
      var secIds = decks.map(function (d) { return d.id; });
      var ss = aggregateDeckStats(secIds);
      var secIsCurrent = scope === s.id;
      html += '<section class="section-block">' +
        '<div class="section-head">' +
          '<div class="section-icon" style="--sec-color:' + esc(s.color) + '">' + s.icon + '</div>' +
          '<div class="section-info"><h3>' + esc(s.name) + '</h3><p>' + esc(s.desc) + '</p></div>' +
          '<button type="button" class="btn btn-sm ' + (secIsCurrent ? 'btn-soft' : 'btn-ghost') + '" data-action="set-scope" data-scope="' + esc(s.id) + '"' + (secIsCurrent ? ' disabled' : '') + '>' + (secIsCurrent ? '当前计划 ✓' : '学整个专项') + '</button>' +
        '</div>' +
        '<div class="section-progress-row"><div class="progress"><i style="width:' + ss.pct + '%"></i></div><span>已学 ' + ss.seen + ' / ' + ss.total + ' · 掌握 ' + ss.mastered + '</span></div>' +
        '<div class="deck-list">' + decks.map(function (d) { return deckCardHtml(d, scope); }).join('') + '</div>' +
      '</section>';
    });
    view.innerHTML = html;
  }
  function deckCardHtml(d, scope) {
    var s = deckStats(d.id);
    var cur = scope === d.id;
    return '<div class="deck-card">' +
      '<div class="deck-main">' +
        '<div class="deck-info"><h4>' + esc(d.name) + (cur ? ' <span class="chip chip-accent">当前计划</span>' : '') + '</h4><p>' + esc(d.desc) + '</p></div>' +
        '<button type="button" class="btn btn-sm ' + (cur ? 'btn-soft' : 'btn-ghost') + '" data-action="set-scope" data-scope="' + esc(d.id) + '"' + (cur ? ' disabled' : '') + '>' + (cur ? '已选中' : '只学这个') + '</button>' +
      '</div>' +
      '<div class="progress"><i style="width:' + s.pct + '%"></i></div>' +
      '<div class="deck-foot">' +
        '<span>已学 ' + s.seen + ' / ' + s.total + '</span>' +
        '<span>学习中 ' + s.learning + '</span>' +
        '<span>复习中 ' + s.review + '</span>' +
        '<span>已掌握 ' + s.mastered + '</span>' +
        '<button type="button" class="link-btn" data-action="open-deck" data-deck="' + esc(d.id) + '">查看卡片 →</button>' +
      '</div>' +
    '</div>';
  }
  function renderDeckDetail(view) {
    var d = deckById[libraryDeckId];
    if (!d) { libraryDeckId = null; renderLibrary(); return; }
    var cards = deckCards[d.id] || [];
    var s = deckStats(d.id);
    var cur = (state.settings.scope || 'all') === d.id;
    var items = cards.map(function (c, i) {
      var p = state.progress[c.id];
      var status = !p ? '未学' : (p.st === 'review' ? '复习中' : '学习中');
      var opts = '';
      if (c.options) {
        opts = '<div class="ci-options">' + c.options.map(function (o) {
          return '<div class="' + (o.k === c.answer ? 'is-correct' : '') + '">' + esc(o.k + '. ' + o.t) + '</div>';
        }).join('') + '</div>';
      }
      var answerText = c.type === 'mcq' ? ('正确答案：' + c.answer) : c.answer;
      return '<details class="card-item">' +
        '<summary><span class="ci-idx">' + (i + 1) + '</span><span class="ci-front">' + esc(c.front) + '</span><span class="ci-state' + (p ? ' studied' : '') + '">' + status + '</span></summary>' +
        '<div class="ci-body">' +
          '<div class="ci-answer"><span class="ci-label">' + (c.type === 'mcq' ? '答案' : '参考答案') + '</span><div class="ci-text answer-strong">' + esc(answerText) + '</div></div>' +
          opts +
          (c.back ? '<div class="ci-back"><span class="ci-label">解析 / 补充</span><div class="ci-text">' + esc(c.back) + '</div></div>' : '') +
          (c.source ? '<div class="ci-source">' + esc(c.source) + '</div>' : '') +
        '</div>' +
      '</details>';
    }).join('');
    view.innerHTML =
      '<button type="button" class="back-link" data-action="back-library">← 返回词库</button>' +
      '<div class="page-head deck-detail-head"><h2>' + esc(d.name) + '</h2><p>' + esc(d.desc) + '</p></div>' +
      '<div class="panel deck-summary">' +
        '<div class="section-progress-row"><div class="progress"><i style="width:' + s.pct + '%"></i></div><span>已学 ' + s.seen + ' / ' + s.total + '</span></div>' +
        '<div class="deck-foot"><span>学习中 ' + s.learning + '</span><span>复习中 ' + s.review + '</span><span>已掌握 ' + s.mastered + '</span><span>未学 ' + s.unseen + '</span></div>' +
        '<button type="button" class="btn ' + (cur ? 'btn-soft' : 'btn-primary') + ' btn-block" data-action="set-scope" data-scope="' + esc(d.id) + '"' + (cur ? ' disabled' : '') + '>' + (cur ? '当前计划已选中 ✓' : '把这个专题设为复习范围') + '</button>' +
      '</div>' +
      '<div class="panel">' +
        '<div class="panel-head"><h3>全部卡片</h3><span class="panel-meta">' + cards.length + ' 张 · 点击展开答案</span></div>' +
        '<div class="card-list">' + items + '</div>' +
      '</div>';
  }

  // ------------------------------------------------------------------ 统计
  function renderStats() {
    var view = $('#view-stats');
    var now = Date.now();
    var st = overallStats(now);
    var streaks = computeStreaks(now);
    var ps = planStats(now);
    var fc = forecast(ps.scope, 7, now);
    var maxFc = 1;
    fc.forEach(function (x) { if (x.count > maxFc) maxFc = x.count; });
    var heat = buildHeatmap(now, 16);
    var retPct = Math.round(st.retention * 100);
    var accPct = Math.round(st.accuracy * 100);
    var total = Math.max(1, CARDS.length);
    var wMastered = st.mastered / total * 100;
    var wReview = (st.review - st.mastered) / total * 100;
    var wLearning = st.learning / total * 100;
    var wUnseen = st.unseen / total * 100;

    var heatHtml = '<div class="heatmap-wrap"><div class="heatmap" style="grid-template-columns:repeat(16, 10px)">' +
      heat.cells.map(function (c) {
        return '<div class="hm-cell ' + (c.future ? 'lvl-future' : 'lvl-' + c.level) + (c.count > 0 ? ' has-data' : '') + '" title="' + esc(c.title) + '"></div>';
      }).join('') + '</div></div>' +
      '<div class="hm-legend"><span>' + formatDateCN(heat.start) + ' — 今天</span><span class="hm-legend-scale">少 <i class="lvl-0"></i><i class="lvl-1"></i><i class="lvl-2"></i><i class="lvl-3"></i><i class="lvl-4"></i> 多</span></div>';

    var fcHtml = '<div class="forecast">' + fc.map(function (x, i) {
      var h = x.count ? Math.max(8, Math.round(x.count / maxFc * 58)) : 3;
      return '<div class="fc-col' + (i === 0 ? ' is-today' : '') + '">' +
        '<span class="fc-val">' + (x.count || '') + '</span>' +
        '<div class="fc-bar-wrap"><i style="height:' + h + 'px"></i></div>' +
        '<span class="fc-day">' + (i === 0 ? '今天' : WEEKDAYS[new Date(x.ts).getDay()]) + '</span></div>';
    }).join('') + '</div>';

    var secRows = SECTIONS.map(function (s) {
      var ds = DECKS.filter(function (d) { return d.section === s.id; }).map(function (d) { return d.id; });
      var a = aggregateDeckStats(ds);
      return '<div class="sec-stat-row"><span class="sec-name">' + s.icon + ' ' + esc(s.name) + '</span><div class="progress"><i style="width:' + a.pct + '%"></i></div><span class="sec-num">' + a.seen + ' / ' + a.total + '</span></div>';
    }).join('');

    view.innerHTML =
      '<div class="page-head"><h2>学习统计</h2><p>数据来自本机记录 · 累计作答 ' + st.ratings + ' 次 · 用时 ' + formatDuration(st.sec) + '</p></div>' +
      '<div class="stat-grid">' +
        '<div class="stat-card"><span class="stat-label">累计学习</span><strong>' + st.seen + '<small> / ' + CARDS.length + ' 张</small></strong><span class="stat-note">未学 ' + st.unseen + ' 张</span></div>' +
        '<div class="stat-card"><span class="stat-label">连续打卡</span><strong>' + streaks.current + '<small> 天</small></strong><span class="stat-note">最长 ' + streaks.longest + ' 天 · 共 ' + streaks.total + ' 天</span></div>' +
        '<div class="stat-card"><span class="stat-label">已掌握</span><strong>' + st.mastered + '<small> 张</small></strong><span class="stat-note">复习中 ' + st.review + ' · 学习中 ' + st.learning + '</span></div>' +
        '<div class="stat-card"><span class="stat-label">平均记忆持久度</span><strong>' + (st.avgIvl ? st.avgIvl.toFixed(1) : '0') + '<small> 天</small></strong><span class="stat-note">复习卡片的平均间隔</span></div>' +
        '<div class="stat-card"><span class="stat-label">当前记忆保持率</span><strong>' + retPct + '<small>%</small></strong><span class="stat-note">按当前间隔估算</span></div>' +
        '<div class="stat-card"><span class="stat-label">认识率</span><strong>' + accPct + '<small>%</small></strong><span class="stat-note">认识 ' + st.ok + ' · 模糊 ' + st.hard + ' · 忘记 ' + st.again + '</span></div>' +
      '</div>' +
      '<section class="panel">' +
        '<div class="panel-head"><h3>打卡日历</h3><span class="panel-meta">最近 16 周 · 已打卡 ' + streaks.total + ' 天</span></div>' +
        heatHtml +
      '</section>' +
      '<section class="panel">' +
        '<div class="panel-head"><h3>未来 7 天复习量</h3><span class="panel-meta">范围：' + esc(scopeLabel(ps.scope)) + '</span></div>' +
        fcHtml +
      '</section>' +
      '<section class="panel">' +
        '<div class="panel-head"><h3>掌握情况</h3><span class="panel-meta">共 ' + CARDS.length + ' 张</span></div>' +
        '<div class="stack-bar" aria-hidden="true">' +
          (wMastered > 0 ? '<i class="sb-mastered" style="width:' + wMastered.toFixed(1) + '%"></i>' : '') +
          (wReview > 0 ? '<i class="sb-review" style="width:' + wReview.toFixed(1) + '%"></i>' : '') +
          (wLearning > 0 ? '<i class="sb-learning" style="width:' + wLearning.toFixed(1) + '%"></i>' : '') +
          (wUnseen > 0 ? '<i class="sb-unseen" style="width:' + wUnseen.toFixed(1) + '%"></i>' : '') +
        '</div>' +
        '<div class="stack-legend">' +
          '<span><i class="dot sb-mastered"></i>已掌握 ' + st.mastered + '</span>' +
          '<span><i class="dot sb-review"></i>复习中 ' + (st.review - st.mastered) + '</span>' +
          '<span><i class="dot sb-learning"></i>学习中 ' + st.learning + '</span>' +
          '<span><i class="dot sb-unseen"></i>未学 ' + st.unseen + '</span>' +
        '</div>' +
        '<div class="sec-stat-list">' + secRows + '</div>' +
        '<p class="hint">「已掌握」= 已进入复习阶段且当前间隔 ≥ 7 天。</p>' +
      '</section>';
  }

  // ------------------------------------------------------------------ 设置与同步
  function renderSettings() {
    var view = $('#view-settings');
    if (!view) return;
    var cfg = Sync.loadConfig();
    var tokenSaved = !!cfg.token;
    var st = syncStatus();

    var syncStateHtml;
    if (tokenSaved) {
      syncStateHtml = '<span class="status-chip ok">● 已连接' + (cfg.login ? ' · @' + esc(cfg.login) : '') + '</span>' +
        '<button type="button" class="link-btn" data-action="clear-token">清除 Token</button>';
    } else {
      syncStateHtml = '<span class="status-chip off">● 未连接</span>';
    }

    var uploadLabel = syncBusy === 'upload' ? '上传中…' : '⬆ 上传到 GitHub';
    var pullLabel = syncBusy === 'pull' ? '拉取中…' : '⬇ 从 GitHub 拉取';
    var saveLabel = syncBusy === 'token' ? '验证中…' : '保存并验证';

    view.innerHTML =
      '<div class="page-head"><h2>设置与同步</h2><p>学习记录默认只保存在这台设备的浏览器里，手动上传到 GitHub Gist 后可在其他设备拉取。</p></div>' +

      '<section class="panel">' +
        '<div class="panel-head"><h3>学习计划</h3></div>' +
        '<div class="form-grid">' +
          '<div class="field"><span>每日新卡</span>' + dailyInputHtml('set', state.settings.dailyNew) + '</div>' +
          '<label class="field"><span>外观</span><select id="set-theme">' +
            '<option value="auto"' + (state.settings.theme === 'auto' ? ' selected' : '') + '>跟随系统</option>' +
            '<option value="light"' + (state.settings.theme === 'light' ? ' selected' : '') + '>浅色</option>' +
            '<option value="dark"' + (state.settings.theme === 'dark' ? ' selected' : '') + '>深色</option>' +
          '</select></label>' +
          '<label class="field field-wide"><span>复习范围</span><select id="set-scope">' + scopeOptions(state.settings.scope || 'all') + '</select></label>' +
        '</div>' +
        '<p class="hint">每日任务是「今天到期的复习卡 + 每日新卡 + 提前复习」。每日新卡可直接输入数量（1–100000），或勾选「不限」：学完当前范围的全部剩余新卡后自动转入提前复习；输入的数量超过剩余新卡时，多出的额度会按到期先后提前复习之后的卡片。全部完成即自动打卡。</p>' +
      '</section>' +

      '<section class="panel sync-panel">' +
        '<div class="panel-head"><h3>GitHub 云同步（手动）</h3>' + syncStateHtml + '</div>' +
        '<p class="hint">不是自动同步：点「上传」把当前进度存到你的 GitHub 私密 Gist；在另一台设备粘贴同一个 Token 点「拉取」即可继续。Token 只保存在本机浏览器，不会写进记录或网页。</p>' +
        '<div class="token-row">' +
          '<input id="token-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + (tokenSaved ? '已保存 Token；如需更换请粘贴新的 Token' : '粘贴 GitHub Token（github_pat_… 或 ghp_…）') + '" value="' + esc(tokenDraft) + '">' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="save-token"' + (syncBusy === 'token' ? ' disabled' : '') + '>' + saveLabel + '</button>' +
        '</div>' +
        '<div class="sync-actions">' +
          '<button type="button" class="btn btn-primary" data-action="upload"' + (!tokenSaved || syncBusy ? ' disabled' : '') + '>' + uploadLabel + '</button>' +
          '<button type="button" class="btn btn-ghost" data-action="pull"' + (!tokenSaved || syncBusy ? ' disabled' : '') + '>' + pullLabel + '</button>' +
        '</div>' +
        '<div class="sync-meta">' +
          '<span>本机状态：' + (!hasLocalData() ? '暂无学习记录' : st.cls === 'ok' ? '已与云端一致' : tokenSaved ? '有改动未上传' : '仅本机保存') + '</span>' +
          '<span>上次上传：' + (cfg.lastPushAt ? formatDateTime(cfg.lastPushAt) : '从未') + '</span>' +
          '<span>上次拉取：' + (cfg.lastPullAt ? formatDateTime(cfg.lastPullAt) : '从未') + '</span>' +
          (cfg.gistUrl ? '<a href="' + esc(cfg.gistUrl) + '" target="_blank" rel="noopener">在 GitHub 查看 Gist ↗</a>' : '') +
        '</div>' +
        '<details class="help-box">' +
          '<summary>如何获取 Token？（只需设置一次）</summary>' +
          '<ol>' +
            '<li>登录 GitHub → 右上角头像 → <b>Settings</b> → <b>Developer settings</b> → <b>Personal access tokens</b>。</li>' +
            '<li>推荐 <b>Fine-grained tokens</b> → Generate new token → 在 <b>Account permissions</b> 里把 <b>Gists</b> 设为 <b>Read and write</b>（有效期可自定，如 90 天）。</li>' +
            '<li>也可以用 <b>Tokens (classic)</b> → Generate new token (classic)，只勾选 <b>gist</b> 即可。</li>' +
            '<li>复制生成的 Token，粘贴到上面点「保存并验证」。第一次点「上传」会自动创建一个私密 Gist；换设备时粘贴同一个 Token 点「拉取」。</li>' +
          '</ol>' +
          '<p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">新建 Fine-grained Token ↗</a> · <a href="https://github.com/settings/tokens/new?scopes=gist" target="_blank" rel="noopener">新建 Classic Token（勾选 gist）↗</a></p>' +
        '</details>' +
      '</section>' +

      '<section class="panel">' +
        '<div class="panel-head"><h3>本地备份</h3></div>' +
        '<p class="hint">不想用 GitHub 时，也可以导出 JSON 文件自己保管；导入会覆盖本机进度（覆盖前会自动保留一份本机备份，最多保留最近 3 份）。</p>' +
        '<div class="backup-actions">' +
          '<button type="button" class="btn btn-ghost" data-action="export">导出进度文件</button>' +
          '<button type="button" class="btn btn-ghost" data-action="import">导入进度文件</button>' +
        '</div>' +
      '</section>' +

      '<section class="panel">' +
        '<details class="help-box help-algo">' +
          '<summary>记忆算法与复习安排（类墨墨背单词）</summary>' +
          '<ul>' +
            '<li><b>新卡</b>：认识 → 1 天后复习；模糊 → 当天还需再答对 2 次；忘记 → 当天还需再答对 3 次。</li>' +
            '<li><b>当天巩固</b>：每次都在当天稍后的随机时刻再出现（不固定几分钟）；这 2 / 3 次必须<b>全部选「认识」</b>才算当天过关，中途选忘记 / 模糊会把次数重置为 3 / 2 次。</li>' +
            '<li><b>复习卡 · 忘记</b>：间隔缩为原来的 1/4，ease −0.2；当天还需再答对 3 次后才按新间隔复习。</li>' +
            '<li><b>复习卡 · 模糊</b>：间隔 ×1.2，ease −0.15；当天还需再答对 2 次后才按新间隔复习。</li>' +
            '<li><b>复习卡 · 认识</b>：间隔 ×ease（至少 +1 天），ease +0.05（初始 2.4，范围 1.3–3.0）。</li>' +
            '<li><b>每日任务</b> = 今天到期的复习卡 + 每日新卡额度 + 提前复习额度；当天忘 / 模糊的卡片会在当天随机时刻再出现，直到还清次数才算完成并打卡。</li>' +
            '<li><b>提前复习</b>：每日新卡选「不限」时，学完当前范围全部剩余新卡后自动转入提前复习；选了具体数量但超过剩余新卡时，多出的额度按到期先后提前复习之后的复习卡（可当作「每日学习量」用）。</li>' +
            '<li><b>打卡</b>：完成当日全部任务后自动记录；「连续打卡」按打卡日历统计。</li>' +
            '<li><b>数据</b>：进度存在浏览器 localStorage；已学 0 张时首次进入，所有卡片都是新卡。</li>' +
          '</ul>' +
        '</details>' +
      '</section>' +

      '<section class="panel danger-panel">' +
        '<div class="panel-head"><h3>重置</h3></div>' +
        '<p class="hint">清空本机的学习记录、打卡与统计，保留设置和 Token。不会删除 GitHub 上的记录。</p>' +
        '<button type="button" class="btn btn-danger-ghost" data-action="reset-progress">重置学习进度</button>' +
      '</section>' +

      '<p class="app-foot">商英记忆 · 数据版本 ' + esc(DATA.version || '') + ' · 卡片 ' + CARDS.length + ' 张 · 无自动同步</p>';
  }

  // ------------------------------------------------------------------ 弹窗 / 提示
  function openModal(opts) {
    return new Promise(function (resolve) {
      var root = $('#modal-root');
      var actions = opts.actions || [{ label: '知道了', value: true, cls: 'btn-primary' }];
      root.innerHTML =
        '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' +
          '<h3>' + esc(opts.title || '') + '</h3>' +
          '<div class="modal-body">' + (opts.html || '') + '</div>' +
          '<div class="modal-actions">' + actions.map(function (a, i) {
            return '<button type="button" class="btn ' + (a.cls || '') + '" data-modal-idx="' + i + '">' + esc(a.label) + '</button>';
          }).join('') + '</div>' +
        '</div></div>';
      root.classList.add('open');
      function close(val) {
        root.classList.remove('open');
        root.innerHTML = '';
        root.removeEventListener('click', onClick);
        document.removeEventListener('keydown', onKey);
        resolve(val);
      }
      function onClick(e) {
        var btn = e.target.closest('[data-modal-idx]');
        if (btn) { close(actions[Number(btn.dataset.modalIdx)].value); return; }
        if (e.target.classList.contains('modal-backdrop') && opts.dismissible !== false) close(null);
      }
      function onKey(e) {
        if (e.key === 'Escape' && opts.dismissible !== false) close(null);
      }
      root.addEventListener('click', onClick);
      document.addEventListener('keydown', onKey);
      var focusBtn = root.querySelector('.modal-actions .btn:last-child');
      if (focusBtn) focusBtn.focus();
    });
  }
  function showInfoModal(title, html) {
    return openModal({ title: title, html: html, actions: [{ label: '知道了', value: true, cls: 'btn-primary' }] });
  }
  function confirmDialog(title, html, okLabel, danger) {
    return openModal({
      title: title,
      html: html,
      actions: [
        { label: '取消', value: null, cls: 'btn-ghost' },
        { label: okLabel || '确定', value: true, cls: danger ? 'btn-danger' : 'btn-primary' }
      ]
    }).then(function (v) { return v === true; });
  }
  function toast(msg, type) {
    var root = $('#toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (type || 'info');
    el.textContent = msg;
    root.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    setTimeout(function () {
      el.classList.remove('show');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
    }, 2600);
  }

  // ------------------------------------------------------------------ 学习会话
  function buildQueue(now) {
    now = now || Date.now();
    var ps = planStats(now);
    var eod = SRS.endOfDay(now);
    var cards = scopeCards(ps.scope);
    var due = [], fresh = [], early = [];
    cards.forEach(function (c) {
      var p = state.progress[c.id];
      if (!p) fresh.push(c);
      else if (p.due <= eod) due.push(c);
      else if (p.st === 'review') early.push({ c: c, due: p.due });
    });
    due.sort(function (a, b) {
      var pa = state.progress[a.id], pb = state.progress[b.id];
      var ra = pa.st === 'review' ? 1 : 0, rb = pb.st === 'review' ? 1 : 0;
      if (ra !== rb) return ra - rb;
      if (pa.due !== pb.due) return pa.due - pb.due;
      return a.id < b.id ? -1 : 1;
    });
    var freshCards = fresh.slice(0, ps.newRemaining);
    // 提前复习：从未来到期的复习卡里按到期时间从近到远取
    early.sort(function (a, b) {
      return (a.due - b.due) || (a.c.id < b.c.id ? -1 : 1);
    });
    var earlyCards = early.slice(0, ps.earlyRemaining).map(function (x) { return x.c; });
    return due.map(function (c) { return c.id; })
      .concat(freshCards.map(function (c) { return c.id; }))
      .concat(earlyCards.map(function (c) { return c.id; }));
  }

  function startSession(opts) {
    opts = opts || {};
    var now = Date.now();
    if (opts.extraNew) {
      var d = ensureDay(now);
      d.extraNew = (d.extraNew || 0) + opts.extraNew;
      saveState();
    }
    var queue = buildQueue(now);
    if (!queue.length) {
      toast(opts.extraNew ? '本范围内已经没有未学的新卡了' : '当前没有需要学习的卡片', 'info');
      if (!session) { closeStudy(); } else { renderStudySummary(); }
      return;
    }
    session = {
      queue: queue,
      idx: 0,
      results: { total: 0, ok: 0, hard: 0, again: 0, newCount: 0, reviewCount: 0, earlyCount: 0 },
      history: [],
      startedAt: now,
      shownAt: now,
      revealed: false,
      selected: null,
      ended: false,
      checkedIn: false
    };
    document.body.classList.add('study-open');
    var root = $('#study-root');
    root.classList.remove('hidden');
    renderStudy();
  }

  function closeStudy() {
    session = null;
    document.body.classList.remove('study-open');
    var root = $('#study-root');
    root.classList.add('hidden');
    root.innerHTML = '';
    updateHeaderSync();
    renderTab(currentTab);
  }

  function renderAnswerPanel(card, isMcq, selected) {
    var html = '<div class="answer-panel">';
    if (isMcq) {
      var resultHtml;
      if (selected) {
        var ok = selected === card.answer;
        resultHtml = '<div class="result-line ' + (ok ? 'ok' : 'bad') + '">' + (ok ? '✓ 回答正确' : '✗ 回答错误') + ' · 正确答案 <b>' + esc(card.answer) + '</b></div>';
      } else {
        resultHtml = '<div class="result-line neutral">正确答案 <b>' + esc(card.answer) + '</b></div>';
      }
      html += '<div class="result-row">' + resultHtml +
        '<button type="button" class="link-btn redo-btn" data-action="reset-mcq" title="回到作答前重新选择">选错了？重新选择</button></div>';
      if (card.back) html += '<div class="answer-block"><span class="answer-label">解析</span><div class="answer-text">' + esc(card.back) + '</div></div>';
    } else {
      html += '<div class="answer-block answer-main"><span class="answer-label">参考答案</span><div class="answer-text answer-strong">' + esc(card.answer) + '</div></div>';
      if (card.back) html += '<div class="answer-block answer-extra"><span class="answer-label">补充 / 解析</span><div class="answer-text">' + esc(card.back) + '</div></div>';
    }
    html += '</div>';
    return html;
  }

  function scrollAnswerIntoView() {
    requestAnimationFrame(function () {
      var ap = document.querySelector('#study-root .answer-panel');
      if (!ap) return;
      var rect = ap.getBoundingClientRect();
      var bottomBar = document.querySelector('.study-bottom');
      var limit = window.innerHeight - (bottomBar ? bottomBar.offsetHeight : 0) - 12;
      if (rect.top > window.innerHeight * 0.42) {
        ap.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (rect.bottom > limit) {
        var body = document.getElementById('study-body');
        if (body) body.scrollTop += (rect.bottom - limit + 16);
      }
    });
  }

  function renderStudy() {
    var root = $('#study-root');
    if (!session) {
      root.classList.add('hidden');
      root.innerHTML = '';
      document.body.classList.remove('study-open');
      return;
    }
    if (session.ended) { renderStudySummary(); return; }
    var queue = session.queue, idx = session.idx;
    var id = queue[idx];
    var card = cardById[id];
    if (!card) {
      session.idx++;
      if (session.idx >= session.queue.length) finishSession(); else renderStudy();
      return;
    }
    var deck = deckById[card.deck] || { name: '', section: '' };
    var p = state.progress[id] || null;
    var total = queue.length;
    var pct = total > 0 ? Math.min(100, Math.round(idx / total * 100)) : 0;
    var isMcq = card.type === 'mcq';
    var revealed = session.revealed;
    var selected = session.selected;
    var typeLabel = isMcq ? '选择题' : (deck.section === 'trans' ? '翻译 / 默写' : '知识点');

    var needChip = (p && p.need > 0 && (p.st === 'learn' || p.st === 'relearn'))
      ? '<span class="chip chip-need">还需答对 ' + p.need + ' 次</span>'
      : '';

    var bodyHtml = '';
    if (isMcq) {
      bodyHtml += '<div class="options" role="group" aria-label="选项">' + card.options.map(function (o) {
        var cls = 'opt';
        if (revealed) {
          if (o.k === card.answer) cls += ' is-correct';
          else if (o.k === selected) cls += ' is-wrong';
        }
        return '<button type="button" class="' + cls + '" data-action="pick-option" data-key="' + esc(o.k) + '"' + (revealed ? ' title="点击可改选"' : '') + '>' +
          '<span class="opt-key">' + esc(o.k) + '</span><span class="opt-text">' + esc(o.t) + '</span></button>';
      }).join('') + '</div>';
      if (!revealed) {
        bodyHtml += '<div class="skip-row"><button type="button" class="link-btn" data-action="reveal">不会，直接看答案 →</button></div>';
      }
    } else {
      bodyHtml += '<div class="front-hint">先在心里回忆答案，再点下方「显示答案」核对</div>';
    }
    if (revealed) bodyHtml += renderAnswerPanel(card, isMcq, selected);

    var bottomHtml;
    if (!revealed) {
      if (isMcq) {
        bottomHtml = '<div class="study-tip">点击选项作答 · 键盘 <kbd>空格</kbd> 直接看答案</div>';
      } else {
        bottomHtml = '<button type="button" class="btn btn-primary btn-lg btn-block" data-action="reveal" id="reveal-btn">显示答案</button>' +
          '<div class="study-tip">键盘 <kbd>空格</kbd> / <kbd>Enter</kbd> 显示答案</div>';
      }
    } else {
      bottomHtml = '<div class="rating-bar">' + [0, 1, 2].map(function (r) {
        var cls = r === 0 ? 'rate-again' : r === 1 ? 'rate-hard' : 'rate-good';
        return '<button type="button" class="rate-btn ' + cls + '" data-action="rate" data-rating="' + r + '">' +
          '<span class="rate-label">' + SRS.LABELS[r] + '</span><span class="rate-sub">' + SRS.previewLabel(p, r, Date.now()) + '</span></button>';
      }).join('') + '</div>' +
        '<div class="study-tip">键盘 <kbd>1</kbd> 忘记 · <kbd>2</kbd> 模糊 · <kbd>3</kbd> 认识</div>';
    }

    var canUndo = !!(session.history && session.history.length);
    root.innerHTML =
      '<div class="study-screen">' +
        '<div class="study-top">' +
          '<div class="study-top-actions">' +
            '<button type="button" class="prev-btn" data-action="prev-card" aria-label="返回上一个" title="返回上一个"' + (canUndo ? '' : ' disabled') + '>' +
              '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m11 6-6 6 6 6"/></svg><span>上一个</span>' +
            '</button>' +
            '<button type="button" class="icon-btn" data-action="close-study" aria-label="结束本轮学习">✕</button>' +
          '</div>' +
          '<div class="study-meta"><span class="study-deck">' + esc(deck.name) + '</span><span class="study-count">已答 ' + session.results.total + ' · 剩余 ' + Math.max(0, total - idx) + '</span></div>' +
          '<div class="study-bar"><i style="width:' + pct + '%"></i></div>' +
        '</div>' +
        '<div class="study-body" id="study-body">' +
          '<div class="study-card animate-in">' +
            '<div class="card-tags"><span class="chip chip-deck">' + esc(deck.name) + '</span><span class="chip chip-type">' + typeLabel + '</span>' + needChip + (card.source ? '<span class="card-source">' + esc(card.source) + '</span>' : '') + '</div>' +
            '<div class="q-text">' + esc(card.front) + '</div>' +
            bodyHtml +
          '</div>' +
        '</div>' +
        '<div class="study-bottom">' + bottomHtml + '</div>' +
      '</div>';
    var body = $('#study-body');
    if (body) body.scrollTop = 0;
    updateHeaderSync();
  }

  function revealCurrent() {
    if (!session || session.ended || session.revealed) return;
    session.revealed = true;
    renderStudy();
    scrollAnswerIntoView();
  }
  function pickOption(key) {
    if (!session || session.ended) return;
    if (!session.revealed) {
      session.selected = key;
      session.revealed = true;
      renderStudy();
      scrollAnswerIntoView();
      return;
    }
    // 已经显示答案后仍可改选：直接点另一个选项即可（选错了不用退出）
    if (session.selected === key) return;
    var body = document.getElementById('study-body');
    var keepTop = body ? body.scrollTop : 0;
    session.selected = key;
    renderStudy();
    body = document.getElementById('study-body');
    if (body) body.scrollTop = keepTop;
  }

  /** 选择题回到作答前状态，可重新选择 */
  function resetMcqChoice() {
    if (!session || session.ended || !session.revealed) return;
    session.revealed = false;
    session.selected = null;
    renderStudy();
  }

  function rateCurrent(rating) {
    if (!session || session.ended || !session.revealed) return;
    if (rating !== 0 && rating !== 1 && rating !== 2) return;
    var now = Date.now();
    var id = session.queue[session.idx];
    var prev = state.progress[id] || null;
    var dayKey = SRS.dateKey(now);

    // 保存撤销快照，供「上一个」返回时完整还原（进度、每日统计、打卡、队列）
    if (!session.history) session.history = [];
    session.history.push({
      dayKey: dayKey,
      queue: session.queue.slice(),
      idx: session.idx,
      results: JSON.parse(JSON.stringify(session.results)),
      selected: session.selected,
      checkedIn: session.checkedIn,
      cardId: id,
      prevProgress: prev ? JSON.parse(JSON.stringify(prev)) : null,
      prevDaily: state.daily[dayKey] ? JSON.parse(JSON.stringify(state.daily[dayKey])) : null,
      prevCheckin: state.checkin[dayKey] || null
    });

    var isFirst = !prev;
    // 提前复习卡：已进入复习阶段、但原本到期日在今天之后（due > 今天结束）
    var wasEarly = !!(prev && prev.st === 'review' && prev.due > SRS.endOfDay(now));
    var next = SRS.nextProgress(prev, rating, now);
    state.progress[id] = next;

    var d = ensureDay(now);
    d.r += 1;
    if (isFirst) d.n += 1;
    if (rating === 2) d.ok += 1; else if (rating === 1) d.hard += 1; else d.again += 1;
    if (wasEarly) d.e = (d.e || 0) + 1;
    d.sec += Math.max(0, Math.min(600, Math.round((now - session.shownAt) / 1000)));

    var res = session.results;
    res.total += 1;
    if (isFirst) res.newCount += 1; else res.reviewCount += 1;
    if (wasEarly) res.earlyCount = (res.earlyCount || 0) + 1;
    if (rating === 2) res.ok += 1; else if (rating === 1) res.hard += 1; else res.again += 1;

    // 当天还需巩固（忘记 3 次 / 模糊 2 次）的卡片：随机插回本次队列靠后的位置
    // 至少隔 1 张，也可能直接排到队尾 —— 即“不定什么时候再出现”
    if (next.st === 'learn' || next.st === 'relearn') {
      var minAt = session.idx + 2;
      var maxAt = Math.max(minAt, session.queue.length);
      var insertAt = minAt + Math.floor(Math.random() * (maxAt - minAt + 1));
      session.queue.splice(insertAt, 0, id);
    }
    saveState();

    session.idx += 1;
    if (session.idx >= session.queue.length) {
      finishSession();
    } else {
      session.revealed = false;
      session.selected = null;
      session.shownAt = now;
      renderStudy();
    }
  }

  /** 返回上一个：撤销最近一次评分，并回到那张卡片（答案保持展开，可重新评分） */
  function undoLastRating() {
    if (!session || !session.history || !session.history.length) return;
    var snap = session.history.pop();
    var id = snap.cardId;

    // 还原该卡片进度（新卡则删除记录）
    if (snap.prevProgress) state.progress[id] = snap.prevProgress;
    else delete state.progress[id];

    // 还原当天统计与打卡
    if (snap.prevDaily) state.daily[snap.dayKey] = snap.prevDaily;
    else delete state.daily[snap.dayKey];
    if (snap.prevCheckin) state.checkin[snap.dayKey] = snap.prevCheckin;
    else delete state.checkin[snap.dayKey];

    // 还原会话位置与队列（包括撤销“随机插回队列”的那张卡）
    session.queue = snap.queue.slice();
    session.idx = snap.idx;
    session.results = snap.results;
    session.ended = false;
    session.checkedIn = false;
    session.revealed = true;
    session.selected = snap.selected || null;
    session.shownAt = Date.now();

    document.body.classList.add('study-open');
    var root = $('#study-root');
    root.classList.remove('hidden');
    saveState(false);
    updateHeaderSync();
    renderStudy();
    scrollAnswerIntoView();
  }

  function finishSession() {
    session.ended = true;
    var now = Date.now();
    var newly = maybeCheckIn(now);
    session.checkedIn = newly || !!state.checkin[SRS.dateKey(now)];
    saveState();
    updateHeaderSync();
    renderStudySummary();
  }

  function renderStudySummary() {
    var root = $('#study-root');
    if (!session) return;
    var res = session.results;
    var now = Date.now();
    var ps = planStats(now);
    var elapsed = Math.max(0, Math.round((now - session.startedAt) / 1000));
    var acc = res.total ? Math.round(res.ok / res.total * 100) : 0;
    var checked = session.checkedIn || !!state.checkin[SRS.dateKey(now)];
    var title;
    if (ps.planDone) title = checked ? '今日打卡成功' : '今日任务完成';
    else title = '本轮学习完成';
    var canExtra = ps.planDone && ps.availNew > 0;
    var sub = ps.planDone
      ? '今天该复习的卡片都处理完了，明天记得回来。'
      : '本轮卡片已答完，今日还有未完成任务，可以继续学习。';

    root.innerHTML =
      '<div class="study-screen summary-screen">' +
        '<div class="summary-wrap">' +
          '<div class="summary-badge' + (ps.planDone ? ' done' : '') + '">' + (ps.planDone ? '✓ 打卡' : '✓ 完成') + '</div>' +
          '<h2>' + title + '</h2>' +
          '<p class="summary-sub">' + sub + '</p>' +
          '<div class="summary-stats">' +
            '<div><span>新学</span><strong>' + res.newCount + '</strong><small>张</small></div>' +
            '<div><span>复习作答</span><strong>' + (res.total - res.newCount) + '</strong><small>次</small></div>' +
            '<div><span>认识率</span><strong>' + acc + '</strong><small>%</small></div>' +
            '<div><span>用时</span><strong class="sum-time">' + formatDuration(elapsed) + '</strong></div>' +
          '</div>' +
          '<div class="summary-breakdown">认识 ' + res.ok + ' · 模糊 ' + res.hard + ' · 忘记 ' + res.again + (res.earlyCount ? ' · 提前复习 ' + res.earlyCount + ' 次' : '') + '</div>' +
          '<div class="summary-actions">' +
            (canExtra ? '<button type="button" class="btn btn-ghost btn-block" data-action="extra-new-study" data-n="10">再学 10 张新卡</button>' : '') +
            (!ps.planDone ? '<button type="button" class="btn btn-primary btn-block" data-action="resume-study">继续学习今日任务</button>' : '') +
            ((session.history && session.history.length) ? '<button type="button" class="btn btn-ghost btn-block" data-action="prev-card">← 返回上一个（撤销上一次评分）</button>' : '') +
            '<button type="button" class="btn btn-primary btn-block" data-action="close-study">返回首页</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function handleCloseStudy() {
    if (!session || session.ended || session.results.total === 0) { closeStudy(); return; }
    confirmDialog('结束本轮学习？', '已答过的卡片进度会保存，未学的卡片留在今日任务里。', '结束学习', false).then(function (ok) {
      if (ok) closeStudy();
    });
  }

  // ------------------------------------------------------------------ 同步动作
  function backupLocalState() {
    try {
      var ts = Date.now();
      localStorage.setItem('ber.backup.' + ts, JSON.stringify({ savedAt: ts, state: state }));
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('ber.backup.') === 0) keys.push(k);
      }
      keys.sort();
      while (keys.length > 3) localStorage.removeItem(keys.shift());
    } catch (e) {}
  }

  function handleSaveToken() {
    var input = $('#token-input');
    var token = (input ? input.value : tokenDraft || '').trim();
    var cfg = Sync.loadConfig();
    if (!token) {
      if (cfg.token) toast('Token 已经保存过了；如需更换请粘贴新的 Token', 'info');
      else toast('请先粘贴 GitHub Token', 'error');
      return;
    }
    if (syncBusy) return;
    syncBusy = 'token';
    renderSettings();
    Sync.verifyToken(token).then(function (info) {
      var prev = Sync.loadConfig();
      var next;
      if (prev.token && prev.token === token) next = Object.assign({}, prev);
      else next = {};
      next.token = token;
      if (info.login) next.login = info.login;
      Sync.saveConfig(next);
      tokenDraft = '';
      syncBusy = '';
      updateHeaderSync();
      renderSettings();
      toast('Token 验证成功并已保存' + (next.login ? '（@' + next.login + '）' : ''), 'success');
    }).catch(function (err) {
      syncBusy = '';
      renderSettings();
      showInfoModal('验证失败', esc(err && err.message ? err.message : String(err)));
    });
  }

  function handleClearToken() {
    var cfg = Sync.loadConfig();
    if (!cfg.token) return;
    confirmDialog('清除云同步 Token？', '只会移除本机保存的 Token，学习进度仍保留在本机；GitHub 上的 Gist 不会被删除。', '清除 Token', true).then(function (ok) {
      if (!ok) return;
      Sync.clearConfig();
      tokenDraft = '';
      updateHeaderSync();
      renderSettings();
      toast('已清除本机保存的 Token', 'info');
    });
  }

  function handleUpload() {
    var cfg = Sync.loadConfig();
    if (!cfg.token || syncBusy) return;
    syncBusy = 'upload';
    renderSettings();
    var remote = null;
    Sync.download(cfg.token, cfg).then(function (r) {
      remote = r;
      // download 已经顺带定位过 gist，这里把结果传给 upload，避免重复翻页查找
      var located = { gist: remote ? remote.gist : null };
      if (!remote) return Sync.upload(cfg.token, cfg, state, located);
      var remoteAt = (remote.envelope.state && remote.envelope.state.updatedAt) || remote.envelope.exportedAt || 0;
      if (remoteAt > (cfg.lastSyncAt || 0)) {
        // 云端在上次同步后有更新，先提醒
        syncBusy = '';
        renderSettings();
        var rs = Sync.summarize(remote.envelope.state);
        return confirmDialog(
          '云端有更新的记录',
          '云端记录更新于 <b>' + formatDateTime(remoteAt) + '</b>（' + esc(remote.envelope.device || '其他设备') + '，已学 ' + rs.learned + ' 张）。<br>' +
          '继续上传会<b>用本机进度覆盖云端</b>；如果云端是你在另一台设备上学的，建议先「拉取」再上传（本应用不会自动合并）。<br><br>仍要用本机进度覆盖云端吗？',
          '仍然上传', true
        ).then(function (ok) {
          if (!ok) return null;
          syncBusy = 'upload';
          renderSettings();
          return Sync.upload(cfg.token, cfg, state, located);
        });
      }
      return Sync.upload(cfg.token, cfg, state, located);
    }).then(function (res) {
      if (!res) return; // 用户取消或云端已处理
      var next = Sync.loadConfig();
      next.token = cfg.token;
      next.gistId = res.gist.id;
      next.gistUrl = res.gist.html_url;
      next.login = (res.gist.owner && res.gist.owner.login) || cfg.login || next.login || '';
      var now = Date.now();
      next.lastPushAt = now;
      next.lastSyncAt = now;
      Sync.saveConfig(next);
      syncBusy = '';
      updateHeaderSync();
      renderSettings();
      toast('已上传到 GitHub 私密 Gist', 'success');
    }).catch(function (err) {
      syncBusy = '';
      renderSettings();
      showInfoModal('上传失败', esc(err && err.message ? err.message : String(err)));
    });
  }

  function handlePull() {
    var cfg = Sync.loadConfig();
    if (!cfg.token || syncBusy) return;
    syncBusy = 'pull';
    renderSettings();
    Sync.download(cfg.token, cfg).then(function (res) {
      syncBusy = '';
      renderSettings();
      if (!res) {
        return showInfoModal('云端还没有记录', '这个 GitHub 账号下还没有找到「商英记忆」的同步记录。<br>请先在有学习进度的设备上点击「上传到 GitHub」。');
      }
      var remoteState = res.envelope.state;
      var rs = Sync.summarize(remoteState);
      var remoteAt = remoteState.updatedAt || res.envelope.exportedAt || 0;
      var localDirty = hasLocalData() && state.updatedAt > (cfg.lastSyncAt || 0);
      var ls = Sync.summarize(state);
      var html = '<div class="sync-compare">' +
          '<div class="cmp-card"><span class="cmp-label">云端记录</span><strong>已学 ' + rs.learned + ' 张 · 已掌握 ' + rs.mastered + '</strong><span>更新于 ' + formatDateTime(remoteAt) + '</span><span>来自 ' + esc(res.envelope.device || '未知设备') + '</span></div>' +
          '<div class="cmp-card"><span class="cmp-label">本机记录</span><strong>已学 ' + ls.learned + ' 张 · 已掌握 ' + ls.mastered + '</strong><span>更新于 ' + formatDateTime(state.updatedAt) + '</span></div>' +
        '</div>' +
        (localDirty
          ? '<p class="warn-text">本机有尚未上传的改动，拉取会用云端记录覆盖本机。覆盖前会自动在本机保留一份备份。</p>'
          : '<p class="hint">拉取后本机进度将更新为云端记录；本机 Token 和同步设置不受影响。</p>');
      return confirmDialog('从 GitHub 拉取记录？', html, '确认拉取', localDirty).then(function (ok) {
        if (!ok) return;
        backupLocalState();
        var nextState = normalizeState(JSON.parse(JSON.stringify(remoteState)));
        nextState.updatedAt = remoteAt || Date.now();
        state = nextState;
        saveState(false);
        var nextCfg = Sync.loadConfig();
        nextCfg.token = cfg.token;
        nextCfg.gistId = res.gist.id;
        nextCfg.gistUrl = res.gist.html_url;
        var login = (res.gist.owner && res.gist.owner.login) || nextCfg.login || cfg.login || '';
        if (login) nextCfg.login = login;
        var now = Date.now();
        nextCfg.lastPullAt = now;
        nextCfg.lastSyncAt = now;
        Sync.saveConfig(nextCfg);
        applyTheme();
        updateHeaderSync();
        rerenderAll();
        toast('已拉取云端进度', 'success');
      });
    }).catch(function (err) {
      syncBusy = '';
      renderSettings();
      showInfoModal('拉取失败', esc(err && err.message ? err.message : String(err)));
    });
  }

  function exportState() {
    var env = Sync.makeEnvelope(state);
    var blob = new Blob([JSON.stringify(env, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    var url = URL.createObjectURL(blob);
    var d = new Date();
    var stamp = '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());
    a.href = url;
    a.download = '商英记忆-进度-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast('已导出进度文件', 'success');
  }

  function handleImportFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var env;
      try {
        env = Sync.validateEnvelope(JSON.parse(String(reader.result || '')));
      } catch (err) {
        showInfoModal('导入失败', esc(err && err.message ? err.message : String(err)));
        return;
      }
      var rs = Sync.summarize(env.state);
      var ls = Sync.summarize(state);
      var cfg = Sync.loadConfig();
      var dirty = hasLocalData() && state.updatedAt > (cfg.lastSyncAt || 0);
      var remoteAt = env.state.updatedAt || env.exportedAt || 0;
      var html = '<p>文件更新于 <b>' + formatDateTime(remoteAt) + '</b>' + (env.device ? '（' + esc(env.device) + '）' : '') + '，已学 ' + rs.learned + ' 张、已掌握 ' + rs.mastered + ' 张。</p>' +
        '<p>导入会覆盖本机当前进度（本机已学 ' + ls.learned + ' 张）。' + (dirty ? '<b class="warn-text">本机有尚未上传的改动。</b>' : '') + '覆盖前会自动在本机保留备份。</p>';
      confirmDialog('导入进度文件？', html, '确认导入', true).then(function (ok) {
        if (!ok) return;
        backupLocalState();
        var nextState = normalizeState(JSON.parse(JSON.stringify(env.state)));
        nextState.updatedAt = remoteAt || Date.now();
        state = nextState;
        saveState(false);
        applyTheme();
        updateHeaderSync();
        rerenderAll();
        toast('已导入进度文件', 'success');
      });
    };
    reader.readAsText(file, 'utf-8');
  }

  function handleResetProgress() {
    confirmDialog(
      '重置全部学习进度？',
      '会清空本机的学习记录、打卡日历和统计数据，恢复到刚安装的状态（复习范围、每日新卡、外观、GitHub Token 保留）。<br><b>此操作不可撤销</b>，也不会删除 GitHub 上的旧记录；重置后请不要在旧设备上点「上传」，否则会覆盖云端。',
      '确认重置', true
    ).then(function (ok) {
      if (!ok) return;
      var keep = Object.assign({}, state.settings);
      var now = Date.now();
      state = { v: 1, updatedAt: now, createdAt: now, settings: keep, progress: {}, daily: {}, checkin: {} };
      saveState();
      session = null;
      libraryDeckId = null;
      document.body.classList.remove('study-open');
      var root = $('#study-root');
      root.classList.add('hidden'); root.innerHTML = '';
      updateHeaderSync();
      rerenderAll();
      toast('学习进度已重置', 'info');
    });
  }

  // ------------------------------------------------------------------ 设置 / 范围修改
  function setScope(scope) {
    if (scope !== 'all' && !deckById[scope] && !sectionById[scope]) return;
    if (state.settings.scope === scope) return;
    state.settings.scope = scope;
    var newly = maybeCheckIn(Date.now());
    saveState();
    updateHeaderSync();
    renderTab(currentTab);
    toast('复习范围已切换为「' + scopeLabel(scope) + '」' + (newly ? '，今日任务已完成并打卡' : ''), 'success');
  }
  function applyDailyChange(n) {
    n = normalizeDailyNew(n);
    if (state.settings.dailyNew === n) return false;
    state.settings.dailyNew = n;
    if (n > 0) lastFiniteDaily = n;
    var newly = maybeCheckIn(Date.now());
    saveState();
    updateHeaderSync();
    toast('每日新卡已设为 ' + (n === 0 ? '不限' : n + ' 张') + (newly ? '，今日任务已完成并打卡' : ''), 'success');
    return true;
  }
  // 勾选 / 取消「不限」：即时生效并重绘
  function toggleDailyUnlimited(checked) {
    var n = checked ? 0 : (lastFiniteDaily > 0 ? lastFiniteDaily : 20);
    applyDailyChange(n);
    renderTab(currentTab);
  }
  // 手动输入数量：失焦或回车后生效（数字校验）
  function applyDailyNumberInput(el) {
    var raw = String(el.value == null ? '' : el.value).trim();
    var n = parseInt(raw, 10);
    if (!isFinite(n) || n < 1) {
      toast('请输入大于 0 的整数（例如 20）', 'error');
      // 延迟重绘，恢复为当前已保存的数量（避免吞掉紧接着的点击）
      setTimeout(function () { renderTab(currentTab); }, 30);
      return;
    }
    if (n > 100000) n = 100000;
    applyDailyChange(n);
    // 延迟重绘：先让紧接着点击「开始学习」等按钮的 click 完成，再刷新首页数字 / 提示
    setTimeout(function () {
      if (currentTab === 'home' || currentTab === 'settings') renderTab(currentTab);
    }, 40);
  }

  // ------------------------------------------------------------------ 路由 / 渲染
  function renderTab(tab) {
    if (tab === 'home') renderHome();
    else if (tab === 'library') renderLibrary();
    else if (tab === 'stats') renderStats();
    else if (tab === 'settings') renderSettings();
  }
  function rerenderAll() {
    updateHeaderSync();
    renderTab(currentTab);
  }
  function showTab(tab) {
    if (['home', 'library', 'stats', 'settings'].indexOf(tab) < 0) tab = 'home';
    currentTab = tab;
    if (tab !== 'library') libraryDeckId = null;
    $all('.view').forEach(function (v) { v.classList.add('hidden'); });
    var view = $('#view-' + tab);
    if (view) view.classList.remove('hidden');
    $all('.nav-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.tab === tab); });
    renderTab(tab);
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ 事件绑定（全局委托）
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    var action = el.dataset.action;
    switch (action) {
      case 'switch-tab': if (el.dataset.tab === 'library') libraryDeckId = null; showTab(el.dataset.tab); break;
      case 'goto-settings': showTab('settings'); break;
      case 'start': if (!session) startSession(); break;
      case 'extra-new': startSession({ extraNew: parseInt(el.dataset.n, 10) || 10 }); break;
      case 'set-scope': setScope(el.dataset.scope); break;
      case 'open-deck': libraryDeckId = el.dataset.deck; renderTab('library'); window.scrollTo(0, 0); break;
      case 'back-library': libraryDeckId = null; renderTab('library'); window.scrollTo(0, 0); break;
      case 'reveal': revealCurrent(); break;
      case 'pick-option': pickOption(el.dataset.key); break;
      case 'reset-mcq': resetMcqChoice(); break;
      case 'rate': rateCurrent(parseInt(el.dataset.rating, 10)); break;
      case 'prev-card': undoLastRating(); break;
      case 'close-study': handleCloseStudy(); break;
      case 'extra-new-study': startSession({ extraNew: parseInt(el.dataset.n, 10) || 10 }); break;
      case 'resume-study': startSession(); break;
      case 'save-token': handleSaveToken(); break;
      case 'clear-token': handleClearToken(); break;
      case 'upload': handleUpload(); break;
      case 'pull': handlePull(); break;
      case 'export': exportState(); break;
      case 'import': { var f = $('#import-file'); if (f) f.click(); break; }
      case 'reset-progress': handleResetProgress(); break;
    }
  });

  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el) return;
    if (el.id === 'home-scope' || el.id === 'set-scope') setScope(el.value);
    else if (el.id === 'home-daily-unlimited' || el.id === 'set-daily-unlimited') toggleDailyUnlimited(el.checked);
    else if (el.id === 'home-daily' || el.id === 'set-daily') applyDailyNumberInput(el);
    else if (el.id === 'set-theme') {
      state.settings.theme = (el.value === 'light' || el.value === 'dark') ? el.value : 'auto';
      saveState();
      applyTheme();
      updateHeaderSync();
      toast('外观已更新', 'info');
    } else if (el.id === 'import-file') {
      handleImportFile(el.files && el.files[0]);
      el.value = '';
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'token-input') tokenDraft = e.target.value;
  });

  document.addEventListener('keydown', function (e) {
    var el = e.target;
    if (el && el.classList && el.classList.contains('daily-input') && e.key === 'Enter') {
      e.preventDefault();
      el.blur();
      // 某些浏览器里 Enter + blur 不一定触发 change，这里直接应用一次（重复调用无副作用）
      applyDailyNumberInput(el);
    }
  });

  document.addEventListener('keydown', function (e) {
    var modalRoot = $('#modal-root');
    if (modalRoot && modalRoot.classList.contains('open')) return;
    if (!session) return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Backspace' && session.history && session.history.length) {
      e.preventDefault();
      undoLastRating();
      return;
    }
    if (session.ended) return;
    if (!session.revealed) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); revealCurrent(); }
    } else {
      if (e.key === '1') { e.preventDefault(); rateCurrent(0); }
      else if (e.key === '2') { e.preventDefault(); rateCurrent(1); }
      else if (e.key === '3') { e.preventDefault(); rateCurrent(2); }
    }
  });

  function bindStatic() {
    var themeBtn = $('#theme-toggle');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        var cur = resolveTheme();
        state.settings.theme = cur === 'dark' ? 'light' : 'dark';
        saveState();
        applyTheme();
        updateHeaderSync();
        if (currentTab === 'settings') renderSettings();
      });
    }
  }

  // ------------------------------------------------------------------ 启动
  function init() {
    applyTheme();
    bindStatic();
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var onMq = function () {
        if ((state.settings.theme || 'auto') === 'auto') applyTheme();
      };
      if (mq.addEventListener) mq.addEventListener('change', onMq);
      else if (mq.addListener) mq.addListener(onMq);
    }
    if (maybeCheckIn(Date.now())) saveState();
    updateHeaderSync();
    showTab('home');
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
