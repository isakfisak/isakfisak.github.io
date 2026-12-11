'use strict';

/*
 * Read-only summaries of the existing data and controls. No fetching, listeners,
 * timers or separate selection state. Pass a fixed `now` to test the builder.
 * A collapsed native disclosure keeps the first chart close to its heading.
 */
function buildSectionInsights({state = null,context = null,evidence = null,spectrum = null,ui = {},filters = {},errors = {},connected = true,now = null} = {}) {
  const result = Object.fromEntries(['overview','spectrum','opinion','party-policy','promises','history','policy-research','integrity','economy','voters','power','cabinet','wildcards','talman','news','method'].map(id => [id,[]]));
  const list = value => Array.isArray(value) ? value : [];
  const text = value => typeof value === 'string' ? value : '';
  const number = value => typeof value === 'number' && Number.isFinite(value);
  const count = value => Number.isInteger(value) && value >= 0;
  const percent = value => number(value) && value >= 0 && value <= 100;
  const numberFormats = new Map();
  const format = (value,digits = 1) => {
    if (!numberFormats.has(digits)) numberFormats.set(digits,new Intl.NumberFormat('sv-SE',{minimumFractionDigits:digits,maximumFractionDigits:digits}));
    return numberFormats.get(digits).format(value);
  };
  const signed = (value,digits = 1) => {
    const rounded = Math.round(value * 10 ** digits) / 10 ** digits;
    return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${format(Math.abs(rounded),digits)}`;
  };
  const date = value => value === null || value === undefined || value === '' ? 'datum saknas' : String(value);
  const dayValid = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  const pastDay = value => dayValid(value) && (!number(now) || Date.parse(value) <= now);
  const timestamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? Date.parse(value) : NaN;
  const timeFormat = new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});
  const time = value => Number.isFinite(timestamp(value)) ? timeFormat.format(new Date(value)) : date(value);
  const https = value => {
    try { const url = new URL(value);return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password; }
    catch (_) { return false; }
  };
  const sources = value => list(value).filter(source => https(source?.url));
  const firstSentence = value => text(value).match(/^(.+?[.!?])(?:\s+(?=[A-ZÅÄÖ])|$)/u)?.[1] || text(value);
  const partyRows = list(context?.parties);
  const codes = [...new Set(partyRows.length ? partyRows.map(p => p.code) : list(spectrum?.parties).map(p => p.code))];
  const name = code => partyRows.find(p => p.code === code)?.name || code;
  const selection = Array.isArray(ui.selected) ? ui.selected : ui.selected ? [ui.selected] : [];
  const selected = selection.length === 1 ? selection[0] : null,filtered = selection.length > 0;
  const visible = code => !filtered || selection.includes(code);
  const matchesParties = value => !filtered || list(value).some(visible);
  const scope = selected ? name(selected) : filtered ? selection.join(' + ') : 'Alla partier';
  const shortScope = filtered ? selection.join(' + ') : 'alla partier';
  const live = state?.sources || {};
  const fresh = (source,maxAge = 1800) => !!source?.data && connected && !source.error && number(now) &&
    Number.isFinite(timestamp(source.fetched_at)) && now >= timestamp(source.fetched_at) &&
    now - timestamp(source.fetched_at) <= (source.max_age_seconds || maxAge) * 1000;
  const liveAge = (source,maxAge = 1800) => {
    const flags = [];
    if (!Number.isFinite(timestamp(source?.fetched_at))) flags.push('hämtningstid saknas');
    else if (!number(now)) flags.push('källålder ej kontrollerad');
    else if (now < timestamp(source.fetched_at)) flags.push('framtida hämtningstid, ej verifierat');
    else if (now - timestamp(source.fetched_at) > (source.max_age_seconds || maxAge) * 1000) flags.push('äldre källsvar');
    if (source?.error) flags.push('källfel; tidigare underlag');
    if (!connected) flags.push('lokalt källsvar ej verifierat');
    return `Hämtat ${time(source?.fetched_at)} svensk tid${flags.length ? ' · ' + flags.join(' · ') : ''}`;
  };
  const review = (value, maxDays = 30) => `Granskat ${date(value)}${!pastDay(value) ? ' · giltig granskningsdag saknas' :
    number(now) && now - Date.parse(value) >= maxDays * 86400000 ? ' · äldre granskning, inte verifierat nuläge' : ''}${!connected ? ' · tidigare lokalt underlag' : ''}`;
  const add = (section,key,kind,label,value,detail,scopeText,period,refs = [],href = '',verdict = '') => {
    // A source chip needs metadata, not another copy of a whole live dataset.
    const citations = sources(refs).map(source => ({name:source.name,url:source.url,date:source.date ?? null}));
    const card = {key,kind,label,value,detail,scope:scopeText,period:date(period),sources:citations,href,verdict:verdict || value};
    result[section].push(card);
    return card;
  };
  const limit = (section,key,value,detail,href,period = null,scopeText = scope,refs = []) =>
    add(section,key,'limit','Underlagsgräns',value,detail,scopeText,period,refs,href);
  const compare = (card,data) => (card.comparisons ||= []).push(data);
  const extreme = (rows,get,high = true) => {
    const valid = rows.filter(row => number(get(row)));
    if (!valid.length) return [];
    const value = (high ? Math.max : Math.min)(...valid.map(get));
    return valid.filter(row => get(row) === value);
  };
  const seatSum = seats => seats && Object.keys(seats).length > 0 && Object.values(seats).every(count)
    ? Object.values(seats).reduce((sum,value) => sum + value,0) : 0;
  const completeSeats = seats => { const sum = seatSum(seats); return sum >= 335 && sum <= 349; };
  const completeVote = totals => totals && ['yes','no','abstain','absent'].every(key => count(totals[key])) &&
    ['yes','no','abstain','absent'].reduce((sum,key) => sum + totals[key],0) === 349;
  const elections = list(context?.elections).filter(row => pastDay(row.date) && https(row.source?.url)).sort((a,b) => a.date.localeCompare(b.date));
  const lastElection = elections.at(-1),previousElection = elections.at(-2);

  // Election gains compare elections, never a live party label with an old mandate.
  const seats = live.riksdag?.data?.seats;
  const seatElection = completeSeats(lastElection?.seats) ? lastElection : null;
  const seatValues = completeSeats(seats) ? seats : seatElection?.seats;
  if (seatValues) {
    const entries = Object.entries(seatValues).filter(([code])=>visible(code));
    const leaders = extreme(entries,row => row[1]);
    const chosen = selected ? entries : leaders;
    if (chosen.length) {
      const value = chosen[0][1],who = chosen.map(([code]) => code).join(' / ');
      const isLive = seatValues === seats, vacant = isLive ? 349 - seatSum(seats) : 0;
      const card = add('overview','seats','fact',isLive ? 'Senast hämtade mandatlista' : 'Valmandat · inte en aktuell lista',
        `${who}: ${value} av 349 mandat`,selected ? `${name(selected)} i ${isLive ? 'tjänstgörandelistan' : 'det officiella valresultatet'}.${vacant ? ` ${vacant} plats tillfälligt vakant i registret.` : ''}` :
          `${leaders.length > 1 ? 'Delat störst' : 'Störst'} mandatgrupp bland ${shortScope}. ${isLive ? `Tjänstgörande partibeteckningar är inte exakt samma mått som valmandat.${vacant ? ` ${vacant} plats tillfälligt vakant i registret.` : ''}` : 'Levande tjänstgörandelista saknas.'}`,
        isLive ? liveAge(live.riksdag) : 'Officiellt riksdagsval',isLive ? time(live.riksdag.fetched_at) : seatElection.date,
        isLive ? [live.riksdag] : [seatElection.source],'#party-strip');
      card.verdict = `${who}: ${value}/349 mandat · ${isLive ? date(live.riksdag.fetched_at).slice(0,10) : seatElection.year}${vacant ? ` · ${vacant} vakant` : ''}${isLive && !fresh(live.riksdag) ? ' · äldre/ej aktuellt' : ''}`;
      compare(card,{key:'seats',unit:'mandat',digits:0,
        rows:codes.map(party => ({party,value:count(seatValues[party]) ? seatValues[party] : null})),
        detail:'Placering efter antal mandat i samma lista. Störst mandatgrupp är inte samma sak som regeringsmakt.'});
    } else limit('overview','selected-seats','Mandatuppgift saknas för partivalet','Ett saknat partivärde blir inte noll mandat.','#party-strip',lastElection?.date);
  } else limit('overview','seats','Ingen komplett mandatjämförelse','En verifierad lista om 349 mandat krävs. Ett valresultat ersätter inte obemärkt tjänstgörandelistan.','#overview-source');
  if (completeSeats(lastElection?.seats) && completeSeats(previousElection?.seats)) {
    const changes = codes.filter(visible).filter(code => count(lastElection.seats[code]) && count(previousElection.seats[code]))
      .map(code => ({code,value:lastElection.seats[code] - previousElection.seats[code]}));
    const picks = selected ? changes : [...extreme(changes.filter(row => row.value > 0),row => row.value),...extreme(changes.filter(row => row.value < 0),row => row.value,false)].slice(0,2);
    picks.forEach(row => add('overview',`election-${row.code}`,row.value > 0 ? 'positive' : row.value < 0 ? 'negative' : 'fact','Förändring i valmandat',
      `${row.code}: ${signed(row.value,0)} mandat mellan valen`,
      `${previousElection.seats[row.code]} → ${lastElection.seats[row.code]} av 349 mandat. ${selected ? 'Det valda partiet.' : `Ett av de största uppmätta mandatstegen bland ${shortScope}.`} Inte ett mått på politisk kvalitet.`,
      `${previousElection.date} → ${lastElection.date} · valresultat, inte opinion`,`${previousElection.year}–${lastElection.year}`,
      [previousElection.source,lastElection.source],'#seat-table'));
  }

  // Each CHES dimension and each observed wave remains a separate comparison.
  const waves = list(spectrum?.waves),year = waves[Number.isInteger(ui.wave) ? ui.wave : waves.length - 1];
  const chesParties = list(spectrum?.parties),chesPoint = (party,wave) => list(party.points).find(point => point.year === wave);
  const chesScope = `CHES-expertmedel, skala 0–10 · ${scope} · ${chesParties.length} partier i utdraget`;
  if (number(year) && https(spectrum?.source?.url)) {
    const displayed = chesParties.filter(p => visible(p.code));
    [['lrgen','Övergripande vänster–höger','Vänster','Höger'],['galtan','Samhällsvärderingar','Libertär / postmaterialistisk','Traditionell / auktoritär']].forEach(([field,label,zero,ten]) => {
      const measured = displayed.filter(p => number(chesPoint(p,year)?.[field]) && chesPoint(p,year)[field] >= 0 && chesPoint(p,year)[field] <= 10);
      if (!measured.length) return;
      const lo = extreme(measured,p => chesPoint(p,year)[field],false),hi = extreme(measured,p => chesPoint(p,year)[field]);
      const value = selected ? `${selected}: ${format(chesPoint(measured[0],year)[field])} av 10` :
        `${lo.map(p => p.code).join('/')} ${format(chesPoint(lo[0],year)[field])} · ${hi.map(p => p.code).join('/')} ${format(chesPoint(hi[0],year)[field])}`;
      const card = add('spectrum',field,'fact',label,value,
        `0 = ${zero}; 10 = ${ten}. ${measured.length} av ${displayed.length} partier har ett värde i denna våg. Varken väljaropinion eller partiernas position efter mättillfället.`,
        chesScope,String(year),[spectrum.source],'#spectrum-source',`${year}: ${value} · ${field === 'lrgen' ? 'vänster–höger' : 'GAL–TAN'}`);
      compare(card,{key:field,unit:'av 10',digits:1,ranked:false,ascending:true,min:0,max:10,
        rows:chesParties.map(party => {const value = chesPoint(party,year)?.[field];return {party:party.code,value:number(value) && value >= 0 && value <= 10 ? value : null};})});
    });
    const prior = waves[waves.indexOf(year) - 1];
    const changes = displayed.filter(p => number(chesPoint(p,year)?.lrgen) && number(chesPoint(p,prior)?.lrgen))
      .map(p => ({code:p.code,value:chesPoint(p,year).lrgen - chesPoint(p,prior).lrgen}));
    const moved = extreme(changes,row => Math.abs(row.value))[0];
    if (moved) add('spectrum','wave-change','fact','Förändring i samma mått',
      `${moved.code}: ${format(Math.abs(moved.value))} steg ${moved.value < 0 ? 'åt vänster' : moved.value > 0 ? 'åt höger' : 'i förändring'}`,
      `${selected ? 'Partiets' : 'Största absoluta'} förändring i övergripande vänster–höger bland ${changes.length} jämförbara ${selected ? 'parti' : 'partier'}. Expertbedömningar; ingen statistisk säkerhet eller värdering av riktningen antas.`,
      `${prior} → ${year} · samma CHES-skala`,`${prior}–${year}`,[spectrum.source],'#lr-chart');
    if (!result.spectrum.length) limit('spectrum','missing-wave',`${selected || 'Partierna'} saknar värden i våg ${year}`,'En annan våg används inte som ersättning, och luckor interpoleras inte.','#spectrum-source',year,chesScope,[spectrum.source]);
  }

  // One shared trend date; a party with fewer than two houses remains missing.
  const pollStart = ui.range === 'all' ? null : elections.find(row => String(row.year) === (ui.range || '2022'))?.date;
  // ~30k ISO-dated rows, sorted on every render: plain code-unit order, not locale collation.
  const trend = list(live.polls?.data?.trend).filter(row => pastDay(row.date) && (!pollStart || row.date >= pollStart)).sort((a,b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const eligible = (row,code) => percent(row?.shares?.[code]) && count(row?.houses?.[code]) && row.houses[code] >= 2;
  const observed = trend.filter(row => codes.some(code => eligible(row,code)));
  const trendRow = ui.date ? observed.find(row => row.date === ui.date) : observed.at(-1);
  if (trendRow && https(live.polls?.url)) {
    const known = codes.filter(code => visible(code) && eligible(trendRow,code));
    const chosen = selected ? known.filter(code => code === selected) : extreme(known,code => trendRow.shares[code]);
    if (chosen.length) {
      const who = chosen.join(' / '),value = trendRow.shares[chosen[0]];
      const card = add('opinion','trend','fact','Observerad 30-dagarstrend',`${who}: ${format(value)} %${selected ? '' : ' · högst punktestimat'}`,
        `${selected ? `${trendRow.houses[selected]} institut för ${selected}.` : `${known.length} av ${codes.filter(visible).length} valda partier har minst två institut detta datum.`} Lika vikt per institut; ingen prognos eller säkerställd ledning.`,
        `${scope} · ${liveAge(live.polls)}`,trendRow.date,[live.polls],'#poll-readout',`${trendRow.date}: ${who} ${format(value)} %${!fresh(live.polls) ? ' · äldre källsvar' : ''}`);
      compare(card,{key:'opinion',unit:'%',digits:1,
        rows:codes.map(party => ({party,value:eligible(trendRow,party) ? trendRow.shares[party] : null})),
        detail:'Samma observerade trenddatum och minst två institut per parti. Ordningen gäller punktestimat, inte statistiskt säkerställda skillnader eller en prognos.'});
    } else limit('opinion','missing-party',`${scope}: trendvärde saknas detta datum`,'Minst två institut krävs. Ett senare partivärde får inte blandas in i datumjämförelsen.','#poll-readout',trendRow.date,scope,[live.polls]);
    const baseline = elections.filter(row => row.date <= trendRow.date).at(-1);
    if (baseline) {
      const changes = known.filter(code => (!selected || code === selected) && percent(baseline.shares?.[code]))
        .map(code => ({code,value:trendRow.shares[code] - baseline.shares[code]}));
      const picks = selected ? changes : [...extreme(changes.filter(row => row.value > 0),row => row.value),...extreme(changes.filter(row => row.value < 0),row => row.value,false)].slice(0,2);
      picks.forEach(row => add('opinion',`trend-change-${row.code}`,row.value > 0 ? 'positive' : row.value < 0 ? 'negative' : 'fact','Trend jämfört med valresultat',
        `${row.code}: ${signed(row.value)} procentenheter mot valet ${baseline.year}`,
        `${format(baseline.shares[row.code],2)} % i valet → ${format(trendRow.shares[row.code])} % i trenden (${trendRow.houses[row.code]} institut). Olika mätmetoder; skillnaden är inte ett signifikansbesked.`,
        `${scope} · samma trenddatum · ${liveAge(live.polls)}`,`${baseline.date} → ${trendRow.date}`,
        [baseline.source,live.polls],'#selected-date-table'));
    }
  } else limit('opinion','trend','Ingen jämförbar trend i det valda datumurvalet','Senaste värdet per parti får inte kombineras till en rankning över olika datum.','#poll-source',ui.date,scope,[live.polls]);

  // Bind research to the exact current proposal, not a title/topic approximation.
  const policy = evidence?.party_policy,policyParties = list(policy?.parties);
  const research = evidence?.research;
  const matchesRef = ref => list(policyParties.find(p => p.code === ref.party)?.proposals).some(proposal =>
    proposal.title === ref.title && proposal.text === ref.text && proposal.source?.url === ref.source_url);
  const currentRefs = row => list(row.proposal_refs).filter(matchesRef);
  const researchRows = !errors.research && pastDay(research?.reviewed_at) ? list(research.records).filter(row =>
    ['supports','mixed','limited','against'].includes(row.assessment) && sources(row.studies).length &&
    (!list(row.proposal_refs).length || currentRefs(row).length)) : [];
  const policyCode = visible(filters.policyParty) ? filters.policyParty : selection[0] || null;
  const policyScope = policyCode ? `Dossier: ${name(policyCode)} · urval: ${shortScope}` : 'Alla partiers publicerade förslag';
  const policySelected = policyParties.filter(p => visible(p.code) && (!policyCode || p.code === policyCode));
  const proposals = policySelected.flatMap(p => list(p.proposals).map(proposal => ({...proposal,party:p.code})));
  if (proposals.length && pastDay(policy?.as_of)) {
    const lead = policyCode ? proposals[0] : null;
    add('party-policy','proposals','fact','Besked, inte genomförande',lead ? `${policyCode}: ${lead.title}` : `${proposals.length} förslag är inte ${proposals.length} fattade beslut`,
      lead ? lead.text : `Kurerade besked från ${policySelected.length} partier. Förslagslistor och registrerade handlingar besvarar olika frågor; antal är inte löftesuppfyllelse.`,
      `${policyScope} · ${review(policy.as_of)}`,lead?.source?.date || `Källurval ${policy.as_of}`,lead ? [lead.source] : [],'#policy-dossier',
      lead ? `${policyCode}: ${proposals.length} publicerade förslag · urval ${policy.as_of}` : `${proposals.length} förslag, inte beslut · urval ${policy.as_of}`);
    if (!errors.research && pastDay(research?.reviewed_at) && Array.isArray(research.records)) {
      const matched = proposals.filter(proposal => researchRows.some(row => list(row.proposal_refs).some(ref =>
        ref.party === proposal.party && ref.title === proposal.title && ref.text === proposal.text && ref.source_url === proposal.source?.url))).length;
      add('party-policy','proposal-research','fact','Exakt matchad forskningskontext',`${matched} av ${proposals.length} förslag har forskningskontext här`,
        'Bedömningarna gäller namngivna utfall, inte hela förslag eller partier. Resterande förslag är inte bedömda här, inte motbevisade.',
        policyScope,research.reviewed_at,[],'#policy-research');
    } else limit('party-policy','research-unavailable','Forskningstäckningen kan inte räknas','Forskningspaketet saknas eller är ogiltigt. Det betyder inte att förslagen har noll stöd.','#policy-research',policy.as_of,policyScope);
  }
  const term = state?.motions?.data?.terms?.['2026/27'];
  const motionRows = Object.entries(term?.by_party || {}).filter(([code,row]) => (!policyCode || code === policyCode) && count(row?.motion_count));
  if (motionRows.length && https(term.source_url)) {
    const total = motionRows.reduce((sum,[,row]) => sum + row.motion_count,0);
    add('party-policy','motions','fact','Registrerade förslag i riksdagen',`${total} klassificerade motionskrediter`,
      `${date(term.coverage?.scanned)} av ${date(term.coverage?.total)} dokument inventerade. ${term.coverage?.analytics_complete ? 'Klassificeringen är komplett.' : 'Klassificeringen är ofullständig: känd delmängd, inte all aktivitet.'} Ett flerpartidokument kan ge flera partikrediter; antal är inte inflytande.`,
      `${policyScope} · ${liveAge({...state.motions,fetched_at:term.fetched_at},21600)}`,'Riksmöte 2026/27',
      [{name:'Riksdagens motionsinventering',url:term.source_url,date:null}],'#policy-dossier');
  }

  const h = evidence?.history,hf = filters.history || {};
  const actorMatches = actors => list(actors).some(actor => visible(actor.party) &&
    (!hf.leader || hf.leader === 'all' || list(actor.people).some(person => `${actor.party}:${person}` === hf.leader)));
  if (!errors.history && pastDay(h?.reviewed_at)) {
    const records = list(h.records).filter(row => actorMatches(row.actors) && (!hf.domain || hf.domain === 'all' || row.domain === hf.domain) &&
      (!hf.level || hf.level === 'all' || list(row.levels).includes(hf.level)) && sources(row.sources).length)
      .sort((a,b) => b.year - a.year || text(b.sources?.[0]?.date).localeCompare(text(a.sources?.[0]?.date)));
    const record = records[0];
    if (record) {
      const recordScope = `${record.title} · ${record.place} · ${records.length} matchande exempel, senast beslutsår först · ${scope}`;
      [['positive','Belagd nytta eller uttrycklig avsikt'],['negative','Följd, avvägning eller kunskapslucka']].forEach(([field,label]) => {
        const value = text(record[field]),kind = field === 'positive' ?
          (/^(Utvärdering|Uppmätt(?: i försöket)?|Granskning|Direkt regelverkan):/.test(value) ? 'positive' : 'fact') :
          (/^(Inte utrett|Utvärderingsproblem)/.test(value) ? 'limit' : 'negative');
        const rest = value.slice(firstSentence(value).length).trim();
        add('history',`${record.id}-${field}`,kind,label,firstSentence(value),`${rest ? rest + ' ' : ''}${firstSentence(record.attribution)}`,
          recordScope,record.period,record.sources,'#history-records-title',`${record.year}: ${record.title.split(' · ')[0]} · daterat exempel`);
      });
    } else limit('history','no-records','Inget granskat beslut matchar filtren','Urvalet är inte en fullständig prestationshistorik. Parti-, ledar-, sakområdes- och nivåvalet behålls.','#history-records-title',h.reviewed_at,scope);
    const survey = h.perception;
    const people = list(survey?.people).filter(person => actorMatches([{party:person.party,people:[person.name]}]) && percent(person.high) && percent(person.low));
    if (people.length && sources(survey.sources).length) {
      const high = extreme(people,p => p.high),low = extreme(people,p => p.high,false);
      const card = add('history','trust','fact','Historiskt förtroende · namngivna personer',
        people.length === 1 ? `${people[0].name}: ${format(people[0].high,0)} % stort, ${format(people[0].low,0)} % litet` :
          `${high.map(p => p.name).join(' / ')} ${format(high[0].high,0)} % · ${low.map(p => p.name).join(' / ')} ${format(low[0].high,0)} %`,
        `${people.length === 1 ? 'Publicerade andelar, ingen beräknad restkategori.' : `Högst respektive lägst andel stort förtroende bland ${people.length} namngivna personer i samma mätning; inga säkerställda skillnader antas.`} En efterträdare ärver aldrig sin företrädares värde.`,
        `Novus · n=${date(survey.sample)} · ${scope}. Parti/person filtrerar, sakområde och nivå gör det inte.`,survey.period,survey.sources,'#history-perception-title');
      compare(card,{key:'trust',unit:'%',digits:0,rows:people.map(person => ({party:person.party,name:person.name,value:person.high})),
        detail:'Andel stort förtroende för namngivna personer i samma historiska mätning. Inte dagens partiledare per automatik; efterträdare ärver inte värden. Skillnader behöver inte vara statistiskt säkerställda.'});
    } else limit('history','missing-trust','Ingen mätning för vald person i urvalet','Inga siffror lånas från en föregångare. Förtroende är en uppfattning, inte ett personbetyg.','#history-perception-title',survey?.period,scope,survey?.sources);
  }

  const researchSelected = researchRows.filter(row => !filtered || currentRefs(row).some(ref => visible(ref.party)));
  const proposalScope = policyParties.filter(p => visible(p.code)).flatMap(p => list(p.proposals).map(proposal => ({party:p.code,proposal})));
  const coveredProposals = proposalScope.filter(({party,proposal}) => researchSelected.some(row => currentRefs(row).some(ref =>
    ref.party === party && ref.title === proposal.title && ref.text === proposal.text && ref.source_url === proposal.source?.url))).length;
  const assessment = {supports:'Stöd för avgränsat utfall',mixed:'Blandade resultat',limited:'Begränsat / indirekt underlag',against:'Talar emot antagen effekt'};
  const briefAssessment = {supports:'Stöd',mixed:'Blandat',limited:'Begränsat',against:'Talar emot'};
  if (researchSelected.length) {
    const support = researchSelected.find(row => row.assessment === 'supports');
    const caution = researchSelected.find(row => row.assessment === 'against') || researchSelected.find(row => row !== support);
    const picks = [...new Set([support || researchSelected.find(row => row !== caution),caution].filter(Boolean))];
    if (!picks.length) picks.push(researchSelected[0]);
    picks.slice(0,2).forEach(row => {
      // Read the current question and assessment; IDs never stand in for findings.
      const ref = currentRefs(row).find(ref => visible(ref.party));
      const current = ref ? `${ref.party}: ${ref.title}` : 'Separat lagfråga, inte tillskriven något parti';
      const studyYears = [...new Set(row.studies.flatMap(source => {
        const year = text(source.date).match(/^\d{4}/)?.[0] || text(source.name).match(/\b(?:19|20)\d{2}\b/)?.[0];
        return year ? [year] : [];
      }))].sort();
      const heading = text(row.title) || text(row.outcome) || 'Forskningsfråga';
      add('policy-research',row.id,row.assessment === 'supports' ? 'positive' : row.assessment === 'against' ? 'negative' : row.assessment === 'limited' ? 'limit' : 'fact',
        assessment[row.assessment],heading,`${text(row.finding)} ${text(row.applicability)}`,
        `${current} · Bedömt utfall: ${row.outcome}`,`Historiska studier ${studyYears.join(', ') || 'med årtal i underlaget'} · ${review(research.reviewed_at)}`,
        [...row.studies,...list(row.policy_sources).slice(0,2)],ref ? `#research-entry-${row.id}-${row.proposal_refs.indexOf(ref)}` : '#research-title',
        `${heading} · ${briefAssessment[row.assessment]} · ${studyYears.join('/') || 'historiska studier'}`);
    });
  }
  if (!errors.research && pastDay(research?.reviewed_at) && proposalScope.length) {
    add('policy-research','coverage','fact','Granskningens räckvidd',`${coveredProposals} av ${proposalScope.length} förslag har exakt forskningskoppling`,
      `${researchSelected.length} olika forskningsnotiser i detta urval. Ej granskat betyder inte motbevisat. Stöd gäller bara det angivna utfallet; inga partipoäng summeras.`,
      `${scope} · tabell och notiser följer partifiltret`,research.reviewed_at,[],'#research-title');
  }

  const integrity = evidence?.integrity,inf = filters.integrity || {};
  if (!errors.integrity && pastDay(integrity?.reviewed_at)) {
    const query = text(inf.search).trim().toLocaleLowerCase('sv');
    const cases = list(integrity.cases).filter(item => matchesParties(item.parties) &&
      (!inf.level || inf.level === 'all' || inf.level === item.level) && (!inf.category || inf.category === 'all' || inf.category === item.category) &&
      (!inf.legal || inf.legal === 'all' || inf.legal === item.legal_status) && (!query ||
        [item.title,item.place,item.period,item.party_context,item.summary,item.accountability,item.response,item.outcome,...list(item.parties).map(code => `${code} ${name(code)}`)]
          .join(' ').toLocaleLowerCase('sv').includes(query))).sort((a,b) => text(b.status_date).localeCompare(text(a.status_date)) || text(a.id).localeCompare(text(b.id)));
    if (!cases.length) limit('integrity','no-cases','Inga granskade ärenden i valt urval','En registerlucka eller ett filterresultat är inte ett rent register och säger inte att problem saknas.','#integrity-coverage',integrity.reviewed_at,scope);
    // Lead with the distribution, not the newest single case: one party's ruling is not the section's headline.
    const convictions = cases.filter(item => item.legal_status === 'convicted').length,oversights = cases.filter(item => item.legal_status === 'oversight').length;
    const card = add('integrity','coverage','fact','Unika ärenden, inte ett korruptionsmått',`${cases.length} av ${list(integrity.cases).length} registerärenden matchar`,
      'Efter partival, sökning och menyfilter. Delade ärenden räknas en gång här och en gång per berört parti i den filtrerade partitabellen.',
      `${scope} · kurerat urval, inte alla svenska ärenden`,integrity.reviewed_at,[],'#integrity-cases',
      `Fällande dom i ${convictions} av ${cases.length} · tillsynskritik i ${oversights}`);
    ['scrutiny','convicted','oversight'].forEach(status => compare(card,{key:status,unit:'ärenden',digits:0,positiveOnly:true,
      period:`Register granskat ${integrity.reviewed_at} · ärenden från flera år, rättsläge per källdatum`,
      rows:codes.map(party => ({party,value:cases.some(item => item.parties.includes(party)) ?
        cases.filter(item => item.parties.includes(party) && (status === 'scrutiny' || item.legal_status === status)).length : null})),
      href:'#integrity-toplist-title',sources:cases.filter(item => status === 'scrutiny' || item.legal_status === status).flatMap(item => item.sources),
      detail:`${status === 'scrutiny' ? 'Alla unika registerärenden räknas: även misstankar, avslutade fall och granskningar utan kritik. Upprepning är en signal att läsa vidare, inte ett skuldbevis.' : status === 'convicted' ? 'Fällande domar enligt respektive källdatum; oavgjorda ärenden ger ingen placering.' : 'Formell tillsyns- och granskningskritik, inte brottmålsdomar.'} Urvalet är ojämnt och inte heltäckande. Det mäter inte sannolikheten för korruption; noll ger inget rent betyg.`}));
    if (cases.length) {
      const conviction = cases.find(item => item.legal_status === 'convicted');
      const acquittal = cases.find(item => item.legal_status === 'acquitted');
      const picks = [...new Set([conviction || cases[0],acquittal || cases.find(item => item !== (conviction || cases[0]))].filter(Boolean))];
      const legal = {convicted:'Fällande dom',acquitted:'Friande dom',closed:'Nedlagd förundersökning',oversight:'Tillsyns- / granskningskritik',reviewed_clear:'Granskat utan kritik i dessa delar',not_established:'Inte rättsligt fastställt här',investigating:'Utredning enligt källan',charged:'Åtal enligt källan'};
      picks.forEach(item => add('integrity',item.id,'fact',legal[item.legal_status] || 'Daterat rättsläge',item.title,
        `${firstSentence(item.legal_summary)} ${firstSentence(item.outcome)}`,
        `${item.parties.join('/')} vid händelsen · ${item.place} · ${item.period}. Inte ett moraliskt frikännande eller kollektiv skuld.`,
        `Rättsläge i källan ${item.status_date}`,item.sources,`#ansvarsarende-${item.id}`,
        `${item.parties.join('/')}: ${legal[item.legal_status] || 'Rättsläge'} · ${item.status_date}`));
    }
  }

  const economy = evidence?.economy;
  if (!errors.economy && pastDay(economy?.reviewed_at)) {
    const groups = list(economy.parties).filter(row => visible(row.party) && row.year === economy.year && row.comparison_scope === 'central_party' && number(row.group_equity_sek) && sources(row.sources).length)
      .sort((a,b) => b.group_equity_sek - a.group_equity_sek || a.party.localeCompare(b.party));
    const group = groups[0];
    if (group) {
      const card = add('economy','group-scope','fact','Redovisat koncernkapital',
      `${group.party}: ${format(group.group_equity_sek / 1e6,1)} mkr`,
      `${number(group.equity_sek) ? `Riksorganisationens eget kapital är ${format(group.equity_sek / 1e6,1)} mkr. ` : ''}Koncernen inkluderar moderorganisationen och konsoliderade dotterbolag. Beloppen ska inte läggas ihop; saknade koncernuppgifter är inte noll.`,
      `${group.party} · bokfört kapital, inte total marknadsförmögenhet`,economy.year,group.sources,'#group-equity-comparison-title',
      `${economy.year}: ${group.party} ${format(group.group_equity_sek / 1e6,1)} mkr · koncernkapital`);
      compare(card,{key:'group-equity',unit:'kr',digits:0,scale:'equity',
        rows:codes.map(party => ({party,value:groups.find(row => row.party === party)?.group_equity_sek ?? null})),
        scope:`Koncernbokslut ${economy.year} · ${review(economy.reviewed_at)}`,
        sources:groups.flatMap(row => row.sources),
        detail:'Konsoliderat bokfört eget kapital för samma år. Riksorganisationen ingår redan. Inte total marknadsförmögenhet; saknade koncernuppgifter får ingen placering.'});
    }
    const known = list(economy.parties).filter(row => row.year === economy.year && row.comparison_scope === 'central_party' && number(row.equity_sek) && sources(row.sources).length)
      .sort((a,b) => b.equity_sek - a.equity_sek || a.party.localeCompare(b.party));
    const chosen = known.find(row=>visible(row.party));
    const comparisonScope = `Riksorganisationens centrala juridiska person · ${scope}. Placeringen avser hela källurvalets ${known.length} jämförbara organisationer.`;
    if (chosen) {
      const rank = 1 + known.filter(row => row.equity_sek > chosen.equity_sek).length;
      const tied = known.filter(row => row.equity_sek === chosen.equity_sek).length > 1;
      const card = add('economy','equity','fact','Bokfört eget kapital',`${chosen.party}: ${format(chosen.equity_sek / 1e6,1)} mkr`,
        `${format(chosen.equity_sek,0)} kronor. ${tied ? 'Delad plats' : 'Plats'} ${rank} bland de ${known.length} jämförbara centralorganisationerna. Inte partiets totala förmögenhet eller politiska genomslag.`,
        comparisonScope,economy.year,chosen.sources,'#equity-title',`${economy.year}: ${chosen.party} ${format(chosen.equity_sek / 1e6,1)} mkr · centralt kapital`);
      compare(card,{key:'equity',unit:'kr',digits:0,scale:'equity',
        rows:codes.map(party => ({party,value:known.find(row => row.party === party)?.equity_sek ?? null})),
        sources:known.flatMap(row => row.sources),
        detail:'Samma år och central juridisk person. Placering efter exakt bokfört eget kapital, inte avrundade tal. Koncernkapital adderas inte.'});
      const other = known.find(row => row.party !== chosen.party && visible(row.party));
      if (other) add('economy','equity-gap','fact','Skillnad med samma redovisningsomfattning',
        `${chosen.party} − ${other.party}: ${signed(chosen.equity_sek - other.equity_sek,0)} kr`,
        `${chosen.party}: ${format(chosen.equity_sek,0)} kr; ${other.party}: ${format(other.equity_sek,0)} kr. Samma bokslutsår och centralpartiomfattning. Koncernkapital adderas inte.`,
        comparisonScope,economy.year,[...chosen.sources,...other.sources],'#economy-wealth');
    } else limit('economy','missing-account',`${selected || 'Partierna'}: jämförbart kapital saknas`,'Okänt belopp eller annan redovisningsomfattning får ingen placering, inte noll kronor.','#economy-wealth',economy?.year,scope,list(economy.parties).find(row => row.party === selected)?.sources);
    if (!group && known.length < list(economy.parties).length) limit('economy','account-coverage',
      `${known.length} av ${list(economy.parties).length} bokslut kan jämföras`,
      'Partier utan jämförbart kapital kan inte placeras som rikare eller fattigare. Ingen helhetsförmögenhet skattas.','#economy-wealth',economy.year,'Alla partier');
  }
  const pay = economy?.pay;
  if (!errors.pay && result.economy.length && Array.isArray(pay?.leaders)) {
    const totals = pay.leaders.map(row => ({party:row.party,name:row.name,total:row.current_reported_total || row.reported_total || (row.basis === 'exact_total' ? row : null)}));
    const dates = [...new Set(totals.filter(row => pastDay(row.total?.as_of) && number(row.total?.monthly_sek) && sources(row.total?.sources).length).map(row => row.total.as_of))].sort().reverse();
    const common = dates.find(day => totals.filter(row => row.total?.as_of === day).length >= 2);
    if (common) {
      const comparable = totals.filter(row => row.total?.as_of === common);
      compare(result.economy[0],{key:'pay',unit:'kr/mån',digits:0,period:common,
        rows:totals.map(row => ({party:row.party,name:row.name,value:row.total?.as_of === common ? row.total.monthly_sek : null})),
        sources:comparable.flatMap(row => row.total.sources),href:'#economy-pay',
        scope:`${comparable.length} av ${totals.length} namngivna företrädare · samma rapportdatum · historiska belopp`,
        detail:'Publicerade bruttolöneuppgifter, inte dagens garanterade löner. Senaste gemensamma rapportdatum med minst två belagda uppgifter används. En senare ensampost blandas inte in; okända partitillägg blir inte noll. Två språkrör redovisas var för sig och komponenter summeras inte igen.'});
    }
  }

  const dimension = filters.voterDimension || 'income';
  const voters = dimension === 'income' ? evidence?.voters : evidence?.voter_demographics?.[dimension];
  const dimensionLabel = {income:'inkomst',education:'utbildning',occupation:'yrkesgrupp',employment:'sysselsättning'}[dimension] || dimension;
  if (!errors.voters && pastDay(voters?.reviewed_at) && ['support_within_income','support_within_group'].includes(voters?.measure) && sources(voters.sources).length) {
    const groups = list(voters.groups),voterCodes = codes.filter(visible);
    const voterScope = `Partisympati inom respektive ${dimensionLabel}grupp, inte gruppens andel av ett partis väljare. ${scope}.`;
    const uncertainty = (group,code) => number(group.margins?.[code]) ? `± ${format(group.margins[code])} procentenheter` : 'felmarginal saknas';
    const period = voters.period;
    if (selected) {
      const valid = groups.filter(group => percent(group.values?.[selected]));
      [true,false].forEach((high,index) => {
        const extremes = extreme(valid,group => group.values[selected],high);
        if (!extremes.length || (index === 1 && valid.length < 2)) return;
        const group = extremes[0];
        add('voters',high ? 'higher' : 'lower','fact',high ? 'Högst publicerat punktestimat för valt parti' : 'Lägst publicerat punktestimat för valt parti',
          `${selected}: ${format(group.values[selected])} %`,`${group.label}${extremes.length > 1 ? ` (delat värde i ${extremes.length} grupper)` : ''} · ${uncertainty(group,selected)}. Skillnader mellan grupper är inte automatiskt statistiskt säkerställda.`,
          voterScope,period,voters.sources.slice(0,2),'#voter-economics',`${selected}: ${format(group.values[selected])} % som ${high ? 'högst' : 'lägst'} · ${text(period).split(';')[0].split(' · ')[0]}`);
      });
    } else {
      const measured = groups.filter(group => voterCodes.filter(code => percent(group.values?.[code])).length >= 2);
      const wins = voterCodes.map(code => ({code,count:measured.filter(group => percent(group.values[code]) && group.values[code] === Math.max(...voterCodes.map(c => group.values[c]).filter(percent))).length}));
      const leaders = extreme(wins,row => row.count).filter(row => row.count > 0);
      if (leaders.length) add('voters','group-pattern','fact','Mönster i publicerade punktestimat',
        `${leaders.map(row => row.code).join('/')} högst i ${leaders[0].count} av ${measured.length} grupper`,
        `Högst eller delat högst bland publicerade skattningar för de ${voterCodes.length} valda partierna, grupp för grupp. Inte säkerställda ledningar, faktiskt röstande eller en beskrivning av enskilda väljare.`,
        voterScope,period,voters.sources.slice(0,2),'#voter-economics',`${leaders.map(row => row.code).join('/')} högst i ${leaders[0].count}/${measured.length} grupper · ${text(period).split(';')[0].split(' · ')[0].toLocaleLowerCase('sv')}`);
      const group = measured.at(-1);
      if (group) {
        const ranked = voterCodes.filter(code => percent(group.values[code])).sort((a,b) => group.values[b] - group.values[a]);
        const a = ranked[0],b = ranked[1];
        add('voters','same-group','fact','Två största punktestimat i samma grupp',`${a} ${format(group.values[a])} % · ${b} ${format(group.values[b])} %`,
          `${group.label}: ${a} ${uncertainty(group,a)}; ${b} ${uncertainty(group,b)}. ${format(group.values[a] - group.values[b])} procentenheters skillnad är inte i sig ett signifikansbesked.`,
          voterScope,period,voters.sources.slice(0,2),'#voter-economics');
      }
    }
    const cells = groups.length * voterCodes.length,missing = groups.reduce((sum,group) => sum + voterCodes.filter(code => !percent(group.values?.[code])).length,0);
    if (missing) limit('voters','missing-cells',`${missing} av ${cells} celler saknar publicerad skattning`,
      'Saknat värde kan bero på osäkerhet, sekretess eller bortfall; det är inte noll stöd. Grupperna normaliseras inte.','#voter-economics',period,voterScope,voters.sources.slice(0,2));
  }

  const rule = context?.rules,threshold = rule?.threshold;
  if (count(threshold) && threshold > 0 && https(rule?.source?.url)) {
    add('power','rule','fact','Negativ parlamentarism',`${threshold} nej fäller – ${threshold} ja krävs inte`,
      'Avstående är inte ett nej. Partiernas storlek och uttryckliga röster måste skiljas från antaganden om samarbete.',
      `Hela riksdagen · RF 6 kap. 4 § · ${review(context.as_of)}`,'Gällande regel enligt källan',[rule.source],'#vote-title');
    if (completeSeats(seats)) {
      const seatTotal = seatSum(seats), vacant = 349 - seatTotal;
      const totals = {yes:0,no:0,abstain:0,unset:0};
      Object.entries(seats).forEach(([code,value]) => { totals[['yes','no','abstain'].includes(ui.votes?.[code]) ? ui.votes[code] : 'unset'] += value; });
      const anyChoice = totals.unset < seatTotal;
      if (anyChoice) {
        const complete = totals.unset === 0,rejected = totals.no >= threshold;
        add('power','simulation','fact','Din beräkning · inga röstavsikter',
          complete ? `${totals.no} nej: förslaget ${rejected ? 'förkastas' : 'godkänns'} i modellen` : `${totals.no}–${totals.no + totals.unset} möjliga nej i ditt urval`,
          complete ? `${rejected ? totals.no - threshold + 1 : threshold - totals.no} individuella byten mellan nej och icke-nej skulle ändra utfallet. Ja ${totals.yes}; avstår ${totals.abstain}${vacant ? `; vakant ${vacant}` : ''}.` :
            `${totals.unset} av ${seatTotal} tjänstgörande mandat har ingen vald röst. Inget färdigt godkännande antas.`,
          `Alla partier, oberoende av partival · enhetliga partiröster och ${seatTotal} tjänstgörande${vacant ? ` (${vacant} vakant av 349)` : ''} · ${liveAge(live.riksdag)}`,
          'Simulering med daterad mandatlista',[live.riksdag,rule.source],'#vote-result');
      } else {
        const scenario = state?.scenarios;
        if (!scenario?.error && scenario?.proposal_status === 'scheduled' && fresh(live.riksdag) &&
          count(scenario.combinations) && scenario.combinations > 0 && count(scenario.passing) && count(scenario.rejecting) &&
          scenario.passing + scenario.rejecting === scenario.combinations && count(scenario.min_no) && count(scenario.max_no) &&
          scenario.min_no <= scenario.max_no && scenario.max_no <= 349 && text(scenario.candidate).trim() &&
          scenario.candidate === context?.declared_stances?.candidate && pastDay(context?.declared_stances?.as_of)) {
          add('power','scenarios','fact','Källbelagda besked och okända röster',`${scenario.min_no}–${scenario.max_no} möjliga nej`,
            `${scenario.passing} av ${scenario.combinations} enumererade kombinationer godkänner; ${scenario.rejecting} förkastar. Kombinationer är inte sannolikheter. Kandidat: ${scenario.candidate || 'ej verifierad'}.`,
            `Alla partier · enhetliga partiröster · ${review(context?.declared_stances?.as_of, 7)} · ${liveAge(live.riksdag)}`,
            context?.declared_stances?.as_of,[rule.source],'#wildcard-scenarios');
        } else limit('power','scenario-gap','Inget aktuellt källscenario kan beläggas','Välj egna röster i räknaren. Ett regeringsförslag eller gammalt röstbesked är inte ett aktuellt stödbevis.','#vote-title',context?.declared_stances?.as_of,'Alla partier');
      }
    }
  }
  const votes = new Map();
  list(context?.timeline).filter(row => row.kind === 'vote' && !row.scheduled && pastDay(row.date) && completeVote(row.totals) && https(row.source?.url))
    .forEach(row => votes.set(`${row.date}:${row.candidate || ''}`,row));
  list(live.votes?.data?.pm_votes).filter(row => pastDay(row.date) && completeVote(row.totals) && https(row.source_url))
    .forEach(row => votes.set(`${row.date}:${row.candidate || ''}`,{...row,source:{name:'Registrerad statsministerprövning',url:row.source_url,date:row.date}}));
  const lastVote = [...votes.values()].sort((a,b) => a.date.localeCompare(b.date)).at(-1);
  if (lastVote && count(threshold)) add('power','recorded-vote','fact','Senast registrerade prövning i underlaget',
    `${lastVote.totals.no} nej av 349 platser · ${lastVote.totals.no >= threshold ? 'förkastat' : 'godkänt'} förslag`,
    `${lastVote.candidate || 'Kandidat ej primärverifierad'}: ja ${lastVote.totals.yes}, avstår ${lastVote.totals.abstain}, frånvarande ${lastVote.totals.absent}. Ett godkänt förslag verifierar inte i sig en tillträdd regering.`,
    'Hela kammaren, inte enbart markerat parti',lastVote.date,[lastVote.source],'#timeline');

  const cabinet = context?.cabinet;
  const ministerSource = live.ministers;
  const liveActive = list(ministerSource?.data?.active_ministers);
  const cabinetList = liveActive.length ? liveActive.map(row => ({party:row.party,department:row.active_departments?.[0]?.organ_kod || ''})) : list(cabinet?.ministers);
  const cabinetParties = liveActive.length ? [...new Set(liveActive.map(row => row.party).filter(Boolean))] : list(cabinet?.coalition_parties);
  if (cabinetList.length) {
    const byParty = cabinetParties.map(code => [code,cabinetList.filter(row => row.party === code).length]).filter(([,n]) => n > 0).sort((a,b) => b[1] - a[1]);
    const deptCount = liveActive.length ? new Set(liveActive.map(row => row.active_departments?.[0]?.organ_kod || row.active_departments?.[0]?.department).filter(Boolean)).size : list(cabinet?.departments).length;
    const partyShare = selected ? cabinetList.filter(row => row.party === selected).length : null;
    const cabinetRefs = liveActive.length && https(ministerSource?.url) ? [ministerSource] : [cabinet?.source,cabinet?.party_source].filter(Boolean);
    const cabinetCard = add('cabinet','composition','fact',selected ? `${name(selected)} i regeringen` : 'Statsrådsfördelning',
      selected ? `${partyShare} av ${cabinetList.length} statsråd${partyShare ? '' : ' (ingår inte i regeringen)'}` : `${cabinetList.length} statsråd i ${deptCount} departement`,
      `${byParty.map(([code,n]) => `${code} ${n}`).join(' · ')}. ${liveActive.length ? liveAge(ministerSource,3600) : `Daterat tillkännagivande (${date(cabinet?.announced_at)}).`}`,
      selected ? `${name(selected)} · ${cabinet?.name || 'Regeringen'}` : `${cabinet?.name || 'Regeringen'} · ${cabinetParties.join(', ')}`,
      liveActive.length ? time(ministerSource.fetched_at) : date(cabinet?.announced_at),cabinetRefs,'#cabinet-overview',
      selected ? `${selected}: ${partyShare}/${cabinetList.length} statsråd` : `${cabinetList.length} statsråd · ${byParty.map(([c,n]) => `${c} ${n}`).join(', ')}`);
    compare(cabinetCard,{key:'cabinet-ministers',unit:'statsråd',digits:0,
      rows:codes.map(code => ({party:code,value:cabinetList.filter(row => row.party === code).length})),
      detail:'Antal statsråd per parti i regeringen. Antal poster är inte samma sak som riksdagsmandat.'});
    if (seatValues && cabinetParties.length) {
      const coalSeats = cabinetParties.reduce((sum,code) => sum + (count(seatValues[code]) ? seatValues[code] : 0),0);
      add('cabinet','parliamentary-base','fact','Regeringspartiernas mandat i riksdagen',
        `${coalSeats} av 349 mandat (${coalSeats >= 175 ? 'majoritetsregering' : 'minoritetsregering'})`,
        `${cabinetParties.map(code => `${code} ${seatValues[code] ?? '–'}`).join(' · ')}. ${coalSeats < 175 ? 'Minst 175 nej krävs vid statsministeromröstning eller misstroendeförklaring; budget- och lagbeslut kräver stöd i kammaren.' : 'Regeringspartierna samlar egen majoritet i kammaren.'}`,
        `${cabinetParties.join(' + ')} · ${seatValues === seats ? liveAge(live.riksdag) : `valet ${seatElection?.year}`}`,
        seatValues === seats ? time(live.riksdag.fetched_at) : date(seatElection?.date),
        seatValues === seats ? [live.riksdag] : [seatElection?.source].filter(Boolean),'#cabinet-overview');
    }
    if (!liveActive.length) {
      limit('cabinet','register-sync',
        ministerSource?.error ? 'Riksdagens personregister kunde inte hämtas' : 'Riksdagens departementsregister visar ännu 0 aktiva statsråd',
        ministerSource?.error ? 'Kurerad ministerförteckning från Regeringskansliet visas. Biografier och ersättare kan saknas tills källan svarar.' : 'Under ett regeringsskifte kan nya statsrådsuppdrag dröja i Riksdagens öppna data. Listan visar Regeringskansliets tillkännagivande berikat med matchade personposter.',
        '#cabinet-sources-disclosure',live.ministers?.fetched_at ? time(live.ministers.fetched_at) : date(cabinet?.verified_at),
        `${cabinet?.name || 'Regeringen'} · registerstatus`,cabinetRefs);
    }
  } else limit('cabinet','missing-cabinet','Regeringsunderlag saknas','Varken aktiva statsrådsposter i Riksdagens register eller en verifierad ministerförteckning finns tillgängliga.','#cabinet-sources-disclosure');

  const cohesion = live.votes?.data;
  const comparable = Object.entries(cohesion?.parties || {}).filter(([code,row]) => visible(code) && codes.includes(code) &&
    count(row?.deviations) && count(row?.comparable_cast) && row.deviations <= row.comparable_cast);
  const cast = comparable.reduce((sum,[,row]) => sum + row.comparable_cast,0),deviations = comparable.reduce((sum,[,row]) => sum + row.deviations,0);
  if (cast > 0 && https(live.votes?.url)) add('wildcards','deviations','fact','Registrerade kammarröster',`${deviations} av ${format(cast,0)} röster avvek (${format(100 * deviations / cast)} %)`,
    'Avvikelse från partiets entydigt vanligaste avgivna röst. Frånvaro och grupper utan entydig vanligaste röst ingår inte i nämnaren; detta är inte ett konflikts- eller lojalitetsbetyg.',
    `${scope} · ${date(cohesion.covered_votes)} av ${date(cohesion.total_votes)} omröstningar · ${liveAge(live.votes)}`,
    `${date(cohesion.from)}–${date(cohesion.to)} · ${date(cohesion.riksmote)}`,[live.votes],'#cohesion-cards',
    `${deviations}/${format(cast,0)} avvikande röster · till ${date(cohesion.to)}`);
  const dissent = list(context?.party_statuses).filter(p => visible(p.party)).flatMap(p => list(p.dissent));
  const official = dissent.filter(row => row.evidence_level === 2 && pastDay(row.report_date) && sources(row.sources).length).sort((a,b) => b.report_date.localeCompare(a.report_date))[0];
  if (official) add('wildcards','official-dissent','fact','Officiellt besked om intern oenighet',`${official.party}: ett dokumenterat, icke enhälligt besked`,
    `${firstSentence(official.text)} ${firstSentence(official.limitation)}`,`${scope} · inte en kammaromröstning`,official.report_date,official.sources,`#cohesion-${official.party}`);
  else limit('wildcards','dissent-gap','Ingen officiellt belagd oenighetspost i urvalet','Det betyder inte att motsättningar saknas. Medieuppgifter, interna beslut och kammarröster hålls isär.','#cohesion-cards',context?.as_of,scope);
  if (Array.isArray(state?.split_signals?.items)) {
    const signals = state.split_signals.items.filter(row => matchesParties(row.parties));
    add('wildcards','headline-signals','limit','Obekräftade textträffar',`${signals.length} ${signals.length === 1 ? 'rubrik matchar' : 'rubriker matchar'} ett partisprickemönster`,
      'Faktiska partitaggar och signalord, inte verifierade konflikter eller individuella röstbesked. Även signallistan följer partifiltret.',
      `${scope} · insamlingsarkivet, inte all rapportering`,`Arkiv från ${time(state?.archive?.started_at)}`,[],'#split-signals');
  }

  const talman = evidence?.talman,person = talman?.person;
  // This known report has no structured actor field. Never attach it to a successor.
  const speakerPoll = person?.name === 'Andreas Norlén' ? list(talman.polls).find(p => p.id === 'infostat-talman-2026-11') : null;
  const good = speakerPoll?.groups?.find(row => row.group === 'Samtliga svarande' && row.measure === 'Bra betyg');
  const bad = speakerPoll?.groups?.find(row => row.group === 'Samtliga svarande' && row.measure === 'Dåligt betyg');
  if (speakerPoll && percent(good?.value) && percent(bad?.value) && https(speakerPoll.source?.url)) {
    add('talman','rating','fact','Infostats publicerade talmansbetyg',`${format(good.value)} % bra · ${format(bad.value)} % dåligt`,
      'Gäller hanteringen av regeringsbildningen. Snabbmätning, inte ett neutralitetsmått. Exakt aktörsfråga och beställare är inte publicerade; inga partisympatigrupper jämförs.',
      `Samtliga svarande · n=${date(speakerPoll.sample)} · partival filtrerar inte mätningen`,speakerPoll.fieldwork,[speakerPoll.source],'#talman-polls',
      `${format(good.value)} % bra betyg · ${speakerPoll.fieldwork}`);
  } else limit('talman','rating-gap','Ingen säkert personkopplad talmansmätning','En tidigare talmans värde kopplas aldrig automatiskt till den namngivna talmannen.','#talman-polls',talman?.verified_at,'Talmansrollen, oberoende av partival');
  if (person && https(person.source?.url)) add('talman','election','fact','Dokumenterat talmansval',
    `${person.name}${count(person.terms) ? ` · vald för ${person.terms}:e mandatperioden` : ''}`,
    text(person.vote_result),'Sluten omröstning · inga individuella röster härleds',person.elected_on,[person.source],'#talman-identity');
  const role = list(talman?.role).find(row => text(row.text).includes('deltar inte i kammarens omröstningar'));
  if (role) add('talman','role','fact','Formell roll, inte ett omdöme','Talmannen deltar inte i kammarens omröstningar',
    role.text,`${role.reference} · ${review(talman.verified_at)}`,'Regel enligt angivna lagrum',[role.source,role.additional_source],'#talman-role');

  // Feed counts use the same party tags and per-outlet cap as applyNewsFilter().
  const outletNames = {svt:'SVT',sr:'Ekot',dn:'DN',svd:'SvD',ab:'Aftonbladet',ex:'Expressen',altinget:'Altinget',sydsvenskan:'Sydsvenskan'};
  const outlets = Object.entries(outletNames).filter(([key]) => Array.isArray(live[key]?.data?.items));
  const items = outlets.flatMap(([key]) => live[key].data.items.map(item => ({...item,source:key})));
  const matching = items.filter(item => matchesParties(item.parties));
  const shown = outlets.reduce((sum,[key]) => sum + Math.min(25,matching.filter(item => item.source === key).length),0);
  if (outlets.length) {
    add('news','feed-count','fact','Observerade politikrubriker',
      filtered ? `${matching.length} av ${items.length} rubrikposter nämner ${shortScope}` : `${items.length} rubrikposter i ${outlets.length} tillgängliga flöden`,
      `${shown} listas efter gränsen 25 per redaktion; fem per redaktion syns direkt. ${outlets.map(([key,name]) => `${name}: ${matching.filter(item => item.source === key).length}`).join(' · ')}. Samma nyhet kan förekomma hos flera redaktioner.`,
      `${scope} · aktuellt insamlade flöden, inte hela mediebevakningen`,outlets.map(([key,name]) => `${name}: ${liveAge(live[key])}`).join(' · '),
      outlets.map(([key]) => live[key]),'#news-data',
      `${shown} listade rubriker · ${shortScope}${outlets.some(([key]) => !fresh(live[key])) ? ' · äldre/ej aktuella källsvar' : ''}`);
    if (!filtered && items.length) {
      const mentions = codes.map(code => ({code,count:items.filter(item => list(item.parties).includes(code)).length}));
      const most = extreme(mentions,row => row.count);
      if (most[0]?.count > 0) add('news','mentions','fact','Synlighet, inte ton eller sanningshalt',
        `${most.map(row => row.code).join('/')} nämns i ${most[0].count} av ${items.length} rubrikposter`,
        `${format(100 * most[0].count / items.length)} % av politikrubrikerna i de tillgängliga flödena. Flera partier kan nämnas i samma rubrik; oklassificerade rubriker ingår i nämnaren.`,
        `Alla partier · ${outlets.map(([,name]) => name).join(', ')} · samma feedurval, inte arkivandelar`,
        `Hämtningar ${outlets.map(([key]) => date(live[key].fetched_at).slice(0,10)).filter((value,index,array) => array.indexOf(value) === index).join(', ')}`,
        [],'#news-data');
    }
    const published = matching.filter(item => Number.isFinite(timestamp(item.published_at)) && (!number(now) || timestamp(item.published_at) <= now))
      .sort((a,b) => timestamp(a.published_at) - timestamp(b.published_at));
    const newest = published.at(-1);
    if (newest) add('news','newest','fact','Senast publicerat i feedurvalet',`${outletNames[newest.source]} · ${time(newest.published_at)}`,
      `${newest.title}. ${published.length} av ${matching.length} matchande poster har giltig publiceringstid. Nyast betyder inte viktigast eller mest tillförlitligt.`,
      `${scope} · rubrikmetadata, inte kontroll av artikelns innehåll`,newest.published_at,
      [{name:'Originalrubrik',url:newest.url,date:newest.published_at}],'#news-data');
    else limit('news','no-publication','Ingen daterad matchande rubrik','Tomt partiurval eller saknad publiceringstid säger inget om all rapportering.','#news-data',state?.updated_at,scope);
  }

  const automatic = Object.entries(live);
  if (automatic.length) {
    const ready = automatic.filter(([,source]) => fresh(source)).length;
    const dated = automatic.map(([,source]) => timestamp(source.fetched_at)).filter(Number.isFinite);
    add('method','freshness',ready === automatic.length ? 'fact' : 'limit','Automatiska källors aktualitet',
      connected ? `${ready} av ${automatic.length} källsvar är färska och felfria` : 'Lokalt källsvar kunde inte verifieras',
      'Varje källa prövas mot sin egen giltighetstid. Ny hämtning är inte ett nytt mättillfälle; vid källfel kan äldre data finnas kvar.',
      'Alla automatiska källor · partival påverkar inte kontrollen',
      dated.length ? `Hämtningar ${time(new Date(Math.min(...dated)).toISOString())}–${time(new Date(Math.max(...dated)).toISOString())}` : 'Hämtningstider saknas',
      [],'#source-list');
  }
  const curated = [['Regeringskontext',context?.as_of],['Partiförslag',policy?.as_of],['Historik',h?.reviewed_at],['Forskning',research?.reviewed_at],
    ['Ansvarsregister',integrity?.reviewed_at],['Bokslut',economy?.reviewed_at],['Väljargrupper',voters?.reviewed_at],['Talmannen',talman?.verified_at]];
  const datedCurated = curated.filter(([,value]) => pastDay(value)).sort((a,b) => a[1].localeCompare(b[1]));
  if (datedCurated.length) add('method','manual-dates','fact','Manuell granskning och observationsår',
    `Äldsta paketgranskning: ${datedCurated[0][1]}`,
    `${datedCurated.filter(([,value]) => value === datedCurated[0][1]).map(([label]) => label).join(', ')}. ${datedCurated.length} av ${curated.length} manuella paket har giltigt granskningsdatum. Historiska studiers årtal ändras inte av en ny kontroll.`,
    'Alla paket · insamlingsknappen söker inte nya bokslut, ansvarsärenden eller effektstudier',review(datedCurated[0][1]),[],'#source-list');

  const promises = evidence?.promises;
  if (promises && Array.isArray(promises.cases) && promises.cases.length) {
    const visibleCases = promises.cases.filter(c => visible(c.party));
    const single = list(promises.research_findings).find(r => r.id === 'sweden-single-party');
    const coal = list(promises.research_findings).find(r => r.id === 'sweden-coalition');
    const voter = list(promises.research_findings).find(r => r.id === 'voter-perception');
    if (single && coal && voter) {
      add('promises','research','fact','Uppmätt uppfyllelse vs väljartro',
        `${single.value} % enpartiregering · ${coal.value} % koalition · ${voter.value} % väljartro`,
        'Svenska regeringar infriar flertalet testbara vallöften, men koalitioner kräver kompromisser och endast en liten andel väljare tror att löften oftast hålls (löftesparadoxen).',
        'Statsvetenskaplig forskning (AJPS 2017 & SOM-institutet) · partival filtrerar inte forskningen',
        '1994–2006 / SOM',[single.source,voter.source],'#promises-research',
        `${single.value} % enparti · ${coal.value} % koalition · ${voter.value} % tror på löften`);
    }
    const kept = visibleCases.filter(c => c.status === 'kept').length;
    const reversed = visibleCases.filter(c => c.status === 'opposite' || c.status === 'red_line_broken').length;
    const other = visibleCases.length - kept - reversed;
    const partySet = new Set(visibleCases.map(c => c.party));
    if (visibleCases.length) {
      add('promises','register','fact','Kurerat fallregister (inte totalräkning)',
        `${visibleCases.length} källbelagda fall · ${partySet.size} ${partySet.size === 1 ? 'parti' : 'partier'}`,
        `${kept} genomförda/hållna, ${reversed} motsatta handlingar eller brutna samarbetslinjer och ${other} delvisa/ej infriade i urvalet. Antalet visar kurerade exempel, inte ett partis sammanlagda löftesgrad.`,
        `${scope} · avslutade mandatperioder 2014–2026 · ${review(promises.reviewed_at)}`,'2014–2026',[],'#promises-register-title',
        `${visibleCases.length} granskade fall · ${kept} hållna · ${reversed} helomvändningar/linjebrott`);
    }
    limit('promises','term-2026','Valet 2026 kan inte utvärderas ännu',
      'Regeringen Kristersson II (M, C, KD, L) tillträdde 4 december 2026; löftesuppfyllelse för 2026–2030 saknar ännu utfall.',
      '#promises-method',promises.reviewed_at,scope);
  }

  // Explicit empty states are also two cards; missing data never becomes a zero.
  const anchors = {overview:'overview-source',spectrum:'spectrum-source',opinion:'poll-source','party-policy':'policy-dossier',promises:'promises-title',history:'history-method',
    'policy-research':'research-title',integrity:'integrity-coverage',economy:'economy-wealth',voters:'voter-economics',power:'timeline',wildcards:'cohesion-age',
    talman:'talman-identity',news:'news-data',method:'source-list'};
  Object.entries(result).forEach(([section,cards]) => {
    const error = errors[section === 'policy-research' ? 'research' : section];
    if (error) {
      cards.length = 0;
      limit(section,'invalid','Underlaget kan inte användas',error,'#' + anchors[section]);
    }
    if (!cards.length) limit(section,'unavailable','Ingen belagd sammanfattning i detta urval','Källor, datum eller jämförbara observationer saknas. Ingen uppskattning ersätter dem.','#' + anchors[section]);
    if (cards.length < 2) limit(section,'scope-limit','Okänt är inte noll','Öppna avsnittets underlag för mått, datum, källa och kvarvarande luckor. Ingen frånvaro av effekt, problem eller aktivitet antas.','#' + anchors[section]);
    if (cards.length > 3) cards.length = 3;
  });
  return result;
}

