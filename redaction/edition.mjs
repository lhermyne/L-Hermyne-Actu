import assert from 'node:assert/strict';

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

  const articles = new Map();

  function sources(item) {
    assert(item.posts?.length && item.articles?.length, 'Un post et un article requis par sujet');
    const result = item.articles.map(a=>{
      const url = new URL(valid(a.url));
      assert(!['x.com','twitter.com','t.co'].includes(url.hostname.replace(/^www\./,'')) && url.protocol === 'https:' && url.pathname !== '/' && !url.username && !url.password, 'Lien direct HTTPS requis');
      const media = valid(a.media), title = valid(a.title);
      articles.set(url.href,{media,title,url:url.href});
      return {kind:'article',label:media,url:url.href};
    });
    for (const post of item.posts) {
      const snippet=valid(post.extrait);
      const row=tweets.find(t=>t.published_at===post.heure && t.author_name===post.compte && t.text.includes(snippet));
      assert(row && snippet.length>=Math.min(row.text.length,16),'Extrait absent de la sélection compacte');
      const label=row.author_name+' · '+row.published_at.slice(11);
      result.push({kind:'post',label});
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
  assert(refs.size || (morning && draft.rienDeNouveau===true), 'Édition vide');
  assert(Array.isArray(draft.essential),'Liste des essentiels requise');
  assert(new Set(draft.essential.map(i=>i.ref)).size===draft.essential.length,'Essentiels en double');
  function items(list = []) {
    return list.map(i=>{
      assert(refs.has(i.ref), 'Renvoi sans sujet dans cette édition');
      return {ref:i.ref,text:valid(i.text)};
    });
  }
  const edition = {...meta, essential:items(draft.essential), sections, updates, watch:items(draft.watch),
    brief:items(draft.brief), changed:items(draft.changed),
    sourcesArticles:[...articles.values()],sourcesAccounts:[]};
  assert(!forbidden.test(JSON.stringify(edition)), 'Attribution interdite');

  if(!refs.size) edition.notice='Aucune nouveauté vérifiée depuis le bouclage du soir.';
  return edition;
}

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
    if(story.essentiel?.trim() && !essential.some(i=>i.ref===ref)) essential.push({ref,text:valid(story.essentiel)});
    if(story.suivi?.trim())watch.push({ref,text:story.suivi});
  }
  return {date,edition,sections:[...sections.values()],updates,essential,watch};
}
