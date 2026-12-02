'use strict';

syncKnowledgeParty = inPartyScope('knowledge', syncKnowledgeParty);
renderSourceGuide = inPartyScope('knowledge', renderSourceGuide);

const knowledge = {
  boot: null, series: null, kpi: 'N01951', bootBusy: false, initialized: false,
  seriesRequest: 0, catalogueRequest: 0, documentRequest: 0,
  catalogue: null, catalogueQuery: {q: '', area: ''}, placePage: 1,
  documents: null, documentQuery: null, partyKey: null, guide: null,
  overview: new Map()
};
let snapshotUpdatePending = false;
const knowledgeNumber = new Intl.NumberFormat('sv-SE', {maximumSignificantDigits: 21});

function knowledgeUsable(row) {
  return !!row && finite(row.value) && !row.deleted && (row.status === null || row.status === '');
}
function knowledgeLatestYear(rows) {
  return rows.reduce((year, row) => knowledgeUsable(row) ? Math.max(year, row.year) : year, 0)
    || rows.reduce((year, row) => Math.max(year, row.year), 0);
}
function knowledgeValue(row, series = knowledge.series) {
  if (!row) {
    if (series && !series.rows.length && series.status === 'pending') return snapshotSite ? 'Inget färdigt värde i publiceringen' : 'Hämtas · inget värde ännu';
    if (series && !series.rows.length && series.status === 'error') return 'Ej hämtad · inget värde visas';
    return 'Ingen källrad för urvalet';
  }
  if (row.deleted) return 'Raderad i källan';
  const value = finite(row.value) ? knowledgeNumber.format(row.value) : 'Saknat värde';
  return value + (row.status ? ` · källflagga ${row.status}` : '');
}
function knowledgeMetric(label, value, note) {
  const card = el('div', null, 'knowledge-metric');
  card.append(el('span', label), el('strong', value), el('span', note, 'meta'));
  return card;
}
function knowledgeSelection(data) {
  const year = Number($('stat-year').value), gender = $('stat-gender').value;
  const type = data.indicator?.municipality_type;
  const points = [...new Set([$('stat-geography').value, $('stat-compare').value].filter(Boolean))].map(id => {
    const place = knowledgeGeography(id);
    const allowed = !!place && (id === '0000' || !type || type === 'A' || place.type === type);
    const row = allowed ? data.rows.find(row =>
      row.municipality === id && row.year === year && (row.gender ?? '') === gender) : null;
    return {id, place, row, allowed, value: allowed ? knowledgeValue(row, data) : 'Utanför nyckeltalets geografiska definition'};
  });
  const level = point => point.id === '0000' ? 'riket' : point.place?.type;
  const sameLevel = points.length === 2 && points.every(point => point.allowed) && level(points[0]) === level(points[1]);
  let scale = null, note = 'Välj en annan plats på samma geografiska nivå för en jämförelse.';
  if (points.length === 2 && !sameLevel) note = 'Olika geografiska nivåer eller definitioner. Värdena visas var för sig, utan gemensamma staplar.';
  else if (sameLevel) {
    if (points.every(point => knowledgeUsable(point.row))) {
      const values = points.map(point => point.row.value);
      const low = Math.min(0, ...values), high = Math.max(0, ...values);
      if (high > low && finite(high - low)) {
        scale = {low, high};
        note = `Gemensam skala för de två platserna: ${knowledgeNumber.format(low)}–${knowledgeNumber.format(high)}, från noll. Samma nyckeltal, år och könsindelning; enhet enligt titeln.`;
      } else note = values.every(value => value === 0)
        ? 'Båda platsernas källvärden är 0. Ingen stapellängd behövs.'
        : 'Värdena visas exakt som tal; intervallet är för stort för en gemensam stapelskala.';
    } else note = 'Jämförelsestaplar kräver två oflaggade värden för samma år och könsindelning. Saknade, flaggade och raderade värden ersätts inte.';
  }
  return {points, scale, note, year, gender};
}
function rememberKnowledgeSeries(id, data, recent = true) {
  if (!data.indicator) return;
  if (recent) knowledge.overview.delete(id);
  knowledge.overview.set(id, data);
  // A bounded reading history, not a batch of API requests or a permanent data store.
  while (knowledge.overview.size > 4) knowledge.overview.delete(knowledge.overview.keys().next().value);
}
function renderKnowledgeOverview() {
  if (!knowledge.overview.size) return;
  let host = $('stat-overview');
  if (!host) {
    host = el('details', null, 'visual-summary'); host.id = 'stat-overview'; host.open = true;
    const summary = el('summary', 'Flera mått tillsammans'); summary.id = 'stat-overview-summary';
    summary.dataset.focusKey = 'statistics:overview';
    const note = el('p', 'De fyra senast öppnade nyckeltalen samlas här, utan extra hämtningar. Välj fler ovan eller i katalogen. Varje kort har sin egen enhet och skala; värden från olika mått summeras aldrig.', 'meta');
    const scope = el('p', null, 'meta'); scope.id = 'stat-overview-scope';
    const grid = el('div', null, 'knowledge-results comparison-grid'); grid.id = 'stat-overview-grid';
    const exact = el('details'); exact.id = 'stat-overview-table';
    exact.append(el('summary', 'Alla måtten i en tabell'));
    const body = el('div'); body.id = 'stat-overview-table-body'; exact.append(body);
    host.append(summary, note, scope, grid, exact);
    $('stat-table').after(host);
  }
  const entries = [...knowledge.overview.entries()].reverse().map(([id, data]) => ({id, data, selection: knowledgeSelection(data)}));
  const fingerprint = JSON.stringify(entries.map(({id, data, selection}) =>
    [id, data.indicator, data.fetched_at, data.error, data.status, data.source_urls, selection]));
  if (host.dataset.fingerprint === fingerprint) return;
  host.dataset.fingerprint = fingerprint;
  $('stat-overview-summary').textContent = `Flera mått tillsammans · ${entries.length} av högst 4 öppnade`;
  const {points, year, gender} = entries[0].selection;
  $('stat-overview-scope').textContent = `${points.map(point => point.place?.title || point.id).join(' och ')} · referensår ${year || 'saknas'} · ${knowledgeGender(gender)}. Samma urval på alla kort. Ett annat år eller en annan könsindelning används aldrig för att fylla en lucka.`;
  const open = new Set([...host.querySelectorAll('details[open][data-focus-key]')].map(node => node.dataset.focusKey));
  $('stat-overview-grid').replaceChildren(...entries.map(({id, data, selection}) => {
    const card = el('article', null, 'knowledge-result'); card.dataset.overviewKpi = id;
    card.append(el('p', `${id} · ${data.indicator.operating_area || 'Område saknas'}`, 'eyebrow'),
      el('h4', data.indicator.title));
    const list = el('ul', null, 'comparison-list');
    list.dataset.sharedScale = String(!!selection.scale);
    selection.points.forEach((point, index) => {
      const row = el('li', null, 'comparison-row');
      const name = el('p', `${index ? '■' : '●'} ${point.place?.title || point.id}`);
      const bar = selection.scale
        ? comparisonBar(point.row.value, selection.scale.low, selection.scale.high)
        : el('span', null, 'comparison-bar');
      bar.setAttribute('aria-hidden', 'true');
      row.append(name, bar, el('span', point.value, 'comparison-value'));
      list.append(row);
    });
    card.append(list, el('p', selection.note, 'meta'));
    const status = el('p', `${data.error ? `Källfel: ${data.error}. ` : ''}Källa: Kolada · ${data.fetched_at ? `senast hämtat ${stamp(data.fetched_at)}` : 'ingen lyckad hämtning'}.`, 'meta');
    status.classList.toggle('error', !!data.error); card.append(status);
    const button = el('button', 'Visa tidsserien'); button.type = 'button';
    button.dataset.focusKey = `statistics:overview:${id}`;
    button.setAttribute('aria-label', `Visa tidsserien: ${data.indicator.title}`);
    button.addEventListener('click', () => loadStatistics(id, true));
    const details = el('details'); details.dataset.focusKey = `statistics:overview-source:${id}`;
    details.open = open.has(details.dataset.focusKey);
    const summary = el('summary', 'Definition och källuttag'); summary.dataset.focusKey = `statistics:overview-source-summary:${id}`;
    details.append(summary,
      el('p', data.indicator.description || 'Källan saknar definition.', 'knowledge-excerpt'),
      safeLink('Katalogmetadata · Kolada', data.indicator.source_url, 'source-chip'));
    data.source_urls.forEach((url, index) => details.append(safeLink(`Källuttag ${index + 1} · Kolada`, url, 'source-chip')));
    card.append(button, details);
    return card;
  }));
  const scroll = $('stat-overview-table-body').querySelector('.table-scroll')?.scrollLeft || 0;
  $('stat-overview-table-body').replaceChildren(table(
    `Överblick · ${year || 'år saknas'} · ${knowledgeGender(gender)} · varje rad har sin egen enhet, ingen totalsumma`,
    ['Nyckeltal och enhet', ...points.map(point => point.place?.title || point.id)],
    entries.map(({data, selection}) => [data.indicator.title, ...selection.points.map(point => point.value)])
  ));
  $('stat-overview-table-body').querySelector('.table-scroll').scrollLeft = scroll;
}
function knowledgeOptions(select, options, preferred) {
  const value = preferred ?? select.value;
  select.replaceChildren(...options.map(([id, label]) => {
    const option = el('option', label); option.value = id; return option;
  }));
  if (options.some(([id]) => String(id) === value)) select.value = value;
}
function knowledgeGeography(id) {
  return knowledge.boot?.geographies.find(row => row.id === id);
}
function knowledgeGender(value) {
  return ({T: 'Totalt', K: 'Kvinnor', M: 'Män'})[value] || 'Ej könsindelat / kod saknas';
}
function knowledgeGeographies() {
  const type = knowledge.series?.indicator?.municipality_type;
  return (knowledge.boot?.geographies || []).filter(row =>
    row.id === '0000' || type === 'A' || !type || row.type === type);
}
function knowledgeStatStatus(text, error = false, retry = error) {
  if ($('stat-status').textContent !== text) $('stat-status').textContent = text;
  $('stat-status').classList.toggle('error', error);
  $('stat-retry').hidden = !retry;
}
function knowledgeStatisticsUnavailable(title) {
  $('stat-title').textContent = title;
  knowledgeOptions($('stat-year'), [['', 'Inga år hämtade']]);
  unavailable($('stat-chart'), 'Inga värden visas. Välj Försök hämta igen.');
  $('stat-chart-caption').textContent = 'Saknat värde är inte noll.';
  if ($('stat-pair-caption')) $('stat-pair-caption').textContent = '';
  renderKnowledgeOverview();
}
function knowledgeSelectedRows() {
  const ids = [$('stat-geography').value, $('stat-compare').value].filter(Boolean);
  const gender = $('stat-gender').value;
  return (knowledge.series?.rows || []).filter(row =>
    ids.includes(row.municipality) && (row.gender ?? '') === gender);
}

