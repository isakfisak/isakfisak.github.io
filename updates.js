'use strict';

renderConclusions = inPartyScope('overview', renderConclusions);
renderLatestInfo = inPartyScope('overview', renderLatestInfo);
renderScenarios = inPartyScope('power', renderScenarios);
renderCohesion = inPartyScope('wildcards', renderCohesion);
renderVerifiedWildcards = inPartyScope('wildcards', renderVerifiedWildcards);
renderTalman = inPartyScope('talman', renderTalman);
renderIntegrity = inPartyScope('integrity', renderIntegrity);
renderCabinet = inPartyScope('cabinet', renderCabinet);

const visitStorageKey = 'swedish-politics:visit:v1';
let previousVisit = null, visitStorageError = '', visitReadBlocked = false;
let updatesConnected = true, updatesRevision = '';
let conclusionsExpanded = false;
try {
  const saved = localStorage.getItem(visitStorageKey);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (parsed.version !== 1 || !Number.isFinite(Date.parse(parsed.last_visit)) ||
        !['polls', 'headlines', 'events'].every(key => Array.isArray(parsed[key]) && parsed[key].every(id => typeof id === 'string')) ||
        (parsed.motions !== undefined && (!Array.isArray(parsed.motions) || !parsed.motions.every(id => typeof id === 'string'))) ||
        !parsed.conclusions || typeof parsed.conclusions !== 'object' || Array.isArray(parsed.conclusions) ||
        !Object.values(parsed.conclusions).every(item => typeof item?.claim === 'string' && typeof item?.fingerprint === 'string' && Number.isFinite(Date.parse(item?.as_of)))) throw new Error('Ogiltig besökshistorik');
    if(parsed.motions === undefined)parsed.motions = [];
    previousVisit = parsed;
  }
} catch (error) {
  visitReadBlocked = true;
  visitStorageError = `Besökshistoriken kunde inte läsas: ${error.message}. Ingen tidigare historik skrivs över.`;
}

