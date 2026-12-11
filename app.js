'use strict';

/* Local data only. Source text never enters HTML, and figures share one party state. */
const $ = id => document.getElementById(id);
const snapshotSite = document.documentElement.dataset.hosting === 'snapshot';
// Live regions announce every write, so periodic re-renders only write when the text actually changes.
const setLive = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };
const NS = 'http://www.w3.org/2000/svg';
const CODES = ['C', 'KD', 'L', 'M', 'MP', 'S', 'SD', 'V'];
const NAMES = { C: 'Centerpartiet', KD: 'Kristdemokraterna', L: 'Liberalerna', M: 'Moderaterna', MP: 'Miljöpartiet', S: 'Socialdemokraterna', SD: 'Sverigedemokraterna', V: 'Vänsterpartiet' };
const OUTLETS = { svt: 'SVT', sr: 'Sveriges Radio', dn: 'Dagens Nyheter', svd: 'Svenska Dagbladet', ab: 'Aftonbladet', ex: 'Expressen', altinget: 'Altinget', sydsvenskan: 'Sydsvenskan' };
const ui = { selected: null, scoped: {}, compare: false, wave: 6, trails: true, range: '2022', date: null, votes: {}, playing: null };
const pendingUrlFilters = (() => {
  const params = new URLSearchParams(location.search);
  const raw = (params.get('parti') || '').split(',').map(s => s.trim().toUpperCase()).filter(c => CODES.includes(c));
  const unique = [...new Set(raw)];
  if (unique.length === 1) ui.selected = unique[0];
  else if (unique.length > 1) { ui.selected = unique; ui.compare = true; }
  return {
    dept: (params.get('dept') || '').trim() || null,
    valkrets: (params.get('valkrets') || '').trim() || null,
    utskott: (params.get('utskott') || '').trim() || null,
    lofte_utfall: (params.get('lofte_utfall') || '').trim() || null,
    lofte_mekanism: (params.get('lofte_mekanism') || '').trim() || null,
    lofte_period: (params.get('lofte_period') || '').trim() || null,
  };
})();
let urlStateReady = false;
function buildShareUrl(hashOverride = null) {
  const params = new URLSearchParams(location.search);
  const selected = selectedPartyCodes(null);
  if (selected.length) params.set('parti', selected.join(',')); else params.delete('parti');
  const dept = $('cabinet-department')?.value;
  if (dept && dept !== 'all') params.set('dept', dept); else if (!pendingUrlFilters.dept) params.delete('dept');
  const valkrets = $('mp-constituency')?.value;
  if (valkrets && valkrets !== 'all') params.set('valkrets', valkrets); else if (!pendingUrlFilters.valkrets) params.delete('valkrets');
  const utskott = $('mp-committee')?.value;
  if (utskott && utskott !== 'all') params.set('utskott', utskott); else if (!pendingUrlFilters.utskott) params.delete('utskott');
  const pStatus = $('promises-status')?.value;
  if (pStatus && pStatus !== 'all') params.set('lofte_utfall', pStatus); else if (!pendingUrlFilters.lofte_utfall) params.delete('lofte_utfall');
  const pMech = $('promises-mechanism')?.value;
  if (pMech && pMech !== 'all') params.set('lofte_mekanism', pMech); else if (!pendingUrlFilters.lofte_mekanism) params.delete('lofte_mekanism');
  const pCycle = $('promises-cycle')?.value;
  if (pCycle && pCycle !== 'all') params.set('lofte_period', pCycle); else if (!pendingUrlFilters.lofte_period) params.delete('lofte_period');
  const qs = params.toString();
  const hash = hashOverride !== null ? hashOverride : location.hash;
  return `${location.pathname}${qs ? '?' + qs : ''}${hash || ''}`;
}
function syncUrlState() {
  if (!urlStateReady) return;
  const next = buildShareUrl();
  if (next !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(null, '', next);
}
function copyShareLink(hashOverride = null, button = null, statusNode = null) {
  syncUrlState();
  const fullUrl = new URL(buildShareUrl(hashOverride), location.origin).href;
  const finish = ok => {
    if (button) {
      const orig = button.dataset.origLabel || button.textContent;
      button.dataset.origLabel = orig;
      button.textContent = ok ? 'Länk kopierad ✓' : 'Kunde inte kopiera';
      clearTimeout(button._copyTimer);
      button._copyTimer = setTimeout(() => { button.textContent = orig; }, 2200);
    }
    if (statusNode) setLive(statusNode, ok ? `Delningslänk kopierad: ${fullUrl}` : 'Kunde inte kopiera delningslänk.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(fullUrl).then(() => finish(true), () => finish(false));
  } else {
    try {
      const ta = el('textarea'); ta.value = fullUrl; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); finish(ok);
    } catch (_) { finish(false); }
  }
}
/* Party filters: the sidebar sets ui.selected for the whole page; a party control inside a section sets ui.scoped[sectionId] for that section only. Renderers read the section they draw via activePartyScope. */
let activePartyScope = null;
let state = null, context = null, spectrum = null, evidence = null, heritage = null;
// Section summaries are rebuilt once per pass: renderAll/applySelection defer them, then applySelection renders them last.
let insightsDeferred = false;
let heritageLoadError = '';
let revision = '', loading = false, pollView = null, autoRefreshPaused = snapshotSite;
let initialLoadComplete = false;
let initialNavigation = true;
let selectionNotice = '';
let snapshotCheckBusy = false, snapshotLoadComplete = false;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

function el(tag, text, cls) {
  const result = document.createElement(tag);
  if (text !== undefined && text !== null) result.textContent = text;
  if (cls) result.className = cls;
  return result;
}
function svgEl(tag, attrs = {}, text) {
  const result = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([key, value]) => result.setAttribute(key, String(value)));
  if (text !== undefined) result.textContent = text;
  return result;
}
function finite(value) { return typeof value === 'number' && Number.isFinite(value); }
const fmtFormats = new Map();
function fmt(value, digits = 1) {
  if (!finite(value)) return '–';
  if (!fmtFormats.has(digits)) fmtFormats.set(digits, new Intl.NumberFormat('sv-SE', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  return fmtFormats.get(digits).format(value);
}
function day(value) { return value ? String(value).slice(0, 10) : 'Datum saknas'; }
function evidenceDayValid(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0,10) === value;
}
function stamp(value) {
  if (!value) return 'Datum saknas';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? 'Datum okänt' : date.toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
}
function safeLink(text, url, cls) {
  const a = el('a', text, cls);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('unsafe');
    a.href = parsed.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  } catch (_) {
    a.textContent += ' · källänk saknas/ogiltig';
  }
  return a;
}
function sourceChip(source, label = 'Originalkälla') {
  return safeLink(`${label} · ${day(source?.date)}`, source?.url, 'source-chip');
}
function sourceBox(source, scope = '') {
  const box = el(source ? 'details' : 'div', undefined, 'source-box');
  if (!source) { box.append(el('p', 'Ingen lyckad hämtning ännu.', 'empty')); return box; }
  const maxAge = source.max_age_seconds || 1800;
  const stale = source.fetched_at && Date.now() - Date.parse(source.fetched_at) > maxAge * 1000;
  // The summary carries the fetch time, so a stable key keeps the box open and focused across polling.
  const summary = el('summary', `${source.name || 'Källa'} · ${source.fetched_at ? stamp(source.fetched_at) : 'ingen lyckad hämtning'}${stale ? ` · äldre än ${Math.round(maxAge / 60)} min` : ''}${source.error ? ' · källfel' : ''}`);
  box.dataset.focusKey = `source:${scope}:${source.name || source.url || ''}`;
  summary.dataset.focusKey = `${box.dataset.focusKey}:summary`;
  box.append(summary);
  box.append(safeLink(source.name || 'Källa', source.url, 'source-chip'));
  box.append(el('p', `Hämtad: ${stamp(source.fetched_at)} · senaste försök: ${stamp(source.attempted_at)}`));
  if (source.error) box.append(el('p', `Källfel: ${source.error}. ${source.data ? 'Äldre underlag behålls.' : 'Underlag saknas.'}`, 'error'));
  if (stale) box.append(el('p', `Äldre än ${Math.round(maxAge / 60)} minuter — inte ett färskt källsvar.`, 'error'));
  return box;
}
function table(caption, headers, rows) {
  const wrap = el('div', undefined, 'table-scroll');
  wrap.dataset.focusKey = `table:${caption}`;
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', caption + ' · tabell som kan rullas i sidled');
  const t = el('table');
  t.append(el('caption', caption));
  const head = el('thead'), tr = el('tr');
  headers.forEach(text => { const th = el('th'); if(text instanceof Node)th.append(text);else th.textContent = text;th.scope = 'col'; tr.append(th); });
  head.append(tr);
  const body = el('tbody');
  rows.forEach(row => {
    const r = el('tr');
    row.forEach((value, i) => {
      const cell = el(i === 0 ? 'th' : 'td');
      if (i === 0) cell.scope = 'row';
      if (value instanceof Node) cell.append(value); else cell.textContent = value ?? '–';
      r.append(cell);
    });
    body.append(r);
  });
  t.append(head, body); wrap.append(t);
  if (!rows.length) wrap.append(el('p', 'Inga observationer i underlaget.', 'empty'));
  return wrap;
}
function chart(width, height, label, description) {
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': label });
  svg.append(svgEl('title', {}, label), svgEl('desc', {}, description));
  return svg;
}
/* Labels and exact values live beside these marks; each comparison shares one scale. mode 'dot' = position tick, no bar. */
function comparisonBar(value, min, max, code = null, margin = null, {mode = 'bar'} = {}) {
  const svg = svgEl('svg', {viewBox:'0 0 320 24',class:'comparison-bar','aria-hidden':'true',preserveAspectRatio:'none'});
  svg.dataset.value = value;svg.dataset.min = min;svg.dataset.max = max;
  const x = n => 4 + 312 * (n - min) / (max - min),zero = x(0),end = x(value);
  svg.append(svgEl('rect',{x:4,y:8,width:312,height:8,fill:'var(--soft)'}));
  svg.append(svgEl('line',{x1:zero,x2:zero,y1:2,y2:22,stroke:'var(--muted)'}));
  const fill = code ? brand(code).line : 'var(--accent)';
  if(mode !== 'dot') svg.append(svgEl('rect',{x:Math.min(zero,end),y:8,width:Math.abs(end - zero),height:8,fill,'data-bar':''}));
  if(finite(margin)) {
    svg.dataset.margin = margin;
    const lo = x(Math.max(min,value - margin)),hi = x(Math.min(max,value + margin));
    svg.append(svgEl('path',{d:`M${lo},4V20M${lo},12H${hi}M${hi},4V20`,fill:'none',stroke:mode === 'dot' ? 'var(--muted)' : 'var(--ink)','stroke-width':mode === 'dot' ? 1.5 : 2,'vector-effect':'non-scaling-stroke',class:'comparison-uncertainty'}));
  }
  if(mode === 'dot') { // drawn after the whisker so the party-coloured value stays on top
    svg.dataset.mode = 'dot';
    svg.append(svgEl('rect',{x:Math.max(4,Math.min(308,end - 4)),y:2,width:8,height:20,fill,class:'comparison-dot','data-fx':'pop'}));
  }
  return svg;
}
/* ── WP0 shared data-visual helpers (PLAN §2.5). Every helper returns a DOM node built with el/svgEl, uses
   brand(code).line as --mark, keeps decorative SVG aria-hidden beside real text, and renders missing data as
   "saknas", never 0. unitStrip, dotScale and timeLanes are HTML with %-positioned marks (C4), not SVG. ── */
const GLYPHS = {
  legal: {
    convicted: [['rect', {x: 5, y: 5, width: 14, height: 14, class: 'g-fill'}]],
    acquitted: [['circle', {cx: 12, cy: 12, r: 8}], ['path', {d: 'M8 12.5l3 3 5-6'}]],
    closed: [['rect', {x: 5, y: 5, width: 14, height: 14}], ['path', {d: 'M5 19L19 5'}]],
    investigating: [['circle', {cx: 10.5, cy: 10.5, r: 5.5}], ['path', {d: 'M14.5 14.5l5 5'}]],
    charged: [['rect', {x: 5, y: 5, width: 14, height: 14}], ['rect', {x: 5, y: 5, width: 7, height: 14, class: 'g-fill'}]],
    oversight: [['path', {d: 'M12 4l8.5 15h-17z'}]],
    not_established: [['circle', {cx: 12, cy: 12, r: 8}], ['path', {d: 'M8 12h8'}]],
    reviewed_clear: [['circle', {cx: 12, cy: 12, r: 8}]]
  },
  evidence: {
    1: [['circle', {cx: 12, cy: 12, r: 6, class: 'g-fill'}]],
    2: [['rect', {x: 6, y: 6, width: 12, height: 12, class: 'g-fill'}]],
    3: [['path', {d: 'M12 5l7 13H5z', class: 'g-fill'}]],
    4: [['circle', {cx: 12, cy: 12, r: 7, 'stroke-dasharray': '2.5 2.5'}]]
  },
  event: {
    election: [['rect', {x: 5, y: 5, width: 14, height: 14}], ['path', {d: 'M8.5 12l2.5 2.5 4.5-5'}]],
    speaker: [['path', {d: 'M12 5v12M7 19h10M8 5h8'}]],
    opening: [['path', {d: 'M5 19V5h14v14M12 5v14'}]],
    vote: [['circle', {cx: 12, cy: 12, r: 6, class: 'g-fill'}]],
    scheduled: [['circle', {cx: 12, cy: 12, r: 8, 'stroke-dasharray': '2.5 2.5'}], ['path', {d: 'M12 8v4l3 2'}]]
  },
  stance: {
    criticism: [['path', {d: 'M5 6h14l-7 13z', class: 'g-fill'}]],
    defence: [['path', {d: 'M12 5l7 13H5z', class: 'g-fill'}]],
    other: [['path', {d: 'M12 4l8 8-8 8-8-8z', class: 'g-fill'}]]
  },
  research: { // same paths as researchSymbol (party-policy.js)
    supports: [['path', {d: 'M4 12l5 5L20 5'}]],
    mixed: [['path', {d: 'M4 7h16m-4-4l4 4-4 4M20 17H4m4-4l-4 4 4 4'}]],
    limited: [['path', {d: 'M8 7a4 4 0 0 1 8 0c0 4-4 3-4 7m0 3v3'}]],
    against: [['path', {d: 'M5 5l14 14M19 5L5 19'}]]
  },
  conclusion: {
    seat_arithmetic: [['circle', {cx: 8, cy: 8, r: 2.5, class: 'g-fill'}], ['circle', {cx: 16, cy: 8, r: 2.5, class: 'g-fill'}], ['circle', {cx: 8, cy: 16, r: 2.5, class: 'g-fill'}], ['circle', {cx: 16, cy: 16, r: 2.5}]],
    election_change: [['path', {d: 'M4 17l5-5 4 3 7-8'}]],
    poll_threshold: [['path', {d: 'M4 10h16', 'stroke-dasharray': '2.5 2.5'}], ['path', {d: 'M7 19v-6M12 19V6M17 19v-4'}]],
    poll_gap: [['path', {d: 'M7 5v14M17 5v14M7 12h10'}]]
  }
};
const TONES = {
  fact:       {sv: 'Dokumenterat',       icon: [['rect', {x: 4, y: 4, width: 16, height: 16}], ['path', {d: 'M8 12.5l2.5 2.5L16 9.5'}]]},
  positive:   {sv: 'Positivt utfall',    icon: [['circle', {cx: 12, cy: 12, r: 8}], ['path', {d: 'M12 8v8M8 12h8'}]]},
  negative:   {sv: 'Negativt utfall',    icon: [['circle', {cx: 12, cy: 12, r: 8}], ['path', {d: 'M8 12h8'}]]},
  allegation: {sv: 'Kritik · ej prövad', icon: [['path', {d: 'M4.5 6h15L12 19z'}]]},
  ruling:     {sv: 'Dom / beslut',       icon: [['path', {d: 'M12 4v16M8 20h8M4 7h16M7 7l-3 6h6zM17 7l-3 6h6z'}]]},
  contested:  {sv: 'Omstritt',           icon: [['circle', {cx: 12, cy: 12, r: 8}], ['path', {d: 'M12 4a8 8 0 0 0 0 16z', class: 'tone-fill'}]]},
  context:    {sv: 'Sammanhang',         icon: [['path', {d: 'M5 7h14M5 12h14M5 17h9'}]]}
};
function glyphSvg(shapes, cls) {
  const svg = svgEl('svg', {viewBox: '0 0 24 24', class: cls, 'aria-hidden': 'true', focusable: 'false'});
  shapes.forEach(([tag, attrs]) => svg.append(svgEl(tag, attrs)));
  return svg;
}
function glyph(family, key) { // unknown key → dashed "okänd" ring, never a borrowed meaning
  const shapes = family === 'tone' ? TONES[key]?.icon.map(([t, a]) => [t, a.class === 'tone-fill' ? {...a, class: 'g-fill'} : a]) : GLYPHS[family]?.[key];
  const svg = glyphSvg(shapes || [['circle', {cx: 12, cy: 12, r: 7, 'stroke-dasharray': '1.5 3'}]], `glyph glyph-${family}`);
  svg.dataset.glyph = `${family}:${key}`;
  if (!shapes) svg.dataset.glyphUnknown = '';
  return svg;
}
function toneLabel(tone, text = (TONES[tone] || TONES.fact).sv) {
  const label = el('span', undefined, 'tone-label');
  label.dataset.tone = tone;
  label.append(glyphSvg((TONES[tone] || TONES.fact).icon, 'tone-icon'), el('span', text));
  return label;
}
function toneCallout(tone, {title, body, meta, href} = {}) {
  const box = el('aside', undefined, 'tone-callout');
  box.dataset.tone = tone;
  box.append(toneLabel(tone));
  if (title) box.append(el('p', title, 'tone-callout-title'));
  if (body instanceof Node) box.append(body); else if (body) box.append(el('p', body, 'tone-callout-body'));
  if (meta) box.append(el('p', meta, 'meta'));
  if (href) box.append(safeLink('Källa ↗', href, 'tone-callout-link'));
  return box;
}
/* verbatim=false → summary (no glyph, no blockquote). Party is always named in text, not only by colour/logo. */
function quoteBox({code, tone = null, text, who, meta, url, verbatim = true, toneText, key} = {}) {
  const box = el('figure', undefined, verbatim ? 'quote-box' : 'quote-box summary'), caption = el('figcaption');
  if (key) box.dataset.fxKey = key;
  if (verbatim) { const mark = el('span', '\u201D', 'quote-mark'); mark.setAttribute('aria-hidden', 'true'); box.append(mark); }
  if (tone) { box.dataset.tone = tone; box.append(toneLabel(tone, toneText)); }
  if (verbatim) { const quote = el('blockquote'); quote.append(el('p', text)); box.append(quote); }
  else box.append(el('p', text, 'quote-summary'));
  if (code) {
    const b = brand(code);
    box.style.setProperty('--party-color', b.color);
    box.style.setProperty('--party-line', b.line); // theme-specific: renderAll() re-runs on scheme change
    caption.append(mark(code));
  }
  if (who) caption.append(el('span', who, 'quote-who'));
  if (code) caption.append(el('span', brand(code).name));
  if (meta) caption.append(el('span', meta));
  if (url) caption.append(safeLink('Källa ↗', url));
  box.append(caption);
  return box;
}
function fxMark(node, code) {
  const line = code ? brand(code).line : 'var(--accent)';
  node.style.setProperty('--mark', line);
  if (line.startsWith('#')) node.style.setProperty('--mark-ink', readableInk(line)); // ≥4.5:1 text on the mark (chartShade only guarantees 3:1 vs the page)
  return node;
}
const VIS_STYLES = new Set(['solid', 'hollow', 'dashed', 'empty']);
function unitStrip(segments, total, {rule = null, ruleLabel = '', label = '', legend = true, groupGap = false, key} = {}) {
  const root = el('div', undefined, 'unit-strip'), track = el('div', undefined, 'unit-track');
  const rows = segments.filter(s => finite(s.n) && s.n > 0), sum = rows.reduce((n, s) => n + s.n, 0);
  const discrete = total <= 60;
  root.dataset.fx = 'wipe'; if (key) root.dataset.fxKey = key;
  root.classList.add(discrete ? 'is-units' : 'is-proportional');
  track.setAttribute('aria-hidden', 'true');
  if (discrete) {
    track.style.setProperty('--units', total);
    if (groupGap) {
      const gaps = Math.max(0, rows.length - 1);
      track.style.setProperty('--group-gaps', gaps);
      root.classList.add('has-group-gaps');
    }
  }
  const style = s => VIS_STYLES.has(s.style) ? s.style : 'solid';
  const filled = [...rows, ...(sum < total ? [{n: total - sum, code: null, style: 'empty', filler: true}] : [])];
  filled.forEach((s, idx) => {
    if (discrete) for (let i = 0; i < s.n; i++) {
      const unit = fxMark(el('span', undefined, `unit is-${style(s)}`), s.code);
      if (groupGap && idx > 0 && i === 0 && !s.filler) unit.classList.add('is-group-start');
      track.append(unit);
    }
    else { const seg = fxMark(el('span', undefined, `unit-seg is-${style(s)}`), s.code); seg.style.width = `${100 * s.n / total}%`; track.append(seg); }
  });
  if (label) root.append(el('p', label, 'unit-strip-label'));
  const frame = el('div', undefined, 'unit-frame');
  frame.append(track);
  if (finite(rule)) {
    const line = el('span', undefined, 'unit-rule'), text = el('span', ruleLabel || String(rule), 'unit-rule-label');
    line.setAttribute('aria-hidden', 'true'); text.setAttribute('aria-hidden', 'true');
    line.style.left = text.style.left = `${100 * rule / total}%`;
    text.classList.toggle('is-end', rule / total > .6);
    frame.append(line, text); frame.classList.add('has-rule');
  }
  root.append(frame);
  const name = s => s.label || (s.code ? brand(s.code).name : 'Övrigt');
  if (legend) {
    const list = el('ul', undefined, 'unit-legend');
    list.setAttribute('aria-hidden', 'true');
    rows.forEach(s => { const li = el('li'), sw = fxMark(el('span', undefined, `unit-swatch is-${style(s)}`), s.code); li.append(sw, el('span', `${s.short || name(s)} ${s.n}`)); list.append(li); });
    root.append(list);
  }
  root.append(el('p', `${rows.map(s => `${name(s)} ${s.n}`).join(', ')}${rows.length ? '' : 'saknas'} av ${total}.${finite(rule) ? ` Gräns: ${ruleLabel || rule}.` : ''}`, 'sr-only'));
  return root;
}
function dotFormat(value, unit, digits) { return finite(value) ? `${value.toLocaleString('sv-SE', {minimumFractionDigits: digits ?? (Number.isInteger(value) ? 0 : 1), maximumFractionDigits: digits ?? 1})}${unit ? (unit === '%' ? ' %' : ' ' + unit) : ''}` : 'saknas'; }
function dotScale(rows, {min = 0, max = 100, ref = null, refLabel = '', ticks = [], unit = '', label = '', digits, key} = {}) {
  const root = el('div', undefined, 'dot-scale'), pos = v => `${Math.max(0, Math.min(100, 100 * (v - min) / (max - min)))}%`;
  const edge = (node, v) => { const p = parseFloat(pos(v)); node.classList.toggle('is-start', p === 0); node.classList.toggle('is-end', p === 100); };
  if (key) root.dataset.fxKey = key;
  if (label) root.append(el('p', label, 'dot-scale-label'));
  const axis = el('div', undefined, 'dot-axis');
  axis.setAttribute('aria-hidden', 'true');
  axis.append(el('span'));
  const scale = el('span', undefined, 'dot-axis-track');
  ticks.forEach(t => { const tick = el('span', typeof t === 'object' ? t.label : dotFormat(t, '', digits), 'dot-tick'), v = typeof t === 'object' ? t.value : t; tick.style.left = pos(v); edge(tick, v); scale.append(tick); });
  if (finite(ref)) { const r = el('span', refLabel || dotFormat(ref, unit, digits), 'dot-tick is-ref'); r.style.left = pos(ref); edge(r, ref); scale.append(r); }
  axis.append(scale, el('span'));
  if (ticks.length || finite(ref)) root.append(axis);
  rows.forEach(row => {
    const line = el('div', undefined, 'dot-row'), track = el('span', undefined, 'dot-track'), missing = !finite(row.value);
    if (row.key !== undefined) line.dataset.row = row.key;
    line.classList.toggle('is-missing', missing);
    track.setAttribute('aria-hidden', 'true');
    if (finite(ref)) { const r = el('span', undefined, 'dot-ref'); r.style.left = pos(ref); track.append(r); }
    if (finite(row.lo) && finite(row.hi) && !missing) {
      const w = fxMark(el('span', undefined, 'dot-whisker'), row.code);
      w.style.left = pos(Math.min(row.lo, row.hi)); w.style.right = `calc(100% - ${pos(Math.max(row.lo, row.hi))})`; track.append(w);
    }
    if (finite(row.ref)) { const r = fxMark(el('span', undefined, 'dot-mark is-ref'), row.code); r.style.left = pos(row.ref); track.append(r); }
    if (!missing) {
      const dot = fxMark(el('span', undefined, `dot-mark is-${VIS_STYLES.has(row.style) && row.style !== 'empty' ? row.style : 'solid'}`), row.code);
      dot.style.left = pos(row.value); dot.dataset.fx = 'pop';
      if (key && row.key !== undefined) dot.dataset.fxKey = `${key}|${row.key}`;
      track.append(dot);
    }
    const name = el('span', undefined, 'dot-row-label');
    if (row.code) name.append(mark(row.code, false));
    name.append(el('span', row.label ?? (row.code ? brand(row.code).name : '')));
    const value = el('span', dotFormat(row.value, unit, digits), 'dot-value');
    if (finite(row.lo) && finite(row.hi) && !missing) value.append(el('span', ` (${dotFormat(row.lo, '', digits)}–${dotFormat(row.hi, unit, digits)})`, 'sr-only'));
    line.append(name, track, value);
    if (row.note) line.append(el('span', row.note, 'dot-note meta'));
    root.append(line);
  });
  return root;
}
function laneYear(value, end = false) { // → [fractional year, year-only precision]; Date.UTC keeps it timezone-free
  if (finite(value)) return [value + (end ? 1 : 0), true];
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(String(value ?? ''));
  if (!m) return [null, false];
  if (!m[2]) return [+m[1] + (end ? 1 : 0), true];
  const t = Date.UTC(+m[1], +m[2] - 1, m[3] ? +m[3] : 1), y0 = Date.UTC(+m[1], 0, 1), y1 = Date.UTC(+m[1] + 1, 0, 1);
  return [+m[1] + (t - y0) / (y1 - y0), false];
}
function timeLanes(lanes, {from, to, label = '', key} = {}) {
  const root = el('div', undefined, 'time-lanes'), fallbackGroups = [], [a] = laneYear(from), [b] = laneYear(to, true);
  root.dataset.fx = 'wipe'; if (key) root.dataset.fxKey = key;
  if (label) root.append(el('p', label, 'time-lanes-label'));
  if (!finite(a) || !finite(b) || b <= a) { root.append(el('p', 'Tidsaxel saknas.', 'empty')); return root; }
  const pos = v => Math.max(0, Math.min(100, 100 * (v - a) / (b - a)));
  const axis = el('div', undefined, 'time-axis'), scale = el('span', undefined, 'time-axis-track');
  axis.setAttribute('aria-hidden', 'true');
  const span = Math.ceil(b - a), step = [1, 2, 4, 5, 10, 20, 25, 50].find(s => span / s <= 8) || 100;
  for (let y = Math.ceil(a / step) * step; y < b; y += step) { const t = el('span', String(y), 'time-tick'); t.style.left = `${pos(y)}%`; scale.append(t); }
  axis.append(el('span'), scale);
  root.append(axis);
  lanes.forEach(lane => {
    const row = el('div', undefined, 'time-lane'), track = el('div', undefined, 'time-lane-track'), name = el('span', undefined, 'time-lane-label');
    if (lane.key !== undefined) row.dataset.lane = lane.key;
    if (lane.code) name.append(mark(lane.code, false));
    name.append(el('span', lane.label ?? (lane.code ? brand(lane.code).name : '')));
    const missing = [], fallbackLabels = [];
    (lane.spans || []).forEach(s => {
      const [x0, yearStart] = laneYear(s.from), open = s.to === null || s.to === undefined, [x1, yearEnd] = open ? [b, false] : laneYear(s.to, true);
      const text = s.label || '';
      if (!finite(x0) || !finite(x1)) { missing.push(text); return; }
      const node = fxMark(s.href ? el('a', undefined, 'time-span') : el('span', undefined, 'time-span'), lane.code);
      if (s.href) node.href = s.href;
      const style = VIS_STYLES.has(s.style) && s.style !== 'empty' ? s.style : 'solid';
      node.classList.add(`is-${style}`);
      node.classList.toggle('is-open', open); node.classList.toggle('cap-start', yearStart); node.classList.toggle('cap-end', !open && yearEnd);
      node.style.left = `${pos(x0)}%`; node.style.width = `${Math.max(.4, pos(x1) - pos(x0))}%`;
      const period = `${String(s.from).slice(0, 10)}–${open ? 'öppen källperiod' : String(s.to).slice(0, 10)}`;
      node.append(el('span', text, 'time-span-label'), el('span', `${text ? ' · ' : ''}${period}`, 'sr-only'));
      node.title = `${text}${text ? ' · ' : ''}${period}`;
      if (s.fallbackLabel) fallbackLabels.push({node, text:String(s.fallbackLabel).trim()});
      track.append(node);
    });
    row.append(name, track);
    if (missing.length) row.append(el('span', `${missing.filter(Boolean).join(', ') || 'Period'}: datum saknas`, 'time-lane-missing meta'));
    root.append(row);
    if (fallbackLabels.length) fallbackGroups.push({label:lane.code ? brand(lane.code).name : lane.label || 'Period',labels:fallbackLabels});
  });
  if (fallbackGroups.length) {
    const fallback = el('p', undefined, 'time-lanes-overflow');
    fallback.setAttribute('aria-hidden', 'true');
    root.append(fallback);
    // Measure after insertion so container queries and ellipsis reflect the rendered track widths.
    requestAnimationFrame(() => {
      if (!root.isConnected) return;
      const groups = fallbackGroups.flatMap(({label,labels}) => {
        const clipped = labels.filter(({node}) => {
          const text = node.querySelector('.time-span-label');
          return text && text.scrollWidth > text.clientWidth;
        });
        labels.forEach(({node}) => node.classList.toggle('is-label-clipped', clipped.some(item => item.node === node)));
        return clipped.length ? [`${label}: ${clipped.map(item => item.text).join(', ')}`] : [];
      });
      fallback.textContent = groups.length ? `Etiketter som inte ryms: ${groups.join(' · ')}` : '';
    });
  }
  return root;
}
function heroStat(value, label, {unit = '', count = false, note, key} = {}) {
  const root = el('div', undefined, 'hero-stat'), missing = !finite(value);
  const number = el('span', missing ? 'saknas' : value.toLocaleString('sv-SE'), 'hero-stat-value');
  if (count && !missing) { number.dataset.fx = 'count'; if (key) number.dataset.fxKey = key; }
  root.classList.toggle('is-missing', missing);
  const head = el('span', undefined, 'hero-stat-figure');
  head.append(number);
  if (unit && !missing) head.append(el('span', unit, 'hero-stat-unit'));
  root.append(head, el('span', label, 'hero-stat-label'));
  if (note) root.append(el('span', note, 'hero-stat-note meta'));
  return root;
}
/* Schematic 349-seat chamber (geometry formerly inline in renderPower). ring = party codes drawn hollow. */
function hemicycle(seats, order, {width = 560, ring: hollowCodes = [], visible = () => true, label = 'Schematisk riksdag, 349 mandat',
  desc = 'Varje punkt är ett tjänstgörande mandat. Sekventiell senaste CHES-ordning, inte verklig sittordning. Tabellen listar antal; partimärken väljer parti.',
  compact = false} = {}) { // compact (WP1 hero): uniform scale, tight box (height ≈ .52 × width); default output unchanged
  const k = width / 496, svg = chart(width, compact ? Math.round(256 * k) : 310, label, desc);
  const counts = [35, 42, 49, 56, 63, 104], positions = [];
  counts.forEach((count, ring) => {
    const radius = 90 + ring * 30;
    for (let i = 0; i < count; i++) {
      const angle = Math.PI - Math.PI * i / (count - 1);
      positions.push(compact ? { angle, ring, x: width / 2 + radius * k * Math.cos(angle), y: (248 - radius * Math.sin(angle)) * k }
        : { angle, ring, x: width / 2 + radius * Math.cos(angle) * (width - 40) / 520, y: 266 - radius * Math.sin(angle) });
    }
  });
  positions.sort((a, b) => b.angle - a.angle || a.ring - b.ring);
  let index = 0;
  order.forEach(code => {
    const group = svgEl('g'), fill = brand(code).line, hollow = hollowCodes.includes(code), r = compact ? 3.2 * k : 3.3 * Math.min(1, width / 560); partyAttrs(group, code);
    for (let n = 0; n < (seats[code] || 0); n++) {
      const p = positions[index++];
      if (!p) break;
      group.append(svgEl('circle', hollow ? { cx: p.x, cy: p.y, r: r - (compact ? .5 : .6), fill: 'none', stroke: fill, 'stroke-width': compact ? 1 : 1.2, class: 'seat-hollow' } : { cx: p.x, cy: p.y, r, fill }));
    }
    group.append(svgEl('title', {}, `${brand(code).name}: ${seats[code] || 0} mandat`));
    if (visible(code)) svg.append(group);
  });
  if (index < positions.length) {
    const vacant = positions.length - index, r = compact ? 3.2 * k : 3.3 * Math.min(1, width / 560);
    const vg = svgEl('g', { class: 'seat-vacant' });
    while (index < positions.length) {
      const p = positions[index++];
      vg.append(svgEl('circle', { cx: p.x, cy: p.y, r: r - (compact ? .5 : .6), fill: 'none', stroke: 'var(--muted)', 'stroke-width': compact ? .9 : 1.1, 'stroke-dasharray': '1.8 1.5' }));
    }
    vg.append(svgEl('title', {}, `Tillfälligt vakant: ${vacant} ${vacant === 1 ? 'plats' : 'platser'} i riksdagens register`));
    svg.append(vg);
  }
  return svg;
}
function chartReadout(node, text) {
  const host = node.closest('.chart');
  if (!host) return;
  let readout = host.querySelector('.chart-readout');
  if (!readout) {
    readout = el('p', undefined, 'chart-readout meta');
    readout.setAttribute('role', 'status');
    host.append(readout);
  }
  readout.textContent = text;
}
function readablePoint(node, text) {
  ['focus', 'pointerenter', 'pointerdown'].forEach(event => node.addEventListener(event, () => chartReadout(node, text)));
}
function chartTable(host, caption, headers, rows) {
  const details = el('details');
  details.append(el('summary', 'Visa som tabell'), table(caption, headers, rows));
  host.append(details);
}
function unavailable(host, text) { host.replaceChildren(el('p', text, 'empty')); }
function parties() {
  const all = new Set([...CODES, ...Object.keys(state?.sources?.riksdag?.data?.seats || {})]);
  const latest = spectrum?.waves?.at(-1);
  const position = code => spectrum?.parties?.find(p => p.code === code)?.points?.find(p => p.year === latest)?.lrgen;
  return [...all].sort((a, b) => {
    const av = position(a), bv = position(b);
    return (finite(av) ? av : Infinity) - (finite(bv) ? bv : Infinity) || a.localeCompare(b);
  });
}
function inPartyScope(scope, render) {
  return function(...args) {
    const outer = activePartyScope; activePartyScope = scope;
    try { return render.apply(this, args); } finally { activePartyScope = outer; }
  };
}
function partyScopeOf(node) { return node?.closest?.('main > section')?.id || null; }
function hasSectionParty(scope) { return !!scope && Object.hasOwn(ui.scoped, scope); }
function selectionCodes(value) { return [...new Set(Array.isArray(value) ? value : value ? [value] : [])]; }
function selectedPartyCodes(scope = activePartyScope) { return selectionCodes(hasSectionParty(scope) ? ui.scoped[scope] : ui.selected); }
function isPartySelected(code) { return selectedPartyCodes().includes(code); }
function isPartyVisible(code) { return !selectedPartyCodes().length || isPartySelected(code); }
function singleSelectedParty() { const codes=selectedPartyCodes();return codes.length===1 ? codes[0] : null; }
function selectionLabel(scope = activePartyScope) {
  const codes=selectedPartyCodes(scope);
  return codes.length===1 ? brand(codes[0]).name : codes.length ? codes.join(' + ') : 'alla partier';
}
renderOverview = inPartyScope('overview', renderOverview);
renderSpectrum = inPartyScope('spectrum', renderSpectrum);
renderPolling = inPartyScope('opinion', renderPolling);
updatePollReadout = inPartyScope('opinion', updatePollReadout);
renderLatestPolls = inPartyScope('opinion', renderLatestPolls);
renderPower = inPartyScope('power', renderPower);
renderVisibility = inPartyScope('news', renderVisibility);
renderDaily = inPartyScope('news', renderDaily);
renderNews = inPartyScope('news', renderNews);
renderMediaHistory = inPartyScope('news', renderMediaHistory);
applyNewsFilter = inPartyScope('news', applyNewsFilter);
renderMethods = inPartyScope('method', renderMethods);
/* ── Motion (spec-motion.md · IBM Carbon tokens). Namespace fx: party-policy.js owns motionCount(). Without JS, IO,
   WAAPI or with reduced motion everything is final. Entrances play once per key; re-renders never replay them. ── */