async function loadKnowledge(refreshSeries = false) {
  if (knowledge.bootBusy) return;
  knowledge.bootBusy = true;
  try {
    const data = await fetchJSON('/api/statistics');
    if (!Array.isArray(data.geographies) || !Array.isArray(data.featured) || !data.coverage)
      throw new Error('Ogiltig statistiköversikt');
    knowledge.boot = data;
    const coverage = data.coverage;
    const municipalities = data.geographies.filter(row => row.type === 'K').length;
    const regions = data.geographies.filter(row => row.type === 'L' && row.id !== '0000').length;
    $('knowledge-summary').replaceChildren(
      knowledgeMetric(snapshotSite ? 'Numeriska värden i publiceringen' : 'Numeriska värden i lokal cache', fmt(coverage.numeric_values, 0),
        `${fmt(coverage.observations - coverage.numeric_values, 0)} ytterligare rader är saknade, flaggade eller raderade.`),
      knowledgeMetric(snapshotSite ? 'Nyckeltal i det publicerade urvalet' : 'Sökbara nyckeltalsdefinitioner', fmt(data.indicators_count, 0),
        `${fmt(coverage.loaded_indicators, 0)} tidsserier importerade. ${snapshotSite ? 'Urvalet utökas vid en ny publicering, inte vid val.' : 'Fler hämtas vid val.'}`),
      knowledgeMetric('Geografier i katalogen', `${municipalities} + ${regions}`,
        `Kommuner + regioner. Riket redovisas separat. År med källrader: ${coverage.first_year ?? '–'}–${coverage.last_year ?? '–'}.`)
    );
    const statusText = `${data.error ? `Källstatus: ${data.error} ` : ''}${data.refreshing ? 'Avgränsad bakgrundshämtning pågår. ' : ''}Katalog hämtad ${stamp(data.fetched_at)}. Antalen avser skilda saker, inte ett samlat evidensbetyg.`;
    if ($('knowledge-status').textContent !== statusText) $('knowledge-status').textContent = statusText;
    $('knowledge-status').classList.toggle('error', !!data.error);
    $('stat-catalogue-summary').textContent = `${snapshotSite ? 'Sök i publicerat urval' : 'Hitta fler nyckeltal'} · ${fmt(data.indicators_count, 0)} definitioner`;
    if ((snapshotSite || data.catalogue_complete) && !knowledge.initialized) {
      knowledge.initialized = true;
      knowledgeOptions($('stat-featured'), data.featured.filter(row => row.available).map(row => [row.id, row.title]), knowledge.kpi);
      knowledgeOptions($('stat-area'), [['', 'Alla områden'], ...data.areas.map(area => [area, area])]);
      await loadStatistics(knowledge.kpi);
    } else if (!knowledge.initialized) {
      knowledgeStatStatus('Nyckeltalskatalogen hämtas av insamlaren. Statistiken visas när katalogen är klar och kontrolleras var 15:e sekund medan sidan är öppen.');
    } else if (knowledge.initialized && (refreshSeries || data.refreshing || knowledge.series?.status === 'pending')) {
      await loadStatistics(knowledge.kpi, false, true);
    }
  } catch (error) {
    const statusText = `Kunskapsbanken kunde inte läsas: ${error.message}. ${knowledge.boot ? 'Tidigare översikt behålls.' : 'Inga värden antas.'}`;
    if ($('knowledge-status').textContent !== statusText) $('knowledge-status').textContent = statusText;
    $('knowledge-status').classList.add('error');
    if (!knowledge.initialized) {
      knowledgeStatStatus('Statistiken kunde inte läsas. Inga värden antas.', true);
      knowledgeOptions($('stat-featured'), [['', 'Inga nyckeltal hämtade']]);
      knowledgeStatisticsUnavailable('Statistiken är inte tillgänglig');
    }
  } finally {
    knowledge.bootBusy = false;
    if (snapshotUpdatePending && snapshotSite) {
      snapshotUpdatePending = false;
      queueMicrotask(() => loadKnowledge(true));
    }
  }
}