function updateBadge(text = 'NY') { return el('span', text, 'new-badge'); }
function evidenceBadge(level) {
  const labels = {1:'1 · Röstat i kammaren',2:'2 · Officiellt besked',3:'3 · Namngiven mediekälla',4:'4 · Anonyma medieuppgifter'};
  const badge = el('span', undefined, 'evidence-badge');
  badge.append(glyph('evidence', labels[level] ? level : 'none'), el('span', labels[level] || 'Ej bedömd textsignal'));
  return badge;
}
function updateAge(source) {
  if (!Number.isFinite(Date.parse(source?.fetched_at))) return el('p', 'Ingen giltig hämtningstid · källålder kan inte bekräftas.', 'freshness error');
  const elapsed = Date.now() - Date.parse(source.fetched_at);
  const age = Math.max(0, Math.floor(elapsed / 60000));
  const stale = elapsed < 0 || elapsed > (source.max_age_seconds || 1800) * 1000;
  return el('p', `${source.name} · hämtad ${stamp(source.fetched_at)} · ${age} min gammalt${source.error ? ' · källfel, äldre data' : ''}${stale ? ' · inaktuellt källsvar' : ''}${!updatesConnected ? ' · lokalt underlag kunde inte kontrolleras' : ''}`, `freshness${source.error || stale || !updatesConnected ? ' error' : ''}`);
}
function curatedAge(date, maxDays = 30) {
  const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
  const days = (Date.parse(today) - Date.parse(date)) / 86400000;
  if (!Number.isInteger(days) || days < 0) return el('p','Giltigt datum för manuell källgranskning saknas. Uppgifterna är inte aktuellhetsverifierade.','freshness error');
  return el('p',`Manuellt kontrollerat ${date} · ${days} kalenderdagar sedan granskningen${days >= maxDays ? ' · inaktuellt aktualläge, behöver ny källkontroll' : ''}${!updatesConnected ? ' · lokalt underlag kunde inte kontrolleras' : ''}. Historiska dokument ändras inte av detta.`,`freshness${days >= maxDays || !updatesConnected ? ' error' : ''}`);
}
function isFreshUpdate(source) {
  return !!source?.data && !source.error && Number.isFinite(Date.parse(source.fetched_at)) &&
    Date.now() >= Date.parse(source.fetched_at) &&
    Date.now() - Date.parse(source.fetched_at) <= (source.max_age_seconds || 1800) * 1000;
}
function updateHeadlineId(item) { return `${item.source}:${item.url}`; }
function updateEventId(event) { return `${event.date}:${event.title}:${event.source?.url || ''}`; }
function updateEvents() {
  const official = (context?.party_statuses || []).flatMap(p => (p.dissent || []).filter(d => d.evidence_level === 2).map(d => ({date:d.report_date,title:d.text,source:d.sources[0]})));
  return [...formationEvents(),...official];
}
function updateHeadlines() {
  const items = state?.archive?.items || Object.keys(OUTLETS).flatMap(source => (state?.sources?.[source]?.data?.items || []).map(item => ({...item,source})));
  return [...new Map(items.map(item => [updateHeadlineId(item),item])).values()];
}
function updateConclusionFingerprint(item) {
  let observation = item.evidence;
  if(item.id?.startsWith('policy:') && observation?.scope) {
    // A recheck timestamp alone is not a changed political observation.
    const {fetched_at,...scope} = observation.scope;
    observation = {...observation,scope};
  }
  return JSON.stringify([item.claim,item.rule,observation,item.source_urls || item.sources?.map(source => source.url)]);
}
function currentConclusions() {
  if (!updatesConnected) return [];
  return (state?.conclusions || []).filter(item => Number.isFinite(Date.parse(item.expires_at)) && Date.parse(item.expires_at) > Date.now() &&
    (item.type !== 'seat_arithmetic' || state?.scenarios?.proposal_status === 'scheduled') &&
    isFreshUpdate(state?.sources?.[item.type === 'seat_arithmetic' ? 'riksdag' : 'polls']));
}
function currentVisitConclusions() {
  return [...currentConclusions(),...(typeof currentPolicyObservations === 'function' ? currentPolicyObservations() : [])];
}
function isNewUpdate(kind, id) { return !!previousVisit && !previousVisit[kind].includes(id); }
function updateEvidenceRows(value, prefix = '') {
  if (value === null || value === undefined) return [[prefix || 'Värde','Saknas']];
  if (typeof value !== 'object') return [[prefix || 'Värde',typeof value === 'number' ? value.toLocaleString('sv-SE',{maximumFractionDigits:8}) : String(value)]];
  return Object.entries(value).flatMap(([key,item]) => updateEvidenceRows(item, `${prefix}${prefix ? ' / ' : ''}${key.replaceAll('_',' ')}`));
}
function saveVisitSnapshot(conclusions) {
  if (visitReadBlocked || !updatesConnected || !state?.sources || document.hidden) return;
  try {
    const snapshot = {version:1,last_visit:new Date().toISOString(),
      polls:(state.sources.polls?.data?.polls || []).map(p => p.id),
      headlines:updateHeadlines().map(updateHeadlineId),
      motions:[...new Set((state.motions?.data?.newest || []).map(item => item.id))],
      events:updateEvents().map(updateEventId),
      conclusions:Object.fromEntries(conclusions.map(item => [item.id,{claim:item.claim,as_of:item.as_of,fingerprint:updateConclusionFingerprint(item)}]))};
    localStorage.setItem(visitStorageKey, JSON.stringify(snapshot));
    visitStorageError = '';
  } catch (error) {
    visitStorageError = `Besökshistoriken kunde inte sparas: ${error.message}. NY-jämförelsen är inte beständig.`;
  }
}
function renderVisitStatus(conclusions) {
  if (visitStorageError) { $('visit-status').textContent = visitStorageError; $('visit-status').classList.add('error'); return; }
  $('visit-status').classList.remove('error');
  if (!previousVisit) { $('visit-status').textContent = 'Första besöket har inget tidigare underlag att jämföra med. Historiken sparas bara i denna webbläsare.'; return; }
  const polls = (state?.sources?.polls?.data?.polls || []).filter(p => p.kind !== 'exit_poll' && isNewUpdate('polls',p.id)).length;
  const headlines = updateHeadlines().filter(item => isNewUpdate('headlines',updateHeadlineId(item))).length;
  const events = updateEvents().filter(event => isNewUpdate('events',updateEventId(event))).length;
  const changes = conclusions.filter(item => previousVisit.conclusions[item.id]?.fingerprint !== updateConclusionFingerprint(item)).length;
  const motions = [...new Set((state?.motions?.data?.newest || []).map(item => item.id))].filter(id => isNewUpdate('motions',id)).length;
  $('visit-status').textContent = `${polls} ${polls === 1 ? 'ny mätning' : 'nya mätningar'}, ${headlines} ${headlines === 1 ? 'ny rubrik' : 'nya rubriker'}, ${events} ${events === 1 ? 'ny händelse' : 'nya händelser'}, ${motions} ${motions === 1 ? 'ny motion' : 'nya motioner'} och ${changes} ${changes === 1 ? 'ny/ändrad slutsats' : 'nya/ändrade slutsatser'} sedan ${stamp(previousVisit.last_visit)}. NY betyder nytt i underlaget, inte nödvändigtvis nypublicerat. Motionsjämförelsen gäller den begränsade listan över nyaste partikrediter.`;
}
function latestCard(title, extraClass = '') { const card = el('article',undefined,`info-card${extraClass ? ' ' + extraClass : ''}`); card.append(el('h4',title)); return card; }
function compactNewsTime(iso) {
  if (!Number.isFinite(Date.parse(iso))) return 'tid saknas';
  const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
  const itemDay = new Date(iso).toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
  const full = stamp(iso);
  return itemDay === today ? `Idag ${full.slice(-5)}` : full;
}
function headlineTokens(title) {
  return new Set(searchText(title).split(/[^a-z0-9]+/).filter(w => w.length >= 4));
}
function isNearDuplicateTitle(tokens, chosenTokens) {
  if (tokens.size < 3) return false;
  return chosenTokens.some(other => {
    if (other.size < 3) return false;
    let shared = 0;
    tokens.forEach(w => { if (other.has(w)) shared++; });
    return shared / Math.min(tokens.size, other.size) >= 0.6;
  });
}
function selectOverviewHeadlines(items, limit = 6) {
  const ordered = [...items].sort((a,b) => b.published_at.localeCompare(a.published_at) || a.source.localeCompare(b.source) || a.url.localeCompare(b.url));
  const picked = [], pickedIds = new Set(), pickedTokens = [], seenSources = new Set();
  const take = item => {
    picked.push(item); pickedIds.add(updateHeadlineId(item));
    pickedTokens.push(headlineTokens(item.title)); seenSources.add(item.source);
  };
  // Pass 1: newest non-duplicate headline per outlet for breadth without editorial ranking.
  for (const item of ordered) {
    if (picked.length >= limit) break;
    if (seenSources.has(item.source)) continue;
    if (isNearDuplicateTitle(headlineTokens(item.title), pickedTokens)) continue;
    take(item);
  }
  // Pass 2: fill remaining slots chronologically with non-duplicate headlines.
  for (const item of ordered) {
    if (picked.length >= limit) break;
    if (pickedIds.has(updateHeadlineId(item))) continue;
    if (isNearDuplicateTitle(headlineTokens(item.title), pickedTokens)) continue;
    take(item);
  }
  // Pass 3: if archive is very small, fill remaining chronologically.
  for (const item of ordered) {
    if (picked.length >= limit) break;
    if (pickedIds.has(updateHeadlineId(item))) continue;
    take(item);
  }
  return picked;
}
function newsAggregateFreshness() {
  const keys = Object.keys(OUTLETS);
  let ok = 0, errors = 0, stale = 0, newest = null;
  keys.forEach(key => {
    const src = state?.sources?.[key];
    const ts = Date.parse(src?.fetched_at);
    const valid = Number.isFinite(ts) && Date.now() >= ts;
    if (src?.error) errors++;
    else if (valid) ok++;
    if (!valid || Date.now() - ts > (src?.max_age_seconds || 1800) * 1000) stale++;
    if (valid && (!newest || ts > Date.parse(newest))) newest = src.fetched_at;
  });
  const ageMin = newest ? Math.max(0, Math.floor((Date.now() - Date.parse(newest)) / 60000)) : null;
  const bad = errors > 0 || stale > 0 || !updatesConnected;
  const text = newest
    ? `${ok}/${keys.length} redaktioner hämtade · senast ${stamp(newest)} (${ageMin} min sedan)${errors ? ` · ${errors} källfel` : ''}${stale && !errors ? ` · ${stale} äldre` : ''}${!updatesConnected ? ' · lokalt underlag ej verifierat' : ''}`
    : `0/${keys.length} redaktioner har giltig hämtningstid.`;
  return el('p', text, `freshness${bad ? ' error' : ''}`);
}
function renderLatestInfo() {
  const filter = selectedPartyCodes('overview');
  const actual2026 = election(2026);

  // Card 1: Latest polls with concrete top-line figures & election comparison
  const pollCard = latestCard('Senaste mätningar');
  const data = state?.sources?.polls?.data;
  const latestPolls = (data?.polls || []).filter(p => p.kind !== 'exit_poll').slice(-2).reverse();
  if (!latestPolls.length) {
    pollCard.append(el('p','Inga daterade mätningar tillgängliga.','empty'));
  } else {
    const primary = latestPolls[0];
    const head = el('p',undefined,'latest-poll-head');
    if (isNewUpdate('polls',primary.id)) head.append(updateBadge(),' ');
    head.append(el('strong',`${primary.date} · ${primary.company}${primary.company !== primary.house ? ' / ' + primary.house : ''}`),el('span',` · n=${primary.sample ?? 'saknas'}`,'meta'));
    pollCard.append(head);
    const shareEntries = Object.entries(primary.shares || {}).filter(([c,v]) => CODES.includes(c) && finite(v)).sort((a,b) => b[1] - a[1]);
    const shownCodes = filter.length
      ? shareEntries.filter(([c]) => filter.includes(c))
      : shareEntries.slice(0,4);
    if (shownCodes.length) {
      const strip = el('ul',undefined,'latest-poll-shares');
      shownCodes.forEach(([code,val]) => {
        const li = el('li');
        const delta = finite(actual2026?.shares?.[code]) ? val - actual2026.shares[code] : null;
        const m = mark(code,false);
        m.style.setProperty('--party-line',brand(code).line);
        li.append(m,el('span',`${brand(code).name}: `,'sr-only'),el('strong',`${fmt(val)}\u00a0%`),el('span',', ','sr-only'),
          delta !== null ? el('span',`${delta >= 0 ? '+' : '−'}${fmt(Math.abs(delta))}\u00a0pp`,'meta') : el('span','–','meta'));
        strip.append(li);
      });
      pollCard.append(strip,el('p','Förändring (±pp) jämför punktestimatet med valet 2026. Enskild mätning har felmarginal.','meta'));
    }
    if (latestPolls[1]) {
      const prev = latestPolls[1];
      const top3 = Object.entries(prev.shares || {}).filter(([c,v]) => CODES.includes(c) && finite(v)).sort((a,b) => b[1] - a[1]).slice(0,3);
      const line = el('p',undefined,'meta latest-poll-prev');
      if (isNewUpdate('polls',prev.id)) line.append(updateBadge(),' ');
      line.append(document.createTextNode(`Föregående: ${prev.date} · ${prev.company}${prev.company !== prev.house ? ' / ' + prev.house : ''} (n=${prev.sample ?? 'saknas'})${top3.length ? ` · ${top3.map(([c,v]) => `${c}\u00a0${fmt(v)}\u00a0%`).join(', ')}` : ''}`));
      pollCard.append(line);
    }
  }
  const pollFooter = el('div',undefined,'latest-card-footer');
  const opinionLink = el('a','Fler mätningar i Opinion →','history-link');
  opinionLink.href = '#opinion'; opinionLink.dataset.focusKey = 'latest:opinion-link';
  pollFooter.append(opinionLink,safeLink('Alla mätningar',state?.sources?.polls?.url,'source-chip'));
  pollCard.append(updateAge(state?.sources?.polls),pollFooter);

  // Card 2: Latest verified decisions & cabinet announcement (latest 3)
  const eventCard = latestCard('Senast verifierade besked');
  const baseEvents = updateEvents().filter(e => !e.scheduled && Date.parse(e.date) <= Date.now());
  const cab = context?.cabinet;
  if (cab?.announced_at && cab?.source?.url && !baseEvents.some(e => e.source?.url === cab.source.url)) {
    baseEvents.push({
      date:cab.announced_at,
      title:`${cab.name}: ${cab.ministers?.length || 0} statsråd anmälda (${(cab.coalition_parties || []).join(', ')})`,
      source:cab.source,
      verified_at:cab.verified_at || cab.announced_at
    });
  }
  const recentEvents = baseEvents.sort((a,b) => b.date.localeCompare(a.date)).slice(0,3);
  if (recentEvents.length) {
    const list = el('ul',undefined,'latest-events');
    recentEvents.forEach((ev,idx) => {
      const li = el('li');
      const row = el('div',undefined,'latest-event-row');
      const dateSpan = el('span',undefined,'latest-event-date');
      if (isNewUpdate('events',updateEventId(ev))) dateSpan.append(updateBadge(),el('span',' · ','sr-only'));
      dateSpan.append(document.createTextNode(day(ev.date)));
      row.append(dateSpan,el('span',' · ','sr-only'),el('span',ev.title,'latest-event-title'));
      li.append(row);
      const chip = sourceChip(ev.source);
      if (chip instanceof Node) chip.dataset.focusKey = `latest:event:${idx}`;
      li.append(chip);
      list.append(li);
    });
    eventCard.append(list);
  } else eventCard.append(el('p','Inget daterat besked verifierat.','empty'));
  const newestEvent = recentEvents[0];
  if (newestEvent?.recorded_at) eventCard.append(updateAge({...state.sources.votes,fetched_at:newestEvent.recorded_at}));
  else eventCard.append(curatedAge(newestEvent?.verified_at || context?.as_of));
  const eventFooter = el('div',undefined,'latest-card-footer');
  const tlLink = el('a','Hela tidslinjen →','history-link'); tlLink.href = '#power'; tlLink.dataset.focusKey = 'latest:timeline-link';
  const cabLink = el('a','Regeringen & ministrar →','history-link'); cabLink.href = '#cabinet'; cabLink.dataset.focusKey = 'latest:cabinet-link';
  eventFooter.append(tlLink,cabLink);
  eventCard.append(eventFooter);

  // Card 3 (:nth-child(3)): Outlet-diversified current news headlines (first <a> MUST be an archive headline!)
  const newsCard = latestCard('Nyast i nyhetsarkivet','info-card-news');
  const datedHeadlines = updateHeadlines().filter(i => i.published_at);
  const scopedHeadlines = filter.length
    ? datedHeadlines.filter(i => (i.parties || []).some(c => filter.includes(c)))
    : datedHeadlines;
  const picked = selectOverviewHeadlines(scopedHeadlines, 6);
  if (filter.length) {
    newsCard.append(el('p',`Urval efter partifilter: ${filter.map(c => brand(c).name).join(', ')} (${scopedHeadlines.length} rubriker i arkivet).`,'meta'));
  }
  if (picked.length) {
    const list = el('ul',undefined,'latest-news-list');
    picked.forEach(item => {
      const li = el('li');
      const link = safeLink(item.title,item.url,'latest-news-link');
      const meta = el('div',undefined,'latest-news-meta');
      if (isNewUpdate('headlines',updateHeadlineId(item))) meta.append(updateBadge(),el('span',' · ','sr-only'));
      meta.append(el('span',OUTLETS[item.source] || item.source,'latest-news-outlet'),el('span',' · ','sr-only'),el('span',compactNewsTime(item.published_at),'meta'));
      (item.parties || []).filter(c => CODES.includes(c)).forEach((c,idx) => {
        const m = mark(c,false);
        m.style.setProperty('--party-line',brand(c).line);
        meta.append(m,el('span',`${idx === 0 ? ' · ' : ', '}${brand(c).name}`,'sr-only'));
      });
      if (item.topics?.[0]) meta.append(el('span',' · ','sr-only'),el('span',item.topics[0],'latest-topic'));
      li.append(link,meta);
      list.append(li);
    });
    newsCard.append(list);
  } else {
    newsCard.append(el('p',filter.length ? 'Inga publiceringsdaterade rubriker i arkivet matchar valt parti.' : 'Inga publiceringsdaterade rubriker insamlade.','empty'));
  }
  newsCard.append(el('p','Senast publicerad rubrik per redaktion visas först (dubbletter hoppas över), därefter kronologiskt — ingen redaktionell rangordning.','meta latest-news-note'));
  const newsFooter = el('div',undefined,'latest-card-footer');
  newsFooter.append(newsAggregateFreshness());
  const allNews = el('a','Fler nyheter i Nyhetsbild →','history-link');
  allNews.href = '#news'; allNews.dataset.focusKey = 'latest:news-link';
  newsFooter.append(allNews);
  newsCard.append(newsFooter);

  // Card 4: Next verified scheduled event + compact live institutional snapshot when none scheduled
  const next = latestCard('Nästa verifierade plan','info-card-next');
  next.id = 'next-event-card';
  $('latest-info').replaceChildren(pollCard,eventCard,newsCard,next);
  updateCountdown();
}
function selectUpcomingAgenda(items, limit = 4) {
  const picked = [], seenDates = new Set();
  for (const item of items) {
    const d = item.decision_date || item.debate_date || '';
    if (d && !seenDates.has(d)) {
      picked.push(item); seenDates.add(d);
      if (picked.length >= limit) return picked;
    }
  }
  for (const item of items) {
    if (picked.length >= limit) break;
    if (!picked.includes(item)) picked.push(item);
  }
  return picked.sort((a,b) => (a.decision_date || a.debate_date || '').localeCompare(b.decision_date || b.debate_date || '') || a.code.localeCompare(b.code));
}
function updateCountdown() {
  const host = $('next-event-card');
  if (!host) return;
  const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
  const next = formationEvents().filter(e => e.scheduled && !e.plan_needs_review && (e.date.length === 10 ? e.date >= today : Date.parse(e.date) > Date.now())).sort((a,b) => a.date.localeCompare(b.date))[0];
  const agendaSource = state?.sources?.chamber_agenda;
  const upcoming = (agendaSource?.data?.upcoming || []).filter(item => (item.decision_date || item.debate_date || '') >= today);
  const pickedAgenda = selectUpcomingAgenda(upcoming,4);
  const latestProp = state?.sources?.propositions?.data?.items?.[0] || null;
  const needsFormationReview = state?.scenarios?.proposal_status === 'newer_vote_requires_verification';
  const eventId = next ? updateEventId(next)
    : `agenda:${needsFormationReview ? 'review' : 'ok'}:${pickedAgenda.map(r => r.id).join(',')}:${latestProp?.id || ''}`;
  const minutes = next ? Math.max(0,Math.ceil((Date.parse(next.date) - Date.now()) / 60000)) : 0;
  const days = Math.floor(minutes / 1440),hours = Math.floor(minutes % 1440 / 60);
  const text = next?.date.length === 10 ? 'Klockslag ej verifierat; ingen minutnedräkning.' : `${days} ${days === 1 ? 'dag' : 'dagar'} ${hours} ${hours === 1 ? 'timme' : 'timmar'} ${minutes % 60} ${minutes % 60 === 1 ? 'minut' : 'minuter'} kvar`;
  if (host.dataset.eventId === eventId) { const value = host.querySelector('.countdown-value');if(value)value.textContent = text;return; }
  const focus = host.contains(document.activeElement) ? captureDataFocus() : null;
  const headingText = next ? 'Nästa verifierade plan' : pickedAgenda.length ? 'Kommande beslut i kammaren' : 'Nästa verifierade plan';
  const heading = el('h4',headingText);heading.id = 'next-event-heading';heading.tabIndex = -1;
  host.replaceChildren(heading);host.dataset.eventId = eventId;
  if (next) {
    host.append(el('p',next.title),el('p',next.date.length === 10 ? next.date : stamp(next.date)),el('strong',text,'countdown-value'),sourceChip(next.source),el('p','Aviserad plan, inte garanti eller verifierat genomförande.','meta'));
  } else {
    if (needsFormationReview || !pickedAgenda.length) {
      host.append(el('p','Inget kommande daterat steg verifierat. Ett passerat datum bekräftar inte ett utfall.','meta'));
    }
    if (pickedAgenda.length) {
      const list = el('ul',undefined,'latest-agenda');
      pickedAgenda.forEach((item,idx) => {
        const li = el('li');
        const dateVal = item.decision_date || item.debate_date || '';
        const metaSpan = el('span',`${dateVal}${item.committee ? ' · ' + item.committee : ''}`,'latest-event-date');
        const link = safeLink(item.title,item.url,'latest-agenda-link');
        if (link instanceof Node) {
          link.dataset.focusKey = `next:agenda:${idx}`;
          const codeTag = el('span',` (${item.code})`,'meta');
          li.append(metaSpan,el('span',' · ','sr-only'),link,codeTag);
        } else {
          li.append(metaSpan,el('span',item.title,'latest-event-title'));
        }
        list.append(li);
      });
      host.append(list);
      const totalUp = agendaSource?.data?.upcoming_count || upcoming.length;
      host.append(el('p',`${totalUp} planerade kammarbeslut under riksmötet ${agendaSource?.data?.riksmote || '2026/27'}. Planerat beslutsdatum kan ändras av riksdagen.`,'meta latest-agenda-note'));
    }
    const snap = el('div',undefined,'latest-live-snapshot');
    if (latestProp) {
      const propLine = el('p',undefined,'latest-prop-line');
      propLine.append(el('strong','Senaste proposition/skrivelse: '),document.createTextNode(`${latestProp.date || ''} · ${latestProp.code}${latestProp.department ? ` (${latestProp.department})` : ''} — `));
      const pLink = safeLink(latestProp.title,latestProp.url);
      if (pLink instanceof Node) pLink.dataset.focusKey = 'next:latest-prop';
      propLine.append(pLink);
      snap.append(propLine);
    } else {
      const bits = [];
      if (context?.cabinet?.ministers?.length) {
        const cab = context.cabinet;
        const statusSuffix = cab.status === 'serving' && cab.announced_at ? `, tillträdd ${cab.announced_at}` : '';
        bits.push(`${cab.name}: ${cab.ministers.length} statsråd (${cab.coalition_parties.join(', ')}${statusSuffix})`);
      }
      const voteData = state?.sources?.votes?.data;
      if (voteData?.covered_votes) {
        bits.push(`Riksmötet ${voteData.riksmote || ''}: ${voteData.covered_votes} registrerade omröstningar`);
      }
      if (bits.length) snap.append(el('p',bits.join(' · ')));
    }
    const links = el('div',undefined,'latest-card-footer');
    if (pickedAgenda.length && agendaSource) links.append(updateAge(agendaSource));
    const cLink = el('a','Utforska Regeringen & ministrar →','history-link'); cLink.href = '#cabinet'; cLink.dataset.focusKey = 'next:cabinet-link';
    const kLink = el('a','Sök riksdagsdokument →','history-link'); kLink.href = '#knowledge'; kLink.dataset.focusKey = 'next:knowledge-link';
    links.append(cLink,kLink);
    snap.append(links);
    host.append(snap);
  }
  if (focus) restoreDataFocus(focus);
}
function renderConclusions(items,visitItems = currentVisitConclusions()) {
  $('conclusions').replaceChildren();
  if (!items.length) {
    $('conclusions').append(el('p',updatesConnected ? 'Inga slutsatser kan beläggas med aktuellt, tillräckligt färskt och felfritt underlag.' : 'Kontrollerat lokalt underlag saknas. Inga aktuella slutsatser visas från ett okontrollerat källsvar.','empty'));
  }
  const rank = {seat_arithmetic:0,poll_threshold:1,poll_gap:2,election_change:3};
  const ordered = [...items].sort((a,b) => (rank[a.type] ?? 50) - (rank[b.type] ?? 50) ||
    Math.abs(b.evidence?.numbers?.delta_pp || 0) - Math.abs(a.evidence?.numbers?.delta_pp || 0));
  if (ordered.length) {
    // O5: one-line index of every observation — read the set at a glance, then open a card for its evidence.
    const kinds = {seat_arithmetic:'Mandat',election_change:'Sedan valet',poll_threshold:'Spärren',poll_gap:'Avstånd'};
    const index = el('ol',undefined,'conclusion-index');
    index.setAttribute('aria-label',`${ordered.length} belagda observationer i korthet`);
    index.dataset.fx = 'rise';index.dataset.fxKey = 'conclusions:index';
    ordered.forEach(item => {
      const li = el('li'),kind = el('span',undefined,'conclusion-kind');
      li.dataset.conclusionType = item.type || 'other';
      kind.append(glyph('conclusion',item.type),el('span',kinds[item.type] || 'Observation'));
      li.append(kind);
      if (item.party && CODES.includes(item.party)) li.append(mark(item.party,false));
      li.append(el('span',item.claim.replace(/(\d)\.(\d)/g,'$1,$2'),'conclusion-claim'));
      index.append(li);
    });
    $('conclusions').append(index);
  }
  ordered.forEach((item,index) => {
    const card = el('article',undefined,'conclusion-card');
    card.dataset.conclusionId = item.id;
    if (index >= 5) card.hidden = !conclusionsExpanded;
    const old = previousVisit?.conclusions[item.id];
    if (previousVisit && old?.fingerprint !== updateConclusionFingerprint(item)) card.append(updateBadge(old ? 'NY · ändrad' : 'NY'));
    if (item.party) card.append(partyButton(item.party));
    card.append(el('h4',item.claim.replace(/(\d)\.(\d)/g,'$1,$2')),el('p',`Gäller per ${stamp(item.as_of)} · regel prövas på nytt vid uppdatering.`,'freshness'));
    const details = el('details');
    details.dataset.focusKey = `conclusion:${item.id}:evidence`;
    const summary = el('summary','Underlag, regel och begränsning');
    summary.dataset.focusKey = `conclusion:${item.id}:summary`;
    details.append(summary,el('p',`Regel: ${typeof item.rule === 'object' ? JSON.stringify(item.rule) : item.rule}`,'meta'),table(`Exakt slutsatsunderlag · ${item.id}`,['Fält','Observation'],updateEvidenceRows(item.evidence)));
    (item.source_urls || []).forEach(url => details.append(safeLink('Originalkälla',url,'source-chip')));
    if (item.limitations) details.append(el('p',Array.isArray(item.limitations) ? item.limitations.join(' ') : item.limitations,'meta'));
    if (old && old.fingerprint !== updateConclusionFingerprint(item)) details.append(el('p',`Föregående besöks observation (${stamp(old.as_of)}): ${old.claim}. Detta är historisk jämförelse, inte ett kvarhållet aktuellt påstående.`,'meta'));
    card.append(details); $('conclusions').append(card);
  });
  if (items.length > 5) {
    const more = el('button',conclusionsExpanded ? 'Visa bara fem observationer' : `Visa alla ${items.length} belagda observationer`);
    more.type = 'button';more.dataset.focusKey = 'conclusions:show-all';
    more.setAttribute('aria-expanded',String(conclusionsExpanded));
    more.setAttribute('aria-controls','conclusions');
    more.addEventListener('click',() => {
      conclusionsExpanded = !conclusionsExpanded;
      $('conclusions').querySelectorAll('.conclusion-card').forEach((card,index) => { if(index >= 5)card.hidden = !conclusionsExpanded; });
      more.textContent = conclusionsExpanded ? 'Visa bara fem observationer' : `Visa alla ${items.length} belagda observationer`;
      more.setAttribute('aria-expanded',String(conclusionsExpanded));
    });
    $('conclusions').append(more);
  }
  $('previous-conclusions').replaceChildren();
  const removed = Object.entries(previousVisit?.conclusions || {}).filter(([id]) => !visitItems.some(item => item.id === id));
  if (removed.length) {
    const details = el('details'),summary = el('summary',`${removed.length} tidigare slutsatser inte längre belagda här`);
    details.dataset.focusKey = 'previous-conclusions:details';summary.dataset.focusKey = 'previous-conclusions:summary';
    details.append(summary);
    removed.forEach(([,item]) => details.append(el('p',`${item.claim} — inte längre belagt i aktuellt tillgängligt underlag. Källfel/bortfall kan hindra prövning utan att bevisa motsatsen.`,'meta')));
    $('previous-conclusions').append(details);
  }
}
function canLoadDeclaredVotes() {
  const s = state?.scenarios;
  return !!s && !s.error && updatesConnected && isFreshUpdate(state?.sources?.riksdag) &&
    Object.values(s.declared || {}).some(d => ['yes','no','abstain'].includes(d.vote));
}
function renderScenarios() {
  const s = state?.scenarios,host = $('wildcard-scenarios');
  host.replaceChildren(el('h4','Oklara röster · möjliga scenarier'));
  $('load-declared-votes').disabled = !canLoadDeclaredVotes();
  if (!s || s.error || !updatesConnected || !isFreshUpdate(state?.sources?.riksdag)) { host.append(el('p',s?.error || 'Scenarier saknas utan kontrollerat lokalt underlag, färsk mandatlista och daterat kandidatunderlag.','empty')); return; }
  host.append(el('p',`${s.candidate} · ${s.unknown?.length || 0} partier med oklart röstbesked. Möjliga nej: ${s.min_no}–${s.max_no}.`),
    el('p',`${s.combinations} kombinationer: ${s.passing} godkänner och ${s.rejecting} förkastar förslaget. Kombinationer är inte sannolikheter.`,'meta'),
    el('p',s.method,'meta'),el('p',`Besked kontrollerade ${context?.declared_stances?.as_of || 'datum saknas'}; mandat ${stamp(state?.sources?.riksdag?.fetched_at)}.`,'freshness'));
  const details = el('details'),summary = el('summary','Röstbesked, utslagsgivande partier och utfall');
  details.dataset.focusKey = 'scenarios:details';summary.dataset.focusKey = 'scenarios:summary';
  details.append(summary);
  const declared = context?.declared_stances?.parties || {};
  details.append(table('Kandidatens uttryckliga röstbesked, inte antaganden från regeringsförslaget',['Parti','Besked','Underlag'],parties().filter(isPartyVisible).map(code => {
    const d = declared[code];return [brand(code).name,{yes:'Ja',no:'Nej',abstain:'Avstår',unknown:'Oklart'}[d?.vote] || 'Oklart',el('span',d?.text || 'Källbelagt röstbesked saknas.')];
  })));
  Object.entries(declared).filter(([code,d]) => isPartyVisible(code) && d.source).forEach(([,d]) => details.append(sourceChip(d.source,'Röstbeskedets källa')));
  details.append(table('Utslagsgivande vid något faktiskt enumererat scenario',['Parti','Mandat','Kombinationer av övriga röster där partiet avgör'],parties().filter(isPartyVisible).flatMap(code => (s.pivotal || []).filter(p => p.party === code).map(p => [brand(p.party).name,p.seats,p.other_combinations_that_change_result]))));
  if (finite(s.minimum_member_switches)) details.append(el('p',`Minsta individuella byte mellan nej och icke-nej över dessa scenarier: ${s.minimum_member_switches} ledamöter. Detta anger inte vem som byter röst.`,'meta'));
  details.append(table('Alla utfall grupperade efter antal nej, inte viktade sannolikheter',['Nej','Resultat','Kombinationer'],(s.outcomes || []).map(o => [o.no,o.passing ? 'Godkänns' : 'Förkastas',o.count])));
  host.append(details);
}
function renderDissent(item, lead = null) {
  const block = el('div');
  block.append(evidenceBadge(item.evidence_level),lead || el('p',item.text),el('p',`Publicerat ${item.report_date || 'datum saknas'} · kontrollerat ${item.verified_at || 'datum saknas'} · ${new Set((item.outlets || []).map(o => o.name)).size} angivna redaktioner.`,'freshness'));
  if (item.genre) block.prepend(el('span',`Texttyp: ${item.genre}`,'evidence-badge'));
  if (item.secondary_verified) block.prepend(el('span','† Bara verifierat i delegerad källgranskning','evidence-badge'));
  if (item.evidence_level >= 3) block.append(el('p','Återger en källas rapportering eller uttalande, inte ett här fastställt mötes- eller riksdagsutfall.','meta'));
  const linked = new Set();
  (item.outlets || []).forEach(o => {block.append(safeLink(o.name,o.url,'source-chip'));linked.add(o.url);});
  (item.sources || []).filter(s => !linked.has(s.url)).forEach(s => block.append(sourceChip(s)));
  if (item.limitation) block.append(el('p',item.limitation,'meta'));
  return block;
}
function verifiedIndependentRoster(data) {
  const members = data?.members,listed = data?.independent_members,total = data?.total;
  if (!Number.isInteger(total) || total < 335 || total > 349 || !Array.isArray(members) || members.length !== total || !Array.isArray(listed) ||
      members.some(member => typeof member?.id !== 'string' || !/^\d{1,20}$/.test(member.id) ||
        typeof member.name !== 'string' || !member.name.trim() || typeof member.party !== 'string' || !member.party.trim()) ||
      new Set(members.map(member => member.id)).size !== total) return null;
  const independent = members.filter(member => member.party === '-');
  if (listed.length !== independent.length || new Set(listed.map(member => member?.id)).size !== listed.length ||
      listed.some(member => !independent.some(row => row.id === member?.id && row.name === member.name && member.party === '-'))) return null;
  return independent;
}

