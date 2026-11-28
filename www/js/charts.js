/* 简账 · 220° 仪表盘 + SVG 环形图 + 多周期柱状图 + 月度消费热力日历 */
(function () {
  var L = window.Ledger = window.Ledger || {};
  var C = L.Categories, S = L.Store, esc = L.util.esc, safeHex = L.util.safeHex;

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

      var color = '#059669';
      if (budgetC > 0 && usedRatio > 1) color = '#ef4444';
      else if (budgetC > 0 && opts.isCurrentMonth && usedRatio > timeRatio) color = '#f59e0b';

      if (budgetC <= 0 || clamped === 0) {
        prog.style.strokeDashoffset = GAUGE.arcLen.toFixed(2);
        prog.style.opacity = '0';
      } else {
        prog.style.opacity = '1';
        prog.style.stroke = color;
        prog.style.strokeDashoffset = (GAUGE.arcLen * (1 - clamped)).toFixed(2);
      }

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
        container.innerHTML = '<div style="width:100%;text-align:center;padding:24px 0;color:var(--muted);font-size:13px">当前周期暂无对应支出记录</div>';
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
        var eid = esc(e.id);
        var ecol = safeHex(e.meta.color, '#94a3b8');
        var s = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + ecol + '" stroke-width="16" stroke-dasharray="' + len.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" stroke-linecap="butt"' + dim + ' data-cat-filter="' + eid + '" style="cursor:pointer;transition:opacity .2s"/>';
        offset += frac * circ;
        return s;
      }).join('');

      var legend = entries.map(function (e) {
        var pct = Math.round(e.cents / totalCents * 100);
        var act = activeFilter === e.id ? ' active' : '';
        var eid = esc(e.id);
        var ecol = safeHex(e.meta.color, '#94a3b8');
        return '<div class="leg-item' + act + '" data-cat-filter="' + eid + '">' +
          '<span class="leg-dot" style="background:' + ecol + '"></span>' +
          '<span class="leg-name">' + esc(e.meta.name) + '</span>' +
          '<span class="leg-pct">' + pct + '%</span>' +
          '<span class="leg-amt">¥' + S.centsToPlain(e.cents) + '</span>' +
        '</div>';
      }).join('');

      container.innerHTML =
        '<div class="donut-svg-box">' +
          '<svg viewBox="0 0 146 146" width="146" height="146" style="transform:rotate(-90deg)">' +
            '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--soft)" stroke-width="16"/>' +
            segs +
          '</svg>' +
          '<div class="donut-center"><span>支出合计</span><strong>' + S.formatCents(totalCents) + '</strong></div>' +
        '</div>' +
        '<div class="donut-legend">' + legend + '</div>';

      return { mergedIds: mergedIds };
    },

    renderBar: function (container, buckets) {
      var maxC = 0, sumC = 0, nonZero = 0;
      buckets.forEach(function (b) {
        if (b.cents > maxC) maxC = b.cents;
        if (b.cents > 0) { sumC += b.cents; nonZero++; }
      });

      if (!buckets.length || maxC <= 0) {
        container.innerHTML = '<div style="text-align:center;padding:24px 0;color:var(--muted);font-size:13px">当前周期暂无支出趋势</div>';
        return;
      }

      var W = 360, H = 124, padB = 20, chartH = H - padB - 10;
      var n = buckets.length, step = W / n;
      var barW = Math.min(26, Math.max(4, step * 0.56));
      var avgC = nonZero ? sumC / nonZero : 0;
      var avgY = 10 + chartH - (avgC / maxC) * chartH;

      var bars = buckets.map(function (b, idx) {
        var h = b.cents > 0 ? Math.max(4, (b.cents / maxC) * chartH) : 3;
        var x = idx * step + (step - barW) / 2;
        var y = 10 + chartH - h;
        var fill = b.cents > 0 ? 'var(--ink)' : 'var(--soft-2)';
        var lbl = b.label
          ? '<text x="' + (x + barW / 2).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle" font-size="9.5" fill="var(--muted)">' + esc(b.label) + '</text>'
          : '';
        return '<rect class="bar-col" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + fill + '" data-bar-label="' + esc(b.fullLabel) + '" data-bar-val="' + (b.cents / 100).toFixed(2) + '"/>' + lbl;
      }).join('');

      var avgLine = '<line x1="0" y1="' + avgY.toFixed(1) + '" x2="' + W + '" y2="' + avgY.toFixed(1) + '" stroke="var(--soft-2)" stroke-width="1" stroke-dasharray="3 3"/>';
      container.innerHTML = '<svg class="bar-svg" viewBox="0 0 ' + W + ' ' + H + '">' + avgLine + bars + '</svg>';
    },

    /* 月度消费热力日历 & 无消费日统计 */
    renderHeatmap: function (container, year, month, list, includeReimburse, selectedDay) {
      var daysInMonth = new Date(year, month, 0).getDate();
      var firstDow = new Date(year, month - 1, 1).getDay();
      var leadEmpty = firstDow === 0 ? 6 : firstDow - 1; // 周一为首列

      var dayExp = {}, personalExp = {}, sumC = 0;
      list.forEach(function (t) {
        if (t.type !== 'expense') return;
        var dn = parseInt(t.date.slice(8, 10), 10);
        if (dn < 1 || dn > daysInMonth) return;
        var rs = t.reimburseStatus || 'none';
        if (rs === 'none') personalExp[dn] = (personalExp[dn] || 0) + t.amountCents;
        if (includeReimburse || rs === 'none') {
          dayExp[dn] = (dayExp[dn] || 0) + t.amountCents;
          sumC += t.amountCents;
        }
      });

      var today = new Date(), ty = today.getFullYear(), tm = today.getMonth() + 1, td = today.getDate();
      var isPastMonth = (year < ty) || (year === ty && month < tm);
      var isCurMonth = (year === ty && month === tm);
      var avgC = sumC / daysInMonth;

      var noSpendCount = 0;
      var wHead = ['一', '二', '三', '四', '五', '六', '日'].map(function (w) { return '<div class="hm-w">' + w + '</div>'; }).join('');
      var cells = [];
      for (var e = 0; e < leadEmpty; e++) cells.push('<div class="hm-cell empty"></div>');

      for (var d = 1; d <= daysInMonth; d++) {
        var c = dayExp[d] || 0;
        var lvl = 0;
        if (c > 0 && avgC > 0) {
          var ratio = c / avgC;
          lvl = ratio <= 0.5 ? 1 : ratio <= 1.2 ? 2 : ratio <= 2.2 ? 3 : 4;
        } else if (c > 0) {
          lvl = 2;
        }
        var isPastOrToday = isPastMonth || (isCurMonth && d <= td);
        var isZeroPersonal = isPastOrToday && !(personalExp[d] > 0);
        if (isZeroPersonal) noSpendCount++;

        var selCls = selectedDay === d ? ' selected' : '';
        var dot = isZeroPersonal ? '<span class="hm-dot" title="无消费日"></span>' : '';
        cells.push('<button class="hm-cell hm-l' + lvl + selCls + '" data-hm-day="' + d + '" type="button"><span>' + d + '</span>' + dot + '</button>');
      }

      container.innerHTML = '<div class="hm-grid">' + wHead + cells.join('') + '</div>';
      return { noSpendCount: noSpendCount };
    }
  };
})();
