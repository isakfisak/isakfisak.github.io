'use strict';

const analysisStages = {
  decision: {name:'Beslut', question:'Vad har faktiskt beslutats?'},
  delivery: {name:'Genomförande', question:'Vad blev utfört, för vem och var?'},
  outcome: {name:'Observerat utfall', question:'Vad har förändrats?'},
  evaluation: {name:'Utvärdering', question:'Vad kan förklara förändringen?'}
};
const analysisSourceKinds = {data:'Statistik',audit:'Granskning',research:'Forskning',official:'Officiell målbeskrivning',method:'Metod',project:'Öppet projekt'};
const analysisClaimKinds = {observation:'Registrerad uppgift',finding:'Forskningsresultat',assessment:'Källans bedömning'};
const analysisUI = {topic:null, stage:'all'};

function analysisModel(pack) {
  const text = value => typeof value === 'string' && value.trim().length > 0;
  const id = value => text(value) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
  const unique = values => new Set(values).size === values.length;
  const error = message => ({error:message});
  if(!pack)return error('Analysunderlaget är inte tillgängligt. Inga slutsatser fylls i från nyhetsrubriker eller tidigare sökningar.');
  if(pack.schema_version !== 1 || !evidenceDayValid(pack.reviewed_at) || pack.reviewed_at > new Date().toISOString().slice(0,10) ||
    !text(pack.method) || !Array.isArray(pack.sources) || !economicSourcesValid(pack.sources) ||
    !Array.isArray(pack.topics) || !pack.topics.length)
    return error('Analysunderlagets version, datum, metod eller källstruktur är ogiltig.');
  const sources = new Map();
  for(const source of pack.sources) {
    if(!id(source.id) || sources.has(source.id) || !Object.hasOwn(analysisSourceKinds,source.kind) ||
      !text(source.publisher) || !text(source.limit) || !evidenceDayValid(source.observed_on) ||
      source.observed_on > pack.reviewed_at || (source.date && source.date > source.observed_on))
      return error('En analyskälla har dubblerad identitet eller saknar giltig typ, avgränsning eller granskningsdatum.');
    sources.set(source.id,source);
  }
  const refs = (values, pool) => Array.isArray(values) && values.length > 0 &&
    unique(values) && values.every(value => pool.has(value));
  if(!unique(pack.sources.map(source => new URL(source.url).href.split('#')[0])) ||
    !refs(pack.method_sources,sources) || pack.method_sources.some(key => !['method','project'].includes(sources.get(key).kind)))
    return error('Metodens källkopplingar är ogiltiga eller samma källadress har räknats flera gånger.');
  const topics = new Set();
  for(const topic of pack.topics) {
    if(!topic || !id(topic.id) || topics.has(topic.id) || !['title','label','scope','search'].every(key => text(topic[key])) ||
      topic.search.length > 200 || !Array.isArray(topic.claims) || !topic.claims.length ||
      !Array.isArray(topic.ethics) || !topic.ethics.length)
      return error('En sakfråga saknar unik identitet, avgränsning, underlag eller etisk prövning.');
    topics.add(topic.id);
    const claims = new Set();
    for(const claim of topic.claims) {
      if(!claim || !id(claim.id) || claims.has(claim.id) || !Object.hasOwn(analysisClaimKinds,claim.kind) ||
        !Object.hasOwn(analysisStages,claim.stage) || !['title','text','scope','limit'].every(key => text(claim[key])) ||
        !refs(claim.source_ids,sources) || claim.source_ids.some(key => ['method','project'].includes(sources.get(key).kind)))
        return error('En uppgift har ogiltig typ, avgränsning eller källkoppling. Den kan inte bära en slutsats.');
      if(claim.metric !== null && (!claim.metric || !finite(claim.metric.value) || !text(claim.metric.unit) ||
        !text(claim.metric.label) || !Number.isInteger(claim.metric.digits) || claim.metric.digits < 0 || claim.metric.digits > 3))
        return error('Ett mätvärde saknar giltigt tal, enhet eller precision. Saknat värde blir inte noll.');
      claims.add(claim.id);
    }
    const conclusion = topic.conclusion;
    if(!conclusion || !['text','limit','counter','change'].every(key => text(conclusion[key])) || !refs(conclusion.claim_ids,claims))
      return error('En slutsats saknar spårbara premisser, motperspektiv eller omprövningsvillkor.');
    const lenses = new Set();
    for(const lens of topic.ethics) {
      if(!lens || !id(lens.id) || lenses.has(lens.id) || !['title','question','tradeoff'].every(key => text(lens[key])) || !refs(lens.claim_ids,claims))
        return error('En etisk fråga saknar värdekonflikt eller koppling till sakunderlaget.');
      lenses.add(lens.id);
    }
  }
  return {error:'',sources,topics:pack.topics,reviewed_at:pack.reviewed_at};
}

