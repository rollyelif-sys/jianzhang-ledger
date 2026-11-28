/* 简账 · 数据存储（v1.4.1：模板、固定周期账单、生活费结转、工作报销、#标签、多周期报表） */
(function () {
  var L = window.Ledger = window.Ledger || {};
  var C = L.Categories;
  var KEY = 'mini_ledger_v1';
  var UNDO_KEY = 'mini_ledger_undo_snapshot';
  var MAX_CENTS = 9999999999; // 99,999,999.99 元
  var ID_RE = /^[\w-]{1,40}$/;
  var idSeq = 0;
  var DEFAULT_TAGS = ['出差', '客户招待', '日常'];
  var DEFAULT_TEMPLATES = [
    { id: 'tpl_breakfast', name: '早餐', type: 'expense', category: 'food', amountCents: 1200, reimburseStatus: 'none', tags: ['日常'], excludeBudget: false, note: '早餐' },
    { id: 'tpl_commute',   name: '通勤', type: 'expense', category: 'transport', amountCents: 600, reimburseStatus: 'none', tags: ['日常'], excludeBudget: false, note: '地铁公交' }
  ];

  var BUILTIN_IDS = {};
  (function () {
    var defs = C.cloneDefaults();
    defs.expense.concat(defs.income).forEach(function (c) { BUILTIN_IDS[c.id] = true; });
  })();

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDate(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function safeId(val, prefix) {
    if (typeof val === 'string' && ID_RE.test(val)) return val;
    return prefix + '_' + Date.now() + '_' + (++idSeq) + '_' + Math.floor(Math.random() * 1000);
  }
  function roundToCents(v) {
    if (typeof v !== 'number' || !isFinite(v)) return NaN;
    return Math.round(Number((v * 100).toPrecision(12)));
  }
  function safeDate(val) {
    var s = '';
    if (typeof val === 'number' && isFinite(val)) s = String(Math.floor(val));
    else if (typeof val === 'string') s = val.trim();
    else return null;

    var y, m, d;
    var m1 = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
    if (m1) {
      y = parseInt(m1[1], 10); m = parseInt(m1[2], 10); d = parseInt(m1[3], 10);
    } else {
      var m2 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (!m2) return null;
      y = parseInt(m2[1], 10); m = parseInt(m2[2], 10); d = parseInt(m2[3], 10);
    }
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    var dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return fmtDate(dt);
  }
  function normReimburse(type, status) {
    if (type === 'income') return 'none';
    return (status === 'pending' || status === 'reimbursed') ? status : 'none';
  }
  function reimburseText(status) {
    if (status === 'pending') return '未报销';
    if (status === 'reimbursed') return '已报销';
    return '普通';
  }
  function cleanTags(arr) {
    if (!Array.isArray(arr)) return [];
    var seen = {}, out = [];
    arr.forEach(function (t) {
      if (out.length >= 20) return;
      var s = String(t || '').trim().replace(/^#+/, '').slice(0, 12);
      if (s && !seen[s]) { seen[s] = true; out.push(s); }
    });
    return out;
  }
  function tagsText(arr) {
    return (arr && arr.length) ? arr.map(function (t) { return '#' + t; }).join(' ') : '';
  }

  function sanitizeCategories(rawCats, defs) {
    function cleanSide(arr, defArr, fallbackId) {
      if (!Array.isArray(arr)) return defArr.slice();
      var seen = {}, cleaned = [];
      arr.forEach(function (c) {
        if (!c || typeof c !== 'object') return;
        var cid = safeId(c.id, 'c');
        while (seen[cid]) cid = safeId('', 'c');
        seen[cid] = true;
        cleaned.push({
          id: cid,
          name: String(c.name || '未命名').trim().slice(0, 8) || '未命名',
          icon: C.ICONS[c.icon] ? c.icon : 'dots',
          color: L.util.safeHex(c.color, '#64748b'),
          bg: L.util.safeHex(c.bg, '#f8fafc'),
          system: !!c.system
        });
      });
      if (!cleaned.length) cleaned = defArr.slice();
      var hasFallback = false;
      for (var i = 0; i < cleaned.length; i++) {
        if (cleaned[i].id === fallbackId) {
          cleaned[i].system = true;
          hasFallback = true;
          break;
        }
      }
      if (!hasFallback) {
        for (var j = 0; j < defArr.length; j++) {
          if (defArr[j].id === fallbackId) {
            cleaned.push(Object.assign({}, defArr[j]));
            break;
          }
        }
      }
      return cleaned;
    }
    if (!rawCats || typeof rawCats !== 'object') return defs;
    return {
      expense: cleanSide(rawCats.expense, defs.expense, 'other_out'),
      income: cleanSide(rawCats.income, defs.income, 'other_in')
    };
  }

  function evalExpr(raw) {
    var s = String(raw || '').replace(/\s+/g, '').replace(/[，,]/g, '').replace(/×/g, '*').replace(/÷/g, '/');
    s = s.replace(/[+\-*/.]+$/g, '');
    if (!s || !/^[0-9+\-*/.]+$/.test(s)) return NaN;
    var tokens = s.match(/(\d+(?:\.\d+)?|\.\d+|[+\-*/])/g);
    if (!tokens || tokens.join('') !== s) return NaN;
    var nums = [], ops = [];
    for (var i = 0; i < tokens.length; i++) {
      var tk = tokens[i];
      if (i % 2 === 0) { var v = parseFloat(tk); if (!isFinite(v)) return NaN; nums.push(v); }
      else ops.push(tk);
    }
    if (nums.length !== ops.length + 1) return NaN;
    for (var j = 0; j < ops.length; j++) {
      if (ops[j] === '*' || ops[j] === '/') {
        if (ops[j] === '/' && nums[j + 1] === 0) return NaN;
        nums.splice(j, 2, ops[j] === '*' ? nums[j] * nums[j + 1] : nums[j] / nums[j + 1]);
        ops.splice(j, 1); j--;
      }
    }
    var out = nums[0];
    for (var k = 0; k < ops.length; k++) out = ops[k] === '+' ? out + nums[k + 1] : out - nums[k + 1];
    return isFinite(out) ? out : NaN;
  }

  function migrateData(d) {
    var defs = C.cloneDefaults();
    var skipped = 0;
    var out = {
      version: 5,
      transactions: [],
      defaultBudgetCents: 350000,
      budgetsByMonth: {},
      rolloverEnabled: false,
      categories: defs,
      tags: DEFAULT_TAGS.slice(),
      templates: DEFAULT_TEMPLATES.map(function (t) { return Object.assign({}, t, { tags: t.tags.slice() }); }),
      recurring: []
    };
    if (!d || typeof d !== 'object') {
      if (L.Store) L.Store.lastMigrateSkipped = 0;
      return out;
    }
    if (typeof d.defaultBudgetCents === 'number' && isFinite(d.defaultBudgetCents)) out.defaultBudgetCents = Math.min(MAX_CENTS, Math.max(0, Math.round(d.defaultBudgetCents)));
    else if (typeof d.budget === 'number' && isFinite(d.budget)) out.defaultBudgetCents = Math.min(MAX_CENTS, Math.max(0, roundToCents(d.budget)));
    if (d.budgetsByMonth && typeof d.budgetsByMonth === 'object') {
      Object.keys(d.budgetsByMonth).forEach(function (ym) {
        if (!/^\d{4}-\d{2}$/.test(ym)) return;
        var v = d.budgetsByMonth[ym];
        if (typeof v === 'number' && isFinite(v)) out.budgetsByMonth[ym] = Math.min(MAX_CENTS, Math.max(0, Math.round(v)));
      });
    }
    out.rolloverEnabled = !!d.rolloverEnabled;
    out.categories = sanitizeCategories(d.categories, defs);
    if (Array.isArray(d.tags)) out.tags = cleanTags(d.tags);
    if (Array.isArray(d.templates)) {
      out.templates = d.templates.filter(function (t) { return t && typeof t === 'object'; }).map(function (t) {
        var type = t.type === 'income' ? 'income' : 'expense';
        var cat = (typeof t.category === 'string' && ID_RE.test(t.category)) ? t.category : (type === 'income' ? 'other_in' : 'other_out');
        var ac = (typeof t.amountCents === 'number' && isFinite(t.amountCents)) ? Math.round(t.amountCents) : 0;
        return {
          id: safeId(t.id, 'tpl'),
          name: String(t.name || '模板').trim().slice(0, 10) || '模板',
          type: type,
          category: cat,
          amountCents: Math.min(MAX_CENTS, Math.max(0, ac)),
          reimburseStatus: normReimburse(type, t.reimburseStatus),
          tags: cleanTags(t.tags),
          excludeBudget: type === 'expense' ? !!t.excludeBudget : false,
          note: String(t.note || '').slice(0, 60)
        };
      });
    }
    if (Array.isArray(d.recurring)) {
      out.recurring = d.recurring.filter(function (r) { return r && typeof r === 'object'; }).map(function (r) {
        var cat = (typeof r.category === 'string' && ID_RE.test(r.category)) ? r.category : 'home';
        var ac = (typeof r.amountCents === 'number' && isFinite(r.amountCents)) ? Math.round(r.amountCents) : 0;
        var lym = (typeof r.lastPostedYM === 'string' && /^\d{4}-\d{2}$/.test(r.lastPostedYM)) ? r.lastPostedYM : '';
        return {
          id: safeId(r.id, 'rec'),
          name: String(r.name || '固定支出').trim().slice(0, 14) || '固定支出',
          amountCents: Math.min(MAX_CENTS, Math.max(0, ac)),
          category: cat,
          dayOfMonth: Math.max(1, Math.min(28, parseInt(r.dayOfMonth, 10) || 1)),
          reimburseStatus: normReimburse('expense', r.reimburseStatus),
          enabled: r.enabled !== false,
          lastPostedYM: lym
        };
      });
    }
    if (Array.isArray(d.transactions)) {
      d.transactions.forEach(function (t) {
        if (!t || typeof t !== 'object') { skipped++; return; }
        var dt = safeDate(t.date);
        if (!dt) { skipped++; return; }
        var cents = (typeof t.amountCents === 'number' && isFinite(t.amountCents))
          ? Math.round(t.amountCents)
          : roundToCents(parseFloat(t.amount));
        if (typeof cents !== 'number' || !isFinite(cents) || cents < 0) { skipped++; return; }
        if (cents > MAX_CENTS) cents = MAX_CENTS;
        var type = t.type === 'income' ? 'income' : 'expense';
        var cat = (typeof t.category === 'string' && ID_RE.test(t.category)) ? t.category : (type === 'income' ? 'other_in' : 'other_out');
        out.transactions.push({
          id: safeId(t.id, 'tx'),
          type: type,
          category: cat,
          amountCents: cents,
          date: dt,
          note: String(t.note || '').slice(0, 60),
          reimburseStatus: normReimburse(type, t.reimburseStatus),
          tags: cleanTags(t.tags),
          excludeBudget: type === 'expense' ? !!t.excludeBudget : false
        });
      });
    }
    if (L.Store) L.Store.lastMigrateSkipped = skipped;
    return out;
  }

  var Store = L.Store = {
    MAX_CENTS: MAX_CENTS,
    loadError: null,
    onSaveError: null,
    lastMigrateSkipped: 0,
    data: migrateData(null),

    todayStr: function () { return fmtDate(new Date()); },
    curYM: function () { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); },
    prevYM: function (ym) {
      var p = ym.split('-'), y = parseInt(p[0], 10), m = parseInt(p[1], 10) - 1;
      if (m < 1) { m = 12; y--; }
      return y + '-' + pad2(m);
    },
    mondayOf: function (d) {
      d = d ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : new Date();
      var day = d.getDay();
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (day === 0 ? -6 : 1 - day));
    },
    toCents: function (yuan) {
      var v = parseFloat(yuan);
      return isFinite(v) ? roundToCents(v) : 0;
    },
    evalToCents: function (raw) {
      var v = evalExpr(raw);
      return isNaN(v) ? NaN : roundToCents(v);
    },
    formatCents: function (cents) {
      var abs = Math.abs(cents) / 100;
      return '¥' + abs.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    centsToPlain: function (cents) { return (cents / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1'); },

    load: function () {
      Store.loadError = null;
      var raw = null;
      try { raw = localStorage.getItem(KEY); } catch (e) { Store.loadError = '无法读取本地存储'; return; }
      if (!raw) {
        Store.data = migrateData(null);
        C.syncFromStore(Store.data.categories);
        Store.save();
        return;
      }
      try {
        var parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') throw new Error('Invalid root');
        Store.data = migrateData(parsed);
        C.syncFromStore(Store.data.categories);
        Store.save();
      } catch (e) {
        try { localStorage.setItem('mini_ledger_v1_corrupt_' + Date.now(), raw); } catch (e2) {}
        Store.loadError = '检测到本地数据异常，已保留原始副本，未覆盖原数据';
        C.syncFromStore(Store.data.categories);
      }
    },
    save: function () {
      try {
        localStorage.setItem(KEY, JSON.stringify(Store.data));
        return true;
      } catch (e) {
        if (typeof Store.onSaveError === 'function') Store.onSaveError(e);
        return false;
      }
    },

    /* 预算与上月结转 */
    getBudgetCents: function (ym) {
      var map = Store.data.budgetsByMonth || {};
      return Object.prototype.hasOwnProperty.call(map, ym) ? map[ym] : (Store.data.defaultBudgetCents || 0);
    },
    setBudget: function (ym, yuan) {
      var v = parseFloat(yuan);
      var cents = isFinite(v) ? Math.min(MAX_CENTS, Math.max(0, roundToCents(v))) : 0;
      Store.data.budgetsByMonth[ym] = cents; Store.data.defaultBudgetCents = cents; Store.save();
    },
    setRollover: function (enabled) {
      Store.data.rolloverEnabled = !!enabled; Store.save();
    },
    getRolloverCents: function (ym) {
      if (!Store.data.rolloverEnabled) return 0;
      var pym = Store.prevYM(ym);
      var pBudget = Store.getBudgetCents(pym);
      if (!pBudget || pBudget <= 0) return 0;
      var pStats = Store.monthStats(pym);
      var rem = pBudget - pStats.budgetExpenseCents;
      return rem > 0 ? rem : 0;
    },

    /* 账单 CRUD */
    upsert: function (tx) {
      tx.reimburseStatus = normReimburse(tx.type, tx.reimburseStatus);
      tx.tags = cleanTags(tx.tags);
      tx.excludeBudget = tx.type === 'expense' ? !!tx.excludeBudget : false;
      tx.note = String(tx.note || '').slice(0, 60);
      if (tx.id) {
        for (var i = 0; i < Store.data.transactions.length; i++) {
          if (Store.data.transactions[i].id === tx.id) { Store.data.transactions[i] = tx; Store.save(); return tx; }
        }
      }
      tx.id = 'tx_' + Date.now() + '_' + (++idSeq) + '_' + Math.floor(Math.random() * 1000);
      Store.data.transactions.unshift(tx); Store.save(); return tx;
    },
    remove: function (id) { Store.data.transactions = Store.data.transactions.filter(function (t) { return t.id !== id; }); Store.save(); },
    getById: function (id) {
      for (var i = 0; i < Store.data.transactions.length; i++) if (Store.data.transactions[i].id === id) return Store.data.transactions[i];
      return null;
    },

    /* 快捷模板 */
    addTemplate: function (tpl) {
      var item = {
        id: 'tpl_' + Date.now() + '_' + (++idSeq) + '_' + Math.floor(Math.random() * 100),
        name: String(tpl.name || '常用模板').trim().slice(0, 10),
        type: tpl.type === 'income' ? 'income' : 'expense',
        category: tpl.category || 'food',
        amountCents: Math.min(MAX_CENTS, Math.max(0, Math.round(tpl.amountCents || 0))),
        reimburseStatus: normReimburse(tpl.type, tpl.reimburseStatus),
        tags: cleanTags(tpl.tags),
        excludeBudget: tpl.type === 'expense' ? !!tpl.excludeBudget : false,
        note: String(tpl.note || '').slice(0, 60)
      };
      Store.data.templates.unshift(item);
      Store.save();
      return item;
    },
    deleteTemplate: function (id) {
      Store.data.templates = Store.data.templates.filter(function (t) { return t.id !== id; });
      Store.save();
    },

    /* 固定周期账单 / 订阅管理 */
    addRecurring: function (r) {
      var item = {
        id: 'rec_' + Date.now() + '_' + (++idSeq) + '_' + Math.floor(Math.random() * 100),
        name: String(r.name || '固定开销').trim().slice(0, 14),
        amountCents: Math.min(MAX_CENTS, Math.max(0, Math.round(r.amountCents || 0))),
        category: r.category || 'home',
        dayOfMonth: Math.max(1, Math.min(28, parseInt(r.dayOfMonth, 10) || 1)),
        reimburseStatus: normReimburse('expense', r.reimburseStatus),
        enabled: true,
        lastPostedYM: ''
      };
      Store.data.recurring.push(item);
      Store.save();
      return item;
    },
    toggleRecurring: function (id) {
      for (var i = 0; i < Store.data.recurring.length; i++) {
        if (Store.data.recurring[i].id === id) {
          Store.data.recurring[i].enabled = !Store.data.recurring[i].enabled;
          Store.save();
          return Store.data.recurring[i].enabled;
        }
      }
      return false;
    },
    deleteRecurring: function (id) {
      Store.data.recurring = Store.data.recurring.filter(function (r) { return r.id !== id; });
      Store.save();
    },
    getDueRecurring: function () {
      var now = new Date(), ym = Store.curYM(), todayDay = now.getDate();
      return (Store.data.recurring || []).filter(function (r) {
        return r.enabled && r.amountCents > 0 && r.dayOfMonth <= todayDay && r.lastPostedYM !== ym;
      });
    },
    postDueRecurring: function () {
      var ym = Store.curYM(), due = Store.getDueRecurring(), count = 0;
      due.forEach(function (r) {
        Store.upsert({
          type: 'expense',
          category: r.category,
          amountCents: r.amountCents,
          date: ym + '-' + pad2(r.dayOfMonth),
          note: r.name + '（固定周期）',
          reimburseStatus: r.reimburseStatus || 'none',
          tags: ['固定开销'],
          excludeBudget: false
        });
        r.lastPostedYM = ym;
        count++;
      });
      if (count > 0) Store.save();
      return count;
    },

    /* 标签管理 */
    addTag: function (name) {
      var s = String(name || '').trim().replace(/^#+/, '').slice(0, 12);
      if (!s) return null;
      if (Store.data.tags.indexOf(s) === -1) { Store.data.tags.push(s); Store.save(); }
      return s;
    },
    deleteTag: function (name) { Store.data.tags = Store.data.tags.filter(function (t) { return t !== name; }); Store.save(); },
    allUsedTags: function () {
      var map = {}, list = [];
      (Store.data.tags || []).forEach(function (t) { if (!map[t]) { map[t] = true; list.push(t); } });
      Store.data.transactions.forEach(function (tx) { (tx.tags || []).forEach(function (t) { if (!map[t]) { map[t] = true; list.push(t); } }); });
      return list;
    },

    /* 报销状态切换 & 批量核销 */
    toggleReimburse: function (id) {
      var tx = Store.getById(id);
      if (!tx || tx.type !== 'expense') return null;
      tx.reimburseStatus = tx.reimburseStatus === 'pending' ? 'reimbursed' : 'pending';
      Store.save(); return tx.reimburseStatus;
    },
    batchMarkReimbursed: function (ids) {
      var idMap = {}, count = 0;
      (ids || []).forEach(function (id) { idMap[id] = true; });
      Store.data.transactions.forEach(function (t) {
        if (idMap[t.id] && t.type === 'expense' && t.reimburseStatus === 'pending') { t.reimburseStatus = 'reimbursed'; count++; }
      });
      if (count > 0) Store.save();
      return count;
    },
    allReimburseStats: function () {
      var list = Store.data.transactions.filter(function (t) {
        return t.type === 'expense' && (t.reimburseStatus === 'pending' || t.reimburseStatus === 'reimbursed');
      }).sort(function (a, b) { if (a.date !== b.date) return b.date.localeCompare(a.date); return (b.id || '').localeCompare(a.id || ''); });
      var pendingCents = 0, pendingCount = 0, reimbursedCents = 0, reimbursedCount = 0;
      list.forEach(function (t) {
        if (t.reimburseStatus === 'pending') { pendingCents += t.amountCents; pendingCount++; }
        else { reimbursedCents += t.amountCents; reimbursedCount++; }
      });
      return { list: list, pendingCents: pendingCents, pendingCount: pendingCount, reimbursedCents: reimbursedCents, reimbursedCount: reimbursedCount };
    },

    /* 分类管理 */
    addCategory: function (type, item) {
      var list = Store.data.categories[type];
      var cat = { id: 'c_' + Date.now() + '_' + (++idSeq) + '_' + Math.floor(Math.random() * 100), name: String(item.name || '').trim().slice(0, 8), icon: C.ICONS[item.icon] ? item.icon : 'dots', color: L.util.safeHex(item.color, '#64748b'), bg: L.util.safeHex(item.bg, '#f8fafc') };
      var idx = list.length;
      for (var i = 0; i < list.length; i++) { if (list[i].system) { idx = i; break; } }
      list.splice(idx, 0, cat); C.syncFromStore(Store.data.categories); Store.save(); return cat;
    },
    updateCategory: function (type, id, patch) {
      var list = Store.data.categories[type];
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) {
          list[i].name = String(patch.name || '').trim().slice(0, 8) || list[i].name;
          list[i].icon = C.ICONS[patch.icon] ? patch.icon : list[i].icon;
          list[i].color = L.util.safeHex(patch.color, list[i].color);
          list[i].bg = L.util.safeHex(patch.bg, list[i].bg);
          break;
        }
      }
      C.syncFromStore(Store.data.categories); Store.save();
    },
    moveCategory: function (type, id, dir) {
      var list = Store.data.categories[type], idx = -1;
      for (var i = 0; i < list.length; i++) { if (list[i].id === id) { idx = i; break; } }
      var target = idx + dir;
      if (idx < 0 || target < 0 || target >= list.length) return;
      var tmp = list[idx]; list[idx] = list[target]; list[target] = tmp;
      C.syncFromStore(Store.data.categories); Store.save();
    },
    deleteCategory: function (type, id) {
      var list = Store.data.categories[type], fallback = type === 'income' ? 'other_in' : 'other_out';
      for (var i = 0; i < list.length; i++) if (list[i].id === id && list[i].system) return { ok: false, migrated: 0 };
      var migrated = 0;
      Store.data.transactions.forEach(function (t) { if (t.category === id) { t.category = fallback; migrated++; } });
      Store.data.categories[type] = list.filter(function (c) { return c.id !== id; });
      C.syncFromStore(Store.data.categories); Store.save();
      return { ok: true, migrated: migrated };
    },

    monthStats: function (ym) {
      var list = Store.data.transactions.filter(function (t) { return t.date && t.date.slice(0, 7) === ym; });
      list.sort(function (a, b) { if (a.date !== b.date) return b.date.localeCompare(a.date); return (b.id || '').localeCompare(a.id || ''); });
      var expenseCents = 0, personalExpenseCents = 0, budgetExpenseCents = 0, incomeCents = 0;
      list.forEach(function (t) {
        var c = t.amountCents || 0;
        if (t.type === 'expense') {
          expenseCents += c;
          if ((t.reimburseStatus || 'none') === 'none') {
            personalExpenseCents += c;
            if (!t.excludeBudget) budgetExpenseCents += c;
          }
        } else incomeCents += c;
      });
      return { list: list, expenseCents: expenseCents, personalExpenseCents: personalExpenseCents, budgetExpenseCents: budgetExpenseCents, incomeCents: incomeCents, balanceCents: incomeCents - expenseCents };
    },

    periodStats: function (mode, anchor, includeReimburse) {
      var all = Store.data.transactions.slice();
      var list = [], label = '', buckets = [], avgLabel = '日均支出', avgDiv = 1;
      var i, d, ds, startStr, endStr;

      if (mode === 'week') {
        var mon = Store.mondayOf(anchor.weekStart || new Date());
        var sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
        startStr = fmtDate(mon); endStr = fmtDate(sun);
        label = (mon.getMonth() + 1) + '/' + mon.getDate() + ' - ' + (sun.getMonth() + 1) + '/' + sun.getDate();
        var wNames = ['一', '二', '三', '四', '五', '六', '日'], dayMap = {};
        for (i = 0; i < 7; i++) {
          d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
          ds = fmtDate(d); dayMap[ds] = i;
          buckets.push({ label: wNames[i], fullLabel: (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + wNames[i], cents: 0 });
        }
        list = all.filter(function (t) { return t.date >= startStr && t.date <= endStr; });
        avgDiv = 7;
        list.forEach(function (t) {
          if (t.type === 'expense' && (includeReimburse || (t.reimburseStatus || 'none') === 'none')) {
            var idx = dayMap[t.date]; if (idx !== undefined) buckets[idx].cents += t.amountCents;
          }
        });
      } else if (mode === 'month') {
        var ym = anchor.year + '-' + pad2(anchor.month);
        label = anchor.year + '年' + anchor.month + '月';
        var daysInM = new Date(anchor.year, anchor.month, 0).getDate();
        for (i = 1; i <= daysInM; i++) buckets.push({ label: (i === 1 || i % 5 === 0 || i === daysInM) ? String(i) : '', fullLabel: anchor.month + '月' + i + '日', cents: 0 });
        list = all.filter(function (t) { return t.date && t.date.slice(0, 7) === ym; });
        avgDiv = daysInM;
        list.forEach(function (t) {
          if (t.type === 'expense' && (includeReimburse || (t.reimburseStatus || 'none') === 'none')) {
            var dn = parseInt(t.date.slice(8, 10), 10); if (dn >= 1 && dn <= daysInM) buckets[dn - 1].cents += t.amountCents;
          }
        });
      } else if (mode === 'year') {
        var yStr = String(anchor.year);
        label = yStr + '年'; avgLabel = '月均支出'; avgDiv = 12;
        for (i = 1; i <= 12; i++) buckets.push({ label: i + '月', fullLabel: yStr + '年' + i + '月', cents: 0 });
        list = all.filter(function (t) { return t.date && t.date.slice(0, 4) === yStr; });
        list.forEach(function (t) {
          if (t.type === 'expense' && (includeReimburse || (t.reimburseStatus || 'none') === 'none')) {
            var mn = parseInt(t.date.slice(5, 7), 10); if (mn >= 1 && mn <= 12) buckets[mn - 1].cents += t.amountCents;
          }
        });
      } else {
        label = '全部历史'; list = all;
        var yearsMap = {};
        list.forEach(function (t) { if (t.date) yearsMap[t.date.slice(0, 4)] = true; });
        var years = Object.keys(yearsMap).sort();
        if (years.length <= 1) {
          var onlyY = years[0] || String(new Date().getFullYear());
          avgLabel = '月均支出'; avgDiv = 12;
          for (i = 1; i <= 12; i++) buckets.push({ label: i + '月', fullLabel: onlyY + '年' + i + '月', cents: 0 });
          list.forEach(function (t) {
            if (t.type === 'expense' && (includeReimburse || (t.reimburseStatus || 'none') === 'none')) {
              var mn = parseInt(t.date.slice(5, 7), 10); if (mn >= 1 && mn <= 12) buckets[mn - 1].cents += t.amountCents;
            }
          });
        } else {
          avgLabel = '年均支出'; avgDiv = years.length;
          var yIdx = {};
          years.forEach(function (yr, idx) { yIdx[yr] = idx; buckets.push({ label: yr, fullLabel: yr + '年', cents: 0 }); });
          list.forEach(function (t) {
            if (t.type === 'expense' && (includeReimburse || (t.reimburseStatus || 'none') === 'none')) {
              var idx2 = yIdx[t.date.slice(0, 4)]; if (idx2 !== undefined) buckets[idx2].cents += t.amountCents;
            }
          });
        }
      }

      list.sort(function (a, b) { if (a.date !== b.date) return b.date.localeCompare(a.date); return (b.id || '').localeCompare(a.id || ''); });

      var totalExp = 0, personalExp = 0, reimburseExp = 0, pendingC = 0, reimbursedC = 0, incomeC = 0, chartExp = 0, byCat = {};
      list.forEach(function (t) {
        var c = t.amountCents || 0;
        if (t.type === 'expense') {
          totalExp += c;
          var rs = t.reimburseStatus || 'none';
          if (rs === 'none') personalExp += c;
          else { reimburseExp += c; if (rs === 'pending') pendingC += c; else reimbursedC += c; }
          if (includeReimburse || rs === 'none') { chartExp += c; byCat[t.category] = (byCat[t.category] || 0) + c; }
        } else incomeC += c;
      });

      return {
        mode: mode, label: label, list: list,
        totalExpenseCents: totalExp, personalExpenseCents: personalExp, reimburseExpenseCents: reimburseExp,
        pendingCents: pendingC, reimbursedCents: reimbursedC,
        incomeCents: incomeC, balanceCents: incomeC - totalExp,
        chartExpenseCents: chartExp, byCat: byCat, buckets: buckets,
        avgLabel: avgLabel, avgCents: Math.round(chartExp / Math.max(1, avgDiv))
      };
    },

    seedDemo: function (ym) {
      var parts = ym.split('-'), y = parseInt(parts[0], 10), m = parseInt(parts[1], 10);
      var today = new Date(), maxD = (today.getFullYear() === y && today.getMonth() + 1 === m) ? today.getDate() : 26;
      var samples = [
        { type: 'income',  category: 'salary',    cents: 950000, note: '本月工资到账', d: 1, rs: 'none', tags: [], ex: false },
        { type: 'expense', category: 'home',      cents: 165000, note: '房租水电', d: 2, rs: 'none', tags: ['日常'], ex: false },
        { type: 'expense', category: 'food',      cents: 4250,   note: '午饭轻食沙拉', d: Math.min(3, maxD), rs: 'none', tags: ['日常'], ex: false },
        { type: 'expense', category: 'coffee',    cents: 2800,   note: '生椰拿铁', d: Math.min(4, maxD), rs: 'none', tags: ['日常'], ex: false },
        { type: 'expense', category: 'transport', cents: 6800,   note: '出差高铁打车', d: Math.min(5, maxD), rs: 'pending', tags: ['出差'], ex: false },
        { type: 'expense', category: 'shopping',  cents: 129900, note: '换新降噪耳机', d: Math.min(8, maxD), rs: 'none', tags: [], ex: true },
        { type: 'expense', category: 'food',      cents: 32000,  note: '请客户吃饭', d: Math.min(10, maxD), rs: 'pending', tags: ['客户招待'], ex: false },
        { type: 'expense', category: 'food',      cents: 12800,  note: '朋友小聚火锅', d: Math.min(11, maxD), rs: 'reimbursed', tags: ['出差'], ex: false },
        { type: 'income',  category: 'parttime',  cents: 60000,  note: '周末设计外包', d: Math.min(13, maxD), rs: 'none', tags: [], ex: false },
        { type: 'expense', category: 'fun',       cents: 7600,   note: '周末看电影', d: Math.min(15, maxD), rs: 'none', tags: [], ex: false },
        { type: 'expense', category: 'study',     cents: 8900,   note: '买两本技术书', d: Math.min(18, maxD), rs: 'none', tags: [], ex: false },
        { type: 'expense', category: 'food',      cents: 3600,   note: '晚餐外卖', d: maxD, rs: 'none', tags: ['日常'], ex: false }
      ];
      samples.forEach(function (s, idx) {
        Store.data.transactions.push({
          id: 'demo_' + Date.now() + '_' + idx, type: s.type, category: s.category,
          amountCents: s.cents, date: ym + '-' + pad2(Math.max(1, s.d)), note: s.note,
          reimburseStatus: s.rs, tags: s.tags, excludeBudget: s.ex
        });
      });
      Store.save();
    },

    exportCSV: function () {
      var rows = [['日期', '类型', '分类', '金额', '报销状态', '标签', '备注']];
      Store.data.transactions.forEach(function (t) {
        var note = '"' + String(t.note || '').replace(/"/g, '""') + '"';
        rows.push([t.date, t.type === 'expense' ? '支出' : '收入', C.get(t.category).name, (t.amountCents / 100).toFixed(2), reimburseText(t.reimburseStatus), tagsText(t.tags), note]);
      });
      return '\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n');
    },

    exportPendingReimburseCSV: function (tagFilter) {
      var st = Store.allReimburseStats();
      var pending = st.list.filter(function (t) {
        if (t.reimburseStatus !== 'pending') return false;
        if (tagFilter && (t.tags || []).indexOf(tagFilter) === -1) return false;
        return true;
      });
      var sumC = 0, title = tagFilter ? ('简账 · 未报销明细清单 (#' + tagFilter + ')') : '简账 · 未报销明细清单';
      var rows = [[title], ['日期', '分类', '金额', '报销状态', '标签', '备注']];
      pending.forEach(function (t) {
        sumC += t.amountCents;
        var note = '"' + String(t.note || '').replace(/"/g, '""') + '"';
        rows.push([t.date, C.get(t.category).name, (t.amountCents / 100).toFixed(2), '未报销', tagsText(t.tags), note]);
      });
      rows.push(['合计(' + pending.length + '笔)', '', (sumC / 100).toFixed(2), '', '', '']);
      return '\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n');
    },

    exportPeriodReportCSV: function (st, includeReimburse) {
      var modeName = { week: '周报', month: '月报', year: '年报', all: '总报' }[st.mode] || '报表';
      var rows = [
        ['简账 · ' + modeName + ' (' + st.label + ')'],
        ['统计口径', includeReimburse ? '含工作支出' : '仅个人支出'],
        ['总支出', (st.totalExpenseCents / 100).toFixed(2), '个人支出', (st.personalExpenseCents / 100).toFixed(2)],
        ['工作支出', (st.reimburseExpenseCents / 100).toFixed(2), '未报销/已报销', (st.pendingCents / 100).toFixed(2) + ' / ' + (st.reimbursedCents / 100).toFixed(2)],
        ['总收入', (st.incomeCents / 100).toFixed(2), '净结余', (st.balanceCents / 100).toFixed(2)],
        [],
        ['分类支出汇总（' + (includeReimburse ? '含工作支出' : '仅个人支出') + '）'],
        ['分类', '支出金额', '占比']
      ];
      Object.keys(st.byCat).map(function (k) { return { name: C.get(k).name, cents: st.byCat[k] }; })
        .sort(function (a, b) { return b.cents - a.cents; })
        .forEach(function (item) {
          var pct = st.chartExpenseCents > 0 ? ((item.cents / st.chartExpenseCents) * 100).toFixed(1) + '%' : '0%';
          rows.push([item.name, (item.cents / 100).toFixed(2), pct]);
        });
      rows.push([], ['逐笔账单明细'], ['日期', '类型', '分类', '金额', '报销状态', '标签', '备注']);
      st.list.forEach(function (t) {
        var note = '"' + String(t.note || '').replace(/"/g, '""') + '"';
        rows.push([t.date, t.type === 'expense' ? '支出' : '收入', C.get(t.category).name, (t.amountCents / 100).toFixed(2), reimburseText(t.reimburseStatus), tagsText(t.tags), note]);
      });
      return '\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n');
    },

    inspectBackup: function (str) {
      try {
        var d = JSON.parse(str); if (!d || !Array.isArray(d.transactions)) return { ok: false };
        var customCount = 0;
        if (d.categories && Array.isArray(d.categories.expense) && Array.isArray(d.categories.income)) {
          d.categories.expense.concat(d.categories.income).forEach(function (c) { if (c && c.id && !BUILTIN_IDS[c.id]) customCount++; });
        }
        return { ok: true, txCount: d.transactions.length, customCatCount: customCount };
      } catch (e) { return { ok: false }; }
    },
    saveUndoSnapshot: function () { try { localStorage.setItem(UNDO_KEY, JSON.stringify(Store.data)); } catch (e) {} },
    hasUndoSnapshot: function () { try { return !!localStorage.getItem(UNDO_KEY); } catch (e) { return false; } },
    undoRestore: function () {
      try {
        var raw = localStorage.getItem(UNDO_KEY); if (!raw) return false;
        var d = JSON.parse(raw); if (!d || !Array.isArray(d.transactions)) return false;
        Store.data = migrateData(d); C.syncFromStore(Store.data.categories); Store.save();
        localStorage.removeItem(UNDO_KEY); return true;
      } catch (e) { return false; }
    },
    importJSON: function (str, withSnapshot) {
      try {
        var d = JSON.parse(str); if (!d || !Array.isArray(d.transactions)) return false;
        if (withSnapshot) Store.saveUndoSnapshot();
        Store.data = migrateData(d); C.syncFromStore(Store.data.categories); Store.save(); return true;
      } catch (e) { return false; }
    },
    clearAll: function () {
      Store.saveUndoSnapshot();
      Store.data.transactions = [];
      return Store.save();
    }
  };
})();
