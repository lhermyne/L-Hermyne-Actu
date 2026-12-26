import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {slot,fromHistory} from './flux.mjs';
import {assemble} from './edition.mjs';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const write=(p,value)=>writeFileSync(p,JSON.stringify(value,null,2)+'\n');
const draft=read('redaction/envoi.json');
const window=slot();
assert.equal(draft.date,window.date,'Jour périmé');
assert.equal(draft.edition,window.edition,'Créneau périmé');
assert.match(draft.revision,/^[a-f0-9]{40}$/);
const input=fromHistory(window,draft.revision);
const morning=window.edition===8;
const file=morning?'site/update.json':'site/brief.json';
const old=read(file);
assert(input.tweets.length,'Aucun message disponible pour cette période');
const result=assemble(input,draft,read('site/brief.json'));
result.compactRevision=draft.revision;
if (old.date === window.date) {
  assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch', 'Édition déjà publiée');
  assert.deepEqual(JSON.parse(JSON.stringify(result)), old, 'La relance doit conserver exactement le contenu en ligne');
  console.log('Édition identique vérifiée, redéploiement seul');
} else {
  assert(!old.date || old.date < window.date, 'Une édition plus récente est en ligne');
  write(file,result);
  if(!morning) write('site/update.json',{});
}
console.log(result.date, result.edition, result.postsAnalysed, result.alert);