const fx = {armed:false, played:new Set(), waiting:new Set(), seen:new Set(), values:new Map(), hosts:new Map(), tokens:{}, flipping:false, cross:null, lastScrub:0, passTick:0, io:null, mo:null};
const fxWide = matchMedia('(min-width: 1025px)');
const FX_COUNT_OK = 'CSSPropertyRule' in window && CSS.supports('content', '"0" / ""') && CSS.supports('order', 'round(down, mod(7, 4) / 2, 1)');
const FX_DATA = new Set(['count', 'draw', 'bar', 'seats', 'wipe', 'pop', 'fade']);
const FX_ROLES = [ // first match wins; new components opt in with data-fx="<role>"
  ['count', '[data-fx="count"]'], // PLAN C8: opt-in only (hero figures); party-card metrics stay static
  ['draw', '.chart .trend-line, .spark path, [data-fx="draw"]'],
  ['bar', 'svg [data-bar], [data-fx="bar"]'],
  ['seats', '#seat-chart > svg, svg[data-fx="seats"]'],
  ['wipe', '[data-fx="wipe"]'],
  ['fade', '.chart svg .end-label, [data-fx="fade"]'],
  ['pop', '.chart svg g[role="button"], #poll-chart path[role="button"]:not(.trend-line), [data-fx="pop"]'],
  ['quote', '.quote-box'],
  ['rise', 'main > section > h2, main > section > .section-heading, .party-card, .government, .insight, .info-card, .conclusion-card, .cohesion-card, .news-edition, .heritage-card, [data-fx="rise"]']
];
const FX_FLIP = '.party-card, .legend > button[data-party], #seat-chart > svg > g[data-party], .chart .trend-line';
const FX_MARKS = '#lr-chart g[role="button"][data-party], #map-chart g[role="button"][data-party]';
const fxOff = () => reduceMotion.matches || document.documentElement.dataset.fx === 'off' || !window.IntersectionObserver || !Element.prototype.animate;
const fxToken = name => fx.tokens[name] ||= getComputedStyle(document.documentElement).getPropertyValue('--motion-' + name).trim();
const fxMs = name => parseFloat(fxToken(name)) || 240;
const fxInView = r => r.width + r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
const fxXY = n => { const m = /^translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)$/.exec(n.getAttribute('transform') || ''); return m && [+m[1], +m[2]]; };
const fxNodeKey = n => `${n.parentElement?.closest('[id]')?.id}|${n.getAttribute('data-party')}|${n.tagName}`;
function fxAnimate(node, frames, {dur = 'moderate-02', ease = 'ease-entrance-productive', delay = 0, ...more} = {}) {
  const duration = fxMs(dur);
  try { return node.animate(frames, {duration, easing: fxToken(ease) || 'ease-out', delay: Math.min(delay, Math.max(0, 600 - duration)), fill: 'backwards', ...more}); }
  catch { return null; }
}
function fxNumber(node) {
  const m = /^(\d{1,4})(?:,(\d))?(\s?%)?$/.exec(node.textContent.trim());
  return m && {v: m[2] ? +m[1] * 10 + +m[2] : +m[1], dec: !!m[2], suffix: m[3] || ''};
}
function fxCount(node, from, num, dur, delay) { // visual overlay only: textContent and the accessible name stay final
  if (!FX_COUNT_OK || !num || from === num.v) return;
  node.classList.add('fx-count'); node.classList.toggle('fx-dec', num.dec);
  node.style.setProperty('--fx-suffix', JSON.stringify(num.suffix));
  const a = fxAnimate(node, {'--fx-v': [String(from), String(num.v)]}, {dur, delay, ease: 'ease-standard-productive', fill: 'both'});
  const done = () => { node.classList.remove('fx-count', 'fx-dec'); node.style.removeProperty('--fx-suffix'); a?.cancel(); };
  a ? a.finished.then(done, done) : done();
}
const FX_PLAY = {
  rise: (n, i) => fxAnimate(n, [{opacity: 0, transform: 'translateY(8px)', offset: 0}], {delay: i * 40}),
  quote: n => {
    fxAnimate(n, [{opacity: 0, transform: 'translateY(12px)', offset: 0}], {dur: 'slow-01', ease: 'ease-entrance-expressive'});
    const glyph = n.querySelector(':scope > .quote-mark');
    if (glyph) fxAnimate(glyph, [{opacity: 0, transform: 'translateY(-8px)', offset: 0}], {ease: 'ease-entrance-expressive', delay: 160});
  },
  count: (n, i, key) => fxCount(n, 0, fx.values.get(key), 'slow-01', 60 + i * 30),
  draw: (n, i) => {
    if (getComputedStyle(n).strokeDasharray !== 'none') return; // dashed strokes keep their pattern
    n.setAttribute('pathLength', '1');
    const a = fxAnimate(n, {strokeDasharray: ['1 1', '1 1'], strokeDashoffset: ['1', '0']}, {dur: 'slow-01', delay: 60 + i * 30});
    const done = () => n.removeAttribute('pathLength'); a ? a.finished.then(done, done) : done();
  },
  bar: (n, i) => fxAnimate(n, [{transform: n.dataset.fxAxis === 'y' ? 'scaleY(0)' : 'scaleX(0)', offset: 0}], {dur: 'slow-01', delay: 60 + i * 30}),
  wipe: (n, i) => fxAnimate(n, {clipPath: ['inset(0 100% 0 0)', 'inset(0 0% 0 0)']}, {dur: 'slow-01', delay: 60 + i * 30}),
  seats: n => { // fan from the bottom centre; 5 poses with a constant vertex count so the polygon interpolates
    const {width: w, height: h} = n.getBoundingClientRect(), R = 1.2 * Math.hypot(w, h);
    const pose = th => `polygon(${[[w / 2, h], ...[1, .75, .5, .25, 0].map(k => { const a = Math.max(k * Math.PI, th); return [w / 2 + R * Math.cos(a), h - R * Math.sin(a)]; })].map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(', ')})`;
    fxAnimate(n, {clipPath: [0, .25, .5, .75, 1].map(t => pose(Math.PI * (1 - t)))}, {dur: 'slow-01', ease: 'ease-entrance-expressive', delay: 80});
  },
  fade: n => fxAnimate(n, [{opacity: 0, offset: 0}], {dur: 'moderate-01', delay: 320}),
  pop: (n, i) => {
    const t = fxXY(n), at = t ? `translate(${t[0]}px, ${t[1]}px) ` : '';
    fxAnimate(n, t || n.tagName === 'path' || n.hasAttribute('data-fx') ? [{opacity: 0, transform: at + 'scale(.4)', offset: 0}, {transform: at + 'scale(1)'}] : [{opacity: 0, offset: 0}], {ease: 'ease-entrance-expressive', delay: 160 + i * 30});
  }
};
function fxKey(n, section, role, counts) {
  const own = n.getAttribute('data-fx-key') || n.getAttribute('data-focus-key');
  const base = `${section.id}|${role}|${n.parentElement?.closest('[id]')?.id || ''}|${own || n.closest('[data-party]')?.getAttribute('data-party') || ''}`;
  if (own) return [base, true];
  const i = counts.get(base) || 0; counts.set(base, i + 1);
  return [`${base}|${i}`, false];
}
function fxPlay(list) {
  const off = fxOff(), step = {};
  for (const {n, role, key, sid} of list) {
    n.classList.remove('fx-pending'); fx.played.add(key); fx.waiting.delete(key); if (sid) fx.seen.add(sid);
    if (!off && n.isConnected) FX_PLAY[role](n, Math.min(5, step[role] = (step[role] ?? -1) + 1), key);
  }
}
function fxScan(sections, arming = false) {
  if (!fx.armed) return;
  const off = fxOff(), counts = new Map(), claimed = new Set(), fresh = [], tweens = [], pend = [];
  for (const host of fx.hosts.keys()) if (!host.isConnected) { fx.io?.unobserve(host); fx.hosts.delete(host); }
  for (const section of sections) for (const [role, selector] of FX_ROLES) for (const n of section.querySelectorAll(selector)) {
    if (claimed.has(n) || (role === 'pop' && n.tagName === 'g' && !n.hasAttribute('data-fx') && !n.querySelector(':scope > circle.party-hit'))) continue;
    claimed.add(n);
    const [key, own] = fxKey(n, section, role, counts), num = role === 'count' && fxNumber(n), prev = fx.values.get(key);
    if (num) fx.values.set(key, num);
    if (n.classList.contains('fx-pending')) continue;
    const view = fxInView(n.getBoundingClientRect());
    if (fx.played.has(key)) { if (num && prev && view && !off && prev.dec === num.dec && prev.v !== num.v) tweens.push([n, prev.v, num]); continue; }
    if (!(n.checkVisibility ? n.checkVisibility() : n.getClientRects().length)) continue; // e.g. closed <details>: decide later
    if (off || view || (fx.seen.has(section.id) && !own && !fx.waiting.has(key))) {
      fx.played.add(key); if (view) fx.seen.add(section.id);
      if (arming && view && !off && FX_DATA.has(role)) fresh.push({n, role, key});
      continue;
    }
    let host = n; while (host.ownerSVGElement) host = host.ownerSVGElement;
    pend.push({n, role, key, host, sid: section.id});
  }
  for (const p of pend) { // writes after all reads; hide only once observed
    fx.waiting.add(p.key);
    if (!fx.hosts.has(p.host)) { fx.hosts.set(p.host, []); fx.io.observe(p.host); }
    fx.hosts.get(p.host).push(p); p.n.classList.add('fx-pending');
  }
  fxPlay(fresh);
  if (pend.length && !fx.passTick) fx.passTick = requestAnimationFrame(fxPassed);
  tweens.forEach(([n, from, num]) => fxCount(n, from, num, 'moderate-02', 0));
}
function fxFlush() { // reduced-motion switch, print, tests: everything final now
  for (const [host, list] of fx.hosts) { fx.io?.unobserve(host); list.forEach(p => { p.n.classList.remove('fx-pending'); fx.played.add(p.key); }); }
  fx.hosts.clear(); fx.waiting.clear();
  document.getAnimations().forEach(a => { try { if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish(); } catch {} });
}
fx.io = window.IntersectionObserver ? new IntersectionObserver(entries => {
  const batch = [];
  for (const e of entries) if (e.isIntersecting && fx.hosts.has(e.target)) { batch.push(...fx.hosts.get(e.target)); fx.hosts.delete(e.target); fx.io.unobserve(e.target); }
  batch.sort((a, b) => a.n === b.n ? 0 : a.n.compareDocumentPosition(b.n) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  fxPlay(batch);
}) : null;
function fxPassed() { // safety net: a pending host that moved above the viewport without ever intersecting (layout shift,
  // re-render during a fast scroll) is shown final, never left hidden
  fx.passTick = 0;
  for (const [host, list] of fx.hosts) if (host.getBoundingClientRect().bottom < 0) {
    fx.io?.unobserve(host); fx.hosts.delete(host);
    list.forEach(p => { p.n.classList.remove('fx-pending'); fx.played.add(p.key); fx.waiting.delete(p.key); });
  }
}
addEventListener('scroll', () => { if (fx.hosts.size && !fx.passTick) fx.passTick = requestAnimationFrame(fxPassed); }, {passive: true});
fx.mo = new MutationObserver(records => {
  const sections = new Set(records.map(r => r.target.closest?.('main > section')).filter(Boolean));
  if (sections.size) fxScan(sections);
});
fx.mo.observe($('main'), {childList: true, subtree: true});
renderAll = (inner => function (...a) {
  const result = inner.apply(this, a);
  fx.mo.takeRecords();
  if (state) { const arming = !fx.armed; fx.armed = true; fxScan(document.querySelectorAll('main > section'), arming); }
  return result;
})(renderAll);
const fxFlip = inner => function (...a) { // synchronous FLIP: focus/scroll restoration and test assertions stay synchronous
  if (fx.flipping || !fx.armed || fxOff()) return inner.apply(this, a);
  fx.flipping = true;
  const before = new Map([...document.querySelectorAll(FX_FLIP)].map(n => [fxNodeKey(n), n.getBoundingClientRect()]));
  try { return inner.apply(this, a); } finally {
    fx.flipping = false;
    const moves = [...document.querySelectorAll(FX_FLIP)].map(n => [n, n.getBoundingClientRect(), before.get(fxNodeKey(n))]).filter(([, r]) => fxInView(r)).slice(0, 40);
    for (const [n, r, o] of moves) {
      const dx = o ? o.left - r.left : 0, dy = o ? o.top - r.top : 0;
      if (!o) fxAnimate(n, [{opacity: 0, offset: 0}], {dur: 'moderate-01'});
      else if (n instanceof HTMLElement && Math.abs(dx) + Math.abs(dy) >= 1 && Math.abs(dy) < innerHeight) fxAnimate(n, [{transform: `translate(${dx}px, ${dy}px)`, offset: 0}], {ease: 'ease-standard-productive'});
    }
  }
};
selectParty = fxFlip(selectParty); followPageParty = fxFlip(followPageParty); setCompareMode = fxFlip(setCompareMode);
renderSpectrum = (inner => function (...a) { // wave playback: marks glide straight between measured positions
  const old = fx.armed && !fxOff() ? new Map([...document.querySelectorAll(FX_MARKS)].map(n => [fxNodeKey(n), fxXY(n)])) : null;
  const result = inner.apply(this, a);
  if (old) for (const n of document.querySelectorAll(FX_MARKS)) {
    const from = old.get(fxNodeKey(n)), to = fxXY(n);
    if (from && to && (from[0] !== to[0] || from[1] !== to[1])) fxAnimate(n, [{transform: `translate(${from[0]}px, ${from[1]}px)`}, {transform: `translate(${to[0]}px, ${to[1]}px)`}], ui.playing ? {dur: 'slow-01', ease: 'ease-standard-expressive'} : {ease: 'ease-standard-productive'});
  }
  return result;
})(renderSpectrum);
chartReadout = (inner => function (node, text) {
  const out = () => node.closest?.('.chart')?.querySelector('.chart-readout'), before = out()?.textContent;
  const result = inner.apply(this, arguments);
  if (fx.armed && !fxOff() && out() && before !== text) fxAnimate(out(), [{opacity: .4, offset: 0}], {dur: 'moderate-01', ease: 'ease-standard-productive'});
  return result;
})(chartReadout);
updatePollReadout = (inner => function (...a) {
  const line = $('poll-crosshair'), x0 = line?.getAttribute('x1'), text = $('poll-readout')?.textContent;
  const result = inner.apply(this, a), now = performance.now(), discrete = now - fx.lastScrub > 200;
  fx.lastScrub = now;
  if (!fx.armed || fxOff() || !discrete) return result; // drags and key-repeat track 1:1; single steps glide
  if (line && line === $('poll-crosshair') && line.getAttribute('x1') !== x0) { fx.cross?.cancel(); fx.cross = fxAnimate(line, [{transform: `translateX(${x0 - line.getAttribute('x1')}px)`, offset: 0}], {dur: 'moderate-01', ease: 'ease-standard-productive'}); }
  const out = $('poll-readout'); if (out && out.textContent !== text) fxAnimate(out, [{opacity: .4, offset: 0}], {dur: 'moderate-01', ease: 'ease-standard-productive'});
  return result;
})(updatePollReadout);
function fxNav() {
  const nav = $('section-links'), link = nav?.querySelector('a[aria-current]');
  if (!nav) return;
  if (!fxWide.matches || !link) { nav.classList.remove('has-indicator'); return; }
  let bar = nav.querySelector('.nav-indicator');
  if (!bar) { bar = el('span', null, 'nav-indicator'); bar.setAttribute('aria-hidden', 'true'); nav.append(bar); }
  nav.classList.add('has-indicator'); // before measuring: makes #section-links the offsetParent
  bar.style.transform = `translateY(${link.offsetTop}px) scaleY(${link.offsetHeight / 44})`;
  if (!bar.classList.contains('is-ready')) requestAnimationFrame(() => bar.classList.add('is-ready'));
}
updateCurrentSection = (inner => function (...a) { const result = inner.apply(this, a); fxNav(); return result; })(updateCurrentSection);
fxWide.addEventListener('change', fxNav);
function fxStatus() {
  const status = $('status'); if (!status) return;
  const live = /^(Anslutningsfel|Uppdatering kunde inte)/.test(status.textContent) ? 'error' : state?.refreshing ? 'busy' : state ? 'ok' : 'idle';
  status.dataset.live = live;
  // PLAN C9: static square only — no per-poll beat.
}
load = (inner => async function (...a) {
  const busy = loading;
  try { return await inner.apply(this, a); } finally { if (!busy) try { fxStatus(); } catch {} }
})(load);
document.addEventListener('click', event => { // user-opened <details> only; programmatic `open` never animates
  const details = event.target.closest?.('main details > summary')?.parentElement;
  if (!details || details.open || fxOff()) return;
  details.classList.add('fx-opening');
  setTimeout(() => details.classList.remove('fx-opening'), fxMs('moderate-02') + 100);
}, true);
reduceMotion.addEventListener('change', () => { if (reduceMotion.matches) fxFlush(); });
addEventListener('beforeprint', fxFlush);
const rgb01 = hex => hex.slice(1).match(/../g).map(n => parseInt(n, 16) / 255);
const luminance = rgb => rgb.map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4).reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
const contrastRatio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (hi + .05) / (lo + .05); };
// --bg/--panel depend only on data-theme. Reading computed style mid-render forces a style recalc per party mark.
const themeSurfaceCache = {};
function themeSurfaces() {
  const theme = document.documentElement.dataset.theme;
  if (themeSurfaceCache[theme]) return themeSurfaceCache[theme];
  const css = getComputedStyle(document.documentElement), surfaces = ['--bg', '--panel'].map(name => css.getPropertyValue(name).trim());
  if (surfaces.every(Boolean)) themeSurfaceCache[theme] = surfaces;
  return surfaces;
}
function readableInk(color, alpha = 1) {
  const rgb = rgb01(color);
  const bg = rgb01(themeSurfaces()[0]);
  return luminance(rgb.map((n, i) => n * alpha + bg[i] * (1 - alpha))) > .179 ? '#000000' : '#ffffff';
}
/* Chart marks keep the party hue but move toward the theme's ink until they reach 3:1 on page and panel (WCAG 1.4.11), instead of an ink casing. */
const chartShades = new Map();
function chartShade(color) {
  const surfaces = themeSurfaces();
  const key = color + surfaces.join('');
  if (!chartShades.has(key)) {
    const base = rgb01(color), bases = surfaces.map(rgb01), target = luminance(bases[0]) < .2 ? 1 : 0;
    let shade = base;
    for (let step = 1; step <= 50 && bases.some(surface => contrastRatio(shade, surface) < 3); step++) shade = base.map(n => Math.round((n + (target - n) * step / 50) * 255) / 255);
    chartShades.set(key, '#' + shade.map(n => Math.round(n * 255).toString(16).padStart(2, '0')).join(''));
  }
  return chartShades.get(key);
}
function brand(code) {
  const p = context?.parties?.find(party => party.code === code);
  const color = /^#[0-9a-f]{6}$/i.test(p?.color || '') ? p.color : null;
  // Neutral is explicitly unavailable identity data, never an invented brand hue.
  const ink = color ? readableInk(color) : 'var(--bg)';
  return { name: p?.name || NAMES[code] || code, color: color || 'var(--muted)', line: color ? chartShade(color) : 'var(--muted)', ink, outline: code === 'SD' ? 'var(--ink)' : 'transparent' };
}
function partyAttrs(node, code) {
  node.dataset.party = code;
  if (node.tagName.toLowerCase() === 'button' || node.getAttribute('role') === 'button') node.setAttribute('aria-pressed', String(isPartySelected(code)));
  node.classList.toggle('selected', isPartySelected(code));
}
function mark(code,withLogo = true) {
  const b = brand(code), node = el('span', code, 'party-mark');
  node.style.setProperty('--party-color', b.color);
  node.style.setProperty('--party-ink', b.ink);
  node.style.setProperty('--party-outline', b.outline);
  node.setAttribute('aria-hidden', 'true');
  const url = partyLogoURL(code);
  if(url && withLogo) {
    const image=el('img');image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';
    image.addEventListener('error',()=>node.replaceChildren(document.createTextNode(code)),{once:true});
    image.src=url;node.replaceChildren(image);
  }
  return node;
}
function partyLogoURL(code) {
  const party = context?.parties?.find(p => p.code === code);
  let url = null;
  if (/^\/assets\/[A-Za-z0-9_-]+\.(svg|png|webp)$/.test(party?.logo || '')) url = snapshotSite ? party.logo.slice(1) : party.logo;
  else if (party?.logo_source?.remote === true && ['S', 'MP', 'SD'].includes(code)) {
    try {
      const parsed = new URL(party.logo);
      const hosts = { S: 'www.socialdemokraterna.se', MP: 'www.mp.se', SD: 'www.sd.se' };
      if (parsed.protocol === 'https:' && parsed.hostname === hosts[code] && !parsed.port && !parsed.username && !parsed.password) url = parsed.href;
    } catch (_) { /* Missing/invalid logo is a letter, never an alternate fetch. */ }
  }
  return url;
}
function identity(code) {
  const wrapper = el('span', undefined, 'identity'),url = partyLogoURL(code);
  if (!url) { wrapper.append(mark(code)); return wrapper; }
  const image = el('img');
  image.alt = `${brand(code).name} · officiell symbol`;
  image.loading = 'lazy';
  image.referrerPolicy = 'no-referrer';
  image.addEventListener('error', () => wrapper.replaceChildren(mark(code,false)), { once: true });
  image.src = url;
  wrapper.append(image);
  return wrapper;
}
function partyButton(code, label) {
  const button = el('button');
  button.type = 'button';
  partyAttrs(button, code);
  button.setAttribute('aria-label', label || `Välj ${brand(code).name}`);
  button.append(mark(code));
  button.addEventListener('click', () => selectParty(code, partyScopeOf(button)));
  return button;
}
function setSectionParty(scope, value) {
  if (selectionCodes(value).sort().join() === selectionCodes(ui.selected).sort().join()) delete ui.scoped[scope];
  else ui.scoped[scope] = value;
}
function selectParty(code, scope = activePartyScope) {
  const active = document.activeElement;
  const anchor = active?.matches('button[data-party],[role="button"][data-party]') ? captureDataFocus() : null;
  const top = anchor ? active.getBoundingClientRect().top : null;
  const selected=selectedPartyCodes(scope);
  const next=!code ? [] : ui.compare ? selected.includes(code) ? selected.filter(c=>c!==code) : [...selected,code] : [code];
  const value=next.length>1 ? next : next[0] || null;
  const cleared = scope ? 0 : Object.keys(ui.scoped).length;
  selectionNotice = cleared ? `${cleared} avsnittsurval rensades` : '';
  if (scope) setSectionParty(scope, value);
  else { ui.selected=value; ui.scoped={}; }
  if(state)renderAll();else applySelection();
  if (anchor && top >= navigationBounds().bottom && top < innerHeight) {
    restoreDataFocus(anchor);
    const current = document.activeElement;
    if (current?.dataset.party === anchor.party) scrollBy(0, current.getBoundingClientRect().top - top);
  }
}
function followPageParty(section) {
  delete ui.scoped[section.id];
  selectionNotice = '';
  if(state)renderAll();else applySelection();
  const heading = section.querySelector('h2');
  // Keep the reader's place when the heading is already on screen; otherwise let focus bring it into view.
  if (heading) { if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1; const top = heading.getBoundingClientRect().top; heading.focus({preventScroll: top >= navigationBounds().bottom && top < innerHeight}); }
}
function sectionPartyBar(section) {
  let bar = [...section.children].find(node => node.classList.contains('section-party-filter'));
  if (!hasSectionParty(section.id)) { if (bar) bar.hidden = true; return; }
  if (!bar) {
    bar = el('div', undefined, 'section-party-filter');
    bar.dataset.sectionParty = section.id;
    const text = el('p'), reset = el('button');
    text.setAttribute('role', 'status'); reset.type = 'button';
    reset.addEventListener('click', () => followPageParty(section));
    bar.append(text, reset);
  }
  const anchor = [...section.children].find(node => node.classList.contains('section-insights')) || [...section.children].find(node => node.classList.contains('section-heading') || node.tagName === 'H2');
  if (anchor && anchor.nextElementSibling !== bar) anchor.after(bar);
  bar.hidden = false;
  const [text, reset] = bar.children, page = selectionLabel(null);
  setLive(text, `Bara i detta avsnitt: ${selectionLabel(section.id)}. Resten av sidan visar ${page}.`);
  reset.textContent = ui.selected ? `Följ sidans partifilter · ${page}` : 'Visa alla partier igen';
}
function applySelection() {
  document.documentElement.dataset.selectedParty = selectedPartyCodes(null).join(' ');
  document.body.classList.toggle('has-selection', !!ui.selected);
  document.querySelectorAll('main > section[id]').forEach(section => {
    section.classList.toggle('has-selection', selectedPartyCodes(section.id).length > 0);
    sectionPartyBar(section);
  });
  document.querySelectorAll('[data-party]').forEach(node => {
    const selected = selectedPartyCodes(partyScopeOf(node)).includes(node.dataset.party);
    node.classList.toggle('selected', selected);
    if (node.matches('button,[role="button"]')) node.setAttribute('aria-pressed', String(selected));
  });
  const own = Object.keys(ui.scoped).length;
  setLive($('selection-status'), `Hela sidan: ${selectionLabel(null)}${own ? ` · ${own} avsnitt med eget urval` : ''}${selectionNotice ? ` · ${selectionNotice}` : ''}`);
  if ($('compare-parties')) $('compare-parties').checked = ui.compare;
  $('clear-party').disabled = !ui.selected && !own;
  renderQuickParties();
  const nested = insightsDeferred;
  insightsDeferred = true;
  try {
    if(typeof updatePartyPolicyView === 'function')updatePartyPolicyView();
    if(typeof renderPromises === 'function')renderPromises();
    if(typeof renderIntegrity === 'function')renderIntegrity();
    if(typeof renderAuthorities === 'function')renderAuthorities();
    if(typeof renderCabinet === 'function')renderCabinet();
    if(typeof renderMpDirectory === 'function')renderMpDirectory();
    if(typeof renderPartyEconomy === 'function')renderPartyEconomy();
    if(typeof renderPartyHistory === 'function')renderPartyHistory();
  } finally { insightsDeferred = nested; }
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
  if(typeof renderAnalysis === 'function')renderAnalysis();
  if(typeof syncKnowledgeParty === 'function')syncKnowledgeParty();
  urlStateReady = true;
  syncUrlState();
  queueSiteSearch();
}
function renderQuickParties() {
  const host = $('quick-parties');
  const selected = selectedPartyCodes(null);
  $('global-party-summary').textContent = `Partier · ${selected.length ? selected.join(', ') : 'alla'}`;
  $('global-party-summary').setAttribute('aria-label',`${$('global-party-summary').textContent} · hela sidan · ${selectionLabel(null)}`);
  if(!host.childElementCount) {
    const all = el('button','Alla');
    all.id = 'quick-party-all';all.type = 'button';all.setAttribute('aria-label','Visa alla partier');
    all.addEventListener('click',()=>selectParty(null));
    host.append(all,...CODES.map(code=>{
      const button = partyButton(code);button.title = brand(code).name;return button;
    }));
  }
  $('quick-party-all').classList.toggle('selected',!ui.selected);
  $('quick-party-all').setAttribute('aria-pressed',String(!ui.selected));
  host.querySelectorAll('[data-party]').forEach(button=>{
    const b = brand(button.dataset.party),url=partyLogoURL(button.dataset.party) || '';
    if(button.dataset.logoUrl!==url) {
      button.replaceChildren(mark(button.dataset.party));button.dataset.logoUrl=url;
    }
    const symbol = button.querySelector('.party-mark');
    partyAttrs(button,button.dataset.party);
    const name = `${button.dataset.party} · ${b.name}`;
    button.setAttribute('aria-label',ui.compare ? `${isPartySelected(button.dataset.party) ? 'Ta bort' : 'Lägg till'} ${name} i jämförelsen` : `Filtrera på ${name}`);button.title = b.name;
    symbol.style.setProperty('--party-color',b.color);symbol.style.setProperty('--party-ink',b.ink);
    symbol.style.setProperty('--party-outline',b.outline);
  });
}
function svgMark(svg, code, x, y, label) {
  const g = svgEl('g', { transform: `translate(${x},${y})`, role: 'button', tabindex: 0, 'aria-label': label });
  partyAttrs(g, code);
  g.append(svgEl('circle', { r: 22, class: 'party-hit' }));
  const labelNode=svgEl('text', { y: 5, 'text-anchor': 'middle', class: 'brand-letter', style: 'fill:var(--ink);font-size:18px' }, code);
  const logo=partyLogoURL(code);
  if(logo) {
    const image=svgEl('image',{href:logo,x:-18,y:-18,width:36,height:36,'aria-hidden':'true',referrerpolicy:'no-referrer'});
    image.addEventListener('error',()=>image.replaceWith(labelNode),{once:true});
    g.append(image);
  } else g.append(labelNode);
  g.append(svgEl('rect', { x:-22,y:-22,width:44,height:44,rx:4,class:'focus-ring' }));
  g.addEventListener('click', () => selectParty(code, partyScopeOf(g)));
  readablePoint(g, label);
  g.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectParty(code, partyScopeOf(g)); }
  });
  svg.append(g);
  return g;
}
function selectableSvg(node, code, label) {
  node.setAttribute('role', 'button');
  partyAttrs(node, code);
  node.setAttribute('tabindex', '0');
  node.setAttribute('aria-label', label);
  readablePoint(node, label);
  node.addEventListener('click', () => selectParty(code, partyScopeOf(node)));
  node.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectParty(code, partyScopeOf(node)); }
  });
}
const CHAMBER_SEATS = 349, MIN_CHAMBER_SEATS = 335;
const validSeatTotal = n => finite(n) && n >= MIN_CHAMBER_SEATS && n <= CHAMBER_SEATS;
function liveSeats() { return state?.sources?.riksdag?.data?.seats || null; }
function trends() { return state?.sources?.polls?.data?.trend || []; }
function latestTrend(code) {
  return trends().filter(t => finite(t.shares?.[code]) && t.houses?.[code] >= 2).at(-1) || null;
}
function election(year) { return context?.elections?.find(e => e.year === year); }
/* Read-only projection for older publications. Do not rewrite the snapshot, its
   timestamps or inventory completeness. A matching day is never an identity. */
