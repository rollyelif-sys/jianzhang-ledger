/* 简账 · WebDAV 云同步模块（独立配置存储，支持 CapacitorHttp 原生直连适配） */
(function () {
  var L = window.Ledger = window.Ledger || {};
  var CFG_KEY = 'mini_ledger_webdav_cfg';
  var CORS_MSG = '纯网页预览受浏览器跨域限制，打包安装为安卓 APK 后即可直接连接坚果云';

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function localNowStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
      pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function encodeBasic(user, pass) {
    var str = user + ':' + pass;
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return 'Basic ' + btoa(bin);
  }

  function joinUrl(server, path) {
    var s = String(server || '').trim().replace(/\/+$/, '');
    var p = String(path || '').trim().replace(/^\/+/, '');
    return p ? (s + '/' + p) : (s + '/');
  }

  function getCapacitorHttp() {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp) || null;
  }

  function request(method, url, headers, body) {
    var capHttp = getCapacitorHttp();
    if (capHttp && typeof capHttp.request === 'function') {
      var opt = {
        method: method,
        url: url,
        headers: headers || {},
        responseType: 'text',
        connectTimeout: 15000,
        readTimeout: 30000
      };
      if (body !== undefined && body !== null) opt.data = body;
      return capHttp.request(opt).then(function (res) {
        return {
          status: res.status,
          text: typeof res.data === 'string' ? res.data : JSON.stringify(res.data)
        };
      });
    }

    var fetchOpt = { method: method, headers: headers || {}, mode: 'cors' };
    if (body !== undefined && body !== null) fetchOpt.body = body;
    var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    var timer = 0;
    if (ctrl) {
      fetchOpt.signal = ctrl.signal;
      timer = setTimeout(function () { ctrl.abort(); }, 30000);
    }
    return fetch(url, fetchOpt).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.text().then(function (txt) {
        return { status: res.status, text: txt };
      });
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') {
        throw new Error('请求超时，请检查网络连接');
      }
      var msg = (err && err.message) || '';
      if (err instanceof TypeError || /fetch|network|cors|load failed/i.test(msg)) {
        throw new Error(CORS_MSG);
      }
      throw err;
    });
  }

  function assertAuth(cfg) {
    if (!cfg.server || !cfg.user || !cfg.pass) {
      throw new Error('请先填写服务器地址、账号和应用密码');
    }
  }

  function checkStatus(status, okList, actionName) {
    if (okList.indexOf(status) !== -1) return;
    if (status === 401 || status === 403) throw new Error('账号或应用密码错误（' + status + '）');
    if (status === 404) throw new Error('云端路径或备份文件不存在（404）');
    throw new Error(actionName + '失败，HTTP 状态码：' + status);
  }

  var WebDAV = L.WebDAV = {
    CORS_MSG: CORS_MSG,

    defaultConfig: function () {
      return {
        server: 'https://dav.jianguoyun.com/dav/',
        user: '',
        pass: '',
        path: '/JianZhang/ledger_backup.json',
        lastSync: ''
      };
    },

    loadConfig: function () {
      var def = WebDAV.defaultConfig();
      try {
        var raw = localStorage.getItem(CFG_KEY);
        if (!raw) return def;
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            server: parsed.server || def.server,
            user: parsed.user || '',
            pass: parsed.pass || '',
            path: parsed.path || def.path,
            lastSync: parsed.lastSync || ''
          };
        }
      } catch (e) {}
      return def;
    },

    saveConfig: function (cfg) {
      try {
        localStorage.setItem(CFG_KEY, JSON.stringify({
          server: String(cfg.server || '').trim(),
          user: String(cfg.user || '').trim(),
          pass: String(cfg.pass || ''),
          path: String(cfg.path || '').trim() || '/JianZhang/ledger_backup.json',
          lastSync: cfg.lastSync || ''
        }));
      } catch (e) {}
    },

    testConnection: function (cfg) {
      try { assertAuth(cfg); } catch (e) { return Promise.reject(e); }
      var url = joinUrl(cfg.server, '');
      var headers = { Authorization: encodeBasic(cfg.user, cfg.pass) };
      return request('HEAD', url, headers, null).then(function (res) {
        checkStatus(res.status, [200, 204, 207, 405], '连接测试');
        return true;
      });
    },

    upload: function (cfg, jsonStr) {
      try { assertAuth(cfg); } catch (e) { return Promise.reject(e); }
      var url = joinUrl(cfg.server, cfg.path);
      var headers = {
        Authorization: encodeBasic(cfg.user, cfg.pass),
        'Content-Type': 'application/json; charset=utf-8'
      };
      return request('PUT', url, headers, jsonStr).then(function (res) {
        if (res.status === 404 || res.status === 409) {
          throw new Error('云端目录不存在（' + res.status + '），请先在坚果云网页端手动创建对应文件夹（如 JianZhang），或修改备份路径');
        }
        checkStatus(res.status, [200, 201, 204], '上传备份');
        cfg.lastSync = localNowStr();
        WebDAV.saveConfig(cfg);
        return cfg.lastSync;
      });
    },

    download: function (cfg) {
      try { assertAuth(cfg); } catch (e) { return Promise.reject(e); }
      var url = joinUrl(cfg.server, cfg.path);
      var headers = { Authorization: encodeBasic(cfg.user, cfg.pass) };
      return request('GET', url, headers, null).then(function (res) {
        checkStatus(res.status, [200], '拉取备份');
        return res.text;
      });
    }
  };
})();
