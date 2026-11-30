'use strict';

/* Source counts stay separate from vote counts. No roster inference or ranking.
   The native year select survives redraws; no DOM node is cached across renders. */
if (typeof inPartyScope === 'function') renderDissentHistory = inPartyScope('wildcards', renderDissentHistory);
const dissentHistoryUI = { year: null, open: new Map() };
const dissentHistoryCoverage = {
  complete: 'Komplett inventerat år',
  year_to_date: 'Hittills i år',
  partial: 'Delunderlag',
  pending: 'Väntar på årsdata'
};

/* Pure projection for tests: preserve published denominators and nulls, never
   reconstruct people counts from names or collapse party changes across rows. */
function dissentHistoryModel(history, requestedYear, codes = []) {
  const visible = [...new Set(codes)];
  const empty = error => ({ error, years: [], selected: null, codes: visible, maximum: 1 });
  if (!history) return empty(null);
  if (history.schema !== 1 || !Array.isArray(history.years) ||
      history.years.some(row => !Number.isSafeInteger(row?.year) || row.year < 2022 ||
        !Object.hasOwn(dissentHistoryCoverage,row.coverage) || !Array.isArray(row.parties)) ||
      new Set(history.years.map(row => row.year)).size !== history.years.length) {
    return empty('Årsunderlaget har ett ogiltigt format. Inga antal antas.');
  }
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const years = [...history.years].sort((a,b) => b.year - a.year).map(year => ({
    ...year,
    parties: visible.map(code => {
      const matches = year.parties.filter(row => row?.party === code),source = matches[0];
      const compared = integer(source?.compared_members) ? source.compared_members : null;
      const deviations = integer(source?.deviations) ? source.deviations : null;
      const cast = integer(source?.comparable_cast) ? source.comparable_cast : null;
      const count = source?.member_count;
      const invalid = !!source && (matches.length !== 1 || compared === null ||
        deviations === null || cast === null || compared > cast || deviations > cast ||
        (count !== null && (!integer(count) || !compared || count > compared || count > deviations)) ||
        (year.coverage === 'pending' && (count !== null || compared > 0)));
      return {
        party: code, member_count: !source || invalid ? null : count,
        compared_members: compared, deviations, comparable_cast: cast,
        members: Array.isArray(source?.members) ? source.members : [],
        error: invalid ? 'Ogiltigt eller motstridigt personantal i underlaget.' : null
      };
    })
  }));
  const selected = years.find(row => row.year === requestedYear) || years[0] || null;
  return {
    error: null, years, selected, codes: visible,
    maximum: Math.max(1,...(selected?.parties || []).map(row => row.member_count ?? 0))
  };
}

function dissentHistoryCount(row, coverage) {
  if (row.member_count === null) return 'Saknas';
  return `${coverage === 'partial' ? 'minst ' : ''}${fmt(row.member_count,0)}`;
}

function dissentHistoryVotes(year) {
  const covered = Number.isSafeInteger(year.covered_votes) && year.covered_votes >= 0;
  const total = Number.isSafeInteger(year.total_votes) && year.total_votes >= 0;
  return `${covered ? fmt(year.covered_votes,0) : 'Okänt antal'} verifierade omröstningar` +
    (total ? ` av ${fmt(year.total_votes,0)}` : ' · årstotal okänd');
}

function dissentHistoryDisclosure(key, label) {
  const details = el('details'),summary = el('summary',label);
  details.dataset.focusKey = key;summary.dataset.focusKey = key + ':summary';
  details.open = dissentHistoryUI.open.get(key) === true;
  details.addEventListener('toggle',event => {
    if (event.currentTarget.isConnected) dissentHistoryUI.open.set(key,event.currentTarget.open);
  });
  details.append(summary);
  return details;
}

function dissentHistoryResetYear() {
  const select = document.getElementById('dissent-history-year');
  if (!select || select.disabled || !select.options.length) return;
  select.value = select.options[0].value;
  select.dispatchEvent(new Event('input',{bubbles:true}));
  select.dispatchEvent(new Event('change',{bubbles:true}));
}