function renderVerifiedWildcards() {
  const host = $('independents');
  if (!host) return;
  const focus = host.contains(document.activeElement) ? captureDataFocus() : null;
  const wasOpen = host.querySelector('[data-verified-history]')?.open === true;
  host.replaceChildren();
  const heading = el('h3','Verifierade personer och politiska vildar');
  heading.id = 'verified-wildcards-title';heading.tabIndex = -1;
  host.append(heading,el('p','Tre olika belägg: riksdagens ledamotslista, daterade besked om partilöshet och registrerade röstavvikelser. Inget av dem är ett omdöme om motiv eller moral.','meta'));

  const source = state?.sources?.riksdag,roster = verifiedIndependentRoster(source?.data);
  const rosterSource = safeLink('Riksdagens ledamotslista',source?.url);
  rosterSource.className = 'history-link';rosterSource.dataset.focusKey = 'verified:roster-source';
  if (roster === null || !rosterSource.hasAttribute('href')) {
    host.append(el('p','Partilös status kan inte styrkas mot en komplett, entydig ledamotslista med källänk. Det betyder inte noll partilösa.','error'));
  } else {
    const metric = el('div',undefined,'knowledge-metric');
    const count = el('strong',String(roster.length));count.dataset.independentCount = '';
    metric.append(el('span','Partilösa i senast hämtade riksdagslistan'),count,
      el('span',`Källans listdatum: ${source.data.source_date || 'saknas'}. Endast uttrycklig partimarkering ”-”.`));
    host.append(metric,el('p','Visas oavsett partiurval. Tidigare parti eller röstavsikter antas inte. Kommuner, regioner och tidigare mandatperioder ingår inte i denna lista.','meta'));
    if (roster.length) {
      const cards = el('div',undefined,'knowledge-results');
      roster.forEach(member => {
        const card = el('article',undefined,'knowledge-result');card.dataset.independentId = member.id;
        card.append(el('h4',member.name),el('p','Partilös · registrerat i källans lista','eyebrow'),el('p',`Käll-id: ${member.id}`,'meta'));
        cards.append(card);
      });
      host.append(cards);
    }
    host.append(rosterSource);
  }
  host.append(updateAge(source));

  const history = el('details');history.dataset.verifiedHistory = '';history.open = wasOpen;
  const summary = el('summary','Historiska politiska vildar · daterade besked');
  summary.dataset.focusKey = 'verified:history:summary';history.append(summary);
  history.append(el('p','Ett litet, källbelagt urval från riksdagen, inte en fullständig förteckning. Ett besked om att stanna styrker inte hela den efterföljande mandatperioden eller dagens status. Partiurvalet avser partiet som personen lämnade.','meta'));
  const records = evidence?.wildcards?.independent_history;
  if (!evidenceDayValid(evidence?.wildcards?.reviewed_at) || evidence.wildcards.reviewed_at > new Date().toISOString().slice(0,10) ||
      !Array.isArray(records) || new Set(records.map(row => row?.id)).size !== records.length ||
      records.some(row => typeof row?.id !== 'string' || !/^[a-z0-9-]+$/.test(row.id) ||
        typeof row.name !== 'string' || !row.name.trim() || !CODES.includes(row.former_party) ||
        !evidenceDayValid(row.event_date) || !evidenceDayValid(row.source?.date) ||
        row.event_date > row.source.date || row.source.date > evidence.wildcards.reviewed_at ||
        typeof row.text !== 'string' || !row.text.trim() || typeof row.source?.name !== 'string' ||
        !row.source.name.trim() || !safeLink('',row.source.url).hasAttribute('href'))) {
    history.append(el('p','Det historiska personunderlaget saknas eller har ogiltiga identiteter, datum eller källor. Inga personer antas.','error'));
  } else {
    const rows = records.filter(row => isPartyVisible(row.former_party)).sort((a,b) => b.event_date.localeCompare(a.event_date));
    const cards = el('div',undefined,'knowledge-results');
    rows.forEach(row => {
      const card = el('article',undefined,'knowledge-result');card.dataset.independentHistory = row.id;
      const affiliation = el('p',undefined,'legend');
      affiliation.append(mark(row.former_party),el('span',`Lämnade ${row.former_party} · besked ${row.event_date}`,'meta'));
      const link = safeLink(`${row.source.name} · ${row.source.date}`,row.source.url);
      link.className = 'history-link';link.dataset.focusKey = `verified:history:${row.id}:source`;
      card.append(el('h4',row.name),affiliation,evidenceBadge(3),el('p',row.text),link);
      cards.append(card);
    });
    if (!rows.length) cards.append(el('p','Inget historiskt exempel i det manuella urvalet för valt parti. Det bevisar inte att politiska vildar saknats.','meta'));
    history.append(cards);
  }
  history.append(curatedAge(evidence?.wildcards?.reviewed_at));host.append(history);

  if (typeof dissentHistoryModel !== 'function' || typeof dissentHistoryUI === 'undefined') {
    host.append(el('p','Voteringsvyn är inte tillgänglig ännu. Ledamotslistan och de historiska beskeden hålls separata.','notice'));
    if (focus) restoreDataFocus(focus);
    return;
  }
  const model = dissentHistoryModel(state?.dissent_history,dissentHistoryUI.year,CODES.filter(code => isPartyVisible(code)));
  const year = model.selected;
  host.append(el('h4',`Registrerade röstavvikelser${year ? ' · ' + year.year : ''}`));
  if (model.error || !year) {
    host.append(el('p',model.error || 'Namngivna voteringsbelägg saknas ännu. Det är inte ett konstaterande om hur någon har röstat.','error'));
  } else {
    host.append(el('p','”Joker” används här bara som ingång till en dokumenterad handling. Ett alfabetiskt valt exempel per parti visas; frånvaro räknas inte. En avvikande röst bevisar inte protest, partilöshet eller ett avgörande inflytande.','meta'),
      el('p',`${dissentHistoryCoverage[year.coverage]} · ${dissentHistoryVotes(year)} · parti vid omröstningen, inte dagens parti. Röstrader hämtade ${stamp(year.as_of)}.`,'freshness'));
    const cards = el('div',undefined,'knowledge-results');
    year.parties.forEach(row => {
      if (row.member_count === null || row.error) {
        cards.append(el('p',`${row.party}: ${row.error || 'Jämförbart personunderlag saknas.'}`,'error'));return;
      }
      if (!row.member_count) return;
      const {members,incomplete} = dissentHistoryMembers(row,year);
      if (incomplete) cards.append(el('p',`${row.party}: alla personbelägg kan inte visas entydigt. Endast giltiga, källänkade exempel används.`,'error'));
      const member = [...members].sort((a,b) => a.name.localeCompare(b.name,'sv'))[0];
      if (!member) return;
      const card = el('article',undefined,'knowledge-result'),example = member.example;
      card.dataset.verifiedVote = member.id;card.dataset.verifiedParty = row.party;
      const identity = el('p',undefined,'legend');
      identity.append(mark(row.party),el('span',`${row.party} vid omröstningen · ${example.date}`,'meta'));
      const link = safeLink(`Omröstning · ${member.name}`,example.source_url);
      link.className = 'history-link';link.dataset.focusKey = `verified:vote:${year.year}:${row.party}:${member.id}`;
      card.append(el('h4',member.name),identity,evidenceBadge(1),
        el('p',`Röstade ${example.vote}. Partiets vanligaste röst: ${example.majority}.`),
        el('p',`Käll-id: ${member.id}. Ärendets fullständiga sammanhang finns i primärkällan.`,'meta'),link);
      cards.append(card);
    });
    if (!cards.childElementCount) cards.append(el('p',`Inga namngivna avvikelser i just detta partiurval och täckta underlag.${year.coverage === 'partial' ? ' Saknade omröstningar kan ge fler exempel.' : ''}`,'meta'));
    host.append(cards);
    if (model.codes.length) {
      const all = el('a',`Alla namngivna belägg och antal · ${year.year} →`,'history-link');
      all.href = '#dissent-members';all.dataset.focusKey = 'verified:all-members';host.append(all);
    }
  }
  if (focus) restoreDataFocus(focus);
}

function renderCohesion() {
  const source = state?.sources?.votes,data = source?.data;
  $('cohesion-age').replaceChildren(updateAge(source));
  $('cohesion-age').append(el('p',`Ledningar och interna besked är manuellt källgranskade per ${context?.as_of || 'datum saknas'}, inte automatiskt uppdaterade av insamlaren.`,'freshness'));
  $('cohesion-age').append(curatedAge(context?.as_of));
  if (data) $('cohesion-age').append(el('p',`${data.riksmote || 'Riksmöte saknas'} · ${data.covered_votes ?? 'okänt antal'} täckta omröstningar${data.total_votes === null || data.total_votes === undefined ? '' : ' av ' + data.total_votes} · ${data.complete && isFreshUpdate(source) ? 'källans inventering komplett' : 'delunderlag eller inaktuellt källsvar, inte fullständig aktuell riksmötesstatistik'}. ${data.method || ''}`,'meta'));
  if (data?.rows_fetched_at) $('cohesion-age').append(el('p',`Röstrader hämtade ${stamp(data.rows_fetched_at)}; inventeringen kontrollerad ${stamp(data.coverage?.inventory_checked_at)}. Oförändrad inventering kan återanvända rader i högst sex timmar.`,'freshness'));
  renderVerifiedWildcards();
  const openDissent = new Set([...$('cohesion-cards').querySelectorAll('button[aria-expanded="true"][data-focus-key]')].map(btn => btn.dataset.focusKey));
  $('cohesion-cards').replaceChildren();
  const visibleCodes = parties().filter(code => CODES.includes(code) && isPartyVisible(code));
  // D4: leader tenure on one shared time axis. Unverified dates get no bar — never an implied short tenure.
  const leaderLanes = visibleCodes.flatMap(code => {
    const leader = context?.party_statuses?.find(p => p.party === code)?.leader;
    if (!leader) return [];
    const people = leader.people?.length ? leader.people : [leader];
    return people.map((person,index) => ({code,key:`${code}:${index}`,label:person.name,dated:evidenceDayValid(person.elected_on),
      spans:evidenceDayValid(person.elected_on) ? [{from:person.elected_on,to:null,label:`vald ${person.elected_on}`}] : []}));
  });
  if (leaderLanes.length) {
    const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
    const starts = leaderLanes.filter(lane => lane.dated).map(lane => lane.spans[0].from).sort();
    const tenure = el('div',undefined,'leader-tenure');
    if (starts.length) {
      const lanes = timeLanes(leaderLanes,{from:String(Number(starts[0].slice(0,4))),to:today,label:'Nuvarande partiledning · tid sedan valet till ordförande/språkrör',key:'cohesion:leader-tenure'});
      lanes.querySelectorAll('.time-lane').forEach(row => {
        const lane = leaderLanes.find(item => item.key === row.dataset.lane);
        if (lane && !lane.dated) row.querySelector('.time-lane-track')?.append(el('span','datum ej verifierat','tenure-missing'));
      });
      tenure.append(lanes,el('p',`Pil = pågår per ${today}. Ingen stapel betyder att valdatumet inte är verifierat här, inte en kort tid.`,'meta'));
    } else tenure.append(el('p','Inga verifierade valdatum för nuvarande partiledningar. Ingen tidslinje ritas.','empty'));
    $('cohesion-cards').append(tenure);
  }
  // D2: one shared scale for every party's deviation share, so the micro-bars compare across cards.
  const shareMax = Math.max(1,...visibleCodes.map(code => data?.parties?.[code]?.share).filter(finite).map(share => Math.ceil(100 * share)));
  visibleCodes.forEach(code => {
    const p = context?.party_statuses?.find(p => p.party === code),stats = data?.parties?.[code];
    const card = el('article',undefined,'cohesion-card');card.dataset.cohesionParty = code;card.id = 'cohesion-' + code;
    const heading = el('h3',undefined,'cohesion-heading'),button = partyButton(code);
    heading.id = 'cohesion-title-' + code;heading.tabIndex = -1;
    button.dataset.focusKey = `cohesion:${code}:party`;
    button.replaceChildren(identity(code),el('strong',brand(code).name));
    heading.append(button);card.append(heading);
    if (p?.leader) {
      card.append(el('p',`Ledning: ${p.leader.name}`),el('p',p.leader.people?.length ? p.leader.people.map(person => `${person.name}: vald ${person.elected_on}`).join(' · ') : `Vald ${p.leader.elected_on || 'exakt datum ej verifierat'}`,'meta'),sourceChip(p.leader.source,'Ledningskälla'));
      (p.leader.people || []).forEach(person => card.append(sourceChip(person.source,person.name)));
    } else card.append(el('p','Nuvarande ledning och valdatum är inte verifierade här.','empty'));
    if (p?.leadership) card.append(evidenceBadge(p.leadership.evidence_level),el('p',p.leadership.text,'meta'),sourceChip(p.leadership.source),el('p',`Manuellt kontrollerat ${p.leadership.verified_at}.`,'freshness'));
    card.append(el('h4','Registrerade kammarröster'));
    if (stats) {
      card.append(evidenceBadge(1),el('p',`${stats.deviations} av ${stats.comparable_cast} jämförbara ledamotsröster avviker från partiets entydigt vanligaste röst (${fmt(finite(stats.share) ? 100 * stats.share : null)} %).`));
      if (finite(stats.share)) {
        const micro = el('div',undefined,'cohesion-micro');
        micro.append(comparisonBar(100 * stats.share,0,shareMax,code),el('span',`skala 0–${shareMax} %, samma för alla partier`,'meta'));
        card.append(micro);
      }
      const details = el('details'),summary = el('summary','Statsministerprövningar och underlag');
      details.dataset.focusKey = `cohesion:${code}:votes`;summary.dataset.focusKey = `cohesion:${code}:summary`;
      details.append(summary);
      details.append(table(`${code}: registrerade statsministerröster, frånvaro exkluderad`,['Datum','Kandidat','Avgivna','Avvikelser','Andel %','Källa'],(stats.pm_votes || []).map(v => [v.date,v.candidate || 'Kandidat ej primärverifierad',v.cast,v.deviations,fmt(finite(v.share) ? 100 * v.share : null),safeLink('Votering',v.source_url)])));
      (stats.pm_votes || []).filter(v => v.deviants?.length).forEach(v => details.append(table(`Avvikelser i dokumenterad prövning ${v.date}`,['Ledamot','Röst','Partimajoritet'],v.deviants.map(d => [d.name,d.vote,d.majority]))));
      if (stats.tied_groups) details.append(el('p',`${stats.tied_groups} grupper utan entydig majoritet utelämnas från jämförelsen.`,'meta'));
      card.append(details);
    } else card.append(el('p','Inga jämförbara individuella voteringsdata tillgängliga. Noll avvikelser antas inte.','empty'));
    card.append(el('h4','Rapporterad intern oenighet'));
    const dissentItems = p?.dissent || [];
    if (!dissentItems.length) card.append(el('p','Inga källgranskade poster registrerade här. Detta belägger inte frånvaro av konflikt.','meta'));
    else {
      card.append(renderDissent(dissentItems[0]));
      if (dissentItems.length > 1) {
        const extra = el('div',undefined,'cohesion-dissent-extra');
        extra.id = `cohesion-dissent-extra-${code}`;
        dissentItems.slice(1).forEach(item => extra.append(renderDissent(item)));
        const key = `cohesion:dissent-more:${code}`;
        const wasOpen = openDissent.has(key);
        const btn = el('button',wasOpen ? `Dölj fler rapporterade poster (${dissentItems.length - 1})` : `Visa fler rapporterade poster (${dissentItems.length - 1})`,'pay-detail-toggle');
        btn.type = 'button';btn.dataset.focusKey = key;
        btn.setAttribute('aria-expanded',String(wasOpen));
        btn.setAttribute('aria-controls',extra.id);
        extra.hidden = !wasOpen;
        btn.addEventListener('click',() => {
          const next = btn.getAttribute('aria-expanded') !== 'true';
          btn.setAttribute('aria-expanded',String(next));
          btn.textContent = next ? `Dölj fler rapporterade poster (${dissentItems.length - 1})` : `Visa fler rapporterade poster (${dissentItems.length - 1})`;
          extra.hidden = !next;
        });
        card.append(btn,extra);
      }
    }
    $('cohesion-cards').append(card);
  });
  const signals = (state?.split_signals?.items || []).filter(item=>!selectedPartyCodes().length || (item.parties || []).some(isPartyVisible));
  $('split-signals').replaceChildren();
  if (!signals.length) $('split-signals').append(el('p','Inga matchade, partiidentifierade rubriksignaler i tillgängligt arkiv. Detta belägger inte frånvaro av motsättningar.','empty'));
  const list = el('ul',undefined,'statement-list');
  signals.slice(0,20).forEach(item => {
    const li = el('li');li.append(evidenceBadge(null),safeLink(item.title,item.url),el('p',`${OUTLETS[item.source] || item.source} · ${stamp(item.published_at || item.first_seen_at)} · ${(item.parties || []).join(', ')} · träff: ${(item.matched_terms || item.terms || []).join(', ')}`,'meta'));
    list.append(li);
  });
  $('split-signals').append(list,el('p',`Visar högst 20 av ${signals.length} signaler, inte en värdering av deras sanningshalt. ${state?.split_signals?.method || ''}`,'meta'));
  Object.keys(OUTLETS).forEach(key => $('split-signals').append(updateAge(state?.sources?.[key])));
}

function ratingChart(poll) {
  const groups = poll.groups || [],host = el('figure',undefined,'chart poll-rating');
  if (!groups.length || groups.some(g => !finite(g.value) || g.value < 0 || g.value > 100)) {
    host.append(el('p','Diagrammet saknar giltiga publicerade procentvärden. Inga uppskattningar ersätter dem.','empty'));return host;
  }
  const width = Math.min(640,$('talman-polls').clientWidth || 560);
  const svg = chart(width,groups.length * 50 + 30,poll.title,`${groups.map(g => `${g.measure}: ${fmt(g.value)} procent`).join('; ')}. Publicerade värden, inte ett neutralitetsbetyg.`);
  svg.setAttribute('role','img');
  const span = width - 202,base = groups.length * 50 + 8;
  [0,50,100].forEach(tick => {
    const x = 132 + span * tick / 100;
    svg.append(svgEl('line',{x1:x,x2:x,y1:10,y2:base,stroke:tick === 0 ? 'var(--muted)' : 'var(--line)',...(tick ? {'stroke-dasharray':'2 3'} : {}),class:'rating-tick'}),
      svgEl('text',{x,y:base + 16,'text-anchor':tick === 0 ? 'start' : tick === 100 ? 'end' : 'middle',class:'rating-tick-label'},`${tick} %`));
  });
  groups.forEach((g,index) => {
    const y = 14 + index * 50;
    svg.append(svgEl('text',{x:0,y:y+19},g.measure),svgEl('rect',{x:132,y,width:(width-202)*g.value/100,height:24,fill:'var(--accent)'}),svgEl('text',{x:width-8,y:y+19,'text-anchor':'end'},`${fmt(g.value)} %`));
  });
  host.append(svg,el('figcaption','Stapellängd på skalan 0–100 %. Kategorierna är institutets, inte vår värdering.','meta'));return host;
}

function talmanVoteStrip(vote) {
  const t = vote.totals,total = t.yes + t.no + t.abstain + t.absent;
  const byParty = vote.party_votes ? parties().filter(code => vote.party_votes[code]?.no > 0).map(code => ({n:vote.party_votes[code].no,code,style:'solid',label:`Nej ${brand(code).name}`})) : [];
  const known = byParty.reduce((n,s) => n + s.n,0);
  const segments = byParty.length && known === t.no ? byParty : [{n:t.no,code:null,style:'solid',label:'Nej'}];
  const strip = unitStrip(segments,total,{rule:175,ruleLabel:'175 nej fäller förslaget',label:`${day(vote.date)} · ${vote.candidate || 'kandidat ej primärverifierad'}`,key:`talman:vote:${vote.date}:${vote.candidate || ''}`});
  strip.classList.add('talman-vote-strip');
  strip.append(el('p',`Ja ${t.yes} · nej ${t.no} · avstår ${t.abstain} · frånvarande ${t.absent} av ${total}. Tom yta = inte nej.`,'meta'));
  return strip;
}