function reconcileGovernmentSnapshot(raw, curated) {
  const source = raw?.sources?.votes, data = source?.data, trials = data?.pm_votes;
  if (data?.riksmote !== '2026/27' || !Array.isArray(trials)) return raw;
  const events = (curated?.timeline || []).filter(e => e.kind === 'vote' && e.scheduled === false &&
    typeof e.candidate === 'string' && e.candidate && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(e.vote_id) &&
    /^he19\d{4}-\d+$/.test(e.document_id) && e.date === e.source?.date && e.date === e.vote_source?.date &&
    /^https:\/\/www\.riksdagen\.se\/sv\/aktuellt\/aktuelltnotiser\/[^?#]+\/$/.test(e.source.url) &&
    e.vote_source.url === `https://www.riksdagen.se/sv/dokument-och-lagar/dokument/omrostning/omrostning-provning-av-talmannens-forslag-till_${e.document_id}/`);
  const api = e => `https://data.riksdagen.se/votering/${e.vote_id}.json`;
  const same = (v,e) => v?.id === e.vote_id && v.document_id === e.document_id && v.date === e.date &&
    v.candidate === null && v.status === 'candidate_unverified' && v.source_url === api(e) &&
    ['yes','no','abstain','absent'].every(k => Number.isInteger(e.totals?.[k]) && v.totals?.[k] === e.totals[k]) &&
    v.rejected === (e.totals.no >= 175);
  const links = events.filter(e => !data.pm_discovery?.documents?.[e.document_id]?.candidate_evidence_conflict &&
    events.filter(a => a.vote_id === e.vote_id || a.document_id === e.document_id).length === 1 &&
    trials.some(v => same(v,e)) && trials.every(v => (v.id !== e.vote_id && v.document_id !== e.document_id) || same(v,e)));
  if (!links.length) return raw;
  const enrich = v => {
    const e = links.find(e => same(v,e));
    return e ? {...v,candidate:e.candidate,status:'classified',source_url:e.source.url} : v;
  };
  const resolved = trials.map(enrich);
  // Only fold duplicates proven to be the very same reviewed vote.
  const seen = new Set(), pm_votes = resolved.filter(v => {
    if (!links.some(e => e.vote_id === v.id)) return true;
    if (seen.has(v.id)) return false;
    seen.add(v.id); return true;
  });
  const parties = Object.fromEntries(Object.entries(data.parties || {}).map(([code,p]) => [code,
    !Array.isArray(p.pm_votes) ? p : {...p,pm_votes:p.pm_votes.map(v => {
      // Per-party summaries have only the vote UUID; require the confirmed
      // parent trial AND its original API link and day. Never join on party.
      const e = links.find(e => v.id === e.vote_id && (!v.document_id || v.document_id === e.document_id) &&
        v.date === e.date && v.source_url === api(e) && v.candidate === null);
      return e ? {...v,candidate:e.candidate,source_url:e.source.url} : v;
    })}
  ]));
  const discovery = data.pm_discovery;
  const onlyNamedGap = !source.error && data.complete === true && !data.coverage?.error && discovery?.warnings?.length > 0 &&
    discovery.warnings.every(w => links.some(e => {
      const d = discovery.documents?.[e.document_id];
      return w.id === e.vote_id && w.document_id === e.document_id && w.source_url === api(e) &&
        d?.id === w.id && d.date === e.date && d.status === 'candidate_unverified' && d.error === w.error &&
        d.method === 'primary_vote_metadata' && w.error === 'Statsministerprövningens typ och datum är verifierade, men primärmetadata namnger inte entydigt kandidaten.';
    }));
  const votes = {...source,data:{...data,pm_votes,pm_latest:enrich(data.pm_latest),parties,
    ...(onlyNamedGap ? {reviewed_candidate_only_gap:true} : {})}};
  let scenarios = raw.scenarios;
  if (scenarios?.proposal_status === 'completed_unattributed' && links.some(e =>
    same(scenarios.completed_vote,e) && e.candidate === scenarios.candidate)) {
    scenarios = {...scenarios,proposal_status:'completed',completed_vote:enrich(scenarios.completed_vote),
      error:'Prövningen är genomförd. Tidigare röstbesked är inte ett aktuellt scenario.'};
  }
  return {...raw,sources:{...raw.sources,votes},scenarios};
}
function recordedPMVotes() {
  const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
  return (state?.sources?.votes?.data?.pm_votes || []).filter(v => v.date <= today);
}
function completedDecisionDay(gov) {
  return gov?.status === 'completed' ? context?.timeline?.filter(e => e.kind === 'vote' && !e.scheduled).at(-1)?.date : null;
}
function formationEvents() {
  const events = [...(context?.timeline || [])];
  for (const vote of recordedPMVotes()) {
    const found = events.findIndex(e => e.kind === 'vote' && day(e.date) === vote.date && e.candidate === vote.candidate &&
      (e.vote_id || e.document_id ? e.vote_id === vote.id && e.document_id === vote.document_id :
        e.candidate && e.source?.url === vote.source_url));
    const event = {
      date:vote.date,kind:'vote',candidate:vote.candidate,totals:vote.totals,party_votes:vote.party_votes,document_id:vote.document_id,vote_id:vote.id,
      title:`${vote.rejected ? 'Förkastat' : 'Godkänt'} statsministerförslag · ${vote.candidate || 'kandidat ej primärverifierad'}`,
      text:`Registrerad prövning: ja ${vote.totals.yes}, nej ${vote.totals.no}, avstår ${vote.totals.abstain}, frånvarande ${vote.totals.absent}.${vote.candidate ? '' : ' Kandidaten framgår inte av verifierade primärmetadata och härleds inte från kalendern.'}`,
      source:{name:'Riksdagens registrerade prövning',url:vote.source_url,date:vote.date},scheduled:false,recorded_at:vote.as_of
    };
    if(found>=0)events[found]={...events[found],totals:vote.totals,party_votes:vote.party_votes,document_id:vote.document_id,vote_id:vote.id,recorded_at:vote.as_of};
    else events.push(event);
  }
  const latest = recordedPMVotes().at(-1);
  const gov = context?.government, decision = completedDecisionDay(gov);
  return events.map(e => {
    if (!e.scheduled || !latest) return e;
    if (e.date === gov?.scheduled_vote && latest.date >= gov.source?.date)
      return {...e,scheduled:false,title:`Tidigare aviserad plan · ${e.title}`,text:`${e.text} En senare registrerad prövning finns; planen återges historiskt, inte som nästa steg.`};
    if (decision && latest.date > decision && e.kind === 'government' && e.source.url === gov.source?.url)
      return {...e,plan_needs_review:true,text:`${e.text} En senare prövning är registrerad. Tidplanen behöver ny bekräftelse.`};
    return e;
  });
}
/* WP1 item 2 (O2): talmansförslag used of the constitutional four. Counts come from the dated context, raised (never
   lowered) by later recorded rejections; the dashed unit is the pending attempt, only while it is pending. */
function rejectionCounter(gov, newerVote) {
  const max = context?.rules?.max_rejections;
  const recorded = recordedPMVotes().filter(v => v.rejected).length, given = gov?.confirmed_rejected_proposals;
  if (!finite(max) || !(finite(given) || recorded)) return null;
  const rejected = Math.min(max, Math.max(finite(given) ? given : 0, recorded));
  const pending = !newerVote && gov.status === 'proposed' && rejected < max ? 1 : 0;
  const box = el('div', undefined, 'rejection-counter');
  box.append(unitStrip([{n: rejected, style: 'solid', label: 'Förkastade'}, {n: pending, style: 'dashed', label: `Förslag ${rejected + 1}, väntar på prövning,`}], max,
    {label: `Talmansförslag: ${rejected} av ${max} förkastade${pending ? ` · nr ${rejected + 1} väntar` : ''}`, key: 'overview|rejections', legend: false}));
  const legend = el('p', undefined, 'rejection-legend meta');
  legend.setAttribute('aria-hidden', 'true');
  legend.append(fxMark(el('span', undefined, 'unit-swatch is-solid'), null), el('span', 'förkastat'));
  if (pending) legend.append(fxMark(el('span', undefined, 'unit-swatch is-dashed'), null), el('span', `förslag ${rejected + 1} väntar`));
  const closedFormation = !newerVote && ['completed', 'serving', 'appointed'].includes(gov.status);
  legend.append(el('span', undefined, 'unit-swatch is-empty'), el('span', closedFormation ? 'inte förkastat' : 'återstår'));
  box.append(legend);
  if (recorded > (finite(given) ? given : 0)) box.append(el('p', 'Antalet inkluderar senare registrerade prövningar.', 'meta'));
  return box;
}

function renderOverview() {
  const gov = context?.government;
  $('government').replaceChildren();
  if (gov) {
    const latest = recordedPMVotes().at(-1);
    const newer = latest && latest.date > (completedDecisionDay(gov) || gov.source?.date);
    const statuses = { proposed: 'Förslag — inte tillträdd regering', caretaker: 'Övergångsregering', appointed: 'Utnämnd regering', serving: 'Tillträdd regering', completed: 'Statsministerförslag godkänt — ny regering inväntas' };
    const background = el('details',undefined,'government-background');
    background.dataset.focusKey = 'overview:government-background';
    const governmentCheckedAt = gov.verified_at || context.as_of || gov.source.date;
    const summary = el('summary',`Regeringsbakgrund · kontrollerad ${governmentCheckedAt}`);
    summary.dataset.focusKey = 'overview:government-background:summary';
    background.append(summary);
    const body = newer ? $('government') : background;
    $('government').append(el('span', newer ? 'Daterat bakgrundsförslag — senare prövning registrerad' : statuses[gov.status] || `Källans status: ${gov.status}`, 'status-label'), el('h3', newer ? `Bakgrund per ${gov.source.date}` : gov.title));
    body.append(el('p', `Manuellt kontrollerat ${governmentCheckedAt || 'datum saknas'}; källinsamlingen uppdaterar inte regeringsbeslut.`, 'meta'));
    body.append(el('p', gov.text));
    if (!newer && gov.scheduled_vote && Date.parse(gov.scheduled_vote) < Date.now()) $('government').prepend(el('p', 'Det planerade prövningsdatumet har passerat. Senare utfall är inte verifierat här; beskedet nedan får inte tolkas som dagens regeringsstatus.', 'error'));
    if (gov.candidate) {
      const roleLabel = gov.status === 'serving' || gov.status === 'appointed' ? 'Statsminister' : gov.status === 'completed' ? 'Statsminister i övergångsregering' : 'Statsministerkandidat';
      body.append(el('p', `${roleLabel}: ${gov.candidate}`));
    }
    if (gov.status === 'proposed' && gov.proposed_parties?.length) {
      const row = el('div', undefined, 'legend');
      parties().filter(c => gov.proposed_parties.includes(c) && isPartyVisible(c)).forEach(c => { const b = partyButton(c); b.append(el('span', brand(c).name)); row.append(b); });
      body.append(row);
    }
    if (gov.scheduled_vote) body.append(el('p', `Planerad prövning: ${stamp(gov.scheduled_vote)}. Planerad betyder inte genomförd.`, 'meta'));
    body.append(sourceChip(gov.source));
    if(typeof curatedAge === 'function')body.append(curatedAge(governmentCheckedAt, 7));
    if (gov.caretaker) body.append(el('p',gov.caretaker.text,'meta'),sourceChip(gov.caretaker.source,'Övergångsregeringens bakgrund'));
    const voteData = state?.sources?.votes?.data;
    const discoveryWarning = voteData?.reviewed_candidate_only_gap ? null : voteData?.pm_discovery?.warning;
    if(newer) {
      const status = latest.rejected ? 'Registrerat avslag' : 'Registrerat godkännande — tillträde ej verifierat';
      const current = el('div',undefined,'notice');
      // The dated background caveat lives in its own disclosure; the inventory gap qualifies this vote, so it sits here.
      current.append(el('strong',`${status}: ${latest.candidate || 'kandidat ej primärverifierad'}`),el('p',`${latest.date} · ja ${latest.totals.yes}, nej ${latest.totals.no}, avstår ${latest.totals.abstain}, frånvarande ${latest.totals.absent}.`));
      if(discoveryWarning)current.append(el('p',discoveryWarning,'meta error'));
      current.append(sourceChip({url:latest.source_url,date:latest.date}),sourceBox(state.sources.votes,'speaker-vote'));
      background.append(...$('government').childNodes);
      $('government').append(current,background);
    } else {
      if (context?.cabinet?.ministers?.length) {
        const jump = el('div', undefined, 'government-jump');
        const link = el('a', `Se ${context.cabinet.name} · ${context.cabinet.ministers.length} statsråd (${context.cabinet.coalition_parties.join(', ')}) →`, 'history-link');
        link.href = '#cabinet';
        link.dataset.focusKey = 'overview:cabinet-jump';
        jump.append(link);
        $('government').append(jump);
      }
      $('government').append(background);
    }
    const counter = rejectionCounter(gov, newer ? latest : null);
    // After a registered approval or sworn-in cabinet the rejection count is closed formation history, so it moves into the background.
    if (counter && (newer ? !latest.rejected : ['completed', 'serving', 'appointed'].includes(gov.status))) background.append(counter);
    else if (counter) background.before(counter);
    if(!newer && discoveryWarning)$('government').append(el('p',`Identifiering av nya statsministerprövningar: ${discoveryWarning}`,'error'));
  } else unavailable($('government'), 'Verifierad regeringskontext saknas. Ingen äldre regering antas vara aktuell.');
  $('rule').replaceChildren();
  if (context?.rules) $('rule').append(el('p', context.rules.text), sourceChip(context.rules.source, 'Regeringsformen · mandat och regeringsbildning'), el('p', context.rules.sections.join(' · '), 'meta'));
  else $('rule').append(el('p', 'Daterad primärkälla för regeringsbildningens regler saknas.', 'meta'));
  const seats = liveSeats(), actual = election(2026);
  $('party-strip').replaceChildren();
  $('party-strip').dataset.filtered = String(!!selectedPartyCodes().length);
  // WP1 item 6: repeated per-card context collapses into one caption when every card shares it; Δ bars share ±deltaMax.
  const shown = parties().filter(isPartyVisible), trendOf = c => latestTrend(c);
  const trendKeys = new Set(shown.map(c => { const t = trendOf(c); return t ? `${t.date} · ${t.houses[c]} institut` : 'none'; }));
  const sharedTrend = trendKeys.size === 1 && !trendKeys.has('none') ? [...trendKeys][0] : null;
  const deltaOf = c => { const v = trendOf(c)?.shares?.[c]; return finite(v) && finite(actual?.shares?.[c]) ? v - actual.shares[c] : null; };
  const deltaMax = Math.max(1, Math.ceil(Math.max(0, ...shown.map(deltaOf).filter(finite).map(Math.abs))));
  const sparkRanges = new Set();
  parties().filter(isPartyVisible).forEach(code => {
    const b = brand(code), t = latestTrend(code), value = t?.shares?.[code];
    const delta = finite(value) && finite(actual?.shares?.[code]) ? value - actual.shares[code] : null;
    const card = partyButton(code);
    card.replaceChildren(identity(code));
    card.className = 'party-card';
    card.style.setProperty('--party-color', b.color);
    card.style.setProperty('--party-line', b.line);
    card.append(el('span', b.name, 'party-name'), el('span', finite(seats?.[code]) ? `${seats[code]}` : '–', 'metric party-seats'), el('small', 'tjänstgörande mandat'));
    card.append(el('span', finite(value) ? `${fmt(value)} %` : '–', 'metric'), el('small', 'senaste 30 d trend'));
    if (!sharedTrend) card.append(el('small', t ? `${t.date} · ${t.houses[code]} institut` : 'Saknas · kräver ≥2 institut'));
    if (finite(delta)) card.append(comparisonBar(delta, -deltaMax, deltaMax, code));
    card.append(el('small', finite(delta) ? `${delta >= 0 ? '+' : '−'}${fmt(Math.abs(delta))} pp mot valet 2026` : 'Förändring mot valet 2026 saknas', 'party-delta'));
    const observations = trends().filter(row => row.date >= (t ? shiftDay(t.date, -90) : '')).slice(-91);
    if (observations.some(row => finite(row.shares?.[code]) && row.houses?.[code] >= 2)) {
      const spark = svgEl('svg', { viewBox: '0 0 120 32', class: 'spark', 'aria-hidden': 'true' });
      const series = observations.map(row => row.houses?.[code] >= 2 ? row.shares?.[code] : null);
      const max = Math.max(1, ...series.filter(finite));
      const t0 = Date.parse(observations[0].date), span = Math.max(1, Date.parse(observations.at(-1).date) - t0);
      spark.append(svgEl('line', { x1: 0, y1: 30, x2: 120, y2: 30 }));
      if (max > 4) spark.append(svgEl('line', { x1: 0, x2: 120, y1: 30 - 27 * 4 / max, y2: 30 - 27 * 4 / max, class: 'spark-threshold' }));
      if (actual?.date && actual.date >= observations[0].date && actual.date <= observations.at(-1).date) {
        const ex = 120 * (Date.parse(actual.date) - t0) / span;
        spark.append(svgEl('line', { x1: ex, x2: ex, y1: 2, y2: 30, class: 'spark-election' }));
      }
      spark.append(svgEl('path', { d: seriesPath(observations, row => 120 * (Date.parse(row.date) - t0) / span, row => 30 - 27 * row.shares[code] / max, row => finite(row.shares?.[code]) && row.houses?.[code] >= 2), stroke: b.line }));
      const range = `${observations[0].date}–${observations.at(-1).date}`;
      sparkRanges.add(range);
      card.append(spark, el('small', `${range} · baslinje 0`, 'spark-range'));
    } else card.append(el('small', 'Historik saknas'));
    card.setAttribute('aria-label', `${b.name}: ${seats?.[code] ?? 'saknade'} mandat, trend ${finite(value) ? fmt(value) + ' procent' : 'saknas'}${finite(delta) ? `, ${delta >= 0 ? 'plus' : 'minus'} ${fmt(Math.abs(delta))} procentenheter mot valet 2026` : ''}. Välj parti.`);
    $('party-strip').append(card);
  });
  const sharedRange = sparkRanges.size === 1 ? [...sparkRanges][0] : null;
  if (sharedRange) $('party-strip').querySelectorAll('.spark-range').forEach(n => n.remove());
  const caption = el('p', `Korten: ${sharedTrend ? `trend ${sharedTrend} (lika vikt per institut). ` : ''}Stapeln visar förändring mot valet 2026 på gemensam skala ±${deltaMax} pp. ${sharedRange ? `Kurvan: ${sharedRange}, baslinje 0, ` : 'Kurvan: '}streckad lodlinje = valdagen, tunn vågrät linje = 4 %-spärren.`, 'party-strip-caption meta');
  $('overview-source').replaceChildren(caption, el('p', context?.parties?.length ? 'Partifärger från daterad kontext. Ordning: senaste CHES vänster–höger; saknade positioner sist, partibeteckning vid lika värde.' : 'Partifärger saknas i kontexten — neutrala bokstavsmärken visas tills dokumenterade färger finns.'), sourceBox(state?.sources?.riksdag,'overview'));
  renderOverviewHero();
}
/* WP1 item 1 (D3): the chamber at a glance. Only figures derivable from live seats + dated context are drawn;
   the proposal split is never presented as votes ("röstbesked okänt"), and no shortfall is computed. */
function renderOverviewHero() {
  const host = $('overview-hero'), strip = $('party-strip');
  if (!host || !strip) return;
  if (host.nextElementSibling !== strip) strip.before(host); // reset any narrow-viewport fallback move before measuring
  host.replaceChildren();
  const seats = liveSeats(), order = parties().filter(c => finite(seats?.[c]));
  const total = order.reduce((n, c) => n + seats[c], 0), vacant = CHAMBER_SEATS - total;
  if (!seats || !validSeatTotal(total)) { unavailable(host, `Mandatfördelningen kan inte visas: ${seats ? `källan summerar till ${total} (kräver ${MIN_CHAMBER_SEATS}–${CHAMBER_SEATS})` : 'ingen lyckad hämtning från riksdagen'}.`); return; }
  const gov = context?.government, latest = recordedPMVotes().at(-1), threshold = context?.rules?.threshold;
  const proposed = gov?.status === 'proposed' && !(latest && latest.date >= gov.source?.date) ? (gov.proposed_parties || []).filter(c => finite(seats[c])) : [];
  const cabinet = !proposed.length ? context?.cabinet : null;
  const cabinetCurrent = cabinet?.coalition_parties?.length && !(latest && latest.date > (cabinet.verified_at || cabinet.announced_at || ''));
  const coalition = cabinetCurrent ? cabinet.coalition_parties.filter(c => finite(seats[c])) : [];
  const highlight = proposed.length ? proposed : coalition;
  const ours = highlight.reduce((n, c) => n + seats[c], 0), rest = total - ours;
  const width = strip.clientWidth || host.parentElement?.clientWidth || 320, wide = width >= 560; // host is display:none while :empty
  const cw = Math.round(wide ? Math.max(240, Math.min(420, width * .36)) : Math.min(width, 340));
  const chamber = el('div', undefined, 'hero-chamber');
  chamber.style.width = `${cw}px`;
  const svg = hemicycle(seats, order, {width: cw, compact: true, ring: highlight.length ? order.filter(c => !highlight.includes(c)) : [],
    label: proposed.length ? `Riksdagens 349 mandat; förslagets partier ${proposed.join(', ')} fyllda`
      : coalition.length ? `Riksdagens 349 mandat; regeringspartierna ${coalition.join(', ')} fyllda (${ours} mandat${vacant ? `, ${vacant} vakant` : ''})` : 'Riksdagens 349 mandat',
    desc: proposed.length
      ? 'Varje punkt är ett tjänstgörande mandat i senaste CHES-ordning vänster–höger, inte verklig sittordning. Ofyllda punkter: röstbesked okänt.'
      : coalition.length
        ? 'Varje punkt är ett tjänstgörande mandat i senaste CHES-ordning vänster–höger, inte verklig sittordning. Ofyllda punkter: övriga partier i riksdagen, inte röstbesked.'
        : 'Varje punkt är ett tjänstgörande mandat i senaste CHES-ordning vänster–höger, inte verklig sittordning.'});
  svg.dataset.fx = 'seats'; svg.dataset.fxKey = 'overview-hero|chamber';
  chamber.append(svg);
  const facts = el('div', undefined, 'hero-facts');
  host.classList.toggle('is-wide', wide);
  host.append(chamber, facts);
  if (!highlight.length) {
    facts.append(heroStat(total, 'tjänstgörande mandat', {note: vacant ? `${vacant} vakant av 349` : undefined, key: 'overview-hero|total'}),
      el('p', gov ? 'Förslagets mandat visas inte: inget aktuellt, daterat statsministerförslag finns i kontexten.' : 'Regeringskontext saknas; bara mandatfördelningen visas.', 'meta'));
  } else if (coalition.length) {
    const majority = finite(threshold) ? threshold : 175;
    const govKind = ours < majority ? 'Minoritetsregering' : 'Majoritetsregering';
    const cabDate = cabinet.status === 'serving' && cabinet.announced_at ? ` · tillträdd ${cabinet.announced_at}` : cabinet.status === 'announced' && cabinet.announced_at ? ` · tillkännagiven ${cabinet.announced_at}` : '';
    const kicker = el('p', undefined, 'hero-kicker');
    kicker.append(el('strong', cabinet.name), el('span', ` · ${coalition.join(', ')} · ${cabinet.ministers?.length || 0} statsråd · ${govKind}${cabDate}`));
    const stats = el('div', undefined, 'hero-stats');
    stats.append(heroStat(ours, 'regeringspartiernas mandat', {count: true, note: vacant ? `av ${total} tjänstgörande (349 platser)` : `av ${CHAMBER_SEATS}`, key: 'overview-hero|coalition'}),
      heroStat(rest, 'övriga mandat i riksdagen', {count: true, note: vacant ? `${vacant} vakant i registret` : undefined, key: 'overview-hero|others'}));
    const others = order.filter(c => !coalition.includes(c)), sorted = [...others, ...order.filter(c => coalition.includes(c))];
    const barSegs = sorted.map(c => ({n: seats[c], code: c, short: c, style: coalition.includes(c) ? 'solid' : 'hollow'}));
    if (vacant > 0) barSegs.push({n: vacant, code: null, short: 'Vakant', label: 'Tillfälligt vakant', style: 'empty'});
    const bar = unitStrip(barSegs, CHAMBER_SEATS,
      {rule: finite(threshold) ? threshold : null, ruleLabel: finite(threshold) ? `${threshold} = egen majoritet` : '', legend: true, key: 'overview-hero|bloc', label: ''});
    facts.append(kicker, stats, bar, el('p', `Fyllt: regeringspartiernas tjänstgörande mandat (${ours} av ${total}${vacant ? `; ${vacant} ${vacant === 1 ? 'plats' : 'platser'} tillfälligt vakant i registret` : ''}). Ofyllt: övriga partier (${rest}). Partiernas mandat är inte garanterade röster i enskilda omröstningar.`, 'meta hero-note'));
  } else {
    const kicker = el('p', undefined, 'hero-kicker');
    kicker.append(el('strong', gov.candidate ? `Förslag: ${gov.candidate}` : 'Statsministerförslag'), el('span', ` · ${proposed.join(', ')} · ${gov.scheduled_vote ? `prövning ${stamp(gov.scheduled_vote)}` : 'prövningsdatum saknas'}`));
    const stats = el('div', undefined, 'hero-stats');
    stats.append(heroStat(ours, 'förslagets mandat', {count: true, key: 'overview-hero|proposal'}),
      heroStat(rest, 'övriga · röstbesked okänt', {count: true, key: 'overview-hero|others'}));
    const others = order.filter(c => !proposed.includes(c)), sorted = [...others, ...order.filter(c => proposed.includes(c))];
    const bar = unitStrip(sorted.map(c => ({n: seats[c], code: c, short: c, style: proposed.includes(c) ? 'solid' : 'hollow'})), CHAMBER_SEATS,
      {rule: finite(threshold) ? threshold : null, ruleLabel: finite(threshold) ? `${threshold} nej fäller förslaget` : '', legend: true, key: 'overview-hero|bloc', label: ''});
    facts.append(kicker, stats, bar, el('p', `Fyllt: förslagets partier (${ours}). Ofyllt: övriga partier (${rest}); deras röstbesked är inte verifierat här. Partiernas mandat är inte röster.${finite(threshold) ? '' : ' Regelgränsen saknas i kontexten.'}`, 'meta hero-note'));
  }
  // PLAN §3.1 fallback: if the hero would push the first party seat count below the first screen, it follows the strip instead.
  const overview = $('overview'), metric = strip.querySelector('.metric');
  if (!metric || !overview) return;
  const offset = navigationBounds().height + 16 + (parseFloat(getComputedStyle(overview).scrollMarginTop) || 0); // mirrors html scroll-padding-top; live geometry, not the possibly stale --nav-height
  if (offset + metric.getBoundingClientRect().bottom - overview.getBoundingClientRect().top > innerHeight - 24) { strip.after(host); host.classList.add('is-after'); }
  else host.classList.remove('is-after');
}

function waveYears() { return spectrum?.waves || [1999, 2002, 2006, 2010, 2014, 2019, 2024]; }
function point(code, year) { return spectrum?.parties?.find(p => p.code === code)?.points?.find(p => p.year === year); }
function renderSpectrum() {
  const years = waveYears(), year = years[ui.wave];
  $('wave-range').max = years.length - 1; $('wave-range').value = ui.wave;
  $('wave-range').setAttribute('aria-valuetext', String(year));
  $('wave-value').textContent = String(year);
  $('spectrum-source').replaceChildren();
  if (spectrum?.source) {
    const s = spectrum.source;
    $('spectrum-source').append(el('p', `${s.citation || 'CHES'} · version ${s.version || 'saknas'} · fältarbete ${typeof s.fieldwork === 'object' ? JSON.stringify(s.fieldwork) : s.fieldwork || 'se källan'} · hämtad ${stamp(s.retrieved_at)}`, 'meta'), safeLink('CHES · källa', s.url, 'source-chip'), safeLink('Kodbok', s.codebook_url, 'source-chip'), el('p', `Licens: ${!s.license || s.license.startsWith('unknown') ? 'ej angiven i den granskade källan' : s.license}`, 'meta'));
  }
  if (!spectrum?.parties?.length) {
    unavailable($('lr-chart'), 'CHES-underlaget är inte tillgängligt. Inga positioner antas.');
    unavailable($('map-chart'), 'CHES-underlaget är inte tillgängligt.'); $('lr-multiples')?.replaceChildren(); return;
  }
  const codes = parties().filter(isPartyVisible), seats = liveSeats();
  const laneEnds = [], layout = {};
  const lrWidth = $('lr-chart').clientWidth || 560, mapWidth = $('map-chart').clientWidth || 560;
  const lx = value => 40 + value * (lrWidth - 80) / 10;
  const mx = value => 56 + value * (mapWidth - 100) / 10, my = value => 340 - value * 27;
  codes.forEach(code => {
    const p = point(code, year);
    if (!finite(p?.lrgen)) return;
    const radius = 22;
    const x = lx(p.lrgen);
    let lane = laneEnds.findIndex(end => x - radius - 8 > end);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = x + radius + 8;
    layout[code] = { x, y: 68 + lane * 65, radius };
  });
  const axisY = Math.max(264, 68 + Math.max(0, laneEnds.length - 1) * 65 + 42);
  const lr = chart(lrWidth, axisY + 66, `Vänster–höger ${year}`, 'Observerade CHES-positioner 0–10. Vertikala banor undviker kollisioner. Symbolerna har samma storlek; mandat visas i tabellen och punktens beskrivning. Partimärken är knappar.');
  const compactMap = mapWidth < 360;
  const map = chart(mapWidth, compactMap ? 424 : 400, `Tvådimensionellt spektrum ${year}`, 'Ekonomisk vänster–höger längs x. Libertär/postmaterialistisk vid 0 och traditionell/auktoritär vid 10 längs y. Streckade spår visar endast observerade vågor.');
  for (let n = 0; n <= 10; n += 2) {
    lr.append(svgEl('line', { x1: lx(n), y1: 30, x2: lx(n), y2: axisY, class: 'grid-line' }), svgEl('text', { x: lx(n), y: axisY + 22, 'text-anchor': 'middle', class: 'axis-text' }, n));
    map.append(svgEl('line', { x1: mx(n), y1: 70, x2: mx(n), y2: 340, class: 'grid-line' }), svgEl('line', { x1: 56, y1: my(n), x2: mx(10), y2: my(n), class: 'grid-line' }), svgEl('text', { x: mx(n), y: 362, 'text-anchor': 'middle', class: 'axis-text' }, n), svgEl('text', { x: 40, y: my(n) + 4, 'text-anchor': 'end', class: 'axis-text' }, n));
  }
  lr.append(svgEl('text', { x: 40, y: axisY + 51 }, 'Vänster'), svgEl('text', { x: lx(10), y: axisY + 51, 'text-anchor': 'end' }, 'Höger'));
  map.append(svgEl('text', { x: 56, y: 22 }, '10 · Traditionell / auktoritär'), svgEl('text', { x: 56, y: 44 }, '0 · Libertär / postmaterialistisk'), svgEl('text', { x: 56, y: 388 }, 'Ekonomisk vänster'), svgEl('text', { x: mx(10), y: compactMap ? 410 : 388, 'text-anchor': 'end' }, 'Ekonomisk höger'));
  const rows = [];
  codes.forEach(code => {
    const p = point(code, year), b = brand(code);
    rows.push([b.name, year, fmt(p?.lrgen), fmt(p?.lrecon), fmt(p?.galtan), seats?.[code] ?? '–']);
    if (finite(p?.lrgen)) {
      const { x, y } = layout[code];
      const history = years.filter(y => y <= year).map(y => point(code, y)).filter(p => finite(p?.lrgen));
      if (ui.trails && history.length > 1) {
        const path = svgEl('path', { d: history.map((p, i) => `${i ? 'L' : 'M'}${lx(p.lrgen)},${y}`).join(' '), stroke: b.line, class: 'trail' }); partyAttrs(path, code); lr.append(path);
        history.forEach(p => { const dot = svgEl('circle', { cx: lx(p.lrgen), cy: y, r: 3, fill: b.line }); partyAttrs(dot, code); lr.append(dot); });
      }
      svgMark(lr, code, x, y, `${b.name}, ${year}: vänster–höger ${fmt(p.lrgen)}, ${seats?.[code] ?? 'saknade'} levande mandat. Välj parti.`);
    }
    const history = years.filter(y => y <= year).map(y => point(code, y));
    if (ui.trails) {
      const path = svgEl('path', { d: seriesPath(history, p => mx(p.lrecon), p => my(p.galtan), p => finite(p?.lrecon) && finite(p?.galtan)), stroke: b.line, class: 'trail' }); partyAttrs(path, code); map.append(path);
      history.filter(p => finite(p?.lrecon) && finite(p?.galtan)).forEach(p => { const dot = svgEl('circle', { cx: mx(p.lrecon), cy: my(p.galtan), r: 3, fill: b.line }); partyAttrs(dot, code); map.append(dot); });
    }
    if (finite(p?.lrecon) && finite(p?.galtan)) svgMark(map, code, mx(p.lrecon), my(p.galtan), `${b.name}, ${year}: ekonomi ${fmt(p.lrecon)}, samhällsvärderingar ${fmt(p.galtan)}. Välj parti.`);
  });
  $('lr-chart').replaceChildren(lr); $('map-chart').replaceChildren(map);
  renderLrMultiples(codes, years, year);
  chartTable($('lr-chart'), `CHES ${year} · övergripande position och dagens mandat`, ['Parti', 'Våg', 'Vänster–höger', 'Ekonomi', 'GAL–TAN', 'Levande mandat'], rows);
  chartTable($('map-chart'), 'Alla observerade CHES-vågor · lucka är saknat värde', ['Parti', 'Våg', 'Vänster–höger', 'Ekonomi', 'GAL–TAN'], codes.flatMap(code => years.map(y => { const p = point(code, y); return [brand(code).name, y, fmt(p?.lrgen), fmt(p?.lrecon), fmt(p?.galtan)]; })));
  applySelection();
}
/* WP1 item 8 (S2): one small multiple per party — the same 0–10 left–right axis as the main chart, waves stacked
   top (1999) to bottom (2024), the slider's wave ringed. Only observed waves are joined; a gap breaks the line. */
function renderLrMultiples(codes, years, year) {
  let host = $('lr-multiples');
  if (!host) { host = el('div', undefined, 'lr-multiples-wrap'); host.id = 'lr-multiples'; $('spectrum-source').before(host); }
  host.replaceChildren();
  const head = el('div', undefined, 'subheading');
  head.append(el('h3', `Vänster–höger per parti ${years[0]}–${years.at(-1)}`), el('span', `Samma skala i alla rutor: 0 vänster, streck vid 5, 10 höger · en rad per våg, äldst överst · ring: vald våg ${year}`, 'meta'));
  const grid = el('ol', undefined, 'lr-multiples');
  const W = 200, x = v => 10 + v * (W - 20) / 10, y = i => 8 + i * 12, H = y(years.length - 1) + 8;
  codes.forEach(code => {
    const b = brand(code), pts = years.map(yr => point(code, yr)?.lrgen), li = el('li', undefined, 'lr-multiple');
    li.dataset.row = code; fxMark(li, code);
    const svg = svgEl('svg', {viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true'});
    svg.append(svgEl('line', {x1: x(5), x2: x(5), y1: 2, y2: H - 2, class: 'lr-mid'}));
    years.forEach((_, i) => svg.append(svgEl('line', {x1: x(0), x2: x(10), y1: y(i), y2: y(i), class: 'lr-row'})));
    const path = svgEl('path', {d: seriesPath(years.map((yr, i) => ({i, v: pts[i]})), r => x(r.v), r => y(r.i), r => finite(r.v)), stroke: b.line, class: 'lr-path', 'data-fx': 'draw', 'data-fx-key': `spectrum|multiples|${code}`});
    svg.append(path);
    years.forEach((yr, i) => { if (!finite(pts[i])) return;
      svg.append(svgEl('circle', yr === year ? {cx: x(pts[i]), cy: y(i), r: 4.5, fill: 'var(--bg)', stroke: b.line, 'stroke-width': 2} : {cx: x(pts[i]), cy: y(i), r: 2.5, fill: b.line})); });
    const first = years.findIndex((_, i) => finite(pts[i])), now = years.indexOf(year);
    const name = el('p', undefined, 'lr-multiple-name');
    name.append(mark(code, false), el('span', b.name));
    const value = el('p', first < 0 ? 'Positioner saknas' : `${years[first]}: ${fmt(pts[first])} → ${year}: ${finite(pts[now]) ? fmt(pts[now]) : 'saknas'}`, 'lr-multiple-value meta');
    li.append(name, svg, value);
    grid.append(li);
  });
  host.append(head, grid);
}
function seriesPath(rows, x, y, valid) {
  let open = false;
  return rows.map(row => {
    if (!valid(row)) { open = false; return ''; }
    const command = open ? 'L' : 'M'; open = true;
    return `${command}${x(row).toFixed(2)},${y(row).toFixed(2)}`;
  }).join(' ');
}
function shiftDay(date, amount) {
  const value = new Date(`${day(date)}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}
function decimate(rows, valid, max = 600) {
  if (rows.length <= max) return rows;
  // Budget half for samples, half for intervening gaps. Never connect across a missing run.
  const step = Math.ceil((rows.length - 1) / (Math.floor(max / 2) - 1));
  const indices = [0];
  for (let i = step; i < rows.length - 1; i += step) indices.push(i);
  indices.push(rows.length - 1);
  const reduced = [rows[0]];
  for (let i = 1; i < indices.length; i++) {
    const previous = indices[i - 1], current = indices[i];
    const gap = rows.slice(previous + 1, current).find(row => !valid(row));
    if (gap) reduced.push(gap);
    reduced.push(rows[current]);
  }
  return reduced;
}

function renderPolling() {
  const data = state?.sources?.polls?.data, codes = parties().filter(isPartyVisible);
  $('poll-source').replaceChildren(sourceBox(state?.sources?.polls,'polls'));
  $('poll-legend').replaceChildren(...codes.map(code => { const b = partyButton(code); b.append(el('span', code)); return b; }));
  const start = ui.range === 'all' ? data?.range?.from : election(Number(ui.range))?.date || `${ui.range}-${ui.range === '2018' ? '09-09' : ui.range === '2022' ? '09-11' : '09-13'}`;
  const rows = (data?.trend || []).filter(row => !start || row.date >= start);
  const raw = (data?.polls || []).filter(row => !start || row.date >= start);
  const elections = (context?.elections || []).filter(row => !start || row.date >= start);
  const dates = [...rows.map(r => r.date), ...raw.map(r => r.date), ...elections.map(r => r.date)].sort();
  // WP1 item 12: the button states its action once the range differs from the default; at the default it names it.
  $('range-value').textContent = $('opinion-range').value === '2022' ? $('opinion-range').selectedOptions[0].textContent : 'Återställ till valet 2022';
  $('poll-table').replaceChildren(table('Alla faktiska trendobservationer i valt intervall · % (minst två institut)', ['Datum', 'Mått', ...codes], [
    ...rows.map(r => [r.date, '30 d trend', ...codes.map(c => r.houses?.[c] >= 2 ? fmt(r.shares?.[c]) : '–')]),
    ...elections.map(r => [r.date, `Val ${r.year}`, ...codes.map(c => fmt(r.shares?.[c], 2))])
  ]));
  renderLatestPolls(data?.polls || []);
  renderPollCurated();
  if (!data || !dates.length) {
    $('poll-method').textContent = 'Automatiskt opinionsunderlag saknas i valt intervall.';
    $('poll-method-body').textContent = 'Ingen trend beräknas utan insamlade mätningar. Källbelagda valresultat kan finnas kvar som separat tabellunderlag.';
    pollView = null; unavailable($('poll-chart'), 'Automatiskt opinionsunderlag saknas i valt intervall. Inga manuella värden ersätter tidsserien.');
    $('poll-readout').textContent = 'Trend saknas.';
    renderOpinionChange(null);
    $('selected-date-table').replaceChildren(el('p', 'Trend saknas.', 'empty'));
    $('date-value').textContent = 'Datum saknas';
    $('date-value').setAttribute('aria-label', 'Datum saknas · återställ till senaste trenddatum');
    $('poll-date').disabled = true; $('date-prev').disabled = true; $('date-next').disabled = true;
    return;
  }
  const width = $('poll-chart').clientWidth || 1120, compact = width < 768, height = compact ? 460 : 420;
  $('poll-chart').classList.toggle('compact',compact);
  const left = 50, right = width - (compact ? 24 : 120), top = 24, bottom = height - 70;
  const from = start || dates[0], to = dates.at(-1), a = Date.parse(from), z = Math.max(a + 86400000, Date.parse(to));
  const highest = [...rows, ...raw, ...elections].reduce((largest, r) => Object.values(r.shares || {}).reduce((n, v) => finite(v) ? Math.max(n, v) : n, largest), 0);
  const max = Math.max(40, Math.ceil(highest / 5) * 5);
  const x = date => left + (Date.parse(date) - a) / (z - a) * (right - left);
  const y = value => bottom - value / max * (bottom - top);
  const svg = chart(width, height, 'Opinion på kalenderaxel', `Andel 0–${max} procent. Streck vid fyra procent. Trend kräver minst två institut. Officiella valresultat är diamanter. Läs alla partier med datumreglaget eller peka och tryck i diagrammet.`);
  svg.append(svgEl('text', { x: left, y: height - 12, class: 'axis-text' }, 'Lucka i en serie = färre än två institut'));
  for (let n = 0; n <= max; n += 5) svg.append(svgEl('line', { x1: left, x2: right, y1: y(n), y2: y(n), class: 'grid-line' }), svgEl('text', { x: 40, y: y(n) + 4, 'text-anchor': 'end', class: 'axis-text' }, `${n} %`));
  svg.append(svgEl('line', { x1: left, x2: right, y1: y(4), y2: y(4), stroke: 'var(--muted)', 'stroke-dasharray': '4 4' }), svgEl('text', { x: left + 8, y: y(4) - 8, class: 'axis-text' }, '4 %'));
  const span = z - a, tickCount = compact ? 2 : span < 370 * 86400000 ? 5 : 6;
  for (let i = 0; i < tickCount; i++) {
    const tick = new Date(a + span * i / (tickCount - 1)).toISOString().slice(0, 10);
    svg.append(svgEl('text', { x: x(tick), y: height - 40, 'text-anchor': i === 0 ? 'start' : i === tickCount - 1 ? 'end' : 'middle', class: 'axis-text' }, tick));
  }
  const dots = span <= 550 * 86400000 && raw.length <= 500;
  const endLabels = [];
  codes.forEach(code => {
    const b = brand(code), valid = r => finite(r.shares?.[code]) && r.houses?.[code] >= 2;
    const path = svgEl('path', { d: seriesPath(decimate(rows, valid), r => x(r.date), r => y(r.shares[code]), valid), stroke: b.line, class: 'trend-line' });
    selectableSvg(path, code, `${b.name}: 30-dagarstrend. Välj parti; läs värden i datumreglaget.`); svg.append(path);
    if (dots) raw.filter(r => finite(r.shares?.[code])).forEach(r => {
      const dot = svgEl('circle', { cx: x(r.date), cy: y(r.shares[code]), r: r.kind === 'exit_poll' ? 3 : 2, fill: r.kind === 'exit_poll' ? 'var(--panel)' : b.line, stroke: b.line, opacity: .35 });
      dot.append(svgEl('title', {}, `${code} · ${r.date} · ${r.house || r.company} · ${r.kind === 'exit_poll' ? 'vallokalsundersökning, ej trend' : 'rå mätning'} · ${fmt(r.shares[code])} %`));
      partyAttrs(dot, code); svg.append(dot);
    });
    elections.filter(e => finite(e.shares?.[code])).forEach(e => {
      const xx = x(e.date), yy = y(e.shares[code]);
      const diamond = svgEl('path', { d: `M${xx},${yy - 6}l6,6l-6,6l-6,-6Z`, fill: b.line });
      selectableSvg(diamond, code, `${code}, faktiskt val ${e.year}: ${fmt(e.shares[code], 2)} procent. Välj parti.`);
      diamond.append(svgEl('title', {}, `${code}, faktiskt val ${e.year}: ${fmt(e.shares[code], 2)} %`)); svg.append(diamond);
    });
    const end = rows.filter(valid).at(-1);
    if (end) endLabels.push({ code, end, actualY: y(end.shares[code]) });
  });
  endLabels.sort((a, b) => a.actualY - b.actualY);
  let lastY = top - 24;
  endLabels.forEach(({ code, end, actualY }) => {
    const labelY = Math.max(actualY, lastY + 24); lastY = labelY;
    const group = svgEl('g', { class: 'end-label' }); partyAttrs(group, code);
    selectableSvg(group, code, `${brand(code).name}, senaste visade trend ${fmt(end.shares[code])} procent. Välj parti.`);
    group.append(svgEl('rect', { x: right + 8, y: labelY - 12, width: 92, height: 24, class: 'party-hit' }));
    group.append(svgEl('line', { x1: x(end.date), x2: right + 8, y1: actualY, y2: labelY, stroke: brand(code).line, 'stroke-width': 1 }));
    group.append(svgEl('text', { x: right + 12, y: labelY + 4 }, `${code} ${fmt(end.shares[code])}`)); svg.append(group);
  });
  const crosshair = svgEl('line', { y1: top, y2: bottom, x1: left, x2: left, class: 'crosshair', id: 'poll-crosshair' });
  svg.append(crosshair);
  const observed = rows.filter(r => codes.some(c => finite(r.shares?.[c]) && r.houses?.[c] >= 2));
  pollView = { svg, rows: observed, x, from, to };
  const readPointer = event => {
    if (!observed.length) return;
    const pt = svg.createSVGPoint(); pt.x = event.clientX; pt.y = event.clientY;
    const matrix = svg.getScreenCTM(); if (!matrix) return;
    const local = pt.matrixTransform(matrix.inverse());
    const target = a + (Math.max(left, Math.min(right, local.x)) - left) / (right - left) * (z - a);
    ui.date = observed.reduce((best, row) => Math.abs(Date.parse(row.date) - target) < Math.abs(Date.parse(best.date) - target) ? row : best).date;
    updatePollReadout();
  };
  svg.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') readPointer(event); });
  svg.addEventListener('pointerdown', readPointer);
  $('poll-chart').replaceChildren(svg);
  $('poll-method').textContent = `30-dagarstrend · lika vikt per institut · minst två institut · ${from}–${to} · inte en prognos.`;
  $('poll-method-body').textContent = `${data.method || 'Likaviktad 30-dagarstrend per institut; minst två institut per parti.'} ${dots ? 'Svaga punkter: råa mätningar; ihåliga punkter: vallokalsundersökningar (ej i trend).' : 'Råa punkter utelämnas i långt/tätt intervall.'} Trendkurvor glesas till högst 600 punkter per serie; korta segment kan utelämnas men luckor överbryggas aldrig. Tabellen visar alla observationer. Diamanter: officiella valresultat. Välj ett parti för att tona ned andra kurvor utan att dimma deras etiketter.`;
  $('poll-date').disabled = !observed.length; $('poll-date').max = Math.max(0, observed.length - 1);
  if (!observed.some(r => r.date === ui.date)) ui.date = observed.at(-1)?.date || null;
  updatePollReadout(); applySelection();
}
function updatePollReadout() {
  const rows = pollView?.rows || [], index = rows.findIndex(r => r.date === ui.date), row = rows[index];
  $('date-prev').disabled = index <= 0; $('date-next').disabled = index < 0 || index >= rows.length - 1;
  $('poll-date').value = Math.max(0, index);
  $('poll-date').setAttribute('aria-valuetext', row ? `${row.date}, trend per parti i läsrutan` : 'Trend saknas');
  $('poll-readout').replaceChildren();
  if (!row) {
    $('poll-readout').append(el('p', 'Ingen trend med minst två institut i intervallet.'));
    $('date-value').textContent = 'Datum saknas';
    $('date-value').setAttribute('aria-label', 'Datum saknas · återställ till senaste trenddatum');
    $('selected-date-table').replaceChildren(el('p', 'Trend saknas.', 'empty'));
    renderOpinionChange(null);
    if(typeof renderSectionInsights === 'function')renderSectionInsights();
    return;
  }
  $('date-value').textContent = row.date;
  $('date-value').setAttribute('aria-label', `${row.date} · återställ till senaste trenddatum`);
  $('poll-crosshair')?.setAttribute('x1', pollView.x(row.date));
  $('poll-crosshair')?.setAttribute('x2', pollView.x(row.date));
  $('poll-readout').append(el('strong', `${row.date} · 30-dagarstrend`));
  const values = el('div', undefined, 'readout-values');
  parties().filter(isPartyVisible).forEach(c => values.append(el('span', `${c}: ${row.houses?.[c] >= 2 ? fmt(row.shares?.[c]) + ' % · ' + row.houses[c] + ' institut' : '– (saknas)'}`)));
  $('poll-readout').append(values);
  $('selected-date-table').replaceChildren(table(`${row.date} · valt trenddatum`, ['Parti', 'Trend %', 'Institut'], parties().filter(isPartyVisible).map(c => [brand(c).name, row.houses?.[c] >= 2 ? fmt(row.shares?.[c]) : '–', row.houses?.[c] ?? '–'])));
  renderOpinionChange(row);
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
}
function opinionLegend(entries) {
  const list = el('ul', undefined, 'unit-legend opinion-legend');
  entries.forEach(([shape, text]) => {
    const item = el('li'), key = el('span', undefined, 'dot-track');
    key.setAttribute('aria-hidden', 'true');
    key.append(el('span', undefined, shape));
    item.append(key, el('span', text)); list.append(item);
  });
  return list;
}
/* WP1 item 5 (P2): one curated, verified poll (evidence.poll) as dot + whisker with the institute's own margins.
   Source, fieldwork, sample, method and limitations are visible text, not a tooltip. */
function renderPollCurated() {
  const host = $('poll-curated'), poll = evidence?.poll;
  if (!host) return;
  host.replaceChildren();
  if (!poll?.shares) return;
  const codes = parties().filter(c => isPartyVisible(c) && c in poll.shares);
  const top = Math.max(10, ...codes.map(c => (poll.shares[c] ?? 0) + (poll.margins?.[c] ?? 0)));
  const max = Math.ceil(top / 10) * 10;
  const ticks = Array.from({length: max / 10 + 1}, (_, i) => ({value: i * 10, label: `${i * 10}${i * 10 === max ? ' %' : ''}`}));
  const head = el('div', undefined, 'subheading');
  head.append(el('h3', poll.title || 'Kontrollerad enskild mätning'), el('span', `En mätning · fältarbete ${poll.fieldwork || 'saknas'}`, 'meta'));
  const legend = opinionLegend([['dot-mark is-solid', 'Andel'], ['dot-whisker', 'Institutets felmarginal (pp)'], ['dot-ref', '4 %-spärren']]);
  const scale = dotScale(codes.map(c => { const v = poll.shares[c], m = poll.margins?.[c];
    return {key: c, code: c, label: brand(c).name, value: v, lo: finite(v) && finite(m) ? v - m : null, hi: finite(v) && finite(m) ? v + m : null}; }),
    {min: 0, max, ref: 4, refLabel: '4 %', ticks, unit: '%', key: 'opinion|novus'});
  codes.forEach(c => { const m = poll.margins?.[c], v = scale.querySelector(`.dot-row[data-row="${c}"] .dot-value`);
    if (v && finite(m)) v.append(el('span', ` ±${fmt(m)} pp`, 'dot-delta')); });
  const facts = el('dl', undefined, 'poll-facts');
  [['Urval', poll.sample], ['Metod', poll.method], ['Övrigt', poll.other], ['Begränsningar', poll.limitations]].forEach(([k, v]) => { if (v) facts.append(el('dt', k), el('dd', v)); });
  const foot = el('p', `Källa: ${poll.source_name || 'saknas'} · publicerad ${day(poll.source_date)} · kontrollerad ${day(poll.verified_at)} `, 'meta');
  if (poll.url) foot.append(safeLink('Originalrapport ↗', poll.url));
  host.append(head, legend, scale, facts, foot);
}
/* WP1 item 4 (P1): dumbbell from the latest election on or before the read date (◆) to the trend on that date (●),
   one shared 0–max scale, the 4 % riksdag threshold as the reference line. Re-rendered with the date slider. */
function renderOpinionChange(row) {
  const host = $('opinion-change');
  if (!host) return;
  host.replaceChildren();
  const base = (context?.elections || []).filter(e => e.date && row && e.date <= row.date).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  if (!row || !base) return;
  const codes = parties().filter(isPartyVisible);
  const trend = c => row.houses?.[c] >= 2 && finite(row.shares?.[c]) ? row.shares[c] : null;
  const top = Math.max(10, ...codes.flatMap(c => [trend(c), base.shares?.[c]]).filter(finite));
  const max = Math.ceil(top / 10) * 10;
  const ticks = Array.from({length: max / 10 + 1}, (_, i) => ({value: i * 10, label: `${i * 10}${i * 10 === max ? ' %' : ''}`}));
  const head = el('div', undefined, 'subheading opinion-change-head');
  head.append(el('h3', `Sedan valet ${base.year}`));
  const legend = opinionLegend([['dot-mark is-ref', `Valresultat ${base.date}`], ['dot-mark is-solid', `30-dagarstrend ${row.date}`], ['dot-ref', '4 %-spärren']]);
  const scale = dotScale(codes.map(c => ({key: c, code: c, label: brand(c).name, value: trend(c), ref: finite(base.shares?.[c]) ? base.shares[c] : null})),
    {min: 0, max, ref: 4, refLabel: '4 %', ticks, unit: '%', key: 'opinion|change'});
  scale.classList.add('is-dumbbell');
  const pos = v => 100 * Math.max(0, Math.min(max, v)) / max;
  codes.forEach(c => {
    const line = scale.querySelector(`.dot-row[data-row="${c}"]`), a = base.shares?.[c], b = trend(c);
    if (!line || !finite(a) || !finite(b)) return;
    const link = fxMark(el('span', undefined, 'dumbbell-link'), c);
    link.style.left = `${pos(Math.min(a, b))}%`; link.style.width = `${Math.abs(pos(b) - pos(a))}%`;
    line.querySelector('.dot-track').prepend(link);
    const d = b - a;
    line.querySelector('.dot-value').append(el('span', ` ${d > 0 ? '+' : d < 0 ? '−' : '±'}${fmt(Math.abs(d))} pp`, 'dot-delta'), el('span', ` mot valet ${base.year} (${fmt(a)} %)`, 'sr-only'));
  });
  host.append(head, legend, scale, el('p', 'Förändringen anges i procentenheter (pp) och jämför en trend (minst två institut) med ett officiellt valresultat; den är inte en prognos och saknar felmarginal här.', 'meta'));
}
function renderLatestPolls(polls) {
  const ordered = [...polls].sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
  const codes = parties().filter(isPartyVisible);
  const rows = ordered.slice(-12).reverse().map(p => {
    const prior = p.kind === 'exit_poll' ? null : ordered.filter(q => q.kind !== 'exit_poll' && (q.house || q.company) === (p.house || p.company) && q.date < p.date).at(-1);
    return [p.date, `${p.company === p.house ? p.house : (p.company || '–') + ' / ' + (p.house || '–')}${p.kind === 'exit_poll' ? ' · vallokal, ej trend' : ''}`, ...codes.map(c => {
      const value = p.shares?.[c], delta = finite(value) && finite(prior?.shares?.[c]) ? value - prior.shares[c] : null;
      return `${fmt(value)}${finite(value) ? ' %' : ''} / ${finite(delta) ? (delta >= 0 ? '+' : '') + fmt(delta) + ' pp' : '–'}`;
    }), p.sample ?? '–', `${p.from || '–'}–${p.to || '–'}${p.approx_period ? ' · ungefärlig' : ''}`, p.uncertain ?? '–', safeLink('Mätkälla', p.url || state?.sources?.polls?.url)];
  });
  $('latest-polls').replaceChildren(table('Senaste 12 publicerade mätningar · stöd / delta mot tidigare datum från samma institut, ej vallokal', ['Publicerad', 'Company / house / typ', ...codes, 'Urval', 'Fältperiod', 'Osäkra %', 'Källa'], rows));
}

/* WP1 item 3 (W1): one recorded vote as 349 seats — nej in party colour (lrgen order) up to the 175 rule, then ja,
   avstår and frånvarande as neutral outlines. Party rows are used only when they sum to the recorded nej total. */
function voteStrip(event) {
  const t = event.totals, pv = event.party_votes || {}, threshold = context?.rules?.threshold ?? 175;
  const noParts = parties().filter(c => finite(pv[c]?.no) && pv[c].no > 0).map(c => ({n: pv[c].no, code: c, style: 'solid'}));
  const exact = noParts.reduce((n, s) => n + s.n, 0) === t.no;
  const segments = [...(exact ? noParts : [{n: t.no, style: 'solid', label: 'Nej'}]),
    {n: t.yes, style: 'hollow', label: 'Ja'}, {n: t.abstain, style: 'dashed', label: 'Avstår'}, {n: t.absent, style: 'empty', label: 'Frånvarande'}];
  const box = el('div', undefined, 'vote-strip');
  box.append(unitStrip(segments.map(s => s.code ? {...s, label: `Nej ${brand(s.code).name}`} : s), 349,
    {rule: threshold, ruleLabel: `${threshold} nej förkastar`, legend: false, key: `power|vote|${day(event.date)}`}));
  const legend = el('p', undefined, 'rejection-legend meta');
  legend.setAttribute('aria-hidden', 'true');
  legend.append(el('span', exact ? 'Nej i partifärg' : 'Nej (partifördelning saknas)'), el('span', undefined, 'unit-swatch is-hollow'), el('span', 'ja'),
    el('span', undefined, 'unit-swatch is-dashed'), el('span', 'avstår'), el('span', undefined, 'unit-swatch is-empty'), el('span', 'frånvarande'));
  legend.querySelectorAll('.unit-swatch').forEach(s => fxMark(s, null));
  box.append(legend);
  return box;
}
function renderPower() {
  $('timeline').replaceChildren();
  const events = formationEvents().sort((a, b) => a.date.localeCompare(b.date));
  if (!events.length) $('timeline').append(el('li', 'Daterade primärkällor saknas. Inga händelser antas.', 'empty'));
  events.forEach(event => {
    const li = el('li', undefined, event.scheduled ? 'scheduled' : '');
    const time = el('time', /^\d{4}-\d{2}-\d{2}$/.test(event.date) ? event.date : stamp(event.date)); time.dateTime = event.date;
    if (event.kind === 'speaker') li.append(el('span', 'Talmansprocess', 'evidence-badge'));
    li.append(time, el('h4', `${event.scheduled ? 'Planerad · ' : ''}${event.title}`), el('p', event.text));
    if (event.candidate) li.append(el('p', `Kandidat: ${event.candidate}`, 'meta'));
    if (event.totals) li.append(el('p', `Ja ${event.totals.yes} · nej ${event.totals.no} · avstår ${event.totals.abstain} · frånvarande ${event.totals.absent}`, 'meta'));
    if (event.totals) li.append(voteStrip(event));
    li.append(sourceChip(event.source));
    if (event.vote_source) li.append(sourceChip(event.vote_source,'Kammarens röstprotokoll'));
    if (event.party_votes) {
      const details = el('details');
      details.append(el('summary', 'Röster per parti'), table(`${day(event.date)} · dokumenterade partiröster`, ['Parti', 'Ja', 'Nej', 'Avstår', 'Frånvarande'], parties().filter(c => event.party_votes[c] && isPartyVisible(c)).map(c => { const v = event.party_votes[c]; return [brand(c).name, v.yes, v.no, v.abstain, v.absent]; })));
      li.append(details);
    }
    $('timeline').append(li);
  });
  const seats = liveSeats(), codes = parties();
  $('seats-source').replaceChildren(sourceBox(state?.sources?.riksdag,'seats'));
  $('seat-table').replaceChildren(table('Tjänstgörande mandat · ' + selectionLabel(), ['Parti', 'Mandat'], codes.filter(isPartyVisible).map(c => [brand(c).name, seats?.[c] ?? '–'])));
  $('vote-controls').replaceChildren();
  codes.forEach(code => {
    const label = el('label'), name = el('span', `${code} · ${seats?.[code] ?? '–'} mandat`), select = el('select');
    select.id = `vote-${code}`; select.dataset.voteParty = code; label.htmlFor = select.id;
    [['unset', 'Ej valt'], ['yes', 'Ja'], ['no', 'Nej'], ['abstain', 'Avstår']].forEach(([value, text]) => { const option = el('option', text); option.value = value; select.append(option); });
    select.value = ui.votes[code] || 'unset'; select.disabled = !seats;
    select.setAttribute('aria-label', `${brand(code).name}: välj röst, ${seats?.[code] ?? 'saknade'} mandat`);
    select.title = 'Dubbelklick, Backsteg/Delete eller långtryck återställer till Ej valt';
    select.addEventListener('change', () => { ui.votes[code] = select.value; updateVotes(); });
    resettable(select, null, () => { ui.votes[code] = 'unset'; const current = $('vote-' + code); if(current)current.value = 'unset'; updateVotes(); });
    label.append(name, select); $('vote-controls').append(label);
  });
  const seatTotal = seats ? Object.values(seats).reduce((n, v) => n + v, 0) : 0, vacantSeats = CHAMBER_SEATS - seatTotal;
  if (!seats || !validSeatTotal(seatTotal)) unavailable($('seat-chart'), 'Ingen komplett verifierad mandatlista (335–349 tjänstgörande). Ingen halvcirkel ritas.');
  else {
    const width = Math.min(640,$('seat-chart').clientWidth || 560);
    const svg = hemicycle(seats, codes, {width, visible: isPartyVisible});
    $('seat-chart').replaceChildren(svg);
    const legend = el('div', undefined, 'legend');
    codes.filter(isPartyVisible).forEach(c => { const b = partyButton(c); b.append(el('span', `${c} ${seats[c] || 0}`)); legend.append(b); });
    if (vacantSeats > 0) legend.append(el('span', `Vakant ${vacantSeats}`, 'meta'));
    $('seat-chart').append(legend,el('p',`${codes.filter(isPartyVisible).reduce((sum,c)=>sum+(seats[c] || 0),0)} av kammarens 349 mandat visas${vacantSeats ? ` (${vacantSeats} tillfälligt vakant i registret)` : ''} · ${selectionLabel()}. Positionerna och nämnaren ändras inte av filtret.`,'meta'));
  }
  updateVotes(); applySelection();
}
function updateVotes() {
  const seats = liveSeats(), seatTotal = seats ? Object.values(seats).reduce((s, n) => s + n, 0) : 0, vacantSeats = CHAMBER_SEATS - seatTotal;
  if (!seats || !validSeatTotal(seatTotal)) {
    $('vote-result').textContent = 'Beräkning saknas utan verifierad mandatlista.';
    if(typeof renderSectionInsights === 'function')renderSectionInsights();
    return;
  }
  const totals = { yes: 0, no: 0, abstain: 0 }, missing = [];
  Object.entries(seats).forEach(([code, n]) => { if (ui.votes[code] && ui.votes[code] !== 'unset') totals[ui.votes[code]] += n; else if (n > 0) missing.push(code); });
  $('vote-result').textContent = `Ja ${totals.yes} · nej ${totals.no} · avstår ${totals.abstain}${vacantSeats ? ` · vakant ${vacantSeats}` : ''}. ${missing.length ? `Ofullständigt: välj ${missing.join(', ')}. Inget godkännande antas.` : totals.no >= 175 ? 'Förslaget förkastas: minst 175 nej.' : 'Förslaget går igenom i denna beräkning: färre än 175 nej.'}`;
  if (!missing.length) {
    const switches = totals.no >= 175 ? totals.no - 174 : 175 - totals.no;
    $('vote-result').textContent += ` ${switches} ${switches === 1 ? 'ledamot måste' : 'ledamöter måste'} byta mellan nej och icke-nej för att ändra detta utfall.`;
  }
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
}

function archiveStats(items) {
  return Object.keys(OUTLETS).map(key => {
    const list = items.filter(item => item.source === key);
    return { key, total: list.length, counts: Object.fromEntries(parties().map(c => [c, list.filter(item => item.parties?.includes(c)).length])) };
  });
}
const newsHeatSteps = [[0, '0 %'], [5, '≤5 %'], [10, '≤10 %'], [20, '≤20 %'], [30, '≤30 %'], [40, '≤40 %'], [Infinity, '>40 %']];
function newsHeatCell(share, detail) {
  const cell = el('div', undefined, 'heat-cell');
  cell.append(el('strong', finite(share) ? `${fmt(share, 0)} %` : '–', 'metric'), el('div', detail, 'meta'));
  if (finite(share)) cell.dataset.seq = String(newsHeatSteps.findIndex(([limit]) => share <= limit));
  return cell;
}
/* Key for a --seq-0…6 heatmap; the swatches are decorative because every cell prints its value. */
function heatLegend(note, labels) {
  const legend = el('div', undefined, 'heat-legend'), steps = el('ol', undefined, 'heat-steps');
  steps.setAttribute('aria-hidden', 'true');
  labels.forEach((text, index) => {
    const li = el('li'); li.dataset.seq = String(index);
    li.append(el('span', undefined, 'heat-swatch'), el('span', text)); steps.append(li);
  });
  legend.append(el('p', note, 'meta'), steps);
  return legend;
}
function renderVisibility() {
  const archive = state?.archive, codes = parties().filter(isPartyVisible), items = archive?.items || [];
  if (!archive?.started_at) {
    unavailable($('mentions-chart'), 'Arkivet har inte börjat samla observerade rubriker ännu.');
    unavailable($('daily-chart'), 'Dagliga observationer saknas. Ingen historisk bevakning antas.');
    $('mentions-table').replaceChildren(el('p', 'Arkivdata saknas.', 'empty'));
    $('daily-table').replaceChildren(el('p', 'Arkivdata saknas.', 'empty'));
    $('archive-note').textContent = 'Arkivet växer endast medan insamlaren körs.'; return;
  }
  // One outlet × party matrix on the shared neutral ramp; the reference row is the opinion trend, a different measure.
  const stats = archiveStats(items), headers = codes.map(code => {
    const button = partyButton(code, `Välj ${brand(code).name} (${code})`);
    button.dataset.focusKey = `news:matrix:party:${code}`;
    button.append(el('span', code));
    return button;
  });
  const label = (name, detail) => { const node = el('div'); node.append(el('strong', name), el('div', detail, 'meta')); return node; };
  const rows = stats.map(s => [label(OUTLETS[s.key], `${s.total} ${s.total === 1 ? 'rubrik' : 'rubriker'}`),
    ...codes.map(code => newsHeatCell(s.total ? 100 * s.counts[code] / s.total : null, s.total ? `${s.counts[code]} av ${s.total}` : 'inga rubriker'))]);
  rows.push([label('Opinion', '30-dagarstrend'), ...codes.map(code => { const t = latestTrend(code); return newsHeatCell(t?.shares?.[code] ?? null, t?.date || 'saknas'); })]);
  const matrix = table('Redaktion × parti · andel arkiverade politikrubriker som nämner partiet. Sista raden är opinionen, ett annat mått.', ['Redaktion', ...headers], rows);
  matrix.dataset.focusKey = 'news:matrix';
  matrix.dataset.newsMatrix = '';
  matrix.querySelector('tbody tr:last-child').classList.add('is-reference');
  $('mentions-chart').replaceChildren(matrix, heatLegend('Starkare ton = större andel; skalan står nedan. En rubrik kan nämna flera partier, så en rad kan summera till mer än 100 %.', newsHeatSteps.map(([, text]) => text)));
  $('mentions-table').replaceChildren(table('Arkiverade politikrubriker · en rubrik räknas högst en gång per parti', ['Redaktion', 'Parti', 'Omnämnanden', 'Alla rubriker', 'Rubrikandel %', 'Trend %', 'Trenddatum'], stats.flatMap(s => codes.map(c => { const t = latestTrend(c); return [OUTLETS[s.key], brand(c).name, s.counts[c], s.total, fmt(s.total ? 100 * s.counts[c] / s.total : null), fmt(t?.shares?.[c]), t?.date || '–']; }))));
  renderDaily(archive);
  $('archive-note').textContent = `Insamling började ${stamp(archive.started_at)}. Dag = first_seen_at, första insamlingsdatum, inte publiceringsdatum. Behålls högst ${archive.days || 60} dagar / ${archive.max_items || 10000} rubriker; växer bara medan processen körs. Saknad observationsdag visas som lucka, inte noll.${archive.error ? ' Arkivfel: ' + archive.error : ''}`;
  applySelection();
}
function renderDaily(archive) {
  const observed = archive.observed_days || {}, codes = parties().filter(isPartyVisible);
  const knownDates = [...new Set([...Object.keys(observed), ...(archive.items || []).map(i => day(i.first_seen_at))])].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (!knownDates.length) {
    unavailable($('daily-chart'), 'Inga observerade insamlingsdagar ännu.');
    $('daily-table').replaceChildren(el('p', 'Dagliga observationer saknas.', 'empty')); return;
  }
  const dates = [];
  for (let d = knownDates[0]; d <= knownDates.at(-1) && dates.length < 366; d = shiftDay(d, 1)) dates.push(d);
  const rowData = [], charts = el('div', undefined, 'news-grid'),outlets = Object.keys(OUTLETS);
  const panels = outlets.map(key => {
    const panel=el('div',undefined,'chart-scroll');panel.tabIndex=0;panel.setAttribute('role','region');
    panel.setAttribute('aria-label',`${OUTLETS[key]} · insamlingsdagar · diagram som kan rullas i sidled`);
    panel.dataset.focusKey=`daily-chart:${key}`;return panel;
  });
  charts.append(...panels);$('daily-chart').replaceChildren(charts);
  outlets.forEach((key,index) => {
    const width = Math.max(panels[index].clientWidth || 340,66 + dates.length * 46);
    const cellWidth = Math.min(52,(width - 66) / dates.length),height = 110 + codes.length * 48;
    const svg = chart(width, height, `${OUTLETS[key]} · dagliga omnämnanden`, 'Varje kolumn är första insamlingsdag. Streckad ruta är saknad observation; siffra är rubrikandel i procent. En enda insamlingsdag är ett giltigt underlag, inte en historisk trend.');
    svg.style.width=`${width}px`;
    svg.append(svgEl('text', { x: 8, y: 22 }, OUTLETS[key]));
    dates.forEach((date, j) => {
      const list = (archive.items || []).filter(i => i.source === key && day(i.first_seen_at) === date);
      const hasObservation = observed[date]?.includes(key);
      codes.forEach((c, i) => {
        const count = list.filter(item => item.parties?.includes(c)).length;
        const value = hasObservation && list.length ? 100 * count / list.length : null;
        const x = 50 + j * cellWidth, y = 42 + i * 48;
        const alpha = finite(value) ? .15 + .85 * value / 100 : 1;
        const rect = svgEl('rect', { x, y, width: cellWidth - 2, height: 44, fill: finite(value) ? brand(c).color : 'var(--soft)', 'fill-opacity': alpha, stroke: hasObservation ? 'var(--line)' : 'var(--control-line)', 'stroke-dasharray': hasObservation ? 'none' : '3 3' });
        selectableSvg(rect, c, `${date}, ${c}: ${hasObservation ? count + '/' + list.length + ' rubriker, ' + fmt(value) + ' procent' : 'Ingen observation'}. Välj parti.`);
        rect.append(svgEl('title', {}, `${date}, ${c}: ${hasObservation ? count + '/' + list.length + ' rubriker, ' + fmt(value) + ' %' : 'Ingen observation'}`)); svg.append(rect);
        svg.append(svgEl('text', { x: x + cellWidth / 2, y: y + 27, 'text-anchor': 'middle', 'pointer-events': 'none', 'aria-hidden': 'true', style: `fill:${finite(value) && /^#[0-9a-f]{6}$/i.test(brand(c).color) ? readableInk(brand(c).color, alpha) : 'var(--ink)'}` }, finite(value) ? fmt(value, 0) : '–'));
        if (j === 0) svg.append(svgEl('text', { x: 8, y: y + 27 }, c));
        rowData.push([date, OUTLETS[key], brand(c).name, hasObservation ? 'Observerad' : 'Lucka', hasObservation ? count : '–', hasObservation ? list.length : '–', fmt(value)]);
      });
    });
    svg.append(svgEl('text', { x: 50, y: height - 22, class: 'axis-text' }, dates[0]), svgEl('text', { x: width - 8, y: height - 4, 'text-anchor': 'end', class: 'axis-text' }, dates.at(-1)));
    panels[index].append(svg);
  });
  $('daily-table').replaceChildren(table('Dagliga observationer per första insamlingsdag, redaktion och parti', ['Insamlingsdag', 'Redaktion', 'Parti', 'Status', 'Omnämnanden', 'Alla rubriker', 'Andel %'], rowData));
}
function renderNews() {
  $('news-data').replaceChildren();
  Object.entries(OUTLETS).forEach(([key, name]) => {
    const source = state?.sources?.[key], column = el('div',undefined,'news-edition');
    column.id = `news-${key}`;
    column.tabIndex = -1;
    column.setAttribute('role','region');
    column.setAttribute('aria-labelledby',`news-${key}-title`);
    const heading = el('h3',source?.name || name);
    heading.id = `news-${key}-title`;
    const masthead = el('div',undefined,'news-edition-header');
    masthead.append(heading,el('p',undefined,'news-count'));
    column.append(masthead,sourceBox(source,`news-${key}`));
    const items = source?.data?.items || [];
    const list = el('ul', undefined, 'headlines'), more = el('details', undefined, 'news-more'), moreList = el('ul', undefined, 'headlines');
    more.dataset.focusKey = `news:${key}:more`;
    more.append(el('summary'), moreList);
    items.forEach((item, index) => {
      const li = el('li');
      li.dataset.order = index;
      li.dataset.mentionedParties = (item.parties || []).join(' ');
      const article = el('article',undefined,'news-clipping');
      const dateline = el('div',undefined,'news-dateline');
      const hasDate = item.published_at && Number.isFinite(Date.parse(item.published_at));
      const published = el(hasDate ? 'time' : 'span',hasDate ? `Publicerad ${stamp(item.published_at)}` : 'Publiceringsdatum saknas');
      if(hasDate)published.dateTime = item.published_at;
      // 'okänd' = the source did not label the text type, so nothing is claimed; null = never classified.
      if (item.genre !== 'okänd') {
        const genre = el('span',item.genre ? item.genre[0].toUpperCase() + item.genre.slice(1) : 'Texttyp ej klassificerad','news-genre');
        if(!item.genre)genre.classList.add('is-unknown');
        dateline.append(genre);
      }
      dateline.append(published);
      const headline = el('h4',undefined,'news-headline'),link = safeLink(item.title, item.url);
      link.dataset.focusKey = `news:${key}:${item.url}:open`;
      link.dataset.sourceAction = `Läs hos ${name}`;
      headline.append(link);
      article.append(dateline,headline);
      const chips = el('div', undefined, 'news-chips');
      parties().filter(code => item.parties?.includes(code)).forEach(code => {
        const button = el('button', code); button.type = 'button'; partyAttrs(button, code);
        button.style.setProperty('--party-color',brand(code).color);
        button.style.setProperty('--party-outline',brand(code).outline);
        button.dataset.focusKey = `news:${key}:${item.url}:party:${code}`;
        button.setAttribute('aria-label', `Välj ${brand(code).name}, omnämnt i rubriken`);
        button.addEventListener('click', () => selectParty(code, partyScopeOf(button)));
        chips.append(button);
      });
      article.append(chips);li.append(article);list.append(li);
    });
    const empty = el('p', source?.data ? 'Inga rubriker i valt partiurval.' : 'Nyhetsunderlag saknas.', 'empty news-empty');
    column.append(list, more, empty);
    $('news-data').append(column);
  });
  applySelection(); applyNewsFilter();
}
/* Each edition: lead + 4 headlines open, up to 25 behind a native <details> — folded items stay searchable,
   focusLocation() opens it, and renderAll() restores it by focus key. Items are re-sorted by feed order on every call. */
