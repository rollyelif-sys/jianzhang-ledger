/* 简账 · 数据存储（金额按“分”存整数 amountCents，严格本地时区，分月预算，撤销快照） */
(function () {
  var L = window.Ledger = window.Ledger || {};
  var C = L.Categories;
  var KEY = 'mini_ledger_v1';
  var UNDO_KEY = 'mini_ledger_undo_snapshot';

  var BUILTIN_IDS = {};
  (function () {
    var defs = C.cloneDefaults();
    defs.expense.concat(defs.income).forEach(function (c) { BUILTIN_IDS[c.id] = true; });
  })();

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  /* 安全四则运算解析（严禁 eval），自动容错末尾多余运算符或小数点 */
  function evalExpr(raw) {
    var s = String(raw || '').replace(/\s+/g, '').replace(/[，,]/g, '').replace(/×/g, '*').replace(/÷/g, '/');
    s = s.replace(/[+\-*/.]+$/g, '');
    if (!s || !/^[0-9+\-*/.]+$/.test(s)) return NaN;
    var tokens = s.match(/(\d+(?:\.\d+)?|\.\d+|[+\-*/])/g);
    if (!tokens || tokens.join('') !== s) return NaN;
    var nums = [], ops = [];
    for (var i = 0; i < tokens.length; i++) {
      var tk = tokens[i];
      if (i % 2 === 0) {
        var v = parseFloat(tk);
        if (!isFinite(v)) return NaN;
        nums.push(v);
      } else {
        ops.push(tk);
      }
    }
    if (nums.length !== ops.length + 1) return NaN;
    for (var j = 0; j < ops.length; j++) {
      if (ops[j] === '*' || ops[j] === '/') {
        if (ops[j] === '/' && nums[j + 1] === 0) return NaN;
        var res = ops[j] === '*' ? nums[j] * nums[j + 1] : nums[j] / nums[j + 1];
        nums.splice(j, 2, res);
        ops.splice(j, 1);
        j--;
      }
    }
    var out = nums[0];
    for (var k = 0; k < ops.length; k++) {
      out = ops[k] === '+' ? out + nums[k + 1] : out - nums[k + 1];
    }
    return isFinite(out) ? out : NaN;
  }

  function migrateData(d) {
    var defs = C.cloneDefaults();
    var out = {
      version: 2,
      transactions: [],
      defaultBudgetCents: 350000,
      budgetsByMonth: {},
      categories: defs
    };
    if (!d || typeof d !== 'object') return out;

    if (typeof d.defaultBudgetCents === 'number') out.defaultBudgetCents = Math.max(0, Math.round(d.defaultBudgetCents));
    else if (typeof d.budget === 'number') out.defaultBudgetCents = Math.max(0, Math.round(d.budget * 100));

    if (d.budgetsByMonth && typeof d.budgetsByMonth === 'object') {
      Object.keys(d.budgetsByMonth).forEach(function (ym) {
        var v = d.budgetsByMonth[ym];
        if (typeof v === 'number' && isFinite(v)) out.budgetsByMonth[ym] = Math.max(0, Math.round(v));
      });
    }

    if (d.categories && Array.isArray(d.categories.expense) && Array.isArray(d.categories.income)) {
      out.categories = d.categories;
    }

    if (Array.isArray(d.transactions)) {
      out.transactions = d.transactions.map(function (t) {
        var cents = typeof t.amountCents === 'number'
          ? Math.round(t.amountCents)
          : Math.round((parseFloat(t.amount) || 0) * 100);
        return {
          id: t.id || ('tx_' + Date.now() + '_' + Math.floor(Math.random() * 1000)),
          type: t.type === 'income' ? 'income' : 'expense',
          category: t.category || (t.type === 'income' ? 'other_in' : 'other_out'),
          amountCents: Math.max(0, cents),
          date: t.date || Store.todayStr(),
          note: t.note || ''
        };
      });
    }
    return out;
  }

  var Store = L.Store = {
    data: migrateData(null),

    todayStr: function () {
      var d = new Date();
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    },

    toCents: function (yuan) { return Math.round((parseFloat(yuan) || 0) * 100); },
    evalToCents: function (raw) {
      var v = evalExpr(raw);
      return isNaN(v) ? NaN : Math.round(v * 100);
    },
    formatCents: function (cents) {
      var abs = Math.abs(cents) / 100;
      return '¥' + abs.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    centsToPlain: function (cents) {
      return (cents / 100).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
    },

    load: function () {
      try {
        var raw = localStorage.getItem(KEY);
        if (raw) Store.data = migrateData(JSON.parse(raw));
      } catch (e) {}
      C.syncFromStore(Store.data.categories);
      Store.save();
    },

    save: function () {
      try { localStorage.setItem(KEY, JSON.stringify(Store.data)); } catch (e) {}
    },

    getBudgetCents: function (ym) {
      var map = Store.data.budgetsByMonth || {};
      if (Object.prototype.hasOwnProperty.call(map, ym)) return map[ym];
      return Store.data.defaultBudgetCents || 0;
    },

    setBudget: function (ym, yuan) {
      var cents = Math.max(0, Math.round((parseFloat(yuan) || 0) * 100));
      Store.data.budgetsByMonth[ym] = cents;
      Store.data.defaultBudgetCents = cents;
      Store.save();
    },

    upsert: function (tx) {
      if (tx.id) {
        for (var i = 0; i < Store.data.transactions.length; i++) {
          if (Store.data.transactions[i].id === tx.id) {
            Store.data.transactions[i] = tx; Store.save(); return tx;
          }
        }
      }
      tx.id = 'tx_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      Store.data.transactions.unshift(tx);
      Store.save();
      return tx;
    },

    remove: function (id) {
      Store.data.transactions = Store.data.transactions.filter(function (t) { return t.id !== id; });
      Store.save();
    },

    getById: function (id) {
      for (var i = 0; i < Store.data.transactions.length; i++) {
        if (Store.data.transactions[i].id === id) return Store.data.transactions[i];
      }
      return null;
    },

    addCategory: function (type, item) {
      var list = Store.data.categories[type];
      var cat = { id: 'c_' + Date.now() + '_' + Math.floor(Math.random() * 100), name: item.name, icon: item.icon, color: item.color, bg: item.bg };
      var idx = list.length;
      for (var i = 0; i < list.length; i++) { if (list[i].system) { idx = i; break; } }
      list.splice(idx, 0, cat);
      C.syncFromStore(Store.data.categories); Store.save();
      return cat;
    },

    updateCategory: function (type, id, patch) {
      var list = Store.data.categories[type];
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) {
          list[i].name = patch.name; list[i].icon = patch.icon; list[i].color = patch.color; list[i].bg = patch.bg;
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
      for (var i = 0; i < list.length; i++) { if (list[i].id === id && list[i].system) return { ok: false, migrated: 0 }; }
      var migrated = 0;
      Store.data.transactions.forEach(function (t) { if (t.category === id) { t.category = fallback; migrated++; } });
      Store.data.categories[type] = list.filter(function (c) { return c.id !== id; });
      C.syncFromStore(Store.data.categories); Store.save();
      return { ok: true, migrated: migrated };
    },

    monthStats: function (ym) {
      var list = Store.data.transactions.filter(function (t) { return t.date && t.date.slice(0, 7) === ym; });
      list.sort(function (a, b) {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.id || '').localeCompare(a.id || '');
      });
      var expenseCents = 0, incomeCents = 0, byCat = {}, byDay = {};
      list.forEach(function (t) {
        var c = t.amountCents || 0;
        if (t.type === 'expense') {
          expenseCents += c;
          byCat[t.category] = (byCat[t.category] || 0) + c;
          var dayNum = parseInt(t.date.slice(8, 10), 10);
          byDay[dayNum] = (byDay[dayNum] || 0) + c;
        } else {
          incomeCents += c;
        }
      });
      return { list: list, expenseCents: expenseCents, incomeCents: incomeCents, balanceCents: incomeCents - expenseCents, byCat: byCat, byDay: byDay };
    },

    seedDemo: function (ym) {
      var parts = ym.split('-'), y = parseInt(parts[0], 10), m = parseInt(parts[1], 10);
      var today = new Date(), maxD = (today.getFullYear() === y && today.getMonth() + 1 === m) ? today.getDate() : 26;
      var samples = [
        { type: 'income',  category: 'salary',    cents: 950000, note: '本月工资到账', d: 1 },
        { type: 'expense', category: 'home',      cents: 165000, note: '房租水电', d: 2 },
        { type: 'expense', category: 'food',      cents: 4250,   note: '午饭轻食沙拉', d: Math.min(3, maxD) },
        { type: 'expense', category: 'coffee',    cents: 2800,   note: '生椰拿铁', d: Math.min(4, maxD) },
        { type: 'expense', category: 'transport', cents: 1800,   note: '地铁充值', d: Math.min(6, maxD) },
        { type: 'expense', category: 'shopping',  cents: 23900,  note: '日用品补货', d: Math.min(8, maxD) },
        { type: 'expense', category: 'food',      cents: 12800,  note: '朋友小聚火锅', d: Math.min(11, maxD) },
        { type: 'income',  category: 'parttime',  cents: 60000,  note: '周末设计外包', d: Math.min(13, maxD) },
        { type: 'expense', category: 'fun',       cents: 7600,   note: '周末看电影', d: Math.min(15, maxD) },
        { type: 'expense', category: 'study',     cents: 8900,   note: '买两本技术书', d: Math.min(18, maxD) },
        { type: 'expense', category: 'health',    cents: 4500,   note: '买维生素', d: Math.min(20, maxD) },
        { type: 'expense', category: 'food',      cents: 3600,   note: '晚餐外卖', d: maxD },
        { type: 'expense', category: 'coffee',    cents: 1990,   note: '下午茶', d: maxD }
      ];
      samples.forEach(function (s, idx) {
        Store.data.transactions.push({ id: 'demo_' + Date.now() + '_' + idx, type: s.type, category: s.category, amountCents: s.cents, date: ym + '-' + pad2(Math.max(1, s.d)), note: s.note });
      });
      Store.save();
    },

    exportCSV: function () {
      var rows = [['日期', '类型', '分类', '金额', '备注']];
      Store.data.transactions.forEach(function (t) {
        var cat = C.get(t.category).name;
        var note = '"' + String(t.note || '').replace(/"/g, '""') + '"';
        rows.push([t.date, t.type === 'expense' ? '支出' : '收入', cat, (t.amountCents / 100).toFixed(2), note]);
      });
      return '\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n');
    },

    /* 备份解析预览（不修改当前数据） */
    inspectBackup: function (str) {
      try {
        var d = JSON.parse(str);
        if (!d || !Array.isArray(d.transactions)) return { ok: false };
        var customCount = 0;
        if (d.categories && Array.isArray(d.categories.expense) && Array.isArray(d.categories.income)) {
          d.categories.expense.concat(d.categories.income).forEach(function (c) {
            if (c && c.id && !BUILTIN_IDS[c.id]) customCount++;
          });
        }
        return { ok: true, txCount: d.transactions.length, customCatCount: customCount };
      } catch (e) { return { ok: false }; }
    },

    saveUndoSnapshot: function () {
      try { localStorage.setItem(UNDO_KEY, JSON.stringify(Store.data)); } catch (e) {}
    },

    hasUndoSnapshot: function () {
      try { return !!localStorage.getItem(UNDO_KEY); } catch (e) { return false; }
    },

    undoRestore: function () {
      try {
        var raw = localStorage.getItem(UNDO_KEY);
        if (!raw) return false;
        var d = JSON.parse(raw);
        if (!d || !Array.isArray(d.transactions)) return false;
        Store.data = migrateData(d);
        C.syncFromStore(Store.data.categories);
        Store.save();
        localStorage.removeItem(UNDO_KEY);
        return true;
      } catch (e) { return false; }
    },

    importJSON: function (str, withSnapshot) {
      try {
        var d = JSON.parse(str);
        if (!d || !Array.isArray(d.transactions)) return false;
        if (withSnapshot) Store.saveUndoSnapshot();
        Store.data = migrateData(d);
        C.syncFromStore(Store.data.categories);
        Store.save();
        return true;
      } catch (e) { return false; }
    },

    clearAll: function () {
      Store.data.transactions = [];
      Store.save();
    }
  };
})();