function dissentHistoryShell(host) {
  if (host.querySelector('#dissent-history-year')) return;
  host.classList.add('visual-summary');
  const heading = el('h3','Avvikande ledamöter · personer per år');
  heading.id = 'dissent-history-title';heading.tabIndex = -1;
  heading.dataset.focusKey = 'dissent:heading';
  const controls = el('div',undefined,'controls'),label = el('label','Diagramår');
  const select = el('select'),reset = el('button','Senaste året');
  label.htmlFor = 'dissent-history-year';
  select.id = 'dissent-history-year';select.dataset.focusKey = 'dissent:year';
  select.setAttribute('aria-controls','dissent-history-view');
  select.title = 'Dubbelklick, Backsteg/Delete eller långtryck: senaste året';
  select.addEventListener('change',event => {
    dissentHistoryUI.year = Number(event.currentTarget.value);
    renderDissentHistory();
  });
  reset.type = 'button';reset.id = 'dissent-history-year-reset';
  reset.dataset.focusKey = 'dissent:reset';
  reset.setAttribute('aria-label','Återställ diagrammet till senaste året i underlaget');
  reset.addEventListener('click',dissentHistoryResetYear);
  resettable(select,reset,dissentHistoryResetYear);
  const status = el('p',undefined,'meta');
  status.id = 'dissent-history-status';status.setAttribute('role','status');
  status.setAttribute('aria-atomic','true');
  const view = el('div');view.id = 'dissent-history-view';
  controls.append(label,select,reset);
  host.replaceChildren(heading,
    el('p','Personer med minst en avvikande röst. Inte ett mått på konflikt eller lojalitet.','notice'),
    controls,status,view);
}

function dissentHistoryGraphic(year, maximum) {
  // comparisonBar already supplies responsive SVGs. Do not put these in .chart:
  // its large-chart min-height would turn each compact bar into a 280px surface.
  const figure = el('figure'),heading = el('h4',`Personer · ${year.year}`);
  figure.dataset.dissentChart = String(year.year);
  heading.id = 'dissent-history-chart-title';
  figure.setAttribute('aria-labelledby',heading.id);
  figure.append(heading);
  const list = el('ul',undefined,'comparison-list');
  year.parties.forEach(row => {
    const item = el('li',undefined,'comparison-row');
    item.dataset.dissentParty = row.party;
    const button = partyButton(row.party,`${brand(row.party).name} (${row.party})`);
    button.dataset.focusKey = `dissent:chart:party:${row.party}`;
    button.append(el('span',row.party));button.title = brand(row.party).name;
    const value = el('div',undefined,'comparison-value');
    value.append(el('strong',dissentHistoryCount(row,year.coverage),'metric'),
      el('div',finite(row.compared_members) ? `${fmt(row.compared_members,0)} jämförda ledamöter` : 'Nämnare saknas','meta'));
    const graphic = row.member_count === null
      ? el('span',row.error ? 'Ogiltigt underlag · ingen stapel' : 'Ingen jämförelse · ingen stapel','meta')
      : comparisonBar(row.member_count,0,maximum,row.party);
    item.append(button,graphic,value);list.append(item);
  });
  figure.append(list,el('figcaption',
    year.parties.some(row => row.member_count !== null)
      ? `Gemensam skala: 0–${fmt(maximum,0)} personer. ${year.coverage === 'partial' ? 'Staplarna visar observerade lägstanivåer, inte färdiga årsantal.' : 'Noll gäller endast det jämförbara underlaget.'} Ordningen följer partivyn, inte antal.`
      : 'Inga jämförbara personantal för detta år och partiurval. Saknat underlag ritas inte som noll.'));
  return figure;
}