function applyNewsFilter() {
  $('news-data').querySelectorAll('.news-edition').forEach(column => {
    const [list, moreList] = column.querySelectorAll('.headlines'), more = column.querySelector('.news-more');
    let shown = 0;
    [...column.querySelectorAll('.headlines > li')].sort((a, b) => a.dataset.order - b.dataset.order).forEach(item => {
      const matches = !selectedPartyCodes().length || item.dataset.mentionedParties.split(' ').some(isPartyVisible);
      item.hidden = !matches || shown >= 25;
      if (!item.hidden) shown++;
      item.classList.toggle('lead-story',!item.hidden && shown === 1);
      (!item.hidden && shown > 5 ? moreList : list).append(item);
    });
    more.hidden = shown <= 5;
    more.firstChild.textContent = `Visa ${shown - 5} ${shown - 5 === 1 ? 'rubrik' : 'rubriker'} till`;
    column.querySelector('.news-party-strip')?.remove();
    if (shown) column.append(newsPartyStrip([...column.querySelectorAll('.headlines li:not([hidden])')], column.id));
    const empty = column.querySelector('.news-empty');
    if (empty) empty.hidden = shown > 0;
    column.querySelector('.news-count').textContent = `${shown} ${shown === 1 ? 'rubrik' : 'rubriker'} · ${selectionLabel()}`;
  });
  queueSiteSearch();
}
function mediaReportError(report, kind) {
  if (!report || typeof report.id !== 'string' || !/^[a-z0-9-]+$/.test(report.id) ||
      !['label','scope','method','note'].every(key => typeof report[key] === 'string' && report[key].trim()) ||
      typeof report.source?.name !== 'string' || !report.source.name.trim() ||
      !safeLink('',report.source?.url).hasAttribute('href')) return 'Rapportens identitet, metod eller källa är ogiltig.';
  const today = new Date().toISOString().slice(0,10);
  if (!evidenceDayValid(report.from) || !evidenceDayValid(report.to) || report.from > report.to || report.to > today ||
      (report.published_at !== null && (!evidenceDayValid(report.published_at) ||
        report.published_at < report.to || report.published_at > today))) return 'Rapportens mätperiod eller publiceringsdatum är ogiltigt.';
  if (kind === 'editorial' && (!Number.isSafeInteger(report.sample_size) || report.sample_size <= 0)) return 'Rapportens textunderlag saknas eller är ogiltigt.';
  const groups = kind === 'editorial' ? [report.parties,report.leaders] : [report.rows];
  for (const [index,rows] of groups.entries()) {
    if (!Array.isArray(rows) || !rows.length) return 'Rapportens aktörsrader saknas.';
    const names = new Set();
    for (const row of rows) {
      if (!row || !CODES.includes(row.party) || (row.name !== undefined && (typeof row.name !== 'string' || !row.name.trim())) ||
          (row.note !== undefined && typeof row.note !== 'string') ||
          (kind === 'editorial' && index === 1 && !row.name)) return 'Rapporten har en okänd aktör eller partitillhörighet.';
      const key = `${row.party}:${row.name || ''}`;
      if (names.has(key)) return 'Rapporten har dubbla aktörsrader.';
      names.add(key);
      if (row.value === null) {
        if (typeof row.note !== 'string' || !row.note.trim()) return 'En saknad observation behöver en förklaring.';
      } else if (kind === 'editorial' ? !finite(row.value) || row.value < 0 || row.value > 100
        : !Number.isSafeInteger(row.value) || row.value < 1) return 'Rapportens procenttal eller indexplacering är ogiltig.';
    }
  }
  return '';
}
function mediaSpendingError(pack) {
  const text = value => typeof value === 'string' && value.trim();
  const today = new Date().toISOString().slice(0,10);
  if (!pack || pack.schema_version !== 1 || !evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > today ||
      !text(pack.method) || !Array.isArray(pack.reports) || !pack.reports.length ||
      !Array.isArray(pack.platforms) || !pack.platforms.length)
    return 'Annonsunderlagets version, granskningsdatum eller rapporter saknas eller är ogiltiga.';
  if (typeof economicSourcesValid !== 'function') return 'Källkontrollen kunde inte laddas. Ladda om sidan.';
  const sources = rows => economicSourcesValid(rows) && rows.every(row => !row.date || row.date <= pack.reviewed_at);
  const ids = new Set(['accounts']);
  for (const report of pack.reports) {
    if (!report || typeof report.id !== 'string' || !/^[a-z0-9-]+$/.test(report.id) || ids.has(report.id) ||
        !['estimate','budget'].includes(report.basis) ||
        !['label','period','scope','method','limit','publication_note'].every(key => text(report[key])) ||
        !Number.isInteger(report.year) || report.year < 1900 || report.year > Number(pack.reviewed_at.slice(0,4)) ||
        !sources(report.sources)) return 'En annonsrapport har ogiltig identitet, beloppstyp, omfattning eller källa.';
    ids.add(report.id);
    const undated = report.from === null && report.to === null;
    if ((report.basis === 'estimate' && undated) || (!undated &&
        (!evidenceDayValid(report.from) || !evidenceDayValid(report.to) || report.from > report.to ||
          report.to > pack.reviewed_at || Number(report.to.slice(0,4)) !== report.year)) ||
        (report.published_at !== null && (!evidenceDayValid(report.published_at) || report.published_at > pack.reviewed_at ||
          (report.basis === 'estimate' && report.published_at < report.to))))
      return 'Rapportens period eller publiceringsdatum är ogiltigt. Budgetperioder antas inte från ett artikeldatum.';
    if (!Array.isArray(report.rows) || report.rows.length !== CODES.length ||
        !CODES.every(code => report.rows.filter(row => row?.party === code).length === 1))
      return 'Rapporten behöver en unik rad för varje riksdagsparti, även när belopp saknas.';
    for (const row of report.rows) {
      if ((row.value_sek === null ? !text(row.note) : !finite(row.value_sek) || row.value_sek < 0) ||
          (row.note !== undefined && !text(row.note)))
        return 'Ett annonsbelopp eller förklaringen till en saknad uppgift är ogiltig.';
    }
  }
  const platforms = new Set();
  for (const platform of pack.platforms) {
    if (!platform || typeof platform.id !== 'string' || !/^[a-z0-9-]+$/.test(platform.id) || platforms.has(platform.id) ||
        !['name','change','archive','limit'].every(key => text(platform[key])) || !sources(platform.sources))
      return 'Underlaget om plattformsregler har ogiltig identitet, avgränsning eller källa.';
    platforms.add(platform.id);
  }
  return '';
}
function renderMediaSpending() {
  const pack = evidence?.media?.spending,host = $('media-spending-view'),select = $('media-spending-period');
  const status = $('media-spending-status'),platformHost = $('media-platforms'),error = mediaSpendingError(pack);
  select.disabled = !!error;$('media-spending-reset').disabled = !!error;
  if (error) {
    select.replaceChildren();status.textContent = error;
    host.replaceChildren(el('p',`${error} Saknas är inte noll kronor.`,'error'));
    platformHost.replaceChildren(el('p','Plattformsunderlaget kan inte verifieras.','error'));return;
  }
  const options = [...pack.reports,{id:'accounts',label:`Kommunikationspost · ${evidence?.economy?.year ?? 'år ej verifierat'}`}];
  if (JSON.stringify(options.map(row => [row.id,row.label])) !== JSON.stringify([...select.options].map(option => [option.value,option.textContent]))) {
    const selected = select.value;
    select.replaceChildren(...options.map(row => { const option = el('option',row.label);option.value = row.id;return option; }));
    if (options.some(row => row.id === selected)) select.value = selected;
  }
  const focus = host.contains(document.activeElement) || platformHost.contains(document.activeElement) ? captureDataFocus() : null;
  const open = host.querySelector('details')?.open || false,scroll = host.querySelector('.table-scroll')?.scrollLeft || 0;
  platformHost.replaceChildren(el('p',`Källkontroll ${pack.reviewed_at}. Ett arkiv är inte en garanti för fullständig historik.`,'meta'));
  pack.platforms.forEach(platform => {
    const article = el('article',undefined,'media-account');
    article.append(el('h5',platform.name),el('p',platform.change),el('p',platform.archive),el('p',platform.limit,'meta'));
    economicSources(article,platform.sources,`media:platform:${platform.id}`);platformHost.append(article);
  });
  const accounting = select.value === 'accounts',accounts = evidence?.economy;
  if (accounting && accountPackError(accounts)) {
    status.textContent = 'Bokförda kommunikationsposter kan inte jämföras.';
    host.replaceChildren(el('p',accountPackError(accounts),'error'));
    if (focus) restoreDataFocus(focus);return;
  }
  const report = accounting ? {
    id:'accounts',basis:'accounts',period:`Bokslutsår ${accounts.year}`,published_at:null,
    scope:'Riksorganisationernas centrala juridiska personer. Posternas innehåll skiljer sig; beloppen rangordnas inte.',
    method:accounts.method,limit:'Ingen gemensam annonsdefinition. Personalkostnader, kampanjmaterial och andra kostnader kan ligga i separata poster. Saknad post betyder inte noll kommunikation.',
    publication_note:'Årsredovisningarnas källhänvisningar och egna avgränsningar visas per parti.',
    rows:accounts.parties.map(row => ({...row,value_sek:row.year === accounts.year && row.comparison_scope === 'central_party' ? row.marketing_sek : null})),
    sources:[]
  } : pack.reports.find(row => row.id === select.value);
  const labels = {estimate:'Annonsestimat · inte reviderat utfall',budget:'Uppgiven valbudget · plan, inte utfall',accounts:'Bokförd post · olika definitioner'};
  const rows = report.rows.filter(row => isPartyVisible(row.party)).sort((a,b) => accounting ? a.party.localeCompare(b.party) :
    Number(finite(b.value_sek)) - Number(finite(a.value_sek)) || (b.value_sek ?? 0) - (a.value_sek ?? 0) || a.party.localeCompare(b.party));
  const known = rows.filter(row => finite(row.value_sek));
  const estimate = report.basis === 'estimate';
  const amount = (row,exact = false) => row.value_sek === null ? 'Ej verifierat' :
    `${estimate ? '≈ ' : ''}${exact ? money(row.value_sek) : `${(row.value_sek / 1e6).toLocaleString('sv-SE',{maximumFractionDigits:estimate ? 2 : 6})} mkr`}`;
  const max = Math.max(1,...report.rows.map(row => row.value_sek ?? 0));
  const lead = accounting ? `${known.length} av ${rows.length} valda partier har en verifierad post.` :
    known.length ? `Högst ${estimate ? 'estimat' : 'uppgiven budget'} i urvalet: ${known.filter(row => row.value_sek === known[0].value_sek).map(row => row.party).join(' / ')} · ${amount(known[0])}`
      : 'Inga verifierade belopp i valt partiurval.';
  const statusText = `${report.period} · ${selectionLabel()} · ${known.length} av ${rows.length} visade partier med belopp. Historiskt underlag.`;
  if (status.textContent !== statusText) status.textContent = statusText;
  host.replaceChildren(el('p',labels[report.basis],'eyebrow'),el('p',lead,'insight-value'),el('p',report.scope,'meta'));
  const figure = el('figure'),list = el('ul',undefined,'comparison-list');
  figure.setAttribute('aria-label',`${labels[report.basis]} · ${report.period}`);
  rows.forEach(row => {
    const item = el('li',undefined,`comparison-row${accounting ? ' media-rank-row' : ''}`);
    item.dataset.spendingParty = row.party;
    const button = partyButton(row.party,`${brand(row.party).name} · välj parti i Nyhetsbilden`);
    button.append(el('span',row.party));button.dataset.focusKey = `media:spending:${report.id}:${row.party}`;
    item.append(button);
    if (!accounting) item.append(row.value_sek === null ? el('span','Ingen stapel','meta') : comparisonBar(row.value_sek,0,max,row.party));
    item.append(el('strong',amount(row),'comparison-value metric'));list.append(item);
  });
  figure.append(list,el('figcaption',accounting ? 'Ingen gemensam skala: kostnadsposterna är olika avgränsade.' :
    `Gemensam skala 0–${money(max)}, även efter partifilter. ${estimate ? '≈ anger estimat; osäkerhetsintervall saknas.' : 'Uppgivna budgetar kan ha olika organisatorisk omfattning.'}`,'meta'));
  if (!rows.length) figure.append(el('p','Inga partier i detta urval.','empty'));
  host.append(figure,el('p','Annonsköp kan ingå i valbudget och bokförd kommunikation. Lägg inte ihop måtten. Kostnad bevisar inte räckvidd eller ändrade åsikter.','notice'));
  if (!accounting) {
    const source = safeLink(report.sources[0].name,report.sources[0].url,'source-chip');
    source.dataset.focusKey = 'media:spending:source';host.append(source);
  }
  const details = el('details'),summary = el('summary','Källor, exakta källvärden och luckor');
  details.dataset.focusKey = 'media:spending:details';details.open = open;summary.dataset.focusKey = 'media:spending:summary';
  details.append(summary,el('p',pack.method),el('p',report.method),el('p',report.limit,'notice'),el('p',report.publication_note,'meta'),
    el('p',`Period: ${report.period}. ${report.published_at ? `Publicerad ${report.published_at}. ` : ''}Källkontroll ${accounting ? accounts.reviewed_at : pack.reviewed_at}.`,'meta'));
  const grid = table(`${report.period} · ${labels[report.basis]}`,['Parti',estimate ? 'Källans estimat, SEK' : 'Källans belopp, SEK','Avgränsning / saknad uppgift'],
    rows.map(row => [brand(row.party).name,amount(row,true),row.note || report.scope]));
  grid.dataset.focusKey = 'media:spending:table';details.append(grid);
  if (accounting) rows.forEach(row => {
    const article = el('article',undefined,'media-account');
    article.append(el('h5',brand(row.party).name),el('p',`${row.entity}. ${row.note}`));
    economicSources(article,row.sources,`media:account:${row.party}`);details.append(article);
  }); else economicSources(details,report.sources,`media:spending:${report.id}`);
  host.append(details);grid.scrollLeft = scroll;
  if (focus) restoreDataFocus(focus);
}
function renderMediaHistory() {
  for (const kind of ['editorial','social']) {
    const select = $(`media-${kind}-period`),host = $(`media-${kind}-view`),status = $(`media-${kind}-status`);
    const reports = evidence?.media?.[kind];
    const error = !Array.isArray(reports) || !reports.length ? 'Inga källgranskade rapporter tillgängliga.'
      : reports.map(report => mediaReportError(report,kind)).find(Boolean) ||
        (new Set(reports.map(report => report.id)).size !== reports.length ? 'Rapporterna har dubbla identiteter.' : '');
    select.disabled = !!error;$(`media-${kind}-reset`).disabled = !!error;
    if (error) {
      select.replaceChildren();status.textContent = error;
      host.replaceChildren(el('p',`${error} Saknas är inte noll och inga värden antas.`,'error'));
      continue;
    }
    const ordered = [...reports].sort((a,b) => b.to.localeCompare(a.to));
    const wanted = ordered.map(report => report.id);
    if (wanted.join('|') !== [...select.options].map(option => option.value).join('|')) {
      const selected = select.value;
      select.replaceChildren(...ordered.map(report => { const option = el('option',report.label);option.value = report.id;return option; }));
      if (wanted.includes(selected)) select.value = selected;
    }
    const report = ordered.find(row => row.id === select.value),isNews = kind === 'editorial';
    const group = isNews ? $('media-editorial-actors').value : 'rows';
    const sourceRows = report[group],rows = sourceRows.filter(row => isPartyVisible(row.party))
      .sort((a,b) => (finite(a.value) ? 0 : 1) - (finite(b.value) ? 0 : 1) ||
        (finite(a.value) && finite(b.value) ? (isNews ? b.value - a.value : a.value - b.value) : 0));
    const known = rows.filter(row => finite(row.value));
    const formatValue = row => row.value === null ? 'Ej verifierat' : isNews
      ? `${row.value.toLocaleString('sv-SE',{maximumFractionDigits:20})} %` : `Plats ${row.value}`;
    const actor = row => row.name ? `${row.name} (${row.party})` : `${brand(row.party).name} (${row.party})`;
    status.textContent = `${report.from}–${report.to} · ${selectionLabel()} · ${known.length} av ${sourceRows.length} aktörer visas med verifierat värde.`;
    const open = host.querySelector('details')?.open || false,scroll = host.querySelector('.table-scroll')?.scrollLeft || 0;
    const unit = isNews ? 'Rapportens synlighetsandel · procent' : 'Källans indexplacering · lägre rangtal = högre placering';
    const lead = known.length ? `${isNews ? 'Störst andel' : 'Högst placerad'} i urvalet: ` +
      `${known.filter(row => row.value === known[0].value).map(actor).join(' / ')} · ${formatValue(known[0])}`
      : 'Inget verifierat värde för valt partiurval.';
    host.replaceChildren(el('p',unit,'eyebrow'),el('p',lead,'insight-value'),el('p',report.scope,'meta'));
    if (!isNews) host.append(el('p',report.note,'notice'));
    const figure = el('figure'),list = el('ul',undefined,'comparison-list');
    figure.setAttribute('aria-label',`${isNews ? 'Nyhetssynlighet' : 'Sociala indexplaceringar'} · ${report.label}`);
    rows.forEach(row => {
      const item = el('li',undefined,`comparison-row${isNews ? '' : ' media-rank-row'}`);
      item.dataset.mediaParty = row.party;item.dataset.mediaActor = row.name || row.party;
      const button = partyButton(row.party,`${actor(row)} · välj parti i Nyhetsbilden`);
      button.dataset.focusKey = `media:${kind}:${group}:${row.party}:${row.name || ''}`;
      button.append(el('span',row.name ? `${row.party} · ${row.name}` : row.party));
      item.append(button);
      if (isNews) item.append(row.value === null ? el('span','Ingen stapel','meta') : comparisonBar(row.value,0,100,row.party));
      item.append(el('strong',formatValue(row),'comparison-value metric'));
      list.append(item);
    });
    figure.append(list,el('figcaption',isNews
      ? 'Skala 0–100 %. Källans värden behålls vid filtrering. Partier och ledare har separata fördelningar, inte ett gemensamt totalmått.'
      : 'Placeringen gäller källans hela lista, inte bara aktörerna som visas här. Inga rangtal blir procent eller storleksstaplar.','meta'));
    if (!rows.length) figure.append(el('p','Urvalet saknar kartlagda aktörer i denna rapport.','empty'));
    host.append(figure);
    const source = safeLink(report.source.name,report.source.url,'source-chip');
    source.dataset.focusKey = `media:${kind}:source`;
    host.append(source);
    const details = el('details'),summary = el('summary','Metod, exakta värden och luckor');
    details.dataset.focusKey = `media:${kind}:details`;details.open = open;
    summary.dataset.focusKey = `media:${kind}:summary`;
    details.append(summary,el('p',report.method),el('p',report.note,'meta'),
      el('p',`Mätperiod ${report.from}–${report.to}. ${report.published_at ? `Publicerad ${report.published_at}.` : 'Exakt publiceringsdatum ej verifierat.'} ` +
        `Källkontroll ${day(evidence.media.reviewed_at)}.${isNews ? ` Rapportens totala underlag: cirka ${fmt(report.sample_size,0)} texter och eterinslag; detta är inte diagrammets oviktade procentnämnare.` : ''}`,'meta'));
    const grid = table(`${report.label} · ${unit}`,['Aktör',isNews ? 'Synlighetsandel %' : 'Källans placering','Avgränsning'],
      rows.map(row => [actor(row),row.value === null ? 'Ej verifierat' : row.value,row.note || 'Enligt rapportens aktör och metod.']));
    grid.dataset.focusKey = `media:${kind}:table`;details.append(grid);host.append(details);grid.scrollLeft = scroll;
  }
  renderMediaSpending();applySelection();queueSiteSearch();
}
/* WP1 item 9: which parties the visible headlines name — "n av N rubriker", one row per party, on a shared scale.
   A headline can name several parties, so the rows are not shares of a whole and are never stacked. */