const insightHosts = new Map(); // section id → summary host, re-attached when a renderer replaces its section
const insightHeading = section => [...section.children].find(node => node.classList.contains('section-heading') || node.tagName === 'H2');
function renderSectionInsights() {
  if (typeof document === 'undefined' || typeof el !== 'function' || typeof safeLink !== 'function') return null;
  if (typeof insightsDeferred !== 'undefined' && insightsDeferred) {
    // The deferring caller rebuilds once afterwards; meanwhile keep the old summary in place so the
    // section height (and the browser's scroll anchor) doesn't jump when a renderer replaced the section.
    insightHosts.forEach((host,id) => {
      const heading = !host.isConnected && document.getElementById(id) && insightHeading(document.getElementById(id));
      if (heading) heading.after(host);
    });
    return null;
  }
  const inputEvidence = typeof evidence === 'undefined' ? null : evidence;
  const control = (id,fallback = 'all') => document.getElementById(id)?.value || fallback;
  const dimension = control('voter-dimension','income');
  const check = (validator,pack) => typeof validator === 'function' ? validator(pack) : '';
  const input = {
    state:typeof state === 'undefined' ? null : state,
    context:typeof context === 'undefined' ? null : context,
    spectrum:typeof spectrum === 'undefined' ? null : spectrum,
    evidence:inputEvidence,
    ui:typeof ui === 'undefined' ? {} : ui,
    connected:typeof updatesConnected === 'undefined' || updatesConnected,
    now:Date.now(),
    filters:{
      policyParty:document.getElementById('policy-dossier')?.open && typeof policyViewParty !== 'undefined' ? policyViewParty : null,
      history:{leader:control('history-leader'),domain:control('history-domain'),level:control('history-level')},
      integrity:{search:control('integrity-search',''),level:control('integrity-level'),category:control('integrity-category'),legal:control('integrity-legal')},
      voterDimension:dimension
    },
    errors:{
      history:check(typeof historyPackError === 'function' ? historyPackError : null,inputEvidence?.history),
      integrity:check(typeof integrityPackError === 'function' ? integrityPackError : null,inputEvidence?.integrity),
      economy:check(typeof accountPackError === 'function' ? accountPackError : null,inputEvidence?.economy),
      pay:check(typeof partyPayPackError === 'function' ? partyPayPackError : null,inputEvidence?.economy?.pay),
      research:check(typeof researchPackError === 'function' ? researchPackError : null,inputEvidence?.research),
      promises:check(typeof promisesPackError === 'function' ? promisesPackError : null,inputEvidence?.promises),
      voters:check(typeof voterPackError === 'function' ? voterPackError : null,dimension === 'income' ? inputEvidence?.voters : inputEvidence?.voter_demographics?.[dimension])
    }
  };
  const summaries = buildSectionInsights(input);
  // A section with its own party filter gets its summary rebuilt from that selection.
  Object.entries(input.ui.scoped || {}).forEach(([id,selected]) => {
    if (Object.hasOwn(summaries,id)) summaries[id] = buildSectionInsights({...input,ui:{...input.ui,selected}})[id];
  });
  Object.entries(summaries).forEach(([id,cards]) => {
    const section = document.getElementById(id);
    if (!section) return;
    const heading = insightHeading(section);
    if (!heading) return;
    let host = [...section.children].find(node => node.classList.contains('section-insights'));
    if (!host) {
      host = el('div',undefined,'section-insights');
      host.id = `${id}-insights`;
      host.dataset.sectionInsights = id;
      heading.after(host);
    }
    insightHosts.set(id,host);
    if (heading.nextElementSibling !== host) heading.after(host);
    const fingerprint = JSON.stringify([cards,cards.map(card => !!card.href && !!document.getElementById(card.href.slice(1)))]);
    if (host.dataset.insightFingerprint === fingerprint) return;
    const open = !!host.querySelector('details')?.open;
    const openSources = new Set([...host.querySelectorAll('.insight-evidence[open]')].map(node=>node.dataset.focusKey));
    const active = host.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
    const title = el('h3','Sammanfattning','sr-only'); // the summary itself starts with "I korthet"
    title.id = `${id}-insights-title`;
    const details = el('details',undefined,'insights-disclosure'),summary = el('summary',undefined,'insights-verdict');
    details.dataset.focusKey = `insights:${id}:details`;
    summary.dataset.focusKey = `insights:${id}:summary`;
    details.open = open;
    // Tone follows spec-color semantics, not card.kind: seat/poll movement is direction (fact + ▲/▼), never an "utfall";
    // limit is a source boundary (contested shape, own label). Documented evaluations/research keep positive/negative.
    const direction = card => (id === 'overview' || id === 'opinion') && ['positive','negative'].includes(card.kind) ? card.kind : null;
    const toneOf = card => direction(card) ? 'fact' : card.kind === 'limit' ? 'contested' : card.kind;
    const lead = cards[0],leadTone = toneOf(lead);
    const kicker = toneLabel(leadTone);
    const leadLabel = lead.kind === 'limit' ? 'Underlagsgräns' : direction(lead) ? 'Riktning' : (TONES[leadTone] || TONES.fact).sv;
    kicker.lastElementChild.replaceChildren(el('span','I korthet · ','insights-kicker-prefix'),el('span',leadLabel,'insights-kicker-meaning'));
    kicker.classList.add('insights-verdict-label');
    const cue = el('span',undefined,'insights-verdict-cue');
    cue.append(el('span','Visa underlag','insights-cue-show'),el('span','Dölj underlag','insights-cue-hide'));
    summary.dataset.tone = leadTone;
    summary.dataset.fx = 'rise';
    summary.append(kicker,el('strong',lead.verdict,'insights-verdict-value'),cue);
    details.append(summary);
    cards.forEach(card => {
      const tone = toneOf(card),dir = direction(card);
      const article = el('article',undefined,'insight card-finding');
      article.dataset.kind = card.kind;
      article.dataset.tone = tone;
      article.dataset.insightKey = card.key;
      const label = toneLabel(tone,card.label);
      label.classList.add('insight-label');
      if (dir) {
        const arrow = el('span',dir === 'positive' ? '▲' : '▼','insight-direction');
        arrow.dataset.direction = dir === 'positive' ? 'up' : 'down';
        arrow.setAttribute('aria-hidden','true');
        label.lastElementChild.before(arrow);
      }
      article.append(label,el('h4',card.value,'insight-value'),el('p',card.detail,'insight-detail'));
      const evidenceLine = el('details',undefined,'insight-evidence'),evidenceSummary=el('summary','Källor och avgränsning');
      evidenceLine.dataset.focusKey=`insights:${id}:${card.key}:evidence`;
      evidenceSummary.dataset.focusKey=`insights:${id}:${card.key}:evidence-summary`;
      evidenceLine.open=openSources.has(evidenceLine.dataset.focusKey);
      evidenceLine.append(evidenceSummary,el('p',`${card.period} · ${card.scope}`));
      const links = el('div');
      [...new Map(card.sources.map(source => [source.url,source])).values()].forEach((source,index) => {
        const link = typeof sourceChip === 'function' ? sourceChip(source,source.name || 'Originalkälla') : safeLink(source.name || 'Originalkälla',source.url,'source-chip');
        link.dataset.focusKey = `insights:${id}:${card.key}:source:${index}`;
        links.append(link);
      });
      if (card.href && document.getElementById(card.href.slice(1))) {
        const link = el('a','Fördjupa i avsnittets underlag','source-chip');
        link.href = card.href;link.dataset.focusKey = `insights:${id}:${card.key}:detail`;
        links.append(link);
      }
      evidenceLine.append(links);article.append(evidenceLine);details.append(article);
    });
    host.replaceChildren(title,details);
    host.dataset.insightFingerprint = fingerprint;
    if (active) ([...host.querySelectorAll('[data-focus-key]')].find(node => node.dataset.focusKey === active) || summary).focus({preventScroll:true});
  });
  renderCategoryConclusions(input);
  return summaries;
}

