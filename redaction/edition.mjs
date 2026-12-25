import assert from 'node:assert/strict';

const H = 3600000;
const local = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short'
});
const paris = date => local.format(date);

// Les deux heures de bouclage existent même les jours de changement d'heure.
function instant(day, hour) {
  const stamp = day + ' ' + String(hour).padStart(2, '0') + ':00';
  const utc = Date.parse(stamp.replace(' ', 'T') + ':00Z');
  const match = [utc - H, utc - 2*H].find(t => paris(t) === stamp);
  assert(match, 'Date parisienne invalide');
  return match;
}

export function slot(now = Date.now()) {
  const [today, time] = paris(now).split(' ');
  const yesterday = new Date(Date.parse(today) - 24*H).toISOString().slice(0,10);
  const date = time < '08:00' ? yesterday : today;
  const edition = time >= '08:00' && time < '20:00' ? 8 : 20;
  const end = instant(date, edition);
  const start = edition === 8 ? instant(yesterday, 20) : end - 24*H;
  return { date, edition, start, end, ...(edition === 8 ? {baseDate:yesterday} : {}) };
}

export function collect(stores, window) {
  const { start, end } = window;
  const unique = new Map();
  const gaps = new Set();
  let earliest = Infinity, latest = 0;
  for (const store of stores) {
    assert.equal(store.list_id, '1896274078501126399');
    earliest = Math.min(earliest, Math.max(Date.parse(store.window_start), Date.parse(store.covered_since)));
    latest = Math.max(latest, Date.parse(store.updated_at));
    for (const gap of store.possible_gaps) {
      if (Date.parse(gap.to) > start && Date.parse(gap.from) < end) gaps.add(gap.from);
    }
    for (const t of store.tweets) {
      const ts = Date.parse(t.created_at);
      if (ts >= start && ts < end && !unique.has(t.id)) unique.set(t.id, t);
    }
  }
  assert(unique.size && latest >= end - 2*H, 'Flux vide ou trop ancien, conserver la page en ligne');
  const notices = [];
  if (gaps.size || earliest > start) notices.push('Collecte partielle' + (gaps.size ? ' · ' + gaps.size + (gaps.size === 1 ? ' interruption possible' : ' interruptions possibles') : ''));
  if (latest < end - 60000) notices.push('Dernier relevé à ' + paris(latest).slice(-5));
  const tweets = [...unique.values()].sort((a,b) => a.created_at.localeCompare(b.created_at));
  const {date, edition, baseDate} = window;
  return {
    meta: {date, edition, baseDate, generatedAt:new Date(end).toISOString(),
      windowHours:(end-start)/H, postsAnalysed:tweets.length,
      period:edition === 8 ? 'La nuit de 20 h à 8 h' : 'Les dernières 24 heures',
      alert:notices.join(' · ')},
    tweets
  };
}

function valid(s) {
  assert(typeof s === 'string' && s.trim(), 'Texte manquant');
  return s.trim();
}

