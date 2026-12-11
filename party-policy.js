'use strict';

renderResearchOverview = inPartyScope('policy-research', renderResearchOverview);
renderPromises = inPartyScope('promises', renderPromises);
renderPolicyAgenda = inPartyScope('party-policy', renderPolicyAgenda);
updatePolicyDossierControls = inPartyScope('party-policy', updatePolicyDossierControls);
updatePartyPolicyView = inPartyScope('party-policy', updatePartyPolicyView);
openPolicyDossier = inPartyScope('party-policy', openPolicyDossier);
renderPartyPolicies = inPartyScope('party-policy', renderPartyPolicies);
renderPartyWealth = inPartyScope('economy', renderPartyWealth);
renderPartyPay = inPartyScope('economy', renderPartyPay);
renderLeaderFinances = inPartyScope('economy', renderLeaderFinances);
renderInfluence = inPartyScope('economy', renderInfluence);
renderInfluencePeople = inPartyScope('economy', renderInfluencePeople);
renderVoterEconomics = inPartyScope('voters', renderVoterEconomics);
renderPartyHistory = inPartyScope('history', renderPartyHistory);

let policyViewParty = null;
let policyViewSelection = null;
const researchAssessments = {supports:'Stöd för avgränsat utfall',mixed:'Blandade resultat',limited:'Begränsat / indirekt underlag',against:'Talar emot antagen effekt'};