function newsPartyStrip(items, key) {
  const root = el('div', undefined, 'news-party-strip'), total = items.length;
  const counts = parties().filter(isPartyVisible).map(code => [code, items.filter(li => li.dataset.mentionedParties.split(' ').includes(code)).length]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  root.append(el('p', counts.length ? `Partier i de ${total} rubrikerna` : `Inget parti nämns i de ${total} rubrikerna`, 'news-party-strip-title'));
  if (!counts.length) return root;
  const list = el('div', undefined, 'news-party-rows'); // no nested <li>: the harness counts `.headlines li`
  list.setAttribute('role', 'list');
  list.dataset.fx = 'wipe'; list.dataset.fxKey = `news|parties|${key}`;
  counts.forEach(([code, n]) => {
    const row = fxMark(el('div'), code), bar = el('span', undefined, 'news-party-bar');
    row.setAttribute('role', 'listitem');
    bar.append(el('span'));
    bar.firstChild.style.inlineSize = `${100 * n / total}%`;
    row.append(el('span', code, 'news-party-code'), bar, el('span', `${n} av ${total} rubriker`, 'news-party-n'));
    row.setAttribute('aria-label', `${brand(code).name}: ${n} av ${total} rubriker`);
    list.append(row);
  });
  root.append(list, el('p', 'En rubrik kan nämna flera partier.', 'meta'));
  return root;
}
/* WP1 item 10 (M1): one row per live source — age against its own max age (rule = the limit), plus status in words.
   The bar is capped at twice the limit; the exact age is always printed, so the cap never hides a value. */
function freshnessBoard(sources) {
  const root = el('div', undefined, 'freshness-board'), list = el('ol', undefined, 'freshness-rows');
  root.append(el('p', 'Källornas färskhet · varje stapel mäts mot källans egen gräns (streck)', 'freshness-board-title'));
  list.dataset.fx = 'wipe'; list.dataset.fxKey = 'method|freshness';
  Object.entries(sources).forEach(([key, source]) => {
    const maxAge = source?.max_age_seconds || 1800, fetched = Date.parse(source?.fetched_at), age = Date.now() - fetched;
    const valid = Number.isFinite(fetched) && age >= 0, stale = !valid || age > maxAge * 1000;
    const status = source?.error ? 'Källfel · äldre underlag' : !valid ? 'Ingen giltig hämtning' : stale ? `Äldre än ${Math.round(maxAge / 60)} min` : 'Inom gränsen';
    const minutes = valid ? Math.floor(age / 60000) : null;
    const ageText = minutes === null ? '–' : minutes < 120 ? `${minutes} min` : minutes < 2880 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} dygn`;
    const row = el('li', undefined, `freshness-row${source?.error || stale ? ' is-stale' : ''}`), bar = el('span', undefined, 'freshness-bar');
    const fill = el('span'); fill.style.inlineSize = valid ? `${Math.min(100, 50 * age / (maxAge * 1000))}%` : '0%';
    bar.append(fill, el('span', undefined, 'freshness-limit'));
    row.append(el('span', source?.name || key, 'freshness-name'), bar, el('span', ageText, 'freshness-age'), el('span', status, 'freshness-status'));
    row.setAttribute('aria-label', `${source?.name || key}: ${valid ? `hämtad för ${ageText} sedan` : 'ingen giltig hämtning'}, gräns ${Math.round(maxAge / 60)} min. ${status}.`);
    list.append(row);
  });
  root.append(list);
  return root;
}
function renderMethods() {
  $('source-list').replaceChildren(...Object.values(state?.sources || {}).map(sourceBox));
  if (state?.sources && Object.keys(state.sources).length) $('source-list').prepend(freshnessBoard(state.sources));
  $('source-list').append(el('p', `Regeringsstatus, tidslinje, valresultat och partifärger är manuellt granskade. Grundunderlag: ${context?.as_of || 'datum saknas'}. Regeringsstatus: ${context?.government?.verified_at || 'datum saknas'}. De uppdateras inte av insamlingsknappen.`, 'meta'));
  if (state?.cache_error) $('source-list').append(el('p', `Cachefel: ${state.cache_error}`, 'error'));
  $('licenses').replaceChildren();
  if (context?.color_source) $('licenses').append(safeLink(`Dokumenterade partifärger · ${day(context.color_source.retrieved_at)}`, context.color_source.url, 'source-chip'));
  if (context?.licenses?.length) $('licenses').append(table('Licenser och villkor för återanvänt material', ['Material', 'Licens', 'Anmärkning', 'Original'], context.licenses.map(license => [license.name, license.license || 'Licens ej angiven', license.note || '–', safeLink('Licens / original ↗', license.url)])));
  (context?.parties || []).forEach(p => {
    if (p.logo_source) $('licenses').append(safeLink(`${p.name} · symbolkälla · ${p.logo_source.license || 'licens se källa'}${p.logo_source.remote ? ' · extern bild' : ' · lokal bild'}`, p.logo_source.url, 'source-chip'));
  });
  $('policy-data').replaceChildren();
  (evidence?.parties || []).filter(p=>isPartyVisible(p.code)).forEach(p => {
    const article = el('article'); article.append(el('h3', p.name));
    (p.issues || []).forEach(issue => article.append(el('p', `${issue.dimension}: ${issue.text}`), safeLink(`${issue.source_name} · källdatum ${issue.source_date || 'saknas'} · manuellt kontrollerad ${issue.verified_at}`, issue.url, 'source-chip')));
    $('policy-data').append(article);
  });
  if (!evidence?.parties?.length) $('policy-data').append(el('p', 'Daterade sakfrågereferat saknas.', 'empty'));
}

/* WP1 item 12: date ribbon above the archive cards — points for dated items, a band for year ranges, on one year axis.
   Built only from date_label; an unparseable label is left out of the ribbon (the card still shows it). */
function heritageRibbon(items) {
  const rows = items.map(item => { const y = (item.date_label.match(/\d{4}/g) || []).map(Number); return y.length ? {item, from: y[0], to: y.at(-1)} : null; }).filter(Boolean);
  if (!rows.length) return null;
  const lo = Math.floor((Math.min(...rows.map(r => r.from)) - 5) / 10) * 10, hi = Math.ceil((Math.max(...rows.map(r => r.to)) + 5) / 10) * 10;
  const at = y => `${(100 * (y - lo) / (hi - lo)).toFixed(2)}%`;
  const root = el('div', undefined, 'heritage-ribbon'), axis = el('ol', undefined, 'heritage-ribbon-axis');
  root.id = 'heritage-ribbon'; root.dataset.fx = 'wipe'; root.dataset.fxKey = 'history|heritage-ribbon';
  root.setAttribute('aria-label', `Arkivexemplen på en tidslinje ${lo}–${hi}`); root.setAttribute('role', 'group');
  axis.style.setProperty('--tiers', rows.length);
  rows.sort((a, b) => a.from - b.from).forEach(({item, from, to}, tier) => { // one label tier per item: labels never collide
    const li = el('li', undefined, to > from ? 'is-range' : 'is-point');
    li.style.setProperty('--tier', tier);
    li.style.insetInlineStart = at(from);
    if (to > from) li.style.inlineSize = `calc(${at(to)} - ${at(from)})`;
    if ((from - lo) / (hi - lo) > .5) li.classList.add('is-end'); // label runs toward the side with more room, so it stays inside at 320px
    li.append(el('span', undefined, 'heritage-ribbon-mark'), el('span', `${item.date_label} · ${item.kind}`, 'heritage-ribbon-label'));
    li.title = item.title;
    axis.append(li);
  });
  root.append(axis, el('p', undefined, 'heritage-ribbon-scale meta'));
  root.lastChild.append(el('span', String(lo)), el('span', String(hi)));
  return root;
}
function renderHeritage() {
  const gallery = $('heritage-gallery'),sources = $('heritage-sources'),status = $('heritage-status');
  gallery.replaceChildren();sources.replaceChildren();$('heritage-ribbon')?.remove();
  const pack = heritage;
  const invalid = !pack || pack.schema_version !== 1 || !evidenceDayValid(pack.checked_at) ||
    !Array.isArray(pack.items) || !Array.isArray(pack.sources) ||
    pack.sources.some(source=>!source?.name || !source.access || !safeLink('',source.url).hasAttribute('href') || !safeLink('',source.documentation_url).hasAttribute('href')) ||
    pack.items.some(item=>!item || !['id','title','kind','date_label','date_precision','institution','identifier','description'].every(key=>typeof item[key]==='string' && item[key].trim()) ||
      !['year','day','year_range'].includes(item.date_precision) || !safeLink('',item.source_url).hasAttribute('href') || !safeLink('',item.metadata_url).hasAttribute('href') ||
      (item.image && (!/^\/assets\/photos\/[a-z0-9-]+\.(jpg|png|webp)$/.test(item.image.path) ||
        !finite(item.image.width) || item.image.width<=0 || !finite(item.image.height) || item.image.height<=0 ||
        !item.image.alt || !item.image.credit || !item.image.license || !safeLink('',item.image.license_url).hasAttribute('href'))));
  if(invalid) {
    status.className = 'error';
    status.textContent = `Historiska källor kan inte visas: ${heritageLoadError || 'källpaketet saknas eller har ogiltiga uppgifter'}. Inga arkivposter eller bildrättigheter antas.`;
    return;
  }
  status.className = heritageLoadError ? 'error' : 'meta';
  status.textContent = `${heritageLoadError ? 'Källfilen kunde inte läsas; tidigare underlag behålls. ' : ''}${pack.items.length} manuellt granskade exempel · kontrollerat ${pack.checked_at}. Inte ett löpande arkivflöde eller ett representativt urval av partierna. Partival filtrerar inte denna institutionshistoria.`;
  if(!pack.items.length)gallery.append(el('p','Inga historiska exempel registrerade. Källportalerna finns nedan.','empty'));
  else{const ribbon = heritageRibbon(pack.items);if(ribbon)gallery.before(ribbon);}
  pack.items.forEach(item=>{
    const card = el('article',undefined,'heritage-card');
    card.dataset.heritageId = item.id;
    if(item.image) {
      const photo = el('figure'),mat = el('div',undefined,'heritage-mat'),image = el('img'),caption = el('figcaption'),meta = item.image;
      image.src = snapshotSite ? meta.path.slice(1) : meta.path;image.width = meta.width;image.height = meta.height;
      image.alt = meta.alt;image.loading = 'lazy';image.decoding = 'async';
      image.addEventListener('error',()=>image.replaceWith(el('p','Bilden kunde inte läsas. Källpost och rättighetsuppgifter finns kvar.','error')),{once:true});
      caption.append(meta.credit+' ',safeLink(meta.license,meta.license_url));
      mat.append(image);photo.append(mat,caption);card.append(photo);
    } else {
      const label = el('div',undefined,'archive-record');
      label.append(el('span','Arkivförteckning','eyebrow'),el('strong',item.date_label),el('span','Ingen bildrättighet verifierad','meta'));
      card.append(label);
    }
    card.append(el('p',`${item.date_label} · ${item.kind}`,'eyebrow'),el('h4',item.title),el('p',item.description));
    card.append(el('p',`${item.institution} · ${item.identifier}`,'meta heritage-held'));
    const original = safeLink('Öppna källpost →',item.source_url,'history-link');
    original.dataset.focusKey = `heritage:${item.id}:source`;card.append(original);
    const details = el('details'),summary = el('summary','Metadata, bildrättigheter och åtkomst');
    details.dataset.focusKey = `heritage:${item.id}:details`;summary.dataset.focusKey = `heritage:${item.id}:summary`;
    details.append(summary,el('p',`Metadatarättighet: ${item.metadata_rights || 'objektspecifik licens inte verifierad; bara bibliografiska fakta återges'}. Datumprecision: ${{year:'år',day:'dag',year_range:'årsintervall'}[item.date_precision]}.`,'meta'),safeLink('API-post använd vid kontrollen',item.metadata_url,'history-link'));
    if(item.image)details.append(el('p',item.image.changes,'meta'));
    if(item.image?.rights_note)details.append(el('p',item.image.rights_note,'meta'));
    if(item.access_note)details.append(el('p',item.access_note,'meta'));
    card.append(details);gallery.append(card);
  });
  pack.sources.forEach(source=>{
    const item = el('article',undefined,'info-card');
    item.append(el('h4',source.name),el('p',source.access),safeLink('Källportal',source.url,'source-chip'),safeLink('API och villkor',source.documentation_url,'source-chip'));
    sources.append(item);
  });
}

/* Adjustable controls share mouse / keyboard / touch reset semantics. */
function resettable(control, readout, reset) {
  [control, readout].filter(Boolean).forEach(node => {
    node.addEventListener('dblclick', event => { event.preventDefault(); reset(); });
    node.addEventListener('keydown', event => {
      if (event.key === 'Backspace' || event.key === 'Delete') { event.preventDefault(); reset(); }
    });
    let timer = null, start = null, resetFired = false;
    node.addEventListener('pointerdown', event => {
      if (!['touch','pen'].includes(event.pointerType)) return;
      start = [event.clientX, event.clientY]; resetFired = false;
      timer = setTimeout(() => { resetFired = true; reset(); }, 650);
    });
    node.addEventListener('pointermove', event => {
      if (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 8) clearTimeout(timer);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => node.addEventListener(type, () => { clearTimeout(timer); start = null; }));
    node.addEventListener('click', event => { if (resetFired) { event.preventDefault(); resetFired = false; } }, true);
  });
}
function stopPlay() {
  if (ui.playing) clearInterval(ui.playing);
  ui.playing = null; $('play-waves').textContent = 'Spela vågorna'; $('play-waves').setAttribute('aria-pressed', 'false');
}
function resetWave() { stopPlay(); ui.wave = waveYears().length - 1; renderSpectrum(); }
function resetRange() { ui.range = '2022'; $('opinion-range').value = '2022'; ui.date = null; renderPolling(); }
$('wave-range').addEventListener('input', () => { stopPlay(); ui.wave = Number($('wave-range').value); renderSpectrum(); });
$('wave-value').addEventListener('click', resetWave);
resettable($('wave-range'), $('wave-value'), resetWave);
$('trails').addEventListener('change', () => { stopPlay(); ui.trails = $('trails').checked; renderSpectrum(); });
resettable($('trails'), null, () => { stopPlay(); ui.trails = true; $('trails').checked = true; renderSpectrum(); });
$('play-waves').addEventListener('click', () => {
  if (ui.playing) { stopPlay(); return; }
  if (reduceMotion.matches || !spectrum) return;
  if (ui.wave === waveYears().length - 1) ui.wave = 0;
  renderSpectrum();
  $('play-waves').textContent = 'Pausa vågorna'; $('play-waves').setAttribute('aria-pressed', 'true');
  ui.playing = setInterval(() => {
    if (ui.wave >= waveYears().length - 1) { stopPlay(); return; }
    ui.wave++; renderSpectrum();
  }, 1800);
});
function motionPreference() {
  if (reduceMotion.matches) stopPlay();
  $('play-waves').disabled = reduceMotion.matches || !spectrum;
  $('play-waves').title = reduceMotion.matches ? 'Autospel avstängt: minskad rörelse' : '';
}
reduceMotion.addEventListener('change', motionPreference);
document.addEventListener('themechange', () => state && renderAll());
$('opinion-range').addEventListener('change', () => { ui.range = $('opinion-range').value; ui.date = null; renderPolling(); });
for (const kind of ['editorial','social','spending']) {
  const select = $(`media-${kind}-period`),button = $(`media-${kind}-reset`);
  const reset = () => {
    select.selectedIndex = 0;
    select.dispatchEvent(new Event('input',{bubbles:true}));
    select.dispatchEvent(new Event('change',{bubbles:true}));
  };
  select.addEventListener('change',renderMediaHistory);
  button.addEventListener('click',reset);resettable(select,button,reset);
}
$('media-editorial-actors').addEventListener('change',renderMediaHistory);
resettable($('media-editorial-actors'),null,() => {
  $('media-editorial-actors').value = 'parties';
  $('media-editorial-actors').dispatchEvent(new Event('input',{bubbles:true}));
  $('media-editorial-actors').dispatchEvent(new Event('change',{bubbles:true}));
});
$('range-value').addEventListener('click', resetRange);
resettable($('opinion-range'), $('range-value'), resetRange);
$('poll-date').addEventListener('input', () => { ui.date = pollView?.rows[Number($('poll-date').value)]?.date; updatePollReadout(); });
function resetDate() { ui.date = pollView?.rows.at(-1)?.date; updatePollReadout(); }
resettable($('poll-date'), $('date-value'), resetDate);
$('date-value').addEventListener('click', resetDate);
function stepDate(amount) {
  const rows = pollView?.rows || [], index = rows.findIndex(r => r.date === ui.date);
  ui.date = rows[Math.max(0, Math.min(rows.length - 1, index + amount))]?.date; updatePollReadout();
}
$('date-prev').addEventListener('click', () => stepDate(-1));
$('date-next').addEventListener('click', () => stepDate(1));
$('clear-party').addEventListener('click', () => {
  selectParty(null, null);
  // A closed filter must not swallow focus when the clear button disables itself.
  if ($('clear-party').disabled) {
    if(compactNavigation.matches)$('section-contents').open = true;
    ($('global-party-filter').open ? $('quick-parties').querySelector('button') : $('global-party-summary')).focus();
  }
});
function setCompareMode(enabled) {
  ui.compare=enabled;$('compare-parties').checked=enabled;
  const single = value => Array.isArray(value) ? value[0] || null : value;
  selectionNotice = '';
  if(!enabled && [ui.selected,...Object.values(ui.scoped)].some(Array.isArray)) {
    ui.selected=single(ui.selected);
    Object.entries(ui.scoped).forEach(([scope,value])=>setSectionParty(scope,single(value)));
    selectionNotice = 'jämförelsen avslutad, varje urval behåller sitt första parti';
    renderAll();
  }
  else applySelection();
}
$('compare-parties').addEventListener('change',()=>setCompareMode($('compare-parties').checked));
resettable($('compare-parties'),null,()=>setCompareMode(false));
document.addEventListener('keydown', event => {
  if (!event.target.closest('#play-waves')) stopPlay();
  if (event.key === 'Escape' && !event.defaultPrevented && !event.target.closest('input,select,textarea,[contenteditable="true"]')) {
    stopPlay();
    // Escape undoes the nearest filter: the focused section's own choice, otherwise the page filter.
    const section = event.target.closest?.('main > section');
    if (section && hasSectionParty(section.id)) followPageParty(section); else selectParty(null, null);
  }
});
document.addEventListener('focusin', event => { if (!event.target.closest('#play-waves')) stopPlay(); });
document.addEventListener('pointerdown', event => { if (!event.target.closest('#play-waves')) stopPlay(); });
$('reset-votes').addEventListener('click', () => {
  ui.votes = {}; document.querySelectorAll('[data-vote-party]').forEach(select => { select.value = 'unset'; }); updateVotes();
});

function focusLocation(target) {
  if (!target) return;
  for (let node = target; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
  const heading = target.tagName === 'DETAILS' ? target.querySelector('summary')
    : target.matches('section,main,div') ? $(target.getAttribute('aria-labelledby')) || target.querySelector('h2,h3,h4') || target : target;
  if (!heading.matches('a[href],button,input,select,textarea,summary,[tabindex]')) heading.tabIndex = -1;
  heading.focus({preventScroll:true});
  (target.matches('main > section') ? target : heading).scrollIntoView({block:'start'});
}
function navigateHash() {
  $('section-contents').open = false;
  if (typeof applyPolicyHash === 'function' && applyPolicyHash()) return;
  if (typeof applyAnalysisHash === 'function' && applyAnalysisHash()) return;
  let id;
  try { id = decodeURIComponent(location.hash.slice(1)); } catch (_) { return; }
  focusLocation($(id));
  updateCurrentSection();
}
function navigationBounds() {
  const bounds = document.querySelector('.section-nav').getBoundingClientRect();
  return bounds.right <= $('main').getBoundingClientRect().left ? {bottom:0,height:0} : bounds;
}
function updateCurrentSection() {
  const links = [...document.querySelectorAll('#section-links a')];
  const edge = navigationBounds().bottom + 32 + 1; // Scroll padding + margin, allowing subpixel rounding.
  const current = links.filter(link => $(link.hash.slice(1))?.getBoundingClientRect().top <= edge).at(-1) || links[0];
  document.querySelectorAll('.section-nav a[href^="#"]').forEach(link => {
    if (link.hash === current.hash) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
  $('current-section').textContent = current.textContent;
  keepNavLinkInView(current);
}
/* WP1 item 11: keep the active link visible inside the scrollable nav list. Only the list scrolls — never the page —
   and only when the active section changes, so a reader browsing the list is not pulled back. */
let navActiveHash = '';
function keepNavLinkInView(link) {
  if (!link || link.hash === navActiveHash) return;
  navActiveHash = link.hash;
  const list = $('section-links');
  if (!list || list.hidden || !list.getClientRects().length) return;
  const box = list.getBoundingClientRect(), r = link.getBoundingClientRect(), pad = 8;
  const behavior = reduceMotion.matches ? 'auto' : 'smooth';
  if (list.scrollHeight > list.clientHeight + 1) {
    if (r.top < box.top + pad) list.scrollBy({top: r.top - box.top - pad, behavior});
    else if (r.bottom > box.bottom - pad) list.scrollBy({top: r.bottom - box.bottom + pad, behavior});
  } else if (list.scrollWidth > list.clientWidth + 1) {
    if (r.left < box.left + pad) list.scrollBy({left: r.left - box.left - pad, behavior});
    else if (r.right > box.right - pad) list.scrollBy({left: r.right - box.right + pad, behavior});
  }
}
const navigationIcons = {
  overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  spectrum:'M3 6h18 M3 12h18 M3 18h18 M8 3v6 M16 9v6 M11 15v6',
  opinion:'M3 3v18h18 M5 16l5-6 4 3 6-8',
  'party-policy':'M5 3h14v18H5z M8 7h8 M8 12h8 M8 17h5',
  promises:'M9 5h11 M9 12h11 M9 19h11 M3.5 5l1.5 1.5L7.5 4 M3.5 10.5l3 3 M6.5 10.5l-3 3 M3.5 19h4',
  history:'M3 12a9 9 0 1 0 3-6 M3 3v5h5 M12 7v5l3 2',
  knowledge:'M3 3h7v18H3z M14 3h7v18h-7z M6 7h1 M17 7h1 M6 12h1 M17 12h1',
  'policy-research':'M9 3h6 M10 3v6L4 19v2h16v-2L14 9V3 M7 15h10',
  integrity:'M12 3v18 M5 21h14 M3 7h18 M6 7l-3 7h6z M18 7l-3 7h6z',
  economy:'M4 21V11h4v10 M10 21V3h4v18 M16 21V7h4v14',
  voters:'M8 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6 M16 5a3 3 0 0 1 0 6 M2 21v-5a6 6 0 0 1 12 0v5 M17 13a5 5 0 0 1 5 5v3',
  power:'M3 21h18 M5 21V10 M10 21V10 M14 21V10 M19 21V10 M2 8l10-5 10 5z',
  cabinet:'M4 20h16 M6 20v-7h12v7 M9 13V9h6v4 M12 9V5 M9 5h6',
  wildcards:'M4 3h16v18H4z M13 6l-4 6h6l-4 6',
  talman:'M5 21v-8h14v8 M3 13h18 M12 13V6a3 3 0 0 1 3-3h2',
  news:'M3 4h15v16H3z M18 8h3v12h-3 M6 8h8 M6 12h3v4H6z M12 12h3 M12 16h3',
  'comparison-summary':'M4 20V4 M4 7h15 M4 12h11 M4 17h7',
  method:'M5 3h14v18H5z M8 7h8 M8 11h8 M8 15h5'
};
const navigationSections = [...document.querySelectorAll('main > section')];
document.querySelectorAll('#section-links a').forEach(link => {
  const number = el('span',String(navigationSections.indexOf($(link.hash.slice(1))) + 1).padStart(2,'0') + ' ','nav-number');
  const icon = svgEl('svg',{viewBox:'0 0 24 24','aria-hidden':'true',class:'nav-icon'});
  icon.append(svgEl('path',{d:navigationIcons[link.hash.slice(1)]}));
  link.prepend(number,icon);
  $('contents-links').append(link.cloneNode(true));
});
const compactNavigation = matchMedia('(max-width: 1024px)');
function placeSidebarTools() {
  const tools = $('sidebar-tools'),results = $('site-search-results'),active = document.activeElement;
  const movingFocus = tools.contains(active) || results.contains(active);
  const chapter = active.closest('#section-links > a,#contents-links > a');
  const contentsSummary = $('section-contents').querySelector(':scope > summary');
  let navigationFocus = null;
  if(compactNavigation.matches && chapter?.parentElement === $('section-links')) navigationFocus = contentsSummary;
  else if(!compactNavigation.matches && (active === contentsSummary || chapter?.parentElement === $('contents-links'))) {
    navigationFocus = $('section-links').hidden ? $('site-search')
      : [...$('section-links').children].find(link => chapter ? link.hash === chapter.hash : link.hasAttribute('aria-current')) || $('section-links').firstElementChild;
  }
  // Reparenting focused controls can fire focusout with no related target.
  // Restore the same disclosure/control after the move rather than cloning state.
  if(compactNavigation.matches) {
    if(tools.parentElement !== $('contents-links')) {
      if(movingFocus)$('section-contents').open = true;
      $('contents-links').prepend(tools,results);
    }
  } else if(tools.parentElement !== $('section-links').parentElement) {
    $('section-links').before(tools);$('section-links').after(results);
  }
  if(movingFocus) {
    if(compactNavigation.matches)$('section-contents').open = true;
    active.focus({preventScroll:true});
  }
  navigationFocus?.focus();
  sizeNavigation();
}
compactNavigation.addEventListener('change',placeSidebarTools);
placeSidebarTools();
renderQuickParties();

function searchText(value) { return value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('sv'); }
let siteSearchQueued = false;
function queueSiteSearch() {
  if(siteSearchQueued || !$('site-search').value.trim())return;
  siteSearchQueued = true;
  queueMicrotask(()=>{siteSearchQueued=false;renderSiteSearch();});
}
function renderSiteSearch() {
  const query = $('site-search').value.trim(),list = $('site-search-list'),status = $('site-search-status');
  $('site-search-results').hidden = !query;
  $('section-links').hidden = !!query;
  $('contents-links').querySelectorAll(':scope > a').forEach(link=>{link.hidden=!!query;});
  const focused = document.activeElement?.closest('#site-search-list button')?.dataset.focusKey;
  list.replaceChildren();
  if(!query) { status.textContent='';return; }
  const words = searchText(query).split(/\s+/),seen = new Set(),matches = [];
  const selector = 'h2,h3,h4,h5,p,li,dt,dd,caption,th,td,summary';
  $('main').querySelectorAll(selector).forEach(node=>{
    if(node.closest('[hidden],[aria-hidden="true"],.sr-only') || node.querySelector(selector))return;
    const section = node.closest('main > section');
    if(!section)return;
    const text = node.textContent.trim().replace(/\s+/g,' ');
    const detail = node.closest('details'),contextLabel = detail?.querySelector('summary')?.textContent.trim() || '';
    const title = section.querySelector('h2').textContent,scope = `${title} ${contextLabel}`;
    if(!words.every(word=>searchText(`${scope} ${text}`).includes(word)))return;
    const key = `${section.id}:${contextLabel}:${text}`;
    if(seen.has(key))return;
    seen.add(key);matches.push({node,text,title,contextLabel,key,section});
  });
  const shown = matches.slice(0,24);
  status.textContent = matches.length
    ? `${matches.length} träffar${matches.length>shown.length ? ` · visar ${shown.length} första` : ''} · ${selectionLabel()}. Laddat, filtrerat innehåll.`
    : `Inga träffar i laddat innehåll${ui.selected ? ` för ${selectionLabel()}` : ''}. Prova ett annat ord eller Alla.`;
  shown.forEach(({node,text,title,contextLabel,key,section})=>{
    const button = el('button'),item = el('li');
    button.type = 'button';button.dataset.focusKey = `search-result:${key}`;
    const label = contextLabel && contextLabel!==text ? `${title} · ${contextLabel}` : title;
    const normalized = searchText(text),at = Math.max(0,...words.map(word=>normalized.indexOf(word)));
    const start = Math.max(0,at-36),snippet = `${start ? '…' : ''}${text.slice(start,start+148)}${text.length>start+148 ? '…' : ''}`;
    const preview = el('span',snippet);
    button.append(el('strong',label),preview);
    button.addEventListener('click',()=>{
      if(!node.isConnected) {
        renderSiteSearch();$('site-search').focus();
        status.textContent = 'Innehållet ändrades. Sökresultatet har uppdaterats; välj träff igen.';return;
      }
      $('section-contents').open = false;
      history.replaceState(null,'',`${location.search}#${section.id}`);
      focusLocation(node);updateCurrentSection();
    });
    item.append(button);list.append(item);
  });
  if(focused) {
    const replacement = [...list.querySelectorAll('button')].find(button=>button.dataset.focusKey===focused);
    (replacement || $('site-search')).focus({preventScroll:true});
  }
}
$('site-search').addEventListener('input',renderSiteSearch);
$('site-search').addEventListener('keydown',event=>{
  if(event.key==='Escape' && $('site-search').value) {
    event.preventDefault();event.stopPropagation();$('site-search').value='';renderSiteSearch();
  }
});
$('site-search-form').addEventListener('submit',event=>{
  event.preventDefault();$('site-search-list').querySelector('button')?.click();
});
$('main').addEventListener('input',queueSiteSearch);
$('main').addEventListener('change',queueSiteSearch);
$('section-contents').addEventListener('focusout', event => {
  if(event.relatedTarget) {
    if (!$('section-contents').contains(event.relatedTarget)) $('section-contents').open = false;
    return;
  }
  // Replacing/reparenting a focused control has no related target.
  setTimeout(() => {
    if (!$('section-contents').contains(document.activeElement)) $('section-contents').open = false;
  },0);
});
$('section-contents').addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !$('section-contents').open) return;
  event.preventDefault();
  event.stopPropagation();
  $('section-contents').open = false;
  $('section-contents').querySelector('summary').focus();
});
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (link.hash === location.hash) { event.preventDefault(); navigateHash(); }
  else if (link.closest('.section-nav')) $('section-contents').open = false;
});
addEventListener('hashchange', navigateHash);
let navigationFrame = null;
addEventListener('scroll', () => {
  if (navigationFrame !== null) return;
  navigationFrame = requestAnimationFrame(() => { navigationFrame = null; updateCurrentSection(); });
}, {passive:true});
function sizeNavigation() {
  document.documentElement.style.setProperty('--nav-height', `${navigationBounds().height}px`);
  updateCurrentSection();
}
if (typeof ResizeObserver === 'function') new ResizeObserver(sizeNavigation).observe(document.querySelector('.section-nav'));
addEventListener('resize', sizeNavigation);
sizeNavigation();
let measuredWidth = -1;
if (typeof ResizeObserver === 'function') new ResizeObserver(([entry]) => {
  if(Math.abs(entry.contentRect.width - measuredWidth)<1)return;
  measuredWidth=entry.contentRect.width;
  if(state)renderAll(true);
}).observe($('main'));
document.addEventListener('toggle',event=>{
  if(!event.target.open || !event.target.closest('main'))return;
  const needsLayout=[...event.target.querySelectorAll('.chart svg')].some(svg=>svg.clientWidth && Math.abs(svg.clientWidth-svg.viewBox.baseVal.width)>1);
  if(needsLayout && state)renderAll(true);
},true);

