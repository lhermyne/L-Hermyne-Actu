import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {formatParis,findLastParisHour} from '../collecte/lib/paris-time.mjs';

const HOUR = 3600000;
const stamp = time=>formatParis(new Date(time).toISOString());
const clock = time=>time.slice(11).replace(':',' h ');
const git = (...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:16000000}).trim();

export function slot(now=Date.now()) {
  const end=findLastParisHour(new Date(now),[8,20]).getTime();
  const date=stamp(end).slice(0,10);
  const edition=Number(stamp(end).slice(11,13));
  const start=edition===8 ? findLastParisHour(new Date(end-HOUR),[20]).getTime() : end-24*HOUR;
  return {date,edition,start,end,...(edition===8?{baseDate:stamp(start).slice(0,10)}:{})};
}

export function coverage(window,last,gaps,complete,first) {
  const start=stamp(window.start), end=stamp(window.end);
  const range=(a,b)=>(a.slice(0,10)===b.slice(0,10)?'du '+a.slice(8,10)+'/'+a.slice(5,7)+' de '+clock(a)+' à '+clock(b):'du '+a.slice(8,10)+'/'+a.slice(5,7)+' à '+clock(a)+' au '+b.slice(8,10)+'/'+b.slice(5,7)+' à '+clock(b));
  const notices=[];
  if(first>start) notices.push('Début absent '+range(start,first<end?first:end)+'.');
  if(last<end) notices.push('Données du fil arrêtées à '+clock(last)+'. Les publications '+range(last>start?last:start,end)+' ne sont pas couvertes.');
  const possible=new Set();
  for(const gap of gaps) {
    if(gap.to<=start || gap.from>=end || gap.from>=last)continue;
    possible.add(range(gap.from<start?start:gap.from,gap.to>end?end:gap.to));
  }
  if(possible.size)notices.push('Publications potentiellement manquantes '+[...possible].reverse().join(', ')+'.');
  if(!complete && !notices.length) {
    return 'Couverture déclarée incomplète sur 24 h. Aucun créneau manquant localisé dans cette fenêtre.';
  }
  if(notices.length) notices.unshift(complete?'Couverture incomplète sur la période demandée.':'Couverture déclarée incomplète.');
  return notices.join('\n');
}

export function select(window,files,runs) {
  const first=stamp(window.start),last=stamp(window.end);
  const latest=files[0];
  const entries=new Map();
  for(const file of files){
    assert.equal(file.timezone,'Europe/Paris');
    for(const t of [...file.context,...file.new]){
      if(t.published_at>=first && t.published_at<last) {
        const identity=[t.author_name,t.published_at,t.text].join('\n');
        entries.set(identity,t);
      }
    }
  }
  const gaps=[];
  for(const r of runs) {
    if(!r.gap_detected || r.run_at>latest.generated_at)continue;
    const pair=r.message.match(/entre (\d{4}-\d\d-\d\d \d\d:\d\d) et (\d{4}-\d\d-\d\d \d\d:\d\d)/);
    if(pair)gaps.push({from:pair[1],to:pair[2]});
  }
  const beginning=files.at(-1).period.slice(3,19);
  const tweets=[...entries.values()].sort((a,b)=>a.published_at.localeCompare(b.published_at));
  const {date,edition,baseDate,start,end}=window;
  const meta={date,edition,baseDate,generatedAt:new Date(end).toISOString(),windowHours:(end-start)/HOUR,
    postsAnalysed:tweets.length,period:edition===8?'La nuit de 20 h à 8 h':'Les dernières 24 heures',
    alert:coverage(window,latest.generated_at,gaps,latest.coverage_complete,beginning),
    lastCollection:latest.generated_at};
  return {meta,tweets};
}

// Le compact glisse après chaque collecte. Prendre aussi la dernière version
// antérieure au début de la purge pour compléter les premières minutes du soir.
export function fromHistory(window,head='HEAD') {
  assert(head==='HEAD'||/^[a-f0-9]{40}$/.test(head));
  git('merge-base','--is-ancestor',head,'HEAD');
  const path='data/tweets-compact.json';
  const commits=git('log','-100','--format=%H',head,'--',path).split('\n');
  const files=[];
  let runs;
  for(const commit of commits){
    const file=JSON.parse(git('show',commit+':'+path));
    if(!runs)runs=JSON.parse(git('show',commit+':data/gaps.json')).runs;
    if(!files.length || file.period.slice(3,19)<=stamp(window.start)){
      files.push(file);
      if(file.period.slice(3,19)<=stamp(window.start))break;
    }
  }
  assert(files.length,'Compact introuvable');
  return select(window,files,runs);
}
