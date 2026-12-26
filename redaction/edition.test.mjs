import test from 'node:test';
import assert from 'node:assert/strict';
import {slot,coverage,select} from './flux.mjs';
import {assemble} from './edition.mjs';

const evening=slot(Date.parse('2026-12-25T19:00Z'));
const morning=slot(Date.parse('2026-12-26T07:00Z'));
const compact={timezone:'Europe/Paris',generated_at:'2026-12-25 20:11',coverage_complete:true,
  period:'du 2026-12-24 20:11 au 2026-12-25 20:11',context:[],new:[]};
const post={author_name:'Compte',text:'Texte suffisamment long pour un extrait.',published_at:'2026-12-25 20:00'};
const entry={posts:[{heure:post.published_at,compte:post.author_name,extrait:post.text}],
  articles:[{media:'Journal',title:'Article',url:'https://example.org/fait'}]};

test('Le soir retrouve le compact antérieur et exclut les publications de 20 h',()=>{
  const a={...post,published_at:'2026-12-24 20:00'};
  const b={...post,published_at:'2026-12-25 18:00'};
  const input=select(evening,[{...compact,new:[post],context:[b]},
    {...compact,period:'du 2026-12-24 19:41 au 2026-12-25 19:41',new:[a,b]}],[]);
  assert.deepEqual(input.tweets,[a,b]);
  assert.equal(input.meta.alert,'');
});
test('La nuit ne reprend aucune alerte diurne et décrit le retard',()=>{
  const input=select(morning,[{...compact,new:[post]}],[{gap_detected:true,run_at:'2026-12-25 19:55',message:'entre 2026-12-25 17:36 et 2026-12-25 19:41'}]);
  assert.match(input.meta.alert,/20 h 11 au 26\/12 à 08 h 00/);
  assert.doesNotMatch(input.meta.alert,/17 h 36/);
  const alert=coverage(evening,'2026-12-25 17:38',[],false,'2026-12-24 17:38');
  assert.match(alert,/17 h 38 à 20 h 00/);
});
test('Le nombre de points essentiels reste libre, les sources et les renvois sont obligatoires',()=>{
  const input=select(evening,[{...compact,new:[post]}],[]);
  input.tweets=[post];
  for (const size of [2,10]){
    const topics=Array.from({length:size},(_,i)=>({...entry,id:'t'+i,title:'Sujet',summary:'Résumé',detail:['Développement']}));
    const draft={date:evening.date,edition:20,sections:[{id:'fr',title:'France',topics}],essential:topics.map(t=>({ref:t.id,text:'Texte'}))};
    assert.equal(assemble(input,draft).essential.length,size);
    assert.throws(()=>assemble(input,{...draft,opinion:'avis'}));
    assert.throws(()=>assemble(input,{...draft,watch:[{ref:'inconnu',text:'Erreur'}]}));
    assert.throws(()=>assemble({...input,tweets:[]},draft));
  }
});
test('La mise à jour du matin peut uniquement compléter une fiche',()=>{
  const input=select(morning,[{...compact,new:[post]}],[]);
  const draft={date:morning.date,edition:8,essential:[],updates:[{...entry,ref:'veille',text:'Nouveau'}]};
  const base={date:morning.baseDate,sections:[{topics:[{id:'veille'}]}]};
  assert.equal(assemble(input,draft,base).updates[0].ref,'veille');
  assert.throws(()=>assemble(input,draft,{...base,date:'2026-12-22'}));
});
test('Les nuits des changements d’heure durent onze et treize heures',()=>{
  for (const [d,n] of [['2026-03-29',11],['2026-10-25',13]]){
    const w=slot(Date.parse(d+'T08:00Z'));
    assert.equal((w.end-w.start)/3600000,n);
  }
});

test('Bouclage courant sans date imposée',()=>assert(Number.isFinite(slot().end)));