function renderTalman() {
  const t = evidence?.talman;
  const slots = ['identity','role','precedents','polls','statements','visibility','indicators'];
  slots.forEach(slot => $('talman-' + slot).replaceChildren());
  $('talman-identity').classList.remove('person-profile');
  if (!t?.person) {
    slots.forEach(slot => $('talman-' + slot).append(el('p','Verifierat talmansunderlag saknas ännu. Identitet, mätningar och bedömningar antas inte.','empty')));
    return;
  }
  const p = t.person;
  $('talman-identity').append(el('h3',p.name),el('p',`Partibakgrund: ${p.party ? brand(p.party).name + ' (' + p.party + ')' : 'ej verifierad'} · vald ${p.elected_on || 'datum ej verifierat'} · ${p.vote_result || 'Valresultat ej verifierat'}.`),sourceChip(p.source),el('p',`Kurerat underlag kontrollerat ${t.verified_at || 'datum saknas'}; inte automatisk fullständig neutralitetsprövning.`,'freshness'));
  if (p.background) $('talman-identity').append(el('p',p.background.text,'meta'),sourceChip(p.background.source));
  $('talman-identity').append(curatedAge(t.verified_at));
  if(p.name === 'Andreas Norlén') {
    const identity = $('talman-identity'),bio = el('div'),photo = el('figure',undefined,'speaker-portrait');
    const image = el('img'),caption = el('figcaption');
    image.src = 'assets/photos/andreas-norlen-2019.jpg';image.width = 500;image.height = 561;
    image.alt = 'Andreas Norlén på Bokmässan i Göteborg, september 2019.';image.loading = 'lazy';image.decoding = 'async';
    const credit = el('a','Bengt Oberger / CC BY-SA 4.0');credit.href = '#image-sources';
    caption.append('Porträtt från 2019. ',credit);photo.append(image,caption);
    bio.append(...identity.childNodes);identity.classList.add('person-profile');identity.replaceChildren(photo,bio);
  }
  const roles = el('ul');(t.role || []).forEach(r => { const li = el('li',r.text);if(r.source)li.append(sourceChip(r.source,r.reference || 'RF / RO'));if(r.additional_source)li.append(sourceChip(r.additional_source));roles.append(li); });
  $('talman-role').append(roles);
  const precedentRows = (t.precedents || []).map(e => {
    const links = el('div');(e.sources || (e.source ? [e.source] : [])).forEach(s => links.append(sourceChip(s)));
    const period = el('span',e.period);if(e.secondary_verified)period.append(el('span','† Delegerad källgranskning','evidence-badge'));
    if(e.period === '2026') {
      const votes = formationEvents().filter(v => v.kind === 'vote' && v.totals).sort((a,b) => a.date.localeCompare(b.date));
      votes.forEach(v => {if(!(e.sources || []).some(s => s.url === v.source.url))links.append(sourceChip(v.source));});
      return [period,`${e.speaker} / ${e.party}`,votes.map(v => `${day(v.date)} · ${v.candidate || 'kandidat ej primärverifierad'}`).join(' → '),votes.map(v => `${day(v.date)}: ${v.totals.no >= 175 ? 'förkastat' : 'godkänt'} · ja ${v.totals.yes}, nej ${v.totals.no}, avstår ${v.totals.abstain}, frånvarande ${v.totals.absent}`).join('; ') + '. Registrerade här, inte en garanti om fullständig senare bevakning.',links];
    }
    return [period,`${e.speaker} / ${e.party}`,(e.candidates || []).join(' → '),e.outcome,links];
  });
  const precedents = el('div',undefined,'precedent-cards');
  (t.precedents || []).forEach((record,index)=>{
    const card=el('article',undefined,'precedent-card'),details=el('details'),summary=el('summary','Prövningar och källor');
    details.dataset.focusKey=`talman:precedent:${record.period}`;summary.dataset.focusKey=`talman:precedent:${record.period}:summary`;
    card.append(el('h4',record.period),el('p',record.speaker,'precedent-speaker'),el('p',precedentRows[index][3],'precedent-outcome'));
    // T2: one node per documented attempt; 2026 adds the recorded vote strips (nej in party colour, rule at 175).
    // The outcome string is never parsed — numbers come only from formationEvents() totals.
    const attempts = record.period === '2026' ? formationEvents().filter(v => v.kind === 'vote' && v.totals).sort((a,b) => a.date.localeCompare(b.date)) : [];
    if(record.period === '2026') attempts.forEach(vote => card.append(talmanVoteStrip(vote)));
    else if((record.candidates || []).length) {
      const chain = el('ol',undefined,'attempt-chain');chain.dataset.fx = 'pop';chain.dataset.fxKey = `talman:attempts:${record.period}`;
      chain.setAttribute('aria-label',`${record.candidates.length} prövningar i ordning`);
      record.candidates.forEach(name => chain.append(el('li',name)));
      card.append(chain);
    }
    details.append(summary,el('p',precedentRows[index][2],'meta'));
    if(record.secondary_verified)details.append(el('p','† Delar är endast verifierade i delegerad källgranskning.','meta'));
    (record.sources || (record.source ? [record.source] : [])).forEach(source=>details.append(sourceChip(source)));
    if(record.period==='2026')formationEvents().filter(event=>event.kind==='vote' && event.totals).forEach(event=>details.append(sourceChip(event.source)));
    card.append(details);precedents.append(card);
  });
  const comparison=el('details'),comparisonTitle=el('summary','Jämför hela tidslinjen som tabell');
  comparison.dataset.focusKey='talman:precedents:table';comparisonTitle.dataset.focusKey='talman:precedents:table:summary';
  comparison.append(comparisonTitle,table('Dokumenterade regeringsbildningar, utan neutralitetsbetyg',['Period','Talman / partibakgrund','Prövningar i ordning','Utfall','Källor'],precedentRows),
    el('p','† = vissa uppgifter bara verifierade i delegerad källgranskning. Prövningsdatum skiljs från förslagsdatum; sonderingar och misstroenden räknas inte som förkastade talmansförslag.','meta'),updateAge(state?.sources?.votes));
  $('talman-precedents').append(el('p','Gemensam historik för talmansrollen, oberoende av partifiltret. Ingen neutralitetsrankning.','meta'),precedents,comparison);
  if (!t.polls?.length) $('talman-polls').append(el('p',`Ingen relevant publicerad talmansmätning verifierad i detta underlag. Sökningens datum: ${t.poll_search?.searched_at || 'ej angivet'}. Detta är inte bevis för att en mätning aldrig gjorts.`,'empty'));
  (t.polls || []).forEach(poll => {
    const block = el('article');block.append(el('h4',poll.title),el('p',`${poll.fieldwork} · n=${poll.sample ?? 'saknas'}`,'meta'),ratingChart(poll));
    if(poll.id==='infostat-talman-2026-11')block.append(el('p','Betyg på hanteringen av regeringsbildningen, inte ett neutralitetsmått. Fullständig frågeformulering saknas.','notice'));
    const details = el('details'),summary = el('summary','Mätfråga, metod, källa och tabell');
    details.dataset.focusKey = `talman:${poll.id}:table`;summary.dataset.focusKey = `talman:${poll.id}:summary`;
    details.append(summary,el('p',`Exakt fråga: ${poll.question || 'ej publicerad i källan'}.`),el('p',poll.method,'meta'),sourceChip(poll.source),
      table(`Publicerat opinionsunderlag om talmannen · ${poll.id}`,['Grupp','Mått','Andel %','Kategoriurval'],(poll.groups || []).map(g => [g.group,g.measure,fmt(g.value),g.sample ?? 'ej publicerat'])));
    if(poll.question_label)details.append(el('p',`Rapportens tabelletikett, inte en fullständig frågeformulering: ”${poll.question_label}”.`,'meta'));
    if(t.poll_search)details.append(el('p',`${t.poll_search.result} Sökdatum: ${t.poll_search.searched_at}. ${t.poll_search.scope}`,'meta'));
    block.append(details);
    if(!poll.party_breakdown)block.append(el('p','Inga staplar per partisympati: institutet har inte publicerat talmansbetyget uppdelat efter parti. Ingen nedbrytning uppskattas.','empty'));
    if (poll.limitation) details.append(el('p',poll.limitation,'meta'));
    $('talman-polls').append(block);
  });
  const scope = t.statement_scope || {};
  $('talman-statements').append(el('p',`Urval ${scope.from || 'start saknas'}–${scope.to || 'slut saknas'}: ${scope.method || 'Urvalsmetod ej verifierad'}. ${scope.complete ? 'Alla påträffade uttalanden inom det angivna urvalet redovisas.' : 'Kartläggningen är inte belagd som fullständig; sidornas antal får inte tolkas som hela debatten.'}`,'meta'));
  if(scope.coverage_note)$('talman-statements').append(el('p',scope.coverage_note,'meta'));
  if(scope.missing?.length)$('talman-statements').append(el('p',`Saknas i kartläggningen: ${scope.missing.join('; ')}.`,'meta'));
  const statements = (t.statements || []).filter(item=>item.speaker_type!=='party' || !selectedPartyCodes().length || (item.parties || [item.party]).some(isPartyVisible));
  $('talman-statements').append(el('p',`Partiföreträdare: ${selectionLabel()}. Experter, redaktioner och talmannens egna besked visas som gemensam kontext.`,'selection-scope'));
  $('talman-statements').append(el('p',`Registrerade uttalanden: ${statements.filter(s => s.stance === 'criticism').length} kritik, ${statements.filter(s => s.stance === 'defence').length} försvar, ${statements.filter(s => !['criticism','defence'].includes(s.stance)).length} övriga/blandade. Ingen automatisk tonanalys.`,'meta'));
  ['party','expert','editorial','analysis','speaker'].forEach(type => {
    const items = statements.filter(s => s.speaker_type === type);if(!items.length)return;
    const group = el('div');group.append(el('h4',{party:'Partiföreträdare',expert:'Experter',editorial:'Ledarsidor och kommentarer',analysis:'Journalistisk analys',speaker:'Talmannens egna besked'}[type]));
    const list = el('ul',undefined,'statement-list');
    items.forEach(item => {
      const li = el('li');
      const codes = parties().filter(code => (item.parties || [item.party]).includes(code));
      codes.forEach(code => {
        const button = partyButton(code);button.dataset.focusKey = `talman:${type}:${item.date}:${item.speaker}:${code}`;li.append(button);
      });
      // T1: party voices are summaries in a party-tinted box (stance = glyph + ink word, never red/green);
      // untested criticism from others is an allegation callout; everything else is context.
      const stanceKey = ['criticism','defence'].includes(item.stance) ? item.stance : 'other';
      const stanceText = {criticism:'Kritik',defence:'Försvar',other:item.stance === 'self_description' ? 'Egen beskrivning' : 'Övrigt / blandat'}[stanceKey];
      const stance = el('span',undefined,'stance-tag');stance.dataset.stance = stanceKey;
      stance.append(glyph('stance',stanceKey),el('span',stanceText));
      const when = `${item.date || 'datum saknas'} · sammanfattning, inte citat`;
      let lead;
      if(type === 'party') {
        lead = quoteBox({code:codes.length === 1 ? codes[0] : null,text:item.text,who:item.speaker,meta:when,verbatim:false,key:`talman:statement:${item.date}:${item.speaker}`});
        lead.prepend(stance);
      } else {
        lead = toneCallout(item.stance === 'criticism' ? 'allegation' : 'context',{title:item.speaker,body:item.text,meta:when});
        lead.querySelector('.tone-label')?.after(stance);
      }
      li.append(renderDissent({...item,report_date:item.date,sources:item.sources || (item.source ? [item.source] : [])},lead));
      if (item.editorial_stance) {li.append(el('p',`Redaktionens beteckning: ${item.editorial_stance.text}`,'meta'));if(item.editorial_stance.source)li.append(sourceChip(item.editorial_stance.source));}
      list.append(li);
    });
    group.append(list);$('talman-statements').append(group);
  });
  if(t.historical_statements?.length) {
    const details = el('details'),summary = el('summary','Historiskt exempel · inte med i 2026-räkningen');
    details.dataset.focusKey = 'talman:historical';summary.dataset.focusKey = 'talman:historical:summary';
    details.append(summary);t.historical_statements.forEach(item => details.append(el('h4',item.speaker),renderDissent({...item,report_date:item.date})));$('talman-statements').append(details);
  }
  if(t.complaint_search) {
    $('talman-statements').append(el('h4','Formella ärenden'),el('p',`${t.complaint_search.result} Sökdatum: ${t.complaint_search.searched_at}.`,'meta'));
    if(t.complaint_search.excluded)$('talman-statements').append(el('p',t.complaint_search.excluded.text,'meta'),sourceChip(t.complaint_search.excluded.source));
  }
  if (t.complaints?.length) $('talman-statements').append(table('Formella ärenden, inte bevis för att kritik är riktig',['Datum','Ärende','Status / utfall','Källa'],t.complaints.map(c => [c.date,c.text,c.outcome || 'Utfall ej verifierat',sourceChip(c.source)])));
  const matchingItems = state?.speaker_visibility?.items || [];
  const observed = state?.archive?.observed_days || {};
  const rows = Object.entries(observed).sort(([a],[b]) => a.localeCompare(b)).flatMap(([date,outlets]) => outlets.map(source => [date,OUTLETS[source],matchingItems.filter(i => i.source === source && i.first_seen_at.slice(0,10) === date).length]));
  const daily = Object.keys(observed).sort().slice(-14).map(date => ({date,count:matchingItems.filter(i => i.first_seen_at.slice(0,10) === date).length}));
  const figure = el('figure',undefined,'chart daily-counts'),maximum = Math.max(1,...daily.map(d => d.count));
  const width = Math.min(640,$('talman-visibility').clientWidth || 560);
  const svg = chart(width,daily.length * 32 + 24,'Talmannens rubriksynlighet över insamlingsdagar',daily.length ? `${daily.map(d => `${d.date}: ${d.count} rubriker`).join('; ')}. Första observation, inte publiceringsdag eller ton.` : 'Inga insamlingsdagar verifierade.');
  svg.setAttribute('role','img');
  daily.forEach((d,index) => {
    const y = index * 32;
    svg.append(svgEl('text',{x:0,y:y+20},d.date),svgEl('rect',{x:105,y:y+4,width:(width-175)*d.count/maximum,height:22,fill:'var(--accent)'}),svgEl('text',{x:width-8,y:y+20,'text-anchor':'end'},String(d.count)));
  });
  if(daily.length)figure.append(svg,el('figcaption',`Senast ${daily.length} observerade dagar (högst 14); skala 0–${maximum} rubriker. Fullständigt tillgängligt underlag i tabellen.`,'meta'));
  else figure.append(el('p','Inga observerade insamlingsdagar tillgängliga. Ingen rubriksynlighet uppskattas.','empty'));
  $('talman-visibility').append(el('p','Antal observerade rubriker med ordet talman/talmannen eller verifierat efternamn, inklusive genitiv. De kan avse rollen eller historiska talmän; inga ton- eller neutralitetsmått. Dag utan insamling är inte noll. Insamlingsdag (UTC) betyder minst en lyckad hämtning, inte täckning av ett helt dygn.','meta'),figure);
  chartTable($('talman-visibility'),'Talmansomnämnanden per första insamlingsdag (UTC)',['Insamlingsdag','Redaktion','Rubriker'],rows);
  const visibilityDetails = $('talman-visibility').querySelector('details');
  visibilityDetails.dataset.focusKey = 'talman:visibility:table';visibilityDetails.querySelector('summary').dataset.focusKey = 'talman:visibility:summary';
  Object.keys(OUTLETS).forEach(key => $('talman-visibility').append(updateAge(state?.sources?.[key])));
  $('talman-indicators').append(el('p','Ingen neutralitetspoäng eller dom ges. Jämför de dokumenterade formella reglerna, beslutens förlopp, publicerade frågor till allmänheten och avsändarna bakom kritik/försvar. Saknat underlag ersätts inte av slutsatser.'));
  (t.neutrality_indicators || []).forEach(item => $('talman-indicators').append(el('p',item.text),sourceChip(item.source)));
  if(t.search_log) {
    const details = el('details'),summary = el('summary','Söklogg och kvarvarande källluckor');
    details.dataset.focusKey = 'talman:search-log';summary.dataset.focusKey = 'talman:search-log:summary';
    details.append(summary,el('p',`Källområden: ${t.search_log.sources.join('; ')}.`,'meta'),el('p',`Sökteman: ${t.search_log.queries.join('; ')}.`,'meta'),el('p',`Begränsningar: ${t.search_log.limitations.join('; ')}.`,'meta'));$('talman-indicators').append(details);
  }
}

function markNewExistingItems() {
  document.querySelectorAll('#news-data .headlines li').forEach(li => {
    li.querySelector('.new-badge')?.remove();
    const url = li.querySelector('a')?.getAttribute('href'),source = li.closest('.news-edition')?.id.replace('news-','');
    if (url && isNewUpdate('headlines',`${source}:${url}`)) li.prepend(updateBadge());
  });
  document.querySelectorAll('#timeline li').forEach((li,index) => {
    li.querySelector('.new-badge')?.remove();
    const event = formationEvents().sort((a,b) => a.date.localeCompare(b.date))[index];
    if (event && isNewUpdate('events',updateEventId(event))) li.prepend(updateBadge());
  });
}
function renderUpdates(force = false, restore = true) {
  const visitItems = currentVisitConclusions();
  const key = JSON.stringify([updatesConnected,selectedPartyCodes('overview'),state?.conclusions,visitItems.map(item => [item.id,updateConclusionFingerprint(item)]),state?.scenarios,state?.split_signals,state?.sources,context?.party_statuses,context?.declared_stances,context?.cabinet?.verified_at,evidence?.talman,Math.floor(Date.now()/60000)]);
  if (!force && key === updatesRevision) { updateCountdown();return; }
  const focus = restore ? captureDataFocus() : null;
  const open = [...document.querySelectorAll('#conclusions details[open],#previous-conclusions details[open],#wildcard-scenarios details[open],#cohesion-cards details[open],#talman details[open]')].map(d => d.dataset.focusKey);
  const items = currentConclusions();
  renderLatestInfo();renderConclusions(items,visitItems);renderScenarios();renderCohesion();renderTalman();
  document.querySelectorAll('#conclusions details,#previous-conclusions details,#wildcard-scenarios details,#cohesion-cards details,#talman details').forEach(d => { if(d.dataset.focusKey && open.includes(d.dataset.focusKey))d.open=true; });
  saveVisitSnapshot(visitItems);renderVisitStatus(visitItems);markNewExistingItems();applySelection();
  if (focus) restoreDataFocus(focus);
  updatesRevision = key;
}
$('load-declared-votes').addEventListener('click',() => {
  if (!canLoadDeclaredVotes()) { $('vote-result').textContent = 'Inga aktuella, källbelagda explicita besked kan läsas in. Dina scenarioröster är oförändrade.';return; }
  const declared = state.scenarios.declared;
  document.querySelectorAll('[data-vote-party]').forEach(select => {
    const stance = declared[select.dataset.voteParty]?.vote;
    const value = ['yes','no','abstain'].includes(stance) ? stance : 'unset';
    ui.votes[select.dataset.voteParty] = value;select.value = value;
  });
  updateVotes();
});
setInterval(updateCountdown,30000);
document.addEventListener('visibilitychange',() => {if(!document.hidden)renderUpdates(true);});

const integrityLevels = {national:'Riksnivå',regional:'Regionnivå',local:'Kommunnivå'};
const integrityCategories = {resources:'Pengar & förmåner',interests:'Jäv & intressekonflikter',transparency:'Insyn & finansiering',commitments:'Löften & ändrade besked',conduct:'Ämbetsutövning & ansvar'};
const integrityLegal = {convicted:'Fällande dom enligt källan',acquitted:'Friande dom enligt källan',closed:'Nedlagt / inte vidare prövat',investigating:'Utredning enligt källan',charged:'Åtal enligt källan',oversight:'Tillsyns- / granskningskritik, inte brottmålsdom',not_established:'Inte rättsligt fastställt i detta underlag',reviewed_clear:'Granskat utan kritik i dessa delar, inte en brottmålsdom'};
const integrityStatusLabels = {convicted:'Fällande dom',acquitted:'Friande dom',closed:'Nedlagt / inte vidare prövat',investigating:'Utredning enligt källan',charged:'Åtal enligt källan',oversight:'Tillsyns- / granskningskritik',not_established:'Inte rättsligt fastställt här',reviewed_clear:'Granskat utan kritik i dessa delar'};
// Tones follow the source's own classification: a decided matter is a ruling, an untested one an allegation. Never good/bad.
const integrityTone = status => ['convicted','acquitted','closed','oversight','reviewed_clear'].includes(status) ? 'ruling' : 'allegation';