async function loadStatistics(id, jump = false, refresh = false) {
  const request = ++knowledge.seriesRequest, previous = knowledge.series;
  knowledge.kpi = id;
  if (!refresh) {
    knowledge.series = null;
    $('stat-title').textContent = 'Läser vald tidsserie…';
    $('stat-readout').replaceChildren();
    if ($('stat-pair-caption')) $('stat-pair-caption').textContent = '';
    $('stat-chart').replaceChildren();
    $('stat-chart-caption').textContent = '';
    $('stat-definition-body').replaceChildren();
    $('stat-table-body').replaceChildren();
    $('stat-comparison-body').replaceChildren();
    if ($('stat-distribution')) { $('stat-distribution').hidden = true; delete $('stat-distribution').dataset.fingerprint; }
    $('stat-export').disabled = true;
    knowledgeStatStatus(snapshotSite ? 'Läser den publicerade tidsserien…' : 'Läser lokal cache. Saknade serier köas till insamlaren…');
  }
  $('knowledge-statistics').setAttribute('aria-busy', 'true');
  try {
    const data = await fetchJSON(`/api/statistics/series?id=${encodeURIComponent(id)}`);
    if (request !== knowledge.seriesRequest) return;
    if (!Array.isArray(data.rows) || !Array.isArray(data.requested_years) || !Array.isArray(data.source_urls) ||
        (data.indicator && data.indicator.id !== id) || !['ready', 'pending', 'error'].includes(data.status))
      throw new Error('Ogiltigt tidsseriesvar');
    knowledge.series = data;
    rememberKnowledgeSeries(id, data, !refresh);
    if (data.indicator) {
      if (![...$('stat-featured').options].some(option => option.value === id)) {
        const option = el('option', data.indicator.title); option.value = id;
        $('stat-featured').append(option);
      }
      $('stat-featured').value = id;
      const geographies = knowledgeGeographies();
      const options = geographies.map(row => [row.id, row.title + (row.id === '0000' ? ' · nationell serie' : row.type === 'K' ? ' · kommun' : '')]);
      const primary = geographies.some(row => row.id === $('stat-geography').value) ? $('stat-geography').value
        : geographies.find(row => row.id === '0001')?.id || geographies.find(row => row.id !== '0000')?.id || '0000';
      const comparison = knowledge.initialized && !previous && data.indicator.municipality_type !== 'L'
        ? '1480' : $('stat-compare').value;
      knowledgeOptions($('stat-geography'), options, primary);
      knowledgeOptions($('stat-compare'), [['', 'Ingen jämförelse'], ...options], comparison);
      const genders = [...new Set(data.rows.map(row => row.gender ?? ''))].sort((a, b) => (a === 'T' ? -1 : b === 'T' ? 1 : a.localeCompare(b)));
      knowledgeOptions($('stat-gender'), (genders.length ? genders : ['T']).map(gender => [gender, knowledgeGender(gender)]));
      const years = [...new Set(data.rows.map(row => row.year))].sort((a, b) => b - a);
      const latestNumeric = knowledgeLatestYear(data.rows);
      knowledgeOptions($('stat-year'), years.map(year => [String(year), String(year)]),
        refresh && previous ? $('stat-year').value : String(latestNumeric || years[0] || ''));
      if (!years.length) knowledgeOptions($('stat-year'), [['', 'Inga år hämtade']]);
      const types = [...new Set(geographies.filter(row => row.id !== '0000').map(row => row.type))];
      knowledgeOptions($('stat-place-type'), [['K', 'Kommuner'], ['L', 'Regioner']].filter(([type]) => types.includes(type)),
        refresh && previous ? $('stat-place-type').value : data.indicator.municipality_type === 'L' ? 'L' : 'K');
    }
    if (!refresh) knowledge.placePage = 1;
    renderStatistics();
    if (jump) focusLocation($('stat-title'));
  } catch (error) {
    if (request !== knowledge.seriesRequest) return;
    knowledge.series = previous?.indicator?.id === id ? previous : null;
    const remembered = knowledge.overview.get(id);
    if (remembered) rememberKnowledgeSeries(id, {...remembered, status: 'error', error: `Tidsserien kunde inte läsas: ${error.message}. Senast hämtade värden behålls.`}, false);
    knowledgeStatStatus(`Tidsserien kunde inte läsas: ${error.message}. ${knowledge.series ? 'Tidigare data för samma nyckeltal behålls.' : 'Inga värden antas.'}`, true);
    if (knowledge.series) renderStatistics(false);
    else knowledgeStatisticsUnavailable('Tidsserien kunde inte visas');
  } finally {
    if (request === knowledge.seriesRequest) $('knowledge-statistics').setAttribute('aria-busy', 'false');
  }
}