function captureDataFocus() {
  const active = document.activeElement, id = active?.id;
  const focusKey = active?.dataset?.focusKey;
  const party = active?.dataset?.party;
  const hostId = active?.closest('[id]')?.id;
  const linkHref = active?.tagName === 'A' ? active.getAttribute('href') : null;
  const ancestorId = active?.parentElement?.closest('[id]')?.id;
  const summary = active?.tagName === 'SUMMARY' ? active.textContent : null;
  const fallbackId = active?.closest('#next-event-card') ? 'next-event-heading'
    : active?.closest('#latest-info') ? 'latest-title'
    : active?.closest('#conclusions,#previous-conclusions') ? 'conclusions-title'
    : active?.closest('.cohesion-card')?.querySelector('h3')?.id
      || (active?.closest('#vote-controls,#wildcard-scenarios') ? 'vote-title'
        : active?.closest('#talman') ? 'talman-title'
          : active?.closest('#cabinet') ? 'cabinet-title'
    : active?.closest('#mp-directory') ? 'mp-directory-title'
          : active?.closest('#policy-research') ? 'research-title'
            : active?.closest('#promises') ? 'promises-title'
            : active?.closest('#history') ? 'history-title'
            : active?.closest('#knowledge') ? 'knowledge-title'
            : active?.closest('#party-policy') ? 'party-policy-title'
            : active?.closest('#authorities') ? 'authorities-title'
            : active?.closest('#integrity') ? 'integrity-title'
              : active?.closest('#independents') ? 'verified-wildcards-title'
              : active?.closest('#influence-people') ? 'influence-people-title'
              : active?.closest('#economy') ? 'economy-title'
                : active?.closest('#voters') ? 'voters-title' : null);
  return {id,tag:active?.tagName,focusKey,party,hostId,linkHref,ancestorId,summary,fallbackId};
}
function restoreDataFocus(saved) {
  const {id,tag,focusKey,party,hostId,linkHref,ancestorId,summary,fallbackId} = saved;
  let target = id ? $(id) : null;
  if (!target && focusKey) target = [...document.querySelectorAll('[data-focus-key]')].find(node => node.dataset.focusKey === focusKey && node.tagName === tag);
  if (!target && !focusKey && party && hostId) target = $(hostId)?.querySelector(`button[data-party="${party}"],[role="button"][data-party="${party}"]`);
  if (!target && !focusKey && linkHref && ancestorId) target = [...($(ancestorId)?.querySelectorAll('a') || [])].find(a => a.getAttribute('href') === linkHref);
  if (!target && !focusKey && summary && hostId) target = [...($(hostId)?.querySelectorAll('summary') || [])].find(s => s.textContent === summary);
  if (target && (target.matches(':disabled') || !target.getClientRects().length)) target = null;
  const fallback = !target && !!fallbackId;
  if (fallback) target = $(fallbackId);
  if (!target && focusKey && !fallbackId) target = $(hostId)?.querySelector('button,a[href],select,input,[tabindex]') || $(hostId);
  target?.focus({preventScroll:!fallback});
}
function renderAll(chartsOnly = false) {
  const focus = captureDataFocus();
  const open = [...document.querySelectorAll('details[open]')].map(d => ({key:d.dataset.focusKey,text:d.querySelector('summary')?.textContent}));
  const scroll = new Map([...document.querySelectorAll('.table-scroll,.chart-scroll')].map(node=>[node.dataset.focusKey,node.scrollLeft]));
  const nested = insightsDeferred;
  insightsDeferred = true;
  try {
    if(!chartsOnly)renderOverview(); else renderOverviewHero(); // hero width tracks the layout (WP1)
    renderSpectrum(); renderPolling(); renderPower(); renderVisibility(); renderMediaHistory();
    if(typeof renderDissentHistory === 'function')renderDissentHistory();
    if(typeof renderKnowledgeChart === 'function')renderKnowledgeChart();
    if(chartsOnly) {
      if(typeof renderTalman === 'function')renderTalman();
    } else {
      renderNews();renderMethods();renderHeritage();
      if(typeof renderPartyPolicies === 'function')renderPartyPolicies();
      if(typeof renderUpdates === 'function')renderUpdates(true,false);
    }
  } finally { insightsDeferred = nested; }
  document.querySelectorAll('details').forEach(d => { if (open.some(o => o.key ? o.key === d.dataset.focusKey : o.text === d.querySelector('summary')?.textContent)) d.open = true; });
  document.querySelectorAll('.table-scroll,.chart-scroll').forEach(node=>{if(scroll.has(node.dataset.focusKey))node.scrollLeft=scroll.get(node.dataset.focusKey);});
  motionPreference(); applySelection();
  restoreDataFocus(focus);
}
async function fetchJSON(path) {
  const url = new URL(path, location.origin), params = url.searchParams;
  let resource = path.replace(/^\//, '');
  if (snapshotSite && url.pathname.startsWith('/api/')) {
    const files = {'/api/state':'api/state.json', '/api/statistics':'api/statistics.json',
      '/api/statistics/indicators':'api/indicators.json', '/api/documents':'api/documents.json'};
    resource = files[url.pathname];
    if (url.pathname === '/api/statistics/series') {
      const id = params.get('id');
      if (!/^[NU]\d{5}$/.test(id || '')) throw new Error('Ogiltigt nyckeltals-ID');
      resource = `api/series/${id}.json`;
    }
    if (!resource) throw new Error('Funktionen kräver den lokala insamlaren och finns inte på ögonblicksbilden.');
  }
  const response = await fetch(resource, { cache: 'no-store', signal: snapshotSite ? AbortSignal.timeout(60000) : undefined });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (snapshotSite && ['/api/statistics/indicators','/api/documents'].includes(url.pathname)) {
    if (!Array.isArray(data.items)) throw new Error('Ogiltigt publicerat sökurval');
    const documents = url.pathname === '/api/documents';
    const words = searchText(params.get('q') || '').split(/\s+/).filter(Boolean);
    const parties = (params.get('party') || '').split(',').filter(Boolean);
    const items = data.items.filter(item => {
      const text = documents
        ? [item.title,item.excerpt,item.id,item.reference,...(item.authors || []).map(author=>author.name)].join(' ')
        : [item.id,item.title,item.description,item.operating_area,item.perspective].join(' ');
      return words.every(word=>searchText(text).includes(word)) &&
        (!params.get('area') || item.operating_area === params.get('area')) &&
        (!params.get('type') || item.type === params.get('type')) &&
        (!params.get('term') || item.term === params.get('term')) &&
        (!documents || !parties.length || parties.length === CODES.length || (item.parties || []).some(code=>parties.includes(code)));
    });
    const page = Number(params.get('page') || 1), size = 20;
    if (!Number.isSafeInteger(page) || page < 1) throw new Error('Ogiltigt sidnummer');
    return {...data,items:items.slice((page-1)*size,page*size),total:data.total === null ? null : items.length,
      pages:Math.ceil(items.length/size),page,page_size:size,published_count:data.items.length};
  }
  return data;
}
async function load(advertisedAt) {
  if (loading) return;
  loading = true;
  try {
    // Retry unavailable static data: it may be added while the frontend is open.
    const results = await Promise.allSettled([
      fetchJSON('/api/state'),
      fetchJSON('/context.json'),
      snapshotSite || !spectrum ? fetchJSON('/spectrum.json') : Promise.resolve(spectrum),
      fetchJSON('/evidence.json'),
      fetchJSON('/heritage.json')
    ]);
    const reloadingSnapshot = snapshotSite && initialLoadComplete;
    initialLoadComplete = true;
    if (snapshotSite) {
      if (state) {
        const failure = results.find(result => result.status === 'rejected');
        if (failure) throw failure.reason;
      }
      if (results[0].status === 'fulfilled') {
        const publication = results[0].value?.publication;
        const current = state?.publication?.published_at || document.documentElement.dataset.publishedAt;
        const minimum = Math.max(Date.parse(current), Date.parse(advertisedAt || current));
        if (publication?.mode !== 'snapshot' || !(Date.parse(publication.published_at) >= minimum))
          throw new Error('Publiceringsuppgifterna saknas eller är äldre än väntat');
      }
    }
    if (results[1].status === 'fulfilled') context = results[1].value;
    if (results[2].status === 'fulfilled') spectrum = results[2].value;
    if (results[3].status === 'fulfilled') evidence = results[3].value;
    if (results[4].status === 'fulfilled') heritage = results[4].value;
    heritageLoadError = results[4].status === 'rejected' ? results[4].reason.message : '';
    if (results[0].status === 'fulfilled') state = reconcileGovernmentSnapshot(results[0].value,context);
    const staticErrors = results.slice(1).flatMap((result,index) => result.status === 'rejected' ? [`${['context.json','spectrum.json','evidence.json','heritage.json'][index]}: ${result.reason.message}`] : []);
    if (typeof updatesConnected !== 'undefined') updatesConnected = results[0].status === 'fulfilled' && results[1].status === 'fulfilled' && results[3].status === 'fulfilled';
    const stale = Object.values(state?.sources || {}).map(s => !!s.fetched_at && Date.now() - Date.parse(s.fetched_at) > 1800000);
    const policyObservations = (typeof currentPolicyObservations === 'function' ? currentPolicyObservations() : []).map(item => [item.id,item.claim,item.rule,item.evidence,item.expires_at,item.limits]);
    const next = JSON.stringify([state?.sources, state?.archive, state?.motions, state?.motion_refreshing, state?.motion_error, state?.policy_votes, state?.policy_refreshing, state?.policy_error, state?.policy_analytics_error, state?.dissent_history, policyObservations, state?.cache_error, stale, context, spectrum, evidence, heritage, heritageLoadError]);
    if (next !== revision) { renderAll(); revision = next; }
    if (initialNavigation && results.slice(0,4).every(result => result.status === 'fulfilled')) { initialNavigation = false; navigateHash(); }
    if (typeof renderUpdates === 'function') renderUpdates();
    if (results[0].status === 'rejected') throw results[0].reason;
    $('refresh').disabled = !!state.refreshing;
    const errors = Object.values(state.sources || {}).filter(s => s.error).length;
    if (snapshotSite) {
      const published = state.publication?.published_at || document.documentElement.dataset.publishedAt;
      $('publication-time').textContent = stamp(published);
      if (published && Number.isFinite(Date.parse(published))) $('publication-time').dateTime = published;
    }
    const statusText = `${state.refreshing ? 'Insamling pågår' : 'Senaste insamlingsrunda: ' + stamp(state.updated_at)} · ${errors} källfel${state.cache_error ? ' · cachefel' : ''}. ${snapshotSite ? 'Publicerat underlag, ingen liveinsamling.' : autoRefreshPaused ? 'Automatisk siduppdatering pausad.' : 'Lokal status uppdateras var 15:e sekund.'}${staticErrors.length ? ' Lokala källfiler kunde inte läsas; tidigare underlag behålls: ' + staticErrors.join('; ') : ''}${state.analytics_error ? ' Analysfel: ' + state.analytics_error : ''}`;
    if ($('status').textContent !== statusText) $('status').textContent = statusText;
    if (snapshotSite) {
      snapshotLoadComplete = !staticErrors.length;
      if (snapshotLoadComplete && reloadingSnapshot) document.dispatchEvent(new Event('politix:snapshot-updated'));
    }
  } catch (error) {
    snapshotLoadComplete = false;
    const statusText = `Anslutningsfel: ${error.message}. Tidigare innehåll behålls; inget nytt källsvar antas.`;
    if ($('status').textContent !== statusText) $('status').textContent = statusText;
    $('refresh').disabled = false;
  } finally { loading = false; $('main').removeAttribute('aria-busy'); }
}
function refreshAutomatically() {
  if (!snapshotSite && !autoRefreshPaused) load();
}
async function checkSnapshotPublication() {
  if (!snapshotSite || document.hidden || loading || snapshotCheckBusy) return;
  snapshotCheckBusy = true;
  try {
    const response = await fetch(`index.html?publication-check=${Date.now()}`, {cache:'no-store', signal:AbortSignal.timeout(60000)});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (new URL(response.url).origin !== location.origin) throw new Error('Oväntad publiceringsadress.');
    const publishedPage = new DOMParser().parseFromString(await response.text(), 'text/html');
    const advertisedAt = publishedPage.documentElement.dataset.publishedAt;
    const incoming = Date.parse(advertisedAt);
    const current = Date.parse(state?.publication?.published_at || document.documentElement.dataset.publishedAt);
    if (!Number.isFinite(incoming) || !Number.isFinite(current)) throw new Error('Publiceringstid saknas eller är ogiltig.');
    if (incoming < current || (incoming === current && snapshotLoadComplete)) return;
    await load(advertisedAt);
  } catch (error) {
    console.warn('Publiceringen kunde inte kontrolleras; tidigare underlag behålls.', error);
  } finally { snapshotCheckBusy = false; }
}
$('auto-refresh-toggle').addEventListener('click', () => {
  autoRefreshPaused = !autoRefreshPaused;
  $('auto-refresh-toggle').textContent = autoRefreshPaused ? 'Återuppta automatisk uppdatering' : 'Pausa automatisk uppdatering';
  $('status').textContent = autoRefreshPaused
    ? 'Automatisk siduppdatering pausad. Du kan fortfarande uppdatera källor manuellt.'
    : 'Automatisk siduppdatering återupptagen.';
  if (!autoRefreshPaused) refreshAutomatically();
});
$('refresh').addEventListener('click', async () => {
  if (snapshotSite) { await load(); return; }
  $('refresh').disabled = true;
  try {
    const before = state?.updated_at;
    const response = await fetch('api/refresh', { method: 'POST' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    $('status').textContent = 'Ny insamlingsrunda begärd.';
    await load();
    // The collector only queues the round; while automatic polling is paused, follow it here until it finishes (max 5 min).
    for (let i = 0; autoRefreshPaused && i < 100 && (loading || state?.refreshing || state?.updated_at === before); i++) {
      await new Promise(resolve => setTimeout(resolve, 3000));
      await load();
    }
  } catch (error) {
    $('status').textContent = `Uppdatering kunde inte begäras: ${error.message}`;
    $('refresh').disabled = false;
  }
});
if (snapshotSite) {
  $('publication-notice').hidden = false;
  $('publication-time').textContent = stamp(document.documentElement.dataset.publishedAt);
  $('refresh').textContent = 'Läs om publiceringen';
  $('auto-refresh-toggle').hidden = true;
  $('overview-title').textContent = 'Läget i publiceringen';
  $('status').textContent = 'Läser publicerat underlag…';
}
$('main').setAttribute('aria-busy','true');
load();
if (!snapshotSite) setInterval(refreshAutomatically, 15000);
if (snapshotSite) {
  setTimeout(checkSnapshotPublication, 1000);
  setInterval(checkSnapshotPublication, 5 * 60 * 1000);
  window.addEventListener('online', checkSnapshotPublication);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkSnapshotPublication();
  });
}
