import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,slot,assemble} from './edition.mjs';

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