function integrityPackError(pack) {
  if(!pack)return 'Granskat ansvarsunderlag saknas. Inga ärenden eller rena register antas.';
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const date = evidenceDayValid;
  if(!date(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) || !text(pack.method) || !Array.isArray(pack.cases) ||
    !Array.isArray(pack.coverage) || pack.coverage.length !== CODES.length ||
    !CODES.every(code => pack.coverage.filter(row => row?.party === code && text(row.note)).length === 1))
    return 'Ansvarsunderlagets datum, metod eller åttapartitäckning är ogiltigt. Registret visas inte.';
  const ids = new Set();
  for(const item of pack.cases) {
    if(!item || !text(item.id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.id) || ids.has(item.id) ||
      !['title','party_context','place','period','summary','legal_summary','accountability','response','outcome'].every(key => text(item[key])) ||
      !Array.isArray(item.parties) || !item.parties.length || new Set(item.parties).size !== item.parties.length || !item.parties.every(code => CODES.includes(code)) ||
      !Object.hasOwn(integrityLevels,item.level) || !Object.hasOwn(integrityCategories,item.category) || !Object.hasOwn(integrityLegal,item.legal_status) ||
      !date(item.status_date) || item.status_date > pack.reviewed_at || !Array.isArray(item.limits) || !item.limits.length || !item.limits.every(text) ||
      !Array.isArray(item.sources) || !item.sources.length)
      return 'Ett ansvarsärende saknar giltig identitet, partikoppling, rättslig status eller begränsningar. Registret visas inte.';
    ids.add(item.id);
    for(const source of item.sources) {
      let url;
      try { url = new URL(source?.url); } catch (_) { return `Källänken för ${item.title} är ogiltig. Registret visas inte.`; }
      if(url.protocol !== 'https:' || !url.hostname || url.username || url.password || !text(source.name) || !text(source.supports) ||
        !['primary','reporting','response'].includes(source.kind) || (source.date !== null && (!date(source.date) || source.date > pack.reviewed_at)))
        return `Källunderlaget för ${item.title} är ogiltigt. Registret visas inte.`;
    }
  }
  return '';
}

function integrityMatches(item) {
  const query = $('integrity-search').value.trim().toLocaleLowerCase('sv');
  const terms = [item.title,item.place,item.period,item.party_context,item.summary,item.accountability,item.response,item.outcome,
    ...item.parties.map(code => `${code} ${brand(code).name}`)].join(' ').toLocaleLowerCase('sv');
  return ['level','category'].every(key => $('integrity-' + key).value === 'all' || $('integrity-' + key).value === item[key]) &&
    ($('integrity-legal').value === 'all' || $('integrity-legal').value === item.legal_status) && (!query || terms.includes(query));
}

function renderIntegrityCase(item, open) {
  const details = el('details',undefined,'info-card integrity-case'),summary = el('summary');
  details.id = `ansvarsarende-${item.id}`;
  details.dataset.focusKey = `integrity:case:${item.id}`;
  details.dataset.caseId = item.id;
  details.open = open;
  details.dataset.tone = integrityTone(item.legal_status);
  summary.dataset.focusKey = `integrity:case:${item.id}:summary`;
  const legalLine = el('span',undefined,'meta integrity-legal-line'),pill = el('span',undefined,'integrity-legal-pill');
  legalLine.dataset.caseStatus = item.legal_status;
  pill.append(glyph('legal',item.legal_status),el('span',integrityStatusLabels[item.legal_status]));
  legalLine.append(pill,el('span',`${integrityCategories[item.category]} · läge belagt i källa ${item.status_date}`));
  const where = el('span',undefined,'meta integrity-case-meta'),parties = el('span',undefined,'integrity-case-parties');
  item.parties.forEach(code => parties.append(mark(code,false),el('span',brand(code).name,'sr-only')));
  where.append(parties,el('span',`${integrityLevels[item.level]} · ${item.place} · händelseperiod ${item.period}`));
  summary.append(el('strong',item.title),where,legalLine);
  // The response is an attributed paraphrase (summary quote box, no invented speaker); outcomes stay neutral fact.
  const ruled = details.dataset.tone === 'ruling';
  const facts = el('dl');
  facts.append(el('dt','Dokumenterat / rapporterat'),el('dd',item.summary));
  const tones = el('div',undefined,'integrity-tones');
  tones.append(
    toneCallout(ruled ? 'ruling' : 'allegation',{title:'Rättsligt läge',body:item.legal_summary,meta:integrityLegal[item.legal_status]}),
    toneCallout('allegation',{title:'Etisk ansvarsfråga · attribuerad kritik, inte ett moraliskt betyg',body:item.accountability}),
    quoteBox({code:item.parties.length === 1 ? item.parties[0] : null,text:item.response,verbatim:false,
      who:item.parties.length === 1 ? 'Bemötande och rättelse' : `Bemötande och rättelse · ${item.parties.join(' / ')}`,meta:'sammanfattning av källorna, inte ett citat',key:`integrity:case:${item.id}:response`}),
    toneCallout('fact',{title:'Dokumenterade följder',body:item.outcome}));
  const context = el('dl');
  context.append(el('dt','Partikoppling vid händelsen'),el('dd',item.party_context));
  const limits = el('ul');
  item.limits.forEach(value => limits.append(el('li',value)));
  details.append(summary,facts,tones,context,el('h4','Vad underlaget inte avgör'),limits,el('h4','Källor · vad varje länk belägger'));
  const kinds = {primary:'Primärkälla',reporting:'Rapportering',response:'Bemötande'};
  item.sources.forEach((source,index) => {
    const link = safeLink(`${source.name} · ${source.date || 'publiceringsdatum saknas'}`,source.url,'source-chip');
    link.dataset.focusKey = `integrity:case:${item.id}:source:${index}`;
    details.append(link,el('p',`${kinds[source.kind]}: ${source.supports}`,'meta'));
  });
  return details;
}

function renderIntegrity() {
  const host = $('integrity-cases'),overview = $('integrity-overview'),coverage = $('integrity-coverage'),sourceState = $('integrity-source-state');
  const toplist = $('integrity-toplist');
  const focus = document.activeElement?.closest('#integrity') ? captureDataFocus() : null;
  const open = new Set([...host.querySelectorAll('details[open]')].map(node => node.dataset.caseId));
  const rankingOpen = new Set([...toplist.querySelectorAll('details[open]')].map(node => node.dataset.focusKey));
  const scroll = overview.querySelector('.table-scroll')?.scrollLeft || 0;
  const pack = evidence?.integrity,error = integrityPackError(pack);
  host.replaceChildren();overview.replaceChildren();coverage.replaceChildren();sourceState.replaceChildren();$('integrity-summary').replaceChildren();toplist.replaceChildren();
  if(error) {
    sourceState.append(el('p',error,'error'));
    if($('integrity-count').textContent !== error)$('integrity-count').textContent = error;
    if(typeof renderSectionInsights === 'function')renderSectionInsights();
    if(focus)restoreDataFocus(focus);
    return;
  }
  if(!updatesConnected)sourceState.append(el('p','Anslutningen till underlaget kunde inte bekräftas. Tidigare historiska poster behålls, inte ett nytt verifierat läge.','error'));
  const matched = pack.cases.filter(integrityMatches);
  const filtered = matched.filter(item=>(!selectedPartyCodes().length || item.parties.some(isPartyVisible)));
  const selected = [...filtered]
    .sort((a,b) => b.status_date.localeCompare(a.status_date) || a.id.localeCompare(b.id));
  sourceState.append(el('p',`Register granskat ${pack.reviewed_at}.`));
  const activeFilters = ['level','category','legal'].map(key => $('integrity-' + key)).filter(select => select.value !== 'all');
  $('integrity-filter-summary').textContent = activeFilters.length
    ? `Fler filter · ${activeFilters.map(select => select.selectedOptions[0].textContent).join(' · ')}` : 'Fler filter';
  const ethical = $('integrity-view').value === 'ethical';
  const summary = el('div',undefined,'visual-summary');
  summary.dataset.visualSummary = 'integrity';summary.dataset.denominator = filtered.length;
  summary.append(el('h3','Rättsliga lägen · unika ärenden, inte partipoäng'));
  // Chart first, caveats after: the repeated date/"Anklagelse ≠ dom" lines already sit in the section intro and source state.
  if(filtered.length) {
    // Grouped by the source's own decided/untested split so position, not only colour, separates the two tones.
    [['ruling','Avgjort / beslutat enligt källan'],['allegation','Inte avgjort i underlaget']].forEach(([tone,toneText]) => {
      const group = el('div',undefined,'integrity-status-group'),list = el('ul',undefined,'status-grid');
      group.dataset.tone = tone;
      Object.entries(integrityStatusLabels).filter(([status]) => integrityTone(status) === tone).forEach(([status,label]) => {
        const count = filtered.filter(item => item.legal_status === status).length,entry = el('li'),line = el('div',undefined,'status-count');
        entry.dataset.legalStatus = status;entry.dataset.count = count;entry.dataset.tone = tone;
        const name = el('span',undefined,'status-name');
        name.append(glyph('legal',status),el('span',label));
        line.append(name,el('strong',String(count)));
        entry.append(line);
        // I1: one unit per case — the count you can touch. Each unit is a jump link to its case card.
        const cases = filtered.filter(item => item.legal_status === status);
        if(cases.length) {
          const units = el('div',undefined,'case-units');
          units.dataset.fx = 'pop';units.dataset.fxKey = `integrity:units:${status}`;
          cases.forEach(item => {
            const unit = el('a',undefined,'case-unit');
            unit.href = `#ansvarsarende-${item.id}`;unit.dataset.caseStatus = status;
            unit.dataset.focusKey = `integrity:unit:${item.id}`;unit.title = `${item.title} · ${item.parties.join(' / ')}`;
            unit.append(glyph('legal',status),el('span',`${item.title} · ${item.parties.join(' / ')}`,'sr-only'));
            units.append(unit);
          });
          entry.append(units);
        }
        list.append(entry);
      });
      group.append(toneLabel(tone,toneText),list);
      summary.append(group);
    });
  } else summary.append(el('p','Inga ärenden i detta filterurval. Det är inte ett belägg för frånvaro av problem.','empty'));
  summary.append(el('p',`${filtered.length} av ${pack.cases.length} registerärenden; rättsläget gäller varje ärendes källdatum, inte idag. Urvalet är inte uttömmande. Antal beskriver dokumentation, inte förekomst eller korruption. Tillsynskritik är inte brottmålsdom; granskat utan kritik är ingen anklagelse.`,'notice'));
  const geographicCoverage = el('p',undefined,'meta integrity-coverage-glance');
  geographicCoverage.dataset.coverage = 'geography';
  if(pack.cases.length) {
    const representedParties = new Set(pack.cases.flatMap(item => item.parties)).size;
    const regionalPlaces = [...new Set(pack.cases.filter(item => item.level === 'regional').map(item => item.place))];
    geographicCoverage.append(document.createTextNode('Geografisk täckning · hela urvalet: välj en nivå för att filtrera, välj igen för alla.'));
    const levelNames = {national:'riksnivå',regional:'regionnivå',local:'kommunnivå'};
    const geographyFilters = el('span',undefined,'integrity-geographic-filters');
    geographyFilters.setAttribute('role','group');
    geographyFilters.setAttribute('aria-label','Filtrera ansvarsärenden efter geografisk nivå');
    [['national','riksärende','riksärenden','Riks'],['regional','regionärende','regionärenden','Region'],['local','kommunärende','kommunärenden','Kommun']].forEach(([level,singular,plural,shortName]) => {
      const count = pack.cases.filter(item => item.level === level).length,levelCount = el('button',undefined,'integrity-coverage-filter');
      levelCount.type = 'button';
      levelCount.dataset.geographicLevel = level;levelCount.dataset.count = count;
      levelCount.dataset.focusKey = `integrity:coverage:${level}`;
      levelCount.setAttribute('aria-pressed',String($('integrity-level').value === level));
      const location = level === 'regional' && regionalPlaces.length ? ` (${regionalPlaces.join(', ')})` : '';
      levelCount.setAttribute('aria-label',`${count} ${shortName} · ${count} ${count === 1 ? singular : plural}${location}; filtrera på ${levelNames[level]}`);
      levelCount.append(el('strong',String(count)),document.createTextNode(` ${shortName}`));
      levelCount.addEventListener('click',() => {
        const select = $('integrity-level');
        select.value = select.value === level ? 'all' : level;
        select.dispatchEvent(new Event('change',{bubbles:true}));
      });
      geographyFilters.append(levelCount);
    });
    geographicCoverage.append(geographyFilters);
    if(regionalPlaces.length)geographicCoverage.append(document.createTextNode(`Regionärenden: ${regionalPlaces.join(', ')}. `));
    geographicCoverage.append(document.createTextNode('Ärenden finns för '),el('strong',`${representedParties} av ${CODES.length}`),document.createTextNode(' partier. '));
    geographicCoverage.dataset.caseCount = pack.cases.length;
    geographicCoverage.dataset.partyCount = representedParties;
  } else geographicCoverage.append(document.createTextNode('Inga ärenden i hela källurvalet; det är en registerlucka, inte belägg för problemfrihet. '));
  const coverageLink = el('a','Se partiluckor →','history-link');
  coverageLink.href = '#integrity-method';coverageLink.dataset.focusKey = 'integrity:coverage-details-link';
  geographicCoverage.append(coverageLink);
  summary.append(geographicCoverage);
  summary.append(el('p',`Översikt och ärenden visar ${selectionLabel()} efter sök- och menyfilter. Delade ärenden behåller sin ursprungliga partitillhörighet.`,'selection-scope'));
  const toplistLink = el('a','Jämförelser · topplistor och partitabell →','history-link');
  toplistLink.href = '#integrity-toplist-title';toplistLink.dataset.focusKey = 'integrity:toplist-link';
  summary.append(toplistLink);
  $('integrity-summary').append(summary);
  for(const [legalStatus,title] of [['all','Flest dokumenterade ansvarsärenden · även misstankar'],['convicted','Fällande domar enligt källa'],['oversight','Tillsyns- och granskningskritik · inte brottmålsdomar']]) {
    const panel = el('div',undefined,'visual-summary'),list = el('ol',undefined,'comparison-list');
    panel.dataset.rankingStatus = legalStatus;
    panel.append(el('h4',title));
    const ranked = CODES.map(code => ({code,cases:matched.filter(item => item.parties.includes(code) && (legalStatus === 'all' || item.legal_status === legalStatus))}))
      .filter(row => row.cases.length).sort((a,b) => b.cases.length - a.cases.length || a.code.localeCompare(b.code));
    const max = Math.max(1,...ranked.map(row => row.cases.length));
    ranked.filter(row => isPartyVisible(row.code)).forEach(row => {
      const rank = 1 + ranked.filter(other => other.cases.length > row.cases.length).length;
      const item = el('li'),line = el('div',undefined,'comparison-row'),rankLabel = `Plats ${rank}`;
      partyAttrs(item,row.code);item.dataset.rank = rank;item.dataset.count = row.cases.length;
      const button = partyButton(row.code,`${row.code} · ${rankLabel} · ${title} · Visa ${brand(row.code).name}`);
      button.dataset.focusKey = `integrity:ranking:${legalStatus}:${row.code}`;
      button.append(el('span',`${row.code} · ${rankLabel}`));
      line.append(button,comparisonBar(row.cases.length,0,max,row.code),el('span',`${row.cases.length} ${row.cases.length === 1 ? 'ärende' : 'ärenden'}`,'comparison-value'));
      const proof = el('details'),proofSummary = el('summary','Underlag · ärenden och originalkällor'),links = el('ul',undefined,'statement-list');
      proof.dataset.focusKey = `integrity:ranking-proof:${legalStatus}:${row.code}`;
      proofSummary.dataset.focusKey = `${proof.dataset.focusKey}:summary`;
      proof.open = rankingOpen.has(proof.dataset.focusKey);proof.append(proofSummary);
      row.cases.forEach(record => {
        const entry = el('li'),link = el('a',`${record.title} · ${integrityStatusLabels[record.legal_status]} · ${record.status_date}`,'history-link');
        link.href = `#ansvarsarende-${record.id}`;link.dataset.focusKey = `integrity:ranking-case:${legalStatus}:${row.code}:${record.id}`;
        const source = record.sources.find(item => item.kind === 'primary') || record.sources[0];
        const sourceLink = safeLink(source.name,source.url,'source-chip');
        sourceLink.dataset.focusKey = `integrity:ranking-source:${legalStatus}:${row.code}:${record.id}`;
        entry.append(link,sourceLink);links.append(entry);
      });
      proof.append(links,el('p',`${matched.filter(record => record.parties.includes(row.code)).length} granskade ärenden för partiet i filterurvalet. Partikopplingen avser företrädaren vid händelsen, inte kollektiv skuld.`,'meta'));
      item.append(line,proof);
      list.append(item);
    });
    if(list.childElementCount)panel.append(list);
    else panel.append(el('p','Inga sådana utfall för valda partier och filter. Ingen placering kan ges; det är inte ett rent register.','empty'));
    panel.append(el('p',`${legalStatus === 'all' ? 'Antal unika registerärenden, inte antal anklagelser eller artiklar. Även frianden, nedläggningar och granskningar utan kritik ingår och märks med sitt utfall.' : 'Antal dokumenterade utfall, inte påståenden.'} Lika antal ger delad plats. Sök- och menyfilter avgränsar underlaget; partival behåller placeringar och skala. Övriga partier är inte rankade, inte bevisat problemfria.`,'meta'));
    toplist.append(panel);
  }
  const codes = CODES.filter(isPartyVisible);
  const rows = codes.map(code => {
    const items = filtered.filter(item => item.parties.includes(code)),button = partyButton(code,`Visa ansvarsärenden för ${brand(code).name}`);
    button.dataset.focusKey = `integrity:party:${code}`;
    button.classList.toggle('selected',isPartySelected(code));
    button.setAttribute('aria-pressed',String(isPartySelected(code)));
    button.append(el('span',brand(code).name));
    const count = statuses => {
      if(!items.length)return '—';
      const hits = items.filter(item => statuses.includes(item.legal_status));
      if(!hits.length)return '0';
      // I2: one text-free legal glyph per case beside the figure; textContent stays the bare number.
      const cell = el('span',undefined,'integrity-cell');
      cell.append(document.createTextNode(String(hits.length)));
      const marks = el('span',undefined,'integrity-cell-glyphs');
      hits.forEach(item => { const g = glyph('legal',item.legal_status);g.dataset.caseStatus = item.legal_status;marks.append(g); });
      cell.append(marks);
      return cell;
    };
    const counts = ethical ? Object.keys(integrityCategories).map(category => items.length ? items.filter(item => item.category === category).length : '—')
      : [count(['convicted']),count(['acquitted','closed']),count(['investigating','charged']),count(['oversight']),count(['not_established']),count(['reviewed_clear'])];
    return [button,items.length || '—',...counts];
  });
  const legalHeads = [['Fällande dom enligt källa',['convicted']],['Friat / nedlagt',['acquitted','closed']],['Utredning / åtal enligt källa',['investigating','charged']],['Tillsynskritik',['oversight']],['Inte rättsligt fastställt här',['not_established']],['Granskat utan kritik',['reviewed_clear']]]
    .map(([text,statuses]) => { const head = el('span',undefined,'integrity-head');head.append(...statuses.map(status => glyph('legal',status)),el('span',text));return head; });
  const headings = ethical ? Object.values(integrityCategories) : legalHeads;
  overview.append(table(`Registeröversikt · ${ethical ? 'etiska ansvarsfrågor, inte moralisk skuld' : 'rättsliga lägen enligt källorna'}`,['Parti vid händelsen','Ärenden i urvalet',...headings],rows));
  overview.querySelector('.table-scroll').scrollLeft = scroll;
  overview.querySelectorAll('tbody tr').forEach((row,index) => row.classList.toggle('selected',isPartySelected(codes[index])));
  const status = `${selected.length} av ${pack.cases.length} ärenden · nyast källdatum först.`;
  if($('integrity-count').textContent !== status)$('integrity-count').textContent = status;
  selected.forEach(item => host.append(renderIntegrityCase(item,open.has(item.id))));
  if(!selected.length)host.append(el('p','Inga granskade ärenden i detta urval. Det är en lucka i registret eller ett filterresultat, inte ett belägg för att problem saknas.','empty'));
  selectedPartyCodes().forEach(code=>host.append(el('p',`${brand(code).name} · täckning: ${pack.coverage.find(row => row.party === code)?.note || 'Partiet saknas i det åttapartitäckta urvalet; inga slutsatser antas.'}`,'notice')));
  coverage.append(curatedAge(pack.reviewed_at),el('p','† Källpaketet är delegerat källgranskat. Granskningsdagen är inte ärendets datum eller en garanti om dagens rättsläge. Ingen löpande lokal skandalbevakning ingår.','meta'),el('p',pack.method));
  const list = el('ul');
  codes.forEach(code => list.append(el('li',`${brand(code).name}: ${pack.coverage.find(row => row.party === code).note}`)));
  coverage.append(list);
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
  if(focus)restoreDataFocus(focus);
}
['level','category','legal','view'].forEach(key => {
  const select = $('integrity-' + key);
  select.title = 'Dubbelklick, Backsteg/Delete eller långtryck för att återställa';
  select.addEventListener('change',renderIntegrity);
  resettable(select,null,() => {select.value = key === 'view' ? 'legal' : 'all';renderIntegrity();});
});
$('integrity-search').addEventListener('input',renderIntegrity);
$('integrity-reset').addEventListener('click',() => {
  $('integrity-search').value = '';
  ['level','category','legal'].forEach(key => {$('integrity-' + key).value = 'all';});
  $('integrity-view').value = 'legal';
  selectParty(null, 'integrity');
});
renderIntegrity();

