/*
 * GitHub Gist 手动云同步
 * ------------------------------------------------------------
 * - 学习记录保存在 JSON（gist 文件名固定为 business-english-review-progress.json）
 * - Token 只保存在当前浏览器的 localStorage（键 ber.sync.v1），不会写进记录、不会上传
 * - 所有上传 / 拉取都由用户手动点击触发，没有任何自动同步
 * - 第一次上传会自动创建一个 secret gist；新设备粘贴同一个 Token 后即可「拉取」
 * - 也兼容 classic token（勾选 gist）与 fine-grained token（Gists: Read and write）
 */
(function (global) {
  'use strict';

  var API = 'https://api.github.com';
  var FILE_NAME = 'business-english-review-progress.json';
  var GIST_DESC = '商英记忆 · 商务英语期末复习进度（手动同步）';
  var SYNC_KEY = 'ber.sync.v1';
  var APP_ID = 'business-english-review';
  var SCHEMA = 1;

  function loadConfig() {
    try {
      var cfg = JSON.parse(localStorage.getItem(SYNC_KEY) || '{}');
      return (cfg && typeof cfg === 'object') ? cfg : {};
    } catch (e) {
      return {};
    }
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(SYNC_KEY, JSON.stringify(cfg || {}));
    } catch (e) {
      throw new Error('无法写入浏览器存储，请检查是否处于无痕模式');
    }
  }

  function clearConfig() {
    try { localStorage.removeItem(SYNC_KEY); } catch (e) {}
  }

  function deviceName() {
    var ua = (navigator.userAgent || '');
    var os = '设备';
    if (/iPhone/.test(ua)) os = 'iPhone';
    else if (/iPad/.test(ua)) os = 'iPad';
    else if (/Android/.test(ua)) os = 'Android';
    else if (/Windows/.test(ua)) os = 'Windows';
    else if (/Macintosh|Mac OS/.test(ua)) os = 'Mac';
    else if (/Linux/.test(ua)) os = 'Linux';
    var br = '浏览器';
    if (/Edg\//.test(ua)) br = 'Edge';
    else if (/OPR\//.test(ua)) br = 'Opera';
    else if (/Chrome\//.test(ua)) br = 'Chrome';
    else if (/Firefox\//.test(ua)) br = 'Firefox';
    else if (/Safari\//.test(ua)) br = 'Safari';
    return os + ' · ' + br;
  }

  function makeEnvelope(state) {
    return {
      app: APP_ID,
      schema: SCHEMA,
      exportedAt: Date.now(),
      device: deviceName(),
      state: state
    };
  }

  function validateEnvelope(env) {
    if (!env || typeof env !== 'object') throw new Error('记录格式不正确');
    if (env.app !== APP_ID) throw new Error('这不是「商英记忆」的进度文件');
    if (!env.state || typeof env.state !== 'object' || !env.state.progress || typeof env.state.progress !== 'object') {
      throw new Error('记录内容不完整');
    }
    return env;
  }

  function summarize(state) {
    var progress = (state && state.progress) || {};
    var daily = (state && state.daily) || {};
    var checkin = (state && state.checkin) || {};
    var learned = 0, mastered = 0;
    for (var id in progress) {
      if (!Object.prototype.hasOwnProperty.call(progress, id)) continue;
      var p = progress[id];
      if (!p) continue;
      learned++;
      if (p.st === 'review' && (p.ivl || 0) >= 7) mastered++;
    }
    var ratings = 0;
    for (var k in daily) {
      if (Object.prototype.hasOwnProperty.call(daily, k) && daily[k]) ratings += (daily[k].r || 0);
    }
    return {
      learned: learned,
      mastered: mastered,
      ratings: ratings,
      checkinDays: Object.keys(checkin).length,
      updatedAt: (state && state.updatedAt) || 0
    };
  }

  function apiError(res, data) {
    if (res.status === 401) return new Error('GitHub Token 无效或已过期（401），请重新生成并保存');
    if (res.status === 403) {
      var m = (data && data.message) ? data.message : '';
      return new Error('GitHub 拒绝访问（403）' + (m ? '：' + m : '，请确认 Token 有 Gist 读写权限'));
    }
    if (res.status === 404) {
      var e404 = new Error('云端记录不存在（404）');
      e404.status = 404;
      return e404;
    }
    if (res.status === 422) return new Error('GitHub 无法处理请求（422），请稍后重试');
    return new Error((data && data.message) ? ('GitHub 请求失败：' + data.message) : ('GitHub 请求失败（' + res.status + '）'));
  }

  function request(token, path, options) {
    options = options || {};
    var headers = {
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (options.body) headers['Content-Type'] = 'application/json';
    return fetch(API + path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body || undefined,
      cache: 'no-store'
    }).catch(function () {
      throw new Error('网络连接失败，请检查网络后重试');
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) {}
        if (!res.ok) throw apiError(res, data);
        return data;
      });
    });
  }

  /** 验证 Token 是否可用于 Gist 读写，并尽量读取用户名 */
  function verifyToken(token) {
    token = (token || '').trim();
    if (!token) return Promise.reject(new Error('请先粘贴 GitHub Token'));
    return request(token, '/gists?per_page=1').then(function () {
      return request(token, '/user').then(function (u) {
        return { login: (u && u.login) || '' };
      }).catch(function () {
        return { login: '' };
      });
    });
  }

  function findGist(token, cfg) {
    cfg = cfg || {};
    var byId = Promise.resolve(null);
    if (cfg.gistId) {
      byId = request(token, '/gists/' + encodeURIComponent(cfg.gistId)).then(function (g) {
        if (g && g.files && g.files[FILE_NAME]) return g;
        return null;
      }).catch(function (err) {
        if (err && err.status === 404) return null;
        throw err;
      });
    }
    return byId.then(function (g) {
      if (g) return g;
      // 依次翻页查找文件名匹配的 gist（最多 5 页 = 500 个）
      function scan(page) {
        if (page > 5) return null;
        return request(token, '/gists?per_page=100&page=' + page).then(function (list) {
          if (!Array.isArray(list) || !list.length) return null;
          var hit = null;
          for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].files && list[i].files[FILE_NAME]) { hit = list[i]; break; }
          }
          if (hit) {
            return request(token, '/gists/' + encodeURIComponent(hit.id));
          }
          if (list.length < 100) return null;
          return scan(page + 1);
        });
      }
      return scan(1);
    });
  }

  /** 拉取云端记录；没有找到返回 null */
  function download(token, cfg) {
    token = (token || '').trim();
    if (!token) return Promise.reject(new Error('请先保存 GitHub Token'));
    return findGist(token, cfg).then(function (gist) {
      if (!gist) return null;
      var file = gist.files[FILE_NAME];
      var getContent = Promise.resolve(file.content || '');
      if (file.truncated || !file.content) {
        if (!file.raw_url) return Promise.reject(new Error('云端文件内容读取失败'));
        getContent = fetch(file.raw_url, { headers: { 'Authorization': 'Bearer ' + token }, cache: 'no-store' })
          .then(function (r) {
            if (!r.ok) throw new Error('读取云端文件失败（' + r.status + '）');
            return r.text();
          })
          .catch(function () { throw new Error('读取云端文件失败，请检查网络'); });
      }
      return getContent.then(function (text) {
        var env;
        try { env = JSON.parse(text); } catch (e) { throw new Error('云端文件不是有效的 JSON'); }
        validateEnvelope(env);
        return { gist: gist, envelope: env };
      });
    });
  }

  /**
   * 上传本地记录（存在则更新，不存在则创建 secret gist）
   * opts.gist 可选：已经定位到的 gist 对象（或显式 null 表示已查找过、云端不存在），
   * 传入可避免重复翻页查找。
   */
  function upload(token, cfg, state, opts) {
    token = (token || '').trim();
    if (!token) return Promise.reject(new Error('请先保存 GitHub Token'));
    opts = opts || {};
    var envelope = makeEnvelope(state);
    var content = JSON.stringify(envelope, null, 1);
    var located = ('gist' in opts) ? Promise.resolve(opts.gist) : findGist(token, cfg);
    return located.then(function (gist) {
      if (gist) {
        return request(token, '/gists/' + encodeURIComponent(gist.id), {
          method: 'PATCH',
          body: JSON.stringify({
            description: GIST_DESC,
            files: (function () { var f = {}; f[FILE_NAME] = { content: content }; return f; })()
          })
        });
      }
      return request(token, '/gists', {
        method: 'POST',
        body: JSON.stringify({
          description: GIST_DESC,
          public: false,
          files: (function () { var f = {}; f[FILE_NAME] = { content: content }; return f; })()
        })
      });
    }).then(function (gist) {
      return { gist: gist, envelope: envelope };
    });
  }

  global.Sync = {
    FILE_NAME: FILE_NAME,
    SYNC_KEY: SYNC_KEY,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    clearConfig: clearConfig,
    deviceName: deviceName,
    makeEnvelope: makeEnvelope,
    validateEnvelope: validateEnvelope,
    summarize: summarize,
    verifyToken: verifyToken,
    download: download,
    upload: upload
  };
})(window);
