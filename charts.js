/* Research Hub · 图表模块（纯 SVG / CSS，无第三方依赖） */
(function () {
  'use strict';

  var CH = {};

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function n(v) { var x = Number(v); return isFinite(x) ? x : 0; }
  function f1(v) { return n(v).toFixed(1); }
  function f2(v) { return n(v).toFixed(2); }

  function palette(base) {
    return [
      base,
      'color-mix(in oklch, ' + base + ' 74%, var(--pal-target))',
      'color-mix(in oklch, ' + base + ' 54%, var(--pal-target))',
      'color-mix(in oklch, ' + base + ' 38%, var(--pal-target))',
      'color-mix(in oklch, ' + base + ' 26%, var(--pal-target))',
      'color-mix(in oklch, ' + base + ' 16%, var(--pal-target))'
    ];
  }
  // 量表五档与 NPS 三类的专用色：与轨道、彼此相邻段在 light/dark 下均满足非文本对比（见 styles.css 中 --chart-* / --nps-*）
  var SCORE_COLORS = [
    'var(--chart-neg)',
    'var(--chart-neg-soft)',
    'var(--chart-mid)',
    'var(--chart-pos-soft)',
    'var(--chart-pos)'
  ];
  var NPS_COLORS = {
    promoter: 'var(--nps-promoter)',
    passive: 'var(--nps-passive)',
    detractor: 'var(--nps-detractor)'
  };

  /* ---------- 横向条形图 ---------- */
  CH.bars = function (rows, opts) {
    opts = opts || {};
    rows = arr(rows);
    if (!rows.length) return '<div class="chart-empty">暂无数据</div>';
    // 报告摘要视图：选项 >7 时只展示占比前 6，其余一行说明（2026-12-29 用户反馈：报告卡片紧凑）
    var more = 0;
    if (opts.maxRows && rows.length > opts.maxRows + 1) {
      more = rows.length - opts.maxRows;
      rows = rows.slice().sort(function (a, b) { return n(b.value) - n(a.value); }).slice(0, opts.maxRows);
    }
    var max = opts.max || 0;
    rows.forEach(function (r) { if (n(r.value) > max) max = n(r.value); });
    if (!max) max = 100;
    var filterable = typeof opts.rowAttrs === 'function';
    var h = '<div class="chart-bars" role="' + (filterable ? 'group' : 'img') + '" aria-label="' + esc(opts.aria || '条形图') + '"' + (opts.color ? ' style="--bar-color:' + esc(opts.color) + '"' : '') + '>';
    rows.forEach(function (r, i) {
      var w = Math.max(0, Math.min(100, (n(r.value) / max) * 100));
      var top = i === 0 && opts.highlight !== false;
      var display = r.display != null ? r.display : f1(r.value) + '%';
      // 可筛选行：调用方通过 rowAttrs 注入 data-action / role / tabindex，selected 标记当前选中的选项
      var attrs = typeof opts.rowAttrs === 'function' ? String(opts.rowAttrs(r, i) || '') : '';
      var sel = opts.selected != null && String(r.label) === String(opts.selected);
      h += '<div class="bar-row' + (top ? ' is-top' : '') + (attrs ? ' is-filterable' : '') + (sel ? ' is-selected' : '') + '" style="--i:' + i + '"' + (attrs ? ' ' + attrs : '') + '>';
      h += '<div class="bar-label" title="' + esc(r.label) + '">' + esc(r.label) + '</div>';
      h += '<div class="bar-track"><div class="bar-fill" style="--w:' + w.toFixed(2) + '%"></div></div>';
      h += '<div class="bar-val"><b>' + esc(display) + '</b>' + (r.sub && !opts.compact ? '<span>' + esc(r.sub) + '</span>' : '') + '</div>';
      h += '</div>';
    });
    h += '</div>';
    if (more) h += '<div class="chart-more-note">其余 ' + more + ' 个选项</div>';
    return h;
  };

  /* ---------- 量表 ---------- */
  function scaleStats(item) {
    var stats = arr(item.stats);
    var sc = stats.map(function (s, i) {
      var score = s.score != null ? Number(s.score) : (s.value != null ? Number(s.value) : NaN);
      if (!isFinite(score)) {
        var m = String(s.label || '').match(/-?\d+(\.\d+)?/);
        score = m ? Number(m[0]) : i + 1;
      }
      return { score: score, label: s.label, count: n(s.count), pct: n(s.pct) };
    }).sort(function (a, b) { return a.score - b.score; });
    var total = sc.reduce(function (a, b) { return a + b.count; }, 0);
    if (!total) total = sc.reduce(function (a, b) { return a + b.pct; }, 0) || 1;
    var useCount = sc.some(function (s) { return s.count > 0; });
    var val = function (s) { return useCount ? s.count : s.pct; };
    var mean = sc.reduce(function (a, b) { return a + b.score * val(b); }, 0) / total;
    var top2 = sc.length > 1 ? val(sc[sc.length - 1]) + val(sc[sc.length - 2]) : val(sc[0] || { count: 0 });
    var bottom2 = sc.length > 1 ? val(sc[0]) + val(sc[1]) : val(sc[0] || { count: 0 });
    var m = item.metrics || {};
    return {
      sc: sc, total: total, useCount: useCount,
      mean: m.mean != null ? n(m.mean) : mean,
      top2: m.top2box != null ? n(m.top2box) : (m.top2Box != null ? n(m.top2Box) : (m.top2 != null ? n(m.top2) : (top2 / total) * 100)),
      bottom2: m.bottom2box != null ? n(m.bottom2box) : (m.bottom2Box != null ? n(m.bottom2Box) : (m.bottom2 != null ? n(m.bottom2) : (bottom2 / total) * 100))
    };
  }
  CH.scaleStats = scaleStats;

  CH.scale = function (item, opts) {
    opts = opts || {};
    var st = scaleStats(item);
    if (!st.sc.length) return '<div class="chart-empty">暂无数据</div>';
    var h = '<div class="scale-chart">';
    h += '<div class="metrics">';
    if (opts.compact) {
      // 报告摘要版：保留 3 个关键指标，去掉重复的口径副标（均值 5 分制 / 4–5 分 / 1–2 分）
      h += '<div class="metric"><span class="metric-label">均值</span><b class="metric-num">' + f2(st.mean) + '</b><span class="metric-sub">/ 5</span></div>';
      h += '<div class="metric"><span class="metric-label">4–5 分</span><b class="metric-num">' + f1(st.top2) + '%</b></div>';
      h += '<div class="metric"><span class="metric-label">1–2 分</span><b class="metric-num">' + f1(st.bottom2) + '%</b></div>';
    } else {
      h += '<div class="metric"><span class="metric-label">均值</span><b class="metric-num">' + f2(st.mean) + '</b><span class="metric-sub">满分 5</span></div>';
      h += '<div class="metric"><span class="metric-label">前两项占比</span><b class="metric-num">' + f1(st.top2) + '%</b><span class="metric-sub">4–5 分占比</span></div>';
      h += '<div class="metric"><span class="metric-label">低分占比</span><b class="metric-num">' + f1(st.bottom2) + '%</b><span class="metric-sub">1–2 分占比</span></div>';
    }
    h += '</div>';
    var scaleLabel = String(opts.aria || item.question || '').trim();
    h += '<div class="stack-bar" role="img" aria-label="' + esc(scaleLabel ? scaleLabel + ' · 量表分布' : '量表分布') + '">';
    st.sc.forEach(function (s, i) {
      var pct = (st.useCount ? s.count / st.total : s.pct / st.total) * 100;
      var ci = Math.min(4, Math.max(0, Math.round(((s.score - 1) / 4) * 4)));
      h += '<div class="stack-seg" style="width:' + pct.toFixed(2) + '%;background:' + SCORE_COLORS[ci] + '" title="' + esc(s.label) + ' ' + f1(pct) + '%"></div>';
    });
    h += '</div>';
    h += '<div class="stack-legend">';
    st.sc.forEach(function (s) {
      var pct = (st.useCount ? s.count / st.total : s.pct / st.total) * 100;
      var ci = Math.min(4, Math.max(0, Math.round(((s.score - 1) / 4) * 4)));
      h += '<span class="legend-item"><i class="dot" style="background:' + SCORE_COLORS[ci] + '"></i>' + esc(s.label) + ' <b>' + f1(pct) + '%</b>' + (st.useCount && !opts.compact ? ' <em>' + s.count + ' 人</em>' : '') + '</span>';
    });
    h += '</div></div>';
    return h;
  };

  /* ---------- NPS ---------- */
  function npsClass(label) {
    var s = String(label || '');
    if (/推荐|promoter|9\s*[-–~—]\s*10/i.test(s)) return 'promoter';
    if (/中立|被动|passive|7\s*[-–~—]\s*8/i.test(s)) return 'passive';
    if (/贬损|detractor|0\s*[-–~—]\s*6/i.test(s)) return 'detractor';
    return null;
  }
  function npsStats(item) {
    var stats = arr(item.stats);
    var g = { promoter: null, passive: null, detractor: null };
    stats.forEach(function (s) {
      var c = npsClass(s.label);
      if (c && !g[c]) g[c] = s;
    });
    if (!g.promoter && !g.passive && !g.detractor && stats.length === 3) {
      g.promoter = stats[0]; g.passive = stats[1]; g.detractor = stats[2];
    }
    var total = stats.reduce(function (a, b) { return a + n(b.count); }, 0);
    if (!total) total = stats.reduce(function (a, b) { return a + n(b.pct); }, 0) || 1;
    var useCount = stats.some(function (s) { return n(s.count) > 0; });
    var pctOf = function (s) {
      if (!s) return 0;
      return useCount ? (n(s.count) / total) * 100 : n(s.pct);
    };
    var p = pctOf(g.promoter), pa = pctOf(g.passive), d = pctOf(g.detractor);
    var m = item.metrics || {};
    var nps = m.nps != null ? n(m.nps) : p - d;
    return { g: g, p: p, pa: pa, d: d, nps: nps, total: total, useCount: useCount };
  }
  CH.npsStats = npsStats;

  CH.nps = function (item, opts) {
    opts = opts || {};
    var st = npsStats(item);
    if (!st.g.promoter && !st.g.passive && !st.g.detractor) return '<div class="chart-empty">暂无数据</div>';
    var npsTxt = Math.abs(st.nps - Math.round(st.nps)) < 0.05 ? String(Math.round(st.nps)) : f1(st.nps);
    if (st.nps > 0) npsTxt = '+' + npsTxt;
    var cls = st.nps > 0 ? 'is-pos' : (st.nps < 0 ? 'is-neg' : '');
    var rows = [
      { key: 'promoter', label: '推荐者（9–10）', pct: st.p, stat: st.g.promoter },
      { key: 'passive', label: '中立者（7–8）', pct: st.pa, stat: st.g.passive },
      { key: 'detractor', label: '贬损者（0–6）', pct: st.d, stat: st.g.detractor }
    ];
    var h = '<div class="nps">';
    h += '<div class="nps-score"><div class="nps-num ' + cls + '">' + esc(npsTxt) + '</div><div class="nps-label">NPS 净推荐值</div></div>';
    h += '<div class="nps-main">';
    var npsLabel = String(opts.aria || item.question || '').trim();
    h += '<div class="stack-bar" role="img" aria-label="' + esc((npsLabel ? npsLabel + ' · ' : '') + 'NPS 推荐者 ' + f1(st.p) + '%，中立者 ' + f1(st.pa) + '%，贬损者 ' + f1(st.d) + '%') + '">';
    rows.forEach(function (r) {
      if (r.pct <= 0) return;
      h += '<div class="stack-seg" style="width:' + r.pct.toFixed(2) + '%;background:' + NPS_COLORS[r.key] + '" title="' + esc(r.label) + ' ' + f1(r.pct) + '%"></div>';
    });
    h += '</div>';
    h += '<div class="stack-legend">';
    rows.forEach(function (r) {
      h += '<span class="legend-item"><i class="dot" style="background:' + NPS_COLORS[r.key] + '"></i>' + esc(r.label) + ' <b>' + f1(r.pct) + '%</b>' + (st.useCount && r.stat && !opts.compact ? ' <em>' + n(r.stat.count) + ' 人</em>' : '') + '</span>';
    });
    h += '</div></div></div>';
    return h;
  };

  /* ---------- 通用堆叠条（报告 stack 图） ---------- */
  CH.stack = function (item, color, opts) {
    opts = opts || {};
    if (item.type === 'nps') return CH.nps(item, opts);
    if (item.type === 'scale') return CH.scale(item, opts);
    var stats = arr(item.stats);
    if (!stats.length) return '<div class="chart-empty">暂无数据</div>';
    var total = stats.reduce(function (a, b) { return a + n(b.count); }, 0);
    var useCount = total > 0;
    if (!useCount) total = stats.reduce(function (a, b) { return a + n(b.pct); }, 0) || 1;
    var pal = palette(color || 'var(--accent)');
    var stackLabel = String(opts.aria || item.question || '').trim();
    var h = '<div class="scale-chart"><div class="stack-bar" role="img" aria-label="' + esc(stackLabel ? stackLabel + ' · 堆叠条形图' : '堆叠条形图') + '">';
    stats.forEach(function (s, i) {
      var pct = (useCount ? n(s.count) / total : n(s.pct) / total) * 100;
      if (pct <= 0) return;
      h += '<div class="stack-seg" style="width:' + pct.toFixed(2) + '%;background:' + pal[i % pal.length] + '" title="' + esc(s.label) + ' ' + f1(pct) + '%"></div>';
    });
    h += '</div><div class="stack-legend">';
    stats.forEach(function (s, i) {
      var pct = (useCount ? n(s.count) / total : n(s.pct) / total) * 100;
      h += '<span class="legend-item"><i class="dot" style="background:' + pal[i % pal.length] + '"></i>' + esc(s.label) + ' <b>' + f1(pct) + '%</b>' + (useCount && !opts.compact ? ' <em>' + n(s.count) + ' 人</em>' : '') + '</span>';
    });
    h += '</div></div>';
    return h;
  };

  /* ---------- 环形图 ---------- */
  CH.donut = function (item, color, opts) {
    opts = opts || {};
    var stats = arr(item.stats);
    if (!stats.length) return '<div class="chart-empty">暂无数据</div>';
    var total = stats.reduce(function (a, b) { return a + n(b.count); }, 0);
    var useCount = total > 0;
    // 多选题各选项计数之和大于样本量，环形占比必须用各选项 pct，不能用 count/total
    if (useCount && item && item.n != null && total !== n(item.n) && stats.every(function (x) { return x.pct != null; })) { useCount = false; total = 0; }
    if (!useCount) total = stats.reduce(function (a, b) { return a + n(b.pct); }, 0) || 1;
    var pal = palette(color || 'var(--accent)');
    var r = 42, C = 2 * Math.PI * r, off = 0;
    var visibleCount = stats.filter(function (s) { return n(useCount ? s.count : s.pct) > 0; }).length;
    var GAP = visibleCount > 1 ? 2 : 0;
    var donutLabel = String(opts.aria || item.question || '').trim();
    var h = '<div class="donut-wrap"><svg class="donut" viewBox="0 0 120 120" width="132" height="132" role="img" aria-label="' + esc(donutLabel ? donutLabel + ' · 环形图' : '环形图') + '">';
    h += '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke="var(--surface-2)" stroke-width="14"/>';
    stats.forEach(function (s, i) {
      var pct = (useCount ? n(s.count) / total : n(s.pct) / total) * 100;
      if (pct <= 0) return;
      var rawLen = (pct / 100) * C;
      var len = GAP ? Math.max(Math.min(rawLen, 0.5), rawLen - GAP) : rawLen;
      h += '<circle cx="60" cy="60" r="' + r + '" fill="none" stroke-width="14" stroke-dasharray="' + len.toFixed(2) + ' ' + (C - len).toFixed(2) + '" stroke-dashoffset="' + (-off - GAP / 2).toFixed(2) + '" transform="rotate(-90 60 60)" style="stroke:' + pal[i % pal.length] + '"/>';
      off += rawLen;
    });
    var top = stats[0];
    var topPct = (useCount ? n(top.count) / total : n(top.pct) / total) * 100;
    // 报告摘要版：环心占比/标签与下方图例首行重复，compact 时不画环心文字
    if (!opts.compact) {
      h += '<text x="60" y="57" text-anchor="middle" class="donut-num">' + f1(topPct) + '%</text>';
      // 环心小字：在第一个标点处断句，避免「非常愿意，会」这种半截词
      var cap = String(top.label || '').split(/[，,、：:（(]/)[0].trim();
      if (cap.length > 6) cap = cap.slice(0, 5) + '…';
      h += '<text x="60" y="72" text-anchor="middle" class="donut-cap">' + esc(cap) + '</text>';
    }
    h += '</svg><div class="donut-legend">';
    stats.forEach(function (s, i) {
      var pct = (useCount ? n(s.count) / total : n(s.pct) / total) * 100;
      h += '<div class="legend-row"><i class="dot" style="background:' + pal[i % pal.length] + '"></i><span class="legend-name" title="' + esc(s.label) + '">' + esc(s.label) + '</span><b>' + f1(pct) + '%</b>' + (useCount && !opts.compact ? '<em>' + n(s.count) + ' 人</em>' : '') + '</div>';
    });
    h += '</div></div>';
    return h;
  };

  /* ---------- 交叉分组迷你条 ---------- */
  CH.cross = function (cross, opts) {
    opts = opts || {};
    cross = arr(cross);
    if (!cross.length) return '';
    var byLabels = opts.byLabels || {};
    var color = opts.color || 'var(--accent)';
    var h = '<div class="cross-grid">';
    cross.forEach(function (c) {
      var groups = arr(c.groups);
      if (!groups.length) return;
      var allPct = groups.every(function (g) { return /%/.test(String(g.unit || '')); });
      var max = allPct ? 100 : 0;
      if (!allPct) groups.forEach(function (g) { if (Math.abs(n(g.value)) > max) max = Math.abs(n(g.value)); });
      if (!max) max = 1;
      h += '<div class="cross-block">';
      h += '<div class="cross-by">按 ' + esc(byLabels[c.by] || c.by || '分组') + '</div>';
      groups.forEach(function (g, i) {
        var low = n(g.n) < 10;
        var unit = String(g.unit || '');
        var disp;
        if (/%/.test(unit)) disp = f1(g.value) + '%';
        else if (/mean|均值/i.test(unit)) disp = f2(g.value);
        else if (/nps/i.test(unit)) disp = (n(g.value) > 0 ? '+' : '') + f1(g.value);
        else disp = String(g.value) + (unit ? ' ' + unit : '');
        var w = Math.max(0, Math.min(100, (Math.abs(n(g.value)) / max) * 100));
        h += '<div class="mini-row' + (low ? ' is-low' : '') + '" style="--i:' + i + '">';
        h += '<span class="mini-label" title="' + esc(g.label) + '">' + esc(g.label) + '</span>';
        h += '<span class="mini-track"><span class="mini-fill" style="--w:' + w.toFixed(2) + '%;--bar-color:' + color + '"></span></span>';
        h += '<span class="mini-val">' + (low ? '样本不足' : esc(disp)) + '</span>';
        h += '<span class="mini-n">n=' + esc(g.n) + '</span>';
        h += '</div>';
      });
      h += '</div>';
    });
    h += '</div>';
    return h;
  };

  /* ---------- 跨组对比图（报告 compare 图）：与交叉分组同样的迷你条，分组标题不带「按」前缀 ---------- */
  function compareVal(g) {
    var unit = String(g.unit || '');
    var v = n(g.value);
    if (/%/.test(unit)) return f1(v) + '%';
    if (/净值|NPS|均值|平均|分/.test(unit)) {
      // 净值 / NPS / 均值类统一保留 1 位小数并带正负号，与正文口径一致（-26.0、+2.0）
      var x = Math.round(v * 100) / 100;
      return (x > 0 ? '+' : '') + f1(x);
    }
    return String(g.value) + (unit ? ' ' + unit : '');
  }
  CH.compare = function (entries, opts) {
    opts = opts || {};
    entries = arr(entries);
    if (!entries.length) return '<div class="chart-empty">暂无数据</div>';
    var color = opts.color || 'var(--accent)';
    var h = '<div class="compare-chart" role="img" aria-label="' + esc(opts.aria || '跨组对比图') + '">';
    entries.forEach(function (c) {
      var groups = arr(c.groups);
      if (!groups.length) return;
      var allPct = groups.every(function (g) { return /%/.test(String(g.unit || '')); });
      var max = allPct ? 100 : 0;
      if (!allPct) groups.forEach(function (g) { if (Math.abs(n(g.value)) > max) max = Math.abs(n(g.value)); });
      if (!max) max = 1;
      h += '<div class="cross-block compare-block">';
      h += '<div class="cross-by">' + esc(c.by || '') + '</div>';
      groups.forEach(function (g, i) {
        var low = n(g.n) < 10;
        var w = Math.max(0, Math.min(100, (Math.abs(n(g.value)) / max) * 100));
        h += '<div class="mini-row' + (low ? ' is-low' : '') + '" style="--i:' + i + '">';
        h += '<span class="mini-label" title="' + esc(g.label) + '">' + esc(g.label) + '</span>';
        h += '<span class="mini-track"><span class="mini-fill" style="--w:' + w.toFixed(2) + '%;--bar-color:' + color + '"></span></span>';
        h += '<span class="mini-val">' + (low ? '样本不足' : esc(compareVal(g))) + '</span>';
        if (!opts.compact) h += '<span class="mini-n">n=' + esc(g.n) + '</span>';
        h += '</div>';
      });
      h += '</div>';
    });
    h += '</div>';
    return h;
  };

  /* ---------- 指标条 ---------- */
  function shortOpt(label) {
    return String(label || '').split('，')[0].split('（')[0].split('(')[0].trim();
  }
  // 只保留「图表之外」的指标：合计 / 人均 / PMF / 平均排名。
  // 占比最高、选择率最高在条形图第一行已直接可见，不再单独占一块竖向空间。
  CH.metrics = function (item) {
    var m = item.metrics || {};
    var stats = arr(item.stats).slice().sort(function (a, b) { return n(b.pct) - n(a.pct); });
    var tiles = [];
    if (item.type === 'scale' || item.type === 'nps') return '';
    if (item.type === 'multi') {
      var avgSel = m.avgSelections != null ? m.avgSelections : m.avgSelected;
      if (avgSel != null) tiles.push({ label: '人均选择', num: f2(avgSel), sub: '项 / 人' });
    } else if (item.type === 'single') {
      if (m.top2 != null && stats[0] && stats[1]) {
        tiles.push({ label: '前两项合计', num: f1(m.top2) + '%', sub: shortOpt(stats[0].label) + ' + ' + shortOpt(stats[1].label) });
      }
      if (m.veryDisappointedPct != null) tiles.push({ label: '非常失望占比', num: f1(m.veryDisappointedPct) + '%', sub: m.referenceLine != null ? 'PMF 参考线 ' + m.referenceLine + '%' : 'PMF 指标' });
    } else if (item.type === 'ranking') {
      if (m.avgRank != null) tiles.push({ label: '平均排名', num: f2(m.avgRank), sub: '越低越好' });
    }
    if (!tiles.length) return '';
    var h = '<div class="metrics">';
    tiles.forEach(function (x) {
      h += '<div class="metric"><span class="metric-label">' + esc(x.label) + '</span><b class="metric-num">' + esc(x.num) + '</b><span class="metric-sub">' + esc(x.sub) + '</span></div>';
    });
    h += '</div>';
    return h;
  };

  /* ---------- 统一入口 ---------- */
  CH.itemChart = function (item, hint, color, opts) {
    if (!item) return '';
    if (item.type === 'open') return '';
    opts = opts || {};
    if (hint === 'donut') return CH.donut(item, color, opts);
    if (hint === 'stack') return CH.stack(item, color, opts);
    if (hint === 'bar') {
      if (item.type === 'nps') return CH.nps(item, opts);
      // 多选题：按占比降序（首行高亮即最大值；与数据分析页口径一致）
      var bstats = arr(item.stats).slice();
      if (item.type === 'multi') bstats.sort(function (a, b) { return n(b.pct) - n(a.pct); });
      var rows = bstats.map(function (s) {
        return { label: s.label, value: n(s.pct), display: f1(s.pct) + '%', sub: s.count != null ? s.count + (item.countUnit || ' 人') : '' };
      });
      return CH.bars(rows, { aria: item.question || '条形图', rowAttrs: opts.rowAttrs, selected: opts.selected, maxRows: opts.maxRows, compact: opts.compact });
    }
    if (item.type === 'scale') return CH.scale(item, opts);
    if (item.type === 'nps') return CH.nps(item, opts);
    var stats = arr(item.stats).slice();
    if (item.type === 'multi') stats.sort(function (a, b) { return n(b.pct) - n(a.pct); });
    if (item.type === 'ranking') {
      var hasRank = stats.some(function (s) { return s.avgRank != null || s.meanRank != null || s.rank != null; });
      if (hasRank) stats.sort(function (a, b) { return n(a.avgRank != null ? a.avgRank : a.meanRank != null ? a.meanRank : a.rank) - n(b.avgRank != null ? b.avgRank : b.meanRank != null ? b.meanRank : b.rank); });
      else stats.sort(function (a, b) { return n(b.pct) - n(a.pct); });
    }
    var rows2 = stats.map(function (s) {
      var sub = s.count != null ? s.count + (item.countUnit || ' 人') : '';
      var r = s.avgRank != null ? s.avgRank : (s.meanRank != null ? s.meanRank : s.rank);
      if (r != null) sub = '均位 ' + f1(r);
      return { label: s.label, value: n(s.pct), display: f1(s.pct) + '%', sub: sub };
    });
    return CH.bars(rows2, { aria: item.question || '条形图', rowAttrs: opts.rowAttrs, selected: opts.selected, maxRows: opts.maxRows, compact: opts.compact });
  };

  window.ResearchCharts = CH;
})();