function renderStatistics(updateStatus = true) {
  const data = knowledge.series;
  if (!data) return;
  const focused = $('knowledge-statistics').contains(document.activeElement) ? captureDataFocus() : null;
  const gender = $('stat-gender').value, year = Number($('stat-year').value);
  $('stat-title').textContent = data.indicator?.title || 'Nyckeltalets definition saknas';
  if (updateStatus) {
    knowledgeStatStatus(`${data.error ? `Problem vid hämtning: ${data.error} ` : ''}${data.status === 'pending' ? (snapshotSite ? 'Tidsserien var inte färdighämtad vid publiceringen. Inga värden antas och ingen bakgrundshämtning görs här. ' : 'Tidsserien står i kö och kontrolleras automatiskt var 15:e sekund medan sidan är öppen. Tidigare nyckeltal används inte som ersättning. ') : ''}${data.fetched_at ? `Källa: Kolada · hämtat ${stamp(data.fetched_at)}. ` : ''}${data.rows.length ? `${fmt(data.rows.length, 0)} källrader i denna serie. Samma år och könsindelning används i jämförelsen.` : 'Inga källrader tillgängliga ännu.'}`, !!data.error);
  }
  const selection = knowledgeSelection(data), ids = selection.points.map(point => point.id);
  const cards = selection.points.map((point, index) => {
    const card = knowledgeMetric(`${index ? '■' : '●'} ${point.place?.title || point.id}`, point.value,
      `${year || 'År saknas'} · ${knowledgeGender(gender)} · enhet enligt nyckeltalets titel`);
    if (selection.scale) card.append(comparisonBar(point.row.value, selection.scale.low, selection.scale.high));
    return card;
  });
  // Polite live region: re-render only on change so 15 s polls stay silent.
  const readoutKey = JSON.stringify([knowledge.kpi, selection]);
  if ($('stat-readout').dataset.fingerprint !== readoutKey || !$('stat-readout').childElementCount) {
    $('stat-readout').replaceChildren(...cards);
    $('stat-readout').dataset.fingerprint = readoutKey;
  }
  let pairCaption = $('stat-pair-caption');
  if (!pairCaption) {
    pairCaption = el('p', null, 'meta'); pairCaption.id = 'stat-pair-caption';
    $('stat-readout').after(pairCaption);
  }
  pairCaption.textContent = selection.note;
  $('stat-export').disabled = !knowledgeSelectedRows().length;
  renderKnowledgeChart();
  const definition = $('stat-definition-body');
  definition.replaceChildren(el('p', data.indicator?.description || 'Källan saknar definition.', 'knowledge-definition'));
  if (data.indicator) {
    definition.append(el('p', `${data.indicator.id} · ${data.indicator.operating_area || 'Verksamhet saknas'} · ${data.indicator.perspective || 'Perspektiv saknas'}`, 'meta'));
    definition.append(el('p', `Planerad publicering enligt katalogen: ${data.indicator.publication_date || 'saknas'}; referensperiod för den planerade publiceringen: ${data.indicator.publ_period || 'saknas'}. Detta är inte hämtningstid eller ett bevis för att nya värden redan finns.`, 'meta'));
    definition.append(safeLink('Katalogmetadata · Kolada', data.indicator.source_url, 'source-chip'));
  }
  data.source_urls.forEach((url, index) => definition.append(safeLink(`Källuttag ${index + 1} · Kolada`, url, 'source-chip')));
  definition.append(safeLink('Koladas användarvillkor', 'https://kolada.se/om-oss/api/', 'source-chip'));
  definition.append(el('p', 'Källa: Kolada för de återgivna värdena. Diagram, urval och sortering är denna tjänsts presentation, inte RKA:s granskning. Ingen interpolering, partipoäng eller tillskrivning av orsak görs. Definitioner och geografiska gränser kan ändras över tid; läs originalbeskrivningen.', 'meta'));
  const selected = knowledgeSelectedRows();
  const years = [...new Set([...data.requested_years, ...selected.map(row => row.year)])].sort((a, b) => b - a);
  $('stat-table-body').replaceChildren(table(
    `${data.indicator?.id || knowledge.kpi} · valda tidsserier · ${knowledgeGender(gender)}`,
    ['År', ...ids.map(id => knowledgeGeography(id)?.title || id)],
    years.map(point => [point, ...ids.map(id => knowledgeValue(selected.find(row => row.municipality === id && row.year === point)))])
  ));
  renderPlaceComparison();
  renderKnowledgeOverview();
  if (focused) restoreDataFocus(focused);
  queueSiteSearch();
}