function analysisExport(pack, topicId) {
  const model = analysisModel(pack);
  if(model.error)throw new Error(model.error);
  const topic = model.topics.find(row => row.id === topicId);
  if(!topic)throw new Error('Den valda sakfrågan finns inte i det validerade underlaget.');
  const ids = new Set([...pack.method_sources,...topic.claims.flatMap(claim => claim.source_ids)]);
  return {
    schema_version:1, reviewed_at:pack.reviewed_at, method:pack.method,
    method_sources:[...pack.method_sources], topics:[structuredClone(topic)],
    sources:pack.sources.filter(source => ids.has(source.id)).map(source => structuredClone(source))
  };
}

function analysisDetails(key, title) {
  const details = el('details'), summary = el('summary',title);
  details.dataset.focusKey = `analysis:${key}`;
  summary.dataset.focusKey = `analysis:${key}:summary`;
  details.append(summary);return details;
}
function analysisSource(host, source, key) {
  const item = el('div',null,'analysis-source');
  const link = sourceChip(source,source.name);link.dataset.focusKey = `analysis:${key}:source:${source.id}`;
  item.append(link,el('p',`${analysisSourceKinds[source.kind]} · ${source.publisher} · källa kontrollerad ${source.observed_on}`,'meta'),
    el('p',source.supports),el('p',source.limit,'meta'));
  host.append(item);
}
function analysisClaimButton(topic, claimId, context) {
  const claim = topic.claims.find(row => row.id === claimId);
  const button = el('button',claim.title,'analysis-premise');
  button.type = 'button';button.dataset.analysisClaim = claim.id;
  button.dataset.focusKey = `analysis:${topic.id}:${context}:premise:${claim.id}`;
  return button;
}
function analysisProof(topic, claim, model) {
  const card = el('article',null,'knowledge-result analysis-proof');
  card.id = `analysis-proof-${topic.id}-${claim.id}`;card.dataset.analysisProof = claim.id;
  card.dataset.stage = claim.stage;card.hidden = analysisUI.stage !== 'all' && analysisUI.stage !== claim.stage;
  const heading = el('h5',claim.title);heading.tabIndex = -1;
  heading.id = `${card.id}-title`;card.setAttribute('aria-labelledby',heading.id);
  heading.dataset.focusKey = `analysis:${topic.id}:${claim.id}:title`;
  card.dataset.tone = claim.kind === 'observation' ? 'fact' : 'context';
  card.append(el('span',analysisStages[claim.stage].name,'analysis-proof-stage'),
    toneLabel(card.dataset.tone,analysisClaimKinds[claim.kind]),heading);
  if(claim.metric)card.append(el('strong',`${fmt(claim.metric.value,claim.metric.digits)} ${claim.metric.unit}`,'analysis-number'),
    el('p',claim.metric.label,'meta'));
  card.append(el('p',claim.text),el('p',claim.scope,'meta'));
  const details = analysisDetails(`${topic.id}:${claim.id}:evidence`,'Källa, metod och begränsning');
  details.append(el('p',claim.limit,'notice'));
  claim.source_ids.forEach(key => analysisSource(details,model.sources.get(key),`${topic.id}:${claim.id}`));
  card.append(details);return card;
}