function dissentHistoryMatrix(model) {
  const headers = model.codes.map(code => {
    const button = partyButton(code,`${brand(code).name} (${code})`);
    button.dataset.focusKey = `dissent:matrix:party:${code}`;
    button.append(el('span',code));
    return button;
  });
  const matrix = table('År × parti · antal avvikande personer. Andra raden anger unika jämförda ledamöter. Minst = delunderlag; saknas ≠ noll.',
    ['År · täckning',...headers,'Omröstningar · hämtat'],
    model.years.map(year => {
      const label = el('div');
      label.append(el('strong',String(year.year)),el('div',dissentHistoryCoverage[year.coverage],'meta'));
      if (year.error) label.append(el('div','Källfel · se årets underlag','error'));
      const cells = year.parties.map(row => {
        const cell = el('div',undefined,'dissent-cell');
        cell.append(el('strong',dissentHistoryCount(row,year.coverage),'metric'),
          el('div',row.error ? 'Ogiltigt underlag' : finite(row.compared_members)
            ? `${fmt(row.compared_members,0)} jämförda` : 'Nämnare saknas',row.error ? 'error' : 'meta'));
        const step = dissentHistoryStep(row);
        if (step !== null) {
          cell.dataset.seq = String(step);
          cell.title = `${fmt(100 * row.member_count / row.compared_members,0)} % av jämförda ledamöter${year.coverage === 'partial' ? ' · minst, delunderlag' : ''}`;
          cell.append(el('span',` · ${cell.title}`,'sr-only')); // the tone's meaning, not only in a hover title
        }
        if (year.coverage === 'partial') cell.dataset.lowerBound = '';
        return cell;
      });
      const source = el('div');
      source.append(el('span',dissentHistoryVotes(year)),
        el('div',`Röstrader: ${stamp(year.as_of)}`,'meta'));
      return [label,...cells,source];
    }));
  matrix.dataset.focusKey = 'dissent:matrix';
  matrix.dataset.dissentMatrix = '';
  matrix.querySelectorAll('tbody tr').forEach((tr,index) => {
    if (model.years[index]?.year === model.selected?.year) tr.classList.add('is-selected-year');
  });
  // Heatmap key: share of compared members who dissented at least once. Partial years are lower bounds.
  const legend = heatLegend('Tonen = andel av jämförda ledamöter som avvek minst en gång. Delunderlag (minst) är lägstanivåer; saknas lämnas ofärgat.',
    dissentHistorySteps.map(([, label]) => label));
  const column = el('div',undefined,'dissent-matrix-col');
  column.append(matrix,legend);
  return column;
}
const dissentHistorySteps = [[0,'0 %'],[.15,'≤15 %'],[.3,'≤30 %'],[.45,'≤45 %'],[.6,'≤60 %'],[.75,'≤75 %'],[1,'>75 %']];
function dissentHistoryStep(row) {
  if (row.error || row.member_count === null || !finite(row.compared_members) || row.compared_members <= 0) return null;
  const share = row.member_count / row.compared_members;
  if (share <= 0) return 0;
  const index = dissentHistorySteps.findIndex(([limit],step) => step > 0 && step < 6 && share <= limit);
  return index === -1 ? 6 : index;
}

function dissentHistoryMembers(row, year) {
  const counts = new Map();
  row.members.forEach(member => counts.set(member?.id,(counts.get(member?.id) || 0) + 1));
  const members = row.members.filter(member => {
    const example = member?.example;
    return typeof member?.id === 'string' && /^\d{1,20}$/.test(member.id) && counts.get(member.id) === 1 &&
      typeof member.name === 'string' && member.name.trim() &&
      example && (example.recorded_party === row.party || (row.party === 'L' && example.recorded_party === 'FP')) &&
      evidenceDayValid(example.date) && example.date.startsWith(year.year + '-') &&
      example.date <= new Date().toISOString().slice(0,10) &&
      typeof example.vote_id === 'string' && example.vote_id.trim() &&
      ['Ja','Nej','Avstår'].includes(example.vote) && ['Ja','Nej','Avstår'].includes(example.majority) &&
      example.vote !== example.majority && safeLink('',example.source_url).hasAttribute('href');
  });
  return {members,incomplete:members.length !== row.member_count || members.length !== row.members.length};
}