function renderKnowledgeChart() {
  const data = knowledge.series, host = $('stat-chart');
  if (!host || !data) return;
  const ids = [...new Set([$('stat-geography').value, $('stat-compare').value].filter(Boolean))];
  const rows = knowledgeSelectedRows(), usable = rows.filter(knowledgeUsable);
  if (!usable.length) {
    unavailable(host, data.status === 'pending' ? 'Diagrammet visas när serien har hämtats.'
      : data.status === 'error' && !data.rows.length ? 'Serien kunde inte hämtas. Inga värden visas; välj Försök hämta igen.'
      : 'Inga oflaggade numeriska värden för dessa platser och denna könsindelning.');
    $('stat-chart-caption').textContent = 'Saknat värde är inte noll.';
    return;
  }
  const years = data.requested_years.length ? data.requested_years : rows.map(row => row.year);
  const first = Math.min(...years), last = Math.max(...years);
  const width = Math.max(240, host.clientWidth), height = 260;
  const values = usable.map(row => row.value);
  let low = Math.min(0, ...values), high = Math.max(0, ...values);
  if (low === high) high = low + 1;
  const magnitude = Math.max(Math.abs(low), Math.abs(high));
  const scientific = magnitude < 0.01 || magnitude >= 1e15;
  const pad = {left: scientific ? 104 : 76, right: 16, top: 16, bottom: 40};
  const x = year => pad.left + (year - first) / (last - first || 1) * (width - pad.left - pad.right);
  const y = value => height - pad.bottom - (value - low) / (high - low) * (height - pad.top - pad.bottom);
  const svg = svgEl('svg', {viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-labelledby': 'stat-svg-title stat-svg-desc'});
  svg.append(svgEl('title', {id: 'stat-svg-title'}, data.indicator?.title || 'Tidsserie'),
    svgEl('desc', {id: 'stat-svg-desc'}, `${ids.map(id => knowledgeGeography(id)?.title || id).join(' och ')}, ${first}–${last}. Gemensam nollbaserad skala. Saknade, flaggade och raderade värden bryter linjen. Exakta värden finns i tabellen.`));
  const axis = new Intl.NumberFormat('sv-SE', {
    notation: scientific ? 'scientific' : 'compact', maximumSignificantDigits: 3
  });
  [low, (low + high) / 2, high].forEach(value => {
    svg.append(svgEl('line', {x1: pad.left, x2: width - pad.right, y1: y(value), y2: y(value), class: 'grid-line'}),
      svgEl('text', {x: pad.left - 8, y: y(value) + 4, 'text-anchor': 'end', class: 'axis-text'}, value === 0 ? '0' : axis.format(value)));
  });
  [...new Set([first, Math.round((first + last) / 2), last])].forEach(year =>
    svg.append(svgEl('text', {x: x(year), y: height - 12, 'text-anchor': 'middle', class: 'axis-text'}, year)));
  const selectedYear = Number($('stat-year').value);
  if (selectedYear >= first && selectedYear <= last)
    svg.append(svgEl('line', {x1: x(selectedYear), x2: x(selectedYear), y1: pad.top, y2: height - pad.bottom, class: 'year-marker'}));
  ids.forEach((id, index) => {
    let path = '', previous = null;
    const points = rows.filter(row => row.municipality === id).sort((a, b) => a.year - b.year);
    points.forEach(row => {
      if (!knowledgeUsable(row)) { previous = null; return; }
      path += `${previous !== null && row.year === previous + 1 ? 'L' : 'M'}${x(row.year)},${y(row.value)} `;
      previous = row.year;
    });
    const cls = index ? 'stat-comparison' : 'stat-primary';
    svg.append(svgEl('path', {d: path, class: cls}));
    points.filter(knowledgeUsable).forEach(row => {
      const point = index ? svgEl('rect', {x: x(row.year) - 3, y: y(row.value) - 3, width: 6, height: 6, class: cls})
        : svgEl('circle', {cx: x(row.year), cy: y(row.value), r: 3, class: cls});
      point.append(svgEl('title', {}, `${knowledgeGeography(id)?.title || id} · ${row.year}: ${knowledgeValue(row)}`));
      svg.append(point);
    });
  });
  host.replaceChildren(svg);
  $('stat-chart-caption').textContent = `${ids.map((id, index) => `${index ? '■' : '●'} ${knowledgeGeography(id)?.title || id}: ${index ? 'streckad linje och fyrkanter' : 'heldragen linje och punkter'}`).join('. ')}. Prickad lodrät linje: valt år ${$('stat-year').value || 'saknas'}. ${knowledgeGender($('stat-gender').value)}. Enhet enligt titeln; ingen interpolation över luckor. Källa: Kolada.`;
}

function renderPlaceComparison() {
  const data = knowledge.series;
  if (!data || !knowledge.boot) return;
  const year = Number($('stat-year').value), gender = $('stat-gender').value;
  const query = $('stat-place-search').value.trim(), text = searchText(query);
  const level = knowledge.boot.geographies.filter(row => row.id !== '0000' && row.type === $('stat-place-type').value)
    .map(place => ({...place, row: data.rows.find(row => row.municipality === place.id && row.year === year && (row.gender ?? '') === gender)}));
  const rows = level.filter(place => searchText(place.title).includes(text));
  // One zero-based scale for the whole level, so bars stay comparable across pages and searches.
  const known = level.filter(place => knowledgeUsable(place.row)).map(place => place.row.value);
  const low = Math.min(0, ...known), high = Math.max(0, ...known);
  const sort = $('stat-sort').value;
  rows.sort((a, b) => {
    if (sort !== 'name') {
      if (knowledgeUsable(a.row) !== knowledgeUsable(b.row)) return knowledgeUsable(a.row) ? -1 : 1;
      if (knowledgeUsable(a.row) && a.row.value !== b.row.value)
        return (a.row.value - b.row.value) * (sort === 'high' ? -1 : 1);
    }
    return a.title.localeCompare(b.title, 'sv');
  });
  const pages = Math.max(1, Math.ceil(rows.length / 20));
  knowledge.placePage = Math.max(1, Math.min(knowledge.placePage, pages));
  const start = (knowledge.placePage - 1) * 20;
  const numeric = rows.filter(item => knowledgeUsable(item.row)).length;
  $('stat-comparison-status').textContent = !rows.length && query
    ? `Ingen plats matchar ”${query}”. Töm sökrutan för att se alla.`
    : `${numeric} av ${rows.length} platser i urvalet har ett oflaggat värde för ${year || 'valt år'}. Sida ${knowledge.placePage} av ${pages}.`;
  const marks = {[$('stat-geography').value]: ['●', 'huvudplats i diagrammet'], [$('stat-compare').value]: ['■', 'jämförelseplats i diagrammet']};
  $('stat-comparison-body').replaceChildren(table(
    `${data.indicator?.title || knowledge.kpi} (${data.indicator?.id || knowledge.kpi}) · ${year || 'år saknas'} · ${knowledgeGender(gender)} · stapel från noll, gemensam skala · ● huvudplats, ■ jämförelse`,
    ['Plats', 'Källans värde', 'Läs serien'],
    rows.slice(start, start + 20).map(place => {
      const button = el('button', `Visa ${place.title}`); button.type = 'button';
      button.addEventListener('click', () => {
        if (![...$('stat-geography').options].some(option => option.value === place.id)) {
          knowledgeStatStatus('Platsen ingår inte i nyckeltalets geografiska definition.', true, false); return;
        }
        $('stat-geography').value = place.id;
        renderStatistics(); focusLocation($('stat-title'));
      });
      const name = el('span', place.title), mark = marks[place.id];
      if (mark) {
        const symbol = el('span', `${mark[0]} `); symbol.setAttribute('aria-hidden', 'true');
        name.prepend(symbol); name.append(el('span', ` (${mark[1]})`, 'sr-only'));
      }
      const value = el('span', null, 'knowledge-bar-cell');
      value.append(el('span', knowledgeValue(place.row)));
      if (knowledgeUsable(place.row)) value.append(comparisonBar(place.row.value, low, high === low ? low + 1 : high));
      return [name, value, button];
    })
  ));
  $('stat-place-prev').disabled = knowledge.placePage <= 1;
  $('stat-place-next').disabled = knowledge.placePage >= pages;
  renderKnowledgeDistribution(level, year, gender);
}

// K1 (spec-infodesign §6): every place in the level as one tick on a zero-based scale, so a single value gains context.
// Lives next to the figure, never inside #stat-chart (one svg there). Search input does not change it (fingerprint).
function renderKnowledgeDistribution(level, year, gender) {
  const figure = $('stat-chart')?.closest('figure');
  if (!figure) return;
  let host = $('stat-distribution');
  if (!host) {
    host = el('div', null, 'k-dist'); host.id = 'stat-distribution';
    figure.after(host);
  }
  const places = level.filter(place => knowledgeUsable(place.row));
  const type = $('stat-place-type').value, noun = type === 'L' ? ['region', 'regioner'] : ['kommun', 'kommuner'];
  const fingerprint = JSON.stringify([knowledge.kpi, year, gender, type, $('stat-geography').value, $('stat-compare').value, places.map(place => place.row.value)]);
  if (host.dataset.fingerprint === fingerprint) return;
  host.dataset.fingerprint = fingerprint;
  if (places.length < 3) { host.hidden = true; host.replaceChildren(); return; }
  host.hidden = false;
  const values = places.map(place => place.row.value).sort((a, b) => a - b), n = values.length;
  const median = n % 2 ? values[(n - 1) / 2] : (values[n / 2 - 1] + values[n / 2]) / 2;
  const low = Math.min(0, values[0]), high = Math.max(0, values[n - 1]) === low ? low + 1 : Math.max(0, values[n - 1]);
  const at = value => `${((value - low) / (high - low) * 100).toFixed(2)}%`;
  const value = number => knowledgeNumber.format(Number(number.toPrecision(6)));
  const track = el('div', null, 'k-dist-track');
  track.dataset.fx = 'wipe'; track.dataset.fxKey = 'knowledge:distribution';
  track.setAttribute('aria-hidden', 'true');
  places.forEach(place => {
    const tick = el('span', null, 'k-dist-tick'); tick.style.left = at(place.row.value); track.append(tick);
  });
  const medianTick = el('span', null, 'k-dist-median'); medianTick.style.left = at(median);
  const medianLabel = el('span', `median ${value(median)}`, 'k-dist-median-label'); medianLabel.style.left = at(median);
  medianLabel.classList.toggle('is-end', (median - low) / (high - low) > .6);
  track.append(medianTick, medianLabel);
  const notes = [];
  [[$('stat-geography').value, '●', 'k-dist-primary'], [$('stat-compare').value, '■', 'k-dist-compare']].forEach(([id, symbol, cls], index) => {
    const place = places.find(item => item.id === id);
    if (!place || (index && id === $('stat-geography').value)) return;
    const marker = el('span', null, `k-dist-mark ${cls}`); marker.style.left = at(place.row.value);
    track.append(marker);
    const lower = values.filter(item => item < place.row.value).length;
    notes.push(`${symbol} ${place.title}: ${knowledgeValue(place.row)} · högre än ${lower} av ${n - 1} andra ${noun[1]}`);
  });
  const axis = el('div', null, 'k-dist-axis'); axis.setAttribute('aria-hidden', 'true');
  axis.append(el('span', value(low)), el('span', value(high)));
  const head = el('p', null, 'k-dist-head');
  head.append(el('strong', `${n} ${noun[1]}`), document.createTextNode(` · ${year} · ${knowledgeGender(gender)} · ett streck per ${noun[0]}`));
  const sentence = `Fördelning för ${n} ${noun[1]} med oflaggat värde ${year}: lägst ${value(values[0])}, median ${value(median)}, högst ${value(values[n - 1])}. ${notes.join('. ')}`;
  host.replaceChildren(head, track, axis,
    ...notes.map(note => el('p', note, 'k-dist-note')),
    el('p', sentence, 'sr-only'),
    el('p', 'Median och rangordning är beräknade här ur källans värden; ingen ranking av kvalitet. Saknade och flaggade värden ingår inte.', 'meta'));
}

async function searchStatistics(pageNumber = 1, jump = false) {
  const request = ++knowledge.catalogueRequest;
  const params = new URLSearchParams({...knowledge.catalogueQuery, page: String(pageNumber)});
  $('stat-search-status').textContent = snapshotSite ? 'Söker i publicerade nyckeltal…' : 'Söker i den lokala definitionskatalogen…';
  $('stat-search-prev').disabled = $('stat-search-next').disabled = true;
  $('stat-search-results').setAttribute('aria-busy', 'true');
  try {
    const result = await fetchJSON(`/api/statistics/indicators?${params}`);
    if (request !== knowledge.catalogueRequest) return;
    if (!Array.isArray(result.items) || !Number.isInteger(result.total)) throw new Error('Ogiltigt katalogsvar');
    knowledge.catalogue = result;
    $('stat-search-status').textContent = `${result.error ? `Källstatus: ${result.error}. ` : ''}${fmt(result.total, 0)} definitioner matchar${snapshotSite ? ` i urvalet av ${result.published_count} publicerade nyckeltal` : ''}. ${result.total ? `Sida ${result.page} av ${Math.ceil(result.total / result.page_size)}.` : 'Prova ett annat ord eller välj alla områden.'}`;
    $('stat-search-status').classList.toggle('error', !!result.error);
    $('stat-search-results').replaceChildren(...result.items.map(item => {
      const card = el('article', null, 'knowledge-result');
      const button = el('button', 'Visa tidsserien'); button.type = 'button';
      button.setAttribute('aria-label', `Visa tidsserien: ${item.title}`);
      button.addEventListener('click', () => {
        $('stat-catalogue').open = false;
        focusLocation($('stat-title'));
        loadStatistics(item.id, true);
      });
      card.append(el('div', `${item.id} · ${item.operating_area || 'Område saknas'}`, 'meta'),
        el('h4', item.title), el('p', item.description || 'Definition saknas i källan.', 'knowledge-excerpt'), button);
      return card;
    }));
    $('stat-search-prev').disabled = result.page <= 1;
    $('stat-search-next').disabled = result.page * result.page_size >= result.total;
    if (jump) focusLocation($('stat-catalogue-summary'));
  } catch (error) {
    if (request !== knowledge.catalogueRequest) return;
    $('stat-search-status').textContent = `Katalogsökning misslyckades: ${error.message}. Försök igen med sökknappen.`;
    $('stat-search-status').classList.add('error');
    $('stat-search-results').replaceChildren();
    $('stat-search-prev').disabled = $('stat-search-next').disabled = true;
    if (jump) focusLocation($('stat-search-status'));
  } finally {
    if (request === knowledge.catalogueRequest) $('stat-search-results').setAttribute('aria-busy', 'false');
  }
}

function knowledgeCSV() {
  const data = knowledge.series;
  if (!data) return '';
  const cell = value => {
    let text = value === null || value === undefined ? '' : String(value);
    if (typeof value !== 'number' && /^[=+\-@\t\r\n]/.test(text)) text = "'" + text;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const headers = ['nyckeltal', 'namn_och_enhet', 'definition', 'platskod', 'plats', 'år', 'kön', 'värde', 'källflagga', 'raderad', 'count', 'källuttag', 'hämtat'];
  const lines = knowledgeSelectedRows().map(row => [knowledge.kpi, data.indicator?.title || '', data.indicator?.description || '',
    row.municipality, knowledgeGeography(row.municipality)?.title || '', row.year, row.gender,
    row.value, row.status, row.deleted, row.count, data.source_urls.join(' | '), data.fetched_at]);
  return '\uFEFF' + [headers, ...lines].map(row => row.map(cell).join(';')).join('\r\n');
}

function documentTerms() {
  const yearOnly = ['sou', 'ds', 'dir', 'rir', 'kom'].includes($('document-type').value);
  const existing = $('document-term').value;
  const options = [['', 'Alla tillgängliga sedan 1961']];
  for (let year = new Date().getFullYear(); year >= 1961; year--) {
    const value = yearOnly || year < 1975 ? String(year) : `${year}/${String(year + 1).slice(-2)}`;
    options.push([value, value]);
  }
  knowledgeOptions($('document-term'), options, options.some(([id]) => id === existing) ? existing : '');
}
function syncKnowledgeParty() {
  const key = selectedPartyCodes().sort().join(',');
  $('document-scope').textContent = key ? `Dokumentens personkoppling: ${key.split(',').join(' + ')}. Ingen partitillskrivning av samhällsstatistiken.` : 'Alla partier i dokumentarkivet. Samhällsstatistiken är alltid gemensam kontext.';
  if (key === knowledge.partyKey) return;
  knowledge.partyKey = key;
  if (knowledge.documentQuery) {
    knowledge.documentQuery.party = key;
    loadDocuments(1);
  }
}

function openKnowledgeDocumentSearch(query, type) {
  if(typeof query !== 'string' || !query.trim() || query.trim().length > 200 ||
    ![...$('document-type').options].some(option => option.value === type)) {
    $('document-status').textContent = 'Dokumentsökningen kunde inte öppnas: ogiltigt sökord eller dokumenttyp.';
    $('document-status').classList.add('error');
    focusLocation($('document-status'));return;
  }
  $('document-search').value = query.trim();
  $('document-type').value = type;documentTerms();$('document-term').value = '';
  setSectionParty('knowledge',null);
  // Set the new scope before applySelection, so the old query is not fetched as an intermediate step.
  knowledge.partyKey = '';
  knowledge.documentQuery = {q:query.trim(),type,term:'',party:''};
  applySelection();
  loadDocuments();
  history.replaceState(null,'','#documents-title');
  focusLocation($('documents-title'));updateCurrentSection();
}

function knowledgeDocumentPreview(item) {
  const excerpt = typeof item.excerpt === 'string' ? item.excerpt.trim() : '';
  if (!excerpt) return '';
  // Prefer substance already present in the metadata, not a generated summary or a full-text fetch.
  const heading = item.type === 'mot' ? /Förslag till riksdagsbeslut\s*/i
    : item.type === 'prop' ? /Propositionens huvudsakliga innehåll\s*/i : null;
  const match = heading?.exec(excerpt);
  const start = match && excerpt.slice(match.index + match[0].length).trim() ? match.index + match[0].length : 0;
  const text = excerpt.slice(start).trim();
  let end = Math.min(text.length, 280);
  if (end < text.length && /\S/.test(text[end])) {
    const boundary = text.lastIndexOf(' ', end);
    if (boundary > 200) end = boundary;
  }
  return `${start ? '… ' : ''}${text.slice(0, end)}${end < text.length ? ' …' : ''}`;
}
function knowledgeDocumentCard(item) {
  const card = el('article', null, 'knowledge-result'); card.dataset.documentId = item.id;
  const head = el('div', null, 'doc-card-head'), body = el('div', null, 'doc-card-body');
  const kind = [item.type_label, item.subtype !== item.type_label && item.subtype !== item.type ? item.subtype : ''].filter(Boolean);
  const title = el('h4'); title.append(safeLink(item.title, item.url));
  const when = el('p', null, 'meta');
  const date = el('time', item.date || 'Dokumentdag saknas');
  if (/^\d{4}-\d{2}-\d{2}$/.test(item.date || '')) date.dateTime = item.date;
  when.append(date, document.createTextNode(` · ${item.term || 'Riksmöte saknas'}${item.reference ? ':' + item.reference : ''} · ${item.organ || 'Organ ej angivet'}`));
  head.append(el('p', kind.join(' · '), 'eyebrow'), title, when);
  const tags = el('p', null, 'doc-record-tags');
  if (item.type === 'ku-anm') tags.append(el('span', 'Anmälan · inte ett fastställt fel', 'evidence-badge'));
  else if (['mot', 'prop', 'bet'].includes(item.type)) tags.append(el('span', 'Förslag · inte beslut eller genomförande', 'evidence-badge'));
  if (tags.childNodes.length) head.append(tags);
  const authors = Array.isArray(item.authors) ? item.authors : [];
  const authorText = author => `${author.name || 'Namn saknas'}${author.source_party ? ' (' + author.source_party + ')' : ''}${author.role ? ' · ' + author.role : ''}`;
  head.append(el('p', authors.length
    ? `Personkoppling: ${authors.slice(0, 2).map(authorText).join('; ')}${authors.length > 2 ? `; ytterligare ${authors.length - 2} i källuppgifterna.` : ''}`
    : 'Person- och partiattribution saknas i denna metadatapost.', 'meta'));
  const parties = [...new Set(item.parties || [])].filter(code => CODES.includes(code));
  if (parties.length) {
    const marks = el('p', null, 'doc-record-tags');
    marks.append(...parties.map(code => mark(code, false)),
      el('span', `Personkoppling enligt källan: ${parties.join(', ')}.`, 'sr-only'));
    head.append(marks);
  }
  const preview = knowledgeDocumentPreview(item);
  body.append(el('p', preview ? 'Källans utdrag · inte en sammanfattning' : 'Kort beskrivning saknas i källans metadata.', 'meta'));
  if (preview) body.append(el('p', preview, 'knowledge-excerpt'));
  body.append(el('p', item.source_status
    ? `Källans dokumentstatus: ${item.source_status}. Metadata, inte ett verifierat beslut.`
    : 'Källans dokumentstatus saknas i denna metadatapost.', 'meta'));
  const details = el('details'); details.dataset.focusKey = `document:${item.id}`;
  details.append(el('summary', 'Hela metadatautdraget och källuppgifter'),
    el('p', item.excerpt || 'Källan saknar ett kort utdrag. Läs originalhandlingen för innehållet.', 'knowledge-excerpt'),
    el('p', authors.length ? authors.map(authorText).join('; ') : 'Personkopplingar saknas i källans metadata.', 'meta'),
    el('p', `Källans systemdatum: ${item.updated || 'saknas'}. Skiljt från dokumentdagen ${item.date || 'som saknas'}.`, 'meta'),
    safeLink('Originalmetadata · Sveriges riksdag', item.metadata_url, 'source-chip'));
  body.append(details);
  card.append(head, body);
  return card;
}

async function loadDocuments(pageNumber = 1, jump = false) {
  const request = ++knowledge.documentRequest;
  if (!knowledge.documentQuery) return;
  const params = new URLSearchParams({...knowledge.documentQuery, page: String(pageNumber)});
  $('document-status').textContent = snapshotSite ? 'Söker bara i det publicerade dokumenturvalet…' : 'Söker hos Riksdagen eller läser samma sparade söksida…';
  $('document-results').replaceChildren();
  $('document-source').replaceChildren();
  $('document-page').textContent = '';
  $('document-prev').disabled = $('document-next').disabled = true;
  $('document-results').setAttribute('aria-busy', 'true');
  try {
    const result = await fetchJSON(`/api/documents?${params}`);
    if (request !== knowledge.documentRequest) return;
    if (!Array.isArray(result.items) || (result.total !== null && !Number.isInteger(result.total)))
      throw new Error('Ogiltigt dokumentsvar');
    knowledge.documents = result;
    $('document-status').textContent = `${result.error ? `Källfel: ${result.error}. ${result.fetched_at ? (snapshotSite ? 'Tidigare publicerat underlag visas. ' : 'Tidigare svar på samma sökning visas. ') : ''}` : ''}${result.total === null ? 'Inget verifierat träffantal.' : snapshotSite ? `${fmt(result.total, 0)} träffar i urvalet av ${result.published_count} publicerade dokument. Inte ett träffantal för Riksdagens hela arkiv.` : `${fmt(result.total, 0)} träffar hos Riksdagen. ${result.items.length} dokumentmetadata visas här, senaste dokumentdag först.`}`;
    $('document-status').classList.toggle('error', !!result.error);
    if (!result.items.length) unavailable($('document-results'), result.error ? 'Inga sparade dokument för denna sökning.' : `Inga dokument matchar. Prova annat sökord, dokumenttyp, år eller partival. Det är inte bevis för att frågan saknar underlag.${knowledge.documentQuery.party ? ' Partivalet matchar bara dokument med personkoppling, till exempel motioner och interpellationer; betänkanden, utredningar och propositioner saknar ofta sådan koppling.' : ''}`);
    else $('document-results').replaceChildren(...result.items.map(knowledgeDocumentCard));
    $('document-results').classList.remove('doc-records');
    $('document-page').textContent = result.pages ? `Sida ${result.page} av ${fmt(result.pages, 0)}` : '';
    $('document-prev').disabled = !result.pages || result.page <= 1;
    $('document-next').disabled = !result.pages || result.page >= result.pages;
    $('document-source').append(safeLink(snapshotSite ? 'Urvalets ursprungliga sökfråga · Sveriges riksdag' : 'Exakt sökfråga · Sveriges riksdag', result.source_url, 'source-chip'),
      el('p', `Senast lyckade svar: ${stamp(result.fetched_at)} · senaste försök: ${stamp(result.attempted_at)}${result.cached ? ' · sparad söksida' : ''}.`, 'meta'));
    queueSiteSearch();
    if (jump) focusLocation($('documents-title'));
  } catch (error) {
    if (request !== knowledge.documentRequest) return;
    knowledge.documents = null;
    $('document-status').textContent = `Dokumentarkivet kunde inte läsas: ${error.message}. Sök igen för att försöka på nytt; tidigare sökningar används inte som nya träffar.`;
    $('document-status').classList.add('error');
    if (jump) focusLocation($('document-status'));
  } finally {
    if (request === knowledge.documentRequest) $('document-results').setAttribute('aria-busy', 'false');
  }
}

function renderSourceGuide() {
  if (!knowledge.guide) return;
  const words = searchText($('source-guide-search').value).split(/\s+/).filter(Boolean);
  const rows = knowledge.guide.sources.filter(source =>
    words.every(word => searchText(`${source.name} ${source.topic} ${source.description}`).includes(word)));
  const query = $('source-guide-search').value.trim();
  $('source-guide-status').textContent = !rows.length && query
    ? `Ingen källingång matchar ”${query}”. Töm sökrutan för att se alla ${knowledge.guide.sources.length}.`
    : `${rows.length} av ${knowledge.guide.sources.length} källingångar · guiden uppdaterad ${knowledge.guide.reviewed_at}. Externa portaler räknas inte som importerade data.`;
  $('source-guide-list').replaceChildren(...rows.map(source => {
    const card = el('article', null, 'knowledge-result'), heading = el('h4');
    heading.append(safeLink(source.name, source.url));
    card.append(el('p', source.access, 'eyebrow'), heading, el('p', source.topic, 'meta'),
      el('p', source.description), el('p', source.limit, 'meta'));
    return card;
  }));
}

$('stat-featured').addEventListener('change', () => loadStatistics($('stat-featured').value));
['stat-geography', 'stat-compare', 'stat-gender', 'stat-year'].forEach(id =>
  $(id).addEventListener('change', () => { knowledge.placePage = 1; renderStatistics(); }));
['stat-place-type', 'stat-sort'].forEach(id =>
  $(id).addEventListener('change', () => { knowledge.placePage = 1; renderPlaceComparison(); }));
$('stat-place-search').addEventListener('input', () => { knowledge.placePage = 1; renderPlaceComparison(); });
$('stat-place-prev').addEventListener('click', () => { knowledge.placePage--; renderPlaceComparison(); focusLocation($('stat-comparison').querySelector('summary')); });
$('stat-place-next').addEventListener('click', () => { knowledge.placePage++; renderPlaceComparison(); focusLocation($('stat-comparison').querySelector('summary')); });
$('stat-search-form').addEventListener('submit', event => {
  event.preventDefault();
  knowledge.catalogueQuery = {q: $('stat-search').value.trim(), area: $('stat-area').value};
  searchStatistics();
});
$('stat-catalogue').addEventListener('toggle', () => {
  if ($('stat-catalogue').open && !knowledge.catalogue) searchStatistics();
});
$('stat-search-prev').addEventListener('click', () => searchStatistics((knowledge.catalogue?.page || 1) - 1, true));
$('stat-search-next').addEventListener('click', () => searchStatistics((knowledge.catalogue?.page || 1) + 1, true));
$('stat-reset').addEventListener('click', () => {
  $('stat-geography').value = knowledge.series?.indicator?.municipality_type === 'L' ? '0001' : '0180';
  $('stat-compare').value = '';
  knowledgeOptions($('stat-gender'), [...$('stat-gender').options].map(option => [option.value, option.textContent]), 'T');
  $('stat-year').value = String(knowledgeLatestYear(knowledge.series?.rows || []));
  $('stat-place-search').value = ''; $('stat-sort').value = 'name';
  knowledge.placePage = 1; renderStatistics();
});
$('stat-export').addEventListener('click', () => {
  const csv = knowledgeCSV();
  if (!csv) { knowledgeStatStatus('Inga valda källrader att exportera.', true, false); return; }
  const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
  const link = el('a'); link.href = url; link.download = `kolada-${knowledge.kpi}-urval.csv`;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  knowledgeStatStatus(`CSV med ${knowledgeSelectedRows().length} källrader skapad: valda platser, alla år.`);
});
$('stat-retry').addEventListener('click', () => {
  focusLocation($('stat-title'));
  if (knowledge.initialized) loadStatistics(knowledge.kpi, false, !!knowledge.series); else loadKnowledge();
});
$('document-type').addEventListener('change', documentTerms);
$('document-search-form').addEventListener('submit', event => {
  event.preventDefault();
  knowledge.documentQuery = {q: $('document-search').value.trim(), type: $('document-type').value,
    term: $('document-term').value, party: selectedPartyCodes('knowledge').sort().join(',')};
  loadDocuments();
});
$('document-prev').addEventListener('click', () => loadDocuments((knowledge.documents?.page || 1) - 1, true));
$('document-next').addEventListener('click', () => loadDocuments((knowledge.documents?.page || 1) + 1, true));
$('source-guide-search').addEventListener('input', renderSourceGuide);

const knowledgeDefaults = {
  'stat-featured': () => 'N01951',
  'stat-geography': () => knowledge.series?.indicator?.municipality_type === 'L' ? '0001' : '0180',
  'stat-compare': () => '',
  'stat-gender': () => [...$('stat-gender').options].some(option => option.value === 'T') ? 'T' : $('stat-gender').options[0]?.value,
  'stat-year': () => String(knowledgeLatestYear(knowledge.series?.rows || [])),
  'stat-place-type': () => knowledge.series?.indicator?.municipality_type === 'L' ? 'L' : 'K',
  'stat-sort': () => 'name', 'stat-area': () => '',
  'document-type': () => 'mot', 'document-term': () => ''
};
Object.entries(knowledgeDefaults).forEach(([id, defaultValue]) => {
  $(id).title = 'Återställ med dubbelklick, Backsteg/Delete eller långtryck';
  resettable($(id), null, () => {
    const value = defaultValue();
    if ([...$(id).options].some(option => option.value === value)) {
      $(id).value = value; $(id).dispatchEvent(new Event('change', {bubbles: true}));
    }
  });
});

if (snapshotSite) {
  $('stat-catalogue-help').textContent = 'Sök bara bland publicerade nyckeltal. Övriga definitioner och nya tidsserier kräver originalkällan eller den lokala insamlaren.';
  $('documents-title').textContent = 'Dokument · publicerat urval';
  $('document-intro').textContent = 'Ett begränsat urval dokumentmetadata från publiceringstillfället. Sökning och filter gäller bara dessa poster, inte Riksdagens hela arkiv.';
  $('document-submit').textContent = 'Sök i publicerat urval';
  $('document-search-form').setAttribute('aria-label','Sök i publicerat dokumenturval');
  $('document-method').replaceChildren(
    document.createTextNode('Inga nya dokument hämtas av denna webbplats. Fler dokumenttyper och sökningar finns hos originalkällan. Ett tomt urval betyder inte att Riksdagen saknar handlingar. '),
    safeLink('Sök i hela Riksdagens arkiv', 'https://www.riksdagen.se/sv/dokument-och-lagar/'));
}
documentTerms();
syncKnowledgeParty();
loadKnowledge();
document.addEventListener('politix:snapshot-updated', () => {
  if (!snapshotSite) return;
  if (knowledge.bootBusy) {
    snapshotUpdatePending = true;
    return;
  }
  loadKnowledge(true);
});
fetchJSON('/source-guide.json').then(data => {
  if (!Array.isArray(data.sources) || !data.sources.every(row =>
    ['name', 'url', 'topic', 'access', 'description', 'limit'].every(key => typeof row[key] === 'string')))
    throw new Error('Ogiltig källguide');
  knowledge.guide = data; renderSourceGuide();
}).catch(error => { $('source-guide-status').textContent = `Källguiden kunde inte läsas: ${error.message}`; });
$('document-search-form').requestSubmit();
if (!snapshotSite) $('refresh').addEventListener('click', () => loadKnowledge(true));
function refreshKnowledgeAutomatically() {
  if (!snapshotSite && !document.hidden && !autoRefreshPaused && (knowledge.boot?.refreshing || knowledge.series?.status === 'pending')) loadKnowledge();
}
if (!snapshotSite) setInterval(refreshKnowledgeAutomatically, 15000);