const authorityBranches = {justice:'Polis & rättsväsende',defence:'Försvar & materiel',infrastructure:'Infrastruktur & fastigheter',welfare:'Välfärd & migration',administration:'Statlig förvaltning'};
const authorityKinds = {legal:'Rättsligt ärende',oversight:'Tillsyn & revision'};
const authorityRoles = {examined:'Ingår i granskningen',staff:'Ärende om företrädares agerande',related:'Berörd part · inte samma kritik',example:'Nämnt exempel · ingen egen förekomstmätning'};
const authorityLegal = {...integrityLegal,mixed:'Fällande och friande delar i samma avgörande'};
const authorityResponses = {unknown:'Senare åtgärder inte verifierade',recommended:'Rekommendation · inte belagt genomförande',reported:'Åtgärd eller besked redovisat · effekt inte verifierad',documented:'Viss förändring noterad i granskningen'};
const authoritySourceKinds = {legal:'Domstol / åklagare',oversight:'Tillsyn / revision',research:'Forskningsunderlag',authority:'Myndighet / regering · eget besked',method:'Metod / granskningsuppdrag'};

function authorityModel(pack) {
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const id = value => text(value) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  const unique = values => new Set(values).size === values.length;
  const fail = error => ({error});
  if(!pack)return fail('Myndighetsunderlag saknas. Inga korruptionsomdömen eller rena register antas.');
  if(typeof economicSourcesValid !== 'function')return fail('Källkontrollen kunde inte laddas. Ladda om sidan.');
  if(pack.schema_version !== 1 || !evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) ||
    !text(pack.method) || !economicSourcesValid(pack.sources) || !Array.isArray(pack.agencies) || !pack.agencies.length || !Array.isArray(pack.records))
    return fail('Myndighetsunderlagets version, datum, metod eller struktur är ogiltig.');
  const sources = new Map(),agencies = new Map();
  for(const source of pack.sources) {
    if(!id(source.id) || sources.has(source.id) || !Object.hasOwn(authoritySourceKinds,source.kind) ||
      !text(source.publisher) || !text(source.limit) || (source.date && source.date > pack.reviewed_at))
      return fail('En myndighetskälla saknar unik identitet, giltig typ eller avgränsning.');
    sources.set(source.id,source);
  }
  const refs = (values,pool,required=true) => Array.isArray(values) && (!required || values.length > 0) &&
    unique(values) && values.every(value => pool.has(value));
  if(!unique(pack.sources.map(source => new URL(source.url).href.split('#')[0])) || !refs(pack.method_sources,sources))
    return fail('Källadresser har dubblerats eller metodens källkopplingar är ogiltiga.');
  for(const agency of pack.agencies) {
    if(!agency || !id(agency.id) || agencies.has(agency.id) || !text(agency.name) || agency.name.length > 200 ||
      !Object.hasOwn(authorityBranches,agency.branch) || !text(agency.scope) || !text(agency.coverage))
      return fail('En myndighet saknar unik identitet, område eller tydlig täckningsbeskrivning.');
    agencies.set(agency.id,agency);
  }
  const records = new Set(),legalStatuses = ['convicted','acquitted','closed','investigating','charged','mixed'];
  for(const record of pack.records) {
    if(!record || !id(record.id) || records.has(record.id) || !Object.hasOwn(authorityKinds,record.kind) ||
      !Object.hasOwn(authorityLegal,record.legal_status) ||
      !['title','period','summary','legal_note'].every(key => text(record[key])) ||
      !Number.isInteger(record.year) || record.year < 1900 || record.year > Number(pack.reviewed_at.slice(0,4)) ||
      (record.status_date !== null && (!evidenceDayValid(record.status_date) || record.status_date > pack.reviewed_at || Number(record.status_date.slice(0,4)) !== record.year)) ||
      !Array.isArray(record.subjects) || !record.subjects.length || !unique(record.subjects.map(subject => subject?.agency_id)) ||
      record.subjects.some(subject => !subject || !agencies.has(subject.agency_id) || !Object.hasOwn(authorityRoles,subject.role) || !text(subject.note)) ||
      !Array.isArray(record.limits) || !record.limits.length || !record.limits.every(text) ||
      !text(record.ethics?.question) || !text(record.ethics?.counterweight) || !refs(record.source_ids,sources))
      return fail('En underlagspost saknar giltigt rättsläge, datum, myndighetsroll, avgränsning eller källkoppling.');
    if((record.kind === 'legal') !== legalStatuses.includes(record.legal_status) ||
      record.source_ids.some(key => sources.get(key).kind === 'method') ||
      !record.source_ids.some(key => record.kind === 'legal' ? sources.get(key).kind === 'legal'
        : sources.get(key).kind === 'oversight'))
      return fail('Underlagets typ och rättsläge stöds inte av den angivna källtypen. Metodtexter blir inte ärenden.');
    const response = record.response;
    if(!response || !Object.hasOwn(authorityResponses,response.status) || !text(response.text) ||
      !refs(response.source_ids,sources,response.status !== 'unknown') ||
      (response.status === 'documented' && !response.source_ids.some(key => ['oversight','research','legal'].includes(sources.get(key).kind))))
      return fail('Bemötande eller uppföljning saknar giltigt källstöd. Egen redovisning är inte oberoende effektkontroll.');
    records.add(record.id);
  }
  return {error:'',sources,agencies:[...agencies.values()],records:pack.records};
}

function authoritySource(host, source, key) {
  const item = el('div',null,'authority-source'),link = safeLink(`${source.name} · ${source.date || 'publiceringsdatum inte verifierat'}`,source.url,'source-chip');
  link.dataset.focusKey = `authority:${key}:source:${source.id}`;
  item.append(link,el('p',`${authoritySourceKinds[source.kind]} · ${source.publisher}`,'meta'),
    el('p',source.supports),el('p',source.limit,'meta'));
  host.append(item);
}

function authorityTone(record) {
  return ['investigating','charged','not_established'].includes(record.legal_status) ? 'allegation' : 'ruling';
}

function authorityRecord(record, agency, model) {
  const subject = record.subjects.find(item => item.agency_id === agency.id);
  const card = el('article',null,'authority-record');card.dataset.authorityRecord = record.id;
  const heading = el('h5',record.title);
  heading.id = `authority-record-${agency.id}-${record.id}`;heading.tabIndex = -1;
  card.setAttribute('aria-labelledby',heading.id);
  card.append(toneLabel(authorityTone(record),authorityKinds[record.kind]),heading,
    el('p',`${authorityLegal[record.legal_status]} · källbelagt läge ${record.status_date || `${record.year}, dag inte verifierad`}`,'meta'),
    el('p',`Händelse / observationsperiod: ${record.period}`,'meta'),
    el('p',`${authorityRoles[subject.role]}: ${subject.note}`,'notice'),el('p',record.summary),
    toneCallout(authorityTone(record),{title:'Vad är faktiskt prövat?',body:record.legal_note}),
    toneCallout('context',{title:'Maktkvitto · etisk prövningsfråga',body:record.ethics.question,meta:record.ethics.counterweight}),
    toneCallout(['unknown','recommended'].includes(record.response.status) ? 'context' : 'fact',
      {title:authorityResponses[record.response.status],body:record.response.text}));
  card.append(el('h5','Vad underlaget inte avgör'));
  const limits = el('ul');record.limits.forEach(limit => limits.append(el('li',limit)));card.append(limits);
  card.append(el('h5','Källor till bedömning och uppföljning'));
  [...new Set([...record.source_ids,...record.response.source_ids])].forEach(key => authoritySource(card,model.sources.get(key),`${agency.id}:${record.id}`));
  return card;
}

function renderAuthorities() {
  const host = $('authority-profiles');
  if(!host)return;
  const pack = evidence?.authorities,model = authorityModel(pack),status = $('authority-status');
  const fields = ['branch','agency','kind','search'].map(key => $('authority-' + key));
  const focus = $('authorities').contains(document.activeElement) ? captureDataFocus() : null;
  fields.forEach(node => {node.disabled=!!model.error;});$('authority-reset').disabled=!!model.error;
  if(model.error) {
    const pending=!pack && loading;
    host.replaceChildren(el('p',pending ? 'Myndighetsunderlag läses…' : model.error,pending ? 'meta' : 'error'));$('authority-method-body').replaceChildren();
    status.textContent=pending ? 'Myndighetsunderlag läses…' : 'Myndighetsvyn kan inte visas utan giltigt, spårbart underlag.';
    delete host.dataset.authorityFingerprint;
    if(focus)restoreDataFocus({...focus,fallbackId:'authorities-title'});
    return;
  }
  const fill = (node,choices) => {
    const previous=node.value,signature=JSON.stringify(choices);
    if(node.dataset.options !== signature) {
      node.replaceChildren(...choices.map(([value,label]) => {const option=el('option',label);option.value=value;return option;}));
      node.dataset.options=signature;
    }
    node.value=choices.some(([value]) => value===previous) ? previous : 'all';
    return node.value!==previous;
  };
  const sorted=[...model.agencies].sort((a,b)=>a.name.localeCompare(b.name,'sv'));
  let reset=fill(fields[0],[['all','Alla områden'],...Object.entries(authorityBranches).filter(([key])=>sorted.some(agency=>agency.branch===key))]);
  const candidates=sorted.filter(agency=>fields[0].value==='all' || agency.branch===fields[0].value);
  reset=fill(fields[1],[['all','Alla myndigheter'],...candidates.map(agency=>[agency.id,agency.name])]) || reset;
  if(fields[2].value!=='all' && !Object.hasOwn(authorityKinds,fields[2].value)) {fields[2].value='all';reset=true;}
  const query=fields[3].value.trim(),words=searchText(query).split(/\s+/).filter(Boolean),kind=fields[2].value;
  const groups=candidates.filter(agency=>fields[1].value==='all' || agency.id===fields[1].value).map(agency=>{
    const records=model.records.filter(record=>record.subjects.some(subject=>subject.agency_id===agency.id) &&
      (kind==='all' || record.kind===kind) && words.every(word=>searchText([agency.name,agency.scope,record.title,record.summary,
        record.legal_note,record.period,record.ethics.question,record.response.text,...record.subjects.map(subject=>subject.note)].join(' ')).includes(word)))
      .sort((a,b)=>b.year-a.year || (b.status_date || '').localeCompare(a.status_date || '') || a.id.localeCompare(b.id));
    return {agency,records};
  }).filter(({agency,records})=>records.length || fields[1].value===agency.id ||
    (kind==='all' && words.every(word=>searchText(`${agency.name} ${agency.scope}`).includes(word))));
  const unique=new Set(groups.flatMap(group=>group.records.map(record=>record.id)));
  const message=`${reset ? 'Tidigare myndighetsval är inte tillgängligt i området; urvalet har återställts. ' : ''}${groups.length} av ${model.agencies.length} myndigheter · ${unique.size} unika underlag i urvalet · källgranskat ${pack.reviewed_at}. Antal är täckning, inte korruptionsgrad.`;
  if(status.textContent!==message)status.textContent=message;
  $('authority-filter-summary').textContent=`Fler filter · ${kind==='all' ? 'alla underlagstyper' : authorityKinds[kind]}${query ? ` · ”${query}”` : ''}`;
  const fingerprint=JSON.stringify([pack,...fields.map(node=>node.value),updatesConnected,new Date().toISOString().slice(0,10)]);
  if(host.dataset.authorityFingerprint===fingerprint)return;
  const open=new Set([...host.querySelectorAll('details[open]')].map(node=>node.dataset.focusKey));
  host.replaceChildren();
  if(!updatesConnected)host.append(el('p','Anslutningen till underlaget kunde inte bekräftas. Tidigare historiska poster behålls, inte ett nytt verifierat läge.','error'));
  groups.forEach(({agency,records})=>{
    const card=el('article',null,'authority-profile');card.dataset.authority=agency.id;
    const heading=el('h4',agency.name);heading.id=`myndighet-${agency.id}`;heading.tabIndex=-1;
    card.setAttribute('aria-labelledby',heading.id);
    card.append(heading,el('p',`${authorityBranches[agency.branch]} · ${records.length} underlag i urvalet`,'meta'));
    if(records.length) {
      const first=records[0],subject=first.subjects.find(row=>row.agency_id===agency.id);
      card.append(toneLabel(authorityTone(first),authorityKinds[first.kind]),
        el('p',first.title,'authority-preview-title'),
        el('p',`${model.sources.get(first.source_ids[0]).publisher} · ${first.status_date || `${first.year}, dag inte verifierad`} · ${authorityRoles[subject.role]}`,'meta'),
        el('p',subject.note,'authority-brief'));
    } else card.append(el('p','Inget matchande underlag här. Det betyder inte att problem saknas.','empty'));
    const details=el('details'),summary=el('summary',records.length ? `Granska ${records.length} underlag, bemötanden och källor` : 'Täckning och fler källingångar');
    details.dataset.focusKey=`authority:${agency.id}:details`;summary.dataset.focusKey=`authority:${agency.id}:summary`;
    details.open=open.has(details.dataset.focusKey);
    details.append(summary,el('p',agency.scope),el('p',agency.coverage,'notice'));
    records.forEach(record=>details.append(authorityRecord(record,agency,model)));
    const search=el('button','Sök fler revisionsunderlag');search.type='button';
    search.dataset.focusKey=`authority:${agency.id}:search`;search.dataset.authoritySearch=agency.id;
    search.addEventListener('click',()=>{
      if(typeof openKnowledgeDocumentSearch==='function')openKnowledgeDocumentSearch(agency.name,'rir');
      else status.textContent='Dokumentsökningen kunde inte laddas. Ladda om sidan; myndighetsunderlaget är oförändrat.';
    });
    details.append(search,el('p','Söker myndighetens namn bland Riksdagens revisionsdokument. En källingång, inte en fullständig inventering eller bevis för att en sökträff stöder kritiken.','meta'));
    card.append(details);host.append(card);
  });
  if(!groups.length)host.append(el('p','Inga myndigheter eller underlag matchar urvalet. Prova ett annat sökord eller återställ filtren; detta är inte belägg för frånvaro av korruption.','empty'));
  const method=$('authority-method-body');
  method.replaceChildren(curatedAge(pack.reviewed_at),el('p',pack.method),
    el('p','Myndigheterna står i alfabetisk ordning. Samma underlag kan beröra flera myndigheter men räknas bara en gång i urvalets total. En berörd motpart eller ett nämnt exempel är inte automatiskt föremål för samma kritik.','notice'),
    el('p','Etiska frågor är Maktkvittos redaktionella prövningsfrågor, inte rättsliga fynd eller påståenden om dolda motiv. Åtgärder, myndigheters egna uppgifter och verifierade förbättringar hålls isär.','meta'));
  pack.method_sources.forEach(key=>authoritySource(method,model.sources.get(key),'method'));
  host.dataset.authorityFingerprint=fingerprint;
  queueSiteSearch();
  if(focus)restoreDataFocus({...focus,fallbackId:'authorities-title'});
}

['branch','agency','kind'].forEach(key=>{
  const select=$('authority-'+key);
  select.title='Dubbelklick, Backsteg/Delete eller långtryck för att återställa';
  select.addEventListener('change',renderAuthorities);
  resettable(select,null,()=>{select.value='all';renderAuthorities();});
});
$('authority-search').addEventListener('input',renderAuthorities);
$('authority-reset').addEventListener('click',()=>{
  ['branch','agency','kind'].forEach(key=>{$('authority-'+key).value='all';});
  $('authority-search').value='';renderAuthorities();
});
renderAuthorities();

function cabinetSlug(name) {
  return searchText(name).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'statsrad';
}

