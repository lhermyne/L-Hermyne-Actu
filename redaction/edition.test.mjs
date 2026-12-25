import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,slot,assemble,linkStories,reading} from './edition.mjs';

const night = slot(Date.parse('2026-12-26T07:00:00Z'));
test('Changement de jour et bouclages parisiens',()=>{
  assert.equal(slot(night.end-1).date,'2026-12-25');
  assert.equal(slot(night.end-1).edition,20);
  assert.equal(night.edition,8);
  assert.equal(night.baseDate,'2026-12-25');
  assert.equal(slot(night.end+12*3600000).edition,20);
});
test('Nuits de 11 h et de 13 h, soir de 24 h',()=>{
  for(const [day,h] of [['2026-03-29',11],['2026-10-25',13]]){
    const a=slot(Date.parse(day+'T08:00Z')), b=slot(Date.parse(day+'T20:00Z'));
    assert.equal((a.end-a.start)/3600000,h);
    assert.equal((b.end-b.start)/3600000,24);
  }
});
const store = {list_id:'1896274078501126399',possible_gaps:[],updated_at:new Date(night.end).toISOString(),
  covered_since:'2026-12-20',window_start:'2026-12-25',
  tweets:[night.start-1,night.start,night.end-1,night.end].map((t,i)=>({id:String(i),created_at:new Date(t).toISOString(),author:'journal'}))};
test('Bornes, doublons, panne et trous de collecte',()=>{
  assert.deepEqual(collect([store,store],night).tweets.map(t=>t.id),['1','2']);
  assert.throws(()=>collect([{...store,updated_at:'2026-12-24'}],night));
  assert.throws(()=>collect([{...store,tweets:[]}],night));
  assert.match(collect([{...store,possible_gaps:[{from:'2026-12-26T00:00Z',to:'2026-12-26T01:00Z'}]}],night).meta.alert,/partielle/);
});
test('Rattachement des ajouts, références et sources',()=>{
  const input=collect([store],night);
  const base={date:night.baseDate,sections:[{topics:[{id:'a'}]}]};
  const item={ref:'a',text:'Évolution',posts:['1'],articles:[{media:'Journal',title:'Article',url:'https://example.org/news'}]};
  const draft={date:night.date,edition:8,essential:[item],updates:[item]};
  assert.equal(assemble(input,draft,base).updates[0].sources.length,2);
  assert.throws(()=>assemble(input,draft,{...base,date:'2026-12-24'}));
  for(const patch of [{ref:'b'},{posts:['3']},{articles:[]},{articles:[{url:'javascript:alert(1)'}]}]){
    assert.throws(()=>assemble(input,{...draft,updates:[{...item,...patch}]},base));
  }
});

test('Les sept essentiels reprennent les identifiants des articles sans attribution personnelle',()=>{
  const meta={date:'2026-12-25',edition:20};
  const notes=Array.from({length:7},(_,i)=>({posts:['1'],articles:[{media:'Journal',title:'Document '+i,url:'https://example.org/actu/'+i}]}));
  const stories=notes.map((_,i)=>({numero:i+1,rubrique:'Politique',titre:'Sujet '+i,essentiel:'Point '+i,
    resume:'texte '.repeat(310),details:['contexte '.repeat(220)]}));
  const input={meta,tweets:store.tweets};
  const draft=linkStories(meta,notes,stories);
  const edition=assemble(input,draft);
  assert.deepEqual(edition.essential.map(i=>i.ref),edition.sections[0].topics.map(t=>t.id));
  assert.equal(Math.round(reading(edition).core/220),10);
  assert.equal(Math.round(reading(edition).total/220),17);
  assert.throws(()=>assemble(input,{...draft,essential:draft.essential.slice(1)}),/Sept essentiels/);
  assert.throws(()=>assemble(input,{...draft,opinion:'avis'}),/Attribution/);
  assert.throws(()=>assemble(input,{...draft,signature:'L’Hermyne'}),/Attribution/);
  assert.throws(()=>linkStories(meta,notes,[stories[0],stories[0]]),/répété/);
  for(const t of draft.sections[0].topics)t.summary='Court';
  assert.throws(()=>assemble(input,draft),/Longueur/);
});

test('Le matin conserve les références du soir et accepte un sujet bref',()=>{
  const meta={date:'2026-12-26',edition:8,baseDate:'2026-12-25'};
  const base={date:meta.baseDate,sections:[{topics:[{id:'veille'}]}]};
  const source={posts:['1'],articles:[{media:'Journal',title:'Article',url:'https://example.org/info'}]};
  const notes=[{...source,ref:'veille'},source];
  const draft=linkStories(meta,notes,[{numero:1,essentiel:'Bilan corrigé',resume:'Correction',correction:true},
    {numero:2,rubrique:'France',titre:'Nouveau',essentiel:'Un sujet',resume:'Résumé court',details:['Plus de détails']}],base);
  const result=assemble({meta,tweets:store.tweets},draft,base);
  assert.equal(result.updates[0].ref,'veille');
  assert.equal(result.updates[0].kind,'correction');
  assert.equal(result.sections[0].topics[0].id,result.essential[1].ref);
  assert.equal(result.essential.length,2);
});
