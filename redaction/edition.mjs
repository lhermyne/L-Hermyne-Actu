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
      assert(t.detail?.length, 'Développement manquant');
      return {id, title:valid(t.title), summary:valid(t.summary), detail:t.detail.map(valid),
        opinion:valid(t.opinion), sources:sources(t)};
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
  return {...meta, essential:items(draft.essential), sections, updates, watch:items(draft.watch),
    sourcesArticles:[...articles.values()],sourcesAccounts:[...accounts.values()]};
}