function renderAnalysis() {
  const host = $('analysis-body');
  if(!host)return;
  const pack = evidence?.analysis, model = analysisModel(pack);
  const select = $('analysis-topic'), reset = $('analysis-reset'), download = $('analysis-export');
  const status = $('analysis-status');
  const focus = host.contains(document.activeElement) ? captureDataFocus() : null;
  if(model.error) {
    host.replaceChildren(el('p',model.error,'error'));
    select.disabled = reset.disabled = download.disabled = true;
    status.textContent = 'Analysen kan inte visas utan giltigt, spårbart underlag.';
    delete host.dataset.analysisFingerprint;
    if(focus)restoreDataFocus({...focus,fallbackId:'analysis-title'});
    return;
  }
  const previous = analysisUI.topic;
  const topic = model.topics.find(row => row.id === previous) || model.topics[0];
  analysisUI.topic = topic.id;
  const changed = previous && previous !== topic.id;
  if(changed)analysisUI.stage = 'all';
  const options = JSON.stringify(model.topics.map(row => [row.id,row.label]));
  if(select.dataset.options !== options) {
    select.replaceChildren(...model.topics.map(row => {const option = el('option',row.label);option.value = row.id;return option;}));
    select.dataset.options = options;
  }
  select.value = topic.id;
  select.disabled = reset.disabled = download.disabled = false;
  const visibleCount = topic.claims.filter(claim => analysisUI.stage === 'all' || claim.stage === analysisUI.stage).length;
  const message = `${changed ? 'Den tidigare frågan finns inte längre i underlaget. Första tillgängliga frågan visas. ' : ''}${topic.label} · ${visibleCount} underlagsposter i valt led · granskat ${model.reviewed_at}. Oberoende av sidans partifilter.`;
  if(status.textContent !== message)status.textContent = message;
  const fingerprint = JSON.stringify([pack,topic.id,analysisUI.stage]);
  if(host.dataset.analysisFingerprint === fingerprint)return;
  const open = new Set([...host.querySelectorAll('details[open]')].map(node => node.dataset.focusKey));
  host.replaceChildren();

  const opening = el('div',null,'analysis-opening');
  const verdict = el('article',null,'analysis-verdict card-finding');
  verdict.id = `analys-${topic.id}`;verdict.dataset.tone = 'context';
  verdict.dataset.fx = 'rise';verdict.dataset.fxKey = `analysis:${topic.id}:verdict`;
  const heading = el('h4',topic.title);heading.id = 'analysis-question-title';heading.tabIndex = -1;
  verdict.append(toneLabel('context','Maktkvitto · avgränsad slutsats'),heading,
    el('p',topic.conclusion.text,'analysis-answer'),el('p',topic.scope,'meta'));
  const boundary = el('details',null,'analysis-boundary');
  boundary.dataset.focusKey = `analysis:${topic.id}:boundary`;
  const boundaryTitle = el('summary','Vad kan vi inte säga?');
  boundaryTitle.dataset.focusKey = `analysis:${topic.id}:boundary:summary`;
  boundary.append(boundaryTitle,el('p',topic.conclusion.limit));
  const reasoning = analysisDetails(`${topic.id}:reasoning`,'Pröva resonemanget');
  reasoning.append(el('p','Slutsatsen bygger på dessa uppgifter, inte på hur ofta ämnet förekommer i nyheterna.','meta'));
  const premises = el('div',null,'analysis-premises');
  topic.conclusion.claim_ids.forEach(key => premises.append(analysisClaimButton(topic,key,'reasoning')));
  const limits = el('dl');
  [['Motperspektiv att ta på allvar',topic.conclusion.counter],
    ['Vad skulle få oss att ompröva?',topic.conclusion.change]].forEach(([label,value])=>limits.append(el('dt',label),el('dd',value)));
  reasoning.append(premises,limits);verdict.append(reasoning);
  const anchors = el('aside',null,'analysis-anchors');
  anchors.setAttribute('aria-label','Slutsatsens nyckelunderlag');
  anchors.append(el('p','Slutsatsen bygger på','eyebrow'));
  topic.conclusion.claim_ids.forEach(key => {
    const claim = topic.claims.find(row => row.id === key),button = analysisClaimButton(topic,key,'anchor');
    button.classList.add('analysis-anchor');
    button.replaceChildren(toneLabel(claim.kind === 'observation' ? 'fact' : 'context',
      claim.metric ? analysisStages[claim.stage].name : analysisClaimKinds[claim.kind]));
    if(claim.metric)button.append(el('strong',`${fmt(claim.metric.value,claim.metric.digits)} ${claim.metric.unit}`,'analysis-anchor-value'),
      el('span',claim.metric.label,'analysis-anchor-label'));
    else button.append(el('strong',claim.title,'analysis-anchor-title'),el('span',claim.scope,'meta'));
    button.append(el('span','Läs uppgiften och källan →','analysis-anchor-link'));
    anchors.append(button);
  });
  anchors.append(boundary);
  opening.append(verdict,anchors);host.append(opening);

  const coverage = el('div',null,'analysis-stages');coverage.id = 'analysis-stages';
  coverage.setAttribute('role','group');coverage.setAttribute('aria-label','Välj ett led i underlaget');
  const all = el('button','Alla led');all.type = 'button';all.dataset.analysisStage = 'all';
  all.dataset.focusKey = 'analysis:stage:all';all.setAttribute('aria-pressed',String(analysisUI.stage === 'all'));
  all.setAttribute('aria-controls','analysis-proofs');
  const coverageHeader = el('div',null,'analysis-coverage-heading');
  coverageHeader.append(el('h4','Underlag & luckor','analysis-subtitle'),all);
  host.append(coverageHeader,el('p','Beslut, genomförande, utfall och utvärdering är olika saker. Fyllda rutor räknar poster i detta urval — inte evidensstyrka eller en bevisad orsakskedja.','meta'));
  Object.entries(analysisStages).forEach(([key,stage],index) => {
    const count = topic.claims.filter(claim => claim.stage === key).length;
    const button = el('button');button.type = 'button';button.dataset.analysisStage = key;
    button.dataset.focusKey = `analysis:stage:${key}`;button.setAttribute('aria-pressed',String(analysisUI.stage === key));
    button.setAttribute('aria-controls','analysis-proofs');
    const marks = el('span',null,'analysis-stage-marks');marks.setAttribute('aria-hidden','true');
    for(let i=0;i<Math.max(1,count);i++)marks.append(el('span',null,count ? 'unit is-solid' : 'unit is-dashed'));
    button.append(el('span',`${index + 1} · ${stage.name}`),marks,el('strong',count ? `${count} ${count === 1 ? 'post' : 'poster'}` : 'Lucka i urvalet'),
      el('span',stage.question,'meta'));
    button.classList.toggle('analysis-gap',!count);coverage.append(button);
  });
  host.append(coverage);
  const proofs = el('div',null,'knowledge-results');proofs.id = 'analysis-proofs';
  const premiseIds = new Set(topic.conclusion.claim_ids);
  const orderedClaims = [...topic.conclusion.claim_ids.map(key => topic.claims.find(claim => claim.id === key)),
    ...topic.claims.filter(claim => !premiseIds.has(claim.id))];
  proofs.append(...orderedClaims.map(claim => analysisProof(topic,claim,model)));
  const visible = topic.claims.filter(claim => analysisUI.stage === 'all' || claim.stage === analysisUI.stage);
  const result = el('p',visible.length ? `${visible.length} ${visible.length === 1 ? 'post visas' : 'poster visas'} · uppgift och källans bedömning hålls isär.`
    : `Inget länkat underlag för ${analysisStages[analysisUI.stage].name.toLowerCase()} i detta urval. Det betyder inte att det saknas beslut, arbete eller forskning.`,'meta');
  result.id = 'analysis-stage-status';result.setAttribute('role','status');result.setAttribute('aria-atomic','true');
  host.append(result,proofs);

  const ethics = analysisDetails(`${topic.id}:ethics`,'Etisk prövning · lagligt är inte hela frågan');
  ethics.className = 'analysis-ethics';
  ethics.append(el('p','Här börjar värderingsfrågorna. Samma fakta kan lämna verkliga målkonflikter. Principerna ska tillämpas lika oavsett parti; de är inte ett dolt moralbetyg.','notice'));
  const lenses = el('div',null,'knowledge-results');
  topic.ethics.forEach(lens => {
    const card = el('article',null,'knowledge-result');
    card.append(toneLabel('contested','Värdekonflikt'),el('h5',lens.title),el('p',lens.question),el('p',lens.tradeoff,'meta'));
    const links = el('div',null,'analysis-premises');
    links.append(el('span','Berör dessa uppgifter:','meta'),...lens.claim_ids.map(key => analysisClaimButton(topic,key,lens.id)));
    card.append(links);lenses.append(card);
  });
  ethics.append(lenses,el('p','Likabehandlingsprovet: skulle samma krav gälla om ett annat parti stod bakom åtgärden? Vad talar för bedömningen, och vems perspektiv saknas?','meta'));
  host.append(ethics);

  const further = el('div',null,'analysis-further');
  further.append(el('h4','Gå utanför det kurerade urvalet','analysis-subtitle'),
    el('p',`Sök på ”${topic.search}” i det befintliga dokumentarkivet. Källans träfflista visas, inte AI-genererade svar. Bara dokumentavsnittets partifilter återställs till alla.`,'meta'));
  const actions = el('div',null,'controls');
  [['rir','Sök Riksrevisionens rapporter'],['sou','Sök statliga utredningar'],['bet','Sök betänkanden']].forEach(([type,label])=>{
    const button = el('button',label);button.type = 'button';button.dataset.analysisDocument = type;
    button.dataset.focusKey = `analysis:documents:${type}`;actions.append(button);
  });
  const permalink = el('a','Länk till denna fråga','history-link');permalink.href = `#analys-${topic.id}`;
  permalink.dataset.focusKey = `analysis:${topic.id}:permalink`;
  further.append(actions,permalink);host.append(further);

  const method = analysisDetails('method','Metod, forskningsgrund och öppna förebilder');
  method.append(el('p',pack.method),el('p','Källorna nedan motiverar arbetssättet. De är inte belägg för de enskilda sakpåståendena. Öppna projekt är förebilder, inte installerade integrationer. Fler länkar betyder inte automatiskt mer oberoende evidens.','meta'));
  pack.method_sources.forEach(key => analysisSource(method,model.sources.get(key),'method'));
  host.append(method);
  host.querySelectorAll('details').forEach(node => {node.open = open.has(node.dataset.focusKey);});
  host.dataset.analysisFingerprint = fingerprint;
  queueSiteSearch();
  if(focus)restoreDataFocus({...focus,fallbackId:'analysis-title'});
}