function applyCategoryMeasure() {
  const select = $('category-measure');
  $('category-conclusions').querySelectorAll('[data-category]').forEach(card => {card.hidden = card.dataset.category !== select.value;});
  setLive($('category-selection'),`${selectionLabel('comparison-summary')} · Partifiltret gäller bara jämförelserna. Skala och referensplaceringar är oförändrade.`);
  queueSiteSearch();
}
if(typeof document !== 'undefined' && $('category-measure')) {
  $('category-measure').addEventListener('change',applyCategoryMeasure);
  resettable($('category-measure'),null,()=>{$('category-measure').value='seats';applyCategoryMeasure();});
}

function renderCategoryConclusions(input) {
  const host = $('category-conclusions'),parties = $('category-parties');
  const base = {...input,filters:{},ui:{...input.ui,selected:null,date:null,range:'all',wave:(input.spectrum?.waves?.length || 1) - 1}};
  const summaries = buildSectionInsights(base);
  const comparisons = Object.values(summaries).flatMap(cards => cards.flatMap(card =>
    (card.comparisons || []).map(data => {
      const {comparisons,...facts} = card;
      return {...facts,...data};
    })));
  const selected = selectedPartyCodes();
  const narrative = selected.length ? buildSectionInsights({...base,ui:{...base.ui,selected}}) : summaries;
  const narrativeSections = [['party-policy','Besked och handling'],['policy-research','Forskningsstöd'],['voters','Vilka röstar?'],['power','Regeringsbildning'],['wildcards','Röstmönster'],['talman','Talmannens roll'],['news','Nyhetssynlighet']];
  const fingerprint = JSON.stringify([selected,themeSurfaces(),comparisons,narrativeSections.map(([id]) => narrative[id])]);
  if(!parties.childElementCount) {
    const clear = el('button','Alla partier');clear.type = 'button';clear.id = 'category-clear-party';
    clear.addEventListener('click',() => selectParty(null,'comparison-summary'));
    parties.append(clear,...CODES.map(code => {
      const button = partyButton(code,`Visa ${brand(code).name} i slutsatser och rankningar`);
      button.append(el('span',code));button.dataset.focusKey = `category:party:${code}`;return button;
    }));
  }
  $('category-clear-party').setAttribute('aria-pressed',String(!selected.length));
  if(host.dataset.comparisonFingerprint === fingerprint)return;
  const open = new Set([...host.querySelectorAll('details[open]')].map(node => node.dataset.focusKey));
  const activeKey = host.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
  host.replaceChildren();
  const categories = [
    ['seats','Mandat i riksdagen','#party-strip','overview','Mandat & opinion'],
    ['opinion','Väljarstöd · observerad trend','#poll-readout','opinion','Mandat & opinion'],
    ['group-equity','Koncernkapital','#group-equity-comparison-title','economy','Pengar'],
    ['equity','Riksorganisationens kapital','#equity-comparison-title','economy','Pengar'],
    ['pay','Ledarlön · historiska totaler','#economy-pay','economy','Pengar'],
    ['scrutiny','Granskningar och misstankar','#integrity-toplist-title','integrity','Ansvar · inte ett korruptionsbetyg'],
    ['convicted','Fällande domar i registret','#integrity-toplist-title','integrity','Ansvar · inte ett korruptionsbetyg'],
    ['oversight','Formell granskningskritik','#integrity-toplist-title','integrity','Ansvar · inte ett korruptionsbetyg'],
    ['trust','Historiskt personförtroende','#history-perception-title','history','Förtroende & ideologi'],
    ['lrgen','Ideologisk position · vänster–höger','#spectrum-source','spectrum','Förtroende & ideologi'],
    ['galtan','Samhällsvärderingar · GAL–TAN','#spectrum-source','spectrum','Förtroende & ideologi']
  ];
  const measure = $('category-measure');
  if(!measure.options.length) {
    [...new Set(categories.map(row => row[4]))].forEach(label => {
      const group = el('optgroup');group.label = label;
      categories.filter(row => row[4] === label).forEach(([key,title]) => {
        const option = el('option',title);option.value = key;group.append(option);
      });
      measure.append(group);
    });
    measure.disabled = false;
  }
  categories.forEach(([key,title,href,section]) => {
    const data = comparisons.find(row => row.key === key),article = el('article',undefined,'insight card-finding category-comparison');
    article.dataset.category = key;article.dataset.tone = 'fact';
    const reading = el('div',null,'category-reading'),heading = el('h3',title);heading.id = `category-${key}-title`;
    article.setAttribute('aria-labelledby',heading.id);reading.append(heading);article.append(reading);
    const detail = el('a','Öppna avsnittets underlag →','history-link');
    detail.href = href;detail.dataset.focusKey = `category:${key}:detail`;
    if(!data) {
      const reason = (key === 'pay' ? input.errors.pay : input.errors[section]) ||
        (key === 'pay' ? 'Minst två källbelagda totaler med samma rapportdatum krävs. Olika perioder eller enbart offentliga grundarvoden rangordnas inte som total lön.' :
          summaries[section]?.find(card => card.kind === 'limit')?.detail || 'Källor eller jämförbara observationer saknas.');
      reading.append(el('p','Ingen jämförbar rankning','insight-value'),el('p',reason,'empty'));
      article.append(detail);host.append(article);return;
    }
    const measured = data.rows.filter(row => finite(row.value));
    const rankable = measured.filter(row => !data.positiveOnly || row.value > 0);
    const rankOf = row => data.ranked === false || !finite(row.value) || (data.positiveOnly && row.value === 0) ? null :
      1 + rankable.filter(other => other.value > row.value).length;
    const ordered = [...data.rows].sort((a,b) => finite(a.value) !== finite(b.value) ? finite(a.value) ? -1 : 1 :
      (finite(a.value) ? (data.ascending ? a.value - b.value : b.value - a.value) : 0) || a.party.localeCompare(b.party) || (a.name || '').localeCompare(b.name || ''));
    const visible = ordered.filter(row => isPartyVisible(row.party));
    const eligible = visible.filter(row => finite(row.value) && (!data.positiveOnly || row.value > 0));
    const formatValue = row => `${fmt(row.value,data.digits)} ${data.unit === 'ärenden' && row.value === 1 ? 'ärende' : data.unit}`;
    const label = row => row.name ? `${row.party} · ${row.name}` : row.party;
    let conclusion = 'Ingen placering kan ges för detta partiurval.';
    if(eligible.length) {
      const first = eligible[0],ties = eligible.filter(row => row.value === first.value);
      if(data.ranked === false) conclusion = eligible.length === 1 ? `${label(first)}: ${formatValue(first)}` :
        `${label(first)} ${formatValue(first)} → ${label(eligible.at(-1))} ${formatValue(eligible.at(-1))}`;
      else {
        const tied = rankable.filter(row => row.value === first.value).length > 1;
        conclusion = `${ties.map(label).join(' / ')} · ${tied ? 'delad plats' : 'plats'} ${rankOf(first)} · ${formatValue(first)}`;
      }
    }
    reading.append(el('p',data.period,'meta'),el('p',conclusion,'insight-value category-conclusion-value'),el('p',data.detail),
      el('p',`${measured.length} av ${data.rows.length} värden tillgängliga. ${data.scope}`,'meta'));
    const disclosure = el('details'),summary = el('summary',data.ranked === false ? 'Källor och metod · inget bäst eller sämst' : 'Källor och metod för placeringarna');
    disclosure.dataset.focusKey = `category:${key}:rows`;summary.dataset.focusKey = `${disclosure.dataset.focusKey}:summary`;
    disclosure.open = open.has(disclosure.dataset.focusKey);disclosure.append(summary);
    const related = data.scale ? comparisons.filter(row => row.scale === data.scale).flatMap(row => row.rows) : data.rows;
    const values = related.map(row => row.value).filter(finite),min = data.min ?? Math.min(0,...values),max = data.max ?? Math.max(1,...values);
    const rows = el('ul',undefined,'comparison-list');
    visible.forEach(row => {
      const line = el('li',undefined,'comparison-row'),rank = rankOf(row);
      partyAttrs(line,row.party);line.dataset.rank = rank ?? '';line.dataset.value = finite(row.value) ? row.value : '';
      const rankLabel = rank === null ? data.ranked === false && finite(row.value) ? 'position' : 'ej rankad' : `plats ${rank}`;
      const button = partyButton(row.party,`${label(row)} · ${rankLabel} · ${finite(row.value) ? formatValue(row) : 'värde saknas'}`);
      button.append(el('span',`${label(row)} · ${rankLabel}`));
      button.dataset.focusKey = `category:${key}:${row.party}:${row.name || ''}`;
      line.append(button,finite(row.value) ? comparisonBar(row.value,min,max,row.party,null,{mode:data.ranked === false ? 'dot' : 'bar'}) : el('span','—','meta'),
        el('span',finite(row.value) ? formatValue(row) : 'Saknas','comparison-value'));
      rows.append(line);
    });
    const chart = el('figure',null,'category-chart');
    chart.setAttribute('aria-labelledby',heading.id);
    chart.append(el('figcaption',data.ranked === false ? 'Positioner · inget bäst eller sämst' : 'Exakta värden · hela underlagets placeringar','meta'),rows);
    chart.append(el('p',data.ranked === false ? `Positionsskala ${fmt(min)}–${fmt(max)}. ${data.scope}`
      : `Staplar från ${fmt(min,data.digits)} till ${fmt(max,data.digits)} ${data.unit}. Saknas är inte noll.`,'meta'));
    article.append(chart);
    disclosure.append(el('p','Lika exakta värden delar plats. Saknade värden är inte noll. Placeringar och skala ändras inte av partival. Varje mått läses för sig; kapitaldiagrammen delar skala men inte redovisningsomfattning.','meta'));
    const sources = el('div');
    [...new Map(data.sources.map(source => [source.url,source])).values()].forEach((source,index) => {
      const link = sourceChip(source,source.name || 'Originalkälla');link.dataset.focusKey = `category:${key}:source:${index}`;sources.append(link);
    });
    disclosure.append(sources);article.append(disclosure,detail);host.append(article);
  });
  const contextDetails = el('details',undefined,'category-context'),contextSummary = el('summary','Fler slutsatser · när ett partibetyg skulle missleda');
  contextDetails.dataset.focusKey = 'category:context';contextSummary.dataset.focusKey = 'category:context:summary';
  contextDetails.open = open.has(contextDetails.dataset.focusKey);contextDetails.append(contextSummary);
  narrativeSections.forEach(([id,title]) => {
    const section = el('article'),link = el('a',title,'history-link');
    link.href = '#' + id;link.dataset.focusKey = `category:context:${id}`;section.append(el('h3'));
    section.firstChild.append(link);
    narrative[id].filter(card => card.kind !== 'limit' || narrative[id].every(row => row.kind === 'limit')).slice(0,2).forEach(card =>
      section.append(el('p',card.value,'insight-value'),el('p',card.detail),el('p',`${card.period} · ${card.scope}`,'meta')));
    if(id === 'news') {
      const media = el('a','Jämför historisk nyhetssynlighet och sociala index →','history-link');
      media.href = '#media-history-title';media.dataset.focusKey = 'category:context:media';
      section.append(el('p','Rubrikurvalet ovan är inte de publicerade mediemätningarna. Nyhetsandelar och sociala placeringar redovisas separat, med egna perioder och metoder.','meta'),media);
    }
    contextDetails.append(section);
  });
  host.append(contextDetails);host.dataset.comparisonFingerprint = fingerprint;
  applyCategoryMeasure();
  if(activeKey)([...host.querySelectorAll('[data-focus-key]')].find(node => node.dataset.focusKey === activeKey) || $('comparison-summary-title')).focus({preventScroll:true});
}
if(typeof inPartyScope === 'function')renderCategoryConclusions = inPartyScope('comparison-summary',renderCategoryConclusions);

if (typeof document !== 'undefined' && typeof el === 'function' && typeof state !== 'undefined' && state &&
    typeof context !== 'undefined' && context && typeof spectrum !== 'undefined' && spectrum &&
    typeof evidence !== 'undefined' && evidence) renderSectionInsights();
