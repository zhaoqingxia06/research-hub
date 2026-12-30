/* Research Hub · 前端应用（原生 JS，零外部依赖，离线可用） */
(function () {
  'use strict';

  var DATA = window.RESEARCH_DATA || null;
  var CH = window.ResearchCharts || {};
  var TAX = (DATA && DATA.taxonomy) || {};
  var UTAX = (DATA && DATA.userTaxonomy) || {};
  var QUESTIONS = arr(DATA && DATA.questions);
  var PLANS = arr(DATA && DATA.plans);
  var STUDIES = arr(DATA && DATA.studiesIndex); // 摘要索引：列表页 / 用户库用，完整数据懒加载
  var STUDY_INDEX = {};
  STUDIES.forEach(function (s) { if (s && s.id) STUDY_INDEX[s.id] = s; });
  var FULL_STUDIES = {}; // 已加载的完整研究（id → study）
  var SOURCE_DATA = {};  // 已加载的源数据（id → source）
  var BUILD_ID = (DATA && DATA.buildId) || '';
  var USERS = arr(DATA && DATA.users);
  var STATS = (DATA && DATA.stats) || {};
  var SEED_FEEDBACK = arr(DATA && DATA.feedback).map(function (f) {
    return {
      id: f.id || 'FB-SEED',
      targetType: f.targetType || 'general',
      targetId: f.targetId || '',
      targetLabel: f.targetLabel || f.targetId || '',
      rating: f.rating || '',
      text: f.comment || f.text || '',
      createdAt: f.createdAt || '',
      seed: true
    };
  });

  var FB_KEY = 'research-hub-feedback-v1';
  var THEME_KEY = 'research-hub-theme';
  var USERS_VIEW_KEY = 'research-hub-users-view';
  var USERS_NAMES_KEY = 'research-hub-users-names';
  var USERS_FILTER_KEY = 'research-hub-users-filter-collapsed';
  var STAGE_KEYS = ['common', 'discovery', 'validation', 'experience', 'satisfaction'];

  var TYPE_FALLBACK = { single: '单选', multi: '多选', scale: '量表', nps: 'NPS 推荐度', ranking: '排序', open: '开放题' };
  var DELIVERY_FALLBACK = { survey: '问卷', interview: '访谈', both: '问卷 / 访谈' };
  var METHOD_FALLBACK = { survey: '问卷调研', interview: '深度访谈', usability: '可用性测试', focus_group: '焦点小组', observation: '现场观察 / 日记研究', workshop: '工作坊 / 共创', benchmark: '竞品分析', data_analysis: '数据分析', b2b_test: 'A/B 测试', ab_test: 'A/B 测试', feedback: '用户反馈 / 舆情' };
  var RATING_LABEL = { up: '准确', down: '有偏差', note: '补充' };
  var FB_TYPE_LABEL = { question: '题目', study: '研究', finding: '结论', user: '用户', item: '研究题目', rule: '清洗规则', general: '整体' };

  /* ---------------- 基础工具 ---------------- */
  function arr(v) { return Array.isArray(v) ? v : []; }
  function n(v) { var x = Number(v); return isFinite(x) ? x : 0; }
  function f1(v) { return n(v).toFixed(1); }
  function f2(v) { return n(v).toFixed(2); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function dict(arrOfPairs) {
    var out = {};
    arr(arrOfPairs).forEach(function (x) { if (x && x.key != null) out[x.key] = x.label; });
    return out;
  }
  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function findStudy(id) { return FULL_STUDIES[id] || STUDY_INDEX[id] || null; }
  function findUser(id) { return USERS.filter(function (u) { return u.id === id; })[0] || null; }

  /* ---------------- 按需加载（经典 script 注入，file:// 离线可用；禁 fetch / ESM） ---------------- */
  var SHARD_PENDING = {};
  function loadShardScript(file) {
    return new Promise(function (resolve, reject) {
      var el = document.createElement('script');
      el.src = 'data/' + file + (BUILD_ID ? '?v=' + encodeURIComponent(BUILD_ID) : '');
      el.onload = function () { resolve(); };
      el.onerror = function () { reject(new Error('数据文件加载失败：' + file)); };
      (document.head || document.documentElement).appendChild(el);
    });
  }
  function ensureStudy(id) {
    if (FULL_STUDIES[id]) return Promise.resolve(FULL_STUDIES[id]);
    if (!STUDY_INDEX[id]) return Promise.resolve(null);
    if (!SHARD_PENDING['study:' + id]) {
      SHARD_PENDING['study:' + id] = loadShardScript(encodeURIComponent(id) + '.js').then(function () {
        var sh = window.RESEARCH_SHARDS && window.RESEARCH_SHARDS[id];
        if (!sh || !sh.study) throw new Error('研究数据缺失：' + id);
        FULL_STUDIES[id] = sh.study;
        return sh.study;
      }).catch(function (e) { delete SHARD_PENDING['study:' + id]; throw e; });
    }
    return SHARD_PENDING['study:' + id];
  }
  function ensureSource(id) {
    if (SOURCE_DATA[id]) return Promise.resolve(SOURCE_DATA[id]);
    var idx = STUDY_INDEX[id];
    if (!idx || !idx.hasSource) return Promise.resolve(null);
    if (!SHARD_PENDING['source:' + id]) {
      SHARD_PENDING['source:' + id] = loadShardScript(encodeURIComponent(id) + '.source.js').then(function () {
        var sh = window.RESEARCH_SOURCE_SHARDS && window.RESEARCH_SOURCE_SHARDS[id];
        if (!sh) throw new Error('源数据缺失：' + id);
        SOURCE_DATA[id] = sh;
        return sh;
      }).catch(function (e) { delete SHARD_PENDING['source:' + id]; throw e; });
    }
    return SHARD_PENDING['source:' + id];
  }
  function loadingPage() {
    return '<div class="page"><div class="load-state" role="status"><span class="load-spinner" aria-hidden="true"></span>正在加载数据…</div></div>';
  }
  function loadErrorPage(err) {
    return '<div class="page">' + emptyState('inbox', '数据加载失败', '请确认已运行 python tools/build.py 生成最新数据后刷新页面。（' + esc(err && err.message || err) + '）') + '</div>';
  }
  function quoteById(study, id) {
    if (!study) return null;
    return arr(study.quotes).filter(function (q) { return q.id === id; })[0] || null;
  }
  // item key：矩阵子题有 variant 时为 Q-xxxx/variant，否则 Q-xxxx（与 build.py / 源数据 columns 对齐）
  function itemKey(it) {
    if (!it) return '';
    return it.variant ? (it.questionId + '/' + it.variant) : it.questionId;
  }
  function itemTitleHtml(it, suffixCls) {
    var h = richText(it.question || '');
    if (it.variant) h += ' <span class="item-variant' + (suffixCls ? ' ' + suffixCls : '') + '">· ' + esc(it.variant) + '</span>';
    return h;
  }
  function stageLabel(k) {
    if (k === 'common') return '通用';
    var d = dict(TAX.stages);
    return d[k] || k || '未标注';
  }
  function stageDesc(k) {
    if (k === 'common') return '适用于所有阶段的通用题';
    var s = arr(TAX.stages).filter(function (x) { return x.key === k; })[0];
    return s ? (s.desc || '') : '';
  }
  function stageColor(k) {
    var known = { common: 'var(--stage-common)', discovery: 'var(--stage-discovery)', validation: 'var(--stage-validation)', experience: 'var(--stage-experience)', satisfaction: 'var(--stage-satisfaction)' };
    return known[k] || 'var(--stage-common)';
  }
  function stageClass(k) {
    return ['common', 'discovery', 'validation', 'experience', 'satisfaction'].indexOf(k) >= 0 ? 'stage-' + k : 'stage-common';
  }
  function typeLabel(t) { return dict(TAX.questionTypes)[t] || TYPE_FALLBACK[t] || t || ''; }
  function deliveryLabel(d) { return DELIVERY_FALLBACK[d] || d || ''; }
  function methodLabel(m) { return dict(TAX.methods)[m] || METHOD_FALLBACK[m] || m || ''; }
  function kindLabel(k) { return dict(TAX.findingKinds)[k] || k || ''; }
  function fmtDate(s) { return s ? String(s) : '—'; }
  function dateRange(s) {
    if (!s) return '—';
    if (!s.dateStart && !s.dateEnd) return '—';
    if (s.dateStart && s.dateEnd && s.dateStart !== s.dateEnd) return s.dateStart + ' ~ ' + s.dateEnd;
    return s.dateStart || s.dateEnd;
  }
  function orderedStages(keys) {
    var out = STAGE_KEYS.filter(function (k) { return keys.indexOf(k) >= 0; });
    keys.forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
    return out;
  }
  function richText(text) {
    // 将 ｛产品｝ 这类占位符渲染为高亮 pill
    var safe = esc(text);
    return safe.replace(/｛([^｛｝]+)｝/g, '<span class="ph">｛$1｝</span>');
  }
  function icon(name, size) {
    var s = size || 16;
    var paths = {
      search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
      copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
      feedback: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
      download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
      arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
      chevron: '<path d="M6 9l6 6 6-6"/>',
      sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
      moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
      printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
      x: '<path d="M18 6L6 18M6 6l12 12"/>',
      book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
      chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
      users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
      user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
      file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
      trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
      check: '<path d="M20 6L9 17l-5-5"/>',
      inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
      layers: '<path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5M2 12l10 5 10-5"/>',
      eye: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
      eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 5c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/>'
    };
    return '<svg class="ico" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || '') + '</svg>';
  }

  /* ---------------- 状态 ---------------- */
  var state = {
    q: { stage: 'all', module: 'survey', search: '' },
    s: { stage: 'all' },
    selected: {},
    src: { studyId: null, group: 'basic', page: 1, search: '', open: null },
    analysis: { studyId: null, filters: [] },
    u: { search: '', filters: {}, reveal: {}, collapsed: false, open: { basic: true, discovery: false, validation: false, experience: false, satisfaction: false, relation: true, dedicated: true, tag: true, followup: true } },
    route: null
  };

  /* ---------------- 反馈存储 ---------------- */
  var feedback = [];
  var fbTarget = null;
  var fbDraft = { rating: '', text: '' };
  var fbSeq = 0;

  function loadFeedback() {
    try {
      var raw = window.localStorage ? window.localStorage.getItem(FB_KEY) : null;
      var v = raw ? JSON.parse(raw) : [];
      feedback = Array.isArray(v) ? v : [];
    } catch (e) { feedback = []; }
  }
  function persistFeedback() {
    try { if (window.localStorage) window.localStorage.setItem(FB_KEY, JSON.stringify(feedback)); } catch (e) {}
  }
  function allFeedback() { return feedback.concat(SEED_FEEDBACK); }
  function updateFeedbackCount() {
    var el = document.getElementById('feedback-count');
    if (!el) return;
    var c = feedback.length;
    el.textContent = String(c);
    el.hidden = c === 0;
    var btn = el.closest ? el.closest('button') : (el.parentNode && el.parentNode.tagName === 'BUTTON' ? el.parentNode : null);
    if (btn && btn.setAttribute) btn.setAttribute('aria-label', c ? '反馈（已保存 ' + c + ' 条）' : '反馈');
  }
  function fbTargetLabel(t) {
    if (!t) return '平台整体反馈';
    return t.label || t.id || '';
  }
  var fbReturnFocus = null;
  function setBackgroundInert(on) {
    try {
      var top = document.querySelector ? document.querySelector('.topbar') : null;
      var main = document.getElementById('main');
      var skip = document.getElementById('skip-link');
      var demo = document.getElementById('demo-banner');
      [top, main, skip, demo].forEach(function (n) {
        if (!n || !n.setAttribute) return;
        if (on) n.setAttribute('inert', ''); else if (n.removeAttribute) n.removeAttribute('inert');
      });
    } catch (e) {}
  }
  function openFeedback(type, id, label) {
    fbTarget = { type: type || 'general', id: id || 'general', label: label || '' };
    fbDraft = { rating: '', text: '' };
    try { fbReturnFocus = document.activeElement || null; } catch (e) { fbReturnFocus = null; }
    var modal = document.getElementById('modal');
    if (modal) modal.hidden = false;
    document.body.classList.add('modal-open');
    setBackgroundInert(true);
    renderFeedbackBody();
    var ta = document.getElementById('fb-text');
    if (ta && ta.focus) { try { ta.focus(); } catch (e) {} }
  }
  function closeFeedback() {
    var wasOpen = false;
    var modal = document.getElementById('modal');
    if (modal) { wasOpen = !modal.hidden; modal.hidden = true; }
    fbTarget = null;
    document.body.classList.remove('modal-open');
    setBackgroundInert(false);
    if (wasOpen && fbReturnFocus && fbReturnFocus.focus) {
      try { fbReturnFocus.focus(); } catch (e) {}
    }
    fbReturnFocus = null;
  }
  function renderFeedbackBody() {
    var body = document.getElementById('modal-body');
    var title = document.getElementById('modal-title');
    if (!body) return;
    if (title) title.textContent = fbTarget ? '反馈 · ' + (FB_TYPE_LABEL[fbTarget.type] || '内容') : '反馈';
    var h = '';
    h += '<div class="fb-context"><span class="fb-context-type">' + esc(fbTarget ? (FB_TYPE_LABEL[fbTarget.type] || '内容') : '整体') + '</span><span class="fb-context-label" title="' + esc(fbTargetLabel(fbTarget)) + '">' + esc(fbTargetLabel(fbTarget)) + '</span></div>';
    h += '<div class="fb-form">';
    h += '<div class="fb-label" id="fb-rating-label">这条内容怎么样？</div>';
    h += '<div class="fb-ratings" role="group" aria-labelledby="fb-rating-label">';
    ['up', 'down', 'note'].forEach(function (r) {
      var on = fbDraft.rating === r;
      h += '<button type="button" class="fb-rate fb-rate-' + r + (on ? ' is-active' : '') + '" data-action="fb-rate" data-rating="' + r + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + RATING_LABEL[r] + '</button>';
    });
    h += '</div>';
    h += '<label class="fb-label" for="fb-text">补充说明（选填）</label>';
    h += '<textarea id="fb-text" class="fb-textarea" rows="3" placeholder="哪里准确、哪里不对，或补充你掌握的信息…">' + esc(fbDraft.text) + '</textarea>';
    h += '<div class="fb-actions"><button type="button" class="btn-primary" data-action="fb-submit">提交反馈</button><span class="fb-hint">保存在本机浏览器，可在右上角导出 JSONL</span></div>';
    h += '</div>';
    var list = allFeedback();
    h += '<div class="fb-list-head"><span>已保存反馈 <b>' + list.length + '</b></span><button type="button" class="btn-ghost btn-sm" data-action="export-feedback">' + icon('download', 14) + ' 导出 JSONL</button></div>';
    if (!list.length) {
      h += '<div class="fb-empty">还没有反馈记录</div>';
    } else {
      h += '<div class="fb-list">';
      feedback.slice().reverse().forEach(function (f) {
        h += '<div class="fb-item">';
        h += '<div class="fb-item-top"><span class="fb-tag fb-tag-' + esc(f.rating || 'note') + '">' + esc(RATING_LABEL[f.rating] || '反馈') + '</span><span class="fb-item-target" title="' + esc(f.targetLabel || f.targetId || '—') + '">' + esc(f.targetLabel || f.targetId || '—') + '</span><button type="button" class="fb-del" data-action="fb-delete" data-id="' + esc(f.id) + '" aria-label="删除反馈" title="删除">' + icon('x', 14) + '</button></div>';
        if (f.text) h += '<div class="fb-item-text">' + esc(f.text) + '</div>';
        h += '</div>';
      });
      SEED_FEEDBACK.slice().reverse().forEach(function (f) {
        h += '<div class="fb-item is-seed">';
        h += '<div class="fb-item-top"><span class="fb-tag fb-tag-' + esc(f.rating || 'note') + '">' + esc(RATING_LABEL[f.rating] || '反馈') + '</span><span class="fb-item-target" title="' + esc(f.targetLabel || f.targetId || '—') + '">' + esc(f.targetLabel || f.targetId || '—') + '</span><span class="fb-seed">内置</span></div>';
        if (f.text) h += '<div class="fb-item-text">' + esc(f.text) + '</div>';
        h += '</div>';
      });
      h += '</div>';
    }
    body.innerHTML = h;
  }
  function submitFeedback() {
    var ta = document.getElementById('fb-text');
    var text = ta ? String(ta.value || '').trim() : fbDraft.text;
    if (!fbDraft.rating && !text) { toast('请选择评价或填写补充说明'); return; }
    fbSeq += 1;
    feedback.push({
      id: 'FB-' + Date.now().toString(36).toUpperCase() + '-' + fbSeq,
      targetType: fbTarget ? fbTarget.type : 'general',
      targetId: fbTarget ? fbTarget.id : 'general',
      targetLabel: fbTarget ? fbTargetLabel(fbTarget) : '平台整体反馈',
      rating: fbDraft.rating || 'note',
      text: text,
      createdAt: new Date().toISOString()
    });
    persistFeedback();
    updateFeedbackCount();
    fbDraft = { rating: '', text: '' };
    renderFeedbackBody();
    var taAfter = document.getElementById('fb-text');
    if (taAfter && taAfter.focus) { try { taAfter.focus({ preventScroll: true }); } catch (e) {} }
    toast('反馈已保存');
  }
  function exportFeedback() {
    var list = allFeedback();
    if (!list.length) { toast('暂无反馈可导出'); return; }
    var lines = list.map(function (f) {
      return JSON.stringify({ id: f.id, targetType: f.targetType, targetId: f.targetId, targetLabel: f.targetLabel, rating: f.rating, text: f.text, createdAt: f.createdAt });
    });
    download('research-hub-feedback.jsonl', lines.join('\n') + '\n', 'application/x-ndjson');
    toast('已导出 ' + list.length + ' 条反馈');
  }
  function download(filename, content, mime) {
    try {
      var blob = new Blob([content], { type: (mime || 'text/plain') + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 1000);
    } catch (e) { toast('导出失败，请检查浏览器设置'); }
  }
  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    el.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('is-show');
      toastTimer = setTimeout(function () { el.hidden = true; }, 220);
    }, Math.max(2800, 1200 + String(msg).length * 90));
  }
  function copyText(text, okMsg) {
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand && document.execCommand('copy');
        document.body.removeChild(ta);
        toast(ok ? (okMsg || '已复制') : '复制失败，请手动选择文本');
      } catch (e) { toast('复制失败，请手动选择文本'); }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(okMsg || '已复制'); }, fallback);
      } else fallback();
    } catch (e) { fallback(); }
  }

  /* ---------------- 主题 ---------------- */
  function effectiveDark() {
    var stored = null;
    try { stored = window.localStorage ? window.localStorage.getItem(THEME_KEY) : null; } catch (e) {}
    if (stored === 'dark') return true;
    if (stored === 'light') return false;
    try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
  }
  function applyTheme() {
    var dark = effectiveDark();
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.innerHTML = icon(dark ? 'sun' : 'moon', 18);
      btn.setAttribute('aria-label', dark ? '切换到浅色模式' : '切换到深色模式');
      btn.setAttribute('title', dark ? '切换到浅色模式' : '切换到深色模式');
    }
    try {
      var metas = document.querySelectorAll ? document.querySelectorAll('meta[name="theme-color"]') : [];
      for (var mi = 0; mi < metas.length; mi++) metas[mi].setAttribute('content', dark ? '#0e0f12' : '#f5f6f7');
    } catch (e) {}
  }
  function toggleTheme() {
    var next = effectiveDark() ? 'light' : 'dark';
    try { if (window.localStorage) window.localStorage.setItem(THEME_KEY, next); } catch (e) {}
    applyTheme();
  }

  /* ---------------- 空状态 ---------------- */
  function emptyState(iconName, title, desc, actionHtml) {
    return '<div class="empty"><div class="empty-art">' + icon(iconName || 'inbox', 40) + '</div><h2 class="empty-title">' + esc(title) + '</h2><p class="empty-desc">' + esc(desc || '') + '</p>' + (actionHtml || '') + '</div>';
  }
  function notFoundPage(title, desc, href, label) {
    return '<div class="page">' + emptyState('file', title, desc, '<a class="btn-primary" href="' + href + '">' + esc(label) + '</a>') + '</div>';
  }

  /* ---------------- 题库 ---------------- */
  var Q_BY_ID = {};
  QUESTIONS.forEach(function (q) { if (q && q.id) Q_BY_ID[q.id] = q; });
  var MODULE_META = {
    survey: { label: '问卷', desc: '定量研究 · 适合大样本投放与统计对比' },
    interview: { label: '访谈', desc: '定性研究 · 适合小样本深挖原因与场景' }
  };

  function qTypeLabel(t) { return typeLabel(t); }
  function pad2(v) { v = n(v); return v < 10 ? '0' + v : String(v); }
  function activeQuestions() {
    return QUESTIONS.filter(function (q) { return q && q.status !== 'deprecated'; });
  }
  function methodQuestions(mode) {
    return activeQuestions().filter(function (q) { return q.delivery === mode || q.delivery === 'both'; });
  }
  function findPlan(stage) {
    return PLANS.filter(function (p) { return p && p.stage === stage; })[0] || null;
  }
  function matchKeyword(q, kw) {
    if (!kw) return true;
    var hay = [q.id, q.text, q.dimension, arr(q.tags).join(' '), q.purpose, arr(q.options).map(function (o) { return o.label; }).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(kw) >= 0;
  }
  function planGroups(stage, mode) {
    var plan = findPlan(stage);
    var out = [];
    if (!plan) return out;
    var commonIds = arr(plan.common).filter(function (id) {
      var q = Q_BY_ID[id];
      return q && q.status !== 'deprecated' && (q.delivery === mode || q.delivery === 'both');
    });
    if (commonIds.length) out.push({ kind: 'common', label: '用户背景', hint: '通用题', ids: commonIds, stage: 'common' });
    arr(plan.groups && plan.groups[mode]).forEach(function (g) {
      var ids = arr(g.ids).filter(function (id) {
        var q = Q_BY_ID[id];
        return q && q.status !== 'deprecated' && (q.delivery === mode || q.delivery === 'both');
      });
      if (ids.length) out.push({ kind: 'stage', label: g.label || stageLabel(stage), hint: '', ids: ids, stage: stage });
    });
    return out;
  }
  function selectCurrentPlan() {
    state.selected = {};
    if (state.q.stage === 'all') return;
    planGroups(state.q.stage, state.q.module).forEach(function (g) {
      g.ids.forEach(function (id) { state.selected[id] = true; });
    });
  }

  function questionPlain(q, idx) {
    var lines = [];
    lines.push((idx + 1) + '. [' + q.id + '] ' + q.text + '（' + qTypeLabel(q.type) + '）');
    var opts = arr(q.options);
    if (q.type === 'scale') {
      var s = q.scale || {};
      lines.push('   ' + (s.min != null ? s.min : 1) + ' ' + (s.minLabel || '非常不同意') + ' — ' + (s.max != null ? s.max : 5) + ' ' + (s.maxLabel || '非常同意'));
    } else if (q.type === 'nps') {
      lines.push('   0 — 10（0 = 完全不会推荐，10 = 极有可能推荐）');
    } else if (q.type === 'open') {
      lines.push('   （开放题，自由作答）');
    } else if (opts.length) {
      lines.push('   ' + opts.map(function (o) { return o.key + '. ' + o.label; }).join('  '));
    }
    return lines.join('\n');
  }
  function groupPlain(label, sub, items) {
    var head = label + (sub ? ' · ' + sub : '');
    return head + '\n\n' + items.map(function (q, i) { return questionPlain(q, i); }).join('\n\n');
  }
  function groupMarkdown(label, sub, items) {
    var lines = ['# ' + label + (sub ? ' · ' + sub : ''), '', '共 ' + items.length + ' 题', ''];
    items.forEach(function (q, i) { lines.push(questionPlain(q, i)); lines.push(''); });
    return lines.join('\n').trim() + '\n';
  }
  function planRationale(meta) {
    var plan = meta && meta.plan;
    if (!plan || !plan.rationale) return null;
    var r = plan.rationale[meta.mode];
    if (!r || !arr(r.steps).length) return null;
    return { question: plan.rationale.question || '', logic: r.logic || '', steps: arr(r.steps), output: r.output || '' };
  }
  function rationaleFlowText(r) {
    return r.steps.map(function (s, i) { return pad2(i + 1) + ' ' + s.group; }).join(' → ');
  }
  function exportMarkdown(meta, groups) {
    var total = 0;
    groups.forEach(function (g) { total += g.items.length; });
    var lines = ['# ' + meta.title];
    if (meta.goal) lines.push('', '> 研究目的：' + meta.goal);
    var r0 = planRationale(meta);
    if (r0) {
      lines.push('', '> 设计思路（' + MODULE_META[meta.mode].label + '）：' + r0.logic);
      lines.push('> 流程：' + rationaleFlowText(r0));
      if (r0.output) lines.push('> 产出：' + r0.output);
    }
    lines.push('', '共 ' + total + ' 题', '');
    groups.forEach(function (g) {
      lines.push('## ' + g.title);
      lines.push('');
      g.items.forEach(function (q, i) { lines.push(questionPlain(q, i)); lines.push(''); });
    });
    return lines.join('\n').trim() + '\n';
  }
  function exportPlain(meta, groups) {
    var lines = [];
    if (meta.title) lines.push(meta.title);
    if (meta.goal) lines.push('研究目的：' + meta.goal);
    var r0 = planRationale(meta);
    if (r0) {
      lines.push('设计思路（' + MODULE_META[meta.mode].label + '）：' + r0.logic);
      lines.push('流程：' + rationaleFlowText(r0));
      if (r0.output) lines.push('产出：' + r0.output);
    }
    lines.push('');
    var idx = 0;
    groups.forEach(function (g) {
      lines.push('【' + g.title + '】');
      g.items.forEach(function (q) { lines.push(questionPlain(q, idx)); idx += 1; });
      lines.push('');
    });
    return lines.join('\n').trim() + '\n';
  }
  function questionDocBody(groups) {
    var idx = 0;
    return groups.map(function (g) {
      var body = '<h2>' + esc(g.title) + '</h2>';
      body += g.items.map(function (q) {
        idx += 1;
        var opts = arr(q.options);
        var inner = '<p><b>' + esc(idx + '. [' + q.id + '] ' + q.text + '（' + qTypeLabel(q.type) + '）') + '</b></p>';
        if (q.type === 'scale') {
          var s = q.scale || {};
          inner += '<p class="opts">' + esc((s.min != null ? s.min : 1) + ' ' + (s.minLabel || '非常不同意') + ' — ' + (s.max != null ? s.max : 5) + ' ' + (s.maxLabel || '非常同意')) + '</p>';
        } else if (q.type === 'nps') {
          inner += '<p class="opts">0 — 10（0 = 完全不会推荐，10 = 极有可能推荐）</p>';
        } else if (q.type === 'open') {
          inner += '<p class="opts">（开放题，自由作答）</p>';
        } else if (opts.length) {
          inner += '<p class="opts">' + esc(opts.map(function (o) { return o.key + '. ' + o.label; }).join('  ')) + '</p>';
        }
        return '<div class="q">' + inner + '</div>';
      }).join('');
      return body;
    }).join('');
  }
  function docHtml(title, bodyHtml) {
    return '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>body{font-family:"Microsoft YaHei","PingFang SC",sans-serif;font-size:11pt;line-height:1.7;color:#222}h1{font-size:16pt;margin:0 0 10pt}h2{font-size:12.5pt;margin:14pt 0 6pt}.q{margin:0 0 12pt}.opts{margin:2pt 0 2pt 18pt;color:#333}</style></head><body>' + bodyHtml + '</body></html>';
  }
  function selectedIds() { return Object.keys(state.selected).filter(function (k) { return state.selected[k] && Q_BY_ID[k]; }); }
  function selectedQuestions() {
    var ids = selectedIds();
    return activeQuestions().filter(function (q) { return ids.indexOf(q.id) >= 0; });
  }
  function planExportGroups() {
    return planGroups(state.q.stage, state.q.module).map(function (g) {
      return {
        title: g.label + (g.kind === 'common' ? '（通用题）' : ''),
        items: g.ids.map(function (id) { return Q_BY_ID[id]; }).filter(Boolean)
      };
    });
  }
  function currentPlanMeta() {
    var stage = state.q.stage, mode = state.q.module;
    var plan = findPlan(stage);
    return {
      stage: stage, mode: mode, plan: plan,
      title: (plan && plan.title) || (stageLabel(stage) + ' · ' + MODULE_META[mode].label + '方案'),
      goal: plan ? plan.goal || '' : ''
    };
  }
  function selectedExportGroups() {
    var ids = selectedIds();
    var idSet = {};
    ids.forEach(function (id) { idSet[id] = true; });
    var groups = [];
    if (state.q.stage !== 'all') {
      planGroups(state.q.stage, state.q.module).forEach(function (g) {
        var items = g.ids.filter(function (id) { return idSet[id]; }).map(function (id) { return Q_BY_ID[id]; }).filter(Boolean);
        if (items.length) groups.push({ title: g.label + (g.kind === 'common' ? '（通用题）' : ''), items: items });
      });
    }
    var covered = {};
    groups.forEach(function (g) { g.items.forEach(function (q) { covered[q.id] = true; }); });
    var rest = selectedQuestions().filter(function (q) { return !covered[q.id]; });
    if (rest.length) {
      var byStage = {};
      rest.forEach(function (q) { (byStage[q.stage] = byStage[q.stage] || []).push(q); });
      orderedStages(Object.keys(byStage)).forEach(function (k) {
        groups.push({ title: stageLabel(k), items: byStage[k] });
      });
    }
    return groups;
  }
  function selectedMeta() {
    if (state.q.stage !== 'all') return currentPlanMeta();
    return { title: 'Research Hub · 已选题目', goal: '', stage: 'all', mode: state.q.module, plan: null };
  }

  function questionCardHtml(q, opts) {
    opts = opts || {};
    var checked = !!state.selected[q.id];
    var list = arr(q.options);
    var h = '<article class="q-card' + (checked ? ' is-selected' : '') + '" data-qid="' + esc(q.id) + '" data-stage="' + esc(q.stage) + '">';
    h += '<label class="q-check" title="选择这道题"><input type="checkbox" data-qcheck="' + esc(q.id) + '"' + (checked ? ' checked' : '') + ' aria-label="选择题目 ' + esc(q.id) + '"><span class="q-check-ui" aria-hidden="true"></span></label>';
    h += '<div class="q-main">';
    // 标题行：题号 + 题干同行；不展示维度 / 题型标签（2026-12-29 用户反馈）
    h += '<div class="q-title">';
    if (opts.seq != null) h += '<span class="q-seq">' + pad2(opts.seq) + '</span>';
    h += '<span class="mono q-id">' + esc(q.id) + '</span>';
    h += '<span class="q-text">' + richText(q.text || '') + '</span>';
    if (q.status === 'deprecated') h += '<span class="tag tag-muted">已停用</span>';
    h += '</div>';
    h += '<div class="q-detail">';
    if (list.length) {
      h += '<div class="q-opts">' + list.map(function (o) { return '<span class="q-opt"><b>' + esc(o.key) + '.</b> ' + richText(o.label) + '</span>'; }).join('') + '</div>';
    }
    if (q.type === 'scale') {
      var s = q.scale || {};
      h += '<div class="q-scale"><span class="q-scale-end"><b>' + esc(s.min != null ? s.min : 1) + '</b> ' + esc(s.minLabel || '非常不同意') + '</span><span class="q-scale-ticks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span><span class="q-scale-end">' + esc(s.maxLabel || '非常同意') + ' <b>' + esc(s.max != null ? s.max : 5) + '</b></span></div>';
    } else if (q.type === 'nps') {
      h += '<div class="q-scale"><span class="q-scale-end"><b>0</b> 完全不会推荐</span><span class="q-scale-ticks nps" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="q-scale-end">极有可能推荐 <b>10</b></span></div>';
    } else if (q.type === 'open') {
      h += '<div class="q-open">开放题 · 自由作答</div>';
    }
    h += '</div>';
    h += '</div>';
    h += '<div class="q-actions">';
    h += '<button type="button" class="icon-btn" data-action="copy-q" data-id="' + esc(q.id) + '" title="复制这道题" aria-label="复制题目 ' + esc(q.id) + '">' + icon('copy', 16) + '</button>';
    h += '<button type="button" class="icon-btn" data-action="feedback" data-type="question" data-id="' + esc(q.id) + '" data-label="题目 ' + esc(q.id) + ' · ' + esc(q.dimension || '') + '" title="反馈" aria-label="反馈 ' + esc(q.id) + '">' + icon('feedback', 16) + '</button>';
    h += '</div>';
    h += '</article>';
    return h;
  }

  function stageBlockHtml(stageKey, items) {
    var h = '<section class="stage-block ' + stageClass(stageKey) + '" data-stage="' + esc(stageKey) + '">';
    h += '<header class="stage-head"><div class="stage-title"><span class="stage-dot"></span><h2>' + esc(stageLabel(stageKey)) + '</h2>' + (stageDesc(stageKey) ? '<span class="stage-desc">' + esc(stageDesc(stageKey)) + '</span>' : '') + '</div>';
    h += '<div class="stage-tools"><span class="count">' + items.length + ' 题</span><button type="button" class="btn-ghost btn-sm" data-action="copy-stage" data-stage="' + esc(stageKey) + '">' + icon('copy', 14) + ' 复制本组</button><button type="button" class="btn-ghost btn-sm" data-action="export-stage-md" data-stage="' + esc(stageKey) + '">' + icon('download', 14) + ' 导出 .md</button></div></header>';
    h += '<div class="q-list">' + items.map(function (q) { return questionCardHtml(q, {}); }).join('') + '</div>';
    h += '</section>';
    return h;
  }

  function designFlowHtml(meta) {
    var r = planRationale(meta);
    if (!r) return '';
    var arrowDown = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
    var h = '<div class="design-flow" aria-label="设计思路流程图">';
    h += '<div class="design-flow-head"><span class="design-flow-kicker">' + icon('chart', 14) + ' 设计思路</span><span class="design-flow-mode">' + esc(MODULE_META[meta.mode].label) + '方案 · ' + (meta.mode === 'survey' ? '定量' : '定性') + '</span></div>';
    if (r.logic) h += '<p class="design-flow-logic"><span class="df-k">设计逻辑</span>' + richText(r.logic) + '</p>';
    h += '<div class="design-flow-chart" role="list" aria-label="设计思路流程">';
    if (r.question) h += '<div class="df-start" role="listitem"><span class="df-tag">要回答的问题</span><p>' + richText(r.question) + '</p></div><div class="df-connector" aria-hidden="true">' + arrowDown + '</div>';
    h += '<div class="df-steps" role="list">';
    r.steps.forEach(function (st, i) {
      if (i > 0) h += '<span class="df-arrow" aria-hidden="true">' + icon('arrow', 14) + '</span>';
      h += '<div class="df-step" role="listitem" data-design-step="' + (i + 1) + '"><div class="df-step-head"><span class="df-num">' + pad2(i + 1) + '</span><b>' + esc(st.group || '') + '</b></div><p>' + richText(st.why || '') + '</p></div>';
    });
    h += '</div>';
    if (r.output) h += '<div class="df-connector" aria-hidden="true">' + arrowDown + '</div><div class="df-out" role="listitem"><span class="df-tag">产出</span><p>' + richText(r.output) + '</p></div>';
    h += '</div>';
    h += '</div>';
    return h;
  }

  function planHeadHtml(meta, groups, totalCount) {
    var commonCount = 0, stageCount = 0;
    groups.forEach(function (g) {
      if (g.kind === 'common') commonCount += g.ids.length; else stageCount += g.ids.length;
    });
    var h = '<section class="plan-head ' + stageClass(meta.stage) + '">';
    h += '<div class="plan-head-top">';
    h += '<div class="plan-head-main">';
    h += '<div class="plan-eyebrow"><span class="tag ' + stageClass(meta.stage) + '">' + esc(stageLabel(meta.stage)) + '</span><span class="tag">' + esc(MODULE_META[meta.mode].label) + '</span><span class="tag tag-kind">推荐方案</span></div>';
    h += '<h2 class="plan-title">' + esc(meta.title) + '</h2>';
    if (meta.goal) h += '<p class="plan-goal">' + richText(meta.goal) + '</p>';
    h += '</div>';
    h += '<div class="plan-actions no-print">';
    h += '<button type="button" class="btn-primary btn-sm" data-action="copy-plan">' + icon('copy', 14) + ' 复制整套方案</button>';
    h += '<button type="button" class="btn-ghost btn-sm" data-action="export-plan-md">' + icon('download', 14) + ' 导出 .md</button>';
    h += '<button type="button" class="btn-ghost btn-sm" data-action="export-plan-doc">' + icon('file', 14) + ' 导出 Word</button>';
    h += '</div>';
    h += '</div>';
    h += designFlowHtml(meta);
    h += '<div class="plan-summary">共 <b>' + totalCount + '</b> 题 · 通用 <b>' + commonCount + '</b> 题 + ' + esc(stageLabel(meta.stage)) + ' <b>' + stageCount + '</b> 题 · 已按逻辑顺序排列并默认勾选</div>';
    h += '</section>';
    return h;
  }

  function planGroupHtml(group, idx, seqStart, items) {
    var h = '<section class="plan-group ' + stageClass(group.stage) + '" data-group-idx="' + idx + '">';
    h += '<header class="stage-head"><div class="stage-title"><span class="plan-step">' + pad2(idx + 1) + '</span><h2>' + esc(group.label) + '</h2><span class="tag ' + (group.kind === 'common' ? 'tag-kind' : stageClass(group.stage)) + '">' + (group.kind === 'common' ? '通用题' : esc(stageLabel(group.stage))) + '</span></div>';
    h += '<div class="stage-tools"><span class="count">' + items.length + ' 题</span><button type="button" class="btn-ghost btn-sm" data-action="copy-plan-group" data-group="' + idx + '">' + icon('copy', 14) + ' 复制本组</button></div></header>';
    h += '<div class="q-list">' + items.map(function (q, i) { return questionCardHtml(q, { seq: seqStart + i }); }).join('') + '</div>';
    h += '</section>';
    return h;
  }

  function noMatchHtml() {
    return emptyState('inbox', '没有符合条件的题目', '换个关键词，或清空搜索查看完整方案。', '<button type="button" class="btn-primary" data-action="clear-q-search">清空搜索</button>');
  }

  function renderQuestionList() {
    var list = document.getElementById('q-list');
    if (!list) return;
    if (!activeQuestions().length) {
      list.innerHTML = emptyState('inbox', '题库还是空的', '运行 python tools/build.py 生成题库后，这里会按问卷 / 访谈与阶段展示所有调研题目。');
      return;
    }
    var mode = state.q.module, stage = state.q.stage;
    var kw = String(state.q.search || '').trim().toLowerCase();
    var h = '';
    if (stage === 'all') {
      var items = methodQuestions(mode).filter(function (q) { return matchKeyword(q, kw); });
      if (!items.length) { list.innerHTML = noMatchHtml(); return; }
      var groups = {};
      items.forEach(function (q) { (groups[q.stage] = groups[q.stage] || []).push(q); });
      list.innerHTML = orderedStages(Object.keys(groups)).map(function (k) { return stageBlockHtml(k, groups[k]); }).join('');
      return;
    }
    var plan = findPlan(stage);
    var pgs = planGroups(stage, mode);
    if (!pgs.length) {
      var fallback = methodQuestions(mode).filter(function (q) { return q.stage === stage && matchKeyword(q, kw); });
      if (!fallback.length) { list.innerHTML = noMatchHtml(); return; }
      list.innerHTML = stageBlockHtml(stage, fallback);
      return;
    }
    var meta = currentPlanMeta();
    var matchedGroups = [];
    var offset = 0;
    var totalShown = 0;
    pgs.forEach(function (g, gi) {
      var all = g.ids.map(function (id) { return Q_BY_ID[id]; }).filter(Boolean);
      var shown = all.filter(function (q) { return matchKeyword(q, kw); });
      if (shown.length) {
        matchedGroups.push({ g: g, gi: gi, offset: offset, shown: shown });
        totalShown += shown.length;
      }
      offset += all.length;
    });
    if (!totalShown) { list.innerHTML = noMatchHtml(); return; }
    h += planHeadHtml(meta, pgs, offset);
    h += '<div class="plan-groups">';
    matchedGroups.forEach(function (x) {
      h += planGroupHtml(x.g, x.gi, x.offset + 1, x.shown);
    });
    h += '</div>';
    list.innerHTML = h;
  }

  function updateSelBar() {
    var bar = document.getElementById('selbar');
    if (!bar) return;
    var ids = selectedIds();
    bar.hidden = ids.length === 0;
    document.body.classList.toggle('has-selbar', ids.length > 0);
    var c = document.getElementById('sel-count');
    if (c) c.textContent = String(ids.length);
  }

  function renderQuestionsPage() {
    var modeCounts = { survey: methodQuestions('survey').length, interview: methodQuestions('interview').length };
    var current = methodQuestions(state.q.module);
    var counts = {};
    current.forEach(function (q) { counts[q.stage] = (counts[q.stage] || 0) + 1; });
    var stageKeys = orderedStages(Object.keys(counts)).filter(function (k) { return k !== 'common'; });
    var h = '<div class="page">';
    h += '<h1 class="sr-only">题库</h1>';
    // 顶部导航已标明「题库」，页面不再重复大标题与总数；问卷 / 访谈只用一个分段切换，数量跟在标签后
    h += '<div class="toolbar">';
    h += '<div class="toolbar-left">';
    h += '<div class="seg" role="group" aria-label="选择题库模块">';
    ['survey', 'interview'].forEach(function (m) {
      var on = state.q.module === m;
      h += '<button type="button" class="seg-btn' + (on ? ' is-active' : '') + '" aria-pressed="' + on + '" data-action="q-module" data-module="' + m + '" title="' + esc(MODULE_META[m].desc) + '">' + esc(MODULE_META[m].label) + '<span class="seg-count">' + modeCounts[m] + '</span></button>';
    });
    h += '</div>';
    h += '<div class="seg" role="group" aria-label="按阶段选择">';
    h += '<button type="button" class="seg-btn' + (state.q.stage === 'all' ? ' is-active' : '') + '" aria-pressed="' + (state.q.stage === 'all') + '" data-action="q-stage" data-stage="all">全部<span class="seg-count">' + current.length + '</span></button>';
    stageKeys.forEach(function (k) {
      h += '<button type="button" class="seg-btn' + (state.q.stage === k ? ' is-active' : '') + '" aria-pressed="' + (state.q.stage === k) + '" data-action="q-stage" data-stage="' + esc(k) + '">' + esc(stageLabel(k)) + '<span class="seg-count">' + (counts[k] || 0) + '</span></button>';
    });
    h += '</div>';
    h += '</div>';
    h += '<div class="toolbar-right">';
    h += '<label class="search"><span class="search-ico">' + icon('search', 15) + '</span><input id="q-search" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="搜索题干、编号或维度" value="' + esc(state.q.search) + '" aria-label="搜索题目"></label>';
    h += '</div></div>';
    h += '<div id="q-list" class="q-groups"></div>';
    h += '<div class="selbar" id="selbar" hidden><span class="selbar-count">已选 <b id="sel-count">0</b> 题</span><span class="selbar-sep"></span><button type="button" class="selbar-btn" data-action="copy-selected">' + icon('copy', 14) + ' 复制</button><button type="button" class="selbar-btn" data-action="export-selected-md">' + icon('download', 14) + ' 导出 Markdown</button><button type="button" class="selbar-btn" data-action="export-selected-doc">' + icon('file', 14) + ' 导出 Word (.doc)</button><span class="selbar-sep"></span><button type="button" class="selbar-btn selbar-clear" data-action="clear-selection">清空</button></div>';
    h += '</div>';
    return h;
  }

  /* ---------------- 研究（源数据 / 数据分析 / 数据报告） ---------------- */
  function tint(base, i) {
    var pct = [100, 72, 52, 38, 28, 20][i % 6];
    return 'color-mix(in oklch, ' + base + ' ' + pct + '%, var(--surface-2))';
  }

  // 详情页头部只保留样本与时间，与标题同行（产品 / 阶段 / 方法 / 面包屑已按用户要求移除）
  function studyMetaHtml(s) {
    var parts = [];
    if (s.sample && s.sample.n != null) parts.push('<span class="meta-item"><span class="meta-k">样本</span>n=' + esc(s.sample.n) + (s.sample.interviewees ? '（访谈 ' + esc(s.sample.interviewees) + ' 人）' : '') + '</span>');
    parts.push('<span class="meta-item"><span class="meta-k">时间</span>' + esc(dateRange(s)) + '</span>');
    return '<div class="meta-row">' + parts.join('') + '</div>';
  }

  function renderStudiesPage() {
    var h = '<div class="page">';
    h += '<h1 class="sr-only">研究</h1>';
    if (!STUDIES.length) {
      h += emptyState('layers', '还没有研究入库', '运行 python tools/build.py 后，研究条目会按阶段展示在这里。');
      return h + '</div>';
    }
    var groups = {};
    STUDIES.forEach(function (s) { (groups[s.stage] = groups[s.stage] || []).push(s); });
    var stageKeys = orderedStages(Object.keys(groups));
    // 顶部导航已标明「研究」，页面不再重复大标题；工具栏只保留阶段筛选，不展示总数
    h += '<div class="toolbar">';
    h += '<div class="toolbar-left">';
    h += '<div class="seg" role="group" aria-label="按调研阶段筛选">';
    var allOn = state.s.stage === 'all';
    h += '<button type="button" class="seg-btn' + (allOn ? ' is-active' : '') + '" aria-pressed="' + allOn + '" data-action="s-stage" data-stage="all">全部<span class="seg-count">' + STUDIES.length + '</span></button>';
    stageKeys.forEach(function (k) {
      var on = state.s.stage === k;
      h += '<button type="button" class="seg-btn' + (on ? ' is-active' : '') + '" aria-pressed="' + on + '" data-action="s-stage" data-stage="' + esc(k) + '" title="' + esc(stageDesc(k)) + '">' + esc(stageLabel(k)) + '<span class="seg-count">' + groups[k].length + '</span></button>';
    });
    h += '</div>';
    h += '</div>';
    h += '</div>';
    stageKeys.forEach(function (k) {
      if (state.s.stage !== 'all' && state.s.stage !== k) return;
      var list = groups[k];
      h += '<section class="stage-block ' + stageClass(k) + '"><h2 class="sr-only">' + esc(stageLabel(k)) + '</h2>';
      h += '<div class="study-list">';
      list.forEach(function (s) {
        var methods = arr(s.methods).map(methodLabel).filter(Boolean);
        var qCount = n(s.itemCount);
        var hasReport = !!s.hasReport;
        h += '<div class="study-row-wrap">';
        h += '<div class="study-row">';
        h += '<a class="study-row-main" href="#/studies/' + encodeURIComponent(s.id) + '">';
        // 卡片三行：标签行（产品 / 方法 / 样本 / 日期 / 问题数）→ 标题行 → 研究目的行；不展示含/无数据报告标签
        h += '<div class="study-row-topic"><span class="study-row-product">' + esc(s.product || s.id) + '</span>' + methods.map(function (m) { return '<span class="tag">' + esc(m) + '</span>'; }).join('') + (s.sample && s.sample.n != null ? '<span class="tag">n=' + esc(s.sample.n) + '</span>' : '') + '<span class="tag">' + esc(dateRange(s)) + '</span>' + (qCount ? '<span class="tag">' + qCount + ' 个问题</span>' : '') + '</div>';
        h += '<div class="study-row-title">' + esc(s.topic || s.title || s.id) + '</div>';
        if (s.researchQuestion) h += '<div class="study-row-q" title="' + esc('研究目的：' + s.researchQuestion) + '">研究目的：' + richText(s.researchQuestion) + '</div>';
        h += '</a>';
        h += '<div class="study-row-actions">';
        h += '<a class="btn-ghost btn-sm" href="#/studies/' + encodeURIComponent(s.id) + '/raw">' + icon('layers', 14) + ' 源数据</a>';
        h += '<a class="btn-ghost btn-sm" href="#/studies/' + encodeURIComponent(s.id) + '">' + icon('chart', 14) + ' 数据分析</a>';
        h += '<a class="btn-' + (hasReport ? 'primary' : 'ghost') + ' btn-sm" href="#/studies/' + encodeURIComponent(s.id) + '/report">' + icon('file', 14) + ' 数据报告</a>';
        h += '<button type="button" class="icon-btn" data-action="feedback" data-type="study" data-id="' + esc(s.id) + '" data-label="研究 · ' + esc(s.title || s.id) + '" title="反馈" aria-label="反馈研究 ' + esc(s.title || s.id) + '">' + icon('feedback', 16) + '</button>';
        h += '</div>';
        h += '</div></div>';
      });
      h += '</div></section>';
    });
    return h + '</div>';
  }

  function codingHtml(study, item, color, opts) {
    var list = arr(study.coding).filter(function (c) { return c.questionId === item.questionId; });
    if (!list.length) return '<div class="chart-empty">该题尚未进行主题编码</div>';
    var sorted = list.slice().sort(function (a, b) { return n(b.pct) - n(a.pct); });
    var rows = sorted.map(function (c) {
      return { label: c.theme || c.topic || c.label || '未命名主题', value: n(c.pct), display: f1(c.pct) + '%', sub: (c.count != null ? n(c.count) + ' 人' : '') };
    });
    var h = '<div class="coding-wrap">';
    h += '<div class="coding-bars">' + CH.bars(rows, { max: 100, aria: '主题编码占比', color: color || 'var(--accent)', compact: !!(opts && opts.compact) }) + '</div>';
    var quotes = [];
    sorted.forEach(function (c) {
      arr(c.quotes).forEach(function (qid) {
        var q = quoteById(study, qid);
        if (q) quotes.push({ q: q, theme: c.theme || c.topic || '' });
      });
    });
    // 原声摘录仅报告页展示；数据分析页编码卡只留图表（2026-12-29 用户反馈）
    if (quotes.length && (!opts || opts.quotes !== false)) {
      h += '<div class="coding-quotes">';
      quotes.slice(0, 3).forEach(function (x) {
        h += '<blockquote class="mini-quote"><p>' + esc(x.q.text || '') + '</p><footer>' + (x.theme ? '<span class="mini-quote-theme">' + esc(x.theme) + '</span>' : '') + esc(x.q.alias || x.q.speaker || '匿名受访者') + (x.q.context ? ' · ' + esc(x.q.context) : '') + '</footer></blockquote>';
      });
      h += '</div>';
    }
    h += '</div>';
    return h;
  }

  function findingKpis(f) {
    if (Array.isArray(f.kpis) && f.kpis.length) {
      return f.kpis.map(function (k) { return { value: k.v, label: k.l }; });
    }
    var out = [];
    arr(f.evidence).filter(function (e) { return e.type === 'stat' || e.ref; }).forEach(function (e) {
      out = out.concat(parseKpis(e.text));
    });
    return out.slice(0, 4);
  }

  function kpiRowHtml(kpis, small) {
    if (!kpis || !kpis.length) return '';
    var h = '<div class="kpi-row' + (small ? ' kpi-row-sm' : '') + '">';
    kpis.forEach(function (k) {
      h += '<div class="kpi"><b class="kpi-num">' + esc(k.value) + '</b>' + (k.label ? '<span class="kpi-label">' + esc(k.label) + '</span>' : '') + '</div>';
    });
    return h + '</div>';
  }

  function findingCardHtml(f, study) {
    var status = f.status || '待验证';
    var statusCls = status === '有效' ? 'is-ok' : (status === '被推翻' ? 'is-bad' : 'is-warn');
    var conf = f.confidence || '—';
    var confCls = conf === '高' ? 'is-high' : (conf === '中' ? 'is-mid' : 'is-low');
    var ev = arr(f.evidence).map(function (e) {
      if (e.type === 'quote') {
        var q = quoteById(study, e.ref);
        return '<li class="ev ev-quote"><span class="ev-type">原声</span><span class="ev-body">' + (q ? esc(q.text) + (q.alias || q.speaker ? ' <em>— ' + esc(q.alias || q.speaker) + '</em>' : '') : esc(e.text || e.ref || '')) + '</span></li>';
      }
      return '<li class="ev ev-stat"><span class="ev-type">数据</span><span class="ev-body">' + (e.ref ? '<b class="mono">' + esc(e.ref) + '</b> ' : '') + esc(e.text || '') + '</span></li>';
    }).join('');
    var kpis = findingKpis(f);
    var h = '<article class="finding-card">';
    h += '<div class="finding-head"><div class="finding-tags">' + (f.kind ? '<span class="tag tag-kind">' + esc(kindLabel(f.kind)) + '</span>' : '') + '<span class="tag ' + statusCls + '">' + esc(status) + '</span><span class="conf ' + confCls + '"><i></i>置信度 ' + esc(conf) + '</span></div>';
    h += '<button type="button" class="icon-btn card-fb" data-action="feedback" data-type="finding" data-id="' + esc(f.id || '') + '" data-label="结论 · ' + esc(f.title || f.id || '') + '" title="反馈" aria-label="反馈结论">' + icon('feedback', 16) + '</button></div>';
    h += '<h3 class="finding-title">' + esc(f.title || '') + '</h3>';
    if (f.detail) h += '<p class="finding-detail">' + richText(f.detail) + '</p>';
    if (kpis.length) h += kpiRowHtml(kpis, true);
    if (ev) h += '<ul class="ev-list">' + ev + '</ul>';
    if (f.confidenceReason) h += '<div class="finding-note"><span class="note-k">依据</span><span>' + esc(f.confidenceReason) + '</span></div>';
    if (f.conflicts) h += '<div class="finding-note is-conflict"><span class="note-k">矛盾</span><span>' + esc(f.conflicts) + '</span></div>';
    if (f.implication) h += '<div class="finding-implication"><span class="note-k">意味着</span><span>' + esc(f.implication) + '</span></div>';
    h += '</article>';
    return h;
  }

  function studyTabsHtml(s, tab) {
    var hasReport = !!s.report;
    var pid = encodeURIComponent(s.id);
    var h = '<div class="study-topbar-right no-print">';
    h += '<nav class="study-tabs" aria-label="研究内容切换">';
    h += '<a class="study-tab' + (tab === 'raw' ? ' is-active' : '') + '"' + (tab === 'raw' ? ' aria-current="page"' : '') + ' href="#/studies/' + pid + '/raw">' + icon('layers', 15) + ' 源数据</a>';
    h += '<a class="study-tab' + (tab === 'analysis' ? ' is-active' : '') + '"' + (tab === 'analysis' ? ' aria-current="page"' : '') + ' href="#/studies/' + pid + '">' + icon('chart', 15) + ' 数据分析</a>';
    h += '<a class="study-tab' + (tab === 'report' ? ' is-active' : '') + '"' + (tab === 'report' ? ' aria-current="page"' : '') + ' href="#/studies/' + pid + '/report">' + icon('file', 15) + ' 数据报告</a>';
    h += '</nav>';
    if (tab === 'report' && hasReport) h += '<button type="button" class="btn-primary" id="print-btn" data-action="print">' + icon('printer', 15) + ' 打印 / 导出 PDF</button>';
    h += '</div>';
    return h;
  }
  function studyTopbarHtml(s, tab) {
    return '<div class="study-topbar no-print">' + studyTabsHtml(s, tab) + '</div>';
  }

  /* ---------------- 源数据 ---------------- */
  var SRC_PAGE_SIZE = 20;
  var SRC_RULE_UNITS = { normalize: '题', redact: '列', dedupe: '份', key_missing: '份', exclusive: '条', hearing: '份', partial_missing: '处', skip_logic: '份', scene_scope: '份' };

  function sourceFor(s) { return (s && SOURCE_DATA[s.id]) || null; }

  function clipText(text, max) {
    var t = String(text == null ? '' : text);
    return t.length > max ? t.slice(0, max) + '…' : t;
  }

  function fmtDuration(sec) {
    sec = Math.max(0, n(sec));
    return Math.floor(sec / 60) + '′' + pad2(sec % 60) + '″';
  }

  function answerText(v) {
    if (Array.isArray(v)) return v.length ? v.join('、') : '—';
    return v ? String(v) : '—';
  }

  function answerRaw(v) {
    return Array.isArray(v) ? v.join('；') : (v == null ? '' : String(v));
  }

  function srcRuleBadgeClass(r) {
    var hit = n(r.hit);
    if (r.action === '剔除') return hit > 0 ? 'is-bad' : 'is-ok';
    if (r.action === '标记') return hit > 0 ? 'is-warn' : 'is-ok';
    if (r.action === '移除') return 'is-muted';
    if (r.action === '规整') return 'is-accent';
    return 'is-muted';
  }

  function sourceTableHtml(src) {
    var st = state.src;
    var groups = arr(src.groups);
    var groupKeys = groups.map(function (g) { return g.key; });
    if (groupKeys.indexOf(st.group) < 0) st.group = groupKeys[0] || 'basic';
    var cols = arr(src.columns).filter(function (c) { return c.group === st.group; });
    var q = String(st.search || '').trim().toLowerCase();
    var rows = arr(src.rows).filter(function (row) {
      if (!q) return true;
      if (String(row.id).toLowerCase().indexOf(q) >= 0) return true;
      if (String(row.region || '').toLowerCase().indexOf(q) >= 0) return true;
      if (String(row.startedAt || '').indexOf(q) >= 0) return true;
      var cs = arr(src.columns);
      for (var i = 0; i < cs.length; i++) {
        if (answerRaw(row.answers[cs[i].id]).toLowerCase().indexOf(q) >= 0) return true;
      }
      return false;
    });
    var totalPages = Math.max(1, Math.ceil(rows.length / SRC_PAGE_SIZE));
    if (st.page > totalPages) st.page = totalPages;
    if (st.page < 1) st.page = 1;
    var start = (st.page - 1) * SRC_PAGE_SIZE;
    var pageRows = rows.slice(start, start + SRC_PAGE_SIZE);
    var colSpan = cols.length + 3;

    var h = '<div class="src-table-scroll"><table class="src-table">';
    h += '<thead><tr><th scope="col" class="src-h-id">编号</th><th scope="col" class="src-h-dur">时长</th>';
    cols.forEach(function (c) {
      h += '<th scope="col"><div class="src-th-id mono">' + esc(c.id) + '</div><div class="src-th-label">' + esc(c.short || c.label || c.id) + '</div></th>';
    });
    h += '<th scope="col" class="src-h-flag">复核</th></tr></thead><tbody>';
    if (!pageRows.length) {
      h += '<tr class="src-empty-row"><td colspan="' + colSpan + '">没有匹配「' + esc(st.search || '') + '」的答卷，换个关键词试试。</td></tr>';
    }
    pageRows.forEach(function (row) {
      var flags = arr(row.flags);
      var open = st.open === row.id;
      h += '<tr class="src-row' + (open ? ' is-open' : '') + (flags.length ? ' has-flag' : '') + '" data-action="src-toggle" data-id="' + esc(row.id) + '" tabindex="0" aria-expanded="' + (open ? 'true' : 'false') + '">';
      h += '<th scope="row" class="src-td-id"><span class="src-caret" aria-hidden="true">' + (open ? '▾' : '▸') + '</span><span class="mono">' + esc(row.id) + '</span></th>';
      h += '<td class="src-td-dur mono">' + fmtDuration(row.durationSec) + '</td>';
      cols.forEach(function (c) {
        var text = answerText(row.answers[c.id]);
        h += '<td class="src-td-ans' + (text === '—' ? ' is-empty' : '') + '"><span class="src-td-text" title="' + esc(text) + '">' + esc(text) + '</span></td>';
      });
      h += '<td class="src-td-flag">' + (flags.length ? '<span class="tag is-warn">复核 ' + flags.length + '</span>' : '<span class="src-flag-none">—</span>') + '</td>';
      h += '</tr>';
      if (open) {
        h += '<tr class="src-detail-row"><td colspan="' + colSpan + '"><div class="src-detail">';
        h += '<div class="src-detail-meta"><span><b>编号</b> ' + esc(row.id) + '</span><span><b>提交</b> ' + esc(row.startedAt || '—') + ' → ' + esc(row.endedAt || '—') + '</span><span><b>时长</b> ' + esc(row.durationSec) + ' 秒</span><span><b>地区</b> ' + esc(row.region || '—') + '</span></div>';
        if (flags.length) {
          h += '<div class="src-detail-flags">';
          flags.forEach(function (f) { h += '<div class="src-flag-line"><span class="tag is-warn">待复核</span><span>' + esc(f.text || '') + '</span></div>'; });
          h += '</div>';
        }
        h += '<div class="src-detail-grid">';
        arr(src.columns).forEach(function (c) {
          var text = answerText(row.answers[c.id]);
          h += '<div class="src-ans"><div class="src-ans-k"><span class="mono">' + esc(c.id) + '</span><span>' + esc(c.short || c.id) + '</span></div><div class="src-ans-v' + (text === '—' ? ' is-empty' : '') + '">' + esc(text) + '</div></div>';
        });
        h += '</div></div></td></tr>';
      }
    });
    h += '</tbody></table></div>';
    h += '<div class="src-pager"><span class="src-pager-info">第 <b>' + st.page + '</b> / ' + totalPages + ' 页 · 共 <b>' + rows.length + '</b> 条' + (q ? '（筛选自 ' + arr(src.rows).length + ' 条）' : '') + '</span>';
    h += '<div class="src-pager-btns"><button type="button" class="btn-ghost btn-sm" data-action="src-page" data-page="' + (st.page - 1) + '"' + (st.page <= 1 ? ' disabled' : '') + '>上一页</button><button type="button" class="btn-ghost btn-sm" data-action="src-page" data-page="' + (st.page + 1) + '"' + (st.page >= totalPages ? ' disabled' : '') + '>下一页</button></div></div>';
    return h;
  }

  function renderSourceTable(s) {
    var src = sourceFor(s);
    var wrap = typeof document !== 'undefined' && document.getElementById ? document.getElementById('src-table-wrap') : null;
    if (!wrap || !src) return;
    wrap.innerHTML = sourceTableHtml(src);
  }

  function syncSourceGroupButtons() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var btns = document.querySelectorAll('.src-group-btn');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute('data-group') === state.src.group;
      if (btns[i].classList) btns[i].classList.toggle('is-active', on);
      btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function csvCell(v) {
    var t = v == null ? '' : String(v);
    return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }

  function exportSourceCsv(s) {
    var src = sourceFor(s);
    if (!src) return;
    var head = ['编号', '开始答题时间', '结束答题时间', '答题时长(秒)', '地区'].concat(arr(src.columns).map(function (c) { return c.id + ' ' + (c.short || ''); })).concat(['复核标记']);
    var lines = [head.map(csvCell).join(',')];
    arr(src.rows).forEach(function (row) {
      var cells = [row.id, row.startedAt, row.endedAt, row.durationSec, row.region];
      arr(src.columns).forEach(function (c) { cells.push(answerRaw(row.answers[c.id])); });
      cells.push(arr(row.flags).map(function (f) { return f.text || ''; }).join('；'));
      lines.push(cells.map(csvCell).join(','));
    });
    download(s.id + '-源数据-清洗后.csv', '﻿' + lines.join('\r\n') + '\r\n', 'text/csv;charset=utf-8');
    toast('已导出清洗后数据（' + arr(src.rows).length + ' 条 · ' + arr(src.columns).length + ' 题）');
  }

  function renderStudySourcePage(s) {
    var pid = encodeURIComponent(s.id);
    if (state.src.studyId !== s.id) {
      state.src = { studyId: s.id, group: 'basic', page: 1, search: '', open: null };
    }
    var src = sourceFor(s);
    var h = '<div class="page source-page">';
    h += '<div class="study-head"><div class="study-head-main"><div class="page-head"><h1>' + richText(s.title || s.id) + '</h1>' + studyMetaHtml(s) + '</div></div>' + studyTabsHtml(s, 'raw') + '</div>';
    if (!src) {
      h += emptyState('layers', '这项研究还没有源数据', '把问卷 / 访谈收回来的原始数据清洗入库后，这里会展示清洗后的数据表、待复核记录与清洗规则。', '<a class="btn-primary" href="#/studies/' + pid + '">查看数据分析</a>');
      return h + '</div>';
    }
    var st = src.stats || {};
    var groups = arr(src.groups);
    var columns = arr(src.columns);
    var rows = arr(src.rows);
    var groupKeys = groups.map(function (g) { return g.key; });
    if (groupKeys.indexOf(state.src.group) < 0) state.src.group = groupKeys[0] || 'basic';

    // 关键数据：单行概览
    h += '<section class="section src-overview"><div class="src-stats">';
    h += '<div class="src-stat"><span class="src-stat-k">原始回收</span><b class="src-stat-v">' + esc(src.rawCount) + '</b><span class="src-stat-sub">份 · ' + (src.method === 'interview' ? '访谈' : '问卷') + '原始答卷</span></div>';
    h += '<div class="src-stat"><span class="src-stat-k">有效数据</span><b class="src-stat-v">' + esc(src.validCount) + '</b><span class="src-stat-sub">份 · 剔除 ' + esc(src.removedCount) + ' 份</span></div>';
    if (n(st.flaggedRows) > 0) h += '<div class="src-stat is-warn"><span class="src-stat-k">待复核标记</span><b class="src-stat-v">' + esc(n(st.flaggedRows)) + '</b><span class="src-stat-sub">份 · ' + esc(n(st.flaggedReasons)) + ' 条逻辑校验命中（不剔除）</span></div>';
    h += '<div class="src-stat"><span class="src-stat-k">规整题目</span><b class="src-stat-v">' + esc(n(st.mappedQuestions)) + '</b><span class="src-stat-sub">题 · 单元格 ' + esc(n(st.normalizedCells)) + ' 个 · 脱敏 ' + esc(n(st.redactedColumns)) + ' 列</span></div>';
    h += '</div></section>';

    // 清洗后数据表
    h += '<section class="section src-data"><h2 class="section-title">清洗后数据<span class="section-count">' + rows.length + ' 条 · ' + columns.length + ' 题</span></h2>';
    h += '<div class="card src-table-card"><div class="src-toolbar"><div class="seg seg-sm src-groups" role="group" aria-label="题目分组">';
    groups.forEach(function (g) {
      var gc = columns.filter(function (c) { return c.group === g.key; }).length;
      h += '<button type="button" class="seg-btn src-group-btn' + (g.key === state.src.group ? ' is-active' : '') + '" aria-pressed="' + (g.key === state.src.group) + '" data-action="src-group" data-group="' + esc(g.key) + '">' + esc(g.label) + '<span class="seg-count">' + gc + '</span></button>';
    });
    h += '</div><div class="src-toolbar-right"><label class="search search-sm"><span class="search-ico">' + icon('search', 15) + '</span><input type="search" id="src-search" enterkeyhint="search" spellcheck="false" value="' + esc(state.src.search || '') + '" placeholder="搜索编号 / 作答内容" autocomplete="off" aria-label="搜索源数据"></label>';
    h += '<button type="button" class="btn-ghost btn-sm" data-action="export-source-csv" title="导出全部清洗后数据（CSV）">' + icon('download', 14) + ' 导出 CSV</button></div></div>';
    h += '<div id="src-table-wrap">' + sourceTableHtml(src) + '</div>';
    h += '<div class="src-table-note"><span>点击任意行可展开完整答卷；标 <span class="tag is-warn">复核</span> 的答卷为逻辑校验命中、已保留待人工确认。多选题选项以「、」分隔，开放题与「其他（…）」保留原始填写内容。</span></div>';
    h += '</div></section>';

    // 剔除与复核（仅在确有剔除或待复核时展示）
    var removed = arr(src.removed);
    var flagged = rows.filter(function (r) { return arr(r.flags).length; });
    var showRemoved = removed.length > 0;
    var showFlagged = flagged.length > 0;
    if (showRemoved || showFlagged) {
      var auditParts = [];
      if (showRemoved) auditParts.push('剔除 ' + removed.length + ' 份');
      if (showFlagged) auditParts.push('待复核 ' + flagged.length + ' 份 / ' + n(st.flaggedReasons) + ' 条');
      h += '<section class="section"><h2 class="section-title">剔除与复核<span class="section-count">' + esc(auditParts.join(' · ')) + '</span></h2><div class="src-audit-grid' + (showRemoved && showFlagged ? '' : ' is-single') + '">';
      if (showRemoved) {
        h += '<div class="card src-audit-card"><div class="src-audit-head"><span class="src-audit-title">剔除记录</span><span class="src-audit-count">' + removed.length + ' 份</span></div>';
        h += '<ul class="src-removed-list">';
        removed.forEach(function (x) {
          h += '<li><span class="mono src-removed-id">' + esc(x.id || '—') + '</span><span>' + esc(x.reason || '') + '</span></li>';
        });
        h += '</ul></div>';
      }
      if (showFlagged) {
        h += '<div class="card src-audit-card"><div class="src-audit-head"><span class="src-audit-title">待复核标记</span><span class="src-audit-count">' + flagged.length + ' 份</span></div>';
        h += '<div class="src-audit-scroll"><ul class="src-flag-list">';
        flagged.forEach(function (row) {
          h += '<li class="src-flag-item"><button type="button" class="src-flag-goto" data-action="src-goto" data-id="' + esc(row.id) + '" title="在数据表中查看编号 ' + esc(row.id) + '">编号 ' + esc(row.id) + '</button><div class="src-flag-texts">';
          arr(row.flags).forEach(function (f) { h += '<div class="src-flag-text">' + esc(f.text || '') + '</div>'; });
          h += '</div></li>';
        });
        h += '</ul></div></div>';
      }
      h += '</div></section>';
    }

    // 清洗规则
    h += '<section class="section"><h2 class="section-title">清洗规则<span class="section-count">' + arr(src.rules).length + ' 条规则' + (src.cleanedAt ? ' · 清洗于 ' + esc(src.cleanedAt) : '') + '</span></h2><div class="card src-rules">';
    arr(src.rules).forEach(function (r) {
      var hit = n(r.hit);
      var ruleLabel = r.label || r.key || '';
      var ruleDetail = r.detail || '';
      h += '<div class="src-rule"><span class="tag ' + srcRuleBadgeClass(r) + ' src-rule-badge">' + esc(r.action || '') + '</span>';
      h += '<div class="src-rule-main"><span class="src-rule-label">' + esc(ruleLabel) + '</span><span class="src-rule-detail" title="' + esc(ruleDetail) + '">' + esc(ruleDetail) + '</span></div>';
      h += '<div class="src-rule-hit"><b>' + esc(hit) + '</b><span>' + esc(SRC_RULE_UNITS[r.key] || '') + '</span></div>';
      h += '<button type="button" class="icon-btn" data-action="feedback" data-type="rule" data-id="' + esc(s.id + ':' + (r.key || '')) + '" data-label="清洗规则 · ' + esc(ruleLabel) + '" title="反馈" aria-label="反馈清洗规则 ' + esc(ruleLabel) + '">' + icon('feedback', 15) + '</button></div>';
    });
    if (arr(src.redacted).length) {
      h += '<div class="src-redact"><span class="src-redact-k">未入库列</span><div class="src-redact-list">';
      arr(src.redacted).forEach(function (x) {
        var col = String(x.column || '');
        h += '<span class="src-redact-item" title="' + esc(col) + '"><span class="mono">' + esc(clipText(col, 22)) + '</span><span>' + esc(x.reason || '') + '</span></span>';
      });
      h += '</div></div>';
    }
    h += '</div></section>';

    // 来源文件
    var sources = arr(s.sources);
    h += '<section class="section"><h2 class="section-title">来源文件</h2><div class="card source-card">';
    if (!sources.length) h += '<div class="chart-empty">暂无来源文件</div>';
    sources.forEach(function (sf) {
      h += '<div class="source-row"><span class="source-ico">' + icon('file', 15) + '</span><span class="mono source-path">' + esc(sf.file || '') + '</span>' + (sf.type ? '<span class="tag">' + esc(sf.type) + '</span>' : '') + '</div>';
    });
    h += '<div class="src-file-note">原始文件仅作留档；页面展示与导出均来自清洗后的规整数据，联系方式、IP、UA 等敏感列未入库。</div>';
    h += '</div></section>';
    return h + '</div>';
  }

  function itemGroups(s, items) {
    var src = sourceFor(s);
    // 源数据未加载时退回研究分片里的轻量分组元数据（sourceGroups / sourceColumns）
    var colGroup = {};
    arr((src && src.columns) || (s && s.sourceColumns)).forEach(function (c) { colGroup[c.id] = c.group; });
    var out = [], byKey = {};
    arr((src && src.groups) || (s && s.sourceGroups)).forEach(function (g) {
      var grp = { key: g.key, label: g.label || g.key, summary: g.summary || '', items: [] };
      out.push(grp);
      byKey[g.key] = grp;
    });
    var other = { key: 'other', label: '其他', items: [] };
    items.forEach(function (it) {
      var gk = colGroup[itemKey(it)];
      if (gk && byKey[gk]) byKey[gk].items.push(it);
      else other.items.push(it);
    });
    if (other.items.length) out.push(other);
    return out.filter(function (g) { return g.items.length; });
  }

  function crossHighlight(item, byLabels) {
    var best = null;
    arr(item.cross).forEach(function (c) {
      var valid = arr(c.groups).filter(function (g) { return g.value != null && n(g.n) >= 10; });
      if (valid.length < 2) return;
      var sorted = valid.slice().sort(function (a, b) { return n(b.value) - n(a.value); });
      var hi = sorted[0], lo = sorted[sorted.length - 1];
      var gap = n(hi.value) - n(lo.value);
      var unit = String(hi.unit || '');
      var isPct = /%/.test(unit);
      var isPoints = !isPct && /百分点/.test(unit);
      var isScore = !isPct && !isPoints && /净值|NPS|均值|平均/.test(unit);
      // 差距过小（<5 个百分点 / <0.5 分）不构成「差异」：不显示高亮，完整分组仍可在展开区查看
      if (gap < (isPct ? 5 : 0.5)) return;
      if (!best || gap > best.gap) {
        var metric = isPct ? unit.replace(/占比%\s*$/, '').replace(/%\s*$/, '').trim() : unit;
        best = { by: byLabels[c.by] || c.by || '分组', hi: hi, lo: lo, gap: gap, isPct: isPct, isPoints: isPoints, isScore: isScore, metric: metric };
      }
    });
    return best;
  }

  /* ---- 样本筛选：点击「基本信息」里的选项，其它题目按这部分样本重新统计 ---- */
  function analysisFilters(s) {
    if (state.analysis.studyId !== s.id) { state.analysis.studyId = s.id; state.analysis.filters = []; }
    return state.analysis.filters;
  }
  function rowMatchesFilter(row, f) {
    var a = row && row.answers ? row.answers[f.qid] : null;
    if (Array.isArray(a)) return a.indexOf(f.opt) >= 0;
    return a != null && String(a) === String(f.opt);
  }
  function filteredRows(src, filters) {
    var rows = arr(src && src.rows);
    if (!filters.length) return rows;
    return rows.filter(function (r) { return filters.every(function (f) { return rowMatchesFilter(r, f); }); });
  }
  // 从全样本 stats 反推「前两项合计」由哪两个选项构成，子样本沿用同一口径
  function top2Labels(item) {
    var m = item.metrics || {};
    if (m.top2 == null) return null;
    var st = arr(item.stats);
    for (var i = 0; i < st.length; i++) {
      for (var j = i + 1; j < st.length; j++) {
        if (Math.abs(n(st[i].pct) + n(st[j].pct) - n(m.top2)) < 0.15) return [st[i].label, st[j].label];
      }
    }
    var sorted = st.slice().sort(function (a, b) { return n(b.pct) - n(a.pct); });
    return sorted.length > 1 ? [sorted[0].label, sorted[1].label] : null;
  }
  function subsetItem(item, rows) {
    if (item.type !== 'single' && item.type !== 'multi') return null;
    var qid = itemKey(item);
    var answered = rows.filter(function (r) {
      var a = r.answers ? r.answers[qid] : null;
      return Array.isArray(a) ? a.length > 0 : (a != null && String(a) !== '');
    });
    var nn = answered.length;
    var stats = arr(item.stats).map(function (s) {
      var c = 0;
      answered.forEach(function (r) {
        var a = r.answers[qid];
        if (Array.isArray(a)) { if (a.indexOf(s.label) >= 0) c += 1; }
        else if (String(a) === String(s.label)) c += 1;
      });
      return { label: s.label, count: c, pct: nn ? Math.round((c / nn) * 1000) / 10 : 0 };
    });
    var metrics = {};
    var m = item.metrics || {};
    if (item.type === 'multi') {
      var sel = 0;
      answered.forEach(function (r) { var a = r.answers[qid]; if (Array.isArray(a)) sel += a.length; });
      metrics.avgSelections = nn ? Math.round((sel / nn) * 100) / 100 : 0;
    } else {
      var pair = top2Labels(item);
      if (pair) {
        var sum = 0;
        stats.forEach(function (s) { if (pair.indexOf(s.label) >= 0) sum += s.pct; });
        metrics.top2 = Math.round(sum * 10) / 10;
      }
      if (m.veryDisappointedPct != null) {
        var vd = stats.filter(function (s) { return /非常失望/.test(String(s.label)); })[0];
        metrics.veryDisappointedPct = vd ? vd.pct : 0;
      }
    }
    var out = {};
    for (var k in item) if (has(item, k)) out[k] = item[k];
    out.n = nn; out.stats = stats; out.metrics = metrics;
    out.cross = []; out.takeaway = ''; out.filtered = true;
    return out;
  }
  function filterableIds(groups) {
    var ids = [];
    groups.forEach(function (g) {
      if (g.key !== 'basic') return;
      g.items.forEach(function (it) { if (it.type === 'single' || it.type === 'multi') ids.push(itemKey(it)); });
    });
    return ids;
  }
  function columnShort(src, qid) {
    var c = arr(src && src.columns).filter(function (x) { return x.id === qid; })[0];
    return (c && (c.short || c.label)) || qid;
  }
  function sampleBarHtml(s, src, filters, rows) {
    var total = src && src.validCount != null ? src.validCount : (s.sample && s.sample.n != null ? s.sample.n : rows.length);
    var h = '<div class="sample-bar"><span class="sample-bar-k">当前样本</span>';
    filters.forEach(function (f) {
      h += '<button type="button" class="sample-chip" data-action="sample-filter" data-qid="' + esc(f.qid) + '" data-opt="' + esc(f.opt) + '" aria-pressed="true" title="点击取消这个筛选">' + esc(columnShort(src, f.qid)) + '：' + esc(f.opt) + '<span class="sample-chip-x" aria-hidden="true">×</span></button>';
    });
    h += '<span class="sample-bar-n" role="status" aria-live="polite"><b>' + rows.length + '</b> / ' + esc(total) + ' 人</span>';
    h += '<button type="button" class="btn-ghost btn-sm sample-clear" data-action="sample-clear">清除筛选</button>';
    return h + '</div>';
  }

  function analysisCardHtml(s, item, idx, color, ctx) {
    ctx = ctx || {};
    var filters = arr(ctx.filters);
    var active = filters.length > 0;
    var isOpen = item.type === 'open';
    var view = item;
    var note = '';
    if (active) {
      if (isOpen) note = '开放题主题编码按全样本统计，不随筛选变化';
      else {
        var sub = subsetItem(item, arr(ctx.rows));
        if (sub) view = sub; else note = '该题型暂不支持按子样本重算，仍按全样本展示';
      }
    }
    var key = itemKey(item);
    var canFilter = !isOpen && arr(ctx.filterableIds).indexOf(key) >= 0;
    var selOpt = null;
    filters.forEach(function (f) { if (f.qid === key) selOpt = f.opt; });
    var chartOpts = canFilter ? {
      selected: selOpt,
      rowAttrs: function (r) {
        var on = selOpt != null && String(selOpt) === String(r.label);
        return 'role="button" tabindex="0" data-action="sample-filter" data-qid="' + esc(key) + '" data-opt="' + esc(r.label) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="只看「' + esc(r.label) + '」这部分样本"';
      }
    } : null;
    var chart = isOpen ? codingHtml(s, item, color, { quotes: false }) : CH.itemChart(view, null, color, chartOpts);
    var metrics = isOpen ? '' : CH.metrics(view);
    var hl = active ? null : crossHighlight(view, fieldLabels());
    var h = '<article class="card item-card' + (view.filtered ? ' is-subset' : '') + '" data-item-key="' + esc(key) + '">';
    // 元信息只保留题型（+筛选后标签）；题号与样本 n 不展示（2026-12-29 用户反馈）
    h += '<div class="item-head item-head-inline"><div class="item-title-row"><div class="item-meta"><span>' + esc(isOpen ? '开放题 · 主题编码' : typeLabel(item.type)) + '</span>' + (view.filtered ? '<span class="tag is-accent item-filter-tag">筛选后</span>' : '') + '</div><h3 class="item-question">' + itemTitleHtml(item) + '</h3></div><button type="button" class="icon-btn card-fb" data-action="feedback" data-type="item" data-id="' + esc((s.id || '') + ':' + (key || idx)) + '" data-label="研究题目 · ' + esc(key || '') + '" title="反馈" aria-label="反馈该题">' + icon('feedback', 15) + '</button></div>';
    if (chart) h += '<div class="item-chart">' + chart + '</div>';
    if (metrics) h += metrics;
    if (hl) {
      var suffix = hl.isPct ? '%' : (hl.isScore ? ' 分' : '');
      var unitNote = hl.isPct || hl.isPoints ? ' 个百分点' : (hl.isScore ? ' 分' : '');
      h += '<div class="cross-diff"><span class="cross-diff-k">交叉差异</span><span>' + (hl.metric ? esc(hl.metric) + ' · ' : '') + '按' + esc(hl.by) + '：<b>' + esc(hl.hi.label) + ' ' + f1(hl.hi.value) + suffix + '</b> 对比 <b>' + esc(hl.lo.label) + ' ' + f1(hl.lo.value) + suffix + '</b>（相差 ' + f1(hl.gap) + unitNote + '）</span></div>';
    }
    if (!active) {
      // 完整分组对比：对声明的 crossShow 分组直接渲染全部品牌数值（不受「只展示差距最大一组」限制）
      arr(item.crossShow).forEach(function (byName) {
        arr(item.cross).filter(function (c) { return c.by === byName; }).forEach(function (c) {
          h += '<div class="cross-show">' + CH.compare([c], { color: color, aria: (item.question || '') + ' · ' + (c.by || '') }) + '</div>';
        });
      });
    }
    if (view.takeaway) h += '<div class="takeaway"><span class="takeaway-k">结论</span><span>' + richText(view.takeaway) + '</span></div>';
    if (note) h += '<div class="item-note">' + esc(note) + '</div>';
    h += '</article>';
    return h;
  }

  // 参考数据卡：来自原报告表格、无对应原始答卷题目（不参与筛选），用于补齐原报告画像/主观题编码数据
  function refCardHtml(rc, idx, color) {
    var stats = arr(rc.stats).slice().sort(function (a, b) { return n(b.pct) - n(a.pct); });
    var view = { type: 'multi', stats: stats, question: rc.question || '', countUnit: rc.countUnit || ' 人' };
    var chart = CH.itemChart(view, null, color, { maxRows: stats.length });
    var h = '<article class="card item-card ref-card" data-ref-id="' + esc(rc.id || idx) + '">';
    h += '<div class="item-head"><div class="item-meta"><span>参考数据 · 原报告表格</span>' + (rc.n != null ? '<span>n=' + esc(rc.n) + '</span>' : '') + '<span class="tag">不随筛选变化</span></div></div>';
    h += '<h3 class="item-question">' + esc(rc.question || '') + '</h3>';
    if (chart) h += '<div class="item-chart">' + chart + '</div>';
    if (rc.takeaway) h += '<div class="takeaway"><span class="takeaway-k">结论</span><span>' + richText(rc.takeaway) + '</span></div>';
    if (rc.note) h += '<div class="item-note">' + esc(rc.note) + '</div>';
    h += '</article>';
    return h;
  }

  // 仅当同一题目的多个 variant 是「使用频率矩阵」子题（均为单选、选项集合完全一致且为频率量表）时，才合并为矩阵总览
  function matrixEligible(run) {
    if (!run || run.length < 2) return false;
    var labels = null;
    for (var i = 0; i < run.length; i++) {
      var it = run[i];
      if (it.type !== 'single') return false;
      var ls = arr(it.stats).map(function (x) { return x.label; });
      if (ls.length < 2 || ls.length > 8) return false;
      if (labels === null) labels = ls.join('|');
      else if (ls.join('|') !== labels) return false;
    }
    var cols = labels.split('|');
    var hasRate = cols.filter(function (l) { return l === '每天或几乎每天' || l === '每周几次'; }).length >= 2;
    return hasRate;
  }

  // 矩阵总览：同一题干下的多个 variant 子题（如功能 × 预计使用频率）合并为一张紧凑交叉表
  function matrixOverviewHtml(s, run, color, ctx) {
    ctx = ctx || {};
    var active = arr(ctx.filters).length > 0;
    var cols = [];
    run.forEach(function (it) {
      arr(it.stats).forEach(function (st) { if (cols.indexOf(st.label) < 0) cols.push(st.label); });
    });
    if (!cols.length) return '';
    var views = run.map(function (it) {
      var view = it;
      if (active) { var sub = subsetItem(it, arr(ctx.rows)); if (sub) view = sub; }
      return view;
    });
    var rateLabels = cols.filter(function (l) { return l === '每天或几乎每天' || l === '每周几次'; });
    if (rateLabels.length < 2) return '';
    var rateHead = '每周及以上合计%';
    var ns = views.map(function (v) { return n(v.n); });
    var sameN = ns.every(function (x) { return x === ns[0]; });
    var rows = views.map(function (v) {
      var nn = n(v.n);
      var map = {};
      arr(v.stats).forEach(function (st) { map[st.label] = n(st.count); });
      var sum = 0;
      rateLabels.forEach(function (l) { sum += map[l] || 0; });
      return { v: v, nn: nn, map: map, rate: nn ? Math.round((sum / nn) * 1000) / 10 : 0 };
    });
    var maxRate = rows.reduce(function (m, r) { return r.rate > m ? r.rate : m; }, -1);
    var h = '<div class="card matrix-card" data-matrix-qid="' + esc(run[0].questionId) + '">';
    h += '<div class="matrix-head"><div><div class="matrix-title">矩阵总览<span class="matrix-qid mono">' + esc(run[0].questionId) + '</span></div>';
    h += '<div class="matrix-sub">列为选项；单元格为人数（同一行内占比见下方各子题卡片），行尾为「' + esc(rateLabels.join(' + ')) + '」合计占比' + (active ? ' · 按当前筛选样本统计' : '') + '</div></div>';
    h += '<div class="matrix-n">' + (sameN ? 'n=' + esc(ns[0]) : 'n 随各行样本量') + '</div></div>';
    h += '<div class="matrix-scroll"><table class="matrix-table"><thead><tr><th scope="col" class="matrix-th-func">分组</th>';
    cols.forEach(function (c) { h += '<th scope="col">' + esc(c) + '</th>'; });
    h += '<th scope="col" class="matrix-th-rate">' + esc(rateHead) + '</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var name = r.v.variant || itemKey(r.v);
      h += '<tr data-variant="' + esc(name) + '"><th scope="row" class="matrix-row-name">' + esc(name) + '</th>';
      cols.forEach(function (c) {
        var cnt = r.map[c] || 0;
        h += '<td' + (cnt ? '' : ' class="is-zero"') + '>' + esc(cnt) + '</td>';
      });
      h += '<td class="matrix-rate' + (r.rate === maxRate && maxRate > 0 ? ' is-top' : '') + '">' + f1(r.rate) + '%</td></tr>';
    });
    h += '</tbody></table></div></div>';
    return h;
  }

  function renderStudyAnalysisPage(s) {
    var color = stageColor(s.stage);
    var items = arr(s.items);
    var h = '<div class="page">';
    // 头部行：标题左、页签右，顶端对齐；研究目的入口卡片已展示，详情页不重复（2026-12-29 用户反馈）
    h += '<div class="study-head"><div class="study-head-main"><div class="page-head"><h1>' + richText(s.title || s.id) + '</h1>' + studyMetaHtml(s) + '</div>';
    h += '</div>' + studyTabsHtml(s, 'analysis') + '</div>';

    // 逐题分析：按问卷分组（基础信息 / 各功能模块），一行多图；支持按基本信息选项筛选子样本
    var groups = itemGroups(s, items);
    // 参考卡片（原报告表格数据）并入所属分组末尾
    arr(s.refCards).forEach(function (rc) {
      for (var gi = 0; gi < groups.length; gi++) {
        if (groups[gi].key === rc.group) { groups[gi].items.push(rc); break; }
      }
    });
    var src = sourceFor(s);
    var filters = analysisFilters(s);
    var rows = filteredRows(src, filters);
    var fids = filterableIds(groups);
    var ctx = { filters: filters, rows: rows, filterableIds: fids };
    if (filters.length && src) h += sampleBarHtml(s, src, filters, rows);
    // 页面目录：按原报告篇章快速跳转（吸顶导航条）
    if (items.length && groups.length) {
      h += '<nav class="analysis-toc" aria-label="分析目录"><span class="analysis-toc-k">目录</span>';
      groups.forEach(function (g, i) {
        h += '<button type="button" class="analysis-toc-item' + (i === 0 ? ' is-active' : '') + '"' + (i === 0 ? ' aria-current="location"' : '') + ' data-action="jump-group" data-target="' + esc(g.key) + '">' + esc(g.label) + '<span>' + g.items.length + '</span></button>';
      });
      if (arr(s.findings).length) h += '<button type="button" class="analysis-toc-item" data-action="jump-group" data-target="findings">发现<span>' + arr(s.findings).length + '</span></button>';
      h += '</nav>';
    }
    h += '<section class="section">';
    if (!items.length) {
      h += '<div class="card"><div class="chart-empty">暂无逐题分析数据</div></div>';
    } else {
      groups.forEach(function (g) {
        h += '<div class="analysis-group" data-group="' + esc(g.key) + '">';
        h += '<div class="group-head"><h2 class="group-title">' + esc(g.label) + '</h2><span class="section-count">' + g.items.length + ' 张卡片</span>' + (g.key === 'basic' && fids.length ? '<span class="group-hint">' + (filters.length ? '已按筛选样本统计 · 点击选项可更换或取消' : '点击任一选项，其它题目按这部分样本重新统计') + '</span>' : '') + '</div>';
        if (g.summary) h += '<p class="group-summary">' + esc(g.summary) + '</p>';
        h += '<div class="analysis-grid">';
        var lastSub = null;
        g.items.forEach(function (item, idx) {
          var prev = idx > 0 ? g.items[idx - 1] : null;
          var runStart = item.variant && !(prev && prev.questionId === item.questionId && prev.variant);
          if (runStart) {
            var run = g.items.filter(function (x) { return x.questionId === item.questionId && x.variant; });
            if (matrixEligible(run)) h += matrixOverviewHtml(s, run, color, ctx);
          }
          // 子主题小标题：同一子主题的卡片排在一起，跨子主题时插入一行小标题
          var subTag = item.sub || null;
          if (subTag && subTag !== lastSub) h += '<div class="analysis-sub" data-sub="' + esc(subTag) + '"><span>' + esc(subTag) + '</span></div>';
          if (subTag) lastSub = subTag;
          if (item.ref) { h += refCardHtml(item, idx, color); return; }
          h += analysisCardHtml(s, item, idx, color, ctx);
        });
        h += '</div></div>';
      });
    }
    h += '</section>';

    // 发现
    var findings = arr(s.findings);
    h += '<section class="section" data-anchor="findings"><h2 class="section-title">发现<span class="section-count">' + findings.length + ' 条</span></h2>';
    if (!findings.length) {
      h += '<div class="card"><div class="chart-empty">暂无发现</div></div>';
    } else {
      h += findings.map(function (f) { return findingCardHtml(f, s); }).join('');
    }
    h += '</section>';
    return h + '</div>';
  }

  function parseKpi(text) {
    var s = String(text || '').trim();
    if (!s) return null;
    var frac = s.match(/^(.*?)(\d+(?:\.\d+)?\s*\/\s*\d+)(.*)$/);
    if (frac) return { label: (frac[1] + frac[3]).trim(), value: frac[2].replace(/\s+/g, '') };
    var m = s.match(/^(.*?)([-+]?\d+(?:\.\d+)?\s*(?:%|分|人|位|个|条)?)$/);
    if (m && m[1].trim()) return { label: m[1].trim().replace(/[（(\s]+$/, ''), value: m[2].trim().replace(/\s+/g, '') };
    return { label: '', value: s };
  }
  function parseKpis(text) {
    return String(text || '').split(/[，,；;]/).map(parseKpi).filter(Boolean);
  }

  function renderStudyReportPage(s) {
    var r = s.report;
    var items = arr(s.items);
    var findings = arr(s.findings);
    var keyFindings = arr(r.keyFindings).map(function (fid) {
      return findings.filter(function (f) { return f.id === fid; })[0] || null;
    }).filter(Boolean);
    if (!keyFindings.length) keyFindings = findings.filter(function (f) { return f.status === '有效'; });
    var color = stageColor(s.stage);
    var h = '<div class="page report-page">';
    h += studyTopbarHtml(s, 'report');

    h += '<header class="report-head">';
    h += '<div class="report-cover-top"><span class="report-badge">' + icon('file', 13) + ' 数据报告 · 可直接打印</span><a class="report-back-link no-print" href="#/studies/' + encodeURIComponent(s.id) + '">查看完整数据分析 →</a></div>';
    h += '<div class="report-eyebrow"><span class="tag ' + stageClass(s.stage) + '">' + esc(stageLabel(s.stage)) + '</span>' + (s.product ? '<span>' + esc(s.product) + '</span>' : '') + (s.sample && s.sample.n != null ? '<span>样本 n=' + esc(s.sample.n) + '</span>' : '') + '<span>' + esc(dateRange(s)) + '</span><span>研究编号 ' + esc(s.id) + '</span></div>';
    h += '<h1 class="report-headline">' + esc(r.headline || s.title || s.id) + '</h1>';
    if (r.subhead) h += '<p class="report-subhead">' + esc(r.subhead) + '</p>';
    if (s.researchQuestion) h += '<p class="report-rq"><span class="report-rq-k">研究目的</span>' + richText(s.researchQuestion) + '</p>';
    h += '</header>';

    // 图表解析（ref 按 item key；纯 qid 仅在该题无歧义、只有一个 item 时回退）
    var itemsByKey = {};
    var qidCount = {};
    items.forEach(function (it) { itemsByKey[itemKey(it)] = it; qidCount[it.questionId] = (qidCount[it.questionId] || 0) + 1; });
    var charts = arr(r.charts).map(function (c) {
      var item = itemsByKey[c.ref];
      if (!item && qidCount[c.ref] === 1) item = items.filter(function (it) { return it.questionId === c.ref; })[0];
      if (!item && typeof c.ref === 'number') item = items[c.ref];
      if (!item && /^\d+$/.test(String(c.ref))) item = items[Number(c.ref)];
      return { cfg: c, item: item };
    }).filter(function (x) { return x.item; });
    function chartCardHtml(x) {
      var item = x.item, cfg = x.cfg;
      // 报告为摘要版：>7 段环形改条形；>7 选项条形只展示前 6（2026-12-29 用户反馈，对齐手语报告版式）
      var hint = cfg.chart;
      var isCompare = hint === 'compare';
      var chart;
      if (isCompare) {
        // 跨组对比图：按 by（一个或多个交叉分组名称）从该题 cross 中取分组，用迷你条并列对比
        var bys = Array.isArray(cfg.by) ? cfg.by : [cfg.by];
        var entries = [];
        arr(item.cross).forEach(function (c) { if (bys.indexOf(c.by) >= 0 && entries.indexOf(c) < 0) entries.push(c); });
        chart = CH.compare(entries, { color: color, compact: true, aria: cfg.title || item.question || '跨组对比图' });
      } else {
        if (hint === 'donut' && arr(item.stats).length > 7) hint = 'bar';
        chart = item.type === 'open' ? codingHtml(s, item, color, { compact: true }) : CH.itemChart(item, hint, color, { maxRows: 6, compact: true });
      }
      // 报告图表标题可用 cfg.title 精简；variant 子题若未被标题覆盖，仍追加在标题后，避免丢失子题归属
      var chartTitle = cfg.title ? String(cfg.title) : '';
      var vParts = item.variant ? String(item.variant).split('·') : [];
      var showVariant = item.variant && vParts.every(function (vp) { return chartTitle.indexOf(vp) < 0; });
      var qHtml = cfg.title ? esc(cfg.title) + (showVariant ? ' <span class="item-variant">· ' + esc(item.variant) + '</span>' : '') : itemTitleHtml(item);
      return '<article class="card chart-card' + (isCompare ? ' is-compare' : '') + '" data-chart="' + esc(cfg.chart || '') + '"><div class="chart-head"><span class="mono">' + esc(itemKey(item)) + '</span><span>' + esc(isCompare ? '对比图' : typeLabel(item.type)) + '</span></div><h3 class="chart-question">' + qHtml + '</h3><div class="chart-body">' + chart + '</div>' + (cfg.insight ? '<p class="chart-insight">' + esc(cfg.insight) + '</p>' : '') + '</article>';
    }
    // 图表归属：一张图表至多归属一条核心结论 —— 按 keyFindings 顺序取首个 stat 证据 ref 精确命中者
    var fCharts = [];
    keyFindings.forEach(function (f) {
      var refs = {};
      arr(f.evidence).forEach(function (e) { if (e.type === 'stat' && e.ref != null) refs[String(e.ref)] = true; });
      var mine = [];
      charts.forEach(function (x) {
        if (!x._assigned && refs[String(x.cfg.ref)]) { x._assigned = true; mine.push(x); }
      });
      fCharts.push(mine);
    });
    var orphanCharts = charts.filter(function (x) { return !x._assigned; });

    // 核心结论（图表随结论：每张结论卡片正下方渲染其归属图表）
    if (keyFindings.length) {
      h += '<section class="section"><h2 class="section-title">核心结论<span class="section-count">' + keyFindings.length + ' 条</span></h2><div class="finding-grid">';
      keyFindings.forEach(function (f, i) {
        var kpis = findingKpis(f);
        var mine = fCharts[i];
        h += '<article class="card insight-card">';
        h += '<div class="insight-top"><span class="insight-num">' + pad2(i + 1) + '</span><div class="finding-tags">' + (f.kind ? '<span class="tag tag-kind">' + esc(kindLabel(f.kind)) + '</span>' : '') + '<span class="conf ' + (f.confidence === '高' ? 'is-high' : f.confidence === '中' ? 'is-warn' : 'is-low') + '"><i></i>置信度 ' + esc(f.confidence || '—') + '</span></div><button type="button" class="icon-btn card-fb no-print" data-action="feedback" data-type="finding" data-id="' + esc(f.id || '') + '" data-label="结论 · ' + esc(f.title || '') + '" title="反馈" aria-label="反馈结论">' + icon('feedback', 16) + '</button></div>';
        h += '<h3 class="insight-title">' + esc(f.title || '') + '</h3>';
        if (f.detail) h += '<p class="insight-detail">' + richText(f.detail) + '</p>';
        if (kpis.length) h += kpiRowHtml(kpis, false);
        if (mine.length) {
          h += '<div class="finding-charts">';
          mine.forEach(function (x) { h += chartCardHtml(x); });
          h += '</div>';
        }
        if (f.implication) h += '<div class="insight-impl"><span class="note-k">意味着</span><span>' + esc(f.implication) + '</span></div>';
        if (f.conflicts) h += '<div class="finding-note is-conflict"><span class="note-k">矛盾</span><span>' + esc(f.conflicts) + '</span></div>';
        h += '</article>';
      });
      h += '</div></section>';
    }

    // 其他图表（无归属图表的兜底；当前数据为 0 张，通常不渲染）
    if (orphanCharts.length) {
      h += '<section class="section"><h2 class="section-title">其他图表</h2><div class="report-grid">';
      orphanCharts.forEach(function (x) { h += chartCardHtml(x); });
      h += '</div></section>';
    }

    // 用户原声
    var quoteIds = [];
    keyFindings.forEach(function (f) {
      arr(f.evidence).forEach(function (e) { if (e.type === 'quote' && quoteIds.indexOf(e.ref) < 0) quoteIds.push(e.ref); });
    });
    // report.quotes 可选：精选展示的原声 id（精简版报告不重复罗列所有证据原声；完整原声可在数据分析页查看）
    var pickIds = arr(r.quotes);
    var quotes = pickIds.length ? pickIds.map(function (qid) { return quoteById(s, qid); }).filter(Boolean) : quoteIds.map(function (qid) { return quoteById(s, qid); }).filter(Boolean);
    if (!quotes.length) quotes = arr(s.quotes).slice(0, 3);
    if (quotes.length) {
      h += '<section class="section"><h2 class="section-title">用户原声</h2><div class="quote-grid">';
      quotes.forEach(function (q) {
        h += '<blockquote class="card quote-card"><span class="quote-mark" aria-hidden="true">“</span><p class="quote-text">' + esc(q.text || '') + '</p><footer class="quote-foot"><span class="quote-alias">' + esc(q.alias || q.speaker || '匿名受访者') + '</span>' + (q.context ? '<span class="quote-ctx">' + esc(q.context) + '</span>' : '') + '</footer></blockquote>';
      });
      h += '</div></section>';
    }

    // 下一步建议
    var steps = arr(r.nextSteps);
    if (steps.length) {
      h += '<section class="section"><h2 class="section-title">下一步建议</h2><ol class="steps">';
      steps.forEach(function (st, i) { h += '<li class="card step-card"><span class="step-num">' + (i + 1) + '</span><span class="step-text">' + esc(st) + '</span></li>'; });
      h += '</ol></section>';
    }

    h += '<footer class="report-foot">Research Hub · ' + esc(s.id) + ' · 生成于 ' + esc(String(DATA && DATA.generatedAt || '').slice(0, 10)) + '</footer>';
    return h + '</div>';
  }

  function renderStudyRoute(id, tab) {
    var s = findStudy(id);
    if (!s) {
      for (var i = 0; i < STUDIES.length; i++) {
        if (STUDIES[i] && STUDIES[i].reportId === id) { s = FULL_STUDIES[STUDIES[i].id] || null; break; }
      }
    }
    if (!s) return notFoundPage('找不到这条研究', '它可能已被移除，或链接有误。', '#/studies', '返回研究列表');
    if (tab === 'raw') return renderStudySourcePage(s);
    if (tab === 'report') {
      if (!s.report) {
        var h = '<div class="page">' + studyTopbarHtml(s, 'report');
        h += emptyState('file', '这项研究还没有数据报告', '在研究里补充 report 内容后，会自动生成可对外分享、可打印的数据报告。', '<a class="btn-primary" href="#/studies/' + encodeURIComponent(s.id) + '">查看数据分析</a>');
        return h + '</div>';
      }
      return renderStudyReportPage(s);
    }
    return renderStudyAnalysisPage(s);
  }

  /* ---------------- 用户库 ---------------- */
  var _fieldLabels = null;
  function fieldLabels() {
    if (_fieldLabels) return _fieldLabels;
    var out = {};
    arr(UTAX.general).concat(arr(UTAX.relation)).forEach(function (f) { if (f && f.key) out[f.key] = f.label || f.key; });
    arr(UTAX.productTypes).forEach(function (pt) { arr(pt.fields).forEach(function (f) { if (f && f.key && !has(out, f.key)) out[f.key] = f.label || f.key; }); });
    _fieldLabels = out;
    return out;
  }
  function userGroups() {
    var groups = arr(UTAX.groups).slice().sort(function (a, b) { return n(a.order) - n(b.order); });
    return groups.map(function (g) {
      var fields = [];
      if (g.layer === 'relation') fields = arr(UTAX.relation).filter(function (f) { return f.group === g.key && !f.deprecated; });
      else fields = arr(UTAX.general).filter(function (f) { return f.group === g.key && !f.deprecated; });
      return { key: g.key, label: g.label || g.key, layer: g.layer || 'general', fields: fields };
    });
  }
  function userValues(u, key) {
    if (key === 'tag') return arr(u.tags).map(String);
    if (key === 'followup.willing') return u.followup && u.followup.willing ? [String(u.followup.willing)] : [];
    if (key === 'followup.status') return u.followup && u.followup.status ? [String(u.followup.status)] : [];
    if (key.indexOf('general:') === 0) {
      var v = u.profile ? u.profile[key.slice(8)] : null;
      if (Array.isArray(v)) return v.map(String);
      return v != null && v !== '' ? [String(v)] : [];
    }
    if (key.indexOf('relation:') === 0) {
      var fk = key.slice(9), res = [];
      var rel = u.relation || {};
      Object.keys(rel).forEach(function (p) {
        var rv = rel[p] ? rel[p][fk] : null;
        if (Array.isArray(rv)) res = res.concat(rv.map(String));
        else if (rv != null && rv !== '') res.push(String(rv));
      });
      return res;
    }
    // 专用层（听障 / 手机等）：dedicated:<产品类型>.<字段>，如 dedicated:accessibility.hearingLevel
    if (key.indexOf('dedicated:') === 0) {
      var path = key.slice(10).split('.');
      var cur = u.dedicated || {};
      for (var pi = 0; pi < path.length && cur != null; pi++) cur = typeof cur === 'object' ? cur[path[pi]] : null;
      if (Array.isArray(cur)) return cur.map(String);
      return cur != null && cur !== '' ? [String(cur)] : [];
    }
    return [];
  }
  function userMatches(u) {
    var f = state.u.filters;
    var keys = Object.keys(f).filter(function (k) { return f[k] && f[k].length; });
    for (var i = 0; i < keys.length; i++) {
      var vals = f[keys[i]];
      var have = userValues(u, keys[i]);
      var ok = vals.some(function (v) { return have.indexOf(v) >= 0; });
      if (!ok) return false;
    }
    var kw = String(state.u.search || '').trim().toLowerCase();
    if (kw) {
      var hay = [u.id, u.alias, u.summary, arr(u.tags).join(' '), u.profile && u.profile.occupation, u.profile && u.profile.city].join(' ').toLowerCase();
      if (hay.indexOf(kw) === -1) return false;
    }
    return true;
  }
  function chipCount(key, value) {
    return USERS.filter(function (u) { return userValues(u, key).indexOf(value) >= 0; }).length;
  }
  function chipBtn(key, value, label) {
    var count = chipCount(key, value);
    var on = (state.u.filters[key] || []).indexOf(value) >= 0;
    return '<button type="button" class="chip' + (on ? ' is-active' : '') + '" data-action="u-chip" data-key="' + esc(key) + '" data-value="' + esc(value) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(label) + '<span class="chip-count">' + count + '</span></button>';
  }
  function panelGroupHtml(key, label, chipsHtml, open, hint) {
    return '<div class="fgroup' + (open ? ' is-open' : '') + '" data-group="' + esc(key) + '">' +
      '<button type="button" class="fgroup-head" data-action="toggle-group" data-group="' + esc(key) + '" aria-expanded="' + (open ? 'true' : 'false') + '"><span>' + esc(label) + '</span><span class="fgroup-ico">' + icon('chevron', 14) + '</span></button>' +
      '<div class="fgroup-body">' + (hint ? '<div class="fgroup-hint">' + esc(hint) + '</div>' : '') + chipsHtml + '</div></div>';
  }
  /* 专用层字段（听障 / 手机等）：从用户数据自动收集，key=dedicated:<产品类型>.<字段>，与列表视图的统一维度共用 */
  var DED_LABELS = { hearingLevel: '听力等级', hearingAids: '助听设备', commMode: '沟通方式', commScenes: '沟通场景', phoneBrand: '手机品牌' };
  function dedicatedFields() {
    var seen = {}, out = [];
    USERS.forEach(function (u) {
      var ded = u.dedicated || {};
      Object.keys(ded).forEach(function (pt) {
        var d = ded[pt] || {};
        Object.keys(d).forEach(function (fk) {
          var path = pt + '.' + fk;
          if (!seen[path]) {
            seen[path] = { path: path, key: 'dedicated:' + path, label: DED_LABELS[fk] || fk, values: [] };
            out.push(seen[path]);
          }
          var vs = Array.isArray(d[fk]) ? d[fk] : (d[fk] != null && d[fk] !== '' ? [d[fk]] : []);
          vs.forEach(function (v) { v = String(v); if (seen[path].values.indexOf(v) < 0) seen[path].values.push(v); });
        });
      });
    });
    return out;
  }
  /* 列表视图的统一维度：所有用户按同一组列展示，便于逐列对比与点击筛选；只保留至少一位用户有有效值（非空且非全「未知」）的列 */
  function userDims() {
    var cands = [
      { key: 'general:ageBand', label: '年龄段' },
      { key: 'general:gender', label: '性别' },
      { key: 'general:cityTier', label: '城市等级' },
      { key: 'general:employment', label: '就业状态' },
      { key: 'general:occupation', label: '岗位职能' },
      { key: 'general:education', label: '最高学历' }
    ];
    dedicatedFields().forEach(function (f) { cands.push({ key: f.key, label: f.label }); });
    cands.push(
      { key: 'general:phoneOS', label: '手机系统' },
      { key: 'general:devices', label: '常用设备' },
      { key: 'general:techLevel', label: '数码熟练度' },
      { key: 'tag', label: '标签' },
      { key: 'followup.status', label: '回访状态' }
    );
    return cands.filter(function (d) {
      return USERS.some(function (u) { return userValues(u, d.key).some(function (v) { return v && v !== '未知'; }); });
    });
  }
  function renderUserPanel() {
    var h = '';
    userGroups().forEach(function (g) {
      var chips = '';
      g.fields.forEach(function (f) {
        if (f.type === 'text' || f.type === 'number') return;
        var key = (g.layer === 'relation' ? 'relation:' : 'general:') + f.key;
        var vals = arr(f.values).slice();
        // 补充数据里出现但词表未列出的值
        USERS.forEach(function (u) { userValues(u, key).forEach(function (v) { if (vals.indexOf(v) < 0) vals.push(v); }); });
        var inner = vals.filter(function (v) { return chipCount(key, v) > 0 || (state.u.filters[key] || []).indexOf(v) >= 0; })
          .map(function (v) { return chipBtn(key, v, v); }).join('');
        if (!inner) return;
        chips += '<div class="fsub"><div class="fsub-label">' + esc(f.label || f.key) + '</div><div class="chips">' + inner + '</div></div>';
      });
      var open = !!state.u.open[g.key];
      h += panelGroupHtml(g.key, g.label, chips || '<div class="fgroup-empty">暂无可筛选值</div>', open);
    });
    // 专用属性（听力等级 / 助听设备 / 沟通方式 / 手机品牌…）：与列表视图的统一维度对应
    var dedFields = dedicatedFields();
    if (dedFields.length) {
      var dedHtml = dedFields.map(function (f) {
        var inner = f.values.map(function (v) { return chipBtn(f.key, v, v); }).join('');
        return '<div class="fsub"><div class="fsub-label">' + esc(f.label) + '</div><div class="chips">' + inner + '</div></div>';
      }).join('');
      h += panelGroupHtml('dedicated', '听障与手机', dedHtml, state.u.open.dedicated !== false);
    }
    // 标签
    var tagVals = arr(UTAX.userTags).slice();
    USERS.forEach(function (u) { arr(u.tags).forEach(function (t) { if (tagVals.indexOf(t) < 0) tagVals.push(t); }); });
    var tagChips = tagVals.filter(function (t) { return chipCount('tag', t) > 0 || (state.u.filters.tag || []).indexOf(t) >= 0; })
      .map(function (t) { return chipBtn('tag', t, t); }).join('');
    h += panelGroupHtml('tag', '标签', tagChips || '<div class="fgroup-empty">暂无标签</div>', !!state.u.open.tag);
    // 回访
    var fu = UTAX.followup || {};
    var willVals = arr(fu.willing).slice();
    var statusVals = arr(fu.status).slice();
    USERS.forEach(function (u) {
      if (u.followup) {
        if (u.followup.willing && willVals.indexOf(u.followup.willing) < 0) willVals.push(u.followup.willing);
        if (u.followup.status && statusVals.indexOf(u.followup.status) < 0) statusVals.push(u.followup.status);
      }
    });
    var fuHtml = '';
    var willChips = willVals.filter(function (v) { return chipCount('followup.willing', v) > 0 || (state.u.filters['followup.willing'] || []).indexOf(v) >= 0; }).map(function (v) { return chipBtn('followup.willing', v, v); }).join('');
    var statusChips = statusVals.filter(function (v) { return chipCount('followup.status', v) > 0 || (state.u.filters['followup.status'] || []).indexOf(v) >= 0; }).map(function (v) { return chipBtn('followup.status', v, v); }).join('');
    if (willChips) fuHtml += '<div class="fsub"><div class="fsub-label">回访意愿</div><div class="chips">' + willChips + '</div></div>';
    if (statusChips) fuHtml += '<div class="fsub"><div class="fsub-label">回访状态</div><div class="chips">' + statusChips + '</div></div>';
    h += panelGroupHtml('followup', '回访', fuHtml || '<div class="fgroup-empty">暂无回访记录</div>', !!state.u.open.followup);
    return h;
  }
  function followupTag(u) {
    var f = u.followup || {};
    if (!f.willing && !f.status) return '<span class="tag tag-muted">回访未记录</span>';
    var text = [f.willing, f.status].filter(Boolean).join(' · ');
    var cls = f.status === '已深访' ? 'is-ok' : (f.status === '已邀约' ? 'is-accent' : (f.status === '暂不联系' ? 'tag-muted' : 'is-warn'));
    return '<span class="tag ' + cls + '">' + esc(text) + '</span>';
  }
  function userPills(u, max) {
    var p = u.profile || {};
    var vals = [];
    ['ageBand', 'gender', 'cityTier', 'occupation', 'techLevel', 'city'].forEach(function (k) {
      var v = p[k];
      if (v != null && v !== '' && vals.indexOf(String(v)) < 0) vals.push(String(v));
    });
    vals = vals.slice(0, max == null ? 4 : max);
    if (!vals.length) return '<span class="pill pill-empty">画像未收集</span>';
    return vals.map(function (v) { return '<span class="pill">' + esc(v) + '</span>'; }).join('');
  }
  /* 用户库偏好：卡片 / 列表视图与「显示名称」总开关（localStorage 持久化，复用主题偏好模式） */
  function usersView() {
    var v = 'card';
    try { var s = window.localStorage ? window.localStorage.getItem(USERS_VIEW_KEY) : null; if (s === 'list' || s === 'card') v = s; } catch (e) {}
    return v;
  }
  function usersShowNames() {
    var on = true;
    try { var s = window.localStorage ? window.localStorage.getItem(USERS_NAMES_KEY) : null; if (s === '0') on = false; } catch (e) {}
    return on;
  }
  function setUsersView(v) { try { if (window.localStorage) window.localStorage.setItem(USERS_VIEW_KEY, v); } catch (e) {} }
  function setUsersShowNames(on) { try { if (window.localStorage) window.localStorage.setItem(USERS_NAMES_KEY, on ? '1' : '0'); } catch (e) {} }
  function usersFilterCollapsed() {
    var on = false;
    try { var s = window.localStorage ? window.localStorage.getItem(USERS_FILTER_KEY) : null; if (s === '1') on = true; } catch (e) {}
    return on;
  }
  function setUsersFilterCollapsed(on) { try { if (window.localStorage) window.localStorage.setItem(USERS_FILTER_KEY, on ? '1' : '0'); } catch (e) {} }
  function userFilterCount() {
    var f = state.u.filters || {};
    return Object.keys(f).reduce(function (n, k) { return n + arr(f[k]).length; }, 0);
  }
  /* 真实姓名：默认按密码样式遮挡（••••••），点击眼睛按钮才显示；未填 realName 时回退到匿名代号 */
  function realNameHtml(u) {
    var rn = String(u.realName || '').trim();
    if (!rn) return '<span class="user-alias">' + esc(u.alias || u.id || '?') + '</span>';
    var on = !!(state.u.reveal && state.u.reveal[u.id]);
    var label = on ? '隐藏真实姓名' : '显示真实姓名';
    return '<button type="button" class="rn-toggle' + (on ? ' is-on' : '') + '" data-action="u-reveal-name" data-id="' + esc(u.id || '') + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + label + '" title="' + (on ? '点击隐藏真实姓名' : '点击显示真实姓名') + '"><span class="rn-value' + (on ? '' : ' is-masked') + '">' + (on ? esc(rn) : '••••••') + '</span><span class="rn-ico">' + icon(on ? 'eyeOff' : 'eye', 14) + '</span></button>';
  }
  /* 列表视图用户列：代号 alias（可见、非敏感）+ 遮挡值 ••••••/显示后的真实姓名，整段链接到详情；
     眼睛图标为独立显示/隐藏按钮；不展示 summary 一句话画像（2026-12-30 用户反馈，卡片视图与详情页保留）。
     可访问名称含 alias 以区分各行（REV-39/40）；关闭「显示名称」时显示「已隐藏」占位链接（REV-41）。 */
  function listNameHtml(u) {
    var alias = u.alias || u.id || '?';
    var rn = String(u.realName || '').trim();
    var href = '#/users/' + encodeURIComponent(u.id || '');
    if (!usersShowNames()) {
      return '<a class="ut-name-link ut-name-link-hidden" href="' + href + '" title="查看用户档案（已隐藏）" aria-label="查看用户档案（已隐藏）"><span class="ut-name-hidden">已隐藏</span></a>';
    }
    var aliasHtml = '<span class="user-alias">' + esc(alias) + '</span>';
    if (!rn) {
      var onlyLabel = '查看 ' + alias + ' 的用户档案';
      return '<a class="ut-name-link" href="' + href + '" title="' + esc(onlyLabel) + '" aria-label="' + esc(onlyLabel) + '">' + aliasHtml + '</a>';
    }
    var on = !!(state.u.reveal && state.u.reveal[u.id]);
    var viewLabel = '查看 ' + alias + (on ? '（' + rn + '）' : '') + ' 的用户档案';
    var label = (on ? '隐藏 ' : '显示 ') + alias + ' 的真实姓名';
    return '<a class="ut-name-link" href="' + href + '" title="' + esc(viewLabel) + '" aria-label="' + esc(viewLabel) + '">' + aliasHtml + '<span class="rn-value' + (on ? '' : ' is-masked') + '">' + (on ? esc(rn) : '••••••') + '</span></a>' +
      '<button type="button" class="rn-toggle rn-toggle-ico' + (on ? ' is-on' : '') + '" data-action="u-reveal-name" data-id="' + esc(u.id || '') + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + esc(label) + '" title="' + esc('点击' + label) + '"><span class="rn-ico">' + icon(on ? 'eyeOff' : 'eye', 14) + '</span></button>';
  }
  function userCardHtml(u, i) {
    var alias = u.alias || u.id || '?';
    var studyCount = arr(u.studies).length;
    return '<div class="user-card-wrap">' +
      '<a class="user-card" href="#/users/' + encodeURIComponent(u.id) + '">' +
      '<div class="user-card-head"><span class="avatar avatar-num" aria-hidden="true">' + (i + 1) + '</span><div class="user-ident"><div class="user-alias">' + esc(alias) + '</div></div></div>' +
      '<p class="user-summary">' + esc(u.summary || '暂无画像摘要') + '</p>' +
      '<div class="pills">' + userPills(u) + '</div>' +
      '<div class="user-card-foot"><span class="user-studies">参与研究 <b>' + studyCount + '</b> 项</span>' + followupTag(u) + '</div>' +
      '</a>' +
      '<button type="button" class="icon-btn card-fb" data-action="feedback" data-type="user" data-id="' + esc(u.id || '') + '" data-label="用户 · ' + esc(alias) + '" title="反馈" aria-label="反馈用户 ' + esc(alias) + '">' + icon('feedback', 15) + '</button>' +
      '</div>';
  }
  /* 列表视图 = 统一维度对比表：每行一位用户、每列一个维度（所有用户同一组列），单元格可点击按该取值筛选 */
  function userTableCellHtml(u, i, d) {
    var vals = userValues(u, d.key);
    if (!vals.length) return '<td><span class="uc-empty">未收集</span></td>';
    var on = state.u.filters[d.key] || [];
    return '<td><div class="uc-vals">' + vals.map(function (v) {
      var act = on.indexOf(v) >= 0;
      var unk = v === '未知';
      return '<button type="button" class="uc-val' + (unk ? ' is-unknown' : '') + (act ? ' is-active' : '') + '" data-action="u-cell" data-key="' + esc(d.key) + '" data-value="' + esc(v) + '" aria-pressed="' + (act ? 'true' : 'false') + '" title="按「' + esc(d.label) + '：' + esc(v) + '」筛选">' + esc(v) + '</button>';
    }).join('') + '</div></td>';
  }
  function userTableHtml(list) {
    var dims = userDims();
    var h = '<div class="user-table-scroll"><table class="user-table"><thead><tr>';
    h += '<th class="ut-col-user" scope="col">用户</th>';
    dims.forEach(function (d) { h += '<th scope="col">' + esc(d.label) + '</th>'; });
    h += '<th scope="col">参与研究</th><th class="ut-col-fb" scope="col" aria-label="反馈"></th></tr></thead><tbody>';
    list.forEach(function (u, i) {
      var alias = u.alias || u.id || '?';
      var studyCount = arr(u.studies).length;
      h += '<tr class="user-row" data-user="' + esc(u.id || '') + '">';
      h += '<th class="ut-col-user" scope="row"><div class="ut-user"><span class="ut-user-main"><span class="ut-realname">' + listNameHtml(u) + '</span></span></div></th>';
      dims.forEach(function (d) { h += userTableCellHtml(u, i, d); });
      h += '<td><span class="ut-studies" title="参与研究 ' + studyCount + ' 项">' + studyCount + ' 项</span></td>';
      h += '<td class="ut-col-fb"><button type="button" class="icon-btn" data-action="feedback" data-type="user" data-id="' + esc(u.id || '') + '" data-label="用户 · ' + esc(alias) + '" title="反馈" aria-label="反馈用户 ' + esc(alias) + '">' + icon('feedback', 15) + '</button></td>';
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<p class="user-table-hint">同一列 = 同一维度，可直接横向对比；点击任意取值按该维度筛选（再点取消）。当前 ' + list.length + ' 位用户 × ' + dims.length + ' 个维度。</p>';
    return h;
  }
  function renderUserGrid() {
    var grid = document.getElementById('user-grid');
    var count = document.getElementById('user-count');
    if (!grid) return;
    var list = USERS.filter(userMatches);
    if (count) count.innerHTML = '显示 <b>' + list.length + '</b> / ' + USERS.length + ' 位用户';
    if (!USERS.length) {
      grid.innerHTML = emptyState('users', '还没有用户记录', '完成访谈或问卷后，用户档案会出现在这里。');
      return;
    }
    if (!list.length) {
      grid.innerHTML = emptyState('users', '没有符合条件的用户', '试试减少筛选条件，或清空筛选。', '<button type="button" class="btn-primary" data-action="clear-u-filters">清空筛选</button>');
      return;
    }
    var listView = usersView() === 'list';
    grid.classList.toggle('is-list', listView);
    grid.classList.toggle('no-names', !usersShowNames());
    grid.innerHTML = listView ? userTableHtml(list) : list.map(userCardHtml).join('');
  }
  function renderUsersPage() {
    var h = '<div class="page">';
    h += '<h1 class="sr-only">用户库</h1>';
    if (!USERS.length) {
      h += emptyState('users', '还没有用户记录', '完成访谈或问卷后，用户档案会出现在这里。');
      return h + '</div>';
    }
    var collapsed = usersFilterCollapsed();
    state.u.collapsed = collapsed;
    var fCount = userFilterCount();
    var fBadge = fCount ? '<span class="u-filter-count" title="已选 ' + fCount + ' 个筛选条件">' + fCount + '</span>' : '';
    h += '<div class="users-layout' + (collapsed ? ' is-collapsed' : '') + '">';
    h += '<aside class="filter-panel" aria-label="用户筛选"><div class="filter-head"><span>筛选' + fBadge + '</span><span class="filter-head-actions"><button type="button" class="link-btn" data-action="clear-u-filters">清空</button><button type="button" class="link-btn" data-action="u-filter-toggle" aria-expanded="' + (collapsed ? 'false' : 'true') + '" aria-controls="user-panel">收起</button></span></div><div id="user-panel">' + renderUserPanel() + '</div></aside>';
    var uView = usersView();
    var uNames = usersShowNames();
    h += '<section class="users-main"><div class="users-meta"><span id="user-count" class="users-count"></span><div class="users-tools"><button type="button" class="btn-ghost filter-toggle-btn" data-action="u-filter-toggle" aria-expanded="' + (collapsed ? 'false' : 'true') + '" aria-controls="user-panel" title="显示 / 收起左侧筛选面板">' + icon('layers', 14) + '<span class="u-ft-label">' + (collapsed ? '筛选' : '收起筛选') + '</span>' + fBadge + '</button><div class="seg seg-sm" role="group" aria-label="用户视图"><button type="button" class="seg-btn' + (uView === 'card' ? ' is-active' : '') + '" aria-pressed="' + (uView === 'card') + '" data-action="u-view" data-view="card">卡片</button><button type="button" class="seg-btn' + (uView === 'list' ? ' is-active' : '') + '" aria-pressed="' + (uView === 'list') + '" data-action="u-view" data-view="list">列表</button></div><label class="name-switch" title="关闭后隐藏用户名称（代号）"><input type="checkbox" role="switch" id="u-names" data-action="u-names"' + (uNames ? ' checked' : '') + '><span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span><span class="switch-label">显示名称</span></label><label class="search search-sm"><span class="search-ico">' + icon('search', 14) + '</span><input id="u-search" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="搜索名称、摘要或标签" value="' + esc(state.u.search) + '" aria-label="搜索用户"></label></div></div><div class="user-grid" id="user-grid"></div></section>';
    h += '</div>';
    return h + '</div>';
  }

  function valHtml(v) {
    if (Array.isArray(v)) {
      if (!v.length) return '<span class="uncollected">未收集</span>';
      return esc(v.join('、'));
    }
    if (v == null || v === '') return '<span class="uncollected">未收集</span>';
    return esc(String(v));
  }
  function kvRow(label, val) {
    return '<div class="kv-row"><dt>' + esc(label) + '</dt><dd>' + valHtml(val) + '</dd></div>';
  }
  function renderUserPage(id) {
    var u = findUser(id);
    if (!u) return notFoundPage('找不到这位用户', '用户档案可能已被移除，或链接有误。', '#/users', '返回用户库');
    var alias = u.alias || u.id || '?';
    var initial = String(alias).trim().charAt(0).toUpperCase() || '?';
    var h = '<div class="page">';
    h += '<nav class="crumbs" aria-label="面包屑"><a href="#/users">用户库</a><span class="crumb-sep">/</span><span class="mono">' + esc(u.id || '') + '</span></nav>';
    var heroName = u.realName ? realNameHtml(u) : esc(alias);
    var heroId = (u.realName ? esc(alias) + ' · ' : '') + esc(u.id || '');
    h += '<div class="user-hero"><span class="avatar avatar-lg" aria-hidden="true">' + esc(initial) + '</span><div class="user-hero-main"><div class="user-hero-top"><h1>' + heroName + '</h1><span class="mono user-id">' + heroId + '</span></div><p class="user-hero-summary">' + esc(u.summary || '暂无画像摘要') + '</p><div class="pills">' + userPills(u) + '</div></div><button type="button" class="btn-ghost" data-action="feedback" data-type="user" data-id="' + esc(u.id || '') + '" data-label="用户 · ' + esc(alias) + '">' + icon('feedback', 15) + ' 反馈</button></div>';

    // 通用层
    var groups = userGroups().filter(function (g) { return g.layer !== 'relation'; });
    var fields = fieldLabels();
    groups.forEach(function (g) {
      if (!g.fields.length) return;
      var rows = g.fields.map(function (f) { return kvRow(f.label || f.key, u.profile ? u.profile[f.key] : null); }).join('');
      h += '<section class="section"><h2 class="section-title">' + esc(g.label) + '</h2><div class="card"><dl class="kv-list">' + rows + '</dl></div></section>';
    });

    // 关系层
    var rel = u.relation || {};
    var relKeys = Object.keys(rel);
    h += '<section class="section"><h2 class="section-title">与产品的关系</h2>';
    if (!relKeys.length) {
      h += '<div class="card"><div class="chart-empty">未收集</div></div>';
    } else {
      relKeys.forEach(function (prod) {
        var r = rel[prod] || {};
        var defs = arr(UTAX.relation).filter(function (f) { return !f.deprecated; });
        var keys = defs.map(function (f) { return f.key; });
        Object.keys(r).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
        var rows = keys.map(function (k) { var lab = fields[k] || k; return kvRow(lab, r[k]); }).join('');
        h += '<div class="card rel-card"><div class="rel-title">' + esc(prod) + '</div><dl class="kv-list">' + rows + '</dl></div>';
      });
    }
    h += '</section>';

    // 专用层
    var ded = u.dedicated || {};
    var dedKeys = Object.keys(ded);
    if (dedKeys.length) {
      h += '<section class="section"><h2 class="section-title">专用属性</h2>';
      dedKeys.forEach(function (ptKey) {
        var pt = arr(UTAX.productTypes).filter(function (x) { return x.key === ptKey; })[0];
        var d = ded[ptKey] || {};
        var defs = pt ? arr(pt.fields) : [];
        var keys = defs.map(function (f) { return f.key; });
        Object.keys(d).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
        if (!keys.length) return;
        var rows = keys.map(function (k) { var lab = fields[k] || k; return kvRow(lab, d[k]); }).join('');
        h += '<div class="card rel-card"><div class="rel-title">' + esc(pt ? pt.label : ptKey) + '</div><dl class="kv-list">' + rows + '</dl></div>';
      });
      h += '</section>';
    }

    // 参与研究
    var studies = arr(u.studies);
    h += '<section class="section"><h2 class="section-title">参与研究<span class="section-count">' + studies.length + ' 项</span></h2>';
    if (!studies.length) {
      h += '<div class="card"><div class="chart-empty">尚未关联研究</div></div>';
    } else {
      h += '<div class="card link-list">';
      studies.forEach(function (sid) {
        var s = findStudy(sid);
        h += '<a class="link-row" href="#/studies/' + encodeURIComponent(sid) + '"><span class="link-row-main"><span class="link-row-title">' + esc(s ? (s.title || sid) : sid) + '</span><span class="link-row-sub">' + (s ? esc([stageLabel(s.stage), methodLabels(s)].filter(Boolean).join(' · ')) : '未找到研究详情') + '</span></span>' + icon('arrow', 15) + '</a>';
      });
      h += '</div>';
    }
    h += '</section>';

    // 原声（只聚合该用户参与的研究；路由已按需加载这些研究）
    var quotes = [];
    arr(u.studies).forEach(function (sid) {
      var s = FULL_STUDIES[sid];
      if (!s) return;
      arr(s.quotes).forEach(function (q) {
        if (arr(u.quoteIds).indexOf(q.id) >= 0 || q.userId === u.id) quotes.push({ q: q, s: s });
      });
    });
    h += '<section class="section"><h2 class="section-title">原声<span class="section-count">' + quotes.length + ' 条</span></h2>';
    if (!quotes.length) {
      h += '<div class="card"><div class="chart-empty">暂无原声记录</div></div>';
    } else {
      h += '<div class="quote-grid">';
      quotes.forEach(function (x) {
        h += '<a class="card quote-card quote-link" href="#/studies/' + encodeURIComponent(x.s.id) + '"><span class="quote-mark" aria-hidden="true">“</span><p class="quote-text">' + esc(x.q.text || '') + '</p><footer class="quote-foot"><span class="quote-alias">' + esc(x.s.title || x.s.id) + (x.q.context ? ' · ' + esc(x.q.context) : '') + '</span><span class="quote-ctx">查看研究 ' + icon('arrow', 12) + '</span></footer></a>';
      });
      h += '</div>';
    }
    h += '</section>';

    // 回访
    var fu = u.followup || {};
    h += '<section class="section"><h2 class="section-title">回访</h2><div class="card"><dl class="kv-list">' + kvRow('回访意愿', fu.willing) + kvRow('回访状态', fu.status) + '</dl></div></section>';

    // 标签
    if (arr(u.tags).length) {
      h += '<section class="section"><h2 class="section-title">标签</h2><div class="pills">' + arr(u.tags).map(function (t) { return '<span class="tag tag-kind">' + esc(t) + '</span>'; }).join('') + '</div></section>';
    }
    h += '<footer class="report-foot">' + esc(u.id || '') + ' · 建档 ' + esc(fmtDate(u.createdAt)) + (u.updatedAt && u.updatedAt !== u.createdAt ? ' · 更新 ' + esc(fmtDate(u.updatedAt)) : '') + '</footer>';
    return h + '</div>';
  }
  function methodLabels(s) { return arr(s.methods).map(methodLabel).filter(Boolean).join(' · '); }

  /* ---------------- 路由与事件 ---------------- */
  function parseRoute() {
    var h = String(window.location ? window.location.hash || '' : '').replace(/^#/, '');
    if (!h || h === '/') return { name: 'questions' };
    var parts = h.split('/').filter(Boolean).map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
    var p0 = parts[0];
    if (p0 === 'questions') return { name: 'questions' };
    if (p0 === 'studies') {
      if (!parts[1]) return { name: 'studies' };
      return { name: 'study', id: parts[1], tab: parts[2] === 'raw' ? 'raw' : (parts[2] === 'report' ? 'report' : 'analysis') };
    }
    if (p0 === 'reports') {
      // 兼容旧链接：报告已并入研究模块
      if (!parts[1]) return { name: 'studies' };
      return { name: 'study', id: parts[1], tab: 'report' };
    }
    if (p0 === 'users') return parts[1] ? { name: 'user', id: parts[1] } : { name: 'users' };
    return { name: 'notfound' };
  }
  /* 异步路由：先展示加载态，分片就绪后渲染；routeToken 防止快速切换时旧请求覆盖新页面 */
  var routeToken = 0;
  function renderStudyRouteAsync(id, tab) {
    var main = document.getElementById('main');
    if (!main) return;
    var token = ++routeToken;
    var idx = STUDY_INDEX[id];
    if (!idx) {
      for (var i = 0; i < STUDIES.length; i++) {
        if (STUDIES[i] && STUDIES[i].reportId === id) { idx = STUDIES[i]; break; }
      }
    }
    if (!idx) {
      main.innerHTML = notFoundPage('找不到这条研究', '它可能已被移除，或链接有误。', '#/studies', '返回研究列表');
      return;
    }
    var sid = idx.id;
    main.innerHTML = loadingPage();
    ensureStudy(sid).then(function (s) {
      if (token !== routeToken) return;
      if (!s) {
        main.innerHTML = notFoundPage('找不到这条研究', '它可能已被移除，或链接有误。', '#/studies', '返回研究列表');
        return;
      }
      if (tab === 'raw' && idx.hasSource) {
        return ensureSource(sid).then(function () {
          if (token === routeToken) {
            main.innerHTML = renderStudyRoute(sid, tab);
            document.title = (s.title || sid) + ' · ' + (tab === 'raw' ? '源数据' : '数据分析') + ' · Research Hub';
          }
        });
      }
      main.innerHTML = renderStudyRoute(sid, tab);
      document.title = (s.title || sid) + ' · ' + (tab === 'raw' ? '源数据' : tab === 'report' ? '数据报告' : '数据分析') + ' · Research Hub';
    }).catch(function (e) {
      if (token === routeToken) main.innerHTML = loadErrorPage(e);
    });
  }
  function renderUserRouteAsync(id) {
    var main = document.getElementById('main');
    if (!main) return;
    var u = findUser(id);
    if (!u) {
      main.innerHTML = notFoundPage('找不到这位用户', '用户档案可能已被移除，或链接有误。', '#/users', '返回用户库');
      return;
    }
    var pending = arr(u.studies).filter(function (sid) { return STUDY_INDEX[sid] && !FULL_STUDIES[sid]; });
    var uTitle = (u.alias || u.id || id) + ' · 用户详情 · Research Hub';
    if (!pending.length) { main.innerHTML = renderUserPage(id); document.title = uTitle; return; }
    var token = ++routeToken;
    main.innerHTML = loadingPage();
    Promise.all(pending.map(ensureStudy)).then(function () {
      if (token === routeToken) { main.innerHTML = renderUserPage(id); document.title = uTitle; }
    }).catch(function (e) {
      if (token === routeToken) main.innerHTML = loadErrorPage(e);
    });
  }

  function renderRoute() {
    var main = document.getElementById('main');
    if (!main) return;
    if (!DATA) {
      main.innerHTML = '<div class="page">' + emptyState('inbox', '缺少数据文件', '请先运行 python tools/build.py 生成 site/data.js。') + '</div>';
      return;
    }
    routeToken += 1; // 任何同步路由切换都让此前未完成的异步加载失效
    var r = parseRoute();
    state.route = r;
    var routeKey = r.name === 'study' ? 'study' : r.name;
    document.body.setAttribute('data-route', routeKey);
    var studyTitle = r.tab === 'raw' ? '研究 · 源数据' : (r.tab === 'report' ? '数据报告' : '研究 · 数据分析');
    var titles = { questions: '题库', studies: '研究', study: studyTitle, users: '用户库', user: '用户详情', notfound: '未找到' };
    document.title = (titles[r.name] || 'Research Hub') + ' · Research Hub';
    try {
      var navLinks = document.querySelectorAll ? document.querySelectorAll('.nav a[data-route]') : [];
      for (var ni = 0; ni < navLinks.length; ni++) {
        var nr = navLinks[ni].getAttribute('data-route');
        var navOn = nr === routeKey || (nr === 'studies' && routeKey === 'study');
        if (navOn) navLinks[ni].setAttribute('aria-current', 'page'); else if (navLinks[ni].removeAttribute) navLinks[ni].removeAttribute('aria-current');
      }
    } catch (e) {}
    if (r.name === 'questions') {
      main.innerHTML = renderQuestionsPage();
      renderQuestionList();
      updateSelBar();
    } else if (r.name === 'studies') {
      main.innerHTML = renderStudiesPage();
    } else if (r.name === 'study') {
      renderStudyRouteAsync(r.id, r.tab);
    } else if (r.name === 'users') {
      main.innerHTML = renderUsersPage();
      renderUserGrid();
    } else if (r.name === 'user') {
      renderUserRouteAsync(r.id);
    } else {
      main.innerHTML = notFoundPage('页面不存在', '这个地址没有对应的内容，可能链接有误。', '#/questions', '返回题库');
    }
    if (window.scrollTo) { try { window.scrollTo(0, 0); } catch (e) {} }
    // 路由切换后把键盘焦点移到主内容区（HIG：导航后焦点跟随页面），读屏可立即朗读新页面；
    // 同一路由内的重渲染（切换视图 / 开关）不抢焦点
    var sig = r.name + '|' + (r.id || '') + '|' + (r.tab || '');
    try {
      if (lastRouteSig && sig !== lastRouteSig && main.focus) main.focus({ preventScroll: true });
    } catch (e) {}
    lastRouteSig = sig;
  }
  var lastRouteSig = '';

  function prefersReducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function focusAfterRender(sel) {
    try {
      var n = document.querySelector ? document.querySelector(sel) : null;
      if (n && n.focus) {
        n.focus({ preventScroll: true });
        if (document.activeElement === n) return n;
      }
    } catch (e) {}
    return null;
  }
  function focusByAttrs(sel, attrs) {
    try {
      var list = document.querySelectorAll ? document.querySelectorAll(sel) : [];
      for (var i = 0; i < list.length; i++) {
        var ok = true;
        for (var k in attrs) { if (String(list[i].getAttribute(k)) !== String(attrs[k])) { ok = false; break; } }
        if (ok) {
          if (list[i].focus) { try { list[i].focus({ preventScroll: true }); } catch (e1) {} }
          return list[i];
        }
      }
    } catch (e) {}
    return null;
  }
  function renderRouteKeepScroll() {
    var y = (window.scrollY || window.pageYOffset) || 0;
    renderRoute();
    if (window.scrollTo) { try { window.scrollTo(0, y); } catch (e) {} }
  }
  function focusFirst(sels) {
    for (var i = 0; i < sels.length; i++) {
      try {
        var n = document.querySelector ? document.querySelector(sels[i]) : null;
        if (n && n.focus) { n.focus({ preventScroll: true }); return n; }
      } catch (e) {}
    }
    return null;
  }

  function rerenderQuestions() {
    var main = document.getElementById('main');
    if (!main) return;
    main.innerHTML = renderQuestionsPage();
    renderQuestionList();
    updateSelBar();
  }

  function rerenderAnalysis(s) {
    var main = document.getElementById('main');
    if (!main) return;
    var y = window.scrollY || window.pageYOffset || 0;
    main.innerHTML = renderStudyAnalysisPage(s);
    if (window.scrollTo) { try { window.scrollTo(0, y); } catch (e) {} }
  }
  function onAnalysisRoute(sid) {
    var r = state.route;
    return !!(r && r.name === 'study' && r.id === sid && r.tab === 'analysis');
  }

  function rerenderStudies() {
    var main = document.getElementById('main');
    if (!main) return;
    var y = window.scrollY || window.pageYOffset || 0;
    main.innerHTML = renderStudiesPage();
    if (window.scrollTo) { try { window.scrollTo(0, y); } catch (e) {} }
  }

  function planGroupByIdx(idx) {
    return planGroups(state.q.stage, state.q.module)[idx] || null;
  }
  function groupItemsOf(g) {
    return g.ids.map(function (id) { return Q_BY_ID[id]; }).filter(Boolean);
  }
  function onAction(action, el, ev) {
    if (action === 'q-stage') {
      state.q.stage = el.getAttribute('data-stage') || 'all';
      selectCurrentPlan();
      rerenderQuestions();
      focusAfterRender('.seg-btn[data-action="q-stage"][data-stage="' + state.q.stage + '"]');
    } else if (action === 'q-module') {
      var m = el.getAttribute('data-module') || 'survey';
      if (state.q.module !== m) {
        state.q.module = m;
        selectCurrentPlan();
        rerenderQuestions();
        focusAfterRender('.seg-btn[data-action="q-module"][data-module="' + m + '"]');
      }
    } else if (action === 's-stage') {
      state.s.stage = el.getAttribute('data-stage') || 'all';
      rerenderStudies();
      focusAfterRender('.seg-btn[data-action="s-stage"][data-stage="' + state.s.stage + '"]');
    } else if (action === 'clear-q-filters') {
      state.q = { stage: 'all', module: state.q.module, search: '' };
      state.selected = {};
      rerenderQuestions();
      focusAfterRender('#q-search');
    } else if (action === 'clear-q-search') {
      state.q.search = '';
      rerenderQuestions();
      focusAfterRender('#q-search');
    } else if (action === 'copy-q') {
      var qid = el.getAttribute('data-id');
      var q = Q_BY_ID[qid];
      if (q) copyText(questionPlain(q, 0), '已复制题目 ' + q.id);
    } else if (action === 'copy-stage') {
      var sk = el.getAttribute('data-stage');
      var items = methodQuestions(state.q.module).filter(function (x) { return x.stage === sk; });
      if (items.length) copyText(groupPlain(stageLabel(sk), MODULE_META[state.q.module].label, items), '已复制「' + stageLabel(sk) + '」' + items.length + ' 题');
    } else if (action === 'export-stage-md') {
      var sk2 = el.getAttribute('data-stage');
      var items2 = methodQuestions(state.q.module).filter(function (x) { return x.stage === sk2; });
      if (items2.length) {
        download('research-hub-题库-' + stageLabel(sk2) + '.md', groupMarkdown(stageLabel(sk2), MODULE_META[state.q.module].label, items2), 'text/markdown');
        toast('已导出「' + stageLabel(sk2) + '」Markdown');
      }
    } else if (action === 'copy-plan') {
      var pMeta = currentPlanMeta();
      var pGroups = planExportGroups();
      if (!pGroups.length) { toast('当前阶段没有可用题目'); return; }
      copyText(exportPlain(pMeta, pGroups), '已复制「' + pMeta.title + '」');
    } else if (action === 'export-plan-md') {
      var pMeta2 = currentPlanMeta();
      var pGroups2 = planExportGroups();
      if (!pGroups2.length) { toast('当前阶段没有可用题目'); return; }
      download('research-hub-' + pMeta2.title + '.md', exportMarkdown(pMeta2, pGroups2), 'text/markdown');
      toast('已导出方案 Markdown');
    } else if (action === 'export-plan-doc') {
      var pMeta3 = currentPlanMeta();
      var pGroups3 = planExportGroups();
      if (!pGroups3.length) { toast('当前阶段没有可用题目'); return; }
      var count3 = pGroups3.reduce(function (a, g) { return a + g.items.length; }, 0);
      var title3 = pMeta3.title + '（' + count3 + ' 题）';
      var r3 = planRationale(pMeta3);
      var design3 = r3 ? '<p><b>' + esc('设计思路（' + MODULE_META[pMeta3.mode].label + '）：') + '</b>' + esc(r3.logic) + '</p><p>' + esc('流程：' + rationaleFlowText(r3)) + '</p>' + (r3.output ? '<p>' + esc('产出：' + r3.output) + '</p>' : '') : '';
      var body3 = '<h1>' + esc(pMeta3.title) + '</h1>' + (pMeta3.goal ? '<p>' + esc('研究目的：' + pMeta3.goal) + '</p>' : '') + design3 + questionDocBody(pGroups3);
      download('research-hub-' + pMeta3.title + '.doc', docHtml(title3, body3), 'application/msword');
      toast('已导出方案 Word（' + count3 + ' 题）');
    } else if (action === 'copy-plan-group') {
      var gIdx = Number(el.getAttribute('data-group'));
      var grp0 = planGroupByIdx(gIdx);
      if (grp0) {
        var gItems = groupItemsOf(grp0);
        if (gItems.length) copyText(groupPlain(grp0.label, grp0.kind === 'common' ? '通用题' : stageLabel(state.q.stage), gItems), '已复制「' + grp0.label + '」' + gItems.length + ' 题');
      }
    } else if (action === 'copy-selected') {
      var selGroups = selectedExportGroups();
      var selCount = selGroups.reduce(function (a, g) { return a + g.items.length; }, 0);
      if (!selCount) { toast('请先勾选题目'); return; }
      copyText(exportPlain(selectedMeta(), selGroups), '已复制 ' + selCount + ' 题');
    } else if (action === 'export-selected-md') {
      var selGroups2 = selectedExportGroups();
      var selCount2 = selGroups2.reduce(function (a, g) { return a + g.items.length; }, 0);
      if (!selCount2) { toast('请先勾选题目'); return; }
      download('research-hub-已选题目.md', exportMarkdown(selectedMeta(), selGroups2), 'text/markdown');
      toast('已导出 Markdown（' + selCount2 + ' 题）');
    } else if (action === 'export-selected-doc') {
      var selGroups3 = selectedExportGroups();
      var selCount3 = selGroups3.reduce(function (a, g) { return a + g.items.length; }, 0);
      if (!selCount3) { toast('请先勾选题目'); return; }
      var title4 = 'Research Hub 已选题目（' + selCount3 + ' 题）';
      var body4 = '<h1>' + esc(title4) + '</h1>' + questionDocBody(selGroups3);
      download('research-hub-已选题目.doc', docHtml(title4, body4), 'application/msword');
      toast('已导出 Word（' + selCount3 + ' 题）');
    } else if (action === 'clear-selection') {
      state.selected = {};
      rerenderQuestions();
      focusFirst(['#q-list .q-check input', '#main']);
    } else if (action === 'feedback') {
      openFeedback(el.getAttribute('data-type'), el.getAttribute('data-id'), el.getAttribute('data-label'));
    } else if (action === 'close-modal') {
      closeFeedback();
    } else if (action === 'fb-rate') {
      fbDraft.rating = el.getAttribute('data-rating') || '';
      var ta = document.getElementById('fb-text');
      if (ta) fbDraft.text = ta.value || '';
      renderFeedbackBody();
      focusAfterRender('#modal .fb-rate[data-rating="' + esc(fbDraft.rating || '') + '"]');
    } else if (action === 'fb-submit') {
      submitFeedback();
    } else if (action === 'fb-delete') {
      var id = el.getAttribute('data-id');
      feedback = feedback.filter(function (f) { return f.id !== id; });
      persistFeedback();
      updateFeedbackCount();
      renderFeedbackBody();
      focusFirst(['#modal .fb-del', '#modal-title']);
      toast('已删除');
    } else if (action === 'export-feedback') {
      exportFeedback();
    } else if (action === 'print') {
      if (window.print) window.print();
    } else if (action === 'src-group') {
      state.src.group = el.getAttribute('data-group') || 'basic';
      state.src.page = 1;
      state.src.open = null;
      var s1 = findStudy(state.src.studyId);
      syncSourceGroupButtons();
      if (s1) renderSourceTable(s1);
      focusByAttrs('.src-group-btn', { 'data-group': state.src.group });
    } else if (action === 'src-page') {
      var s2 = findStudy(state.src.studyId);
      if (s2) {
        var oldPage = state.src.page;
        state.src.page = Number(el.getAttribute('data-page')) || 1;
        var pageDir = state.src.page >= oldPage ? 1 : -1;
        state.src.open = null;
        renderSourceTable(s2);
        var wrapEl = document.getElementById('src-table-wrap');
        if (wrapEl && wrapEl.scrollIntoView) { try { wrapEl.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); } catch (e1) {} }
        if (!focusAfterRender('[data-action="src-page"][data-page="' + (state.src.page + pageDir) + '"]')) {
          focusFirst(['.src-pager-btns button[data-action="src-page"]:not([disabled])', '.src-pager-btns', '#src-table-wrap', '#main']);
        }
      }
    } else if (action === 'src-toggle') {
      var s3 = findStudy(state.src.studyId);
      if (s3) {
        var rid = el.getAttribute('data-id');
        state.src.open = state.src.open === rid ? null : rid;
        renderSourceTable(s3);
        if (!focusByAttrs('tr.src-row', { 'data-id': rid })) focusFirst(['#src-table-wrap', '#main']);
      }
    } else if (action === 'src-goto') {
      var s4 = findStudy(state.src.studyId);
      var src4 = sourceFor(s4);
      if (s4 && src4) {
        var gid = el.getAttribute('data-id');
        var list4 = arr(src4.rows);
        var row4 = list4.filter(function (r) { return String(r.id) === String(gid); })[0];
        var fq4 = row4 && arr(row4.flags)[0] ? row4.flags[0].qid : '';
        var col4 = arr(src4.columns).filter(function (c) { return c.id === fq4; })[0];
        state.src.group = (col4 && col4.group) || state.src.group;
        state.src.search = '';
        state.src.open = gid;
        state.src.page = Math.max(1, Math.floor(list4.indexOf(row4) / SRC_PAGE_SIZE) + 1);
        var srcInput = document.getElementById('src-search');
        if (srcInput) srcInput.value = '';
        syncSourceGroupButtons();
        renderSourceTable(s4);
        var wrap4 = document.getElementById('src-table-wrap');
        if (wrap4 && wrap4.scrollIntoView) { try { wrap4.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); } catch (e2) {} }
        if (!focusByAttrs('tr.src-row', { 'data-id': gid })) focusFirst(['#src-table-wrap', '#main']);
      }
    } else if (action === 'export-source-csv') {
      var s5 = findStudy(state.src.studyId);
      if (s5) exportSourceCsv(s5);
    } else if (action === 'sample-filter') {
      var sf = findStudy(state.analysis.studyId);
      var fq = el.getAttribute('data-qid'), fo = el.getAttribute('data-opt');
      if (sf && fq && fo != null) {
        var fl = state.analysis.filters, hit = -1;
        fl.forEach(function (f, i) { if (f.qid === fq) hit = i; });
        if (hit >= 0 && fl[hit].opt === fo) fl.splice(hit, 1);
        else if (hit >= 0) fl[hit].opt = fo;
        else fl.push({ qid: fq, opt: fo });
        var sidx = STUDY_INDEX[sf.id];
        var restoreSampleFocus = function () {
          if (focusByAttrs('.bar-row[data-action="sample-filter"]', { 'data-qid': fq, 'data-opt': fo })) return;
          if (focusByAttrs('.sample-chip[data-action="sample-filter"]', { 'data-qid': fq, 'data-opt': fo })) return;
          focusFirst(['.sample-bar .sample-clear', '.bar-row[data-action="sample-filter"]', '#main']);
        };
        if (sidx && sidx.hasSource && !SOURCE_DATA[sf.id]) {
          // 首次筛选：先按需加载源数据，再按子样本重算
          ensureSource(sf.id).then(function () {
            if (onAnalysisRoute(sf.id)) { rerenderAnalysis(sf); restoreSampleFocus(); }
          }).catch(function (e) {
            if (!onAnalysisRoute(sf.id)) return;
            var m = document.getElementById('main');
            if (m) m.innerHTML = loadErrorPage(e);
          });
        } else {
          rerenderAnalysis(sf);
          restoreSampleFocus();
        }
      }
    } else if (action === 'sample-clear') {
      var sf2 = findStudy(state.analysis.studyId);
      if (sf2) { state.analysis.filters = []; rerenderAnalysis(sf2); focusFirst(['.bar-row[data-action="sample-filter"]', '#main']); }
    } else if (action === 'u-view') {
      var uv = el.getAttribute('data-view');
      if (uv === 'card' || uv === 'list') { setUsersView(uv); renderRouteKeepScroll(); focusAfterRender('.seg-btn[data-action="u-view"][data-view="' + uv + '"]'); }
    } else if (action === 'u-chip') {
      var key = el.getAttribute('data-key');
      var val = el.getAttribute('data-value');
      var arrv = state.u.filters[key] || [];
      var idx = arrv.indexOf(val);
      if (idx >= 0) arrv.splice(idx, 1); else arrv.push(val);
      if (arrv.length) state.u.filters[key] = arrv; else delete state.u.filters[key];
      el.classList.toggle('is-active', idx < 0);
      el.setAttribute('aria-pressed', idx < 0 ? 'true' : 'false');
      renderUserGrid();
    } else if (action === 'u-cell') {
      // 列表视图对比表：点击单元格按该取值筛选 / 取消（同步刷新左侧筛选面板的选中态）
      var ckey = el.getAttribute('data-key');
      var cval = el.getAttribute('data-value');
      var cv = state.u.filters[ckey] || [];
      var cidx = cv.indexOf(cval);
      if (cidx >= 0) cv.splice(cidx, 1); else cv.push(cval);
      if (cv.length) state.u.filters[ckey] = cv; else delete state.u.filters[ckey];
      renderUserGrid();
      var pnl = document.getElementById('user-panel');
      if (pnl) pnl.innerHTML = renderUserPanel();
      if (!focusByAttrs('.uc-val', { 'data-key': ckey, 'data-value': cval })) focusFirst(['.uc-val', '#user-grid']);
    } else if (action === 'u-reveal-name') {
      var rnId = el.getAttribute('data-id');
      if (rnId) {
        if (!state.u.reveal) state.u.reveal = {};
        state.u.reveal[rnId] = !state.u.reveal[rnId];
        if (state.route && state.route.name === 'user') {
          var umain = document.getElementById('main');
          if (umain) umain.innerHTML = renderUserPage(state.route.id);
        } else {
          renderUserGrid();
        }
        focusByAttrs('.rn-toggle', { 'data-id': rnId });
      }
    } else if (action === 'u-filter-toggle') {
      var lay = document.querySelector ? document.querySelector('.users-layout') : null;
      if (lay) {
        var willCollapse = !lay.classList.contains('is-collapsed');
        lay.classList.toggle('is-collapsed', willCollapse);
        state.u.collapsed = willCollapse;
        setUsersFilterCollapsed(willCollapse);
        var ftgs = document.querySelectorAll ? document.querySelectorAll('[data-action="u-filter-toggle"]') : [];
        for (var fti = 0; fti < ftgs.length; fti++) {
          var ft = ftgs[fti];
          ft.setAttribute('aria-expanded', willCollapse ? 'false' : 'true');
          var fl = ft.querySelector ? ft.querySelector('.u-ft-label') : null;
          if (fl) fl.textContent = willCollapse ? '筛选' : '收起筛选';
        }
      }
    } else if (action === 'clear-u-filters') {
      state.u.filters = {};
      state.u.search = '';
      renderRouteKeepScroll();
      if (!focusAfterRender('[data-action="clear-u-filters"]')) focusFirst(['.uc-val', '#main']);
    } else if (action === 'jump-group') {
      // 分析页目录：滚动到对应分组（预留顶部导航 + 吸顶目录高度）
      var tgtKey = el.getAttribute('data-target');
      var rootEl = (el.closest && el.closest('.page')) || document;
      var node = rootEl.querySelector ? rootEl.querySelector('[data-group="' + tgtKey + '"]') : null;
      if (!node && rootEl.querySelector) node = rootEl.querySelector('[data-anchor="' + tgtKey + '"]');
      var toc = el.closest ? el.closest('.analysis-toc') : null;
      if (toc && toc.querySelectorAll) {
        var tocItems = toc.querySelectorAll('.analysis-toc-item');
        for (var ti = 0; ti < tocItems.length; ti++) { tocItems[ti].classList.remove('is-active'); if (tocItems[ti].removeAttribute) tocItems[ti].removeAttribute('aria-current'); }
      }
      el.classList.add('is-active');
      el.setAttribute('aria-current', 'location');
      if (node && node.getBoundingClientRect && window.scrollTo) {
        var topbar = 0;
        try {
          var tbEl = document.querySelector ? document.querySelector('.topbar') : null;
          if (tbEl && tbEl.getBoundingClientRect) topbar = tbEl.getBoundingClientRect().height || 0;
          if (!topbar) topbar = parseFloat(window.getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 56;
        } catch (err) { topbar = 56; }
        var tocH = toc && toc.getBoundingClientRect ? toc.getBoundingClientRect().height : 0;
        var y = node.getBoundingClientRect().top + (window.pageYOffset || window.scrollY || 0) - topbar - tocH - 12;
        window.scrollTo({ top: Math.max(0, y), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      }
    } else if (action === 'toggle-group') {
      var gk = el.getAttribute('data-group');
      var grp = el.closest ? el.closest('.fgroup') : null;
      if (grp) {
        var open = grp.classList.toggle('is-open');
        state.u.open[gk] = open;
        el.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
    }
  }

  function bindEvents() {
    document.addEventListener('click', function (e) {
      var target = e.target;
      var skip = target && target.closest ? target.closest('#skip-link') : null;
      if (skip) {
        e.preventDefault();
        var skipMain = document.getElementById('main');
        if (skipMain && skipMain.focus) { try { skipMain.focus(); } catch (err) {} }
        return;
      }
      if (target && target.id === 'theme-toggle') { toggleTheme(); return; }
      if (target && target.id === 'export-feedback-btn') { exportFeedback(); return; }
      if (target && target.id === 'modal') { closeFeedback(); return; }
      if (target && target.id === 'print-btn') { if (window.print) window.print(); return; }
      var el = target && target.closest ? target.closest('[data-action]') : null;
      if (el) {
        if (el.tagName === 'INPUT') return;
        onAction(el.getAttribute('data-action'), el, e);
      }
    });
    document.addEventListener('change', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;
      if (el.getAttribute('data-action') === 'u-names') { setUsersShowNames(!!el.checked); renderRouteKeepScroll(); focusAfterRender('#u-names'); return; }
      var qid = el.getAttribute('data-qcheck');
      if (qid != null) {
        if (el.checked) state.selected[qid] = true; else delete state.selected[qid];
        var card = el.closest ? el.closest('.q-card') : null;
        if (card) card.classList.toggle('is-selected', !!el.checked);
        updateSelBar();
      }
    });
    document.addEventListener('input', function (e) {
      var el = e.target;
      if (!el || !el.id) return;
      if (el.id === 'q-search') {
        state.q.search = el.value || '';
        renderQuestionList();
      } else if (el.id === 'u-search') {
        state.u.search = el.value || '';
        renderUserGrid();
      } else if (el.id === 'src-search') {
        state.src.search = el.value || '';
        state.src.page = 1;
        state.src.open = null;
        var study = findStudy(state.src.studyId);
        if (study) renderSourceTable(study);
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var em = document.getElementById('modal');
        if (em && !em.hidden) closeFeedback();
        return;
      }
      if (e.key === 'Tab') {
        var tm = document.getElementById('modal');
        if (tm && !tm.hidden && document.querySelectorAll) {
          var f = document.querySelectorAll('#modal button, #modal [href], #modal textarea, #modal input, #modal select, #modal [tabindex]:not([tabindex="-1"])');
          if (f && f.length) {
            var first = f[0], last = f[f.length - 1];
            var ae = document.activeElement;
            var inside = true;
            try { inside = !!(ae && tm.contains && tm.contains(ae)); } catch (e3) { inside = true; }
            if (!inside) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
            else if (e.shiftKey && ae === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && ae === last) { e.preventDefault(); first.focus(); }
          }
        }
      }
      if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.closest) {
        var row = e.target.closest('.src-row[data-action]');
        if (row) { e.preventDefault(); onAction('src-toggle', row, e); return; }
        var fr = e.target.closest('.bar-row[data-action="sample-filter"], .sample-chip[data-action]');
        if (fr) { e.preventDefault(); onAction(fr.getAttribute('data-action'), fr, e); }
      }
    });
    window.addEventListener('hashchange', renderRoute);
    try {
      if (window.matchMedia) {
        var mq = window.matchMedia('(prefers-color-scheme: dark)');
        if (mq && mq.addEventListener) mq.addEventListener('change', function () { applyTheme(); });
      }
    } catch (e) {}
  }

  loadFeedback();
  var demoBanner = document.getElementById('demo-banner');
  if (demoBanner) demoBanner.hidden = !(DATA && DATA.demo);
  applyTheme();
  updateFeedbackCount();
  bindEvents();
  renderRoute();

  // 暴露给测试/调试
  window.ResearchHub = {
    render: renderRoute, state: state, parseRoute: parseRoute, questionPlain: questionPlain,
    openFeedback: openFeedback, submitFeedback: submitFeedback, closeFeedback: closeFeedback,
    allFeedback: allFeedback, setFbDraft: function (d) { fbDraft = d; }
  };
})();