function applyAnalysisHash() {
  if(!location.hash.startsWith('#analys-'))return false;
  const id = location.hash.slice('#analys-'.length), model = analysisModel(evidence?.analysis);
  if(model.error || !model.topics.some(topic => topic.id === id)) {
    $('analysis-status').textContent = model.error || 'Den länkade frågan finns inte i det granskade urvalet.';
    focusLocation($('analysis-title'));updateCurrentSection();return true;
  }
  analysisUI.topic = id;analysisUI.stage = 'all';renderAnalysis();
  focusLocation($('analysis-question-title'));updateCurrentSection();return true;
}

$('analysis-topic').addEventListener('change',() => {
  analysisUI.topic = $('analysis-topic').value;analysisUI.stage = 'all';renderAnalysis();
  history.replaceState(null,'',`${location.search}#analys-${analysisUI.topic}`);updateCurrentSection();
});
function resetAnalysis() {
  analysisUI.topic = null;analysisUI.stage = 'all';renderAnalysis();
  if(analysisUI.topic) {history.replaceState(null,'',`${location.search}#analys-${analysisUI.topic}`);updateCurrentSection();}
}
$('analysis-reset').addEventListener('click',resetAnalysis);
if($('analysis-share')) {
  $('analysis-share').addEventListener('click',() => {
    const hash = analysisUI.topic ? `#analys-${analysisUI.topic}` : '#comparison-summary';
    if(typeof copyShareLink === 'function') copyShareLink(hash,$('analysis-share'),$('analysis-status'));
  });
}
resettable($('analysis-topic'),null,resetAnalysis);
$('analysis-body').addEventListener('click',event => {
  const button = event.target.closest('button');
  if(!button)return;
  if(button.dataset.analysisStage) {
    analysisUI.stage = button.dataset.analysisStage;renderAnalysis();
  } else if(button.dataset.analysisClaim) {
    analysisUI.stage = 'all';renderAnalysis();
    focusLocation($(`analysis-proof-${analysisUI.topic}-${button.dataset.analysisClaim}-title`));
  } else if(button.dataset.analysisDocument) {
    const model = analysisModel(evidence?.analysis);
    const topic = !model.error && model.topics.find(row => row.id === analysisUI.topic);
    if(!topic || typeof openKnowledgeDocumentSearch !== 'function') {
      $('analysis-status').textContent = model.error || 'Dokumentsökningen är inte tillgänglig. Sakunderlaget ovan finns kvar.';
      return;
    }
    openKnowledgeDocumentSearch(topic.search,button.dataset.analysisDocument);
  }
});
$('analysis-export').addEventListener('click',() => {
  try {
    const result = analysisExport(evidence?.analysis,analysisUI.topic);
    const url = URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
    const link = el('a');link.href = url;link.download = `maktkvitto-analys-${analysisUI.topic}.json`;
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    $('analysis-status').textContent = 'JSON-hämtning startad: vald fråga, premisser, källor, värdekonflikter och metod. Inga personliga partival ingår.';
  } catch(error) {
    console.error('Analysunderlaget kunde inte exporteras',error);
    $('analysis-status').textContent = `Analysunderlaget kunde inte exporteras: ${error.message}`;
  }
});
renderAnalysis();
if(evidence)applyAnalysisHash();
