/* 简账 · UI 渲染、220° 生活费仪表盘、双入口备份、WebDAV 同步与分类管理 */
(function () {
  var L = window.Ledger, C = L.Categories, S = L.Store, CH = L.Charts, DAV = L.WebDAV, NAT = L.Native;
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  var now = new Date();
  var curYear = now.getFullYear(), curMonth = now.getMonth() + 1;
  var filterType = 'all', filterCat = null, mergedOtherIds = [], searchQuery = '', mview = 'list';
  var editingId = null, formType = 'expense', formCat = 'food';
  var cmType = 'expense', cmEditId = null, cmIcon = 'utensils', cmColorIdx = 0;
  var toastTimer = 0;

  function curYM() { return curYear + '-' + pad2(curMonth); }
  function isMobile() { return window.innerWidth < 900; }

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function renderAll() {
    var ym = curYM();
    $('monthLabel').textContent = curYear + '年' + curMonth + '月';
    $('workspace').dataset.mview = mview;
    document.querySelectorAll('.dock-tab').forEach(function (b) { b.classList.toggle('active', b.dataset.mview === mview); });

    var stats = S.monthStats(ym);
    $('sumIncome').textContent = '+' + S.formatCents(stats.incomeCents);
    $('sumBalance').textContent = (stats.balanceCents < 0 ? '-' : '') + S.formatCents(stats.balanceCents);

    renderLivingGauge(ym, stats.expenseCents);
    var donutRes = CH.renderDonut($('donutWrap'), stats.byCat, stats.expenseCents, filterCat);
    mergedOtherIds = donutRes.mergedIds || [];
    CH.renderBar($('barWrap'), ym, stats.byDay);
    $('barTip').textContent = '点击柱子查看详情';

    var hint = $('chartFilterHint');
    if (filterCat) {
      var label = filterCat === '__merged_other__' ? '其他合并类' : C.get(filterCat).name;
      hint.textContent = '筛选: ' + label + ' ✕';
      hint.classList.remove('hidden');
    } else {
      hint.classList.add('hidden');
    }

    renderList(stats.list);
  }

  function renderLivingGauge(ym, expenseCents) {
    var budgetC = S.getBudgetCents(ym);
    var today = new Date();
    var isCurrentMonth = (today.getFullYear() === curYear && today.getMonth() + 1 === curMonth);
    var daysInMonth = new Date(curYear, curMonth, 0).getDate();
    var todayDate = today.getDate();

    CH.renderGauge({
      budgetCents: budgetC, expenseCents: expenseCents,
      isCurrentMonth: isCurrentMonth, todayDate: todayDate, daysInMonth: daysInMonth
    });

    var gLabel = $('gaugeLabel'), gNum = $('gaugeMainNum'), gSub = $('gaugeSub');
    $('livingBudgetVal').textContent = budgetC > 0 ? S.formatCents(budgetC) : '未设置';
    $('livingUsedVal').textContent = S.formatCents(expenseCents);

    if (budgetC <= 0) {
      gLabel.textContent = '本月已用生活费'; gLabel.classList.remove('over');
      gNum.textContent = S.formatCents(expenseCents); gNum.classList.remove('over');
      gSub.innerHTML = '<button id="guideSetBudgetBtn" class="gauge-guide-btn" type="button">点击设置预计生活费 ›</button>';
      return;
    }

    var remC = budgetC - expenseCents;
    if (remC < 0) {
      gLabel.textContent = '本月已超支'; gLabel.classList.add('over');
      gNum.textContent = S.formatCents(-remC); gNum.classList.add('over');
    } else {
      gLabel.textContent = '本月剩余生活费'; gLabel.classList.remove('over');
      gNum.textContent = S.formatCents(remC); gNum.classList.remove('over');
    }

    if (isCurrentMonth) {
      var daysLeft = Math.max(1, daysInMonth - todayDate + 1);
      var dailyAvail = remC > 0 ? Math.floor(remC / daysLeft) : 0;
      gSub.textContent = '剩 ' + daysLeft + ' 天 · 日均可用 ' + S.formatCents(dailyAvail);
    } else {
      var pct = Math.round(expenseCents / budgetC * 100);
      var dailyUsed = Math.round(expenseCents / daysInMonth);
      gSub.textContent = '已用 ' + pct + '% · 当月日均支出 ' + S.formatCents(dailyUsed);
    }
  }

  function renderList(list) {
    var q = searchQuery.trim().toLowerCase();
    var filtered = list.filter(function (t) {
      if (filterType !== 'all' && t.type !== filterType) return false;
      if (filterCat === '__merged_other__') {
        if (t.type !== 'expense' || mergedOtherIds.indexOf(t.category) === -1) return false;
      } else if (filterCat && t.category !== filterCat) {
        return false;
      }
      if (q) {
        var cname = C.get(t.category).name.toLowerCase();
        var note = (t.note || '').toLowerCase();
        if (cname.indexOf(q) === -1 && note.indexOf(q) === -1) return false;
      }
      return true;
    });

    var af = $('activeFilterBar');
    if (filterCat) {
      var fn = filterCat === '__merged_other__' ? '其他合并分类' : C.get(filterCat).name;
      af.innerHTML = '<span>当前仅看：<strong>' + esc(fn) + '</strong></span><button class="link-btn" id="clearCatFilterBtn" type="button">清除筛选</button>';
      af.classList.remove('hidden');
    } else {
      af.classList.add('hidden');
    }

    var box = $('txList');
    if (!filtered.length) {
      var emptyBtns = S.data.transactions.length === 0
        ? '<div class="empty-btns"><button class="black-pill" id="emptyAddBtn" type="button">+ 记第一笔</button><button class="ghost-pill" id="emptySeedBtn" type="button">载入示例账单</button></div>'
        : '<div class="empty-btns"><button class="black-pill" id="emptyAddBtn" type="button">+ 记一笔</button></div>';
      box.innerHTML = '<div class="empty-state"><p>' + (S.data.transactions.length === 0 ? '还没有任何账单，记录第一笔或载入示例看看效果吧' : '当前筛选条件下没有账单') + '</p>' + emptyBtns + '</div>';
      return;
    }

    var groups = [], gMap = {};
    filtered.forEach(function (t) {
      if (!gMap[t.date]) { gMap[t.date] = { date: t.date, items: [], outC: 0, incC: 0 }; groups.push(gMap[t.date]); }
      gMap[t.date].items.push(t);
      if (t.type === 'expense') gMap[t.date].outC += t.amountCents;
      else gMap[t.date].incC += t.amountCents;
    });

    box.innerHTML = groups.map(function (g) {
      var dSum = [];
      if (g.outC > 0) dSum.push('支 ' + S.formatCents(g.outC));
      if (g.incC > 0) dSum.push('收 ' + S.formatCents(g.incC));
      var rows = g.items.map(function (t) {
        var meta = C.get(t.category);
        var sign = t.type === 'income' ? '+' : '-';
        return '<div class="tx-row" data-edit-id="' + t.id + '">' +
          '<div class="cat-ic" style="background:' + meta.bg + '">' + C.iconHTML(meta.id, 18) + '</div>' +
          '<div class="tx-mid"><div class="tx-cat">' + esc(meta.name) + '</div>' + (t.note ? '<div class="tx-note">' + esc(t.note) + '</div>' : '') + '</div>' +
          '<div class="tx-amt ' + t.type + '">' + sign + S.formatCents(t.amountCents) + '</div>' +
        '</div>';
      }).join('');
      return '<div class="day-group"><div class="day-head"><span>' + g.date + '</span><span>' + dSum.join(' · ') + '</span></div>' + rows + '</div>';
    }).join('');
  }

  /* ---------------- 记账弹窗 & 手机计算器键盘 ---------------- */
  function renderCatGrid() {
    var cats = C.list(formType);
    if (!cats.some(function (c) { return c.id === formCat; })) formCat = cats[0].id;
    $('catGrid').innerHTML = cats.map(function (c) {
      return '<button class="cat-opt' + (c.id === formCat ? ' active' : '') + '" data-fcat="' + c.id + '" type="button">' +
        '<div class="cat-ic" style="background:' + c.bg + '">' + C.iconHTML(c.id, 18) + '</div>' +
        '<span>' + esc(c.name) + '</span>' +
      '</button>';
    }).join('');
  }

  function updateCalcPreview() {
    var raw = $('txAmount').value;
    if (/[+\-*/×÷]/.test(raw)) {
      var cents = S.evalToCents(raw);
      $('calcPreview').textContent = (!isNaN(cents) && cents > 0) ? ('= ¥' + S.centsToPlain(cents)) : '';
    } else {
      $('calcPreview').textContent = '';
    }
  }

  function syncKeypadMode(showKeypad) {
    var inp = $('txAmount'), kp = $('calcKeypad'), box = $('amountBox');
    if (isMobile()) {
      inp.setAttribute('readonly', 'readonly');
      inp.setAttribute('inputmode', 'none');
      kp.classList.toggle('hidden', !showKeypad);
      box.classList.toggle('focused', !!showKeypad);
    } else {
      inp.removeAttribute('readonly');
      inp.setAttribute('inputmode', 'decimal');
      kp.classList.add('hidden');
      box.classList.remove('focused');
    }
  }

  function openTxModal(tx) {
    editingId = tx ? tx.id : null;
    $('txModalTitle').textContent = tx ? '编辑账单' : '记一笔';
    formType = tx ? tx.type : 'expense';
    formCat = tx ? tx.category : C.list('expense')[0].id;
    $('txAmount').value = tx ? S.centsToPlain(tx.amountCents) : '';
    $('calcPreview').textContent = '';
    $('txDate').value = tx ? tx.date : S.todayStr();
    $('txNote').value = tx ? (tx.note || '') : '';
    $('txDeleteBtn').classList.toggle('hidden', !tx);
    document.querySelectorAll('#formTypeSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.ftype === formType); });
    renderCatGrid();
    syncKeypadMode(true);
    $('txModal').classList.remove('hidden');
    if (!isMobile()) setTimeout(function () { $('txAmount').focus(); }, 60);
  }

  function openBudgetModal() {
    var ym = curYM(), c = S.getBudgetCents(ym);
    $('budgetModalTitle').textContent = '设置 ' + curMonth + '月 预计生活费';
    $('budgetInput').value = c > 0 ? S.centsToPlain(c) : '';
    $('budgetModal').classList.remove('hidden');
  }

  function handleKeypadPress(key) {
    var inp = $('txAmount'), val = inp.value;
    if (key === 'clear') inp.value = '';
    else if (key === 'back') inp.value = val.slice(0, -1);
    else if (key === 'eq') {
      if (/[+\-*/×÷]/.test(val)) {
        var cents = S.evalToCents(val);
        if (!isNaN(cents) && cents > 0) inp.value = S.centsToPlain(cents);
      } else syncKeypadMode(false);
    } else {
      if (/[+\-×÷.]/.test(key)) {
        if (!val && key !== '.') return;
        if (/[+\-×÷.]$/.test(val)) val = val.slice(0, -1);
      }
      inp.value = val + key;
    }
    updateCalcPreview();
  }

  /* ---------------- 数据备份 & WebDAV 同步 ---------------- */
  function refreshDataModal() {
    $('undoRestoreBtn').classList.toggle('hidden', !S.hasUndoSnapshot());
    var cfg = DAV.loadConfig();
    $('davServer').value = cfg.server;
    $('davUser').value = cfg.user;
    $('davPass').value = cfg.pass;
    $('davPath').value = cfg.path;
    $('davLastSync').textContent = cfg.lastSync ? ('上次同步：' + cfg.lastSync) : '上次同步：暂未同步';
    $('davStatus').classList.add('hidden');
  }

  function readDavForm() {
    var cfg = DAV.loadConfig();
    cfg.server = $('davServer').value.trim() || 'https://dav.jianguoyun.com/dav/';
    cfg.user = $('davUser').value.trim();
    cfg.pass = $('davPass').value;
    cfg.path = $('davPath').value.trim() || '/JianZhang/ledger_backup.json';
    DAV.saveConfig(cfg);
    return cfg;
  }

  function setDavStatus(msg, isOk) {
    var el = $('davStatus');
    el.textContent = msg;
    el.className = 'dav-status' + (isOk ? ' ok' : '');
    el.classList.remove('hidden');
  }

  function setDavBusy(busy) {
    $('davTestBtn').disabled = busy;
    $('davUploadBtn').disabled = busy;
    $('davDownloadBtn').disabled = busy;
  }

  function confirmRestore(rawStr, sourceLabel) {
    var info = S.inspectBackup(rawStr);
    if (!info.ok) {
      toast('备份文件格式不正确');
      return false;
    }
    var msg = sourceLabel + '包含 ' + info.txCount + ' 条账单、' + info.customCatCount + ' 个自定义分类。\n\n确认覆盖当前本地数据吗？（覆盖前会自动保留撤销快照）';
    if (!confirm(msg)) return false;
    if (S.importJSON(rawStr, true)) {
      refreshDataModal();
      renderAll();
      toast('恢复成功！如需撤回可点击“撤销上次恢复”');
      return true;
    }
    toast('恢复失败');
    return false;
  }

  /* ---------------- 自定义分类管理 ---------------- */
  function openCatManager() {
    cmEditId = null; cmIcon = Object.keys(C.ICONS)[0]; cmColorIdx = 0;
    $('catNameInput').value = ''; $('catEditTitle').textContent = '新增分类';
    $('catEditCancel').classList.add('hidden');
    renderCatManager(); $('catModal').classList.remove('hidden');
  }

  function renderCatManager() {
    document.querySelectorAll('#catMgrTypeSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.cmtype === cmType); });
    var list = C.list(cmType);
    $('catMgrList').innerHTML = list.map(function (c, idx) {
      var btns = '<button class="mini-act" data-cmove="-1" data-cid="' + c.id + '" type="button"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="mini-act" data-cmove="1" data-cid="' + c.id + '" type="button"' + (idx === list.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="mini-act" data-cedit="' + c.id + '" type="button">编辑</button>' +
        (c.system ? '' : '<button class="mini-act del" data-cdel="' + c.id + '" type="button">删</button>');
      return '<div class="cat-mgr-row">' +
        '<div class="cat-ic" style="background:' + c.bg + ';width:32px;height:32px;border-radius:10px">' + C.iconHTML(c.id, 16) + '</div>' +
        '<span class="cat-mgr-name">' + esc(c.name) + (c.system ? ' <small style="color:#86868b">(默认)</small>' : '') + '</span>' +
        '<div class="cat-mgr-btns">' + btns + '</div>' +
      '</div>';
    }).join('');
    $('iconPicker').innerHTML = Object.keys(C.ICONS).map(function (k) {
      return '<button class="ip-btn' + (k === cmIcon ? ' active' : '') + '" data-pick-icon="' + k + '" type="button">' + C.renderSVG(k, '#1d1d1f', 16) + '</button>';
    }).join('');
    $('colorPicker').innerHTML = C.COLORS.map(function (cp, i) {
      return '<button class="cp-dot' + (i === cmColorIdx ? ' active' : '') + '" data-pick-color="' + i + '" type="button" style="background:' + cp.color + '"></button>';
    }).join('');
  }

  function bindEvents() {
    $('prevMonthBtn').addEventListener('click', function () { curMonth--; if (curMonth < 1) { curMonth = 12; curYear--; } filterCat = null; renderAll(); });
    $('nextMonthBtn').addEventListener('click', function () { curMonth++; if (curMonth > 12) { curMonth = 1; curYear++; } filterCat = null; renderAll(); });
    $('addTopBtn').addEventListener('click', function () { openTxModal(null); });
    $('addMobileBtn').addEventListener('click', function () { openTxModal(null); });
    document.querySelectorAll('.dock-tab').forEach(function (b) {
      b.addEventListener('click', function () { mview = b.dataset.mview; renderAll(); });
    });

    document.querySelector('.list-toolbar .seg-ctrl').addEventListener('click', function (e) {
      var b = e.target.closest('[data-type]'); if (!b) return;
      filterType = b.dataset.type;
      document.querySelectorAll('.list-toolbar .seg-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
      renderAll();
    });
    $('searchInput').addEventListener('input', function (e) { searchQuery = e.target.value; renderAll(); });

    $('donutWrap').addEventListener('click', function (e) {
      var el = e.target.closest('[data-cat-filter]'); if (!el) return;
      var cid = el.dataset.catFilter;
      filterCat = (filterCat === cid) ? null : cid;
      renderAll();
    });
    $('chartFilterHint').addEventListener('click', function () { filterCat = null; renderAll(); });
    $('barWrap').addEventListener('click', function (e) {
      var r = e.target.closest('[data-bar-day]'); if (!r) return;
      $('barTip').textContent = curMonth + '月' + r.dataset.barDay + '日：支出 ¥' + r.dataset.barVal;
    });

    $('txList').addEventListener('click', function (e) {
      if (e.target.closest('#emptyAddBtn')) { openTxModal(null); return; }
      if (e.target.closest('#emptySeedBtn')) { S.seedDemo(curYM()); toast('已载入本月示例账单'); renderAll(); return; }
      var row = e.target.closest('[data-edit-id]');
      if (row) { var tx = S.getById(row.dataset.editId); if (tx) openTxModal(tx); }
    });
    $('activeFilterBar').addEventListener('click', function (e) {
      if (e.target.closest('#clearCatFilterBtn')) { filterCat = null; renderAll(); }
    });

    /* 记账弹窗 */
    $('txModalClose').addEventListener('click', function () { $('txModal').classList.add('hidden'); });
    $('txModal').addEventListener('click', function (e) { if (e.target === $('txModal')) $('txModal').classList.add('hidden'); });
    $('formTypeSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ftype]'); if (!b) return;
      formType = b.dataset.ftype;
      document.querySelectorAll('#formTypeSeg .seg-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
      renderCatGrid();
    });
    $('catGrid').addEventListener('click', function (e) { var b = e.target.closest('[data-fcat]'); if (b) { formCat = b.dataset.fcat; renderCatGrid(); } });
    $('txAmount').addEventListener('input', updateCalcPreview);
    $('txAmount').addEventListener('click', function () { if (isMobile()) syncKeypadMode(true); });
    $('txDate').addEventListener('focus', function () { if (isMobile()) syncKeypadMode(false); });
    $('txNote').addEventListener('focus', function () { if (isMobile()) syncKeypadMode(false); });
    $('calcKeypad').addEventListener('click', function (e) { var k = e.target.closest('[data-ckey]'); if (k) handleKeypadPress(k.dataset.ckey); });
    $('txForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var cents = S.evalToCents($('txAmount').value);
      if (isNaN(cents) || cents <= 0) { toast('请输入有效金额'); return; }
      var dt = $('txDate').value || S.todayStr();
      S.upsert({ id: editingId, type: formType, category: formCat, amountCents: cents, date: dt, note: $('txNote').value.trim() });
      $('txModal').classList.add('hidden');
      var p = dt.split('-'); curYear = parseInt(p[0], 10); curMonth = parseInt(p[1], 10);
      toast(editingId ? '已更新账单' : '记账成功'); renderAll();
    });
    $('txDeleteBtn').addEventListener('click', function () {
      if (editingId && confirm('确定删除这笔账单吗？')) { S.remove(editingId); $('txModal').classList.add('hidden'); toast('已删除'); renderAll(); }
    });

    /* 预计生活费弹窗 */
    $('budgetEditBtn').addEventListener('click', openBudgetModal);
    $('gaugeSub').addEventListener('click', function (e) { if (e.target.closest('#guideSetBudgetBtn')) openBudgetModal(); });
    $('budgetModalClose').addEventListener('click', function () { $('budgetModal').classList.add('hidden'); });
    $('budgetModal').addEventListener('click', function (e) { if (e.target === $('budgetModal')) $('budgetModal').classList.add('hidden'); });
    document.querySelectorAll('[data-bval]').forEach(function (b) { b.addEventListener('click', function () { $('budgetInput').value = b.dataset.bval; }); });
    $('budgetForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = parseFloat($('budgetInput').value);
      S.setBudget(curYM(), isNaN(v) ? 0 : v);
      $('budgetModal').classList.add('hidden'); toast('预计生活费已更新'); renderAll();
    });

    /* 数据管理弹窗 */
    $('dataBtn').addEventListener('click', function () { refreshDataModal(); $('dataModal').classList.remove('hidden'); });
    $('dataModalClose').addEventListener('click', function () { $('dataModal').classList.add('hidden'); });
    $('dataModal').addEventListener('click', function (e) { if (e.target === $('dataModal')) $('dataModal').classList.add('hidden'); });
    $('openCatMgrFromData').addEventListener('click', function () { $('dataModal').classList.add('hidden'); openCatManager(); });
    $('openCatMgrFromTx').addEventListener('click', function () { cmType = formType; openCatManager(); });

    $('undoRestoreBtn').addEventListener('click', function () {
      if (confirm('确定撤回上次覆盖，还原到恢复前的数据吗？')) {
        if (S.undoRestore()) { refreshDataModal(); renderAll(); toast('已成功撤回至恢复前的数据'); }
      }
    });

    function downloadFile(name, content, mime) {
      if (NAT && typeof NAT.exportFile === 'function') {
        NAT.exportFile(name, content, mime).catch(function (err) { toast((err && err.message) || '导出失败'); });
      }
    }
    $('exportCsvBtn').addEventListener('click', function () { downloadFile('简账_' + curYM() + '.csv', S.exportCSV(), 'text/csv;charset=utf-8;'); toast('已导出 CSV 表格'); });
    $('exportJsonBtn').addEventListener('click', function () { downloadFile('ledger_backup.json', JSON.stringify(S.data, null, 2), 'application/json'); toast('已导出 JSON 备份（不含网盘密码）'); });
    $('importJsonInput').addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      var reader = new FileReader();
      reader.onload = function () { confirmRestore(reader.result, '该本地备份文件'); };
      reader.readAsText(f); e.target.value = '';
    });
    $('seedDemoBtn').addEventListener('click', function () { S.seedDemo(curYM()); $('dataModal').classList.add('hidden'); toast('已载入本月示例账单'); renderAll(); });
    $('clearAllBtn').addEventListener('click', function () {
      if (confirm('确定清空所有本地账单吗？此操作无法撤销。')) { S.clearAll(); $('dataModal').classList.add('hidden'); toast('已清空'); renderAll(); }
    });

    /* WebDAV 云同步 */
    $('toggleDavPass').addEventListener('click', function () {
      var p = $('davPass');
      p.type = p.type === 'password' ? 'text' : 'password';
    });
    ['davServer', 'davUser', 'davPass', 'davPath'].forEach(function (id) {
      $(id).addEventListener('change', readDavForm);
    });
    $('davTestBtn').addEventListener('click', function () {
      var cfg = readDavForm();
      setDavBusy(true); setDavStatus('正在测试连接...', true);
      DAV.testConnection(cfg).then(function () {
        setDavStatus('连接成功！坚果云账号与密码验证通过。', true);
      }).catch(function (err) {
        setDavStatus(err.message || '连接失败', false);
      }).then(function () { setDavBusy(false); });
    });
    $('davUploadBtn').addEventListener('click', function () {
      var cfg = readDavForm();
      setDavBusy(true); setDavStatus('正在上传备份到云端...', true);
      DAV.upload(cfg, JSON.stringify(S.data, null, 2)).then(function (ts) {
        $('davLastSync').textContent = '上次同步：' + ts;
        setDavStatus('上传成功！已同步至云端（' + ts + '）', true);
        toast('云端备份上传成功');
      }).catch(function (err) {
        setDavStatus(err.message || '上传失败', false);
      }).then(function () { setDavBusy(false); });
    });
    $('davDownloadBtn').addEventListener('click', function () {
      var cfg = readDavForm();
      setDavBusy(true); setDavStatus('正在从云端拉取备份...', true);
      DAV.download(cfg).then(function (rawStr) {
        $('davStatus').classList.add('hidden');
        confirmRestore(rawStr, '云端备份');
      }).catch(function (err) {
        setDavStatus(err.message || '拉取失败', false);
      }).then(function () { setDavBusy(false); });
    });

    /* 分类管理弹窗 */
    $('catModalClose').addEventListener('click', function () { $('catModal').classList.add('hidden'); renderCatGrid(); renderAll(); });
    $('catModal').addEventListener('click', function (e) { if (e.target === $('catModal')) { $('catModal').classList.add('hidden'); renderCatGrid(); renderAll(); } });
    $('catMgrTypeSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cmtype]'); if (!b) return;
      cmType = b.dataset.cmtype; cmEditId = null; $('catNameInput').value = '';
      $('catEditTitle').textContent = '新增分类'; $('catEditCancel').classList.add('hidden');
      renderCatManager();
    });
    $('catMgrList').addEventListener('click', function (e) {
      var mv = e.target.closest('[data-cmove]');
      if (mv) { S.moveCategory(cmType, mv.dataset.cid, parseInt(mv.dataset.cmove, 10)); renderCatManager(); return; }
      var ed = e.target.closest('[data-cedit]');
      if (ed) {
        var c = C.get(ed.dataset.cedit);
        cmEditId = c.id; cmIcon = c.icon || 'dots'; cmColorIdx = 0;
        C.COLORS.forEach(function (cp, i) { if (cp.color === c.color) cmColorIdx = i; });
        $('catNameInput').value = c.name; $('catEditTitle').textContent = '编辑分类';
        $('catEditCancel').classList.remove('hidden'); renderCatManager(); return;
      }
      var del = e.target.closest('[data-cdel]');
      if (del && confirm('删除该分类后，其历史账单将安全迁移到“其他”，确定删除吗？')) {
        var r = S.deleteCategory(cmType, del.dataset.cdel);
        if (r.ok) {
          if (cmEditId === del.dataset.cdel) { cmEditId = null; $('catNameInput').value = ''; }
          toast(r.migrated > 0 ? ('已删除，' + r.migrated + ' 笔历史账单已迁移至其他') : '已删除分类');
          renderCatManager(); renderAll();
        }
      }
    });
    $('catEditCancel').addEventListener('click', function () { cmEditId = null; $('catNameInput').value = ''; $('catEditTitle').textContent = '新增分类'; $('catEditCancel').classList.add('hidden'); });
    $('iconPicker').addEventListener('click', function (e) { var b = e.target.closest('[data-pick-icon]'); if (b) { cmIcon = b.dataset.pickIcon; renderCatManager(); } });
    $('colorPicker').addEventListener('click', function (e) { var b = e.target.closest('[data-pick-color]'); if (b) { cmColorIdx = parseInt(b.dataset.pickColor, 10); renderCatManager(); } });
    $('catEditForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('catNameInput').value.trim(); if (!name) { toast('请输入分类名称'); return; }
      var cp = C.COLORS[cmColorIdx] || C.COLORS[0];
      if (cmEditId) { S.updateCategory(cmType, cmEditId, { name: name, icon: cmIcon, color: cp.color, bg: cp.bg }); toast('分类已更新'); }
      else { S.addCategory(cmType, { name: name, icon: cmIcon, color: cp.color, bg: cp.bg }); toast('已新增分类 ' + name); }
      cmEditId = null; $('catNameInput').value = ''; $('catEditTitle').textContent = '新增分类'; $('catEditCancel').classList.add('hidden');
      renderCatManager(); renderCatGrid(); renderAll();
    });

    window.addEventListener('resize', function () { if (!$('txModal').classList.contains('hidden')) syncKeypadMode(true); });
  }

  function closeTopModal() {
    var ids = ['catModal', 'txModal', 'budgetModal', 'dataModal'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); return true; }
    }
    return false;
  }
  document.addEventListener('DOMContentLoaded', function () { S.load(); bindEvents(); renderAll(); if (NAT && typeof NAT.initBackButton === 'function') NAT.initBackButton(closeTopModal, toast); });
})();
