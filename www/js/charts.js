/* 简账 · 220° 半圆弧生活费仪表盘 + SVG 环形占比图 + 每日趋势柱状图 */
(function () {
  var L = window.Ledger = window.Ledger || {};
  var C = L.Categories, S = L.Store;

  var GAUGE = { cx: 130, cy: 114, r: 92, startDeg: 160, spanDeg: 220, inited: false, arcLen: 0 };

  function polar(deg) {
    var rad = deg * Math.PI / 180;
    return { x: GAUGE.cx + GAUGE.r * Math.cos(rad), y: GAUGE.cy + GAUGE.r * Math.sin(rad) };
  }

  function ensureGaugePaths() {
    if (GAUGE.inited) return;
    var track = document.getElementById('gaugeTrack');
    var prog = document.getElementById('gaugeProgress');
    if (!track || !prog) return;
    var s = polar(GAUGE.startDeg), e = polar(GAUGE.startDeg + GAUGE.spanDeg);
    var d = 'M ' + s.x.toFixed(2) + ' ' + s.y.toFixed(2) + ' A ' + GAUGE.r + ' ' + GAUGE.r + ' 0 1 1 ' + e.x.toFixed(2) + ' ' + e.y.toFixed(2);
    GAUGE.arcLen = GAUGE.r * (GAUGE.spanDeg * Math.PI / 180);
    track.setAttribute('d', d);
    prog.setAttribute('d', d);
    prog.style.strokeDasharray = GAUGE.arcLen.toFixed(2);
    prog.style.strokeDashoffset = GAUGE.arcLen.toFixed(2);
    GAUGE.inited = true;
  }

  L.Charts = {
    /* 220° 生活费半圆弧仪表盘 */
    renderGauge: function (opts) {
      ensureGaugePaths();
      var prog = document.getElementById('gaugeProgress');
      var tick = document.getElementById('gaugeTick');
      if (!prog || !tick) return;

      var budgetC = opts.budgetCents || 0;
      var usedC = opts.expenseCents || 0;
      var usedRatio = budgetC > 0 ? (usedC / budgetC) : 0;
      var clamped = Math.max(0, Math.min(1, usedRatio));
      var timeRatio = (opts.isCurrentMonth && opts.daysInMonth > 0)
        ? Math.max(0, Math.min(1, opts.todayDate / opts.daysInMonth))
        : 0;

      // 颜色规则
      var color = '#059669'; // 健康墨绿
      if (budgetC <= 0) {
        color = '#059669';
      } else if (usedRatio > 1) {
        color = '#ef4444'; // 超支红
      } else if (opts.isCurrentMonth && usedRatio > timeRatio) {
        color = '#f59e0b'; // 花钱偏快暖橙
      }

      if (budgetC <= 0 || clamped === 0) {
        prog.style.strokeDashoffset = GAUGE.arcLen.toFixed(2);
        prog.style.opacity = '0';
      } else {
        prog.style.opacity = '1';
        prog.style.stroke = color;
        prog.style.strokeDashoffset = (GAUGE.arcLen * (1 - clamped)).toFixed(2);
      }

      // 今日时间进度刻度圆点（仅当前自然月且预算 > 0 时显示）
      if (opts.isCurrentMonth && budgetC > 0) {
        var pt = polar(GAUGE.startDeg + GAUGE.spanDeg * timeRatio);
        tick.setAttribute('cx', pt.x.toFixed(2));
        tick.setAttribute('cy', pt.y.toFixed(2));
        tick.classList.remove('hidden');
      } else {
        tick.classList.add('hidden');
      }
    },

    renderDonut: function (container, byCat, totalCents, activeFilter) {
      var raw = Object.keys(byCat).map(function (k) {
        return { id: k, cents: byCat[k], meta: C.get(k) };
      }).sort(function (a, b) { return b.cents - a.cents; });

      if (!raw.length || totalCents <= 0) {
        container.innerHTML = '<div style="width:100%;text-align:center;padding:24px 0;color:#86868b;font-size:13px">本月暂无支出记录</div>';
        return { mergedIds: [] };
      }

      var entries = raw.slice(0, 5);
      var mergedIds = [];
      if (raw.length > 5) {
        var restCents = 0;
        for (var i = 5; i < raw.length; i++) {
          restCents += raw[i].cents;
          mergedIds.push(raw[i].id);
        }
        entries.push({
          id: '__merged_other__',
          cents: restCents,
          meta: { id: '__merged_other__', name: '其他(' + mergedIds.length + '类)', color: '#94a3b8' }
        });
      }

      var r = 52, cx = 73, cy = 73, circ = 2 * Math.PI * r;
      var offset = 0;
      var segs = entries.map(function (e) {
        var frac = e.cents / totalCents;
        var len = Math.max(2, frac * circ - 2);
        var dim = activeFilter && activeFilter !== e.id ? ' opacity=".28"' : '';
        var s = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + e.meta.color + '" stroke-width="16" stroke-dasharray="' + len.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" stroke-linecap="butt"' + dim + ' data-cat-filter="' + e.id + '" style="cursor:pointer;transition:opacity .2s"/>';
        offset += frac * circ;
        return s;
      }).join('');

      var legend = entries.map(function (e) {
        var pct = Math.round(e.cents / totalCents * 100);
        var act = activeFilter === e.id ? ' active' : '';
        return '<div class="leg-item' + act + '" data-cat-filter="' + e.id + '">' +
          '<span class="leg-dot" style="background:' + e.meta.color + '"></span>' +
          '<span class="leg-name">' + e.meta.name + '</span>' +
          '<span class="leg-pct">' + pct + '%</span>' +
          '<span class="leg-amt">¥' + S.centsToPlain(e.cents) + '</span>' +
        '</div>';
      }).join('');

      container.innerHTML =
        '<div class="donut-svg-box">' +
          '<svg viewBox="0 0 146 146" width="146" height="146" style="transform:rotate(-90deg)">' +
            '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#f0f0f3" stroke-width="16"/>' +
            segs +
          '</svg>' +
          '<div class="donut-center"><span>总支出</span><strong>' + S.formatCents(totalCents) + '</strong></div>' +
        '</div>' +
        '<div class="donut-legend">' + legend + '</div>';

      return { mergedIds: mergedIds };
    },

    renderBar: function (container, ym, byDay) {
      var parts = ym.split('-');
      var daysInMonth = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10), 0).getDate();
      var vals = [], maxC = 0, sumC = 0, nonZeroDays = 0;
      for (var d = 1; d <= daysInMonth; d++) {
        var c = byDay[d] || 0;
        vals.push(c);
        if (c > maxC) maxC = c;
        if (c > 0) { sumC += c; nonZeroDays++; }
      }

      if (maxC <= 0) {
        container.innerHTML = '<div style="text-align:center;padding:24px 0;color:#86868b;font-size:13px">暂无每日消费数据</div>';
        return;
      }

      var W = 360, H = 122, padB = 20, chartH = H - padB - 10;
      var step = W / daysInMonth, barW = Math.max(4, step * 0.62);
      var avgC = nonZeroDays ? sumC / nonZeroDays : 0;
      var avgY = 10 + chartH - (avgC / maxC) * chartH;

      var bars = vals.map(function (c, idx) {
        var day = idx + 1;
        var h = c > 0 ? Math.max(4, (c / maxC) * chartH) : 3;
        var x = idx * step + (step - barW) / 2;
        var y = 10 + chartH - h;
        var fill = c > 0 ? '#1d1d1f' : '#e5e5ea';
        var label = (day === 1 || day % 5 === 0 || day === daysInMonth)
          ? '<text x="' + (x + barW / 2).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle" font-size="9" fill="#86868b">' + day + '</text>' : '';
        return '<rect class="bar-col" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2.5" fill="' + fill + '" data-bar-day="' + day + '" data-bar-val="' + (c / 100).toFixed(2) + '"/>' + label;
      }).join('');

      var avgLine = '<line x1="0" y1="' + avgY.toFixed(1) + '" x2="' + W + '" y2="' + avgY.toFixed(1) + '" stroke="#d1d1d6" stroke-width="1" stroke-dasharray="3 3"/>';
      container.innerHTML = '<svg class="bar-svg" viewBox="0 0 ' + W + ' ' + H + '">' + avgLine + bars + '</svg>';
    }
  };
})();