function currentPolicyObservations() {
  const source = state?.motions,term = source?.data?.terms?.['2026/27'],now = Date.now();
  const fetched = Date.parse(term?.fetched_at);
  if(typeof updatesConnected === 'undefined' || !updatesConnected || !term?.by_party ||
    source.error || state?.motion_error || state?.cache_error || state?.policy_analytics_error ||
    !Number.isFinite(fetched) || now < fetched || now - fetched >= 21600000)return [];
  const records = state?.party_policy?.observations;
  if(!Array.isArray(records))return [];
  return records.filter(item => {
    const expiry = Date.parse(item?.expires_at),asof = Date.parse(item?.as_of),scope = item?.evidence?.scope;
    return Number.isFinite(expiry) && expiry > now && Number.isFinite(asof) && asof <= now &&
      scope?.fetched_at === term.fetched_at && scope?.source_url === term.source_url &&
      scope?.denominator > 0 && scope.denominator === term.by_party[item.party]?.motion_count &&
      !scope.error && typeof item.claim === 'string' && typeof item.rule === 'string';
  });
}
function policyReformRelation(reform,code) {
  const government = (policyPack().governments || []).find(g => g.id === reform.government);
  if(government?.parties?.includes(code))return {kind:'government',government};
  if(reform.source && reform.agreement_parties?.includes(code))return {kind:'agreement',government};
  return null;
}
function legacyPartyIssues(code) {
  return evidence?.parties?.find(p => p.name === brand(code).name)?.issues || [];
}
function motionCount(term,code,area) {
  const count = Object.values(term?.by_party?.[code]?.by_area?.[area] || {}).reduce((sum,n) => sum + n,0);
  if(count > 0)return count;
  return term?.status === 'complete' && term?.coverage?.analytics_complete ? 0 : null;
}
function renderMotionStatus() {
  const host = $('policy-motion-status'),source = state?.motions,current = source?.data?.terms?.['2026/27'],coverage = source?.data?.coverage;
  host.replaceChildren();
  host.append(el('p',`Gemensam källtäckning · hela motionsinventeringen 2026/27: ${current?.status === 'complete' ? 'inventering klar' : current?.status === 'partial' ? 'delvis inventerat' : 'ännu inte inventerat'}${current?.coverage?.analytics_complete ? ' · klassificering fullständig' : ' · klassificering inte fullständig'}. Historik: ${coverage?.complete_terms?.length || 0} av 17 riksmöten inventerade.${state?.motion_refreshing ? ' En separat insamlingsrunda pågår.' : ''}`,'meta'));
  if(state?.motion_error || source?.error || state?.cache_error)host.append(el('p',state.motion_error || source?.error || state.cache_error,'freshness error'));
  host.append(updateAge({...source,name:'Aktuellt riksmöte',fetched_at:current?.fetched_at,max_age_seconds:21600}));
  if(!source?.data)host.append(el('p','Motionsunderlaget är inte tillgängligt ännu. Ingen aktivitet eller nollnivå antas.','empty'));
}
function renderPartyMotions(host,code,coverageOpen = false) {
  const source = state?.motions,data = source?.data;
  host.append(el('h4','Driver i riksdagen · parti- och kommittémotioner'));
  if(!data?.terms) {
    host.append(el('p','Inget inventerat motionsunderlag tillgängligt.','empty'));return;
  }
  const terms = Object.entries(data.terms).sort(([a],[b]) => a.localeCompare(b));
  const areas = [...new Set(terms.flatMap(([,term]) => Object.keys(term.by_party?.[code]?.by_area || {})))].sort((a,b) => a.localeCompare(b,'sv'));
  const highest = Math.max(1,...areas.flatMap(area => terms.map(([,term]) => motionCount(term,code,area) || 0)));
  const rows = areas.map(area => [area.replaceAll('/',' / '),...terms.map(([name,term]) => {
    const n = motionCount(term,code,area),complete = term.status === 'complete' && term.coverage?.analytics_complete;
    const cell = el('span',n === null ? '—' : `${n}${!complete ? '*' : ''}`,'motion-cell');
    cell.style.setProperty('--heat',`${n === null ? 0 : 20 * n / highest}%`);
    cell.title = `${name}: ${n === null ? 'inte belagd nollnivå' : n + ' klassificerade motioner'}. ${complete ? 'Fullständig klassificering.' : 'Luckor i inventering eller klassificering; endast kända antal.'}`;
    return cell;
  })]);
  host.append(el('p','Antal förslag per område och riksmöte. * = känd delmängd, inte verifierad total. — = nollaktivitet kan inte beläggas. Färg visar bara antal, inte inflytande.','meta'));
  if(rows.length)host.append(table(`${brand(code).name} · motionsaktivitet 2010/11–2026/27`,['Område',...terms.map(([name]) => name)],rows));
  else host.append(el('p','Inga områden har klassificerats ännu.','empty'));
  const current = data.terms['2026/27'],counts = current?.by_party?.[code];
  host.append(el('p',`${counts ? counts.motion_count + ' klassificerade partimotions- och kommittémotionskrediter för ' + code : 'Partiets antal är inte belagt'} i aktuell inventering. ${current?.coverage?.scanned || 0} av ${current?.coverage?.total ?? 'okänt antal'} dokument genomgångna. Dokument och partikrediter är olika nämnare: ett flerpartisignerat, uttryckligen klassificerat dokument ger en kredit till varje belagt parti.`,'meta'));
  const details = el('details'),summary = el('summary','Metod och täckning');
  details.open = coverageOpen;summary.dataset.focusKey = `policy:${code}:coverage`;
  details.append(summary,el('p',data.method || 'Metoduppgift saknas.','meta'),table('Inventeringens täckning och originalkällor',['Riksmöte','Inventerade dokument','Klassificering','Hämtningstid','Källa'],terms.map(([name,term]) => [
    name,`${term.coverage.scanned} / ${term.coverage.total ?? 'okänt'}`,term.coverage.analytics_complete ? 'Fullständig' : `Ofullständig · ${JSON.stringify({subtyper:term.coverage.unknown_subtypes || {},partier:term.coverage.unknown_parties || {},utskott:term.coverage.unknown_committees || {}})}`,term.fetched_at ? stamp(term.fetched_at) : 'Inte hämtat',safeLink('Originalinventering',term.source_url,'source-chip')
  ])));
  host.append(details,el('h5','Nyaste klassificerade motioner'));
  const newest = (data.newest || []).filter(item => item.party === code).slice(0,12),list = el('ul',undefined,'statement-list');
  newest.forEach(item => {
    const li = el('li'),link = safeLink(item.title,item.url);link.dataset.focusKey = `policy:${code}:motion:${item.id}`;
    if(isNewUpdate('motions',item.id))li.append(updateBadge());
    li.append(link,el('p',`${item.date} · ${item.area}`,'meta'));
    const historical = item.sponsors.filter(person => person.source_party !== person.party);
    if(historical.length)li.append(el('p',`Källans historiska partibeteckning: ${[...new Set(historical.map(person => person.source_party))].join(', ')}. FP redovisas tillsammans med L.`,'meta'));
    list.append(li);
  });
  if(newest.length)host.append(list);
  else host.append(el('p','Inga motioner för valt parti bland de högst 100 senaste partikrediterna. Detta är inte ett belägg för inaktivitet.','empty'));
  host.append(el('p','Oppositionspartier lägger fler motioner; regeringspartier arbetar främst genom propositioner. Antal mäter formella förslag, inte inflytande eller genomförande. Aktuellt riksmöte kontrolleras tidigast var sjätte timme; avslutad historik cachas och återstående riksmöten inventeras stegvis.','meta'));
}
function policyPack() { return evidence?.party_policy || {}; }
function policyParty(code) { return policyPack().parties?.find(p => p.code === code); }
function policySource(host,source,key) {
  const link = sourceChip(source,source?.name || 'Originalkälla');
  link.dataset.focusKey = key;
  host.append(link,curatedAge(day(source?.verified_at)));
  if(source?.verification === 'primary_pdf_extraction')host.append(el('span','Original-PDF kontrollerad med lokal textextraktion','evidence-badge'));
  else if(source?.verification === 'primary_page_metadata')host.append(el('span','Originalsidans publiceringsmetadata kontrollerade','evidence-badge'));
  else if(policyPack().provenance?.verification === 'delegated_source_review')host.append(el('span','† Delegerad källgranskning, inte ny oberoende verifiering','evidence-badge'));
  if(source?.recheck)host.append(el('p',source.recheck.note,source.recheck.blocked ? 'freshness error policy-source-recheck' : 'freshness policy-source-recheck'));
}
function policySection(host,id,title,hasHeading = false) {
  const section = el('details',undefined,'policy-section'),summary = el('summary',title);
  section.id = id;section.dataset.focusKey = `policy:section:${id}`;
  summary.dataset.focusKey = `policy:section:${id}:summary`;
  section.append(summary);
  if(!hasHeading)section.append(el('h4',title,'sr-only'));
  host.append(section);return section;
}
function researchPackError(pack) {
  if(!pack)return 'Forskningsunderlag saknas i denna hämtning. Ingen bedömning av förslagen kan visas.';
  const text = value => typeof value === 'string' && value.trim().length > 0;
  if(!evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) ||
    !text(pack.method) || !Array.isArray(pack.records))return 'Forskningsunderlagets datum, metod eller struktur är ogiltigt.';
  const ids = new Set();
  for(const row of pack.records) {
    if(!row || !text(row.id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.id) || ids.has(row.id) ||
      !Object.hasOwn(researchAssessments,row.assessment) || !['title','outcome','finding','quality','applicability','limits'].every(key => text(row[key])) ||
      !Array.isArray(row.proposal_refs) || !economicSourcesValid(row.studies) ||
      !economicSourcesValid(row.policy_sources,!row.proposal_refs.length) ||
      [...row.studies,...row.policy_sources].some(source => source.date && source.date > pack.reviewed_at))
      return 'En forskningsnotis saknar giltigt utfall, avgränsning eller källunderlag. Inga forskningsbedömningar visas.';
    ids.add(row.id);
    for(const ref of row.proposal_refs) {
      if(!ref || !CODES.includes(ref.party) || !text(ref.title) || !text(ref.text) ||
        !economicSourcesValid([{name:ref.title,url:ref.source_url,date:null,supports:ref.text}]))
        return 'En forskningskoppling saknar giltigt parti, förslagstext eller originalkälla.';
    }
  }
  return '';
}
function researchRefMatches(ref,code,proposal) {
  return ref.party === code && ref.title === proposal.title && ref.text === proposal.text && ref.source_url === proposal.source?.url;
}
function researchForProposal(code,proposal) {
  return evidence.research.records.filter(row => row.proposal_refs.some(ref => researchRefMatches(ref,code,proposal)));
}
function researchSymbol(assessment) {
  const svg = svgEl('svg',{viewBox:'0 0 24 24',class:'assessment-symbol','aria-hidden':'true'});
  const paths = {supports:'M4 12l5 5L20 5',mixed:'M4 7h16m-4-4l4 4-4 4M20 17H4m4-4l-4 4 4 4',limited:'M8 7a4 4 0 0 1 8 0c0 4-4 3-4 7m0 3v3',against:'M5 5l14 14M19 5L5 19'};
  svg.append(svgEl('path',{d:paths[assessment],fill:'none',stroke:'var(--accent)','stroke-width':2}));
  return svg;
}
function researchDestination(row,index) { return `forskningsforslag-${row.proposal_refs[index].party}-${row.id}-${index}`; }
function researchCard(row,key,refIndex = null) {
  const details = el('details',undefined,'info-card research-note'),summary = el('summary');
  details.dataset.focusKey = key;details.dataset.researchId = row.id;
  summary.dataset.focusKey = `${key}:summary`;
  summary.append(researchSymbol(row.assessment),el('strong',`Forskningsläge · ${researchAssessments[row.assessment]}`),el('span',row.title,'meta'),
    el('span',`Bedömt utfall: ${row.outcome}`,'meta'));
  if(refIndex !== null) {
    details.id = researchDestination(row,refIndex);
    const ref = row.proposal_refs[refIndex];
    summary.prepend(el('span',`Förslag · ${brand(ref.party).name}: ${ref.title}`,'meta research-proposal-context'));
  }
  const facts = el('dl');
  [
    ['Vad visar det lästa underlaget?',row.finding],
    ['Studietyp och vad som granskats',row.quality],
    ['Hur väl motsvarar det förslaget?',row.applicability],
    ['Vad går inte att dra slutsatser om?',row.limits]
  ].forEach(([label,value]) => facts.append(el('dt',label),el('dd',value)));
  details.append(summary);
  if(refIndex !== null) {
    const back = el('a',`Tillbaka till forskningsöversikten · ${row.proposal_refs[refIndex].party}`,'research-return');
    back.href = `#research-entry-${row.id}-${refIndex}`;back.dataset.focusKey = `${key}:return`;
    details.append(back);
  }
  details.append(facts,el('p','Bedömningen gäller det namngivna utfallet, inte hela förslaget, partiet eller politikernas motiv.','notice'),
    el('h5','Forskning och utvärderingar'));
  economicSources(details,row.studies,`${key}:study`);
  if(row.policy_sources.length) {
    details.append(el('h5','Vilket förslag eller beslut avses?'));
    economicSources(details,row.policy_sources,`${key}:policy`);
  }
  return details;
}
function renderProposalResearch(host,code,proposal,index,error) {
  if(error){host.append(el('p',error,'error research-error'));return;}
  const notes = researchForProposal(code,proposal);
  if(notes.length)notes.forEach(row => host.append(researchCard(row,`research:proposal:${code}:${index}:${row.id}`,row.proposal_refs.findIndex(ref => researchRefMatches(ref,code,proposal)))));
  else host.append(el('p','Forskningsläge: inte granskat för denna förslagstext i urvalet. Det betyder inte att forskning saknas eller att förslaget saknar stöd.','meta research-unreviewed'));
}
function renderResearchOverview() {
  const host = $('policy-research'),pack = evidence?.research,error = researchPackError(pack);
  const focus = document.activeElement?.closest('#policy-research') ? captureDataFocus() : null;
  const open = new Set([...host.querySelectorAll('details[open]')].map(node => node.dataset.focusKey));
  const scroll = host.querySelector('.table-scroll')?.scrollLeft || 0;
  const heading = el('h2','Forskning & förslag');heading.id = 'research-title';heading.tabIndex = -1;
  const introduction = el('header',undefined,'section-heading');
  introduction.append(el('div','Forskningskontext / exakta förslag','eyebrow'),heading,
    el('p','Vad vet vi om förslagens utfall?','section-lead'));
  host.replaceChildren(introduction);
  if(error){
    host.append(el('p',error,'error'));
    if(typeof renderSectionInsights === 'function')renderSectionInsights();
    if(focus)restoreDataFocus(focus);return;
  }
  if(!Array.isArray(policyPack().parties) || !CODES.every(code => policyPack().parties.filter(p => p?.code === code && Array.isArray(p.proposals)).length === 1)) {
    host.append(el('p','Aktuellt förslagsunderlag saknas eller är ogiltigt. Forskningstäckning kan inte räknas.','error'));
    if(typeof renderSectionInsights === 'function')renderSectionInsights();
    if(focus)restoreDataFocus(focus);return;
  }
  const allCoverage = CODES.map(code => {
    const proposals = policyParty(code)?.proposals || [];
    const covered = proposals.filter(proposal => researchForProposal(code,proposal).length).length;
    return {code,proposals,covered};
  });
  const coverage = allCoverage.filter(row => isPartyVisible(row.code));
  const total = coverage.reduce((sum,row) => sum + row.proposals.length,0),covered = coverage.reduce((sum,row) => sum + row.covered,0);
  const stale = pack.records.flatMap(row => row.proposal_refs).filter(ref => isPartyVisible(ref.party) && !(policyParty(ref.party)?.proposals || []).some(proposal => researchRefMatches(ref,ref.party,proposal)));
  const scope = el('div',undefined,'research-scope');
  scope.append(el('p',`${covered} av ${total} förslag · ${selectionLabel()} · granskat ${pack.reviewed_at}`,'meta'),
    el('p','Bedömd åtgärd, målgrupp och utfall — inte partiet. Ej granskat ≠ motbevisat.','evidence-boundary'));
  host.append(scope);
  if(stale.length)host.append(el('p',`${stale.length} tidigare forskningskopplingar matchar inte längre förslagets parti, titel, text och källa. De används inte för det ändrade förslaget; en ny sakgranskning behövs.`,'notice'));
  if(total) {
    const summary = el('div',undefined,'visual-summary');summary.dataset.visualSummary = 'research';
    const grid = el('div',undefined,'research-coverage-grid');
    coverage.forEach(({code,proposals,covered}) => {
      const card = el('article',undefined,'info-card research-coverage-card'),heading = el('h3',brand(code).name);
      card.id = `research-coverage-${code}`;card.dataset.covered = covered;card.dataset.total = proposals.length;
      const identity = el('div',undefined,'research-identity');
      const count = el('div',undefined,'research-coverage-count');
      const button = partyButton(code);button.dataset.focusKey = `research:coverage:${code}`;
      const label = el('div');
      label.append(heading,el('span',`${covered} av ${proposals.length} förslag med forskningskontext`,'meta'));
      identity.append(button,label);
      count.append(unitStrip([{n:covered,code,style:'solid',label:'Med forskningskontext'}],proposals.length,{legend:false,label:'',key:`research:units:${code}`}),
        el('p',`Fylld: granskad · tom: ej granskat (${proposals.length - covered}).`,'research-coverage-key meta'));
      card.append(identity,count);
      proposals.forEach(proposal => researchForProposal(code,proposal).forEach(row => {
        const index = row.proposal_refs.findIndex(ref => researchRefMatches(ref,code,proposal));
        const result = el('div',undefined,'research-result'),title = el('h4');
        const link = el('a',proposal.title,'research-proposal-link');
        link.href = '#' + researchDestination(row,index);link.id = `research-entry-${row.id}-${index}`;link.dataset.focusKey = `research:entry:${row.id}:${index}`;
        const assessment = el('p',undefined,'research-assessment');assessment.dataset.assessment = row.assessment;
        assessment.append(researchSymbol(row.assessment),document.createTextNode('Bedömning: '),el('strong',researchAssessments[row.assessment]));
        title.append(link);
        result.append(title,el('p',`Bedömt utfall: ${row.outcome}`,'research-outcome'),assessment);
        card.append(result);
      }));
      grid.append(card);
    });
    summary.append(grid);host.append(summary);
  } else host.append(el('p','Inga aktuella förslag i partivalet. Ingen täckningsjämförelse kan visas.','empty'));
  const rows = coverage.map(({code,proposals,covered}) => [economicParty(code,`research:party:${code}`),`${covered} av ${proposals.length}`,String(proposals.length - covered)]);
  const exact = el('details'),exactSummary = el('summary','Exakta täckningstal');
  exact.id = 'research-coverage-table';exact.dataset.focusKey = 'research:coverage-table';exactSummary.dataset.focusKey = 'research:coverage-table:summary';
  exact.append(exactSummary,table('Forskningsurvalets täckning · inget partibetyg',['Parti','Förslag med forskningskontext','Inte granskat för aktuell text'],rows));
  host.append(exact);
  const questions = pack.records.filter(row => !row.proposal_refs.length);
  if(questions.length) {
    host.append(el('h4','Gemensam forskningskontext · separata lag- och policyfrågor'),el('p','Dessa har egna förslagskällor och visas oavsett partival. De kopplas inte automatiskt till ett parti eller till ett bredare förslag med liknande ord.','meta'));
    questions.forEach(row => host.append(researchCard(row,`research:question:${row.id}`)));
  }
  const method = el('details'),summary = el('summary','Urval, granskning och evidensbegrepp');
  method.id = 'research-method';
  method.dataset.focusKey = 'research:method';summary.dataset.focusKey = 'research:method:summary';
  method.append(summary,curatedAge(pack.reviewed_at),el('p',pack.method),el('p','Vetenskapligt stöd gäller en viss åtgärd, målgrupp och effekt — inte ett allmänt ”rätt” eller ”fel”. Forskningsnotiserna finns bredvid de konkreta förslagen när du väljer parti.','meta'),el('p','Stöd, blandat, begränsat och talar emot är redaktionella sammanfattningar av de angivna källorna, inte formella GRADE-bedömningar. Värderingar, kostnader och andra mål kan kräva separata bedömningar.','meta'));
  method.append(el('p',`Rutor: förslag med forskningskontext (fyllda) och ej granskade för aktuell text (tomma) i urvalet ${selectionLabel()}. En ruta per aktuellt förslag; nämnare anges per parti och räknas inte om. Forskningslänkar öppnar den exakta förslagstexten i partidossiern.`,'selection-scope'),
    el('p','Täckning är inte vetenskaplig kvalitet. Symbolerna sammanfattar bara den angivna åtgärden, målgruppen och effekten; inte partier eller motiv.','meta'));
  const verdicts = {};
  coverage.forEach(({code,proposals}) => proposals.forEach(proposal => researchForProposal(code,proposal).forEach(row => { verdicts[row.assessment] = (verdicts[row.assessment] || 0) + 1; })));
  if(Object.keys(verdicts).length) {
    const tally = el('ul',undefined,'wp3-verdicts');tally.setAttribute('aria-label','Bedömningar i urvalet, per namngivet utfall');
    Object.keys(researchAssessments).filter(key => verdicts[key]).forEach(key => {
      const item = el('li');item.dataset.verdict = key;
      item.append(glyph('research',key),el('strong',String(verdicts[key])),el('span',researchAssessments[key]));tally.append(item);
    });
    method.append(tally);
  }
  host.append(method);
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
  host.querySelectorAll('details').forEach(node => {node.open = open.has(node.dataset.focusKey);});
  host.querySelector('.table-scroll').scrollLeft = scroll;
  if(focus)restoreDataFocus(focus);
}
function renderPolicyStatements(host,code) {
  const party = policyParty(code),researchError = researchPackError(evidence?.research);
  if(party?.source_recheck_gap)host.append(el('p',party.source_recheck_gap,'notice policy-party-recheck'));
  [['priorities','Prioriteringar · källurval för 2026','policy-priority'],['proposals','Konkreta förslag · publicerade besked','policy-proposal']].forEach(([field,title,cls]) => {
    const section = policySection(host,`policy-${field}`,title);
    const list = el('ul',undefined,'statement-list');
    (party?.[field] || []).forEach((item,index) => {
      const li = el('li',undefined,cls);
      li.append(el('h5',item.title),el('p',item.text),el('p',`Område: ${policyPack().areas?.find(a => a.id === item.area)?.label || item.area}`,'meta'));
      if(field === 'proposals')renderProposalResearch(li,code,item,index,researchError);
      policySource(li,item.source,`policy:${code}:${field}:${index}`);
      list.append(li);
    });
    if(list.childElementCount)section.append(list);
    else section.append(el('p','Granskade källor saknas i detta lager. Inga prioriteringar eller förslag antas.','empty'));
  });
  host.append(el('p',`Redaktionellt källurval granskat ${policyPack().as_of || 'datum saknas'}. Detta är inte en fullständig eller inbördes rangordnad valplattform. Källdatum och senare granskning redovisas separat.`,'meta'));
}
function renderPolicyShifts(host,code) {
  const shifts = policyParty(code)?.shifts || [];
  host.append(el('h4','Daterade förändringar · före och efter'));
  const list = el('ol',undefined,'timeline');
  shifts.forEach((shift,index) => {
    const li = el('li',undefined,'policy-shift');
    li.append(el('time',shift.date),el('h5',policyPack().areas?.find(a => a.id === shift.area)?.label || shift.area),el('p',`Före: ${shift.before}`),el('p',`Efter: ${shift.after}`));
    (shift.sources || []).forEach((source,i) => policySource(li,source,`policy:${code}:shift:${index}:${i}`));
    list.append(li);
  });
  if(shifts.length)host.append(list);
  else host.append(el('p','Inga källgranskade före/efter-par i urvalet. Det belägger inte en oförändrad politik.','empty'));
}
function landmarkRecord(ref) {
  return state?.policy_votes?.votes?.[`${ref.rm}:${ref.bet}:${ref.punkt}`];
}
function landmarkStance(detail) {
  if(!detail)return 'Okänt · partiet saknar registrerade rader i underlaget';
  const counts = detail.counts || {};
  return `${detail.majority ? 'Vanligaste avgivna röst: ' + detail.majority : 'Ingen entydig vanligaste avgiven röst'} · ja ${counts.Ja || 0}, nej ${counts.Nej || 0}, avstår ${counts.Avstår || 0}, frånvarande ${detail.absent || 0}`;
}
function renderPolicyLandmarks(host,code) {
  const section = policySection(host,'policy-landmarks','Nyckelvoteringar · ett kurerat historiskt urval');
  if(state?.policy_error)section.append(el('p',state.policy_error,'error'));
  const refs = policyPack().landmark_votes || [];
  if(refs.some(ref => landmarkRecord(ref)?.data)) {
    const legend = el('p',undefined,'meta wp3-fp-legend');
    [['is-solid','Ja'],['is-hollow','Nej'],['is-dashed','Avstår'],['is-empty','oklart / ej verifierat']].forEach(([cls,text]) => {
      const swatch = el('span',undefined,`wp3-fp-mark ${cls}`);swatch.setAttribute('aria-hidden','true');legend.append(swatch,el('span',text));
    });
    section.append(el('p','Fingeravtryck per punkt: varje partis vanligaste avgivna röst. Form och text bär betydelsen; ja kan betyda avslag på förslaget.','meta'),legend);
  }
  refs.forEach(ref => {
    const record = landmarkRecord(ref),data = record?.data,card = el('div',undefined,'policy-landmark');
    card.append(el('h5',ref.title),el('p',`${ref.date || 'Beslutsdatum saknas'} · ${ref.rm} ${ref.bet}, punkt ${ref.punkt}`,'meta'));
    policySource(card,ref.source,`policy:${code}:landmark:${ref.id}:source`);
    if(data) {
      card.append(el('p',`${code}: ${landmarkStance(data.parties?.[code])}`),wp3Fingerprint(data));
      const details = el('details'),summary = el('summary','Visa registrerade partiröster i avsnittets urval');
      summary.dataset.focusKey = `policy:${code}:landmark:${ref.id}:all`;
      details.dataset.focusKey = summary.dataset.focusKey;
      details.append(summary,table(`${ref.title} · registrerade partiröster`,['Parti','Vanligaste avgivna röst','Ja','Nej','Avstår','Frånvarande'],Object.entries(data.parties).filter(([party]) => isPartyVisible(party)).map(([party,detail]) => [
        party,detail.majority || 'Oklart / lika / inga avgivna',detail.counts.Ja || 0,detail.counts.Nej || 0,detail.counts.Avstår || 0,detail.absent
      ])));
      card.append(details,safeLink('Riksdagens exakta röstrader',record.url,'source-chip'),el('p',`Hela originalunderlaget: 349 unika röstrader verifierade, före partifiltrering. Registerdatum ${data.observed_system_date}; det är inte verifiering av beslutsdatumet ovan.`,'meta'),updateAge({...record,name:'Historiska röstrader'}));
    } else card.append(el('p','Exakta röstrader inte verifierade ännu. Ingen partiröst eller ställning antas.','empty'));
    if(record?.error)card.append(el('p',`${record.error}${data ? ' Äldre verifierade rader behålls.' : ''}`,'error'));
    section.append(card);
  });
  if(!refs.length)section.append(el('p','Det källgranskade urvalet saknas ännu. Inga beteckningar eller röster gissas.','empty'));
  section.append(el('p','Modal röst betyder den entydigt vanligaste avgivna rösten inom partiet. Avstår är en egen avgiven röst; frånvarande ingår inte i modaliteten. Lika stora största grupper eller inga avgivna röster ger oklart. Det är inte en förklaring av motiv. Ja/nej gäller exakt denna punkt, inte automatiskt hela reformen. Historiskt FP visas under L.','meta'));
}
function renderPolicyReforms(host,code) {
  const section = policySection(host,'policy-reforms','Reformer, regeringar och överenskommelser');
  section.append(el('p','Perioddatum behåller källans precision: ett årtal är inte en verifierad tillträdesdag. Slutdatum är exklusivt; nästa redovisade period börjar då. Äldre perioder kan inkludera övergångstid, medan övergångsregeringen 2026 visas separat.','meta'));
  const pack = policyPack(),governments = pack.governments || [];
  governments.filter(g => g.parties?.includes(code) || g.agreements?.some(a => a.parties?.includes(code))).forEach((government,index) => {
    const card = el('div',undefined,'policy-government');
    card.append(el('h5',government.name),el('p',`${government.from}–${government.to || 'slutdatum ej angivet'} · regeringspartier ${(government.parties || []).join(', ')}`,'meta'));
    card.append(el('p',government.parties?.includes(code) ? `${code}: redovisat regeringsparti.` : `${code}: redovisad avtalsmedverkan, inte regeringsparti.`,'meta'));
    policySource(card,government.source,`policy:${code}:government:${index}`);
    (government.agreements || []).forEach((agreement,i) => {
      if(!agreement.parties?.some(isPartyVisible))return;
      card.append(el('p',`${agreement.name} · avtalsparter ${(agreement.parties || []).join(', ')}`));
      policySource(card,agreement.source,`policy:${code}:agreement:${index}:${i}`);
    });
    section.append(card);
  });
  const reforms = pack.reforms || [],selected = reforms.filter(reform => policyReformRelation(reform,code));
  function reformList(items,catalogue = false) {
    const list = el('ul',undefined,`statement-list ${catalogue ? 'policy-all-reforms' : 'policy-selected-reforms'}`);
    items.forEach(reform => {
      const li = el('li');
      li.append(el('h5',reform.title),el('p',`Regering: ${reform.government || 'ej angiven'} · proposition ${reform.proposition || 'ej angiven'} · beslutsdatum ${reform.decision_date || 'ej verifierat'}`,'meta'));
      li.append(el('p','Historiskt antaget beslut enligt den delegerade källgranskningen; senare giltighet och effekter är inte inventerade.','meta'));
      if(reform.agreement_parties?.length)li.append(el('p',`Angivna avtalsparter: ${reform.agreement_parties.join(', ')}. Avtalsmedverkan är inte verifiering av en viss partiröst.`,'meta'));
      if(!catalogue)li.append(el('p',policyReformRelation(reform,code)?.kind === 'government' ? `${code} ingick i den uttryckligen matchade regeringen. Detta belägger inte partiets egen röst, ansvar för varje del eller löftesuppfyllelse.` : `${code} är uttryckligen angivet i reformens källbelagda avtalskoppling, inte automatiskt i regeringen eller bland ja-rösterna.`,'meta'));
      policySource(li,reform.source,`policy:${code}:reform:${catalogue ? 'catalogue:' : ''}${reform.id}`);list.append(li);
    });
    return list;
  }
  if(selected.length)section.append(reformList(selected));
  else section.append(el('p',`${code}: ingen uttryckligen matchad regeringsmedverkan eller källbelagd reformavtalskoppling i detta urval. Ingen reform tillskrivs partiet; detta belägger inte inaktivitet eller en viss partiröst.`,'empty policy-reforms-unavailable'));
  const selectedCodes = selectedPartyCodes(),catalogue = reforms.filter(reform => !selectedCodes.length || selectedCodes.some(party => policyReformRelation(reform,party)));
  if(catalogue.length) {
    const details = el('details'),summary = el('summary','Reformkatalog inom avsnittets partival · gemensamma kopplingar');
    summary.dataset.focusKey = `policy:${code}:reform:catalogue`;details.dataset.focusKey = summary.dataset.focusKey;details.className = 'policy-reform-catalogue';
    details.append(summary,el('p',`Urval: ${selectionLabel()}. Endast uttryckliga regerings- eller avtalskopplingar till partivalet; gemensamma parter redovisas oförändrade. Katalogen tillskriver inte alla dessa handlingar dossierns parti.`,'meta'),reformList(catalogue,true));section.append(details);
  }
  section.append(el('p','Reformposter är kurerade dokumentreferenser, inte ett automatiskt kvitto på att ett partilöfte genomförts. Regeringsmedverkan, avtalsmedverkan, proposition, beslut och ikraftträdande är olika fakta. Urvalet är inte fullständigt.','meta'));
}
function renderPolicyReview(host,code) {
  const pack = policyPack(),details = el('details'),summary = el('summary','Källurval, attribuerade granskningar och luckor');
  summary.dataset.focusKey = `policy:${code}:source-review`;
  details.dataset.focusKey = summary.dataset.focusKey;
  details.append(summary,el('p',pack.method || 'Metod för det separata källurvalet saknas.','meta'));
  if(pack.provenance)details.append(el('p',`${pack.provenance.note} Importerad ${stamp(pack.provenance.imported_at)}.`,'meta'));
  if(pack.provenance?.supplemental_verification)details.append(el('p',pack.provenance.supplemental_verification,'meta'));
  (pack.reviews || []).forEach((review,index) => {
    details.append(el('h5',review.title),el('p',`${review.attribution} · metod: ${review.method}`));
    policySource(details,review.source,`policy:${code}:review:${index}`);
  });
  const gaps = el('ul',undefined,'statement-list');
  (pack.gaps || []).forEach(gap => gaps.append(el('li',typeof gap === 'string' ? gap : JSON.stringify(gap))));
  if(gaps.childElementCount)details.append(gaps);
  details.append(el('p','Källattribuerade omdömen är upphovspersonens granskning, inte appens egen dom. Saknade poster belägger inte frånvaro av politiska besked eller aktivitet.','meta'));
  host.append(details);
}
function renderPolicyJuxtapositions(host,code) {
  host.append(el('h4','Säger jämfört med driver · deterministiska observationer'));
  const records = currentPolicyObservations().filter(item => item.party === code);
  records.forEach(item => {
    const card = el('div',undefined,'conclusion-card policy-juxtaposition');
    card.dataset.conclusionId = item.id;
    const old = previousVisit?.conclusions[item.id];
    if(previousVisit && old?.fingerprint !== updateConclusionFingerprint(item))card.append(updateBadge(old ? 'NY · ändrad' : 'NY'));
    card.append(el('p',item.claim),el('p',`Regel: ${item.rule}`,'meta'));
    const details = el('details'),summary = el('summary','Exakt underlag, nämnare och begränsningar');
    summary.dataset.focusKey = `policy:${code}:observation:${item.id}`;
    details.dataset.focusKey = summary.dataset.focusKey;
    details.append(summary,el('p',`Observerad prioritering: ${item.evidence.priority.text}`),el('p',`${item.evidence.count} / ${item.evidence.denominator} partikrediter · ${fmt(item.evidence.percent)} % · delad rang ${item.evidence.rank}. ${item.evidence.scope.complete ? 'Inventering och klassificering markerade fullständiga i källan.' : 'Endast känd räknad delmängd; inte verifierad total aktivitet.'}`),el('p',`Beräknad ${stamp(item.as_of)} · upphör ${stamp(item.expires_at)}.`,'meta'),el('p',item.limits,'meta'));
    item.sources.forEach((source,index) => policySource(details,source,`policy:${code}:observation:${item.id}:source:${index}`));
    card.append(details);host.append(card);
  });
  if(!records.length)host.append(el('p','Ingen giltig beräknad jämförelse: det krävs en granskad prioritering, positivt känt antal, felfritt underlag och giltiga tider. Utebliven observation visar varken samstämmighet, motsats eller inaktivitet.','empty'));
  if(state?.policy_analytics_error)host.append(el('p',state.policy_analytics_error,'error'));
}
function renderPolicyMatrix(host,code) {
  const section = policySection(host,'policy-issue-comparison','Fråga för fråga · sakområden');
  const pack = policyPack(),areas = state?.party_policy?.areas || (pack.areas || []).map(area => ({...area,ches:[]}));
  const term = state?.motions?.data?.terms?.['2026/27'],codes = CODES.filter(isPartyVisible);
  const headers = ['Område',...codes.map(partyCode => {
    const button = partyButton(partyCode);button.dataset.focusKey = `policy:matrix:select:${partyCode}`;
    button.classList.toggle('selected',isPartySelected(partyCode));button.setAttribute('aria-pressed',String(isPartySelected(partyCode)));return button;
  })];
  const rows = areas.map(area => [area.label,...codes.map(partyCode => {
    const cell = el('div',undefined,'policy-matrix-cell'),party = policyParty(partyCode);
    cell.dataset.party = partyCode;cell.classList.toggle('selected',isPartySelected(partyCode));
    const identity = el('p');identity.append(el('strong',`${partyCode} · ${brand(partyCode).name}${isPartySelected(partyCode) ? ' · valt parti' : ''}`));cell.append(identity);
    const key = `policy:matrix:${partyCode}:${area.id}`,details = el('details'),summary = el('summary',`${partyCode} · ${area.label} · källor och röster`);
    summary.dataset.focusKey = key;details.dataset.focusKey = key;
    details.append(summary);
    const priorities = (party?.priorities || []).filter(p => p.area === area.id);
    cell.append(el('p',priorities.length ? 'Prioriterad i källurvalet: ' + priorities.map(p => p.title).join(' · ') : 'Prioritering: inte inventerad i urvalet'));
    priorities.forEach((p,i) => { details.append(el('p',p.text));policySource(details,p.source,`${key}:priority:${i}`); });
    const values = spectrum?.parties?.find(p => p.code === partyCode)?.issues_2024;
    (area.ches || []).forEach(field => {
      const definition = spectrum?.source?.issue_variables?.[field],value = values?.[field];
      cell.append(el('p',`CHES 2024 · ${definition?.label || field}: ${finite(value) ? fmt(value) + ' / 10' : 'ej mätt'}`));
      if(definition)details.append(el('p',`${definition.label}: 0 = ${definition.zero}; 10 = ${definition.ten}.`,'meta'));
    });
    if(!(area.ches || []).length)cell.append(el('p','CHES: ingen motsvarande granskad variabel'));
    const counts = term?.by_party?.[partyCode],denominator = counts?.motion_count;
    const partyScope = state?.party_policy?.motion_scopes?.[partyCode];
    const knownCount = partyScope?.counts?.[area.id];
    const activity = finite(knownCount) && denominator > 0 ? `${knownCount} / ${denominator} (${fmt(100 * knownCount / denominator)} %) · kända partikrediter ${partyScope.complete ? 'i klassificerad inventering' : 'i räknad delmängd'} · delad rang ${partyScope.ranks[area.id]}` : 'Ingen verifierad nämnare i detta lager';
    cell.append(el('p',`Motioner 2026/27: ${activity}`));
    if(partyScope)details.append(safeLink('Motionsinventering · ' + stamp(partyScope.fetched_at),partyScope.source_url,'source-chip'));
    const votes = (pack.landmark_votes || []).filter(ref => ref.area === area.id);
    votes.forEach(ref => {
      const record = landmarkRecord(ref);
      details.append(el('p',`${ref.date} ${ref.rm} ${ref.bet} p.${ref.punkt} · ${ref.title}: ${landmarkStance(record?.data?.parties?.[partyCode])}${record?.error ? ' · källfel; äldre rader om sådana finns' : ''}`));
      policySource(details,ref.source,`${key}:vote:${ref.id}`);
    });
    cell.append(el('p',votes.length ? `Nyckelröster: ${votes.map(ref => {
      const detail = landmarkRecord(ref)?.data?.parties?.[partyCode];
      return `${ref.bet} p.${ref.punkt}: ${detail?.majority || 'oklart / ej verifierat'}`;
    }).join(' · ')}. Exakta beslutsformuleringar och röstetal nedan; ja kan betyda avslag.` : 'Nyckelröst: ingen punkt i urvalet'));
    cell.append(details);return cell;
  })]);
  section.append(table('Fråga för fråga · prioriteringar, CHES, motionsandelar och exakta nyckelröster',headers,rows),el('p',`Partikolumner: ${selectionLabel()}. Skalor, partinämnare och områdesrang behålls från hela källunderlaget. Utskott används som breda redaktionella områden: SfU omfattar även socialförsäkring/pensioner; NU även näringsliv; MJU även jordbruk/livsmedel; CU även konsumenter/civilrätt. Alla klassificerade partikrediter inklusive okänt och områden utanför matrisen är nämnaren. Det är inte innehållsklassificering av samma förslag.`,'meta'),sourceChip({url:spectrum?.source?.codebook_url,date:'2024'},'CHES originalkodbok'));
  if(term)section.append(updateAge({...state?.motions,fetched_at:term.fetched_at,name:'Motionsandelarnas underlag',max_age_seconds:21600}));
}
function renderPolicyAgenda() {
  const host = $('policy-agenda');
  if(!host)return;
  const scrolls = new Map([...host.querySelectorAll('.table-scroll')].map(region => [region.dataset.focusKey,region.scrollLeft]));
  const open = new Map([...host.querySelectorAll('details')].map(d => [d.querySelector('summary')?.dataset.focusKey,d.open]));
  host.replaceChildren();host.append(el('h3','Tre agendor · väljare, rubriker och motioner'));
  const data = state?.party_policy?.agenda;
  if(!data) { host.append(el('p','Agenda-underlag saknas; inga andelar eller samband antas.','empty'));return; }
  const codes = CODES.filter(isPartyVisible);
  const headers = ['Område','Rubriker · gemensamt arkiv',...codes.map(code => {
    const button = partyButton(code,`${code} · motionsandel · ${brand(code).name}`);
    button.dataset.focusKey = `policy:agenda:motions:${code}`;return button;
  })];
  const rows = data.rows.map(row => [row.label,
    finite(row.headline_percent) ? `${row.headline_count}/${row.headline_denominator} · ${fmt(row.headline_percent)} %` : 'Ingen observerad nämnare',
    ...codes.map(code => {
      const scope = data.motion.scopes.find(scope => scope.party === code),count = scope?.counts?.[row.area];
      return finite(count) && scope.denominator > 0
        ? `${count}/${scope.denominator} · ${fmt(100 * count / scope.denominator)} % · ${scope.complete ? 'klassificerad inventering' : 'räknad delmängd'}`
        : 'Ingen verifierad partinämnare';
    })
  ]);
  host.append(el('p',`Motionskolumner: ${selectionLabel()}. Varje parti behåller sin fulla källnämnare, även områden utanför tabellen. Rubriker och väljarnas övergripande sakfrågor är gemensam kontext, inte det valda partiets agenda.`,'selection-scope'),
    table('Arkiverade rubrikträffar och motionskrediter per parti · olika nämnare',headers,rows),el('p',data.limits,'meta'));
  host.append(el('p',`Gemensamt rubrikarkiv, period (första observation): ${stamp(data.headline.period[0])}–${stamp(data.headline.period[1])}. ${data.headline.denominator} arkivposter från ${data.headline.sources.map(s => OUTLETS[s] || s).join(', ') || 'inga källor'}; ${Object.keys(data.headline.observed_days).length} observerade insamlingsdagar. Hela motionsunderlaget ${data.motion.term}, före partifiltrering: ${data.motion.denominator} kända klassificerade partikrediter, inte dokument eller fullständig aktivitet.`,'meta'));
  data.headline.sources.forEach(key => { const source = state?.sources?.[key];if(source)host.append(sourceBox(source,'policy-headlines')); });
  if(data.headline.error || data.motion.error)host.append(el('p',data.headline.error || data.motion.error,'error'));
  if(data.voter_gap)host.append(el('p',data.voter_gap,'notice'));
  (data.voters || []).forEach((survey,index) => {
    const box = el('div',undefined,'policy-voter');
    box.append(el('h4',`Gemensam väljarkontext · ${survey.from || 'fältstart ej angiven'}–${survey.date}`),el('p',`Fråga: ${survey.question} · metod: ${survey.method} · urval: ${typeof survey.sample === 'object' ? JSON.stringify(survey.sample) : survey.sample}`),table(`Väljarundersökning ${survey.date} · obegränsat flerval, egen nämnare`,['Originalfråga · ingen summering till breda områden','Publicerad andel'],(survey.items || []).map(item => [item.label,finite(item.percent) ? fmt(item.percent) + ' %' : 'Saknas'])));
    policySource(box,survey.source,`policy:agenda:voters:${index}`);host.append(box);
  });
  if(data.voter_publication_source)policySource(host,data.voter_publication_source,'policy:agenda:voters:publication');
  if(data.voter_history) {
    const history = data.voter_history,details = el('details'),summary = el('summary','Väljarnas frågehistorik · publicerade månadsperioder');
    details.id = 'policy-voter-history';summary.dataset.focusKey = 'policy:agenda:voters:history';details.dataset.focusKey = summary.dataset.focusKey;
    details.append(summary,el('p',history.method),el('p','Andel som valt varje ursprunglig fråga. — = ej redovisad eller annan frågeformulering; ingen interpolation. Miljö och klimat är en gemensam fråga före november 2022 och två separata därefter. De tre serierna får inte sammanfogas till en obruten skala. Historiska urval och fältdagar saknas här.','meta'),wp3Sparks(history),table('Novus · frågeprioriteringar 2011–2026, separata frågor och skalbrott',['Originalfråga',...history.periods],history.series.map(series => [series.label,...series.values.map(value => finite(value) ? fmt(value,0) + ' %' : '—')])));
    policySource(details,history.source,'policy:agenda:voters:history:source');host.append(details);
  }
  if(data.voter_sympathy) {
    const sympathy = data.voter_sympathy,details = el('details'),summary = el('summary','Förstaval · totalt och efter partisympati');
    details.id = 'policy-voter-sympathy';summary.dataset.focusKey = 'policy:agenda:voters:sympathy';details.dataset.focusKey = summary.dataset.focusKey;
    const codes = CODES.filter(isPartyVisible).filter(code => sympathy.items.some(item => Object.hasOwn(item.by_party,code)));
    const missing = CODES.filter(isPartyVisible).filter(code => !codes.includes(code));
    const headers = ['Originalfråga','Totalt · gemensam kontext',...codes.map(code => {
      const button = partyButton(code);button.dataset.focusKey = `policy:agenda:voters:sympathy:${code}`;return button;
    })];
    details.append(summary,el('p',`Fråga: ${sympathy.question} · ${sympathy.date} · ${sympathy.method}`),el('p',`Partikolumner: ${selectionLabel()}. Hela undersökningens urval: ${sympathy.sample}; gruppurval är inte publicerade i underlaget.${missing.length ? ' Egna kolumner saknas för ' + missing.join(', ') + '.' : ''} Detta är väljarnas förstaval efter högst tre val, inte de obegränsade flervalsandelarna ovan eller partiernas egna prioriteringar. Inga säkerställda gruppskillnader eller orsaker räknas fram.`,'meta'));
    const reported = sympathy.items.flatMap(item => [item.total,...codes.map(code => item.by_party[code])]).filter(finite);
    if(reported.length) {
      const max = Math.max(10,Math.ceil(Math.max(...reported) / 10) * 10);
      details.append(wp3MultiDot(sympathy.items.map((item,index) => ({key:String(index),label:item.label,ref:finite(item.total) ? item.total : null,refLabel:'totalt',
        dots:codes.map(code => ({code,value:item.by_party[code]}))})),{min:0,max,ticks:[0,max / 2,max].map(v => ({value:v,label:`${fmt(v,0)} %`})),unit:' %',digits:0,key:'policy:voter-sympathy',cls:'wp3-sympathy',
        label:`Förstaval efter partisympati · ◇ = totalt${missing.length ? ` · ${missing.join(', ')} ej redovisade` : ''}`}));
    }
    details.append(table('Novus · förstaval efter partisympati, gruppnämnare ej redovisade',headers,sympathy.items.map(item => [item.label,fmt(item.total,0) + ' %',...codes.map(code => finite(item.by_party[code]) ? fmt(item.by_party[code],0) + ' %' : 'Ej redovisat')])));
    policySource(details,sympathy.source,'policy:agenda:voters:sympathy:source');host.append(details);
  }
  const details = el('details'),summary = el('summary','Textregler, perioder och nämnare');
  summary.dataset.focusKey = 'policy:agenda:method';
  details.dataset.focusKey = summary.dataset.focusKey;
  details.append(summary,el('p',data.headline.method),table('Rubrikområden · offentlig textregel',['Område','Regex · svensk rubriktext'],Object.entries(data.headline.rules).map(([area,rule]) => [data.rows.find(row => row.area === area)?.label || area,rule])),el('p',data.motion.method));
  details.append(table('Motionsagendans partinämnare, täckning och hämtningstid',['Parti','Kända krediter','Inventering','Hämtad','Källa'],data.motion.scopes.filter(scope => isPartyVisible(scope.party)).map(scope => [
    scope.party,scope.denominator,scope.complete ? 'Klassificerad inventering klar' : 'Räknad delmängd',stamp(scope.fetched_at),safeLink('Originalinventering',scope.source_url,'source-chip')
  ])));
  host.append(details);
  host.querySelectorAll('details').forEach(d => { d.open = open.get(d.querySelector('summary')?.dataset.focusKey) || false; });
  host.querySelectorAll('.table-scroll').forEach(region => { region.scrollLeft = scrolls.get(region.dataset.focusKey) || 0; });
}
function updatePolicyDossierControls(code) {
  const nav = $('policy-party-selection');
  nav.setAttribute('aria-label',`Öppna partidossier · urval i avsnittet: ${selectionLabel()}`);
  nav.querySelectorAll('button[data-party]').forEach(button => {
    const party = button.dataset.party,name = `${party} · ${brand(party).name}`;
    const label = isPartySelected(party) ? `Öppna dossier för ${name}` : ui.compare ? `Lägg till ${name} i jämförelsen och öppna dossiern` : `Visa bara ${name} och öppna dossiern`;
    button.setAttribute('aria-label',label);button.title = label;
    button.setAttribute('aria-expanded',String($('policy-dossier').open && party === code));
    partyAttrs(button,party);
  });
}
function updatePartyPolicyView(force = false, code = $('policy-dossier').open && policyViewParty ? policyViewParty : selectedPartyCodes()[0] || null) {
  const host = $('party-policy-view');
  if (!host) return;
  const selected = selectedPartyCodes(),selection = JSON.stringify(selected);
  if(!CODES.includes(code))code = null;
  if(selected.length && !isPartyVisible(code))code = selected.find(party => CODES.includes(party)) || null;
  $('policy-dossier-summary').textContent = code ? `Partidossier · ${brand(code).name}` : 'Partidossier · välj ett parti ovan';
  const scope = `Dossier: ${code ? brand(code).name : 'inget parti'}. Urval i avsnittet: ${selectionLabel()}. En dossier åt gången inom urvalet; dossierknapparna väljer parti bara här, sidopanelens partifilter gäller hela sidan. Dossierknappar för andra partier väljer partiet, eller lägger till det när Jämför är aktivt.`;
  if ($('policy-view-context')) $('policy-view-context').textContent = scope;
  updatePolicyDossierControls(code);
  if (!force && policyViewParty === code && policyViewSelection === selection) return;
  const focus = document.activeElement?.closest('#party-policy-view') ? captureDataFocus() : null;
  const sameParty = policyViewParty === code;
  const disclosures = new Map([...host.querySelectorAll('details')].filter(d => sameParty || d.classList.contains('policy-section') || d.closest('#policy-issue-comparison')).map(d => [d.querySelector('summary')?.dataset.focusKey,d.open]));
  const coverageOpen = disclosures.get(`policy:${code}:coverage`) || false;
  const scrolls = new Map([...host.querySelectorAll('.table-scroll')].filter(region => sameParty || region.closest('#policy-issue-comparison')).map(region => [region.dataset.focusKey,region.scrollLeft]));
  policyViewParty = code;policyViewSelection = selection;
  host.replaceChildren();
  if (!code) {
    host.append(el('p','Öppna en partidossier för källbelagda sakfrågereferat. Partiknappar här filtrerar bara detta avsnitt; sidopanelens partifilter gäller hela sidan. Aktivera Jämför i partifiltret för att välja flera partier.','meta'));
    if(focus)restoreDataFocus(focus);return;
  }
  const heading = el('h3',brand(code).name);
  heading.id = 'parti-' + code;heading.tabIndex = -1;
  const row = el('div',undefined,'cohesion-heading');
  const permalink = el('a','Direktlänk till partiet','source-chip');permalink.href = '#parti-' + code;permalink.dataset.focusKey = 'policy:permalink:' + code;
  row.append(identity(code),heading,permalink);
  host.append(row);
  const scopeNote = el('p',scope,'meta');scopeNote.id = 'policy-view-context';host.append(scopeNote);
  renderCurrentLeaderBackgrounds(policySection(host,'policy-leader-backgrounds','Ledningens utbildning & arbetsliv'),code);
  renderPolicyStatements(host,code);
  renderPolicyShifts(policySection(host,'policy-shifts','Daterade förändringar · före och efter',true),code);
  renderPolicyMatrix(host,code);
  renderPolicyJuxtapositions(policySection(host,'policy-observations','Säger jämfört med driver · beräknade observationer',true),code);
  const legacy = policySection(host,'policy-legacy','Tidigare granskade sakfrågereferat');
  legacy.append(el('p','Äldre referat är ett separat källager, inte nya 2026-prioriteringar.','meta'));
  const issues = legacyPartyIssues(code),list = el('ul',undefined,'statement-list');
  issues.forEach((issue,index) => {
    const item = el('li');item.append(el('h5',issue.dimension),el('p',issue.text),safeLink(`${issue.source_name} · källdatum ${issue.source_date || 'ej angivet'}`,issue.url,'source-chip'),curatedAge(issue.verified_at));
    item.querySelector('a').dataset.focusKey = `policy:${code}:issue:${index}`;list.append(item);
  });
  if(issues.length)legacy.append(list);
  else legacy.append(el('p','Inga granskade sakfrågereferat tillgängliga för detta parti. Ståndpunkter antas inte.','empty'));
  renderPartyMotions(policySection(host,'policy-motions','Driver i riksdagen · motionsaktivitet och historik'),code,coverageOpen);
  const votes = el('a','Se partiets registrerade röster och sammanhållning','source-chip');votes.href = '#cohesion-' + code;votes.dataset.focusKey = 'policy:votes:' + code;
  host.append(el('h4','Gör · dokumenterade röster'),votes);
  renderPolicyLandmarks(host,code);
  renderPolicyReforms(host,code);
  renderPolicyReview(host,code);
  host.querySelectorAll('details').forEach(d => { d.open = disclosures.get(d.querySelector('summary')?.dataset.focusKey) || false; });
  host.querySelectorAll('.table-scroll').forEach(region => { region.scrollLeft = scrolls.get(region.dataset.focusKey) || 0; });
  if(focus)restoreDataFocus(focus);
}
function openPolicyDossier(code) {
  if(!CODES.includes(code))return;
  if(!isPartySelected(code))selectParty(code);
  $('policy-dossier').open = true;
  updatePartyPolicyView(true,code);
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
}
$('policy-dossier').addEventListener('toggle',() => {
  updatePolicyDossierControls(policyViewParty);
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
});
/* ── WP3 visuals: at-a-glance summaries above the exact tables, which stay the record. Every mark traces to a
   named field; null is "saknas", never a zero mark. HTML marks (C4) reuse the WP0 .dot-mark / .dot-track look. ── */
