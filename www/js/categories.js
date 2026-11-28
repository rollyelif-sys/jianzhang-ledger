/* 简账 · 分类图标库、配色预设与动态分类管理器 */
(function () {
  var L = window.Ledger = window.Ledger || {};

  L.util = {
    esc: function (s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    safeHex: function (v, fallback) {
      var s = String(v || '').trim();
      return /^#[0-9a-f]{3,8}$/i.test(s) ? s : (fallback || '#64748b');
    },
    safeColor: function (v, fallback) {
      var s = String(v || '').trim();
      if (/^#[0-9a-f]{3,8}$/i.test(s) || /^var\(--[a-z0-9-]+\)$/i.test(s)) return s;
      return fallback || '#64748b';
    }
  };

  var ICONS = {
    utensils: '<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 3v18M17 3c2.5 2 3 5 3 8h-3"/>',
    coffee:   '<path d="M5 8h11v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5V8z"/><path d="M16 9h2a2.5 2.5 0 0 1 0 5h-2M6 21h9"/>',
    bus:      '<rect x="5" y="4" width="14" height="13" rx="3"/><path d="M5 11h14M8 20l1.5-3M16 20l-1.5-3"/><circle cx="8.5" cy="14" r="1"/><circle cx="15.5" cy="14" r="1"/>',
    bag:      '<path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
    home:     '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    game:     '<rect x="3" y="8" width="18" height="10" rx="5"/><path d="M8 11v4M6 13h4"/><circle cx="15" cy="12" r="1"/><circle cx="17.5" cy="14" r="1"/>',
    heart:    '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
    book:     '<path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2V5z"/><path d="M8 7h6"/>',
    gift:     '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v9h14v-9"/><path d="M12 8c-1.5-3-5-3-5-1s3.5 1 5 1zm0 0c1.5-3 5-3 5-1s-3.5 1-5 1z"/>',
    dots:     '<circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/>',
    wallet:   '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    star:     '<path d="M12 3l2.6 5.3 5.9.8-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.8z"/>',
    chart:    '<path d="M4 17l5-5 4 3 7-8"/><path d="M16 7h4v4"/>',
    case:     '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>',
    plus:     '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>',
    phone:    '<rect x="7" y="2" width="10" height="20" rx="2"/><circle cx="12" cy="18" r="1"/>',
    plane:    '<path d="M2 16l20-5-7-4-2-5-3 5-6 3z"/>',
    paw:      '<circle cx="7" cy="9" r="1.6"/><circle cx="12" cy="7" r="1.6"/><circle cx="17" cy="9" r="1.6"/><path d="M8 16c0-2.5 2-4 4-4s4 1.5 4 4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z"/>'
  };

  var COLORS = [
    { color: '#f97316', bg: '#fff7ed' },
    { color: '#a855f7', bg: '#faf5ff' },
    { color: '#3b82f6', bg: '#eff6ff' },
    { color: '#ec4899', bg: '#fdf2f8' },
    { color: '#14b8a6', bg: '#f0fdfa' },
    { color: '#10b981', bg: '#ecfdf5' },
    { color: '#ef4444', bg: '#fef2f2' },
    { color: '#eab308', bg: '#fefce8' },
    { color: '#6366f1', bg: '#eef2ff' },
    { color: '#64748b', bg: '#f8fafc' }
  ];

  var DEFAULT_EXPENSE = [
    { id: 'food',      name: '餐饮', icon: 'utensils', color: '#f97316', bg: '#fff7ed' },
    { id: 'coffee',    name: '饮品', icon: 'coffee',   color: '#a855f7', bg: '#faf5ff' },
    { id: 'transport', name: '交通', icon: 'bus',      color: '#3b82f6', bg: '#eff6ff' },
    { id: 'shopping',  name: '购物', icon: 'bag',      color: '#ec4899', bg: '#fdf2f8' },
    { id: 'home',      name: '居家', icon: 'home',     color: '#14b8a6', bg: '#f0fdfa' },
    { id: 'fun',       name: '娱乐', icon: 'game',     color: '#8b5cf6', bg: '#f5f3ff' },
    { id: 'health',    name: '医疗', icon: 'heart',    color: '#ef4444', bg: '#fef2f2' },
    { id: 'study',     name: '学习', icon: 'book',     color: '#0ea5e9', bg: '#f0f9ff' },
    { id: 'social',    name: '人情', icon: 'gift',     color: '#f59e0b', bg: '#fffbeb' },
    { id: 'other_out', name: '其他', icon: 'dots',     color: '#64748b', bg: '#f8fafc', system: true }
  ];

  var DEFAULT_INCOME = [
    { id: 'salary',   name: '工资', icon: 'wallet', color: '#10b981', bg: '#ecfdf5' },
    { id: 'bonus',    name: '奖金', icon: 'star',   color: '#eab308', bg: '#fefce8' },
    { id: 'invest',   name: '理财', icon: 'chart',  color: '#06b6d4', bg: '#ecfeff' },
    { id: 'parttime', name: '副业', icon: 'case',   color: '#6366f1', bg: '#eef2ff' },
    { id: 'other_in', name: '其他', icon: 'plus',   color: '#64748b', bg: '#f8fafc', system: true }
  ];

  var state = { expense: DEFAULT_EXPENSE.slice(), income: DEFAULT_INCOME.slice() };
  var MAP = {};

  function rebuildMap() {
    MAP = {};
    state.expense.concat(state.income).forEach(function (c) { MAP[c.id] = c; });
  }
  rebuildMap();

  L.Categories = {
    ICONS: ICONS,
    COLORS: COLORS,
    cloneDefaults: function () {
      return {
        expense: DEFAULT_EXPENSE.map(function (c) { return Object.assign({}, c); }),
        income: DEFAULT_INCOME.map(function (c) { return Object.assign({}, c); })
      };
    },
    syncFromStore: function (cats) {
      if (cats && Array.isArray(cats.expense) && Array.isArray(cats.income)) {
        state = cats;
        rebuildMap();
      }
    },
    list: function (type) { return state[type] || state.expense; },
    get: function (id) { return MAP[id] || state.expense[state.expense.length - 1] || DEFAULT_EXPENSE[9]; },
    renderSVG: function (iconKey, color, size) {
      var path = ICONS[iconKey] || ICONS.dots;
      var safeStroke = L.util.safeColor(color, '#64748b');
      var safeSize = parseInt(size, 10) || 18;
      return '<svg viewBox="0 0 24 24" width="' + safeSize + '" height="' + safeSize + '" fill="none" stroke="' + safeStroke + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
    },
    iconHTML: function (id, size) {
      var c = L.Categories.get(id);
      return L.Categories.renderSVG(c.icon || 'dots', c.color, size);
    }
  };
})();