function cabinetModel() {
  const curated = context?.cabinet || null;
  const source = state?.sources?.ministers || null;
  const liveData = source?.data || null;
  const liveActive = Array.isArray(liveData?.active_ministers) ? liveData.active_ministers : [];
  const bioMatches = liveData?.bio_matches || {};
  const mode = liveActive.length && !source?.error ? 'live'
    : curated?.ministers?.length ? (source?.error || !liveData ? 'offline' : 'handover')
      : 'unavailable';
  if (mode === 'unavailable') return {mode,error:'Varken aktiva statsråd i Riksdagens register eller kurerad regeringsförteckning kunde läsas.',ministers:[],departments:[],coalitionParties:[],source,curated};

  const deptByCode = new Map((curated?.departments || []).map((d,index) => [d.code,{...d,order:index}]));
  const deptByName = new Map((curated?.departments || []).map(d => [d.name.toLowerCase(),d.code]));
  const curatedByName = new Map((curated?.ministers || []).map(m => [m.name.toLowerCase(),m]));

  const normalizeMp = profile => {
    if (!profile) return {kind:'unregistered',isMp:false,label:source?.error || !liveData ? 'Riksdagens register ej hämtat' : 'Ej i Riksdagens personregister ännu',substitute:null};
    const leave = profile.mp_leave;
    if (leave?.status === 'Ledig') return {kind:'leave',isMp:true,label:leave.substitute ? `Tjänstledig riksdagsledamot · ersättare: ${leave.substitute}` : 'Tjänstledig riksdagsledamot',substitute:leave.substitute || null,from:leave.from,to:leave.to};
    if (leave?.status) return {kind:'serving_mp',isMp:true,label:`Riksdagsledamot (${leave.status.toLowerCase()} i senaste registret)`,substitute:leave.substitute || null,from:leave.from,to:leave.to};
    return {kind:'non_mp',isMp:false,label:'Ej riksdagsledamot',substitute:null};
  };

  let ministers;
  if (mode === 'live') {
    ministers = liveActive.map(profile => {
      const primary = profile.active_departments[0] || {};
      const match = curatedByName.get(profile.name.toLowerCase());
      const deptCode = deptByCode.has(primary.organ_kod) ? primary.organ_kod
        : deptByName.get((primary.department || '').toLowerCase()) || primary.organ_kod || match?.department || 'Övrigt';
      if (!deptByCode.has(deptCode)) {
        deptByCode.set(deptCode,{code:deptCode,name:primary.department || deptCode,mandate:'',order:deptByCode.size});
      }
      const isPm = primary.role === 'Statsminister' || !!match?.is_pm;
      const isDeputyPm = !!match?.is_deputy_pm || /vice statsminister/i.test(primary.role || '');
      return {
        slug:cabinetSlug(profile.name),
        id:profile.id,
        name:profile.name,
        party:profile.party || match?.party || '',
        title:isDeputyPm && !/vice statsminister/i.test(primary.role || '') ? `${primary.role} och vice statsminister` : (primary.role || match?.title || 'Statsråd'),
        department:deptCode,
        isPm,
        isDeputyPm,
        isDeptHead:isPm || !!match?.is_dept_head,
        since:primary.from || null,
        order:primary.order ?? 99,
        mp:normalizeMp(profile),
        profile,
        provenance:'live'
      };
    });
  } else {
    ministers = curated.ministers.map((row,index) => {
      const profile = bioMatches[row.name] || null;
      return {
        slug:cabinetSlug(row.name),
        id:profile?.id || row.id || null,
        name:row.name,
        party:row.party,
        title:row.title,
        department:row.department,
        isPm:!!row.is_pm,
        isDeputyPm:!!row.is_deputy_pm,
        isDeptHead:!!row.is_dept_head || !!row.is_pm,
        since:curated.announced_at || null,
        order:index + 1,
        mp:normalizeMp(profile),
        profile,
        provenance:'curated'
      };
    });
  }

  const coalitionParties = mode === 'live'
    ? [...new Set(ministers.map(m => m.party).filter(code => CODES.includes(code)))]
    : (curated?.coalition_parties || []);
  const departments = [...deptByCode.values()]
    .sort((a,b) => a.order - b.order)
    .map(dept => ({
      ...dept,
      ministers:ministers.filter(m => m.department === dept.code)
        .sort((a,b) => Number(b.isPm) - Number(a.isPm) || Number(b.isDeptHead) - Number(a.isDeptHead) || a.order - b.order)
    }))
    .filter(dept => dept.ministers.length);

  let deltaNote = '';
  if (mode === 'live' && curated?.ministers?.length) {
    const liveNames = new Set(ministers.map(m => m.name.toLowerCase()));
    const curNames = new Set(curated.ministers.map(m => m.name.toLowerCase()));
    const added = ministers.filter(m => !curNames.has(m.name.toLowerCase())).map(m => m.name);
    const removed = curated.ministers.filter(m => !liveNames.has(m.name.toLowerCase())).map(m => m.name);
    if (added.length || removed.length) {
      deltaNote = `Riksdagens aktiva register skiljer sig från tillkännagivandet ${curated.announced_at}${added.length ? ` · tillkomna: ${added.join(', ')}` : ''}${removed.length ? ` · inte i aktivt register: ${removed.join(', ')}` : ''}.`;
    }
  }
  return {mode,error:'',ministers,departments,coalitionParties,source,curated,deltaNote};
}

function cabinetMinisterRow(minister, dept, model, isOpen) {
  const details = el('details',undefined,`cabinet-minister${minister.isPm || minister.isDeputyPm ? ' is-lead' : ''}${minister.isDeptHead ? '' : ' is-consultative'}`);
  details.dataset.focusKey = `cabinet:minister:${minister.slug}`;
  details.dataset.minister = minister.slug;
  details.open = isOpen;
  if (minister.party && CODES.includes(minister.party)) {
    details.style.setProperty('--party-line',brand(minister.party).line);
  }
  const summary = el('summary');
  summary.dataset.focusKey = `cabinet:minister:${minister.slug}:summary`;

  const line = el('span',undefined,'cabinet-minister-line');
  if (minister.party && CODES.includes(minister.party)) {
    line.append(mark(minister.party,false),el('span',`${brand(minister.party).name}, `,'sr-only'));
  }
  line.append(el('span',minister.name,'cabinet-minister-name'),el('span',', ','sr-only'),el('span',minister.title,'cabinet-minister-title'));
  if (minister.isPm || minister.isDeputyPm) {
    const badgeText = minister.isPm ? 'Statsminister' : 'Vice statsminister';
    const badge = el('span',badgeText,'evidence-badge');
    if (minister.title.toLowerCase().includes(badgeText.toLowerCase())) badge.setAttribute('aria-hidden','true');
    else line.append(el('span',', ','sr-only'));
    line.append(badge);
  }

  const meta = el('span',undefined,'cabinet-minister-meta');
  const roleLabel = minister.isPm ? 'Regeringschef' : minister.isDeptHead ? 'Departementschef' : 'Statsråd';
  const dot = el('span','·','meta');
  dot.setAttribute('aria-hidden','true');
  const statusWrap = el('span',undefined,'cabinet-status-mark');
  const swatch = el('span',undefined,`unit-swatch ${minister.mp.isMp ? 'is-solid' : 'is-hollow'}`);
  swatch.style.setProperty('--mark',minister.mp.isMp ? 'var(--ink)' : 'var(--control-line)');
  swatch.setAttribute('aria-hidden','true');
  statusWrap.append(swatch,el('span',minister.mp.label));
  meta.append(el('span',', ','sr-only'),el('span',roleLabel),dot,el('span',', ','sr-only'),statusWrap);
  summary.append(line,meta);

  const body = el('div',undefined,'cabinet-minister-body');
  const portrait = typeof leaderPortrait === 'function' ? leaderPortrait(minister.name) : null;
  const regBlock = el('div',undefined,'cabinet-dossier-block');
  regBlock.append(el('p',minister.provenance === 'live'
    ? `Riksdagens departementsregister · hämtat ${stamp(model.source?.fetched_at)}`
    : `Regeringskansliet · tillkännagivet ${model.curated?.announced_at || 'datum saknas'}`,'eyebrow'));
  const regHead = el('div',undefined,portrait ? 'cabinet-minister-body-head' : '');
  const regFacts = el('dl',undefined,'poll-facts');
  regFacts.append(
    el('dt','Uppdrag'),el('dd',`${minister.title} (${minister.party && CODES.includes(minister.party) ? `${brand(minister.party).name}` : minister.party || 'parti ej angivet'})`),
    el('dt','Departement'),el('dd',`${dept.name}${dept.mandate ? ` — ${dept.mandate}` : ''}`),
    el('dt','Roll i departementet'),el('dd',minister.isPm ? 'Statsminister och chef för Statsrådsberedningen' : minister.isDeptHead ? 'Departementschef' : 'Statsråd (konsultativt statsråd i departementet)')
  );
  if (minister.since) regFacts.append(el('dt',minister.provenance === 'live' ? 'Registrerat från' : 'Anmäld'),el('dd',minister.since));
  if (portrait) regHead.append(portrait,regFacts); else regHead.append(regFacts);
  regBlock.append(regHead);

  const bioBlock = el('div',undefined,'cabinet-dossier-block');
  bioBlock.append(el('p',model.source?.fetched_at
    ? `Riksdagens personregister · hämtat ${stamp(model.source.fetched_at)}`
    : 'Riksdagens personregister · ej hämtat','eyebrow'));
  const p = minister.profile;
  if (p) {
    const bioFacts = el('dl',undefined,'poll-facts');
    bioFacts.append(el('dt','Riksdagsstatus'),el('dd',minister.mp.label));
    if (p.born_year || p.constituency) {
      bioFacts.append(el('dt','Personuppgifter'),el('dd',[p.born_year ? `Född ${p.born_year}` : null,p.constituency ? `Valkrets: ${p.constituency}` : null].filter(Boolean).join(' · ')));
    }
    if (p.past_departments?.length) {
      const uniquePast = [...new Map(p.past_departments.map(d => [`${d.role}|${d.from}|${d.to || ''}`,d])).values()].slice(0,5);
      bioFacts.append(el('dt','Tidigare statsrådsposter'),el('dd',uniquePast.map(d => `${d.role} (${d.from}${d.to ? `–${d.to}` : '–'})`).join(' · ')));
    }
    bioBlock.append(bioFacts);
    const bioSections = [
      ['Utbildning',p.bio?.education],
      ['Tidigare anställningar',p.bio?.employment],
      ['Uppdrag i riksdag och regering',p.bio?.parliamentary],
      ['Kommunala uppdrag',p.bio?.municipal]
    ].filter(([,items]) => Array.isArray(items) && items.length);
    if (bioSections.length) {
      bioSections.forEach(([heading,items]) => {
        const list = el('ul',undefined,'cabinet-bio-list');
        items.forEach(item => list.append(el('li',item)));
        bioBlock.append(el('p',heading,'meta'),list);
      });
    } else {
      bioBlock.append(el('p','Inga biografiska fält (utbildning/anställningar) är registrerade i Riksdagens öppna personregister för denna post.','meta'));
    }
  } else {
    bioBlock.append(el('p',model.source?.error || !model.source?.data
      ? 'Riksdagens öppna personregister kunde inte läsas. Avsaknad av uppgifter här betyder inte att personen saknar bakgrund.'
      : 'Ingen matchad post i Riksdagens personregister ännu. Nya statsråd utan tidigare riksdagsuppdrag läggs ofta in efter regeringsskiftet.','meta'));
  }

  const links = el('div',undefined,'cabinet-sources-row');
  if (model.curated?.source?.url) {
    const l = safeLink(`${model.curated.source.name} · ${model.curated.source.date}`,model.curated.source.url,'source-chip');
    l.dataset.focusKey = `cabinet:minister:${minister.slug}:src:gov`;
    links.append(l);
  }
  if (p?.profile_url) {
    const l = safeLink('Riksdagen · personpost',p.profile_url,'source-chip');
    l.dataset.focusKey = `cabinet:minister:${minister.slug}:src:rd`;
    links.append(l);
  }
  if (p?.bio?.website) {
    const l = safeLink('Registrerad webbsida',p.bio.website,'source-chip');
    l.dataset.focusKey = `cabinet:minister:${minister.slug}:src:web`;
    links.append(l);
  }
  const payLink = el('a','Statsrådsarvoden i Pengar & påverkan →','history-link');
  payLink.href = '#economy-pay';
  payLink.dataset.focusKey = `cabinet:minister:${minister.slug}:pay`;
  links.append(payLink);
  bioBlock.append(links);

  body.append(regBlock,bioBlock);
  details.append(summary,body);
  return details;
}

function cabinetDeptProposals(dept) {
  const items = state?.sources?.propositions?.data?.items;
  if (!Array.isArray(items) || !items.length || !dept?.name) return [];
  const norm = searchText(dept.name);
  const aliases = new Set([norm]);
  if (dept.code === 'LI' || norm.includes('landsbygds')) {
    aliases.add(searchText('Landsbygds- och infrastrukturdepartementet'));
    aliases.add(searchText('Jordbruks-, landsbygds- och infrastrukturdepartementet'));
  }
  return items.filter(item => item?.department && aliases.has(searchText(item.department)));
}

function renderCabinet() {
  const overview = $('cabinet-overview'), host = $('cabinet-departments'), tableHost = $('cabinet-table');
  const sourcesHost = $('cabinet-sources'), status = $('cabinet-status');
  if (!overview || !host) return;
  const focus = $('cabinet')?.contains(document.activeElement) ? captureDataFocus() : null;
  const open = new Set([...host.querySelectorAll('details[data-minister][open]')].map(node => node.dataset.minister));
  const openDocs = new Set([...host.querySelectorAll('details.cabinet-dept-docs[open]')].map(node => node.dataset.deptDocs));
  const model = cabinetModel();
  const deptSelect = $('cabinet-department'), roleSelect = $('cabinet-role'), searchInput = $('cabinet-search'), resetBtn = $('cabinet-reset');

  overview.replaceChildren(); host.replaceChildren(); tableHost.replaceChildren(); sourcesHost.replaceChildren();
  [deptSelect,roleSelect,searchInput].forEach(node => { node.disabled = !!model.error; });
  if (model.error) {
    overview.append(el('p',model.error,'error'));
    setLive(status,model.error);
    resetBtn.disabled = true;
    if (focus) restoreDataFocus({...focus,fallbackId:'cabinet-title'});
    return;
  }

  // Keep department options synced without resetting user's selection.
  const deptChoices = [['all',`Alla ${model.departments.length} departement`],...model.departments.map(d => [d.code,`${d.name} (${d.ministers.length})`])];
  const deptSig = JSON.stringify(deptChoices);
  if (deptSelect.dataset.options !== deptSig) {
    const prev = deptSelect.value;
    deptSelect.replaceChildren(...deptChoices.map(([v,label]) => { const o = el('option',label); o.value = v; return o; }));
    deptSelect.dataset.options = deptSig;
    deptSelect.value = deptChoices.some(([v]) => v === prev) ? prev : 'all';
  }
  if (typeof pendingUrlFilters === 'object' && pendingUrlFilters.dept && deptChoices.length > 1) {
    if (deptChoices.some(([v]) => v === pendingUrlFilters.dept)) deptSelect.value = pendingUrlFilters.dept;
    pendingUrlFilters.dept = null;
  }

  // Macro KPIs + 25-unit proportional bar + scoped party buttons + epistemic boundary
  const stack = el('div',undefined,'cabinet-overview-stack');
  const partyCounts = model.coalitionParties
    .map(code => ({code,n:model.ministers.filter(m => m.party === code).length}))
    .filter(row => row.n > 0)
    .sort((a,b) => b.n - a.n);
  const seats = liveSeats() || election(2026)?.seats || null;
  const coalSeats = seats ? model.coalitionParties.reduce((sum,code) => sum + (finite(seats[code]) ? seats[code] : 0),0) : null;
  const mpCount = model.ministers.filter(m => m.mp.isMp).length;

  const metrics = el('div',undefined,'knowledge-metrics');
  const addMetric = (label,value,note) => {
    const card = el('div',undefined,'knowledge-metric');
    card.append(el('span',label,'knowledge-metric-label'),el('strong',value,'knowledge-metric-value'),el('span',note,'meta'));
    metrics.append(card);
  };
  addMetric(model.curated?.name || 'Regeringen',`${model.ministers.length} statsråd`,
    model.mode === 'live' ? 'Aktivt riksdagsregister' : `Tillkännagiven ${model.curated?.announced_at || 'datum saknas'}`);
  addMetric('Departement',`${model.departments.length} st`,'Inkl. Statsrådsberedningen');
  addMetric('Regeringspartiernas mandat',coalSeats !== null ? `${coalSeats} / 349` : '–',
    coalSeats !== null ? `${coalSeats >= 175 ? 'Majoritetsregering' : 'Minoritetsregering'} · 175 nej fäller` : 'Mandatlista saknas');
  addMetric('Riksdagsregister',model.mode === 'live' ? `${model.ministers.length} aktiva` : `${Object.keys(model.source?.data?.bio_matches || {}).length} / ${model.ministers.length}`,
    model.mode === 'live' ? `${mpCount} med registrerat riksdagsmandat` : model.mode === 'handover' ? 'Matchade poster · 0 aktiva under skiftet' : 'Källfel · kurerad lista visas');
  stack.append(metrics);

  stack.append(unitStrip(
    partyCounts.map(r => ({n:r.n,code:r.code,short:r.code,label:`${brand(r.code).name} (${Math.round(100 * r.n / model.ministers.length)} %)`})),
    model.ministers.length,
    {label:`Fördelning av ${model.ministers.length} statsrådsposter efter parti (1 ruta = 1 statsråd)`,legend:true,groupGap:true,key:'cabinet|parties'}
  ));

  const partyBar = el('div',undefined,'cabinet-parties');
  partyBar.setAttribute('role','group');
  partyBar.setAttribute('aria-label','Filtrera statsråd efter regeringsparti');
  partyCounts.forEach(r => {
    const btn = partyButton(r.code,`${r.code} · ${r.n} — filtrera statsråd från ${brand(r.code).name}`);
    btn.dataset.focusKey = `cabinet:party:${r.code}`;
    btn.append(el('span',`${r.code} · ${r.n}`));
    partyBar.append(btn);
  });
  stack.append(partyBar);

  const boundaryBody = model.mode === 'live'
    ? `Aktiva statsrådsposter, tjänstledighet och ersättare hämtas från Riksdagens öppna personregister. Departementsbeskrivningar och markering av vice statsminister kompletteras från Regeringskansliets underlag.${model.deltaNote ? ' ' + model.deltaNote : ''}`
    : model.mode === 'handover'
      ? `Förteckningen visar Regeringskansliets tillkännagivande ${model.curated.announced_at} (${model.curated.name}). Riksdagens öppna departementsregister visar ännu 0 aktiva statsråd under regeringsskiftet; biografier och ersättare kommer från matchade poster i samma register.`
      : `Riksdagens öppna personregister kunde inte hämtas just nu. Förteckningen visar Regeringskansliets daterade tillkännagivande ${model.curated.announced_at}; biografier och ersättare kan därför saknas tillfälligt.`;
  stack.append(toneCallout('context',{title:model.mode === 'live' ? 'Källgräns · levande riksdagsregister' : 'Källgräns · tillkännagiven regering + matchat riksdagsregister',body:boundaryBody}));
  overview.append(stack);

  // Filter logic
  const selectedParties = selectedPartyCodes();
  const query = searchInput.value.trim();
  const words = searchText(query).split(/\s+/).filter(Boolean);
  const deptFilter = deptSelect.value, roleFilter = roleSelect.value;
  resetBtn.disabled = !query && deptFilter === 'all' && roleFilter === 'all';

  const matchesMinister = (m, dept) => {
    if (selectedParties.length && !selectedParties.includes(m.party)) return false;
    if (deptFilter !== 'all' && dept.code !== deptFilter) return false;
    if (roleFilter === 'lead' && !m.isDeptHead && !m.isPm) return false;
    if (roleFilter === 'consultative' && (m.isDeptHead || m.isPm)) return false;
    if (roleFilter === 'mp' && !m.mp.isMp) return false;
    if (roleFilter === 'non-mp' && m.mp.isMp) return false;
    if (words.length) {
      const haystack = searchText([
        m.name,m.title,m.party,brand(m.party).name,dept.name,dept.mandate,
        m.mp.label,m.mp.substitute || '',m.profile?.constituency || '',
        ...(m.profile?.bio?.education || []),...(m.profile?.bio?.employment || []),
        ...(m.profile?.bio?.parliamentary || []),...(m.profile?.bio?.municipal || []),
        ...(m.profile?.past_departments || []).map(d => d.role)
      ].join(' '));
      if (!words.every(w => haystack.includes(w))) return false;
    }
    return true;
  };

  const filteredDepts = model.departments
    .map(dept => ({...dept,shown:dept.ministers.filter(m => matchesMinister(m,dept))}))
    .filter(dept => dept.shown.length);
  const shownMinisters = filteredDepts.flatMap(d => d.shown);

  const nonCoalition = selectedParties.filter(code => !model.coalitionParties.includes(code));
  if (!shownMinisters.length) {
    const emptyMsg = nonCoalition.length === selectedParties.length && selectedParties.length && !query && deptFilter === 'all' && roleFilter === 'all'
      ? `${selectedParties.map(code => brand(code).name).join(', ')} ingår inte i ${model.curated?.name || 'regeringen'} (0 statsråd).`
      : 'Inga statsråd matchar aktuella filter eller sökord.';
    host.append(el('p',emptyMsg,'empty'));
    setLive(status,emptyMsg);
  } else {
    filteredDepts.forEach(dept => {
      const block = el('div',undefined,`cabinet-dept${dept.code === 'SB' && deptFilter === 'all' && filteredDepts.length > 1 ? ' is-lead' : ''}`);
      block.dataset.department = dept.code;
      const head = el('div',undefined,'cabinet-dept-head');
      head.append(el('h3',dept.name),el('span',`${dept.shown.length} statsråd`,'cabinet-dept-count'));
      block.append(head);
      if (dept.mandate) block.append(el('p',dept.mandate,'cabinet-dept-mandate'));
      const list = el('div',undefined,'cabinet-dept-list');
      dept.shown.forEach(m => list.append(cabinetMinisterRow(m,dept,model,open.has(m.slug))));
      block.append(list);
      const deptDocs = cabinetDeptProposals(dept);
      if (deptDocs.length) {
        const docsDetails = el('details',undefined,'cabinet-dept-docs');
        docsDetails.dataset.deptDocs = dept.code;
        docsDetails.dataset.focusKey = `cabinet:dept-docs:${dept.code}`;
        docsDetails.open = openDocs.has(dept.code);
        const docsSum = el('summary');
        docsSum.dataset.focusKey = `cabinet:dept-docs:${dept.code}:summary`;
        docsSum.append(el('span','Propositioner & skrivelser'),el('span',' · ','sr-only'),el('span',`${state?.sources?.propositions?.data?.riksmote || '2026/27'} (${deptDocs.length})`,'cabinet-dept-docs-count'));
        docsDetails.append(docsSum);
        const ul = el('ul',undefined,'cabinet-docs-list');
        deptDocs.slice(0,6).forEach(doc => {
          const li = el('li');
          li.append(el('span',doc.date || '–','cabinet-doc-date'),el('span',' · ','sr-only'),el('span',doc.code,'cabinet-doc-code'),el('span',' — ','sr-only'));
          const link = safeLink(doc.title,doc.url,'cabinet-doc-link');
          if (link instanceof Node) link.dataset.focusKey = `cabinet:dept-docs:${dept.code}:${doc.id}`;
          li.append(link);
          ul.append(li);
        });
        docsDetails.append(ul,el('p','Inlämnat av regeringen via departementet under riksmötet 2026/27 (inkl. förslag före regeringsskiftet 4 dec).','meta'));
        if (deptDocs.length > 6) {
          const more = el('a',`Visa fler i Data & källor (${deptDocs.length} totalt) →`,'history-link');
          more.href = '#knowledge'; more.dataset.focusKey = `cabinet:dept-docs:${dept.code}:more`;
          docsDetails.append(more);
        }
        block.append(docsDetails);
      }
      host.append(block);
    });
    const suffix = nonCoalition.length ? ` · ${nonCoalition.join(', ')} har 0 statsråd` : '';
    setLive(status,`Visar ${shownMinisters.length} av ${model.ministers.length} statsråd i ${filteredDepts.length} av ${model.departments.length} departement${suffix}.`);
  }

  // Flat comparison table inside native disclosure
  if (shownMinisters.length) {
    tableHost.append(table(
      `Statsråd i urvalet (${shownMinisters.length} av ${model.ministers.length})`,
      ['Statsråd','Parti','Titel','Departement','Riksdagsstatus','Källa'],
      shownMinisters.map(m => {
        const dept = model.departments.find(d => d.code === m.department);
        const isRd = !!m.profile?.profile_url;
        const link = isRd ? safeLink('Riksdagen',m.profile.profile_url)
          : model.curated?.source?.url ? safeLink('Regeringen',model.curated.source.url) : '–';
        if (link instanceof Node) {
          link.dataset.focusKey = `cabinet:table:${m.slug}:src`;
          const arrow = el('span',' ↗');
          arrow.setAttribute('aria-hidden','true');
          link.append(el('span',` — ${m.name}`,'sr-only'),arrow);
        }
        return [m.name,m.party || '–',m.title,dept?.name || m.department,m.mp.label,link];
      })
    ));
  } else {
    tableHost.append(el('p','Inga statsråd i aktuellt urval.','empty'));
  }

  // Sources & limits disclosure
  if (model.curated?.verified_at) sourcesHost.append(curatedAge(model.curated.verified_at));
  if (model.source) sourcesHost.append(sourceBox(model.source,'cabinet-ministers'));
  if (state?.sources?.propositions) sourcesHost.append(sourceBox(state.sources.propositions,'cabinet-propositions'));
  if (model.curated?.limits) sourcesHost.append(el('p',model.curated.limits,'notice'));
  const srcRow = el('div',undefined,'cabinet-sources-row');
  if (model.curated?.source?.url) {
    const l = safeLink(`${model.curated.source.name} · ${model.curated.source.date}`,model.curated.source.url,'source-chip');
    l.dataset.focusKey = 'cabinet:sources:gov';
    srcRow.append(l);
  }
  if (model.curated?.party_source?.url) {
    const l = safeLink(`${model.curated.party_source.name} · ${model.curated.party_source.date}`,model.curated.party_source.url,'source-chip');
    l.dataset.focusKey = 'cabinet:sources:party';
    srcRow.append(l);
  }
  const portal = safeLink('Regeringskansliet · Sveriges regering','https://www.regeringen.se/sveriges-regering/','source-chip');
  portal.dataset.focusKey = 'cabinet:sources:portal';
  srcRow.append(portal);
  sourcesHost.append(srcRow);

  if (typeof syncUrlState === 'function') syncUrlState();
  queueSiteSearch();
  if (focus) restoreDataFocus({...focus,fallbackId:'cabinet-title'});
}

