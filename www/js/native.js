/* 简账 · 安卓真机原生能力适配（Capacitor 6：系统分享导出 + 物理返回键；浏览器端静默降级） */
(function () {
  var L = window.Ledger = window.Ledger || {};
  var lastBackAt = 0;

  function plugins() {
    return (window.Capacitor && window.Capacitor.Plugins) || {};
  }

  L.Native = {
    isNative: function () {
      return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    },

    /* 导出文件：安卓走 Filesystem(CACHE) + Share 系统分享；浏览器走 Blob 下载 */
    exportFile: function (filename, content, mime) {
      var p = plugins();
      if (p.Filesystem && p.Share && typeof p.Filesystem.writeFile === 'function' && typeof p.Share.share === 'function') {
        return p.Filesystem.writeFile({
          path: filename,
          data: content,
          directory: 'CACHE',
          encoding: 'utf8'
        }).then(function (res) {
          var uri = res && res.uri;
          if (uri) return uri;
          if (typeof p.Filesystem.getUri === 'function') {
            return p.Filesystem.getUri({ path: filename, directory: 'CACHE' }).then(function (u) { return u.uri; });
          }
          return '';
        }).then(function (uri) {
          return p.Share.share({
            title: filename,
            text: '简账数据导出：' + filename,
            url: uri,
            dialogTitle: '分享或保存文件'
          });
        });
      }

      // 纯浏览器环境静默降级
      try {
        var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8;' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      } catch (e) {}
      return Promise.resolve();
    },

    /* 安卓物理/侧滑返回键：优先关弹窗，首页 2 秒内连按两次退出 */
    initBackButton: function (closeTopModalFn, showToastFn) {
      var p = plugins();
      if (!p.App || typeof p.App.addListener !== 'function') return;
      p.App.addListener('backButton', function () {
        if (typeof closeTopModalFn === 'function' && closeTopModalFn()) {
          return;
        }
        var now = Date.now();
        if (now - lastBackAt < 2000) {
          if (typeof p.App.exitApp === 'function') p.App.exitApp();
        } else {
          lastBackAt = now;
          if (typeof showToastFn === 'function') showToastFn('再按一次退出简账');
        }
      });
    }
  };
})();