function wp3Pos(value,min,max) { return `${Math.max(0,Math.min(100,100 * (value - min) / (max - min)))}%`; }
/* dotScale draws one dot per row; this local wrapper puts several parties on one shared track (helper request in wp3-report). */
function wp3MultiDot(rows,{min = 0,max = 100,ticks = [],unit = '',digits = 1,key,label = '',cls = ''} = {}) {
  const root = el('div',undefined,`wp3-multidot ${cls}`.trim()),value = v => `${fmt(v,digits)}${unit}`;
  if(key)root.dataset.fxKey = key;
  if(label)root.append(el('p',label,'dot-scale-label'));
  if(ticks.length) {
    const axis = el('div',undefined,'wp3-multidot-axis'),scale = el('span',undefined,'wp3-multidot-scale');
    axis.setAttribute('aria-hidden','true');
    ticks.forEach(t => {
      const tick = el('span',typeof t === 'object' ? t.label : fmt(t,0),'dot-tick');
      tick.style.left = wp3Pos(typeof t === 'object' ? t.value : t,min,max);scale.append(tick);
    });
    axis.append(scale);root.append(axis);
  }
  rows.forEach(row => {
    const line = el('div',undefined,'wp3-multidot-row'),track = el('div',undefined,'wp3-multidot-track');
    line.dataset.row = row.key;track.setAttribute('aria-hidden','true');
    line.append(el('p',row.label,'wp3-multidot-label'));
    if(row.anchors) {
      const anchors = el('p',undefined,'wp3-anchors');anchors.setAttribute('aria-hidden','true');
      anchors.append(el('span',`${fmt(min,0)} · ${row.anchors[0]}`),el('span',`${row.anchors[1]} · ${fmt(max,0)}`));line.append(anchors);
    }
    if(finite(row.ref)) {
      const ref = el('span',undefined,'wp3-ref');ref.style.left = wp3Pos(row.ref,min,max);ref.title = `${row.refLabel}: ${value(row.ref)}`;track.append(ref);
    }
    const known = row.dots.filter(d => finite(d.value)).sort((a,b) => a.value - b.value),missing = row.dots.filter(d => !finite(d.value));
    const tiers = []; // label tiers: a code moves down a line when it would collide with its left neighbour
    known.forEach(d => {
      const x = (d.value - min) / (max - min);
      let tier = tiers.findIndex(last => x - last >= .085);
      if(tier < 0) { tier = tiers.length;tiers.push(x); } else tiers[tier] = x;
      const dot = fxMark(el('span',undefined,'dot-mark is-solid wp3-dot'),d.code),code = el('span',d.code,'wp3-code');
      dot.style.left = code.style.left = wp3Pos(d.value,min,max);code.style.setProperty('--tier',tier);
      dot.dataset.fx = 'pop';if(key)dot.dataset.fxKey = `${key}|${row.key}|${d.code}`;
      dot.title = `${d.code} · ${brand(d.code).name}: ${value(d.value)}`;
      dot.classList.toggle('is-selected',isPartySelected(d.code));
      track.append(dot,code);
    });
    track.style.setProperty('--tiers',Math.max(1,tiers.length));
    line.append(track);
    if(missing.length)line.append(el('p',`Saknas: ${missing.map(d => d.code).join(', ')}${row.missingNote ? ' · ' + row.missingNote : ''}`,'meta wp3-missing'));
    const endpoints = row.anchors ? ` (${fmt(min,0)} = ${row.anchors[0]}, ${fmt(max,0)} = ${row.anchors[1]})` : '';
    line.append(el('p',`${row.label}${endpoints}: ${known.map(d => `${d.code} ${value(d.value)}`).join(', ') || 'inga värden'}${finite(row.ref) ? `; ${row.refLabel} ${value(row.ref)}` : ''}${missing.length ? `; saknas för ${missing.map(d => d.code).join(', ')}` : ''}.`,'sr-only'));
    root.append(line);
  });
  return root;
}
function renderChesStrip() {
  const host = $('policy-ches-strip'),variables = spectrum?.source?.issue_variables;
  host.replaceChildren();
  if(!variables || !Array.isArray(spectrum?.parties))return;
  const codes = parties().filter(isPartyVisible).filter(code => CODES.includes(code));
  const rows = Object.entries(variables).map(([field,definition]) => ({key:field,label:definition.label,anchors:[definition.zero,definition.ten],
    dots:codes.map(code => ({code,value:spectrum.parties.find(p => p.code === code)?.issues_2024?.[field]}))}));
  host.append(el('h3','Var står partierna i sakfrågorna?'),
    el('p',`CHES 2024 · expertbedömda positioner 0–10, inte partilöften eller genomförd politik. Partier: ${selectionLabel()}. Ändpunkterna anger vad 0 och 10 betyder för just den frågan.`,'meta'),
    wp3MultiDot(rows,{min:0,max:10,ticks:[0,5,10],key:'policy:ches-strip',cls:'wp3-ches'}),
    el('p','Exakta värden och fullständiga skalbeskrivningar finns i tabellen nedan.','meta'));
}
function renderVoterPriorities() {
  const host = document.getElementById('policy-priorities-chart'),survey = state?.party_policy?.agenda?.voters?.[0] || policyPack().voter_priorities?.[0];
  if(!host)return;
  host.replaceChildren();
  const items = Array.isArray(survey?.items) ? survey.items.filter(item => item && typeof item.label === 'string') : [];
  if(!items.length)return;
  const rank = item => finite(item.percent) ? item.percent : -1;
  const rows = [...items].sort((a,b) => rank(b) - rank(a)).map(item => ({key:item.label,label:item.label,value:finite(item.percent) ? item.percent : null}));
  const sample = Number.isInteger(survey.sample) ? ` · n = ${fmt(survey.sample,0)}` : '';
  host.append(el('h3','Väljarnas viktigaste frågor'),
    dotScale(rows,{min:0,max:100,ticks:[0,25,50,75,100],unit:'%',digits:0,key:'policy:priorities',label:`Andel som nämnde frågan · ${survey.from ? survey.from + '–' : ''}${survey.date}${sample}`}),
    el('p','Obegränsat flerval – summerar inte till 100. Varje fråga har hela urvalet som nämnare; frågorna läggs inte ihop till områden. Gemensam väljarkontext, inte något partis agenda.','meta'));
  if(survey.source)policySource(host,survey.source,'policy:priorities:source');
}
function wp3Sparks(history) { // PP2: one small multiple per original question, shared 0–max scale, gaps kept as gaps
  const periods = [...history.periods].reverse(),values = history.series.flatMap(s => s.values).filter(finite);
  const max = Math.max(10,Math.ceil(Math.max(...values) / 10) * 10),W = 200,H = 56,x = i => 4 + (W - 8) * i / Math.max(1,periods.length - 1),y = v => H - 4 - (H - 8) * v / max;
  const grid = el('div',undefined,'wp3-sparks');
  grid.append(el('p',`Små multiplar · samma skala 0–${max} %, ${periods[0]}–${periods[periods.length - 1]}. Luckor = ej redovisad eller annan frågeformulering; ingen interpolation.`,'meta wp3-sparks-note'));
  history.series.forEach((series,index) => {
    const card = el('figure',undefined,'wp3-spark'),vals = [...series.values].reverse(),svg = svgEl('svg',{viewBox:`0 0 ${W} ${H}`,class:'wp3-spark-svg','aria-hidden':'true',preserveAspectRatio:'none'});
    svg.append(svgEl('line',{x1:4,x2:W - 4,y1:y(0),y2:y(0),class:'wp3-spark-base'}));
    let d = '';
    vals.forEach((v,i) => { if(!finite(v))return;d += `${finite(vals[i - 1]) ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; });
    vals.forEach((v,i) => { if(finite(v) && !finite(vals[i - 1]) && !finite(vals[i + 1]))svg.append(svgEl('circle',{cx:x(i),cy:y(v),r:2.5,class:'wp3-spark-point'})); });
    if(d) { const path = svgEl('path',{d,class:'wp3-spark-line','data-fx':'draw','vector-effect':'non-scaling-stroke'});path.dataset.fxKey = `policy:voter-history:${index}`;svg.append(path); }
    const lastIndex = vals.map(finite).lastIndexOf(true),latest = lastIndex >= 0 ? vals[lastIndex] : null;
    const caption = el('figcaption');
    caption.append(el('span',series.label,'wp3-spark-label'),el('span',latest === null ? 'saknas' : `${fmt(latest,0)} % · ${periods[lastIndex]}`,'wp3-spark-value'));
    card.append(caption,svg,el('p',`${series.label}: ${vals.map((v,i) => finite(v) ? `${periods[i]} ${fmt(v,0)} %` : null).filter(Boolean).join(', ') || 'inga värden'}.`,'sr-only'));
    grid.append(card);
  });
  return grid;
}
function wp3Fingerprint(data) { // PP4: modal cast vote per visible party, shape + text; stance is never red/green
  const row = el('div',undefined,'policy-landmark-fp'),shapes = {Ja:'is-solid',Nej:'is-hollow','Avstår':'is-dashed'};
  CODES.filter(isPartyVisible).forEach(party => {
    const detail = data.parties?.[party],cell = el('span',undefined,'wp3-fp-cell'),swatch = fxMark(el('span',undefined,`wp3-fp-mark ${shapes[detail?.majority] || 'is-empty'}`),party);
    swatch.setAttribute('aria-hidden','true');
    cell.append(swatch,el('span',party,'wp3-fp-code'),el('span',detail?.majority || 'oklart','wp3-fp-vote'));
    cell.title = `${party}: ${landmarkStance(detail)}`;row.append(cell);
  });
  return row;
}
function renderPartyPolicies() {
  renderMotionStatus();
  renderPolicyAgenda();
  renderResearchOverview();
  const nav = $('policy-party-selection');
  nav.replaceChildren();
  parties().filter(code => CODES.includes(code)).forEach(code => {
    const button = el('button');button.type = 'button';partyAttrs(button,code);
    button.dataset.focusKey = 'policy:select:' + code;button.setAttribute('aria-controls','party-policy-view');
    button.addEventListener('click',() => openPolicyDossier(code));
    button.append(mark(code),el('span',code,'policy-party-code'),el('span',brand(code).name,'policy-party-name'));nav.append(button);
  });
  updatePartyPolicyView(true);
  renderChesStrip();renderVoterPriorities();
  const host = $('policy-expert-comparison'),variables = spectrum?.source?.issue_variables;
  const scrollLeft = host.querySelector('.table-scroll')?.scrollLeft || 0;
  host.replaceChildren();
  if(!variables) {
    host.append(el('p','Källgranskade CHES-sakfrågevariabler saknas. Ingen position räknas fram från vänster–höger-skalan.','empty'));return;
  }
  const codes = parties().filter(isPartyVisible).filter(code => CODES.includes(code));
  const headers = ['Sakfråga / 0 → 10',...codes.map(code => {
    const button = partyButton(code);button.dataset.focusKey = 'policy:expert:' + code;return button;
  })];
  const rows = Object.entries(variables).map(([field,definition]) => [
    `${definition.label}: ${definition.zero} → ${definition.ten}`,
    ...codes.map(code => {
      const value = spectrum.parties.find(p => p.code === code)?.issues_2024?.[field];
      const span = el('span',finite(value) ? fmt(value) : 'Ej mätt / saknas');
      if(finite(value))span.title = `CHES ${field}, 2024: ${value}`;
      return span;
    })
  ]);
  host.append(el('p',`Partikolumner: ${selectionLabel()}. Ursprungliga expertvärden och skalor 0–10 behålls.`,'selection-scope'),el('p',spectrum.source.issue_method,'meta'),table('CHES 2024 · expertpositioner, inte partilöften eller genomförande',headers,rows),sourceChip({name:'CHES trendkodbok',url:spectrum.source.codebook_url,date:null}),el('p',`Dataversion ${spectrum.source.version} · hämtad ${stamp(spectrum.source.retrieved_at)}. Fältarbete före valet 2026; ingen uppdaterad 2026-position antyds.`,'meta'));
  host.querySelector('.table-scroll').scrollLeft = scrollLeft;
}
function applyPolicyHash() {
  const proposalLink = location.hash.startsWith('#forskningsforslag-'),coverageLink = location.hash.startsWith('#research-entry-');
  if(proposalLink || coverageLink) {
    if(researchPackError(evidence?.research))return false;
    for(const row of evidence.research.records)for(const [index,ref] of row.proposal_refs.entries()) {
      const destination = proposalLink ? researchDestination(row,index) : `research-entry-${row.id}-${index}`;
      if('#' + destination !== location.hash)continue;
      if(!(policyParty(ref.party)?.proposals || []).some(proposal => researchRefMatches(ref,ref.party,proposal)))return false;
      if(proposalLink)openPolicyDossier(ref.party);
      else if(!selectedPartyCodes('policy-research').includes(ref.party))selectParty(ref.party,'policy-research');
      focusLocation($(destination));
      updateCurrentSection();return true;
    }
    return false;
  }
  const match = location.hash.match(/^#parti-(V|MP|S|C|L|M|KD|SD)$/);
  if(!match)return false;
  openPolicyDossier(match[1]);
  focusLocation($('parti-' + match[1]));
  updateCurrentSection();return true;
}
function economicSourcesValid(sources, required = true) {
  return Array.isArray(sources) && (!required || sources.length > 0) && sources.every(source => {
    try {
      const url = new URL(source?.url);
      return url.protocol === 'https:' && url.hostname && !url.username && !url.password &&
        typeof source.name === 'string' && source.name.trim() && typeof source.supports === 'string' && source.supports.trim() &&
        (source.date === null || (evidenceDayValid(source.date) && source.date <= new Date().toISOString().slice(0,10)));
    } catch (_) { return false; }
  });
}
function economicSources(host,sources,key) {
  sources.forEach((source,index) => {
    const link = sourceChip(source,source.name);link.dataset.focusKey = `${key}:source:${index}`;
    host.append(link,el('p',source.supports,'meta'));
  });
}
function economicParty(code,key) {
  const button = partyButton(code);
  button.dataset.focusKey = key;button.append(el('span',brand(code).name));return button;
}
function money(value) { return finite(value) ? `${fmt(value,0)} kr` : 'Ej verifierat'; }
function economicError(host,text) { host.replaceChildren(el('p',text,'error')); }

function accountPackError(pack) {
  if(!pack)return 'Jämförbara partibokslut saknas ännu. Ingen förmögenhetsordning antas.';
  if(!Number.isInteger(pack.year) || pack.year < 1900 || pack.year > new Date().getFullYear() ||
    !evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) ||
    typeof pack.scope !== 'string' || !pack.scope.trim() || typeof pack.method !== 'string' || !pack.method.trim() ||
    !Array.isArray(pack.parties) || pack.parties.length !== CODES.length ||
    !CODES.every(code => pack.parties.filter(row => row?.party === code).length === 1))
    return 'Bokslutsår, avgränsning eller åttapartitäckning är ogiltigt. Ingen rangordning visas.';
  for(const row of pack.parties) {
    const amounts = ['equity_sek','assets_sek','revenue_sek','financial_result_sek','marketing_sek','group_equity_sek'];
    if(!['central_party','other','unknown'].includes(row.comparison_scope) || typeof row.entity !== 'string' || !row.entity.trim() || typeof row.note !== 'string' || !row.note.trim() ||
      (row.year !== null && !Number.isInteger(row.year)) || !amounts.every(key => row[key] === null || finite(row[key])) ||
      !economicSourcesValid(row.sources,amounts.some(key => row[key] !== null)))
      return 'Ett partibokslut har ogiltigt belopp, omfattning eller källunderlag. Ingen rangordning visas.';
  }
  return '';
}
function rankedPartyAccounts(pack, field = 'equity_sek') {
  const comparable = row => row.year === pack.year && row.comparison_scope === 'central_party' && finite(row[field]);
  const known = pack.parties.filter(comparable);
  return [...pack.parties].sort((a,b) => Number(comparable(b)) - Number(comparable(a)) ||
    (comparable(a) && comparable(b) ? b[field] - a[field] : 0) || a.party.localeCompare(b.party))
    .map(row => ({...row,rank:comparable(row) ? 1 + known.filter(other => other[field] > row[field]).length : null}));
}
function renderPartyWealth() {
  const host = $('economy-wealth'),pack = evidence?.economy,error = accountPackError(pack);
  host.replaceChildren();$('equity-year').textContent = 'år ej verifierat';
  if(error){economicError(host,error);return;}
  $('equity-year').textContent = pack.year;
  const ranked = rankedPartyAccounts(pack),known = ranked.filter(row => row.rank !== null),shown = ranked.filter(row => isPartyVisible(row.party));
  const groups = rankedPartyAccounts(pack,'group_equity_sek'),knownGroups = groups.filter(row => row.rank !== null);
  const values = [...known.map(row => row.equity_sek),...knownGroups.map(row => row.group_equity_sek)];
  const min = Math.min(0,...values),max = Math.max(0,...values);
  host.append(el('p',`Koncern: ${knownGroups.length} av 8 partier · riksorganisation: ${known.length} av 8 · bokslutsår ${pack.year} · granskat ${pack.reviewed_at}. Eget kapital = tillgångar minus skulder.`,'meta'),
    el('p','Koncernen inkluderar moderorganisationen. Beloppen ska inte läggas ihop.','notice'));
  const comparisons = el('div',undefined,'two-col');
  for(const [field,id,title,accounts] of [
    ['group_equity_sek','group-equity','Koncern · inklusive dotterbolag',groups],
    ['equity_sek','equity','Riksorganisation · moderorganisation',ranked]
  ]) {
    const comparable = accounts.filter(row => row.rank !== null),summary = el('div',undefined,'visual-summary');
    summary.dataset.visualSummary = id;summary.dataset.year = pack.year;
    const heading = el('h4',title);
    heading.id = `${id}-comparison-title`;heading.tabIndex = -1;
    summary.append(heading,el('p',`Källtäckning: ${comparable.length} av 8 partier.`,'meta'));
    if(!comparable.length) {
      summary.append(el('p','Inga jämförbara kapitalbelopp i detta underlag. Ingen stapel eller placering kan visas.','empty'));
      comparisons.append(summary);continue;
    }
    summary.append(el('p',`Gemensam skala: ${money(min)} till ${money(max)}.`,'meta'));
    const list = el('ol',undefined,'comparison-list');
    accounts.filter(row => isPartyVisible(row.party)).forEach(row => {
      const rankLabel = row.rank === null ? 'Ej rankat' : `Plats ${row.rank}`;
      const item = el('li',undefined,'comparison-row'),button = partyButton(row.party,`${row.party} · ${rankLabel} · ${title} · Välj ${brand(row.party).name}`);
      partyAttrs(item,row.party);
      button.dataset.focusKey = `economy:${id === 'equity' ? 'comparison' : id}:${row.party}`;
      button.append(el('span',rankLabel));
      const value = el('span',row.rank === null ? 'Ej jämförbart / saknas' : money(row[field]),'comparison-value');
      item.append(button);
      if(row.rank !== null)item.append(comparisonBar(row[field],min,max === min ? max + 1 : max,row.party));
      else item.append(el('span','Ingen stapel utan jämförbart belopp','meta'));
      item.append(value);list.append(item);
    });
    summary.append(list,el('p',`Visar ${selectionLabel()}. Placeringar och gemensam skala behålls från hela det jämförbara underlaget; partivalet räknar inte om rangordningen.`,'selection-scope'));
    if(comparable.length < 8)summary.append(el('p','Ofullständig rangordning: övriga partier kan inte placeras som rikare eller fattigare. Saknade uppgifter betyder inte att partiet saknar bolag eller kapital.','meta'));
    comparisons.append(summary);
  }
  host.append(comparisons);
  if(known.length) {
    const comparable = row => row.year === pack.year && row.comparison_scope === 'central_party';
    const dotsWrap = el('div',undefined,'two-col wealth-dots');
    [['assets_sek','Tillgångar'],['revenue_sek','Årsintäkter']].forEach(([field,name]) => {
      const all = ranked.filter(row => comparable(row) && finite(row[field]));
      if(!all.length)return;
      const top = Math.ceil(Math.max(...all.map(row => row[field])) / 1e8) * 100;
      const rows = shown.map(row => ({key:row.party,code:row.party,label:brand(row.party).name,value:comparable(row) && finite(row[field]) ? row[field] / 1e6 : null}))
        .sort((a,b) => (finite(b.value) ? b.value : -1) - (finite(a.value) ? a.value : -1));
      dotsWrap.append(dotScale(rows,{min:0,max:top,ticks:[0,top / 2,top].map(v => ({value:v,label:`${fmt(v,0)} mkr`})),unit:'mkr',digits:1,key:`economy:${field}`,label:`${name} ${pack.year} · miljoner kronor · samma riksorganisationer, skala från hela underlaget`}));
    });
    if(dotsWrap.childElementCount)host.append(dotsWrap);
  }
  const rows = shown.map(row => [
    economicParty(row.party,`economy:wealth:${row.party}`),row.rank === null ? 'Placering saknas' : String(row.rank),
    row.rank === null ? 'Ej jämförbart / saknas' : fmt(row.equity_sek / 1e6,2),
    row.year === pack.year && row.comparison_scope === 'central_party' && finite(row.assets_sek) ? fmt(row.assets_sek / 1e6,2) : '—',
    row.year === pack.year && row.comparison_scope === 'central_party' && finite(row.revenue_sek) ? fmt(row.revenue_sek / 1e6,2) : '—',
    groups.find(group => group.party === row.party).rank !== null ? fmt(row.group_equity_sek / 1e6,2) : 'Ej verifierat',
    row.entity
  ]);
  host.append(table(`Partiernas bokförda resurser ${pack.year} · miljoner kronor; eget kapital är tillgångar minus skulder`,['Parti','Placering · riksorganisation','Eget kapital · riksorganisation, mkr','Tillgångar, mkr','Årsintäkter, mkr','Koncernkapital, mkr · inte ett tillägg','Redovisningsenhet'],rows));
  const details = el('details'),summary = el('summary','Källor, omfattning och exakta belopp per parti');
  details.dataset.focusKey = 'economy:accounts';summary.dataset.focusKey = 'economy:accounts:summary';details.append(summary);
  details.append(curatedAge(pack.reviewed_at),el('p',pack.scope),el('p',pack.method,'meta'),
    el('p','Skilj mellan vad ett parti äger, vad det får in under ett år och hur resurser används. Ekonomiska resurser är en förutsättning för påverkan — inte ett uppmätt inflytande eller ett belägg för korruption.'),
    el('p','Varje ordning gäller bokfört eget kapital inom samma redovisningsomfattning och år: koncern respektive riksorganisation. Årsintäkter, donationer, medlemmarnas privatekonomi och fristående tankesmedjors tillgångar läggs inte ihop. Ej verifierat belopp eller annan redovisningsomfattning ger ingen placering — inte noll kronor.'),
    el('p','Detta är inte en rangordning av partiernas totala förmögenhet. Bolagsstrukturen kan ändra ordningen kraftigt: ett dotterbolags aktier kan vara bokförda till ett mycket lägre värde än dess underliggande kapital. Koncernjämförelsen visar det konsoliderade kapitalet; koncern och moderorganisation adderas aldrig.','notice'));
  shown.forEach(row => {
    const article = el('article',undefined,'economy-record');
    article.append(el('h4',brand(row.party).name),el('p',`${row.entity} · bokslutsår ${row.year ?? 'ej verifierat'}. ${row.note}`),
      el('p',`Eget kapital i riksorganisationen: ${money(row.equity_sek)}. Koncernkapital: ${money(row.group_equity_sek)}. Tillgångar i riksorganisationen: ${money(row.assets_sek)}. Årsintäkter: ${money(row.revenue_sek)}.`),
      el('p',`Finansiellt netto: ${money(row.financial_result_sek)}. Rapporterad kommunikation/marknadsföring: ${money(row.marketing_sek)}. Se postens avgränsning ovan; ej verifierat betyder inte noll.`,'meta'));
    economicSources(article,row.sources,`economy:account:${row.party}`);details.append(article);
  });
  host.append(details,el('p','Lika exakta belopp får delad placering. Bokförda värden är inte en marknadsvärdering eller ett mått på genomslag; lokalorganisationer ingår inte automatiskt.','meta'));
}
function partyPayPackError(pay) {
  if(!pay || typeof pay.method !== 'string' || !Array.isArray(pay.roles) || !Array.isArray(pay.leaders)){
    return 'Verifierat löne- och arvodesunderlag saknas. Inga individuella löner härleds.';
  }
  const amount = value => value === null || (finite(value) && value >= 0);
  const reportedValid = row => row && finite(row.monthly_sek) && row.monthly_sek >= 0 &&
    amount(row.office_monthly_sek) && amount(row.party_extra_sek) &&
    (row.party_extra_sek === null || row.party_extra_sek <= row.monthly_sek) &&
    (row.office_monthly_sek === null || row.office_monthly_sek <= row.monthly_sek) &&
    (row.office_monthly_sek === null || row.party_extra_sek === null || row.office_monthly_sek + row.party_extra_sek === row.monthly_sek) &&
    evidenceDayValid(row.as_of) && row.as_of <= new Date().toISOString().slice(0,10) && typeof row.note === 'string' && row.note.trim() &&
    economicSourcesValid(row.sources);
  const valid = pay.roles.every(row => row?.id && row.name && finite(row.monthly_sek) && row.monthly_sek >= 0 && evidenceDayValid(row.effective_from) && row.note && economicSourcesValid(row.sources)) &&
    pay.leaders.every(row => CODES.includes(row?.party) && row.name && row.role && row.note &&
      ['exact_total','office_rate','undisclosed'].includes(row.basis) && (row.monthly_sek === null || (finite(row.monthly_sek) && row.monthly_sek >= 0)) &&
      (row.party_extra_sek === null || (finite(row.party_extra_sek) && row.party_extra_sek >= 0)) &&
      (row.basis !== 'exact_total' || (finite(row.monthly_sek) && evidenceDayValid(row.as_of) && (row.party_extra_sek === null || row.party_extra_sek <= row.monthly_sek))) &&
      (row.reported_total === undefined || reportedValid(row.reported_total)) &&
      (row.current_reported_total === undefined || reportedValid(row.current_reported_total)) &&
      (row.as_of === null || evidenceDayValid(row.as_of)) &&
      (row.basis !== 'undisclosed' || row.monthly_sek === null) && economicSourcesValid(row.sources,row.monthly_sek !== null || row.party_extra_sek !== null));
  return valid ? '' : 'Löneunderlaget har ogiltiga belopp, lönetyper, komponenter eller källor. Inga lönesummor antas.';
}
function reportedPartyPay(row) { return row?.current_reported_total || row?.reported_total || (row?.basis === 'exact_total' ? row : null); }
function renderPartyPay() {
  const host = $('economy-pay'),pay = evidence?.economy?.pay,error = partyPayPackError(pay);
  const openDetails = new Set([...host.querySelectorAll('details[open][data-focus-key]')].map(node => node.dataset.focusKey));
  const openRows = new Set([...host.querySelectorAll('button.pay-detail-toggle[aria-expanded="true"][data-focus-key]')].map(node => node.dataset.focusKey));
  const focus = host.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
  host.replaceChildren();
  if(error){economicError(host,error);return;}
  host.append(el('h4','Senast källbelagda löneuppgifter'),
    el('p','Brutto per månad före skatt och gåvor/skatt till parti. En redovisad totalsumma visas där källan anger den; offentligt arvode och partiersättning summeras inte en gång till. Saknat partitillägg är okänt, inte noll. Publiceringsdatum och avgränsningar visas per person.','notice'),
    el('p',`Ledarrader: ${selectionLabel()}. Olika datum jämförs inte i en gemensam löneranking.`,'selection-scope'));
  const payLeaders = CODES.filter(isPartyVisible).flatMap(code => pay.leaders.filter(row => row.party === code));
  if(payLeaders.length) {
    const roleTop = Math.max(...pay.roles.map(row => row.monthly_sek),...pay.leaders.map(row => reportedPartyPay(row)?.monthly_sek ?? row.monthly_sek).filter(finite));
    const top = Math.max(10000,Math.ceil(roleTop * 1.04 / 10000) * 10000);
    const ticks = [{value:0,label:'0'},...pay.roles.filter(row => row.monthly_sek > 0).map(row => ({value:row.monthly_sek,label:`${fmt(row.monthly_sek / 1000,0)} tkr`}))];
    const rows = payLeaders.map(row => {
      const total = reportedPartyPay(row);
      return {key:`${row.party}:${row.name}`,code:row.party,label:row.name,value:total?.monthly_sek ?? row.monthly_sek,
        style:total ? 'solid' : 'hollow',note:total ? `Publicerad löneuppgift ${total.as_of}` : row.basis === 'undisclosed' ? 'Total ej redovisad' : `Bara befattningsarvode · ${row.as_of || 'datum saknas'}`};
    });
    host.append(dotScale(rows,{min:0,max:top,ticks,unit:'kr',digits:0,key:'economy:pay-dots',label:'Brutto per månad · ● daterad löneuppgift · ○ bara offentligt befattningsarvode'}),
      el('p',`Alfabetisk partiordning, inte en löneranking. Skalstrecken är offentliga referensarvoden: ${pay.roles.map(row => `${row.name} ${money(row.monthly_sek)}`).join(' · ')}. De räknar inte upp historiska totaler; saknat belopp ritas inte som noll.`,'meta'));
  }
  const attachExpanders = (wrap,colspan,specs) => {
    const bodyRows = [...wrap.querySelectorAll('tbody > tr')];
    bodyRows.forEach((tr,index) => {
      tr.classList.add('pay-main-row');
      const spec = specs[index];if(!spec)return;
      const btn = tr.querySelector('button.pay-detail-toggle');if(!btn)return;
      const detailRow = el('tr',undefined,'pay-detail-row'),cell = el('td'),grid = el('div',undefined,'pay-detail-grid');
      detailRow.id = spec.panelId;cell.colSpan = colspan;
      if(spec.note) {
        const noteCol = el('div',undefined,'pay-detail-note');
        noteCol.append(el('p','Avgränsning','eyebrow'),el('p',spec.note));
        grid.append(noteCol);
      }
      const srcCol = el('div',undefined,'pay-detail-sources');
      srcCol.append(el('p',spec.sources.length === 1 ? 'Källa' : `Källor (${spec.sources.length})`,'eyebrow'));
      economicSources(srcCol,spec.sources,spec.key);
      grid.append(srcCol);cell.append(grid);detailRow.append(cell);
      const isOpen = openRows.has(spec.focusKey);
      btn.setAttribute('aria-expanded',String(isOpen));
      btn.setAttribute('aria-controls',spec.panelId);
      detailRow.hidden = !isOpen;
      btn.addEventListener('click',() => {
        const next = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded',String(next));
        detailRow.hidden = !next;
      });
      tr.after(detailRow);
    });
  };
  const leaderSpecs = [];
  const rows = CODES.filter(isPartyVisible).flatMap(code => {
    const leaders = pay.leaders.filter(row => row.party === code);
    if(!leaders.length){leaderSpecs.push(null);return [[brand(code).name,'Total ej verifierad','—','—','—','Inget individuellt löneunderlag i paketet.']];}
    return leaders.map((row,index) => {
      const total = reportedPartyPay(row);
      const previous = row.current_reported_total ? row.reported_total || (row.basis === 'exact_total' ? row : null) : null;
      const officeComponent = total ? total.office_monthly_sek : row.basis === 'office_rate' ? row.monthly_sek : null;
      const partyComponent = total ? total.party_extra_sek : row.party_extra_sek;
      const sources = [...new Map([...(total?.sources || []),...(previous?.sources || []),...row.sources].map(source => [source.url,source])).values()];
      const who = el('div',undefined,'pay-leader-cell');
      who.append(el('strong',`${brand(code).name} · ${row.name}`),el('span',row.role,'meta'));
      const reported = el('div',undefined,'pay-total-cell'),headline = el('span',undefined,'pay-total-line');
      headline.append(el('strong',money(total ? total.monthly_sek : row.monthly_sek),'pay-amount'),
        el('span',total ? ' · redovisad löneuppgift' : ' · befattningsarvode, inte total lön','meta'));
      reported.append(headline);
      if(previous)reported.append(el('span',`Tidigare rapport: ${money(previous.monthly_sek)}/mån · ${previous.as_of}`,'meta pay-prior'));
      const note = `${row.role}. ${total ? total.note + ' ' : ''}${previous ? `Tidigare rapport: ${money(previous.monthly_sek)}/mån · ${previous.as_of}. ` : ''}${row.note}`;
      const key = `economy:leader:${code}:${index}`,focusKey = `${key}:toggle`;
      const btn = el('button',`Underlag (${sources.length})`,'pay-detail-toggle');
      btn.type = 'button';btn.dataset.focusKey = focusKey;
      btn.setAttribute('aria-label',`Avgränsning och källor för ${row.name} (${sources.length})`);
      leaderSpecs.push({key,focusKey,panelId:`pay-leader-detail-${code}-${index}`,note,sources});
      return [who,reported,money(officeComponent),money(partyComponent),total?.as_of || row.as_of || 'Datum ej verifierat',btn];
    });
  });
  const leaderTable = table('Partiledare / språkrör · senaste redovisade löneuppgift',['Parti / företrädare','Rapporterad lön / månad','Offentligt arvode','Partiersättning','Datum','Underlag & källor'],rows);
  leaderTable.classList.add('pay-leaders-table');
  attachExpanders(leaderTable,6,leaderSpecs);
  const roleSpecs = [];
  const roleTable = table('Offentliga uppdrag · publicerad bruttoersättning per månad, inte en individuell total lön',['Uppdrag','Brutto/månad','Gäller från','Avgränsning','Källor'],pay.roles.map(row => {
    const key = `economy:pay-role:${row.id}`,focusKey = `${key}:toggle`;
    const btn = el('button',row.sources.length === 1 ? 'Källa (1)' : `Källor (${row.sources.length})`,'pay-detail-toggle');
    btn.type = 'button';btn.dataset.focusKey = focusKey;
    btn.setAttribute('aria-label',`Källor för ${row.name} (${row.sources.length})`);
    roleSpecs.push({key,focusKey,panelId:`pay-role-detail-${row.id}`,note:null,sources:row.sources});
    return [row.name,money(row.monthly_sek),row.effective_from,row.note,btn];
  }));
  roleTable.classList.add('pay-roles-table');
  attachExpanders(roleTable,5,roleSpecs);
  host.append(leaderTable,roleTable);
  const method = el('details'),methodSummary = el('summary','Lönebegrepp, perioder och källbegränsningar');
  method.dataset.focusKey = 'economy:pay-method';methodSummary.dataset.focusKey = 'economy:pay-method:summary';
  method.append(methodSummary,el('p',pay.method));host.append(method);
  host.querySelectorAll('details[data-focus-key]').forEach(node => { node.open = openDetails.has(node.dataset.focusKey); });
  if(focus)restoreDataFocus(focus);
}
const financialInterestKinds = {holding:'Ägaruppgift',property:'Bostad / fastighet',income:'Inkomst & kapital',board:'Styrelse / organ',employment:'Tidigare yrkesroll',fee:'Redovisat arvode'};
const financialInterestStates = {
  historical:{label:'Historisk uppgift',summaryOne:'historisk post',summaryMany:'historiska poster'},
  source_reported:{
    label:'Källsidans uppgift · aktuell period ej verifierad',
    summaryOne:'uppgift från källsidan (aktuell period ej verifierad)',
    summaryMany:'uppgifter från källsidan (aktuell period ej verifierad)'
  }
};
let leaderFinanceKind = 'all';

function leaderFinancePackError(pack) {
  const text = value => typeof value === 'string' && value.trim();
  const dated = value => evidenceDayValid(value) && value <= new Date().toISOString().slice(0,10);
  if(!pack || !dated(pack.reviewed_at) || !text(pack.method) || !text(pack.benefit_receipts_note) ||
    !Array.isArray(pack.registers) || !Array.isArray(pack.benefit_rules) || !Array.isArray(pack.profiles))
    return 'Det personliga ekonomiunderlaget saknas eller har ogiltig struktur. Inga förmögenheter eller intressen antas.';
  const sources = values => economicSourcesValid(values) && values.every(source => !source.date || source.date <= pack.reviewed_at);
  const ids = rows => rows.every(row => row && typeof row.id === 'string' && /^[a-z0-9-]+$/.test(row.id)) &&
    new Set(rows.map(row => row.id)).size === rows.length;
  const registersValid = ids(pack.registers) && pack.registers.every(row => text(row.name) && text(row.note) && sources(row.sources));
  const rulesValid = ids(pack.benefit_rules) && pack.benefit_rules.every(row =>
    ['role','title','text','limits'].every(key => text(row[key])) && sources(row.sources));
  const datedSources = row => row && dated(row.as_of) && row.as_of <= pack.reviewed_at && sources(row.sources);
  const profilesValid = ids(pack.profiles) && new Set(pack.profiles.map(row => `${row.party}:${row.name}`)).size === pack.profiles.length &&
    pack.profiles.every(row => CODES.includes(row.party) && text(row.name) &&
      pack.registers.some(register => register.id === row.register) &&
      (row.net_worth === null || (datedSources(row.net_worth) && finite(row.net_worth.amount_sek) && text(row.net_worth.scope))) &&
      (row.declaration === null || datedSources(row.declaration)) &&
      Array.isArray(row.interests) && row.interests.every(interest => interest && typeof interest.kind === 'string' && typeof interest.status === 'string' &&
        Object.hasOwn(financialInterestKinds,interest.kind) && Object.hasOwn(financialInterestStates,interest.status) &&
        ['title','period','text'].every(key => text(interest[key])) && sources(interest.sources)));
  return registersValid && rulesValid && profilesValid ? '' :
    'Det personliga ekonomiunderlaget har ogiltiga identiteter, datum, belopp eller källor. Inga intressen eller förmögenheter visas som verifierade.';
}

function renderLeaderFinances() {
  const host = $('leader-finances'),coverage = $('leader-finances-coverage'),
    coverageMetrics = $('leader-finances-coverage-metrics'),coverageLimits = $('leader-finances-coverage-limits'),mix = $('leader-finance-mix'),
    filter = $('leader-finance-kind'),search = $('leader-finance-search'),reset = $('leader-finance-reset'),status = $('leader-finance-status'),
    pack = evidence?.economy?.leader_finances,error = leaderFinancePackError(pack);
  host.replaceChildren();mix.replaceChildren();
  const unavailable = message => {
    coverage.hidden = true;coverageMetrics.replaceChildren();coverageLimits.textContent = '';
    filter.disabled = true;filter.replaceChildren(new Option('Filter inte tillgängligt','all'));search.disabled = true;if(reset)reset.disabled = true;
    leaderFinanceKind = 'all';status.textContent = `Filtrering inte tillgänglig. ${message}`;
    economicError(host,message);
  };
  if(error){unavailable(error);return;}
  if(!Array.isArray(context?.party_statuses) || CODES.some(code => !currentLeaderNames(code).length)){
    unavailable('En fullständig namngiven partiledarlista saknas. Personliga ekonomiuppgifter kopplas inte till en gissad företrädare.');return;
  }
  coverage.hidden = false;coverageMetrics.replaceChildren();
  const interestCount = pack.profiles.reduce((sum,profile) => sum + profile.interests.length,0),
    coverageRows = [
      ['profiles','Profiler',pack.profiles.length,'Namngivna aktuella ledare / språkrör.'],
      ['interests','Intresseposter',interestCount,'Källor och avgränsningar finns per post.'],
      ['rules','Regelgrupper',pack.benefit_rules.length,'Villkorade regler, inte individuella utbetalningar.']
    ];
  coverageRows.forEach(([key,label,value,note]) => {
    const metric = el('div',undefined,'knowledge-metric'),count = el('strong',String(value));
    metric.dataset.financeCoverage = key;count.dataset.financeCoverageValue = key;
    metric.append(el('span',label),count,el('span',note,'meta'));coverageMetrics.append(metric);
  });
  Object.entries(financialInterestKinds).forEach(([kind,label]) => {
    const count = pack.profiles.reduce((sum,p) => sum + p.interests.filter(item => item.kind === kind).length,0);
    const row = el('li'),track = el('span',undefined,'finance-mix-track'),fill = el('span');
    track.setAttribute('aria-hidden','true');fill.style.width = `${interestCount ? 100*count/interestCount : 0}%`;
    track.append(fill);row.append(el('span',label),track,el('strong',String(count)));mix.append(row);
  });
  coverageLimits.textContent = `${pack.profiles.filter(profile => profile.net_worth).length} verifierade personliga nettoförmögenheter · ${pack.profiles.filter(profile => profile.declaration).length} inhämtade personliga intresseutdrag. Individuella förmånsuttag redovisas bara när de är verifierade. Saknade uppgifter är inte noll; olika täckning är inte en skillnad i hederlighet.`;
  const people = CODES.filter(isPartyVisible).flatMap(party => currentLeaderNames(party).map(name => ({party,name,
    profile:pack.profiles.find(row => row.party === party && row.name === name)})));
  const pay = evidence?.economy?.pay,payError = partyPayPackError(pay);
  const kinds = Object.keys(financialInterestKinds);
  if(leaderFinanceKind !== 'all' && !kinds.includes(leaderFinanceKind))leaderFinanceKind = 'all';
  filter.disabled = false;search.disabled = false;filter.replaceChildren();
  const query = searchText(search.value.trim()),
    nameMatches = person => !!query && searchText(person.name).includes(query),
    interestMatches = item => [item.title,item.period,item.text,...item.sources.flatMap(source => [source.name,source.supports])]
      .some(value => searchText(value).includes(query)),
    searchedInterests = person => person.profile?.interests.filter(item => !query || nameMatches(person) || interestMatches(item)) || [],
    matchingPeople = people.filter(person => !query || nameMatches(person) || searchedInterests(person).length);
  const kindCounts = Object.fromEntries(kinds.map(kind => [kind,matchingPeople.reduce((count,person) =>
    count + searchedInterests(person).filter(item => item.kind === kind).length,0)]));
  filter.append(new Option(`Alla typer (${Object.values(kindCounts).reduce((sum,count)=>sum+count,0)})`,'all'));
  kinds.forEach(kind => filter.append(new Option(`${financialInterestKinds[kind]} (${kindCounts[kind]})`,kind)));
  filter.value = leaderFinanceKind;
  if(reset)reset.disabled = !query && leaderFinanceKind === 'all';
  const visiblePeople = matchingPeople.filter(person => !person.profile || leaderFinanceKind === 'all' ||
    searchedInterests(person).some(item => item.kind === leaderFinanceKind));
  host.append(curatedAge(pack.reviewed_at));
  const visibleCount = visiblePeople.length,
    {entryCount,statusCounts} = visiblePeople.reduce((totals,person) => {
      const interests = searchedInterests(person).filter(item =>
        leaderFinanceKind === 'all' || item.kind === leaderFinanceKind);
      totals.entryCount += interests.length;
      interests.forEach(item => { totals.statusCounts[item.status] = (totals.statusCounts[item.status] || 0) + 1; });
      return totals;
    },{entryCount:0,statusCounts:{}}),
    statusSummary = Object.entries(financialInterestStates)
      .filter(([state]) => statusCounts[state])
      .map(([state,copy]) => `${statusCounts[state]} ${copy[statusCounts[state] === 1 ? 'summaryOne' : 'summaryMany']}`).join(' · '),
    kindLabel = leaderFinanceKind === 'all' ? 'Alla typer' : financialInterestKinds[leaderFinanceKind],
    entryLabel = entryCount === 1 ? '1 källbelagd post' : `${entryCount} källbelagda poster`,
    resultLabel = query ? `Visar ${visibleCount} av ${matchingPeople.length} ledare med sökträff` : `Visar ${visibleCount} av ${people.length} ledare`,
    statusText = `${kindLabel}. ${resultLabel} · ${entryLabel}${statusSummary ? ` · ${statusSummary}` : ''} · ${selectionLabel()}.`;
  if(status.textContent !== statusText)status.textContent = statusText;
  const recordsHeading = el('h4','Profiler & källbelagda intresseposter');
  recordsHeading.id = 'leader-finance-records-title';recordsHeading.tabIndex = -1;
  recordsHeading.dataset.focusKey = 'economy:finance:records';
  const grid = el('div',undefined,'leader-finance-grid');
  visiblePeople.forEach(({party,name,profile}) => {
    if(!profile){grid.append(el('p',`${name} (${party}): personligt ekonomiunderlag saknas i detta paket.`,'error'));return;}
    const interestItems = searchedInterests({name,profile}).filter(item => leaderFinanceKind === 'all' || item.kind === leaderFinanceKind),
      statusCounts = interestItems.reduce((counts,item) => {
        counts[item.status] = (counts[item.status] || 0) + 1;return counts;
      },{}),
      statusSummary = Object.entries(financialInterestStates)
        .filter(([status]) => statusCounts[status])
        .map(([status,copy]) => `${statusCounts[status]} ${copy[statusCounts[status] === 1 ? 'summaryOne' : 'summaryMany']}`).join(' · '),
      typeSummary = Object.entries(financialInterestKinds)
        .map(([kind,label]) => {
          const count = interestItems.filter(item => item.kind === kind).length;
          return count ? `${label}: ${count}` : null;
        }).filter(Boolean).join(' · ');
    const key = `economy:finance:${profile.id}`,card = el('details',undefined,'leader-finance-card'),summary = el('summary'),
      identity = el('span',undefined,'leader-finance-identity'),
      reportedPay = payError ? null : reportedPartyPay(pay.leaders.find(row => row.party === party && row.name === name));
    const recordSummary = leaderFinanceKind === 'all'
      ? interestItems.length
        ? `${typeSummary} · läs period och avgränsning`
        : '0 källbelagda poster · läs period och avgränsning'
      : `${interestItems.length} poster i ${financialInterestKinds[leaderFinanceKind].toLowerCase()} · ${profile.interests.length} totalt`;
    const publicFigures = interestItems.filter(item =>
      ['property','holding'].includes(item.kind) &&
      /\d[\d .,\u00a0]*(?:(?:mkr|kr)\b|miljon(?:er)?\s*kr\b)/i.test(item.title) &&
      !/utdelning/i.test(item.title)
    );
    card.id = `ledarekonomi-${profile.id}`;card.dataset.leaderFinance = profile.id;
    card.dataset.financeParty = party;card.dataset.focusKey = key;summary.dataset.focusKey = `${key}:summary`;
    identity.append(el('strong',name),el('span',brand(party).name,'meta'));
    summary.append(mark(party),identity);
    if((query && !nameMatches({name})) || leaderFinanceKind !== 'all'){
      summary.append(el('span',`Matchande poster: ${interestItems.map(item => item.title).join('; ')}`,'leader-finance-match-summary'));
    } else {
      const preview = el('span',undefined,'leader-finance-preview');
      if(publicFigures.length){
        preview.append(el('span','Rapporterade belopp · inte nettovärde','finance-preview-label'));
        publicFigures.slice(0,2).forEach(item => {
          const fact = el('span',undefined,'finance-preview-fact'),[subject,...values] = item.title.split(' · ');
          if(values.length)fact.append(el('span',subject));
          fact.append(el('strong',values.length ? values.join(' · ') : subject),el('small',item.period));
          preview.append(fact);
        });
      } else preview.append(el('span','Inga beloppsatta bostads- eller innehavsuppgifter i källorna','meta'));
      summary.append(preview);
    }
    summary.append(el('span',`${interestItems.length} ${interestItems.length === 1 ? 'post' : 'poster'} med källor`,'finance-card-footer'));
    const body = el('div',undefined,'leader-finance-body'),overview = el('div');
    overview.append(el('h4','Förmögenhet & insyn'));
    const facts = el('dl',undefined,'leader-finance-facts');
    for(const [label,value,className] of [
      ['Rapporterad bruttoersättning',reportedPay ? `${money(reportedPay.monthly_sek)} / månad · ${reportedPay.as_of}` :
        payError ? 'Ogiltigt löneunderlag' : 'Ingen verifierad total','leader-reported-pay'],
      ['Nettoförmögenhet',profile.net_worth ? money(profile.net_worth.amount_sek) : 'Kan inte beräknas: skulderna är inte offentliga','leader-net-worth'],
      ['Personligt intresseutdrag',profile.declaration ? `Källbelagt ${profile.declaration.as_of}` : 'Inte inhämtat','leader-declaration'],
      ['Individuella förmånsuttag','Ej verifierade','leader-benefit-receipts']
    ])facts.append(el('dt',label),el('dd',value,className));
    overview.append(facts);
    if(reportedPay){
      overview.append(el('p',reportedPay.note,'meta'));
      economicSources(overview,reportedPay.sources,`${key}:pay`);
    }
    if(profile.net_worth){
      overview.append(el('p',`${profile.net_worth.as_of} · ${profile.net_worth.scope}`,'meta'));
      economicSources(overview,profile.net_worth.sources,`${key}:wealth`);
    }
    if(profile.declaration)economicSources(overview,profile.declaration.sources,`${key}:declaration`);
    const register = pack.registers.find(row => row.id === profile.register);
    overview.append(el('h4','Vägen till uppdaterat underlag'),el('p',register.note,'meta'));
    economicSources(overview,register.sources,`${key}:register`);
    const benefits = el('a','Läs uppdragets förmånsregler','source-chip');
    benefits.href = '#leader-benefit-rules';benefits.dataset.focusKey = `${key}:benefits`;
    overview.append(benefits);
    const interestSection = el('div',undefined,'leader-finance-interest-list');
    interestSection.append(el('h4',leaderFinanceKind === 'all' ? 'Ägande, uppdrag & tidigare ersättningar' : financialInterestKinds[leaderFinanceKind]));
    interestSection.append(el('p',recordSummary,'meta leader-finance-type-summary'));
    if(statusSummary)interestSection.append(el('p',statusSummary,'meta leader-finance-status-summary'));
    if(!interestItems.length)interestSection.append(el('p','Inga enskilda intresseposter har verifierats i detta urval. Det betyder inte att innehav eller sidouppdrag saknas.','empty'));
    const list = el('ul',undefined,'leader-finance-interests');
    interestItems.forEach(item => {
      const index = profile.interests.indexOf(item);
      const row = el('li');row.dataset.financeKind = item.kind;row.dataset.financeState = item.status;
      if(['property','holding'].includes(item.kind)){
        row.classList.add('leader-finance-interest--asset');
        row.append(el('span','Tillgångsuppgift · inte nettovärde','leader-finance-asset-label'));
      }
      row.append(el('span',`${financialInterestKinds[item.kind]} · ${financialInterestStates[item.status].label}`,'evidence-badge'),
        el('h5',item.title),el('p',item.period,'meta'),el('p',item.text));
      const sources = el('details',undefined,'finance-record-sources'),sourceKey = `${key}:interest:${index}`,
        toggle = el('summary',item.sources.length === 1 ? 'Läs källan' : `Läs källorna (${item.sources.length})`);
      toggle.setAttribute('aria-label',`${toggle.textContent}: ${item.title}`);
      sources.dataset.focusKey = `${sourceKey}:sources`;toggle.dataset.focusKey = `${sourceKey}:sources:summary`;
      sources.append(toggle);economicSources(sources,item.sources,sourceKey);row.append(sources);list.append(row);
    });
    interestSection.append(list);body.append(overview,interestSection);card.append(summary,body);grid.append(card);
  });
  if(!visibleCount)grid.append(el('p',query
    ? 'Inga ledare eller intresseposter matchar sökningen med valda typ- och partifilter. Sökningen visar bara träffar i det här underlaget; den säger inget om intressen som saknas.'
    : `Inga källbelagda poster av typen ${financialInterestKinds[leaderFinanceKind]?.toLowerCase() || 'vald typ'} i detta urval. Det visar täckningen av just dessa källor, inte att intressen saknas.`,'empty'));
  host.append(recordsHeading,grid);
  const rules = el('details'),rulesSummary = el('summary','Förmåner och pensioner · uppdragsregler, inte personliga utbetalningar');
  rules.id = 'leader-benefit-rules';rules.dataset.focusKey = 'economy:finance:benefits';
  rulesSummary.dataset.focusKey = 'economy:finance:benefits:summary';
  rules.append(rulesSummary,el('p',pack.benefit_receipts_note,'notice'));
  const ruleGrid = el('div',undefined,'leader-benefit-grid');
  if(!pack.benefit_rules.length)ruleGrid.append(el('p','Inga källbelagda förmånsregler finns i detta underlag. Individuella förmåner antas inte.','empty'));
  pack.benefit_rules.forEach(row => {
    const article = el('article');article.dataset.benefitRule = row.id;
    article.append(el('span',row.role,'eyebrow'),el('h4',row.title),el('p',row.text),el('p',row.limits,'meta'));
    economicSources(article,row.sources,`economy:finance:rule:${row.id}`);ruleGrid.append(article);
  });
  rules.append(ruleGrid);
  const method = el('details'),methodSummary = el('summary','Så skiljer vi förmögenhet, inkomster och intressen');
  method.dataset.focusKey = 'economy:finance:method';methodSummary.dataset.focusKey = 'economy:finance:method:summary';
  method.append(methodSummary,el('p',pack.method));
  host.append(rules,method);
}
function renderInfluence() {
  const host = $('economy-influence'),independent = $('economy-independent-records'),pack = evidence?.influence;
  $('influence-selection').textContent = `Partikopplingar: ${selectionLabel()}. Gemensamma kopplingar behåller samtliga belagda parter. Fristående aktörer visas separat som kontext oavsett partival. Rensa-knappen visar alla partier i detta avsnitt.`;
  host.replaceChildren();independent.replaceChildren();
  if(!pack || !evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) || typeof pack.method !== 'string' || !pack.method.trim() || !Array.isArray(pack.records)){
    economicError(host,'Källgranskade ägar-, finansierings- och kommunikationskopplingar saknas. Ingen påverkan härleds från ideologi.');return;
  }
  const ids = new Set();
  for(const row of pack.records) {
    if(!row || !row.id || ids.has(row.id) || !row.name || !row.period || !row.relationship || !row.amount_note || !row.response || !row.limits ||
      !Array.isArray(row.parties) || !row.parties.every(code => CODES.includes(code)) ||
      !['ownership','funding','affiliation','communications','independent'].includes(row.kind) ||
      (row.kind === 'independent' && row.parties.length) ||
      (row.amount_sek !== null && (!finite(row.amount_sek) || row.amount_sek < 0)) || !economicSourcesValid(row.sources)){
      economicError(host,'Påverkansunderlaget har en ogiltig koppling, avgränsning eller källa. Inga relationer antas.');return;
    }
    ids.add(row.id);
  }
  host.append(curatedAge(pack.reviewed_at),el('p',pack.method,'meta'));
  const kinds = {ownership:'Ägande',funding:'Finansiering',affiliation:'Organisatorisk koppling',communications:'Dokumenterad kommunikation',independent:'Fristående aktör'};
  const shown = pack.records.filter(row => !row.parties.length || row.parties.some(isPartyVisible));
  shown.forEach(row => {
    const details = el('details',undefined,'info-card economy-record'),summary = el('summary',`${row.name} · ${kinds[row.kind]} · ${row.parties.length ? row.parties.join(' / ') : 'ingen partifinansiering tillskriven'}`);
    details.dataset.focusKey = `economy:influence:${row.id}`;summary.dataset.focusKey = `economy:influence:${row.id}:summary`;
    details.append(summary,el('p',`${row.period} · ${row.relationship}`),el('p',`Belagt belopp: ${money(row.amount_sek)}. ${row.amount_note}`,'meta'),
      el('p',`Bemötande / sammanhang: ${row.response}`),el('p',`Begränsning: ${row.limits}`,'meta'));
    economicSources(details,row.sources,`economy:influence:${row.id}`);
    (row.parties.length ? host : independent).append(details);
  });
  if(!shown.some(row => row.parties.length))host.append(el('p','Ingen granskad partikoppling i detta urval. Det är inte belägg för frånvaro av ekonomisk påverkan.','empty'));
  if(!shown.some(row => !row.parties.length))independent.append(el('p','Inga fristående aktörer i det granskade paketet.','empty'));
}
const influencePersonKinds = {party:'Partiledning',organisation:'Organisationsledning',opinion:'Opinionsbildning'};

function influencePeopleModel(pack, statuses) {
  const rows = [],errors = [],today = new Date().toISOString().slice(0,10);
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const dated = value => evidenceDayValid(value) && value <= today;
  const validVisibility = (value,sources) => value === undefined || value === null || (
    text(value.publisher) && text(value.platform) && text(value.attribution) && Number.isSafeInteger(value.rank) && value.rank > 0 &&
    dated(value.from) && dated(value.to) && dated(value.published_at) &&
    value.from <= value.to && value.to <= value.published_at && sources.some(source => source.url === value.source_url && source.date === value.published_at));
  if (!pack || !dated(pack.reviewed_at) || !Array.isArray(pack.profiles) ||
      new Set(pack.profiles.map(row => row?.id)).size !== pack.profiles.length ||
      pack.profiles.some(row => !row || !text(row.id) || !/^[a-z0-9-]+$/.test(row.id) ||
        !['opinion','organisation'].includes(row.kind) || (row.party !== undefined && row.party !== null) ||
        !['name','role','organisation','mechanism','party_relationship','limits'].every(key => text(row[key])) ||
        !dated(row.observed_on) || row.observed_on > pack.reviewed_at || !economicSourcesValid(row.sources) ||
        row.sources.some(source => source.date && source.date > row.observed_on) || !validVisibility(row.visibility,row.sources))) {
    errors.push('Personunderlaget utanför partiledningarna saknas eller har ogiltiga roller, datum, identiteter eller källor. Inga relationer eller synlighetsvärden antas.');
  } else rows.push(...pack.profiles.map(row => ({...row,party:null})));

  CODES.forEach(code => {
    const matches = Array.isArray(statuses) ? statuses.filter(row => row?.party === code) : [];
    const entry = matches[0],leader = entry?.leader;
    if (matches.length !== 1 || !leader || entry.leadership?.status !== 'confirmed' || !entry.leadership.source ||
        !dated(leader.verified_at) || !dated(entry.leadership.verified_at) ||
        (leader.people !== undefined && (!Array.isArray(leader.people) || !leader.people.length))) {
      errors.push(`${code}: en entydig, daterad partiledarroll saknas i det befintliga underlaget.`);return;
    }
    const people = leader.people || [leader];
    if (new Set(people.map(person => person?.name)).size !== people.length) {
      errors.push(`${code}: namnuppgifterna om partiledningen är motstridiga.`);return;
    }
    people.forEach((person,index) => {
      const sources = [person?.source,entry.leadership.source].filter(Boolean).map(source => ({
        name:`${brand(code).name} · ledarunderlag`,url:source.url,date:source.date ?? null,
        supports:source === entry.leadership.source ? entry.leadership.text : 'Namngiven ledarroll eller daterat val till partiledare/språkrör.'
      }));
      if (!text(person?.name) || !economicSourcesValid(sources) ||
          sources.some(source => source.date && source.date > entry.leadership.verified_at)) {
        errors.push(`${code}: namn eller källa för en ledarroll kan inte styrkas.`);return;
      }
      rows.push({
        id:`leader-${code}-${index}`,name:person.name,kind:'party',party:code,
        role:code === 'MP' ? 'Språkrör' : 'Partiledare',organisation:brand(code).name,
        mechanism:'Partiledning och offentlig politisk kommunikation.',
        party_relationship:`Ledarroll för ${brand(code).name}, enligt det befintliga källgranskade underlaget.`,
        observed_on:entry.leadership.verified_at,sources,
        limits:`${entry.leadership.text} Rollen används inte för att anta hur enskilda ledamöter röstar eller vem som ensam bestämmer partiets politik.`
      });
    });
  });
  return {rows,errors};
}

function renderInfluencePeople() {
  const host = $('influence-people-cards');
  if (!host) return;
  const focus = host.contains(document.activeElement) ? captureDataFocus() : null;
  const open = new Set([...host.querySelectorAll('details[open]')].map(node => node.dataset.focusKey));
  const statusNode = $('influence-people-status');
  if (!context || !evidence) {
    const pending = !initialLoadComplete;
    statusNode.className = pending ? 'meta' : 'meta error';
    statusNode.textContent = pending
      ? 'Personunderlag läses…'
      : 'Personunderlaget saknas eller kunde inte läsas. Se sidans statusrad; inga profiler eller roller antas.';
    host.replaceChildren();
    if (focus) restoreDataFocus(focus);
    return;
  }
  statusNode.className = 'meta';
  const model = influencePeopleModel(evidence?.influence?.people,context?.party_statuses);
  const role = $('influence-person-role').value,query = searchText($('influence-person-search').value.trim());
  const rows = model.rows.filter(row => (!row.party || isPartyVisible(row.party)) &&
    (role === 'all' || row.kind === role) && (!query || searchText([row.name,row.organisation,row.role].join(' ')).includes(query)));
  const status = `${rows.length} profiler i urvalet · partiledningar: ${selectionLabel()} · alfabetiskt inom grupperna, inte rangordnat.`;
  if (statusNode.textContent !== status) statusNode.textContent = status;
  host.replaceChildren();
  model.errors.forEach(error => host.append(el('p',error,'error')));
  for (const political of [false,true]) {
    const selected = rows.filter(row => Boolean(row.party) === political).sort((a,b) => a.name.localeCompare(b.name,'sv'));
    if (!selected.length) continue;
    const group = el('div'),title = political ? 'Partiledningar · partifiltrerat' : 'Organisationer och opinionsbildning · utan antagen personlig partitillhörighet';
    group.setAttribute('role','group');group.setAttribute('aria-label',title);
    group.append(el('p',title,'eyebrow'));
    const cards = el('div',undefined,'knowledge-results');
    selected.forEach(row => {
      const card = el('article',undefined,'knowledge-result');card.dataset.influencePerson = row.id;
      card.dataset.influenceKind = row.kind;
      if (row.party) card.dataset.personParty = row.party;
      const identity = el('div',undefined,'legend');
      if (row.party) identity.append(economicParty(row.party,`person:${row.id}:party`));
      identity.append(el('span',influencePersonKinds[row.kind],'eyebrow'));
      card.append(el('h4',row.name),identity,el('p',`${row.role} · ${row.organisation}`),
        el('p',row.mechanism),el('p',row.party_relationship,'meta'),
        el('p',`Roll källgranskad ${row.observed_on} · inte ett tillträdesdatum`,'meta'));
      const details = el('details'),summary = el('summary','Källor, datum och avgränsning');
      details.dataset.focusKey = `person:${row.id}:sources`;summary.dataset.focusKey = `person:${row.id}:sources:summary`;
      details.open = open.has(details.dataset.focusKey);details.append(summary,el('p',row.limits,'meta'),curatedAge(row.observed_on));
      if (row.visibility) {
        const metric = row.visibility;
        details.append(el('p',`${metric.platform} · indexplats ${metric.rank} i ${metric.publisher}. Inte följare, väljarstöd eller ett mått på övertygade personer.`),
          el('p',`Mätperiod ${metric.from}–${metric.to} · publicerad ${metric.published_at}. ${metric.attribution}.`,'meta'));
      } else details.append(el('p','Ingen individuell publikmätning används i den här profilen. Saknat mått är inte noll påverkan.','meta'));
      economicSources(details,row.sources,`person:${row.id}`);card.append(details);cards.append(card);
    });
    group.append(cards);host.append(group);
  }
  if (!rows.length) host.append(el('p','Ingen profil matchar detta urval. Rensa sökningen eller välj en annan roll; det är inte belägg för att andra maktpersoner saknas.','empty'));
  if (focus) restoreDataFocus(focus);
}

function voterPackError(pack) {
  if(!pack)return 'Verifierat underlag saknas för denna väljargruppering. Inga värden eller typiska väljarprofiler antas.';
  const reference = pack.measure === 'support_within_group' ? 'reference' : 'income_year';
  if(!['support_within_income','support_within_group','composition_within_party'].includes(pack.measure) || pack.unit !== 'percent' ||
    !['title','period',reference,'population','denominator','question','method',...(pack.measure === 'support_within_group' ? ['summary'] : [])].every(key => typeof pack[key] === 'string' && pack[key].trim()) ||
    !evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) ||
    !Array.isArray(pack.groups) || !Array.isArray(pack.limits) || !pack.limits.every(value => typeof value === 'string') || !economicSourcesValid(pack.sources))
    return 'Väljarunderlagets mått, nämnare eller källa är ogiltigt. Ingen väljarprofil visas.';
  const ids = new Set();
  for(const group of pack.groups) {
    if(!group || !group.id || ids.has(group.id) || !group.label || !group.definition || !group.values || !group.margins ||
      !CODES.every(code => (group.values[code] === null || (finite(group.values[code]) && group.values[code] >= 0 && group.values[code] <= 100)) &&
        (group.margins[code] === null || (group.values[code] !== null && finite(group.margins[code]) && group.margins[code] >= 0 && group.margins[code] <= 100))) ||
      (pack.measure === 'support_within_group' && !CODES.every(code => group.source_status?.[code] &&
        ['estimate','margin'].every((key,index) => group.source_status[code][key] === ([group.values,group.margins][index][code] === null ? '..' : null)))))
      return 'En grupp har ogiltiga eller saknade partivärden eller felmarginaler. Procentsatser fylls inte i eller normaliseras.';
    ids.add(group.id);
  }
  return '';
}
function renderVoterEconomics() {
  const dimension = $('voter-dimension').value,income = dimension === 'income';
  const host = $('voter-economics'),pack = income ? evidence?.voters : evidence?.voter_demographics?.[dimension],error = voterPackError(pack);
  host.replaceChildren();
  if(error){$('voter-status').textContent = error;economicError(host,error);return;}
  if(!income && pack.measure !== 'support_within_group') {
    const message = 'Den valda grupperingen saknar ett verifierat mått på stöd inom gruppen. Inga omvända väljarandelar visas.';
    $('voter-status').textContent = message;economicError(host,message);return;
  }
  const codes = CODES.filter(isPartyVisible);
  setLive($('voter-status'), `${$('voter-dimension').selectedOptions[0].textContent}: ${pack.groups.length} grupper i utdraget · ${selectionLabel()}. Källans nämnare och felmarginaler behålls. Granskat ${pack.reviewed_at}.`);
  host.append(el('h3',pack.title),el('p',`${pack.period}. ${income ? 'Inkomstår: ' + pack.income_year + '.' : ''}`,'meta'));
  host.append(el('p',!income
    ? 'Partisympati inom gruppen, inte gruppens andel av ett partis väljare. Sympati är inte faktisk röstning.'
    : pack.measure === 'support_within_income'
      ? 'Läs varje grupp: andel med en viss partisympati inom inkomstgruppen, inte inkomstfördelningen bland ett partis väljare. Sympati är inte faktisk röstning; inkomst är inte förmögenhet.'
      : 'Läs kolumnvis: inkomstgruppernas andelar inom respektive partis väljargrupp. Detta är inte partiets stöd bland alla personer i inkomstgruppen.','notice'));
  if(pack.groups.some(group => codes.some(code => finite(group.values[code])))) {
    const summary = el('div',undefined,'visual-summary');summary.dataset.visualSummary = dimension;
    summary.append(el('p','Skala 0–100 %. ± och tvärstreck visar publicerad felmarginal i procentenheter (pe).','meta'));
    const grid = el('div',undefined,'income-grid');
    pack.groups.forEach(group => {
      const card = el('div',undefined,'info-card income-group');card.dataset.incomeGroup = group.id;card.dataset.demographicGroup = group.id;
      card.append(el('h4',group.label));
      if(!income && codes.every(code => group.values[code] === null)) {
        card.append(el('p','.. · Inga publicerade skattningar för partivalet i denna grupp. Inte tillgängligt, för osäkert eller sekretess; inte noll stöd.','empty'));
        grid.append(card);return;
      }
      const list = el('ul',undefined,'income-values');
      codes.forEach(code => {
        const value = group.values[code],margin = group.margins[code],entry = el('li',undefined,'income-row');
        partyAttrs(entry,code);entry.dataset.value = value === null ? '' : value;entry.dataset.margin = margin === null ? '' : margin;
        const label = el('span');label.append(mark(code),el('span',brand(code).name,'sr-only'));
        const amount = el('span',value === null ? '— · saknas' : `${fmt(value,1)} %`,'income-value');
        if(value !== null)amount.append(el('small',margin === null ? 'Felmarginal saknas' : `± ${fmt(margin,1)} pe`,'income-uncertainty'));
        entry.append(label,value === null ? el('span','Ingen skattning','meta') : comparisonBar(value,0,100,code,margin,{mode:'dot'}),amount);
        list.append(entry);
      });
      card.append(list);grid.append(card);
    });
    summary.append(grid,el('p',`Visar ${selectionLabel()} inom ${pack.groups.length} grupper i utdraget. Partivalet döljer andra partiers värden; inga procenttal, nämnare eller felmarginaler räknas om.`,'selection-scope'),
      el('p',`${income ? 'Gruppnamnen avser inkomstpercentiler, inte krongränser. ' : 'Grupperna definieras enligt källan, inte utifrån partiernas identitet. '}${pack.measure !== 'composition_within_party' ? 'Andra partier ingår också i SCB:s nämnare. Se källans urvals- och skattningsmetod.' : 'Andelarna avser respektive partis väljargrupp.'} Felmarginalernas streck stannar vid skalans 0 och 100; de publicerade ±-värdena behålls.`,'meta'));
    host.append(summary);
  } else host.append(el('p','Numeriska jämförelser saknas för partivalet i detta underlag. Inga staplar eller typiska väljarprofiler antas.','empty'));
  const headers = [income ? 'Inkomstgrupp' : $('voter-dimension').selectedOptions[0].textContent,...codes.map(code => economicParty(code,`voters:party:${code}`))];
  const rows = pack.groups.map(group => [group.label,...codes.map(code => {
    const value = group.values[code],margin = group.margins[code],cell = el('span',undefined,'motion-cell');
    cell.append(el('span',value === null ? '— · saknas' : `${fmt(value,1)} %`,'voter-estimate'));
    if(value !== null)cell.append(el('small',margin === null ? 'Felmarginal saknas' : `± ${fmt(margin,1)} pe`,'voter-uncertainty'));
    cell.style.setProperty('--heat',`${value === null ? 0 : value / 5}%`);return cell;
  })]);
  if(rows.length) {
    host.append(el('p','± visar publicerad felmarginal i procentenheter (pe). Små skillnader behöver inte vara statistiskt säkerställda.','meta'),
      table(`${pack.title} · procent och felmarginaler, inga omräknade väljarmedel`,headers,rows));
    host.querySelectorAll('tbody tr').forEach(row => codes.forEach((code,index) => {row.children[index + 1].dataset.party = code;}));
  } else host.append(el('p','Ingen numerisk grupptabell har kunnat verifieras. Käll- och metoduppgifter visas utan fabricerade värden.','empty'));
  const details = el('details'),heading = el('summary','Nämnare, gruppdefinitioner, fråga och källor');
  details.dataset.focusKey = 'voters:method';heading.dataset.focusKey = 'voters:method:summary';
  details.append(heading);
  if(!income)details.append(el('p',pack.summary,'notice'));
  details.append(curatedAge(pack.reviewed_at),el('p',pack.population),
    el('p',income ? `Inkomstår: ${pack.income_year}.` : pack.reference),
    el('p',`Nämnare: ${pack.denominator}`),el('p',`Fråga / mätning: ${pack.question}`),el('p',pack.method,'meta'),
    el('p','Gruppstatistik beskriver inte en enskild väljare och visar inte att inkomst, utbildning eller arbete orsakar ett visst partival. Tabeller med olika gruppindelningar kan inte korsas till personprofiler; de saknar gemensamma individobservationer här. Inget väljarmedel eller samband mellan utbildning och lön räknas fram.','meta'));
  const definitions = el('ul');
  pack.groups.forEach(group => definitions.append(el('li',`${group.label}: ${group.definition}`)));
  details.append(definitions);
  const limits = el('ul');pack.limits.forEach(value => limits.append(el('li',value)));
  details.append(el('h4','Begränsningar och osäkerhet'),limits);
  economicSources(details,pack.sources,'voters:economics');host.append(details);
}
function renderPartyEconomy() {
  const focus = document.activeElement?.closest('#economy,#voters') ? captureDataFocus() : null;
  const open = new Set([...document.querySelectorAll('#economy details[open],#voters details[open]')].map(node => node.dataset.focusKey));
  const scrolls = new Map([...document.querySelectorAll('#economy .table-scroll,#voters .table-scroll')].map(node => [node.dataset.focusKey,node.scrollLeft]));
  renderPartyWealth();renderPartyPay();renderLeaderFinances();renderInfluence();renderInfluencePeople();renderVoterEconomics();
  document.querySelectorAll('#economy details,#voters details').forEach(node => {if(node.dataset.focusKey)node.open = open.has(node.dataset.focusKey);});
  document.querySelectorAll('#economy .table-scroll,#voters .table-scroll').forEach(node => {node.scrollLeft = scrolls.get(node.dataset.focusKey) || 0;});
  document.querySelectorAll('#economy [data-party],#voters [data-party]').forEach(node => {
    const selected = selectedPartyCodes(partyScopeOf(node)).includes(node.dataset.party);node.classList.toggle('selected',selected);
    if(node.tagName === 'BUTTON')node.setAttribute('aria-pressed',String(selected));
  });
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
  if(focus)restoreDataFocus(focus);
}

const historyDomains = {economy:'Ekonomi & arbete',climate:'Klimat & miljö',health:'Vård & omsorg',education:'Skola & utbildning',democracy:'Demokrati & ansvar',international:'Internationellt samarbete'};
const historyLevels = {national:'Riksnivå',regional:'Regionnivå',local:'Kommun / lokal tillämpning',international:'Internationell nivå'};
const historyKinds = {decision:'Dokumenterat beslut',evaluation:'Utvärdering / avgränsad effekt',review:'Granskning',recognition:'Dokumenterat erkännande'};
let historyRecordKind = 'all';

function historyPackError(pack) {
  if(!pack)return 'Historiskt underlag saknas i denna hämtning. Inga prestationer eller personbetyg antas.';
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const year = value => Number.isInteger(value) && value >= 1800 && value <= Number(pack.reviewed_at.slice(0,4));
  const sources = value => economicSourcesValid(value) && value.every(source => !source.date || source.date <= pack.reviewed_at);
  if(!evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) ||
    !text(pack.scope) || !text(pack.method) || !Array.isArray(pack.limits) || !pack.limits.length || !pack.limits.every(text) ||
    !Array.isArray(pack.profiles) || pack.profiles.length !== CODES.length ||
    !CODES.every(code => pack.profiles.filter(row => row?.party === code).length === 1) ||
    !Array.isArray(pack.records) || !Array.isArray(pack.indicators) || !Array.isArray(pack.case_refs))
    return 'Historikens datum, metod eller åttapartitäckning är ogiltig. Historiska slutsatser visas inte.';
  for(const profile of pack.profiles) {
    if(!text(profile.origin) || !text(profile.coverage) || !Array.isArray(profile.leaders) || !profile.leaders.length ||
      !sources(profile.sources) || !Array.isArray(profile.milestones) || profile.milestones.some(row => !row || !text(row.period) || !text(row.text)))
      return 'En partihistorik saknar ursprung, ledarskap, avgränsning eller källor.';
    const names = new Set();
    for(const leader of profile.leaders) {
      if(!leader || !text(leader.name) || names.has(leader.name) || (leader.from !== null && !year(leader.from)) ||
        (leader.to !== null && (!year(leader.to) || (leader.from !== null && leader.to < leader.from))) || !text(leader.note))
        return 'En ledarperiod har ogiltigt namn, årtal eller roll. Ingen automatisk ledarhistorik skapas.';
      names.add(leader.name);
    }
  }
  const ids = new Set();
  for(const row of pack.records) {
    if(!row || !text(row.id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.id) || ids.has(row.id) ||
      !['title','period','place','action','positive','negative','attribution','limits'].every(key => text(row[key])) ||
      !year(row.year) || !Object.hasOwn(historyDomains,row.domain) || !Object.hasOwn(historyKinds,row.kind) ||
      !Array.isArray(row.levels) || !row.levels.length || !row.levels.every(level => Object.hasOwn(historyLevels,level)) ||
      !Array.isArray(row.actors) || !row.actors.length || row.actors.some(actor => !actor || !CODES.includes(actor.party) || !text(actor.role) || !Array.isArray(actor.people) || !actor.people.every(text)) ||
      !sources(row.sources))
      return 'En historisk post saknar giltig identitet, ansvarsfördelning, följder eller källor.';
    ids.add(row.id);
  }
  const metricIds = new Set();
  for(const metric of pack.indicators) {
    if(!metric || !text(metric.id) || metricIds.has(metric.id) || !Object.hasOwn(historyDomains,metric.domain) ||
      !['title','unit','period','scope','interpretation','limits'].every(key => text(metric[key])) ||
      !Number.isInteger(metric.digits) || metric.digits < 0 || metric.digits > 2 || !sources(metric.sources) ||
      !Array.isArray(metric.observations) || !metric.observations.length ||
      metric.observations.some(point => !point || !text(point.label) || (point.value !== null && !finite(point.value)) || !text(point.status)))
      return 'En samhällsindikator har ogiltigt mått, värde, period eller källunderlag.';
    metricIds.add(metric.id);
  }
  if(pack.case_refs.some(ref => !ref || !text(ref.id) || !Array.isArray(ref.people) || !ref.people.every(text) || !Object.hasOwn(historyDomains,ref.domain)) ||
    new Set(pack.case_refs.map(ref => ref.id)).size !== pack.case_refs.length)
    return 'En koppling till ansvarsregistret är ogiltig.';
  const survey = pack.perception;
  if(!survey || !['title','period','question','population','method','limits','perspective'].every(key => text(survey[key])) ||
    !Number.isInteger(survey.sample) || survey.sample <= 0 || !sources(survey.sources) || !sources(survey.perspective_sources) ||
    !Array.isArray(survey.people) || survey.people.some(row => !row || !CODES.includes(row.party) || !text(row.name) ||
      ![row.high,row.low].every(value => finite(value) && value >= 0 && value <= 100) || row.high + row.low > 100))
    return 'Förtroendemätningen saknar giltig fråga, population, värden eller källor.';
  return '';
}
function historyActorMatches(actors) {
  const leader = $('history-leader').value;
  return actors.some(actor => isPartyVisible(actor.party) &&
    (leader === 'all' || actor.people.some(name => `${actor.party}:${name}` === leader)));
}
function historyRecordMatches(row) {
  return historyActorMatches(row.actors) && ($('history-domain').value === 'all' || row.domain === $('history-domain').value) &&
    ($('history-level').value === 'all' || row.levels.includes($('history-level').value));
}
function historyDetails(key,title,cls = 'info-card history-card') {
  const details = el('details',undefined,cls),summary = el('summary',title);
  details.dataset.focusKey = `history:${key}`;summary.dataset.focusKey = `history:${key}:summary`;
  details.append(summary);return details;
}
function historyFacts(host,rows) {
  const facts = el('dl');
  rows.forEach(([label,value]) => {
    const dd = el('dd',typeof value === 'string' ? value : undefined);
    if(typeof value !== 'string')dd.append(value);
    facts.append(el('dt',label),dd);
  });
  host.append(facts);
}
const leaderEducationLabels = {degree:'Examen enligt källan',completed_training:'Avslutad utbildning enligt källan',studies:'Studier · examen inte belagd här',explicitly_incomplete:'Inte avslutad enligt källan'};
const leaderCareerLabels = {professional:'Yrkesroll',political:'Politiskt uppdrag',other_assignment:'Annat uppdrag'};
function leaderBackgroundError(background) {
  if(!background)return 'Utbildning och arbetsliv har inte källgranskats för denna person i underlaget. Det betyder inte att personen saknar utbildning eller erfarenhet.';
  const text = value => typeof value === 'string' && value.trim().length > 0;
  if(!evidenceDayValid(background.reviewed_at) || background.reviewed_at > new Date().toISOString().slice(0,10) || !text(background.limits) ||
    !['education','career'].every(key => Array.isArray(background[key]) && background[key].every(row =>
      row && text(row.period) && text(row.text) &&
      Object.hasOwn(key === 'education' ? leaderEducationLabels : leaderCareerLabels,key === 'education' ? row.status : row.kind) &&
      economicSourcesValid(row.sources) && row.sources.every(source => !source.date || source.date <= background.reviewed_at))))
    return 'Utbildnings- och arbetslivsunderlaget är ofullständigt eller ogiltigt. Uppgifterna visas inte; ledarperioden påverkas inte.';
  return '';
}
function renderLeaderBackground(host,person,key) {
  const details = historyDetails(`background:${key}`,`${person.name} · utbildning & arbetsliv`,'leader-background');
  details.dataset.leaderBackground = person.name;
  host.append(details);
  const background = person.background,error = leaderBackgroundError(background);
  if(error) {
    details.append(el('p',error,background ? 'error' : 'empty'));return;
  }
  details.append(el('p',`Källkontrollerat ${background.reviewed_at} · urval ur offentliga CV:n och profiler. Riksdagens biografier bygger på ledamöternas egna uppgifter. Inte oberoende examens- eller anställningskontroll och inte ett meritbetyg.`,'meta'));
  const grid = el('div',undefined,'leader-background-grid');
  for(const [field,title] of [['education','Utbildning'],['career','Arbetsliv & uppdrag']]) {
    const column = el('div'),list = el('ul',undefined,'statement-list');
    column.append(el('h5',title));
    background[field].forEach((row,index) => {
      const item = el('li');
      item.append(el('span',field === 'education' ? leaderEducationLabels[row.status] : leaderCareerLabels[row.kind],'evidence-badge'),
        el('p',row.period,'meta'),el('p',row.text));
      economicSources(item,row.sources,`leader:${key}:${field}:${index}`);
      list.append(item);
    });
    if(background[field].length)column.append(list);
    else column.append(el('p',field === 'education' ? 'Utbildningsuppgifter saknas i det granskade urvalet. Ingen utbildningsnivå antas.' : 'Yrkesroller och uppdrag saknas i det granskade urvalet. Det betyder inte att arbetslivserfarenhet saknas.','empty'));
    grid.append(column);
  }
  details.append(grid,el('p',background.limits,'meta'));
}
// Neutral rule: each person's Wikidata P18 image (most recent dated when several), Commons thumbnail stored locally.
// y = vertical focus for the round crop. Full attribution: #image-sources in index.html.
const LEADER_PORTRAITS = {
  'Nooshi Dadgostar':['leader-dadgostar-2018.jpg',330,392,'Vänsterpartiets bildbank, 2018 · CC0',20],
  'Magdalena Andersson':['leader-andersson-2021.jpg',330,432,'U.S. Department of State, 2021 · allmän egendom',22],
  'Amanda Lind':['leader-lind-2023.jpg',330,349,'Josefine Hellroth Larsson (WMSE), 2023 · CC BY-SA 4.0',30],
  'Daniel Helldén':['leader-hellden-2026.jpg',320,426,'Bene Riobó, 2026 · CC BY-SA 4.0, beskuren',55],
  'Elisabeth Thand Ringqvist':['leader-thand-ringqvist-2024.jpg',330,369,'DonLovis, 2024 · CC0',25],
  'Simona Mohamsson':['leader-mohamsson-2025.jpg',330,518,'Lowe Lilliehorn, 2025 · CC BY 4.0, konverterad till JPEG',5],
  'Ebba Busch':['leader-busch-2022.jpg',330,495,'Stina Virkamäki / Statsrådets kansli (Finland), 2022 · CC BY 2.0',12],
  'Ulf Kristersson':['leader-kristersson-2023.jpg',330,436,'Christophe Licoppe / Europeiska kommissionen, 2023 · CC BY 4.0',28],
  'Jimmie Åkesson':['leader-akesson-2022.jpg',330,509,'politik.in2pic.com, 2022 · CC BY-SA 3.0',30]
};
function leaderPortrait(name) {
  const row = LEADER_PORTRAITS[name];if(!row)return null;
  const image = el('img',undefined,'leader-portrait');
  image.src = 'assets/photos/' + row[0];image.width = row[1];image.height = row[2];image.alt = '';
  image.loading = 'lazy';image.decoding = 'async';image.style.objectPosition = `50% ${row[4]}%`;
  image.addEventListener('error',() => image.remove(),{once:true});
  return image;
}
function currentLeaderNames(code) {
  const leadership = context?.party_statuses?.find(row => row.party === code)?.leader;
  return (Array.isArray(leadership?.people) ? leadership.people : leadership?.name ? [leadership] : []).map(person=>person.name);
}
function orderedHistoryLeaders(profile) {
  const current = currentLeaderNames(profile.party);
  return [...profile.leaders].sort((a,b)=>{
    const ac = current.indexOf(a.name),bc = current.indexOf(b.name);
    return Number(bc>=0)-Number(ac>=0) || (ac>=0 && bc>=0 ? ac-bc :
      (b.to ?? b.from ?? 0)-(a.to ?? a.from ?? 0) || (b.from ?? 0)-(a.from ?? 0));
  });
}
function renderCurrentLeaderBackgrounds(host,code) {
  const people = currentLeaderNames(code);
  if(!people.length || historyPackError(evidence?.history)) {
    host.append(el('p','Namngiven ledning eller personkopplat historikunderlag saknas. Ingen föregångares bakgrund används.','empty'));return;
  }
  host.append(el('p',`Ledning enligt den daterade partikontexten, kontrollerad ${context.as_of}. CV-urvalet uppdaterar inte vem som innehar uppdraget.`,'meta'));
  const profile = evidence.history.profiles.find(row => row.party === code);
  people.forEach(name => renderLeaderBackground(host,profile.leaders.find(row => row.name === name) || {name},`policy:${code}:${name}`));
}
let wp3LanesOpen = null;
matchMedia('(min-width: 641px)').addEventListener('change',() => { if(evidence?.history && !historyPackError(evidence.history) && $('history-profiles').childElementCount)renderHistoryLanes(evidence.history); }); // moves the chart between its wide and narrow hosts; the user's toggle wins
function renderHistoryLanes(pack) { // H1: who led and who governed, one shared year axis; selection is the leader filter
  /* Narrow screens: after the profiles, so the first party stays in the first viewport (history check); wide: above them. */
  const wide = matchMedia('(min-width: 641px)').matches,from = 1991,to = 2026,selected = $('history-leader').value;
  $('history-lanes').replaceChildren();$('history-profiles').querySelector(':scope > .wp3-lanes-box')?.remove();
  const host = wide ? $('history-lanes') : $('history-profiles');
  const lanes = [],meta = [],textOnly = [];
  parties().filter(isPartyVisible).filter(code => CODES.includes(code)).forEach(code => {
    const profile = pack.profiles.find(row => row.party === code);if(!profile)return;
    const people = profile.leaders.filter(person => person.to === null || person.to >= from);
    people.filter(person => !finite(person.from)).forEach(person => textOnly.push(`${code} · ${person.name} (startår ej verifierat–${person.to ?? '…'})`));
    const sub = [];
    people.filter(person => finite(person.from)).sort((a,b) => a.from - b.from).forEach(person => {
      const lane = sub.find(list => { const last = list[list.length - 1];return last.to !== null && (last.to < person.from || (last.to === person.from && last.from < person.from)); });
      if(lane)lane.push(person);else sub.push([person]);
    });
    const spans = sub.flatMap((list,index) => list.map(person => ({person,index})));
    lanes.push({key:code,code,label:brand(code).name,spans:spans.map(({person}) => ({from:person.from,to:person.to,label:person.name.split(' ').slice(-1)[0],fallbackLabel:person.name}))});
    meta.push(spans.map(({person,index}) => ({value:`${code}:${person.name}`,name:person.name,index,count:sub.length})));
  });
  const governments = (policyPack().governments || []).filter(g => g && laneYear(g.from)[0] !== null);
  if(governments.length) {
    lanes.push({key:'government',label:'Regering',spans:governments.map(g => {
      const label = `${String(g.name).split(/[;,]/)[0]} · ${(g.parties || []).join('+')}`;
      return {from:g.from,to:g.to,label,fallbackLabel:label};
    })});
    meta.push(null);
  }
  if(!lanes.length)return;
  const chart = timeLanes(lanes,{from,to,key:'history:lanes'});
  chart.classList.add('wp3-lanes');
  const rows = [...chart.querySelectorAll('.time-lane')];
  rows.forEach((row,index) => {
    const spans = [...row.querySelectorAll('.time-span')];
    if(meta[index] === null) {
      row.classList.add('wp3-gov-lane');
      spans.forEach((span,i) => { const parties = governments[i]?.parties || [];fxMark(span,parties[0]);span.dataset.governmentParties = parties.join(' '); });
      return;
    }
    spans.forEach((span,i) => {
      const person = meta[index][i];if(!person)return;
      if(person.count > 1) { // concurrent leaders (MP språkrör) share one lane, stacked
        row.style.setProperty('--subs',person.count);
        span.classList.add('is-stacked');span.style.setProperty('--sub',person.index);span.style.setProperty('--subs',person.count);
      }
      span.dataset.historyLane = person.value;span.classList.toggle('is-selected',selected === person.value);
      span.dataset.focusKey = `history:lane:${person.value}`;
      span.setAttribute('role','button');span.tabIndex = 0;
      span.setAttribute('aria-label',`${person.name} · ${span.querySelector('.sr-only').textContent.replace(/^ · /,'')}`);
      span.setAttribute('aria-pressed',String(selected === person.value));
      span.addEventListener('click',() => {
        const filter = $('history-leader');
        filter.value = filter.value === person.value || ![...filter.options].some(option => option.value === person.value) ? 'all' : person.value;
        renderPartyHistory();
      });
      span.addEventListener('keydown',event => {
        if(event.key !== 'Enter' && event.key !== ' ')return;
        event.preventDefault();if(!event.repeat)span.click();
      });
    });
  });
  const wrap = el('details',undefined,'wp3-lanes-box'),summary = el('summary',`Tidslinje · ledare och regeringar ${from}–${to} · ${selectionLabel()}`);
  summary.dataset.focusKey = 'history:lanes:summary';
  const initial = wp3LanesOpen ?? true;wrap.open = initial; // PLAN §8: timelines stay visible; narrow screens already place it after the profiles
  wrap.addEventListener('toggle',() => { if(wrap.open !== initial)wp3LanesOpen = wrap.open; }); // only a user toggle is remembered
  wrap.append(summary);host.append(wrap);
  wrap.append(chart,el('p',`${textOnly.length ? `Utan verifierat startår (ritas inte): ${textOnly.join(' · ')}. ` : ''}Streckad kant = årsprecision · delad rad = samtidiga språkrör · regeringar före 2006 saknas (tomt ≠ opposition), avtal saknar datum · klick, Enter eller blanksteg på en ledarperiod = samma filter som ”Ledare i historiken”.`,'meta wp3-lanes-note'));
}
function renderHistoryProfiles(pack) {
  const host = $('history-profiles'),grid = el('div',undefined,'research-coverage-grid');
  host.replaceChildren();
  parties().filter(isPartyVisible).filter(code => CODES.includes(code)).map(code => pack.profiles.find(profile => profile.party === code)).forEach(profile => {
    const card = historyDetails(`profile:${profile.party}`,undefined),summary = card.querySelector('summary');
    card.dataset.historyParty = profile.party;
    const current = currentLeaderNames(profile.party),open = profile.leaders.filter(person => person.to === null).map(person => person.name);
    const latest = el('span',undefined,'meta history-leadership'),pictured = open.filter(name => current.includes(name) && LEADER_PORTRAITS[name]);
    latest.append(el('span','Senast i källorna: ','history-leadership-label'));
    if(!open.length)latest.append(el('span','inte verifierat','leader-chip'));
    open.forEach((name,index) => {
      if(index)latest.append(el('span',' / ','sr-only'));
      const chip = el('span',undefined,'leader-chip'),portrait = pictured.includes(name) && leaderPortrait(name);
      if(portrait)chip.append(portrait);
      chip.append(el('span',name,'leader-name'));latest.append(chip);
    });
    latest.style.setProperty('--party-line',brand(profile.party).line);
    summary.append(mark(profile.party),el('strong',brand(profile.party).name),latest);
    card.append(el('p',profile.origin),el('p',profile.coverage,'meta'));
    if(pictured.length) {
      const credit = el('p',`Porträtt: ${pictured.map(name => `${name}: ${LEADER_PORTRAITS[name][3]}`).join('; ')} · `,'meta leader-portrait-credit'),link = el('a','Bildkällor');
      link.href = '#image-sources';credit.append(link);card.append(credit);
    }
    card.append(el('h4','Ledning först · därefter tidigare ledare'));
    const list = el('ol',undefined,'timeline history-leaders');
    const selected = $('history-leader').value;
    orderedHistoryLeaders(profile).forEach(person => {
      const item = el('li');item.classList.toggle('history-person-selected',selected === `${profile.party}:${person.name}`);
      item.dataset.historyLeader = person.name;
      item.append(el('strong',person.name),el('p',`${person.from ?? 'Startår ej verifierat'}–${person.to ?? 'öppen källperiod'} · ${person.note}`,'meta'));
      if(current.includes(person.name))item.append(el('span',`Ledning enligt partikontext · ${context.as_of}`,'evidence-badge'));
      renderLeaderBackground(item,person,`history:${profile.party}:${person.name}`);
      list.append(item);
    });
    card.append(list,el('h4','Historiska hållpunkter'));
    const milestones = el('ul',undefined,'statement-list');
    profile.milestones.forEach(row => milestones.append(el('li',`${row.period} · ${row.text}`)));
    card.append(milestones,el('h4','Källor till historik och ledarperioder'));
    economicSources(card,profile.sources,`history:profile:${profile.party}`);
    grid.append(card);
  });
  host.append(grid);
}
function renderHistoryRecords(pack) {
  const host = $('history-records'),candidates = pack.records.filter(historyRecordMatches).sort((a,b) => b.year - a.year || a.id.localeCompare(b.id)),
    rows = candidates.filter(row => historyRecordKind === 'all' || row.kind === historyRecordKind);
  host.replaceChildren();
  const overview = el('div',undefined,'history-record-overview'),kinds = el('dl',undefined,'history-record-kinds');
  overview.append(el('p',`Visar ${rows.length} av ${candidates.length} poster i urvalet · senaste först. Antalen visar typ av underlag, inte politiska betyg.`,'meta'));
  for(const [kind,label] of Object.entries(historyKinds)) {
    const item = el('div'),count = el('dd',String(candidates.filter(row => row.kind === kind).length));
    item.dataset.historyKind = kind;
    item.append(el('dt',label),count);kinds.append(item);
  }
  const typeFilter = el('label','Typ av underlag','history-record-type-filter'),select = el('select');
  typeFilter.htmlFor = 'history-record-kind';
  select.id = 'history-record-kind';
  select.setAttribute('aria-controls','history-records');
  select.title = 'Dubbelklick, Backsteg/Delete eller långtryck återställer till alla typer';
  select.dataset.focusKey = 'history:records:kind';
  select.append(new Option('Alla typer','all'),...Object.entries(historyKinds).map(([kind,label]) => new Option(label,kind)));
  select.value = historyRecordKind;
  select.addEventListener('change',() => { historyRecordKind = select.value;renderPartyHistory(); });
  resettable(select,null,() => { historyRecordKind = 'all';renderPartyHistory(); });
  typeFilter.append(select);
  overview.append(kinds,typeFilter);host.append(overview);
  let previousYear = null;
  rows.forEach(row => {
    const card = historyDetails(`record:${row.id}`,undefined),summary = card.querySelector('summary');
    if(previousYear !== null && row.year !== previousYear)card.classList.add('history-record-year-break');
    previousYear = row.year;
    card.id = `historik-${row.id}`;card.dataset.historyRecord = row.id;
    const parties = [...new Set(row.actors.map(actor => actor.party))],head = el('span',undefined,'history-record-head'),strip = el('span',undefined,'history-record-parties');
    strip.append(...parties.map(code => mark(code,false)),el('span',`Partier med redovisat ansvar: ${parties.map(code => brand(code).name).join(', ')}.`,'sr-only'));
    const category = el('span',undefined,'history-record-category');
    category.append(el('span',historyKinds[row.kind],'evidence-badge'),el('span',historyDomains[row.domain]));
    head.append(category,el('strong',row.title),
      el('span',`${row.period} · ${row.place} · ${row.levels.map(level => historyLevels[level]).join(' / ')}`,'meta'),strip);
    const cue = el('span',undefined,'history-record-cue');
    cue.setAttribute('aria-hidden','true');
    cue.append(el('span','Läs underlaget','history-record-open'),el('span','Stäng posten','history-record-close'));
    summary.append(el('span',String(row.year),'history-record-year'),head,cue);
    const body = el('div',undefined,'history-record-body'),reading = el('div',undefined,'history-record-reading'),
      responsibility = el('div',undefined,'history-record-responsibility'),sources = el('div',undefined,'history-record-sources');
    const action = el('div',undefined,'history-record-action');
    action.append(el('h4','Vad gjordes?'),el('p',row.action));
    reading.append(action);
    const actors = el('ul',undefined,'history-actors');
    row.actors.forEach(actor => {
      const item = el('li'),who = el('span',undefined,'history-actor-who');
      who.append(el('strong',brand(actor.party).name),el('span',` · ${actor.people.join(', ') || 'partiet som helhet'}`));
      item.dataset.historyActor = actor.party;
      item.append(mark(actor.party,false),who,el('span',actor.role,'history-actor-role'));
      actors.append(item);
    });
    responsibility.append(el('h4','Vem hade vilket ansvar?'),actors);
    const tones = el('div',undefined,'wp3-record-tones');
    tones.append(quoteBox({tone:'positive',toneText:'Vinster · uppmätta, bedömda eller avsedda enligt texten',text:row.positive,verbatim:false,key:`history:record:${row.id}:positive`}),
      quoteBox({tone:'negative',toneText:'Kostnader, kritik och målkonflikter',text:row.negative,verbatim:false,key:`history:record:${row.id}:negative`}));
    reading.append(tones);
    const reasoning = el('div',undefined,'history-record-reasoning');
    reasoning.append(toneLabel('context','Så långt räcker underlaget'));
    historyFacts(reasoning,[
      ['Hur stark är kopplingen mellan beslut och utfall?',row.attribution],
      ['Vad är inte belagt?',row.limits]
    ]);
    reading.append(reasoning);
    sources.append(el('h4','Källor till posten'));
    economicSources(sources,row.sources,`history:record:${row.id}`);
    body.append(reading,responsibility,sources);card.append(body);host.append(card);
  });
  if(!rows.length)host.append(el('p',`Inga granskade besluts- eller resultatposter matchar filtren. Ledarlistan är bredare än effekturvalet; tomt betyder inte att personen saknade betydelse. ${historyRecordKind !== 'all' ? 'Välj Alla typer eller återställ historikfiltren för att bredda urvalet.' : 'Återställ historikfiltren för att bredda urvalet.'}`,'empty'));
  host.append(el('h4','Skandaler, granskning och ansvar · samma rättsliga underlag'));
  const error = integrityPackError(evidence?.integrity);
  let count = 0;
  if(error)host.append(el('p',error,'error'));
  else {
    const list = el('ul',undefined,'statement-list');
    const missing = pack.case_refs.filter(ref => !evidence.integrity.cases.some(item => item.id === ref.id));
    if(missing.length)host.append(el('p',`${missing.length} referenser till ansvarsärenden kan inte hittas i det aktuella registret. De visas inte som verifierade ärenden.`,'error'));
    pack.case_refs.forEach(ref => {
      const item = evidence.integrity.cases.find(row => row.id === ref.id);
      if(!item)return;
      if(!historyActorMatches(item.parties.map(party => ({party,people:ref.people}))) ||
        ($('history-domain').value !== 'all' && $('history-domain').value !== ref.domain) ||
        ($('history-level').value !== 'all' && $('history-level').value !== item.level))return;
      const li = el('li'),link = el('a',item.title,'history-link');
      link.href = `#ansvarsarende-${item.id}`;link.dataset.focusKey = `history:case:${item.id}`;
      link.addEventListener('click',event => {
        if(event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
        $('integrity-search').value = item.title;
        ['level','category','legal'].forEach(key => { $('integrity-' + key).value = 'all'; });
        renderIntegrity();
      });
      li.append(link,el('p',`${item.parties.join(' / ')} · ${item.place} · ${item.period}. ${integrityLegal[item.legal_status]} (källa ${item.status_date}). Länken avgränsar ansvarsregistret till ärendet; partivalen behålls.`,'meta'));
      list.append(li);count++;
    });
    host.append(list);
    if(!count)host.append(el('p','Inget länkat ansvarsärende i detta urval. Det betyder inte ett rent register; ingen skuld eller ansvarsfrihet antas.','empty'));
  }
  return {records:rows.length,cases:count};
}
function renderHistoryIndicators(pack) {
  const host = $('history-indicators'),grid = el('div',undefined,'income-grid');
  host.replaceChildren(el('p','Samhällsutfall är inte en partiledares betyg. Denna gemensamma jämförelse påverkas inte av parti-, person- eller nivåfiltret. Sakområdesfiltret väljer mått. Varje diagram har egen enhet och skala från noll.','notice'));
  const metrics = pack.indicators.filter(metric => $('history-domain').value === 'all' || metric.domain === $('history-domain').value);
  metrics.forEach(metric => {
    const card = el('div',undefined,'info-card history-metric');card.dataset.historyMetric = metric.id;
    card.append(el('h4',metric.title),el('p',`${metric.period} · ${metric.scope}`,'meta'));
    const known = metric.observations.filter(point => point.value !== null),min = Math.min(0,...known.map(point => point.value)),max = Math.max(0,...known.map(point => point.value));
    const list = el('ul',undefined,'history-metric-values');
    metric.observations.forEach(point => {
      const row = el('li',undefined,'history-metric-row');
      const value = el('span',point.value === null ? 'Ej verifierat' : `${fmt(point.value,metric.digits)} ${metric.unit}`,'comparison-value');
      row.append(el('span',point.label),value,point.value === null ? el('span','Ingen observation','meta') : comparisonBar(point.value,min,max === min ? min + 1 : max));
      row.append(el('small',point.status,'meta'));list.append(row);
    });
    card.append(list,el('p',metric.interpretation));
    const method = historyDetails(`metric:${metric.id}:method`,'Definition, avgränsning och källa','history-card');
    method.append(el('p',metric.limits,'meta'));
    economicSources(method,metric.sources,`history:metric:${metric.id}`);
    card.append(method);grid.append(card);
  });
  if(metrics.length)host.append(grid);
  else host.append(el('p','Ingen numerisk samhällsindikator för detta sakområde i urvalet. Inga nollor eller ledareffekter konstrueras.','empty'));
}
function renderHistoryPerception(pack) {
  const host = $('history-perception'),survey = pack.perception;
  host.replaceChildren(el('p',`${survey.title} · ${survey.period} · ${survey.sample} svarande i hela undersökningen, inte ett gruppurval för ${selectionLabel()}. Historisk mätning, inte dagens läge.`,'meta'),
    el('p','Förtroende mäter en uppfattning, inte kompetens, ärlighet eller motiv. Den namngivna personen behåller sitt mätvärde: en efterträdare ärver det inte. Parti- och personval avgränsar; sakområde och nivå ändrar inte mätningen.','notice'));
  const people = survey.people.filter(person => historyActorMatches([{party:person.party,people:[person.name]}])).sort((a,b) => b.high - a.high || a.low - b.low);
  const top = Math.ceil(Math.max(10,...survey.people.flatMap(person => [person.high,person.low])) / 10) * 10;
  const list = el('ol',undefined,'wp3-trust');
  if(people.length) {
    const head = el('li',undefined,'wp3-trust-head');head.setAttribute('aria-hidden','true');
    head.append(el('span','← Litet förtroende','wp3-trust-low-label'),el('span'),el('span','Stort förtroende →','wp3-trust-high-label'));
    list.append(head);
  }
  people.forEach(person => {
    const row = el('li',undefined,'wp3-trust-row');row.dataset.historyPerson = person.name;partyAttrs(row,person.party);
    const name = el('span',undefined,'wp3-trust-name');name.append(mark(person.party),el('strong',person.name),el('span',` ${person.party}`,'meta'));
    const high = comparisonBar(person.high,0,top,person.party),low = comparisonBar(person.low,0,top);
    high.classList.add('wp3-trust-high');low.classList.add('wp3-trust-low');
    row.append(name,high,low,el('span',`${fmt(person.high,0)} %`,'wp3-trust-high-value'),el('span',`${fmt(person.low,0)} %`,'wp3-trust-low-value'),
      el('span',`${person.name}: stort förtroende ${fmt(person.high,0)} %, litet förtroende ${fmt(person.low,0)} %. Övriga svar visas inte.`,'sr-only'));
    list.append(row);
  });
  if(people.length)host.append(el('p',`Divergerande staplar på gemensam skala 0–${top} %: stort förtroende åt höger i partifärg, litet förtroende åt vänster i grått. Resten (varken eller, vet ej) visas inte och räknas inte in.`,'meta'),list);
  if(!people.length)host.append(el('p','Den valda ledaren ingår inte i denna historiska förtroendemätning. Ingen annan persons siffror används som ersättning.','empty'));
  const method = historyDetails('perception:method','Fråga, urval, osäkerhet och källa','history-card');
  method.append(el('p',`Fråga: ${survey.question}`),el('p',survey.population),el('p',survey.method),el('p',survey.limits,'meta'));
  economicSources(method,survey.sources,'history:perception');
  host.append(method,el('h4','Psykologiskt och samhälleligt perspektiv'),
    quoteBox({tone:'context',text:survey.perspective,verbatim:false,who:'Forskningsperspektiv · redaktionell sammanfattning, inte citat',key:'history:perspective'}));
  economicSources(host,survey.perspective_sources,'history:perspective');
}
function renderPartyHistory() {
  const pack = evidence?.history,error = historyPackError(pack),host = $('history');
  if(!host)return;
  const focus = document.activeElement?.closest('#history') ? captureDataFocus() : null;
  const open = new Set([...host.querySelectorAll('details[open][data-focus-key]')].map(node => node.dataset.focusKey));
  const nav = $('history-party-selection');nav.replaceChildren();
  const filter = $('history-leader'),oldLeader = filter.value;
  filter.replaceChildren(new Option('Alla redovisade ledare','all'));
  if(error) {
    $('history-status').textContent = error;$('history-status').className = 'error';
    $('history-filter-summary').textContent = 'Avgränsa ledare, sakområde och nivå';
    ['profiles','lanes','records','indicators','perception','method-body'].forEach(id => $('history-' + id).replaceChildren());
    if(typeof renderSectionInsights === 'function')renderSectionInsights();
    if(focus)restoreDataFocus(focus);return;
  }
  const all = el('button','Alla partier');all.type = 'button';all.setAttribute('aria-pressed',String(!selectedPartyCodes().length));
  all.dataset.focusKey = 'history:party:all';all.addEventListener('click',() => selectParty(null,'history'));nav.append(all);
  parties().filter(code => CODES.includes(code)).forEach(code => {
    const button = partyButton(code);button.dataset.focusKey = `history:party:${code}`;nav.append(button);
  });
  const currentGroup = el('optgroup'),formerGroup = el('optgroup');
  currentGroup.label = 'Ledning enligt daterad partikontext';formerGroup.label = 'Tidigare ledare · senaste först inom varje parti';
  pack.profiles.filter(profile => isPartyVisible(profile.party)).forEach(profile => orderedHistoryLeaders(profile).forEach(person => {
    const group = currentLeaderNames(profile.party).includes(person.name) ? currentGroup : formerGroup;
    group.append(new Option(`${profile.party} · ${person.name} (${person.from ?? '?'}–${person.to ?? '…'})`,`${profile.party}:${person.name}`));
  }));
  if(currentGroup.childElementCount)filter.append(currentGroup);
  if(formerGroup.childElementCount)filter.append(formerGroup);
  if([...filter.options].some(option => option.value === oldLeader))filter.value = oldLeader;
  renderHistoryProfiles(pack);renderHistoryLanes(pack);
  const counts = renderHistoryRecords(pack);
  renderHistoryIndicators(pack);renderHistoryPerception(pack);
  const activeFilters = ['leader','domain','level'].map(key => $('history-' + key)).filter(control => control.value !== 'all');
  $('history-filter-summary').textContent = activeFilters.length
    ? `Historikfilter · ${activeFilters.map(control => control.selectedOptions[0].textContent).join(' / ')}`
    : 'Avgränsa ledare, sakområde och nivå';
  $('history-status').className = 'meta';
  setLive($('history-status'), `${selectionLabel()} · ${counts.records} besluts-/resultatposter (${historyRecordKind === 'all' ? 'alla underlagstyper' : historyKinds[historyRecordKind]}) och ${counts.cases} ansvarsärenden matchar. Antal visar urval, inte förtjänst eller skuld. Granskat ${pack.reviewed_at}.${filter.value !== oldLeader ? ' Ledarfiltret återställdes eftersom personen inte ingår i partivalet.' : ''}`);
  const method = $('history-method-body');method.replaceChildren(el('p',pack.scope),el('p',pack.method));
  const limits = el('ul');pack.limits.forEach(value => limits.append(el('li',value)));method.append(limits);
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
  host.querySelectorAll('details[data-focus-key]').forEach(node => { node.open = open.has(node.dataset.focusKey); });
  if(focus)restoreDataFocus(focus);
}
['leader','domain','level'].forEach(key => {
  const control = $('history-' + key);
  control.addEventListener('change',renderPartyHistory);
  control.title = 'Dubbelklick, Backsteg/Delete eller långtryck återställer till alla';
  resettable(control,null,() => { control.value = 'all';renderPartyHistory(); });
});
$('history-reset').addEventListener('click',() => {
  ['leader','domain','level'].forEach(key => { $('history-' + key).value = 'all'; });historyRecordKind = 'all';renderPartyHistory();
});
$('economy-clear-party').addEventListener('click',() => selectParty(null,'economy'));
$('leader-finance-kind').addEventListener('change',() => {
  leaderFinanceKind = $('leader-finance-kind').value;renderPartyEconomy();
});
$('leader-finance-kind').title = 'Dubbelklick, Backsteg/Delete eller långtryck återställer till alla typer';
resettable($('leader-finance-kind'),null,() => { leaderFinanceKind = 'all';renderPartyEconomy(); });
const leaderFinanceSearch = $('leader-finance-search');
leaderFinanceSearch.addEventListener('input',renderPartyEconomy);
leaderFinanceSearch.addEventListener('keydown',event => {
  if(event.key !== 'Escape' || !leaderFinanceSearch.value) return;
  event.preventDefault();
  event.stopPropagation();
  leaderFinanceSearch.value = '';
  renderPartyEconomy();
});
$('leader-finance-reset')?.addEventListener('click',() => {
  leaderFinanceKind = 'all';
  $('leader-finance-kind').value = 'all';
  leaderFinanceSearch.value = '';
  renderPartyEconomy();
  leaderFinanceSearch.focus();
});
$('influence-person-role').addEventListener('change',renderInfluencePeople);
$('influence-person-role').title = 'Dubbelklick, Backsteg/Delete eller långtryck återställer till alla roller';
resettable($('influence-person-role'),null,() => { $('influence-person-role').value = 'all';renderInfluencePeople(); });
$('influence-person-search').addEventListener('input',renderInfluencePeople);
$('influence-person-reset').addEventListener('click',() => {
  $('influence-person-role').value = 'all';$('influence-person-search').value = '';renderInfluencePeople();
});
$('voter-dimension').addEventListener('change',renderPartyEconomy);
$('voter-dimension').title = 'Dubbelklick, Backsteg/Delete eller långtryck återställer till inkomst';
function resetVoterDimension() { $('voter-dimension').value = 'income';renderPartyEconomy(); }
$('voter-dimension-reset').addEventListener('click',resetVoterDimension);
resettable($('voter-dimension'),$('voter-dimension-reset'),resetVoterDimension);
const promiseStatuses = {
  kept:{label:'Genomfört / hållet',tone:'positive'},
  partial:{label:'Delvis / försenat / ändrad form',tone:'contested'},
  unfulfilled:{label:'Ej infriat',tone:'context'},
  opposite:{label:'Motsatt handling / helomvändning',tone:'negative'},
  red_line_broken:{label:'Bruten samarbetslinje',tone:'negative'}
};
const promiseAreas = {
  ekonomi:'Ekonomi',arbete:'Arbete',valfard:'Välfärd',utbildning:'Utbildning',bostad:'Bostad',
  migration:'Migration',trygghet:'Trygghet',klimat:'Klimat',energi:'Energi',
  utrikes:'Utrikes och försvar',samarbete:'Regerings- & samarbetslinje'
};
function promisesPackError(pack) {
  if(!pack)return 'Underlaget om vallöften och kursändringar saknas i denna hämtning.';
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const slug = value => text(value) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  if(pack.schema_version !== 1 || !evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) ||
    !text(pack.method) || !Array.isArray(pack.research_findings) || !pack.research_findings.length ||
    !Array.isArray(pack.mechanisms) || !pack.mechanisms.length || !Array.isArray(pack.cases) || !pack.cases.length ||
    !economicSourcesValid(pack.research_sources))
    return 'Underlaget för vallöften har ogiltig version, datum, metod eller källstruktur.';
  const findingIds = new Set();
  for(const row of pack.research_findings) {
    if(!row || !slug(row.id) || findingIds.has(row.id) || !text(row.label) || !text(row.denominator) || !text(row.note) ||
      !finite(row.value) || row.value < 0 || row.value > 100 || !economicSourcesValid([row.source]) ||
      (row.source.date && row.source.date > pack.reviewed_at))
      return 'En forskningsuppgift om vallöften saknar giltigt värde, nämnare eller källunderlag.';
    findingIds.add(row.id);
  }
  const mechIds = new Set();
  for(const m of pack.mechanisms) {
    if(!m || !slug(m.id) || mechIds.has(m.id) || !text(m.title) || !text(m.when) || !text(m.how))
      return 'En mekanismbeskrivning för vallöften saknar giltig struktur.';
    mechIds.add(m.id);
  }
  const caseIds = new Set();
  const landmarkIds = new Set((policyPack().landmark_votes || []).map(v => v.id));
  for(const item of pack.cases) {
    if(!item || !slug(item.id) || caseIds.has(item.id) || !CODES.includes(item.party) ||
      !Object.hasOwn(promiseStatuses,item.status) || !mechIds.has(item.mechanism) ||
      !Object.hasOwn(promiseAreas,item.area) ||
      (item.landmark_ref !== undefined && (!slug(item.landmark_ref) || (landmarkIds.size > 0 && !landmarkIds.has(item.landmark_ref)))) ||
      !['cycle','title','promised','outcome','party_explanation','limit'].every(key => text(item[key])) ||
      !economicSourcesValid(item.sources) ||
      item.sources.some(source => source.date && source.date > pack.reviewed_at))
      return 'En fallpost i löftesregistret saknar giltigt parti, utfall, förklaring eller källunderlag.';
    caseIds.add(item.id);
  }
  return '';
}
function renderPromises() {
  const section = $('promises');
  if(!section)return;
  const pack = evidence?.promises,error = promisesPackError(pack);
  const researchHost = $('promises-research'),mechHost = $('promises-mechanisms'),
    overviewHost = $('promises-party-overview'),casesHost = $('promises-cases'),
    methodBody = $('promises-method-body'),statusText = $('promises-status-text');
  const statusSelect = $('promises-status'),mechSelect = $('promises-mechanism'),
    cycleSelect = $('promises-cycle'),searchInput = $('promises-search'),
    resetBtn = $('promises-reset'),shareBtn = $('promises-share');
  const focus = section.contains(document.activeElement) ? captureDataFocus() : null;
  const open = new Set([...section.querySelectorAll('details[open]')].map(node => node.dataset.focusKey));
  if(error) {
    researchHost.replaceChildren(el('p',error,'error'));
    mechHost.replaceChildren();overviewHost.replaceChildren();casesHost.replaceChildren();methodBody.replaceChildren();
    statusText.textContent = 'Fallregistret kan inte visas utan giltigt, källbundet underlag.';
    [statusSelect,mechSelect,cycleSelect,searchInput,resetBtn,shareBtn].forEach(ctrl => { if(ctrl)ctrl.disabled = true; });
    if(typeof renderSectionInsights === 'function')renderSectionInsights();
    if(focus)restoreDataFocus(focus);
    return;
  }
  [statusSelect,mechSelect,cycleSelect,searchInput,shareBtn].forEach(ctrl => { if(ctrl)ctrl.disabled = false; });
  const mechWanted = ['all',...pack.mechanisms.map(m => m.id)].join('|');
  if([...mechSelect.options].map(o => o.value).join('|') !== mechWanted) {
    const prev = mechSelect.value;
    mechSelect.replaceChildren(Object.assign(el('option','Alla mekanismer'),{value:'all'}),
      ...pack.mechanisms.map(m => Object.assign(el('option',m.title),{value:m.id})));
    if(pack.mechanisms.some(m => m.id === prev))mechSelect.value = prev;
  }
  if(typeof pendingUrlFilters === 'object' && pendingUrlFilters) {
    if(pendingUrlFilters.lofte_utfall && Object.hasOwn(promiseStatuses,pendingUrlFilters.lofte_utfall)) {
      statusSelect.value = pendingUrlFilters.lofte_utfall;
    }
    if(pendingUrlFilters.lofte_mekanism && pack.mechanisms.some(m => m.id === pendingUrlFilters.lofte_mekanism)) {
      mechSelect.value = pendingUrlFilters.lofte_mekanism;
    }
    if(pendingUrlFilters.lofte_period && [...cycleSelect.options].some(o => o.value === pendingUrlFilters.lofte_period)) {
      cycleSelect.value = pendingUrlFilters.lofte_period;
    }
    pendingUrlFilters.lofte_utfall = pendingUrlFilters.lofte_mekanism = pendingUrlFilters.lofte_period = null;
  }
  const activeStatus = statusSelect.value || 'all',
    activeMech = mechSelect.value || 'all',
    activeCycle = cycleSelect.value || 'all',
    query = searchText(searchInput.value || '').trim();
  const hasFilter = activeStatus !== 'all' || activeMech !== 'all' || activeCycle !== 'all' || !!query;
  resetBtn.disabled = !hasFilter;

  const visibleParties = parties().filter(c => CODES.includes(c) && isPartyVisible(c));
  const partyCasesAll = pack.cases.filter(c => isPartyVisible(c.party));

  // 1. Empirical research block + 2026–2030 live watchlist
  const coalition = context?.cabinet?.coalition_parties || [];
  const props2026 = state?.sources?.propositions?.data?.items || [];
  const watchDetails = el('details',undefined,'promises-watchlist');
  watchDetails.id = 'promises-watchlist';watchDetails.dataset.focusKey = 'promises:watchlist';
  watchDetails.open = open.has(watchDetails.dataset.focusKey);
  const watchSummary = el('summary',`Att följa 2026–2030 · vad partierna gick till val på (${selectionLabel()})`);
  watchSummary.dataset.focusKey = 'promises:watchlist:summary';
  watchDetails.append(watchSummary,el('p',`Regeringen ${context?.cabinet?.name || 'Kristersson II'} (${coalition.join(', ') || 'M, C, KD, L'}) tillträdde ${context?.cabinet?.announced_at || '2026-12-04'}. Nedan visas partiernas granskade 2026-förslag som jämförelsepunkt inför mandatperioden${props2026.length ? ` · ${props2026.length} registrerade propositioner i riksmötet 2026/27` : ''}.`,'meta'));
  const watchGrid = el('div',undefined,'promises-watchlist-grid');
  visibleParties.forEach(code => {
    const proposals = policyParty(code)?.proposals || [];
    const role = coalition.includes(code) ? 'Regeringsparti · Kristersson II' : 'Opposition';
    const card = el('article',undefined,'info-card promise-watch-card');
    card.style.setProperty('--party-line',brand(code).line);
    const head = el('div',undefined,'promise-watch-head');
    head.append(mark(code,false),el('strong',brand(code).name),el('span',role,'evidence-badge'));
    const list = el('ul',undefined,'promise-watch-list');
    proposals.slice(0,4).forEach((prop,idx) => {
      const li = el('li');
      const link = safeLink(prop.title,prop.source?.url);
      link.dataset.focusKey = `promises:watch:${code}:${idx}`;
      li.append(link,el('span',` · ${promiseAreas[prop.area] || prop.area}`,'meta'));
      list.append(li);
    });
    if(!proposals.length)list.append(el('li','Inga granskade 2026-förslag i urvalet.','meta'));
    card.append(head,list);
    watchGrid.append(card);
  });
  watchDetails.append(watchGrid,(() => {
    const p = el('p',undefined,'meta');
    p.append(Object.assign(el('a','Se regeringens propositioner per departement →','history-link'),{href:'#cabinet'}),
      document.createTextNode(' · '),
      Object.assign(el('a','Sök i Riksdagens dokumentarkiv →','history-link'),{href:'#documents-title'}));
    return p;
  })());

  researchHost.replaceChildren(
    el('h3','Håller partier sina vallöften? · vad forskningen visar'),
    el('p','Svensk och internationell statsvetenskap (Thomson, Royed, Naurin m.fl., AJPS 2017; Göteborgs universitet) skiljer tydligt mellan uppmätt löftesuppfyllelse i valmanifest och väljarnas upplevelse — den så kallade löftesparadoxen.','meta'),
    dotScale(pack.research_findings.map(row => ({
      key:row.id,label:row.label,value:row.value,note:`${row.denominator}. ${row.note}`
    })),{min:0,max:100,ticks:[0,25,50,75,100],unit:'%',digits:0,key:'promises:research',label:'Andel i procent · skilda undersökningar och nämnare (inte en gemensam trend)'}),
    toneCallout('context',{
      title:'Mandatperioden 2026–2030 har just inletts',
      body:'Regeringen Kristersson II (M, C, KD, L) tillträdde 4 december 2026. Löften från valet 2026 kan därför inte utvärderas ännu — fallregistret nedan bygger på avslutade mandatperioder 2014–2026, och bevakningslistan samlar 2026-förslagen som startpunkt.'
    }),
    watchDetails
  );

  // 2. Mechanisms block (when & how promises are kept, compromised, or reversed)
  mechHost.replaceChildren(
    el('h3','När och hur hålls, ändras eller vänds vallöften?'),
    el('p','Klicka på en mekanism för att filtrera fallregistret nedan. Samma parti kan hålla vissa vallöften och bryta eller vända andra beroende på regeringsform, koalitionskrav och yttre kriser.','meta')
  );
  const mechGrid = el('div',undefined,'promises-mechanisms-grid');
  pack.mechanisms.forEach(m => {
    const count = partyCasesAll.filter(c => c.mechanism === m.id).length;
    const isActive = activeMech === m.id;
    const card = el('article',undefined,`info-card promise-mechanism${isActive ? ' is-active' : ''}`);
    const btn = el('button',isActive ? `Visar: ${count} fall · klicka för alla` : `Filtrera mekanism · ${count} fall`,'promise-mech-btn');
    btn.type = 'button';btn.setAttribute('aria-pressed',String(isActive));
    btn.dataset.focusKey = `promises:mech:${m.id}`;
    btn.addEventListener('click',() => {
      mechSelect.value = mechSelect.value === m.id ? 'all' : m.id;
      syncUrlState();renderPromises();
    });
    card.append(el('h4',m.title),el('p',`När: ${m.when}`,'meta'),el('p',m.how),btn);
    mechGrid.append(card);
  });
  const matrixDetails = el('details',undefined,'promises-matrix');
  matrixDetails.id = 'promises-matrix';matrixDetails.dataset.focusKey = 'promises:matrix';
  matrixDetails.open = open.has(matrixDetails.dataset.focusKey);
  const matrixSummary = el('summary',`Översikt · utfall per mekanism i urvalet (${selectionLabel()})`);
  matrixSummary.dataset.focusKey = 'promises:matrix:summary';
  const statusKeys = Object.keys(promiseStatuses);
  const matrixRows = pack.mechanisms.map(m => {
    const own = partyCasesAll.filter(c => c.mechanism === m.id);
    return [m.title,...statusKeys.map(k => String(own.filter(c => c.status === k).length)),String(own.length)];
  });
  matrixDetails.append(matrixSummary,
    table('Kurerat urval · antal fall per mekanism och utfall (inte totalräkning)',
      ['Mekanism',...statusKeys.map(k => promiseStatuses[k].label),'Totalt'],matrixRows));
  mechHost.append(mechGrid,matrixDetails);

  // 3. Party overview strip with discrete unitStrip breakdown per party
  overviewHost.replaceChildren();
  const strip = el('div',undefined,'promises-party-strip');
  visibleParties.forEach(code => {
    const own = pack.cases.filter(c => c.party === code);
    const kept = own.filter(c => c.status === 'kept').length;
    const partial = own.filter(c => c.status === 'partial' || c.status === 'unfulfilled').length;
    const reversed = own.filter(c => c.status === 'opposite' || c.status === 'red_line_broken').length;
    const changed = partial + reversed;
    const keptText = `${kept} ${kept === 1 ? 'hållet' : 'hållna'}`;
    const changedText = `${changed} ${changed === 1 ? 'brutet/ändrat' : 'brutna/ändrade'}`;
    const pill = el('div',undefined,'promise-party-pill');
    const b = partyButton(code,`${brand(code).name} · ${own.length} granskade fall: ${keptText}, ${changedText}`);
    b.dataset.focusKey = `promises:party:${code}`;
    const meta = el('div',undefined,'promise-party-meta');
    meta.append(
      el('span',`${code}: ${keptText} · ${changedText}`,'meta'),
      unitStrip([
        {n:kept,code,style:'solid',label:'Hållet'},
        {n:partial,code,style:'hollow',label:'Delvis / ej infriat'},
        {n:reversed,code,style:'dashed',label:'Motsatt / bruten linje'}
      ],Math.max(1,own.length),{legend:false,key:`promises:units:${code}`})
    );
    pill.append(b,meta);
    strip.append(pill);
  });
  overviewHost.append(
    el('p',`Kurerat urval (${partyCasesAll.length} fall i partivalet · ${selectionLabel()}). Fylld ruta: hållet · tom ram: delvis/ej infriat · streckad: motsatt handling/bruten linje. Antalen visar bara vilka fall som finns i registret — inte ett partis totala löftesgrad.`,'meta'),
    strip
  );

  // 4. Filter & render cases with linked Riksdag roll-call vote receipts
  const mechMap = new Map(pack.mechanisms.map(m => [m.id,m]));
  const landmarkMap = new Map((policyPack().landmark_votes || []).map(v => [v.id,v]));
  const words = query ? query.split(/\s+/).filter(Boolean) : [];
  const filtered = partyCasesAll.filter(item => {
    if(activeStatus !== 'all' && item.status !== activeStatus)return false;
    if(activeMech !== 'all' && item.mechanism !== activeMech)return false;
    if(activeCycle !== 'all' && item.cycle !== activeCycle)return false;
    if(words.length) {
      const hay = searchText([item.title,item.promised,item.outcome,item.party_explanation,item.limit,
        brand(item.party).name,item.party,promiseAreas[item.area],promiseStatuses[item.status].label,
        mechMap.get(item.mechanism)?.title || ''].join(' '));
      if(!words.every(w => hay.includes(w)))return false;
    }
    return true;
  });
  setLive(statusText,`Visar ${filtered.length} av ${partyCasesAll.length} källbelagda fall (${selectionLabel()}) · granskat ${pack.reviewed_at}. Inte en fullständig inventering.`);
  casesHost.replaceChildren();
  if(!filtered.length) {
    casesHost.append(el('p','Inga fall i urvalet matchar nuvarande filter. Prova att återställa filtren eller välja fler partier.','empty'));
  } else {
    filtered.forEach(item => {
      const st = promiseStatuses[item.status],mech = mechMap.get(item.mechanism);
      const card = el('article',undefined,'info-card promise-card');
      card.dataset.promiseId = item.id;card.dataset.promiseStatus = item.status;card.dataset.party = item.party;
      card.style.setProperty('--party-line',brand(item.party).line);
      const head = el('div',undefined,'promise-card-head');
      const pBtn = partyButton(item.party,`${brand(item.party).name} · filtrera avsnittet till ${item.party}`);
      pBtn.dataset.focusKey = `promises:card-party:${item.id}`;
      head.append(pBtn,el('span',`${brand(item.party).name} · ${item.cycle} · ${promiseAreas[item.area]}`,'meta'),toneLabel(st.tone,st.label));
      const dl = el('dl',undefined,'promise-dl');
      [
        ['Vad partiet lovade / drev',item.promised],
        ['Vad som hände därefter',item.outcome],
        ['Partiets egen förklaring',item.party_explanation]
      ].forEach(([label,value]) => dl.append(el('dt',label),el('dd',value)));
      let voteBox = null;
      const lref = item.landmark_ref ? landmarkMap.get(item.landmark_ref) : null;
      if(lref) {
        const rec = landmarkRecord(lref),partyVote = rec?.data?.parties?.[item.party];
        voteBox = el('div',undefined,'promise-vote-receipt');
        voteBox.dataset.landmarkRef = lref.id;
        const heading = el('span',`Kopplad riksdagsvotering · ${lref.rm} ${lref.bet} p.${lref.punkt} (${lref.date})`,'promise-vote-label');
        voteBox.append(heading);
        if(partyVote) {
          voteBox.append(el('p',`${item.party}: ${landmarkStance(partyVote)}`,'meta'),
            safeLink('Riksdagens exakta röstrader ↗',rec.url,'source-chip'));
        } else {
          voteBox.append(el('p',`${lref.title} · exakta röstrader visas när riksdagens voteringslista är inläst.`,'meta'),
            safeLink('Betänkande hos riksdagen ↗',lref.source?.url,'source-chip'));
        }
      }
      const details = el('details'),summary = el('summary','Källor, mekanism och avgränsning');
      details.dataset.focusKey = `promises:case:${item.id}`;summary.dataset.focusKey = `promises:case:${item.id}:summary`;
      details.open = open.has(details.dataset.focusKey);
      details.append(summary,
        el('p',`Mekanism: ${mech?.title || item.mechanism} (${mech?.when || ''})`,'meta'),
        el('p',item.limit,'notice'));
      economicSources(details,item.sources,`promises:${item.id}`);
      card.append(head,el('h4',item.title),dl);
      if(voteBox)card.append(voteBox);
      card.append(details);
      casesHost.append(card);
    });
  }

  // 5. Method & external sources disclosure
  const methodEl = $('promises-method');
  if(methodEl)methodEl.open = open.has(methodEl.dataset.focusKey);
  methodBody.replaceChildren(
    curatedAge(pack.reviewed_at),
    el('p',pack.method),
    el('h4','Forskning och externa granskningar'),
    (() => { const wrap = el('div');economicSources(wrap,pack.research_sources,'promises:research');return wrap; })(),
    (() => {
      const p = el('p',undefined,'meta');
      p.append(document.createTextNode('Vill du granska en viss proposition, motion eller röstning direkt? '),
        Object.assign(el('a','Öppna Riksdagens dokumentarkiv i Kunskapsbanken →','history-link'),{href:'#documents-title'}));
      return p;
    })()
  );
  if(typeof renderSectionInsights === 'function')renderSectionInsights();
  if(focus)restoreDataFocus(focus);
}

const onPromiseFilter = () => { syncUrlState();renderPromises(); };
$('promises-status')?.addEventListener('change',onPromiseFilter);
$('promises-mechanism')?.addEventListener('change',onPromiseFilter);
$('promises-cycle')?.addEventListener('change',onPromiseFilter);
if($('promises-status'))resettable($('promises-status'),null,() => { $('promises-status').value = 'all';onPromiseFilter(); });
if($('promises-mechanism'))resettable($('promises-mechanism'),null,() => { $('promises-mechanism').value = 'all';onPromiseFilter(); });
if($('promises-cycle'))resettable($('promises-cycle'),null,() => { $('promises-cycle').value = 'all';onPromiseFilter(); });
$('promises-search')?.addEventListener('input',renderPromises);
$('promises-search')?.addEventListener('keydown',event => {
  if(event.key !== 'Escape' || !$('promises-search').value)return;
  event.preventDefault();event.stopPropagation();$('promises-search').value = '';renderPromises();
});
$('promises-reset')?.addEventListener('click',() => {
  $('promises-status').value = 'all';$('promises-mechanism').value = 'all';
  $('promises-cycle').value = 'all';$('promises-search').value = '';
  syncUrlState();renderPromises();$('promises-status').focus();
});
$('promises-share')?.addEventListener('click',() => copyShareLink('#promises',$('promises-share'),$('promises-status-text')));

renderPartyPolicies();
renderPromises();
applyPolicyHash();
renderPartyEconomy();
renderPartyHistory();