['department','role'].forEach(key => {
  const select = $('cabinet-' + key);
  if (!select) return;
  select.title = 'Dubbelklick, Backsteg/Delete eller långtryck för att återställa';
  select.addEventListener('change',renderCabinet);
  resettable(select,null,() => { select.value = 'all'; renderCabinet(); });
});
if ($('cabinet-search')) {
  $('cabinet-search').addEventListener('input',renderCabinet);
  $('cabinet-search').addEventListener('keydown',event => {
    if (event.key === 'Escape' && $('cabinet-search').value) {
      event.preventDefault(); event.stopPropagation();
      $('cabinet-search').value = ''; renderCabinet();
    }
  });
}
if ($('cabinet-reset')) {
  $('cabinet-reset').addEventListener('click',() => {
    $('cabinet-search').value = '';
    $('cabinet-department').value = 'all';
    $('cabinet-role').value = 'all';
    renderCabinet();
  });
}
renderCabinet();

let mpExpanded = false;
function mpDissentIndex() {
  const counts = new Map();
  const partiesObj = state?.sources?.votes?.data?.parties;
  if (partiesObj && typeof partiesObj === 'object') {
    Object.values(partiesObj).forEach(p => {
      (p?.pm_votes || []).forEach(v => {
        (v?.deviants || []).forEach(d => {
          if (d?.id) counts.set(d.id,(counts.get(d.id) || 0) + 1);
        });
      });
    });
  }
  return counts;
}
function mpRoleLabel(status) {
  if (!status || status === 'Tjänstgörande riksdagsledamot') return '';
  if (/statsrådsersättare/i.test(status)) return 'Statsrådsersättare';
  if (/talmansersättare/i.test(status)) return 'Talmansersättare';
  if (/vice talman/i.test(status)) return status.replace(/\s*\(.*?\)\s*/g,'').trim();
  if (/ersättare/i.test(status)) return 'Ersättare';
  return status;
}
function renderMpDirectory() {
  const host = $('mp-list'), statusEl = $('mp-status'), barHost = $('mp-constituency-bar'), moreHost = $('mp-more');
  const constSelect = $('mp-constituency'), commSelect = $('mp-committee'), searchInput = $('mp-search'), resetBtn = $('mp-reset');
  if (!host || !constSelect || !commSelect || !searchInput) return;
  const focus = $('mp-directory')?.contains(document.activeElement) ? captureDataFocus() : null;
  const members = state?.sources?.riksdag?.data?.members;
  host.replaceChildren(); barHost.replaceChildren(); moreHost.replaceChildren();
  if (!Array.isArray(members) || !members.length) {
    [constSelect,commSelect,searchInput].forEach(n => { n.disabled = true; });
    if (resetBtn) resetBtn.disabled = true;
    host.append(el('p','Tjänstgörande riksdagsledamöter har inte hämtats ännu.','empty'));
    setLive(statusEl,'Ledamotslistan saknas.');
    if (focus) restoreDataFocus({...focus,fallbackId:'mp-directory-title'});
    return;
  }
  [constSelect,commSelect,searchInput].forEach(n => { n.disabled = false; });

  // Populate constituency and committee selectors without resetting current values.
  const constCounts = new Map(), commMap = new Map();
  members.forEach(m => {
    if (m.constituency) constCounts.set(m.constituency,(constCounts.get(m.constituency) || 0) + 1);
    (m.committees || []).forEach(c => {
      if (!c?.code) return;
      const cur = commMap.get(c.code) || {code:c.code,name:c.name || c.code,count:0};
      cur.count += 1;
      commMap.set(c.code,cur);
    });
  });
  const constChoices = [['all',constCounts.size ? `Alla ${constCounts.size} valkretsar` : 'Alla valkretsar'],
    ...[...constCounts.entries()].sort((a,b) => a[0].localeCompare(b[0],'sv')).map(([name,n]) => [name,`${name} (${n})`])];
  const constSig = JSON.stringify(constChoices);
  if (constSelect.dataset.options !== constSig) {
    const prev = constSelect.value;
    constSelect.replaceChildren(...constChoices.map(([v,label]) => { const o = el('option',label); o.value = v; return o; }));
    constSelect.dataset.options = constSig;
    constSelect.value = constChoices.some(([v]) => v === prev) ? prev : 'all';
  }
  const commChoices = [['all',commMap.size ? `Alla ${commMap.size} utskott / organ` : 'Alla utskott'],
    ...[...commMap.values()].sort((a,b) => a.name.localeCompare(b.name,'sv')).map(c => [c.code,`${c.name} · ${c.code} (${c.count})`])];
  const commSig = JSON.stringify(commChoices);
  if (commSelect.dataset.options !== commSig) {
    const prev = commSelect.value;
    commSelect.replaceChildren(...commChoices.map(([v,label]) => { const o = el('option',label); o.value = v; return o; }));
    commSelect.dataset.options = commSig;
    commSelect.value = commChoices.some(([v]) => v === prev) ? prev : 'all';
  }
  constSelect.disabled = constCounts.size === 0;
  commSelect.disabled = commMap.size === 0;
  if (typeof pendingUrlFilters === 'object') {
    if (pendingUrlFilters.valkrets && constCounts.size) {
      if (constChoices.some(([v]) => v === pendingUrlFilters.valkrets)) constSelect.value = pendingUrlFilters.valkrets;
      pendingUrlFilters.valkrets = null;
    }
    if (pendingUrlFilters.utskott && commMap.size) {
      if (commChoices.some(([v]) => v === pendingUrlFilters.utskott)) commSelect.value = pendingUrlFilters.utskott;
      pendingUrlFilters.utskott = null;
    }
  }

  const selectedParties = selectedPartyCodes();
  const cVal = constSelect.value, kVal = commSelect.value, query = searchInput.value.trim();
  const words = searchText(query).split(/\s+/).filter(Boolean);
  const filtered = cVal !== 'all' || kVal !== 'all' || words.length > 0 || selectedParties.length > 0;
  if (resetBtn) resetBtn.disabled = cVal === 'all' && kVal === 'all' && !query;

  // When a specific constituency is selected, render a 1-square-per-seat party strip for that constituency.
  if (cVal !== 'all') {
    const inConst = members.filter(m => m.constituency === cVal);
    if (inConst.length) {
      const partyOrder = [...parties(),'-'];
      const segs = partyOrder
        .map(code => ({code:code === '-' ? null : code,short:code === '-' ? 'Partilös' : code,label:code === '-' ? 'Partilös' : brand(code).name,n:inConst.filter(m => m.party === code).length}))
        .filter(s => s.n > 0);
      barHost.append(unitStrip(segs,inConst.length,{label:`${cVal}: ${inConst.length} tjänstgörande mandat (1 ruta = 1 ledamot)`,legend:true,groupGap:true,key:`mp|const|${cVal}`}));
    }
  }

  const matches = members.filter(m => {
    if (selectedParties.length && !selectedParties.includes(m.party)) return false;
    if (cVal !== 'all' && m.constituency !== cVal) return false;
    if (kVal !== 'all' && !(m.committees || []).some(c => c.code === kVal)) return false;
    if (words.length) {
      const hay = searchText([
        m.name,m.party,m.party === '-' ? 'partilös vilde' : brand(m.party).name,
        m.constituency || '',m.status || '',
        ...(m.committees || []).flatMap(c => [c.code,c.name,c.role])
      ].join(' '));
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  }).sort((a,b) => (a.constituency || '').localeCompare(b.constituency || '','sv') || a.name.localeCompare(b.name,'sv'));

  if (!matches.length) {
    host.append(el('p','Inga tjänstgörande riksdagsledamöter matchar aktuella filter.','empty'));
    setLive(statusEl,'0 ledamöter matchar urvalet.');
    if (focus) restoreDataFocus({...focus,fallbackId:'mp-directory-title'});
    return;
  }

  const dissentById = mpDissentIndex();
  const limit = mpExpanded ? matches.length : (filtered ? 48 : 12);
  const shown = matches.slice(0,limit);
  shown.forEach(m => {
    const card = el('article',undefined,'mp-card');
    card.dataset.mpId = m.id;
    const isParty = CODES.includes(m.party);
    const b = isParty ? brand(m.party) : null;
    if (b) card.style.setProperty('--party-line',b.line);
    const head = el('div',undefined,'mp-card-head');
    const badge = isParty ? mark(m.party,false) : el('span',m.party === '-' ? 'Partilös' : m.party,'party-mark');
    if (b) badge.style.setProperty('--party-line',b.line);
    head.append(badge,el('span',`${isParty ? b.name : 'Partilös'}: `,'sr-only'));
    const profileUrl = /^\d{1,20}$/.test(String(m.id || ''))
      ? `https://www.riksdagen.se/sv/ledamoter-och-partier/ledamot/_${m.id}/` : null;
    const nameNode = profileUrl ? safeLink(m.name,profileUrl,'mp-card-name') : el('strong',m.name,'mp-card-name');
    if (nameNode instanceof Node && profileUrl) nameNode.dataset.focusKey = `mp:card:${m.id}`;
    head.append(nameNode);
    const roleTag = mpRoleLabel(m.status);
    if (roleTag) head.append(el('span',roleTag,'evidence-badge'));
    card.append(head);

    const metaBits = [];
    if (m.constituency) metaBits.push(m.constituency);
    if (m.born_year) metaBits.push(`f. ${m.born_year}`);
    if (metaBits.length) card.append(el('p',metaBits.join(' · '),'meta mp-card-meta'));

    if (m.committees?.length) {
      const ul = el('ul',undefined,'mp-committees');
      m.committees.forEach(c => {
        const li = el('li');
        const isChair = /ordförande/i.test(c.role || '');
        li.className = isChair ? 'is-chair' : '';
        li.textContent = `${c.role} · ${c.name} (${c.code})`;
        ul.append(li);
      });
      card.append(ul);
    }

    const dissentCount = dissentById.get(m.id) || 0;
    if (dissentCount > 0) {
      const dNote = el('p',undefined,'meta mp-dissent-note');
      dNote.append(el('a',`${dissentCount} registrerad röstavvikelse i statsministerprövning →`,'history-link'));
      dNote.firstChild.href = '#wildcards';
      dNote.firstChild.dataset.focusKey = `mp:dissent:${m.id}`;
      card.append(dNote);
    }
    host.append(card);
  });

  if (matches.length > limit || (mpExpanded && matches.length > (filtered ? 48 : 12))) {
    const btn = el('button',mpExpanded ? 'Visa färre ledamöter' : `Visa alla ${matches.length} ledamöter`);
    btn.type = 'button';
    btn.dataset.focusKey = 'mp:toggle-all';
    btn.addEventListener('click',() => { mpExpanded = !mpExpanded; renderMpDirectory(); });
    moreHost.append(btn);
  }
  const constNote = cVal !== 'all' ? ` i ${cVal}` : '';
  const commNote = kVal !== 'all' ? ` · ${kVal}` : '';
  setLive(statusEl,`Visar ${shown.length} av ${matches.length} matchande ledamöter${constNote}${commNote} (${members.length} tjänstgörande totalt).`);
  if (typeof syncUrlState === 'function') syncUrlState();
  queueSiteSearch();
  if (focus) restoreDataFocus({...focus,fallbackId:'mp-directory-title'});
}

['constituency','committee'].forEach(key => {
  const select = $('mp-' + key);
  if (!select) return;
  select.title = 'Dubbelklick, Backsteg/Delete eller långtryck för att återställa';
  select.addEventListener('change',() => { mpExpanded = false; renderMpDirectory(); });
  resettable(select,null,() => { select.value = 'all'; mpExpanded = false; renderMpDirectory(); });
});
if ($('mp-search')) {
  $('mp-search').addEventListener('input',() => { mpExpanded = false; renderMpDirectory(); });
  $('mp-search').addEventListener('keydown',event => {
    if (event.key === 'Escape' && $('mp-search').value) {
      event.preventDefault(); event.stopPropagation();
      $('mp-search').value = ''; mpExpanded = false; renderMpDirectory();
    }
  });
}
if ($('mp-reset')) {
  $('mp-reset').addEventListener('click',() => {
    $('mp-search').value = '';
    $('mp-constituency').value = 'all';
    $('mp-committee').value = 'all';
    mpExpanded = false;
    renderMpDirectory();
  });
}
if ($('cabinet-share')) {
  $('cabinet-share').addEventListener('click',() => {
    if (typeof copyShareLink === 'function') copyShareLink('#cabinet',$('cabinet-share'),$('cabinet-status'));
  });
}
if ($('mp-share')) {
  $('mp-share').addEventListener('click',() => {
    if (typeof copyShareLink === 'function') copyShareLink('#mp-directory-title',$('mp-share'),$('mp-status'));
  });
}
if ($('copy-view-link')) {
  $('copy-view-link').addEventListener('click',() => {
    if (typeof copyShareLink === 'function') copyShareLink(null,$('copy-view-link'),$('selection-status'));
  });
}
renderMpDirectory();