export function assemble(input, draft, base) {
  const {meta, tweets} = input;
  const forbidden = /(?:l[\s’'._-]*)?herm[yi]ne\b|point de vue de la rédaction|notre (?:avis|opinion|analyse)|\bje (?:pense|crois)|\bnous (?:estimons|pensons)|"opinion"\s*:|【||turn\d+(?:search|view)\d+/iu;
  assert(!forbidden.test(JSON.stringify(draft)), 'Attribution, signature ou citation technique interdite');
  assert.equal(draft.date, meta.date);
  assert.equal(draft.edition, meta.edition);
  const morning = meta.edition === 8;
  if (morning) assert.equal(base?.date, meta.baseDate, 'Édition de la veille absente');
  const previous = new Set(morning ? base.sections.flatMap(s=>s.topics.map(t=>t.id)) : []);
  const refs = new Set();
  const posts = new Map(tweets.map(t=>[t.id,t]));
  const articles = new Map(), accounts = new Map();

  function sources(item) {
    assert(item.posts?.length && item.articles?.length, 'Un post et un article requis par sujet');
    const result = item.articles.map(a=>{
      const url = new URL(valid(a.url));
      assert(url.protocol === 'https:' && url.pathname !== '/' && !url.username && !url.password, 'Lien direct HTTPS requis');
      const media = valid(a.media), title = valid(a.title);
      articles.set(url.href,{media,title,url:url.href});
      return {kind:'article',label:media,url:url.href};
    });
    for (const id of new Set(item.posts)) {
      const t = posts.get(id);
      assert(t && /^\w+$/.test(t.author) && /^\d+$/.test(id), 'Post absent de la fenêtre : ' + id);
      assert(!forbidden.test(t.author+' '+t.author_name), 'Source personnelle interdite');
      const handle = '@'+t.author;
      const url = 'https://x.com/'+t.author+'/status/'+id;
      accounts.set(handle,{name:t.author_name,handle,url:'https://x.com/'+t.author});
      result.push({kind:'post', label:handle, url});
    }
    return result;
  }

  const sections = (draft.sections ?? []).map(s=>({
    id:valid(s.id), title:valid(s.title),
    topics:s.topics.map(t=>{
      const id = valid(t.id);
      assert(/^[a-z][a-z0-9-]*$/.test(id) && !previous.has(id) && !refs.has(id), 'Identifiant invalide ou en double');
      refs.add(id);
      assert(Array.isArray(t.detail) && t.detail.length, 'Développement manquant');
      return {id, title:valid(t.title), summary:valid(t.summary), detail:t.detail.map(valid),
        sources:sources(t)};
    })
  }));
  const updates = (draft.updates ?? []).map(u=>{
    assert(previous.has(u.ref), 'Sujet de la veille introuvable');
    refs.add(u.ref);
    return {ref:u.ref, kind:u.kind === 'correction' ? 'correction' : 'ajout', text:valid(u.text), sources:sources(u)};
  });
  assert(refs.size && draft.essential?.length, 'Édition vide');
  function items(list = []) {
    return list.map(i=>{
      assert(refs.has(i.ref), 'Renvoi sans sujet dans cette édition');
      return {ref:i.ref,text:valid(i.text)};
    });
  }
  const edition = {...meta, essential:items(draft.essential), sections, updates, watch:items(draft.watch),
    brief:items(draft.brief), changed:items(draft.changed),
    sourcesArticles:[...articles.values()],sourcesAccounts:[...accounts.values()]};
  assert(!forbidden.test(JSON.stringify(edition)), 'Attribution interdite');
  if (!morning) validateLength(edition);
  return edition;
}

export function reading(edition) {
  const words = text=>text.trim().split(/\s+/).length;
  let core = [...edition.essential,...edition.watch,...edition.changed,...edition.brief].reduce((n,i)=>n+words(i.text),0);
  let extra = 0;
  for (const t of edition.sections.flatMap(s=>s.topics)) {
    core += words(t.title)+words(t.summary);
    for(const p of t.detail) extra+=words(p);
  }
  return {core,total:core+extra};
}

function validateLength(edition) {
  assert(edition.essential.length === 7 && new Set(edition.essential.map(i=>i.ref)).size===7,
    'Sept essentiels distincts requis le soir');
  const {core,total} = reading(edition);
  assert(core>=2090 && total>=3630 && total-core>=1250,
    'Longueur insuffisante. Mots visibles '+core+' / 2200, total '+total+' / 3740, détails '+(total-core)+' / 1540');
}
// Les liens de navigation sont dérivés du numéro de la note, jamais rédigés par le modèle.
export function linkStories(meta, notes, stories, base) {
  const {edition,date}=meta;
  const sections=new Map(), updates=[], essential=[], watch=[], seen=new Set();
  const previous=new Set(edition===8 ? base.sections.flatMap(s=>s.topics.map(t=>t.id)) : []);
  assert(Array.isArray(stories),'Liste articles manquante');
  for (const story of stories) {
    const number=Number(story.numero);
    const note=notes[number-1];
    assert(Number.isInteger(number) && note && !seen.has(number),'Numéro de note invalide ou répété');
    seen.add(number);
    const {posts,articles}=note;
    const addition=edition===8 && Boolean(note.ref);
    assert(!addition || previous.has(note.ref),'Complément sans référence valide à la veille');
    const ref=addition ? note.ref : 's-'+date+'-'+edition+'-'+number;
    if (addition) {
      updates.push({ref,kind:story.correction===true?'correction':'ajout',text:story.resume,posts,articles});
    } else {
      const title=valid(story.rubrique);
      if(!sections.has(title)) {
        const id=title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-');
        assert(id && ![...sections.values()].some(s=>s.id===id),'Rubrique ambiguë');
        sections.set(title,{title,id,topics:[]});
      }
      sections.get(title).topics.push({id:ref,title:story.titre,summary:story.resume,detail:story.details,posts,articles});
    }
    if(essential.length<7 && !essential.some(i=>i.ref===ref)) essential.push({ref,text:valid(story.essentiel)});
    if(story.suivi?.trim())watch.push({ref,text:story.suivi});
  }
  return {date,edition,sections:[...sections.values()],updates,essential,watch};
}