function dissentHistoryEvidence(year) {
  const details = dissentHistoryDisclosure(`dissent:members:${year.year}`,`Ledamöter och primärkällor · ${year.year}`);
  details.id = 'dissent-members';
  details.append(el('p','Samma person kan förekomma i två partirader efter ett partibyte. Namn och id kommer från röstraderna. Ett exempel är ett belägg, inte en bedömning av personens motiv.','meta'));
  year.parties.forEach(row => {
    const block = dissentHistoryDisclosure(`dissent:members:${year.year}:${row.party}`,
      `${brand(row.party).name} · ${row.member_count === null ? 'personantal saknas' : dissentHistoryCount(row,year.coverage) + ' personer'}`);
    block.querySelector('summary').prepend(mark(row.party));
    block.append(el('p',`${finite(row.compared_members) ? fmt(row.compared_members,0) : 'Okänt antal'} unika jämförda ledamöter. ` +
      `Rösthändelser, inte personer: ${finite(row.deviations) ? fmt(row.deviations,0) : 'okänt antal'} avvikande av ` +
      `${finite(row.comparable_cast) ? fmt(row.comparable_cast,0) : 'okänt antal'} jämförbara avgivna röster.`,'meta'));
    if (row.member_count === null || row.member_count === 0) {
      block.append(el('p',row.error || (row.member_count === null
        ? 'Jämförbart personantal saknas. Frånvaro och lika största röstgrupper räknas inte som avvikelse.'
        : `Ingen avvikande ledamot i just de täckta jämförbara rösterna.${year.coverage === 'partial' ? ' Saknade omröstningar kan tillföra fler personer.' : ''}`),'meta'));
    } else {
      const {members,incomplete} = dissentHistoryMembers(row,year);
      if (incomplete) {
        block.append(el('p','Alla namngivna belägg kunde inte visas entydigt. Personantalet ovan är insamlarens beräknade antal, inte en ny namnräkning i vyn.','error'));
      }
      if (members.length) {
        const proofs = table(`${brand(row.party).name} · källbelagda personer ${year.year}`,
          ['Ledamot · käll-id','Avvikande röster','Exempel vid omröstningen','Primärkälla'],
          members.map(member => {
            const name = el('div'),example = member.example,observation = el('div');
            name.append(el('strong',member.name),el('div',member.id,'meta'));
            observation.append(el('span',`${example.recorded_party}: ${example.vote} · vanligaste partiröst: ${example.majority}`),
              el('div',`Exempel ${example.date} · första/sista avvikelse ${member.first_date || 'saknas'} / ${member.last_date || 'saknas'}`,'meta'));
            const link = safeLink('Visa omröstning',example.source_url);
            link.dataset.focusKey = `dissent:source:${year.year}:${row.party}:${member.id}:${example.vote_id}`;
            const sources = el('div');sources.append(link);
            if (example.date_source_url) {
              const dateLink = safeLink('Dokument med omröstningsdatum',example.date_source_url);
              dateLink.dataset.focusKey = `dissent:date-source:${year.year}:${row.party}:${member.id}:${example.vote_id}`;
              const dateSource = el('div');dateSource.append(dateLink);sources.append(dateSource);
            }
            return [name,Number.isSafeInteger(member.deviations) && member.deviations >= 1 ? fmt(member.deviations,0) : 'Saknas',observation,sources];
          }));
        proofs.dataset.focusKey = `dissent:proof-table:${year.year}:${row.party}`;
        block.append(proofs);
      }
    }
    details.append(block);
  });
  return details;
}

function dissentHistoryMethod(history, year) {
  const details = dissentHistoryDisclosure('dissent:method','Metod, inventeringar och täckning');
  details.append(el('p','En person räknas en gång per parti och år om minst en avgiven röst skiljer sig från partiets entydigt vanligaste röst. Parti vid voteringen, inte dagens tillhörighet. Frånvaro räknas inte.','meta'),
    el('p',typeof history.method === 'string' ? history.method : 'Metodtext saknas.','meta'),
    el('p','Åren har olika täckning. Jämför inte lägstanivåer med kompletta årsantal som en rangordning. Nämnaren är jämförda personer, aldrig dagens mandat.','meta'));
  if(history.error)details.append(el('p',history.error,'error'));
  const progress = history.progress || {},number = value => Number.isSafeInteger(value) && value >= 0 ? fmt(value,0) : 'okänt antal';
  details.append(el('p',`${history.refreshing ? 'Insamling pågår' : 'Historikinsamling'}: ` +
    `${number(progress.inventoried_terms)} av ${number(progress.total_terms)} inventeringar · ` +
    `${number(progress.covered_votes)} verifierade av ${number(progress.known_votes)} hittills inventerade omröstningar · ` +
    `${number(progress.pending_votes)} väntar på hämtning/omkontroll. Gäller hela insamlingen, inte partiurvalet.`,'meta'),
    el('p',`Senaste försök: ${stamp(history.checked_at)} · senaste lyckade källobservation: ${stamp(history.observed_at)}.`,'meta'));
  if (year) {
    details.append(el('p',`${year.year}: efterfrågad period ${year.from || 'saknas'}–${year.to || 'saknas'}. ` +
      `Täckta röstdatum: ${year.observed_from || 'saknas'}–${year.observed_to || 'saknas'}. Röstrader hämtade ${stamp(year.as_of)}.`,'meta'));
    if (year.error) details.append(el('p',year.error,'error'));
    const inventories = Array.isArray(year.inventories) ? year.inventories : [];
    const inventoryTable = table(`Inventeringar som behövs för kalenderåret ${year.year}`,
      ['Riksmöte','Läge','Verifierade omröstningar','Inventering kontrollerad','Källa'],
      inventories.map(row => {
        const link = safeLink('Riksdagens inventering',row.source_url);
        link.dataset.focusKey = `dissent:inventory:${row.term}`;
        const count = finite(row.covered_votes) ? fmt(row.covered_votes,0) : 'Saknas';
        return [row.term,{pending:'Väntar',partial:'Delunderlag',completed:'Täckt',error:'Källfel'}[row.status] || 'Okänt läge',
          `${count} av ${finite(row.total_votes) ? fmt(row.total_votes,0) : 'okänd total'}`,stamp(row.checked_at),link];
      }));
    inventoryTable.dataset.focusKey = `dissent:inventories:${year.year}`;
    details.append(inventoryTable);
    inventories.filter(row => row.error).forEach(row => details.append(el('p',`${row.term}: ${row.error}`,'error')));
  }
  const portal = safeLink('Riksdagens voteringsdata',history.source_url,'source-chip');
  portal.dataset.focusKey = 'dissent:portal';
  details.append(portal);
  return details;
}

