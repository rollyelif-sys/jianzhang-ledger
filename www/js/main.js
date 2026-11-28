/* 简账 · UI 渲染（v1.4.1：模板、固定周期、结转、环比、热力日历、深色模式） */
(function () {
  var L = window.Ledger, C = L.Categories, S = L.Store, CH = L.Charts, DAV = L.WebDAV, NAT = L.Native;
  var esc = L.util.esc, safeHex = L.util.safeHex;
  var $ = function (id) { return document.getElementById(id); };
  var THEME_KEY = 'mini_ledger_theme';

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  var now = new Date();
  var curYear = now.getFullYear(), curMonth = now.getMonth() + 1;
  var filterType = 'all', reimburseFilter = 'all', filterCat = null, filterTag = null, mergedOtherIds = [], searchQuery = '', mview = 'list';
  var batchMode = false, batchSelected = {}, dueDismissed = false;
  var repMode = 'month', repWeekMonday = S.mondayOf(now), repYear = curYear, repMonth = curMonth, repIncludeReimburse = false;
  var hmSelectedDay = null;
  var editingId = null, formType = 'expense', formCat = 'food', formReimburse = 'none', formTags = [], formExcludeBudget = false, formSaveAsTpl = false;
  var recReimburse = 'none';
  var cmType = 'expense', cmEditId = null, cmIcon = 'utensils', cmColorIdx = 0;
  var toastTimer = 0;

  function curYM() { return curYear + '-' + pad2(curMonth); }
  function isMobile() { return window.innerWidth < 900; }
  var lastIsMobile = isMobile();
  var keypadVisible = false;

  function toast(msg) {
    var el = $('toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  /* ---------------- 主题三态切换 ---------------- */
  function getThemePref() {
    try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch (e) { return 'auto'; }
  }
  function applyTheme(mode) {
    try { localStorage.setItem(THEME_KEY, mode); } catch (e) {}
    var sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = (mode === 'dark' || (mode === 'auto' && sysDark)) ? 'dark' : 'light';
    document.querySelectorAll('#themeSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.tmode === mode); });
  }

  function renderAll() {
    var ym = curYM();
    $('monthLabel').textContent = curYear + '年' + curMonth + '月';
    $('workspace').dataset.mview = mview;
    document.querySelectorAll('.dock-tab').forEach(function (b) { b.classList.toggle('active', b.dataset.mview === mview); });

    // 到期固定账单提醒横幅
    var due = S.getDueRecurring();
    var dueBanner = $('dueBanner');
    if (due.length && !dueDismissed) {
      var dueSum = 0; due.forEach(function (r) { dueSum += r.amountCents; });
      $('dueBannerText').textContent = '本月有 ' + due.length + ' 笔固定账单到期（共 ' + S.formatCents(dueSum) + '）';
      dueBanner.classList.remove('hidden');
    } else {
      dueBanner.classList.add('hidden');
    }

    // 1. 220° 仪表盘（含上月结转）
    var mStats = S.monthStats(ym);
    $('sumIncome').textContent = '+' + S.formatCents(mStats.incomeCents);
    $('sumBalance').textContent = (mStats.balanceCents < 0 ? '-' : '') + S.formatCents(mStats.balanceCents);
    renderLivingGauge(ym, mStats.budgetExpenseCents);

    var rbAll = S.allReimburseStats();
    var pWrap = $('pendingPillWrap'), pBtn = $('pendingReimbursePill');
    if (rbAll.pendingCount > 0) {
      pBtn.textContent = '待报销 ' + S.formatCents(rbAll.pendingCents) + '（' + rbAll.pendingCount + ' 笔） ›';
      pWrap.classList.remove('hidden');
    } else {
      pWrap.classList.add('hidden');
    }

    // 2. 多周期报表 + 环比 + 热力日历
    var repStats = S.periodStats(repMode, { weekStart: repWeekMonday, year: repYear, month: repMonth }, repIncludeReimburse);
    renderReportCard(repStats);
    renderHeatmapSection(repStats);

    var donutRes = CH.renderDonut($('donutWrap'), repStats.byCat, repStats.chartExpenseCents, filterCat);
    mergedOtherIds = donutRes.mergedIds || [];
    CH.renderBar($('barWrap'), repStats.buckets);
    $('barTitle').textContent = ({ week: '本周每日支出', month: '本月每日支出', year: '全年各月支出', all: '历史支出趋势' })[repMode];
    $('barTip').textContent = '点击柱子查看详情';

    var hint = $('chartFilterHint');
    if (filterCat) {
      var label = filterCat === '__merged_other__' ? '其他合并类' : C.get(filterCat).name;
      hint.textContent = '筛选: ' + label + ' ✕';
      hint.classList.remove('hidden');
    } else {
      hint.classList.add('hidden');
    }

    // 3. 右侧明细列表
    renderList(filterType === 'reimburse' ? rbAll.list : mStats.list, rbAll);
  }

  function renderLivingGauge(ym, budgetExpenseCents) {
    var baseBudgetC = S.getBudgetCents(ym);
    var rolloverC = baseBudgetC > 0 ? S.getRolloverCents(ym) : 0;
    var totalAvailC = baseBudgetC + rolloverC;

    var today = new Date();
    var isCurrentMonth = (today.getFullYear() === curYear && today.getMonth() + 1 === curMonth);
    var daysInMonth = new Date(curYear, curMonth, 0).getDate();
    var todayDate = today.getDate();

    CH.renderGauge({ budgetCents: totalAvailC, expenseCents: budgetExpenseCents, isCurrentMonth: isCurrentMonth, todayDate: todayDate, daysInMonth: daysInMonth });

    var gLabel = $('gaugeLabel'), gNum = $('gaugeMainNum'), gSub = $('gaugeSub'), gRoll = $('gaugeRollover');
    $('livingBudgetVal').textContent = baseBudgetC > 0 ? S.formatCents(baseBudgetC) : '未设置';
    $('livingUsedVal').textContent = S.formatCents(budgetExpenseCents);

    if (baseBudgetC <= 0) {
      gLabel.textContent = '本月已用生活费'; gLabel.classList.remove('over');
      gNum.textContent = S.formatCents(budgetExpenseCents); gNum.classList.remove('over');
      gSub.innerHTML = '<button id="guideSetBudgetBtn" class="gauge-guide-btn" type="button">点击设置预计生活费 ›</button>';
      gRoll.classList.add('hidden');
      return;
    }

    var remC = totalAvailC - budgetExpenseCents;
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
      var pct = Math.round(budgetExpenseCents / totalAvailC * 100);
      var dailyUsed = Math.round(budgetExpenseCents / daysInMonth);
      gSub.textContent = '已用 ' + pct + '% · 当月日均支出 ' + S.formatCents(dailyUsed);
    }

    if (rolloverC > 0) {
      gRoll.textContent = '含上月结转 ' + S.formatCents(rolloverC);
      gRoll.classList.remove('hidden');
    } else {
      gRoll.classList.add('hidden');
    }
  }

  function renderReportCard(st) {
    document.querySelectorAll('#repModeSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.rmode === repMode); });
    document.querySelectorAll('#scopeSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', (b.dataset.scope === 'all') === repIncludeReimburse); });
    $('repLabel').textContent = st.label;
    $('repPrevBtn').disabled = repMode === 'all';
    $('repNextBtn').disabled = repMode === 'all';

    // 环比涨跌对比
    var momRow = $('repMomRow');
    if (repMode === 'all') {
      momRow.classList.add('hidden');
    } else {
      var prevAnchor = { weekStart: repWeekMonday, year: repYear, month: repMonth };
      var periodName = '上期';
      if (repMode === 'week') { prevAnchor.weekStart = new Date(repWeekMonday.getFullYear(), repWeekMonday.getMonth(), repWeekMonday.getDate() - 7); periodName = '上周'; }
      else if (repMode === 'month') { periodName = '上月'; prevAnchor.month--; if (prevAnchor.month < 1) { prevAnchor.month = 12; prevAnchor.year--; } }
      else if (repMode === 'year') { periodName = '去年'; prevAnchor.year--; }

      var prevSt = S.periodStats(repMode, prevAnchor, repIncludeReimburse);
      if (prevSt.chartExpenseCents > 0) {
        var diff = st.chartExpenseCents - prevSt.chartExpenseCents;
        var pct = Math.round(Math.abs(diff) / prevSt.chartExpenseCents * 100);
        if (diff <= 0) momRow.innerHTML = '<span class="mom-badge down">↓ 较' + periodName + '少花 ' + S.formatCents(-diff) + ' · -' + pct + '%</span>';
        else momRow.innerHTML = '<span class="mom-badge up">↑ 较' + periodName + '多花 ' + S.formatCents(diff) + ' · +' + pct + '%</span>';
        momRow.classList.remove('hidden');
      } else {
        momRow.classList.add('hidden');
      }
    }

    $('repSummaryGrid').innerHTML =
      '<div class="rep-cell"><span class="rk">周期总支出</span><strong class="rv">' + S.formatCents(st.totalExpenseCents) + '</strong><span class="rs">个人 ' + S.formatCents(st.personalExpenseCents) + ' · 工作 ' + S.formatCents(st.reimburseExpenseCents) + '</span></div>' +
      '<div class="rep-cell"><span class="rk">收入 / 净结余</span><strong class="rv" style="color:var(--green)">+' + S.formatCents(st.incomeCents) + '</strong><span class="rs">结余 ' + (st.balanceCents < 0 ? '-' : '') + S.formatCents(st.balanceCents) + '</span></div>' +
      '<div class="rep-cell"><span class="rk">' + esc(st.avgLabel) + '</span><strong class="rv">' + S.formatCents(st.avgCents) + '</strong><span class="rs">' + (repIncludeReimburse ? '含工作支出' : '仅个人支出') + '</span></div>' +
      '<div class="rep-cell"><span class="rk">工作支出报销</span><strong class="rv" style="color:var(--amber)">' + S.formatCents(st.pendingCents) + '</strong><span class="rs">待报销 · 已报 ' + S.formatCents(st.reimbursedCents) + '</span></div>';
  }

  function renderHeatmapSection(repStats) {
    var card = $('heatmapCard');
    if (repMode !== 'month') { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    var hm = CH.renderHeatmap($('heatmapWrap'), repYear, repMonth, repStats.list, repIncludeReimburse, hmSelectedDay);
    $('noSpendBadge').textContent = '无消费日 ' + hm.noSpendCount + ' 天';

    var detail = $('heatmapDayDetail');
    if (!hmSelectedDay) { detail.classList.add('hidden'); return; }
    var targetDate = repYear + '-' + pad2(repMonth) + '-' + pad2(hmSelectedDay);
    var dayList = repStats.list.filter(function (t) { return t.date === targetDate; });
    var daySum = 0;
    dayList.forEach(function (t) { if (t.type === 'expense') daySum += t.amountCents; });
    var itemsHtml = dayList.length
      ? dayList.map(function (t) {
          var s = t.type === 'income' ? '+' : '-';
          return '<div class="hd-item"><span>' + esc(C.get(t.category).name) + (t.note ? ' · ' + esc(t.note) : '') + '</span><strong>' + s + S.formatCents(t.amountCents) + '</strong></div>';
        }).join('')
      : '<div class="hd-item"><span>当日无收支记录</span></div>';
    detail.innerHTML = '<div class="hd-head"><span>' + esc(targetDate) + '</span><span>支出合计 ' + S.formatCents(daySum) + '</span></div>' + itemsHtml;
    detail.classList.remove('hidden');
  }

  function renderList(list, rbAll) {
    document.querySelectorAll('.list-toolbar .seg-btn').forEach(function (x) { x.classList.toggle('active', x.dataset.type === filterType); });

    var allTags = S.allUsedTags(), tfRow = $('tagFilterRow');
    if (allTags.length) {
      tfRow.innerHTML = '<button class="tf-chip' + (!filterTag ? ' active' : '') + '" data-tfilter="" type="button">全部标签</button>' +
        allTags.map(function (t) { return '<button class="tf-chip' + (filterTag === t ? ' active' : '') + '" data-tfilter="' + esc(t) + '" type="button">#' + esc(t) + '</button>'; }).join('');
      tfRow.classList.remove('hidden');
    } else tfRow.classList.add('hidden');

    if (filterType !== 'reimburse') { batchMode = false; batchSelected = {}; }

    var rbBar = $('reimburseBar');
    if (filterType === 'reimburse') {
      rbBar.innerHTML =
        '<div class="rb-top">' +
          '<div class="seg-ctrl mini" id="rbFilterSeg">' +
            '<button class="seg-btn' + (reimburseFilter === 'all' ? ' active' : '') + '" data-rb="all" type="button">全部</button>' +
            '<button class="seg-btn' + (reimburseFilter === 'pending' ? ' active' : '') + '" data-rb="pending" type="button">未报销</button>' +
            '<button class="seg-btn' + (reimburseFilter === 'reimbursed' ? ' active' : '') + '" data-rb="reimbursed" type="button">已报销</button>' +
          '</div>' +
          '<div class="rb-actions">' +
            '<button id="batchModeBtn" class="mini-export-btn' + (batchMode ? ' active' : '') + '" type="button">' + (batchMode ? '退出批量' : '批量核销') + '</button>' +
            '<button id="exportPendingBtn" class="mini-export-btn" type="button">导出未报销 CSV</button>' +
          '</div>' +
        '</div>' +
        '<div class="rb-totals"><span class="rb-pending">未报销：' + S.formatCents(rbAll.pendingCents) + ' (' + rbAll.pendingCount + '笔)</span><span class="rb-done">已报销：' + S.formatCents(rbAll.reimbursedCents) + ' (' + rbAll.reimbursedCount + '笔)</span></div>';
      rbBar.classList.remove('hidden');
    } else rbBar.classList.add('hidden');

    var q = searchQuery.trim().toLowerCase();
    var filtered = list.filter(function (t) {
      if (filterType === 'reimburse') { if (reimburseFilter !== 'all' && t.reimburseStatus !== reimburseFilter) return false; }
      else if (filterType !== 'all' && t.type !== filterType) return false;
      if (filterCat === '__merged_other__') { if (t.type !== 'expense' || mergedOtherIds.indexOf(t.category) === -1) return false; }
      else if (filterCat && t.category !== filterCat) return false;
      if (filterTag && (t.tags || []).indexOf(filterTag) === -1) return false;
      if (q) {
        var cname = C.get(t.category).name.toLowerCase(), note = (t.note || '').toLowerCase(), tstr = (t.tags || []).join(' ').toLowerCase();
        if (cname.indexOf(q) === -1 && note.indexOf(q) === -1 && tstr.indexOf(q) === -1) return false;
      }
      return true;
    });

    var af = $('activeFilterBar');
    if (filterCat) {
      var fn = filterCat === '__merged_other__' ? '其他合并分类' : C.get(filterCat).name;
      af.innerHTML = '<span>当前仅看：<strong>' + esc(fn) + '</strong></span><button class="link-btn" id="clearCatFilterBtn" type="button">清除筛选</button>';
      af.classList.remove('hidden');
    } else af.classList.add('hidden');

    var box = $('txList');
    if (!filtered.length) {
      var emptyBtns = S.data.transactions.length === 0
        ? '<div class="empty-btns"><button class="black-pill" id="emptyAddBtn" type="button">+ 记第一笔</button><button class="ghost-pill" id="emptySeedBtn" type="button">载入示例账单</button></div>'
        : '<div class="empty-btns"><button class="black-pill" id="emptyAddBtn" type="button">+ 记一笔</button></div>';
      box.innerHTML = '<div class="empty-state"><p>' + (S.data.transactions.length === 0 ? '还没有任何账单，记录第一笔或载入示例看看效果吧' : '当前筛选条件下没有账单') + '</p>' + emptyBtns + '</div>';
      $('batchBar').classList.add('hidden');
      return;
    }

    var groups = [], gMap = {};
    filtered.forEach(function (t) {
      if (!gMap[t.date]) { gMap[t.date] = { date: t.date, items: [], outC: 0, incC: 0 }; groups.push(gMap[t.date]); }
      gMap[t.date].items.push(t);
      if (t.type === 'expense') gMap[t.date].outC += t.amountCents; else gMap[t.date].incC += t.amountCents;
    });

    box.innerHTML = groups.map(function (g) {
      var dSum = [];
      if (g.outC > 0) dSum.push('支 ' + S.formatCents(g.outC));
      if (g.incC > 0) dSum.push('收 ' + S.formatCents(g.incC));
      var rows = g.items.map(function (t) {
        var meta = C.get(t.category), sign = t.type === 'income' ? '+' : '-';
        var tid = esc(t.id);
        var rbBadge = '';
        if (t.type === 'expense' && (t.reimburseStatus === 'pending' || t.reimburseStatus === 'reimbursed')) {
          rbBadge = '<button class="rb-badge ' + esc(t.reimburseStatus) + '" data-toggle-rb="' + tid + '" type="button" title="点击切换报销状态">' +
            (t.reimburseStatus === 'pending' ? '未报销' : '已报销') + '</button>';
        }
        var chkHtml = '';
        if (batchMode && t.reimburseStatus === 'pending') {
          var isSel = !!batchSelected[t.id];
          chkHtml = '<button class="batch-chk' + (isSel ? ' checked' : '') + '" data-bpick="' + tid + '" type="button">' + (isSel ? '✓' : '') + '</button>';
        }
        var subBadges = '';
        if (t.excludeBudget) subBadges += '<span class="tag-pill-sm">不计预算</span>';
        if (t.tags && t.tags.length) subBadges += t.tags.map(function (tg) { return '<span class="tag-pill-sm">#' + esc(tg) + '</span>'; }).join('');
        var subLine = (subBadges || t.note) ? '<div class="tx-subline">' + subBadges + (t.note ? '<span class="tx-note">' + esc(t.note) + '</span>' : '') + '</div>' : '';

        return '<div class="tx-row" data-edit-id="' + tid + '">' +
          chkHtml + '<div class="cat-ic" style="background:' + safeHex(meta.bg, '#f8fafc') + '">' + C.iconHTML(meta.id, 18) + '</div>' +
          '<div class="tx-mid"><div class="tx-cat">' + esc(meta.name) + rbBadge + '</div>' + subLine + '</div>' +
          '<div class="tx-amt ' + (t.type === 'income' ? 'income' : 'expense') + '">' + sign + S.formatCents(t.amountCents) + '</div>' +
        '</div>';
      }).join('');
      return '<div class="day-group"><div class="day-head"><span>' + esc(g.date) + '</span><span>' + dSum.join(' · ') + '</span></div>' + rows + '</div>';
    }).join('');

    renderBatchBar(filtered);
  }

  function renderBatchBar(filtered) {
    var bar = $('batchBar');
    if (!batchMode) { bar.classList.add('hidden'); return; }
    var selIds = Object.keys(batchSelected).filter(function (id) { return batchSelected[id]; });
    var selCents = 0;
    filtered.forEach(function (t) { if (batchSelected[t.id] && t.reimburseStatus === 'pending') selCents += t.amountCents; });
    bar.innerHTML =
      '<span class="batch-info">已选 ' + selIds.length + ' 笔 · ' + S.formatCents(selCents) + '</span>' +
      '<div class="batch-btns"><button id="batchSelectAllBtn" class="batch-sub-btn" type="button">全选未报销</button>' +
      '<button id="batchConfirmBtn" class="batch-go-btn" type="button"' + (selIds.length === 0 ? ' disabled' : '') + '>一键标为已报销</button></div>';
    bar.classList.remove('hidden');
  }

  /* ---------------- 记账弹窗 & 快捷模板 ---------------- */
  function renderTplStrip() {
    var strip = $('tplStrip'), list = S.data.templates || [];
    if (!list.length || editingId) { strip.classList.add('hidden'); return; }
    strip.innerHTML = list.map(function (t) {
      return '<button class="qs-chip tpl" data-apply-tpl="' + esc(t.id) + '" type="button">' + esc(t.name) + ' ¥' + S.centsToPlain(t.amountCents) + '</button>';
    }).join('');
    strip.classList.remove('hidden');
  }
  function renderCatGrid() {
    var cats = C.list(formType);
    if (!cats.some(function (c) { return c.id === formCat; })) formCat = cats[0].id;
    $('catGrid').innerHTML = cats.map(function (c) {
      return '<button class="cat-opt' + (c.id === formCat ? ' active' : '') + '" data-fcat="' + esc(c.id) + '" type="button">' +
        '<div class="cat-ic" style="background:' + safeHex(c.bg, '#f8fafc') + '">' + C.iconHTML(c.id, 18) + '</div><span>' + esc(c.name) + '</span></button>';
    }).join('');
  }
  function syncReimburseFormUI() {
    $('reimburseField').classList.toggle('hidden', formType !== 'expense');
    var isWork = formReimburse === 'pending' || formReimburse === 'reimbursed';
    document.querySelectorAll('#formWorkSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', (b.dataset.work === 'work') === isWork); });
    $('workStatusRow').classList.toggle('hidden', !isWork);
    document.querySelectorAll('#formReimburseSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.rstatus === formReimburse); });
  }
  function renderQuickStrip() {
    var strip = $('quickStrip'), html = '';
    if (formType === 'expense') html += '<button class="qs-chip warn' + (formExcludeBudget ? ' active' : '') + '" id="qsExcludeBtn" type="button">不计预算</button>';
    if (!editingId) html += '<button class="qs-chip' + (formSaveAsTpl ? ' active' : '') + '" id="qsSaveTplBtn" type="button">存为模板</button>';
    S.allUsedTags().forEach(function (tg) {
      html += '<button class="qs-chip' + (formTags.indexOf(tg) !== -1 ? ' active' : '') + '" data-qtag="' + esc(tg) + '" type="button">#' + esc(tg) + '</button>';
    });
    html += '<button class="qs-chip add" id="qsAddTagBtn" type="button">+ 新标签</button>';
    strip.innerHTML = html;
  }
  function updateCalcPreview() {
    var raw = $('txAmount').value;
    if (/[+\-*/×÷]/.test(raw)) {
      var cents = S.evalToCents(raw);
      if (!isNaN(cents) && cents > 0) {
        $('calcPreview').textContent = cents > S.MAX_CENTS ? '超出上限' : ('= ¥' + S.centsToPlain(cents));
      } else {
        $('calcPreview').textContent = '';
      }
    } else $('calcPreview').textContent = '';
  }
  function syncKeypadMode(showKeypad) {
    var inp = $('txAmount'), kp = $('calcKeypad'), box = $('amountBox');
    keypadVisible = !!showKeypad && isMobile();
    if (isMobile()) {
      inp.setAttribute('readonly', 'readonly'); inp.setAttribute('inputmode', 'none');
      kp.classList.toggle('hidden', !showKeypad); box.classList.toggle('focused', !!showKeypad);
    } else {
      inp.removeAttribute('readonly'); inp.setAttribute('inputmode', 'decimal');
      kp.classList.add('hidden'); box.classList.remove('focused');
    }
  }
  function openTxModal(tx) {
    editingId = tx ? tx.id : null;
    $('txModalTitle').textContent = tx ? '编辑账单' : '记一笔';
    formType = tx ? tx.type : 'expense';
    formCat = tx ? tx.category : C.list('expense')[0].id;
    formReimburse = tx ? (tx.reimburseStatus || 'none') : 'none';
    formTags = tx && tx.tags ? tx.tags.slice() : [];
    formExcludeBudget = tx ? !!tx.excludeBudget : false;
    formSaveAsTpl = false;
    $('txAmount').value = tx ? S.centsToPlain(tx.amountCents) : '';
    $('calcPreview').textContent = '';
    $('txDate').value = tx ? tx.date : S.todayStr();
    $('txNote').value = tx ? (tx.note || '') : '';
    $('txDeleteBtn').classList.toggle('hidden', !tx);
    document.querySelectorAll('#formTypeSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.ftype === formType); });
    renderTplStrip(); syncReimburseFormUI(); renderCatGrid(); renderQuickStrip(); syncKeypadMode(true);
    $('txModal').classList.remove('hidden');
    if (!isMobile()) setTimeout(function () { $('txAmount').focus(); }, 60);
  }
  function openBudgetModal() {
    var ym = curYM(), c = S.getBudgetCents(ym);
    $('budgetModalTitle').textContent = '设置 ' + curMonth + '月 预计生活费';
    $('budgetInput').value = c > 0 ? S.centsToPlain(c) : '';
    $('rolloverToggle').checked = !!S.data.rolloverEnabled;
    var prevYM = S.prevYM(ym), pBudget = S.getBudgetCents(prevYM);
    var pRem = pBudget > 0 ? Math.max(0, pBudget - S.monthStats(prevYM).budgetExpenseCents) : 0;
    $('rolloverPreview').textContent = pRem > 0 ? ('上月可结转 ' + S.formatCents(pRem)) : '上月无剩余生活费可结转';
    $('budgetModal').classList.remove('hidden');
  }
  function handleKeypadPress(key) {
    var inp = $('txAmount'), val = inp.value;
    if (key === 'clear') {
      inp.value = '';
    } else if (key === 'back') {
      inp.value = val.slice(0, -1);
    } else if (key === 'eq') {
      if (/[+\-*/×÷]/.test(val)) {
        var cents = S.evalToCents(val);
        if (!isNaN(cents) && cents > 0) {
          if (cents > S.MAX_CENTS) {
            toast('单笔金额不能超过 99,999,999.99 元');
            return;
          }
          inp.value = S.centsToPlain(cents);
        }
      } else {
        syncKeypadMode(false);
      }
    } else if (key === '.') {
      if (!val || /[+\-*/×÷]$/.test(val)) {
        inp.value = val + '0.';
      } else {
        var seg = val.split(/[+\-*/×÷]/).pop();
        if (seg.indexOf('.') !== -1) return;
        inp.value = val + '.';
      }
    } else if (/^[+\-×÷]$/.test(key)) {
      if (!val) return;
      if (/[+\-*/×÷.]$/.test(val)) val = val.slice(0, -1);
      if (!val) return;
      inp.value = val + key;
    } else if (/^[0-9]$/.test(key)) {
      var curSeg = val.split(/[+\-*/×÷]/).pop();
      var dotIdx = curSeg.indexOf('.');
      if (dotIdx !== -1) {
        if (curSeg.length - dotIdx - 1 >= 2) return;
      } else {
        if (curSeg === '0') {
          inp.value = val.slice(0, -1) + key;
          updateCalcPreview();
          return;
        }
        if (curSeg.length >= 8) return;
      }
      inp.value = val + key;
    }
    updateCalcPreview();
  }

  /* ---------------- 模板管理 & 固定账单管理 ---------------- */
  function openTplManager() {
    var list = S.data.templates || [];
    $('tplMgrList').innerHTML = list.length
      ? list.map(function (t) {
          var meta = C.get(t.category);
          return '<div class="cat-mgr-row"><div class="cat-ic" style="background:' + safeHex(meta.bg, '#f8fafc') + ';width:32px;height:32px;border-radius:10px">' + C.iconHTML(meta.id, 16) + '</div>' +
            '<span class="cat-mgr-name">' + esc(t.name) + ' · ¥' + S.centsToPlain(t.amountCents) + '</span>' +
            '<button class="mini-act del" data-del-tpl="' + esc(t.id) + '" type="button">删</button></div>';
        }).join('')
      : '<p style="text-align:center;color:var(--muted);font-size:13px">暂无快捷模板</p>';
    $('tplModal').classList.remove('hidden');
  }

  function openRecManager() {
    var list = S.data.recurring || [], sumC = 0;
    list.forEach(function (r) { if (r.enabled) sumC += r.amountCents; });
    $('recTotalBar').innerHTML = '<span>每月固定开销合计（已启用）</span><strong>' + S.formatCents(sumC) + '</strong>';
    $('recList').innerHTML = list.length
      ? list.map(function (r) {
          var meta = C.get(r.category);
          var rid = esc(r.id);
          return '<div class="cat-mgr-row">' +
            '<div class="cat-ic" style="background:' + safeHex(meta.bg, '#f8fafc') + ';width:32px;height:32px;border-radius:10px">' + C.iconHTML(meta.id, 16) + '</div>' +
            '<span class="cat-mgr-name">' + esc(r.name) + ' · ¥' + S.centsToPlain(r.amountCents) + ' <small style="color:var(--muted)">每月' + r.dayOfMonth + '号</small></span>' +
            '<div class="cat-mgr-btns">' +
              '<button class="mini-act" data-tog-rec="' + rid + '" type="button">' + (r.enabled ? '已启用' : '已停用') + '</button>' +
              '<button class="mini-act del" data-del-rec="' + rid + '" type="button">删</button>' +
            '</div></div>';
        }).join('')
      : '<p style="text-align:center;color:var(--muted);font-size:13px">还没有每月固定支出，在下方添加一个吧~</p>';

    $('recCat').innerHTML = C.list('expense').map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('');
    var dayOpts = '';
    for (var d = 1; d <= 28; d++) dayOpts += '<option value="' + d + '">每月 ' + d + ' 号</option>';
    $('recDay').innerHTML = dayOpts;
    $('recModal').classList.remove('hidden');
  }

  /* ---------------- 数据备份 & WebDAV ---------------- */
  function renderDataTags() {
    var tags = S.data.tags || [];
    $('dataTagList').innerHTML = tags.length
      ? tags.map(function (t) { return '<span class="dt-chip">#' + esc(t) + '<button class="dt-del" data-del-tag="' + esc(t) + '" type="button">×</button></span>'; }).join('')
      : '<span style="font-size:12px;color:var(--muted)">暂无预设标签</span>';
  }
  function refreshDataModal() {
    applyTheme(getThemePref());
    $('undoRestoreBtn').classList.toggle('hidden', !S.hasUndoSnapshot());
    renderDataTags();
    var cfg = DAV.loadConfig();
    $('davServer').value = cfg.server; $('davUser').value = cfg.user; $('davPass').value = cfg.pass; $('davPath').value = cfg.path;
    $('davLastSync').textContent = cfg.lastSync ? ('上次同步：' + cfg.lastSync) : '上次同步：暂未同步';
    $('davStatus').classList.add('hidden');
  }
  function readDavForm() {
    var cfg = DAV.loadConfig();
    cfg.server = $('davServer').value.trim() || 'https://dav.jianguoyun.com/dav/';
    cfg.user = $('davUser').value.trim(); cfg.pass = $('davPass').value;
    cfg.path = $('davPath').value.trim() || '/JianZhang/ledger_backup.json';
    DAV.saveConfig(cfg); return cfg;
  }
  function setDavStatus(msg, isOk) { var el = $('davStatus'); el.textContent = msg; el.className = 'dav-status' + (isOk ? ' ok' : ''); el.classList.remove('hidden'); }
  function setDavBusy(busy) { $('davTestBtn').disabled = busy; $('davUploadBtn').disabled = busy; $('davDownloadBtn').disabled = busy; }
  function confirmRestore(rawStr, sourceLabel) {
    var info = S.inspectBackup(rawStr);
    if (!info.ok) { toast('备份文件格式不正确'); return false; }
    if (!confirm(sourceLabel + '包含 ' + info.txCount + ' 条账单、' + info.customCatCount + ' 个自定义分类。\n\n确认覆盖当前本地数据吗？（覆盖前会自动保留撤销快照）')) return false;
    if (S.importJSON(rawStr, true)) {
      refreshDataModal(); renderAll();
      toast(S.lastMigrateSkipped > 0 ? ('恢复成功（已跳过 ' + S.lastMigrateSkipped + ' 条异常记录）') : '恢复成功！如需撤回可点击“撤销上次恢复”');
      return true;
    }
    toast('恢复失败'); return false;
  }

  /* ---------------- 分类管理 ---------------- */
  function openCatManager() {
    cmEditId = null; cmIcon = Object.keys(C.ICONS)[0]; cmColorIdx = 0;
    $('catNameInput').value = ''; $('catEditTitle').textContent = '新增分类'; $('catEditCancel').classList.add('hidden');
    renderCatManager(); $('catModal').classList.remove('hidden');
  }
  function renderCatManager() {
    document.querySelectorAll('#catMgrTypeSeg .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.cmtype === cmType); });
    var list = C.list(cmType);
    $('catMgrList').innerHTML = list.map(function (c, idx) {
      var cid = esc(c.id);
      var btns = '<button class="mini-act" data-cmove="-1" data-cid="' + cid + '" type="button"' + (idx === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="mini-act" data-cmove="1" data-cid="' + cid + '" type="button"' + (idx === list.length - 1 ? ' disabled' : '') + '>↓</button>' +
        '<button class="mini-act" data-cedit="' + cid + '" type="button">编辑</button>' +
        (c.system ? '' : '<button class="mini-act del" data-cdel="' + cid + '" type="button">删</button>');
      return '<div class="cat-mgr-row"><div class="cat-ic" style="background:' + safeHex(c.bg, '#f8fafc') + ';width:32px;height:32px;border-radius:10px">' + C.iconHTML(c.id, 16) + '</div><span class="cat-mgr-name">' + esc(c.name) + (c.system ? ' <small style="color:var(--muted)">(默认)</small>' : '') + '</span><div class="cat-mgr-btns">' + btns + '</div></div>';
    }).join('');
    $('iconPicker').innerHTML = Object.keys(C.ICONS).map(function (k) { return '<button class="ip-btn' + (k === cmIcon ? ' active' : '') + '" data-pick-icon="' + esc(k) + '" type="button">' + C.renderSVG(k, 'var(--ink)', 16) + '</button>'; }).join('');
    $('colorPicker').innerHTML = C.COLORS.map(function (cp, i) { return '<button class="cp-dot' + (i === cmColorIdx ? ' active' : '') + '" data-pick-color="' + i + '" type="button" style="background:' + safeHex(cp.color, '#64748b') + '"></button>'; }).join('');
  }

  function downloadFile(name, content, mime) {
    if (NAT && typeof NAT.exportFile === 'function') NAT.exportFile(name, content, mime).catch(function (err) { toast((err && err.message) || '导出失败'); });
  }

  function bindEvents() {
    $('prevMonthBtn').addEventListener('click', function () {
      curMonth--; if (curMonth < 1) { curMonth = 12; curYear--; }
      repYear = curYear; repMonth = curMonth; hmSelectedDay = null; filterCat = null; renderAll();
    });
    $('nextMonthBtn').addEventListener('click', function () {
      curMonth++; if (curMonth > 12) { curMonth = 1; curYear++; }
      repYear = curYear; repMonth = curMonth; hmSelectedDay = null; filterCat = null; renderAll();
    });

    $('duePostBtn').addEventListener('click', function () {
      var cnt = S.postDueRecurring();
      toast('已一键入账 ' + cnt + ' 笔固定账单'); renderAll();
    });
    $('dueCloseBtn').addEventListener('click', function () { dueDismissed = true; renderAll(); });

    $('addTopBtn').addEventListener('click', function () { openTxModal(null); });
    $('addMobileBtn').addEventListener('click', function () { openTxModal(null); });
    document.querySelectorAll('.dock-tab').forEach(function (b) { b.addEventListener('click', function () { mview = b.dataset.mview; renderAll(); }); });
    $('pendingReimbursePill').addEventListener('click', function () { filterType = 'reimburse'; reimburseFilter = 'pending'; filterCat = null; if (isMobile()) mview = 'list'; renderAll(); });

    /* 报表与热力图 */
    $('repModeSeg').addEventListener('click', function (e) { var b = e.target.closest('[data-rmode]'); if (b) { repMode = b.dataset.rmode; filterCat = null; hmSelectedDay = null; renderAll(); } });
    $('repPrevBtn').addEventListener('click', function () {
      if (repMode === 'week') repWeekMonday = new Date(repWeekMonday.getFullYear(), repWeekMonday.getMonth(), repWeekMonday.getDate() - 7);
      else if (repMode === 'month') { repMonth--; if (repMonth < 1) { repMonth = 12; repYear--; } }
      else if (repMode === 'year') repYear--;
      filterCat = null; hmSelectedDay = null; renderAll();
    });
    $('repNextBtn').addEventListener('click', function () {
      if (repMode === 'week') repWeekMonday = new Date(repWeekMonday.getFullYear(), repWeekMonday.getMonth(), repWeekMonday.getDate() + 7);
      else if (repMode === 'month') { repMonth++; if (repMonth > 12) { repMonth = 1; repYear++; } }
      else if (repMode === 'year') repYear++;
      filterCat = null; hmSelectedDay = null; renderAll();
    });
    $('scopeSeg').addEventListener('click', function (e) { var b = e.target.closest('[data-scope]'); if (b) { repIncludeReimburse = (b.dataset.scope === 'all'); filterCat = null; renderAll(); } });
    $('exportReportBtn').addEventListener('click', function () {
      var st = S.periodStats(repMode, { weekStart: repWeekMonday, year: repYear, month: repMonth }, repIncludeReimburse);
      downloadFile('简账报表_' + st.label.replace(/[\/ ]+/g, '_') + '.csv', S.exportPeriodReportCSV(st, repIncludeReimburse), 'text/csv;charset=utf-8;');
      toast('已导出报表 CSV');
    });
    $('heatmapWrap').addEventListener('click', function (e) {
      var c = e.target.closest('[data-hm-day]'); if (!c) return;
      var d = parseInt(c.dataset.hmDay, 10);
      hmSelectedDay = (hmSelectedDay === d) ? null : d;
      renderAll();
    });

    /* 明细筛选 & 批量核销 */
    document.querySelector('.list-toolbar .seg-ctrl').addEventListener('click', function (e) { var b = e.target.closest('[data-type]'); if (b) { filterType = b.dataset.type; renderAll(); } });
    $('tagFilterRow').addEventListener('click', function (e) { var b = e.target.closest('[data-tfilter]'); if (b) { filterTag = b.dataset.tfilter || null; batchSelected = {}; renderAll(); } });
    $('reimburseBar').addEventListener('click', function (e) {
      var rb = e.target.closest('[data-rb]'); if (rb) { reimburseFilter = rb.dataset.rb; batchSelected = {}; renderAll(); return; }
      if (e.target.closest('#batchModeBtn')) { batchMode = !batchMode; batchSelected = {}; renderAll(); return; }
      if (e.target.closest('#exportPendingBtn')) {
        downloadFile('简账_未报销明细' + (filterTag ? ('_' + filterTag) : '') + '_' + S.todayStr() + '.csv', S.exportPendingReimburseCSV(filterTag), 'text/csv;charset=utf-8;');
        toast('已导出未报销明细 CSV');
      }
    });
    $('batchBar').addEventListener('click', function (e) {
      if (e.target.closest('#batchSelectAllBtn')) {
        S.allReimburseStats().list.forEach(function (t) { if (t.reimburseStatus === 'pending' && (!filterTag || (t.tags || []).indexOf(filterTag) !== -1)) batchSelected[t.id] = true; });
        renderAll(); return;
      }
      if (e.target.closest('#batchConfirmBtn')) {
        var cnt = S.batchMarkReimbursed(Object.keys(batchSelected).filter(function (id) { return batchSelected[id]; }));
        batchSelected = {}; batchMode = false; toast('已核销 ' + cnt + ' 笔工作支出'); renderAll();
      }
    });
    $('searchInput').addEventListener('input', function (e) { searchQuery = e.target.value; renderAll(); });
    $('donutWrap').addEventListener('click', function (e) { var el = e.target.closest('[data-cat-filter]'); if (el) { var cid = el.dataset.catFilter; filterCat = (filterCat === cid) ? null : cid; renderAll(); } });
    $('chartFilterHint').addEventListener('click', function () { filterCat = null; renderAll(); });
    $('barWrap').addEventListener('click', function (e) { var r = e.target.closest('[data-bar-label]'); if (r) $('barTip').textContent = r.dataset.barLabel + '：支出 ¥' + r.dataset.barVal; });

    $('txList').addEventListener('click', function (e) {
      var bp = e.target.closest('[data-bpick]'); if (bp) { e.stopPropagation(); batchSelected[bp.dataset.bpick] = !batchSelected[bp.dataset.bpick]; renderAll(); return; }
      var rbToggle = e.target.closest('[data-toggle-rb]');
      if (rbToggle) { e.stopPropagation(); var next = S.toggleReimburse(rbToggle.dataset.toggleRb); if (next) { toast(next === 'reimbursed' ? '已标记为【已报销】' : '已改回【未报销】'); renderAll(); } return; }
      if (e.target.closest('#emptyAddBtn')) { openTxModal(null); return; }
      if (e.target.closest('#emptySeedBtn')) { S.seedDemo(curYM()); toast('已载入本月示例账单'); renderAll(); return; }
      var row = e.target.closest('[data-edit-id]');
      if (row) {
        if (batchMode) { var txB = S.getById(row.dataset.editId); if (txB && txB.reimburseStatus === 'pending') { batchSelected[txB.id] = !batchSelected[txB.id]; renderAll(); } return; }
        var tx = S.getById(row.dataset.editId); if (tx) openTxModal(tx);
      }
    });
    $('activeFilterBar').addEventListener('click', function (e) { if (e.target.closest('#clearCatFilterBtn')) { filterCat = null; renderAll(); } });

    /* 记账弹窗 */
    $('txModalClose').addEventListener('click', function () { $('txModal').classList.add('hidden'); });
    $('txModal').addEventListener('click', function (e) { if (e.target === $('txModal')) $('txModal').classList.add('hidden'); });
    $('tplStrip').addEventListener('click', function (e) {
      var b = e.target.closest('[data-apply-tpl]'); if (!b) return;
      var list = S.data.templates || [], tpl = null;
      for (var i = 0; i < list.length; i++) if (list[i].id === b.dataset.applyTpl) { tpl = list[i]; break; }
      if (!tpl) return;
      formType = tpl.type; formCat = tpl.category; formReimburse = tpl.reimburseStatus || 'none';
      formTags = (tpl.tags || []).slice(); formExcludeBudget = !!tpl.excludeBudget;
      $('txAmount').value = S.centsToPlain(tpl.amountCents);
      $('txNote').value = tpl.note || '';
      document.querySelectorAll('#formTypeSeg .seg-btn').forEach(function (x) { x.classList.toggle('active', x.dataset.ftype === formType); });
      syncReimburseFormUI(); renderCatGrid(); renderQuickStrip(); updateCalcPreview();
      toast('已套用模板：' + tpl.name);
    });
    $('formTypeSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ftype]'); if (!b) return;
      formType = b.dataset.ftype; if (formType === 'income') { formReimburse = 'none'; formExcludeBudget = false; }
      document.querySelectorAll('#formTypeSeg .seg-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
      syncReimburseFormUI(); renderCatGrid(); renderQuickStrip();
    });
    $('formWorkSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-work]'); if (!b) return;
      if (b.dataset.work === 'normal') formReimburse = 'none'; else if (formReimburse === 'none') formReimburse = 'pending';
      syncReimburseFormUI();
    });
    $('formReimburseSeg').addEventListener('click', function (e) { var b = e.target.closest('[data-rstatus]'); if (b) { formReimburse = b.dataset.rstatus; syncReimburseFormUI(); } });
    $('quickStrip').addEventListener('click', function (e) {
      if (e.target.closest('#qsExcludeBtn')) { formExcludeBudget = !formExcludeBudget; renderQuickStrip(); return; }
      if (e.target.closest('#qsSaveTplBtn')) { formSaveAsTpl = !formSaveAsTpl; renderQuickStrip(); return; }
      var qt = e.target.closest('[data-qtag]');
      if (qt) { var tg = qt.dataset.qtag, i = formTags.indexOf(tg); if (i === -1) formTags.push(tg); else formTags.splice(i, 1); renderQuickStrip(); return; }
      if (e.target.closest('#qsAddTagBtn')) { var added = S.addTag(prompt('输入新标签名称：')); if (added) { if (formTags.indexOf(added) === -1) formTags.push(added); renderQuickStrip(); renderAll(); } }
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
      if (cents > S.MAX_CENTS) { toast('单笔金额不能超过 99,999,999.99 元'); return; }
      var dt = $('txDate').value || S.todayStr(), note = $('txNote').value.trim();
      S.upsert({ id: editingId, type: formType, category: formCat, amountCents: cents, date: dt, note: note, reimburseStatus: formReimburse, tags: formTags, excludeBudget: formExcludeBudget });
      if (formSaveAsTpl && !editingId) {
        S.addTemplate({ name: note || C.get(formCat).name, type: formType, category: formCat, amountCents: cents, reimburseStatus: formReimburse, tags: formTags, excludeBudget: formExcludeBudget, note: note });
      }
      $('txModal').classList.add('hidden');
      var p = dt.split('-'); curYear = parseInt(p[0], 10); curMonth = parseInt(p[1], 10); repYear = curYear; repMonth = curMonth;
      toast(editingId ? '已更新账单' : (formSaveAsTpl ? '记账成功并已存为模板' : '记账成功')); renderAll();
    });
    $('txDeleteBtn').addEventListener('click', function () {
      if (editingId && confirm('确定删除这笔账单吗？')) { S.remove(editingId); $('txModal').classList.add('hidden'); toast('已删除'); renderAll(); }
    });

    /* 预算 & 结转弹窗 */
    $('budgetEditBtn').addEventListener('click', openBudgetModal);
    $('gaugeSub').addEventListener('click', function (e) { if (e.target.closest('#guideSetBudgetBtn')) openBudgetModal(); });
    $('budgetModalClose').addEventListener('click', function () { $('budgetModal').classList.add('hidden'); });
    $('budgetModal').addEventListener('click', function (e) { if (e.target === $('budgetModal')) $('budgetModal').classList.add('hidden'); });
    document.querySelectorAll('[data-bval]').forEach(function (b) { b.addEventListener('click', function () { $('budgetInput').value = b.dataset.bval; }); });
    $('budgetForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var v = parseFloat($('budgetInput').value);
      S.setBudget(curYM(), isNaN(v) ? 0 : v);
      S.setRollover($('rolloverToggle').checked);
      $('budgetModal').classList.add('hidden'); toast('预计生活费已更新'); renderAll();
    });

    /* 数据、主题、模板与固定账单 */
    $('dataBtn').addEventListener('click', function () { refreshDataModal(); $('dataModal').classList.remove('hidden'); });
    $('dataModalClose').addEventListener('click', function () { $('dataModal').classList.add('hidden'); });
    $('dataModal').addEventListener('click', function (e) { if (e.target === $('dataModal')) $('dataModal').classList.add('hidden'); });
    $('themeSeg').addEventListener('click', function (e) { var b = e.target.closest('[data-tmode]'); if (b) applyTheme(b.dataset.tmode); });
    $('openCatMgrFromData').addEventListener('click', function () { $('dataModal').classList.add('hidden'); openCatManager(); });
    $('openCatMgrFromTx').addEventListener('click', function () { cmType = formType; openCatManager(); });
    $('openTplMgrBtn').addEventListener('click', function () { $('dataModal').classList.add('hidden'); openTplManager(); });
    $('openRecMgrBtn').addEventListener('click', function () { $('dataModal').classList.add('hidden'); openRecManager(); });

    $('tplModalClose').addEventListener('click', function () { $('tplModal').classList.add('hidden'); });
    $('tplModal').addEventListener('click', function (e) { if (e.target === $('tplModal')) $('tplModal').classList.add('hidden'); });
    $('tplMgrList').addEventListener('click', function (e) { var b = e.target.closest('[data-del-tpl]'); if (b) { S.deleteTemplate(b.dataset.delTpl); openTplManager(); toast('已删除模板'); } });

    $('recModalClose').addEventListener('click', function () { $('recModal').classList.add('hidden'); });
    $('recModal').addEventListener('click', function (e) { if (e.target === $('recModal')) $('recModal').classList.add('hidden'); });
    $('recWorkSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-recrb]'); if (!b) return;
      recReimburse = b.dataset.recrb;
      document.querySelectorAll('#recWorkSeg .seg-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
    });
    $('recList').addEventListener('click', function (e) {
      var tg = e.target.closest('[data-tog-rec]'); if (tg) { S.toggleRecurring(tg.dataset.togRec); openRecManager(); renderAll(); return; }
      var dl = e.target.closest('[data-del-rec]'); if (dl) { S.deleteRecurring(dl.dataset.delRec); openRecManager(); renderAll(); toast('已删除固定账单'); }
    });
    $('recForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('recName').value.trim(), cents = S.toCents($('recAmount').value);
      if (!name || cents <= 0) { toast('请填写有效名称和金额'); return; }
      if (cents > S.MAX_CENTS) { toast('单笔金额不能超过 99,999,999.99 元'); return; }
      S.addRecurring({ name: name, amountCents: cents, category: $('recCat').value, dayOfMonth: $('recDay').value, reimburseStatus: recReimburse });
      $('recName').value = ''; $('recAmount').value = '';
      openRecManager(); renderAll(); toast('已添加固定账单');
    });

    $('addTagFromDataBtn').addEventListener('click', function () { if (S.addTag(prompt('输入新标签名称：'))) { renderDataTags(); renderAll(); toast('已新增标签'); } });
    $('dataTagList').addEventListener('click', function (e) { var dt = e.target.closest('[data-del-tag]'); if (dt) { S.deleteTag(dt.dataset.delTag); renderDataTags(); renderAll(); toast('已移除预设标签'); } });
    $('undoRestoreBtn').addEventListener('click', function () {
      if (confirm('确定撤回上次覆盖，还原到恢复前的数据吗？') && S.undoRestore()) { refreshDataModal(); renderAll(); toast('已成功撤回至恢复前的数据'); }
    });
    $('exportCsvBtn').addEventListener('click', function () { downloadFile('简账_' + curYM() + '.csv', S.exportCSV(), 'text/csv;charset=utf-8;'); toast('已导出 CSV 表格'); });
    $('exportJsonBtn').addEventListener('click', function () { downloadFile('ledger_backup.json', JSON.stringify(S.data, null, 2), 'application/json'); toast('已导出 JSON 备份（不含网盘密码）'); });
    $('importJsonInput').addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      var reader = new FileReader(); reader.onload = function () { confirmRestore(reader.result, '该本地备份文件'); };
      reader.readAsText(f); e.target.value = '';
    });
    $('seedDemoBtn').addEventListener('click', function () { S.seedDemo(curYM()); $('dataModal').classList.add('hidden'); toast('已载入本月示例账单'); renderAll(); });
    $('clearAllBtn').addEventListener('click', function () {
      if (confirm('确定清空所有本地账单吗？（清空前会自动保留撤销快照，可在设置中撤回）')) {
        S.clearAll(); $('dataModal').classList.add('hidden');
        toast('已清空所有账单，可在「数据 / 设置」中撤销'); renderAll();
      }
    });

    /* WebDAV */
    $('toggleDavPass').addEventListener('click', function () { var p = $('davPass'); p.type = p.type === 'password' ? 'text' : 'password'; });
    ['davServer', 'davUser', 'davPass', 'davPath'].forEach(function (id) { $(id).addEventListener('change', readDavForm); });
    $('davTestBtn').addEventListener('click', function () {
      var cfg = readDavForm(); setDavBusy(true); setDavStatus('正在测试连接...', true);
      DAV.testConnection(cfg).then(function () { setDavStatus('连接成功！坚果云账号与密码验证通过。', true); })
        .catch(function (err) { setDavStatus(err.message || '连接失败', false); }).then(function () { setDavBusy(false); });
    });
    $('davUploadBtn').addEventListener('click', function () {
      var cfg = readDavForm(); setDavBusy(true); setDavStatus('正在上传备份到云端...', true);
      DAV.upload(cfg, JSON.stringify(S.data, null, 2)).then(function (ts) {
        $('davLastSync').textContent = '上次同步：' + ts; setDavStatus('上传成功！已同步至云端（' + ts + '）', true); toast('云端备份上传成功');
      }).catch(function (err) { setDavStatus(err.message || '上传失败', false); }).then(function () { setDavBusy(false); });
    });
    $('davDownloadBtn').addEventListener('click', function () {
      var cfg = readDavForm(); setDavBusy(true); setDavStatus('正在从云端拉取备份...', true);
      DAV.download(cfg).then(function (rawStr) { $('davStatus').classList.add('hidden'); confirmRestore(rawStr, '云端备份'); })
        .catch(function (err) { setDavStatus(err.message || '拉取失败', false); }).then(function () { setDavBusy(false); });
    });

    /* 分类管理 */
    $('catModalClose').addEventListener('click', function () { $('catModal').classList.add('hidden'); renderCatGrid(); renderAll(); });
    $('catModal').addEventListener('click', function (e) { if (e.target === $('catModal')) { $('catModal').classList.add('hidden'); renderCatGrid(); renderAll(); } });
    $('catMgrTypeSeg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cmtype]'); if (!b) return;
      cmType = b.dataset.cmtype; cmEditId = null; $('catNameInput').value = '';
      $('catEditTitle').textContent = '新增分类'; $('catEditCancel').classList.add('hidden'); renderCatManager();
    });
    $('catMgrList').addEventListener('click', function (e) {
      var mv = e.target.closest('[data-cmove]'); if (mv) { S.moveCategory(cmType, mv.dataset.cid, parseInt(mv.dataset.cmove, 10)); renderCatManager(); return; }
      var ed = e.target.closest('[data-cedit]');
      if (ed) {
        var c = C.get(ed.dataset.cedit); cmEditId = c.id; cmIcon = c.icon || 'dots'; cmColorIdx = 0;
        C.COLORS.forEach(function (cp, i) { if (cp.color === c.color) cmColorIdx = i; });
        $('catNameInput').value = c.name; $('catEditTitle').textContent = '编辑分类'; $('catEditCancel').classList.remove('hidden'); renderCatManager(); return;
      }
      var del = e.target.closest('[data-cdel]');
      if (del && confirm('删除该分类后，其历史账单将安全迁移到“其他”，确定删除吗？')) {
        var r = S.deleteCategory(cmType, del.dataset.cdel);
        if (r.ok) { if (cmEditId === del.dataset.cdel) { cmEditId = null; $('catNameInput').value = ''; } toast(r.migrated > 0 ? ('已删除，' + r.migrated + ' 笔历史账单已迁移至其他') : '已删除分类'); renderCatManager(); renderAll(); }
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

    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) mq.addEventListener('change', function () { if (getThemePref() === 'auto') applyTheme('auto'); });
    }
    window.addEventListener('resize', function () {
      var nowMobile = isMobile();
      if (nowMobile !== lastIsMobile) {
        lastIsMobile = nowMobile;
        if (!$('txModal').classList.contains('hidden')) syncKeypadMode(keypadVisible);
      }
    });
  }

  function closeTopModal() {
    var ids = ['catModal', 'tplModal', 'recModal', 'txModal', 'budgetModal', 'dataModal'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); return true; }
    }
    return false;
  }

  document.addEventListener('DOMContentLoaded', function () {
    applyTheme(getThemePref());
    S.onSaveError = function () { toast('存储空间不足，保存失败！请先导出备份'); };
    S.load();
    if (S.loadError) toast(S.loadError);
    bindEvents(); renderAll();
    if (NAT && typeof NAT.initBackButton === 'function') NAT.initBackButton(closeTopModal, toast);
  });
})();