function renderDissentHistory() {
  const host = document.getElementById('dissent-history');
  if (!host) return;
  const active = document.activeElement;
  const focusKey = host.contains(active) ? active.dataset?.focusKey : null;
  const scroll = new Map([...host.querySelectorAll('.table-scroll')].map(node => [node.dataset.focusKey,node.scrollLeft]));
  host.querySelectorAll('details[data-focus-key]').forEach(node => dissentHistoryUI.open.set(node.dataset.focusKey,node.open));
  const previousSelect = host.querySelector('#dissent-history-year');
  if (previousSelect?.value) dissentHistoryUI.year = Number(previousSelect.value);
  dissentHistoryShell(host);
  const history = state?.dissent_history;
  const model = dissentHistoryModel(history,dissentHistoryUI.year,
    parties().filter(code => CODES.includes(code) && isPartyVisible(code)));
  const select = host.querySelector('#dissent-history-year');
  const wanted = model.years.map(row => String(row.year));
  if (wanted.join(',') !== [...select.options].map(option => option.value).join(',')) {
    const existing = new Map([...select.options].map(option => [option.value,option]));
    select.replaceChildren(...wanted.map(value => {
      const option = existing.get(value) || el('option',value);option.value = value;return option;
    }));
  }
  select.disabled = !model.selected;
  host.querySelector('#dissent-history-year-reset').disabled = select.disabled;
  if (model.selected) {
    dissentHistoryUI.year = model.selected.year;
    if (select.value !== String(model.selected.year)) select.value = String(model.selected.year);
  }
  const status = model.selected
    ? `${model.selected.year} · ${dissentHistoryCoverage[model.selected.coverage]} · ${selectionLabel()}.`
    : 'Årsdata saknas ännu. Saknas är inte noll.';
  const live = host.querySelector('#dissent-history-status');
  if (live.textContent !== status) live.textContent = status;
  const view = host.querySelector('#dissent-history-view');
  view.replaceChildren();
  const errors = [...new Set([model.error,history?.persistence_error].filter(value => typeof value === 'string' && value))];
  errors.forEach(error => view.append(el('p',error,'error')));
  if(history?.error)view.append(el('p','Källfel i insamlingen. Tidigare verifierade observationer behålls; se Metod, inventeringar och täckning.','error'));
  if (model.selected && model.codes.length) {
    const visuals = el('div',undefined,'two-col');
    visuals.append(dissentHistoryGraphic(model.selected,model.maximum),dissentHistoryMatrix(model));
    view.append(visuals,
      el('p',`${model.selected.year}: ${dissentHistoryVotes(model.selected)}. ` +
        `Täckta röstdatum ${model.selected.observed_from || 'saknas'}–${model.selected.observed_to || 'saknas'} · ` +
        `röstrader hämtade ${stamp(model.selected.as_of)}.`,'meta'),
      dissentHistoryEvidence(model.selected));
  } else view.append(el('p',model.selected
    ? 'Det valda partiurvalet saknar partirader i denna åttapartijämförelse. Partilösa tillskrivs inte ett tidigare parti.'
    : 'Historikinsamlaren har ännu inte levererat årsdata. Inga personantal eller nollvärden antas.','notice'));
  if (history && !model.error) view.append(dissentHistoryMethod(history,model.selected));
  host.querySelectorAll('.table-scroll').forEach(node => {
    if (scroll.has(node.dataset.focusKey)) node.scrollLeft = scroll.get(node.dataset.focusKey);
  });
  if (focusKey && (!active.isConnected || active.disabled)) {
    const replacement = [...host.querySelectorAll('[data-focus-key]')].find(node =>
      node.dataset.focusKey === focusKey && !node.disabled &&
      node.matches('button,select,summary,a[href],[tabindex]') && node.getClientRects().length);
    (replacement || host.querySelector('#dissent-history-title')).focus({preventScroll:true});
  }
  if (typeof renderVerifiedWildcards === 'function') renderVerifiedWildcards();
}

if (typeof module !== 'undefined' && module.exports) module.exports = { dissentHistoryModel };
if (typeof document !== 'undefined') renderDissentHistory();
