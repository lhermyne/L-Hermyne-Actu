import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {slot, collect, assemble} from './edition.mjs';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
process.env.GIT_TERMINAL_PROMPT = '0';
process.env.GCM_INTERACTIVE = 'never';
const git = (...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:32*1024*1024}).trim();
const read = file => JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const write = (file,data) => writeFileSync(file,JSON.stringify(data,null,2)+'\n');
const command = process.argv[2];
const window = slot();
const file = window.edition === 8 ? 'site/update.json' : 'site/brief.json';
const inputPath = '.redaction/selection.json';
const draftPath = process.argv[3] || '.redaction/brouillon.json';
const base = () => existsSync('site/brief.json') ? read('site/brief.json') : null;

function select() {
  const stores = [read('data/tweets.json')];
  // Retrouver le début de la fenêtre en cas de publication tardive.
  if (Date.parse(stores[0].window_start) > window.start) {
    const commits = git('log','-40','--format=%H','--','data/tweets.json').split('\n');
    for (const sha of commits.slice(1)) {
      const store = JSON.parse(git('show',sha+':data/tweets.json'));
      stores.push(store);
      if (Date.parse(store.window_start) <= window.start) break;
    }
  }
  const input = collect(stores,window);
  if (window.edition === 8) assert.equal(base()?.date,window.baseDate,'Brief de la veille indisponible');
  mkdirSync('.redaction',{recursive:true});
  write(inputPath,input);
  const lines = input.tweets.map(t=>JSON.stringify([t.id,t.created_at,t.author,t.text,t.quoted_text]));
  writeFileSync('.redaction/flux.jsonl',lines.join('\n')+'\n');
  console.log(input.meta);
}

function check() {
  const input = read(inputPath);
  assert.equal(input.meta.generatedAt,new Date(window.end).toISOString(),'Sélection périmée');
  assert(!existsSync(file) || read(file).date !== window.date,'Déjà publié');
  const result = assemble(input, read(draftPath), base());
  console.log(file, result.date, result.sections.length,'rubriques,',result.updates.length,'ajouts');
  return result;
}

function guard() {
  assert.equal(git('branch','--show-current'),'main');
  assert(/^https:\/\/(lhermyne@)?github\.com\/lhermyne\/L-Hermyne-Actu\.git$/.test(git('remote','get-url','origin')));
  assert.equal(git('status','--porcelain'),'','Copie de travail modifiée, synchronisation suspendue');
}

function publish() {
  guard();
  const result = check();
  write(file,result);
  const paths = [file];
  if (window.edition === 20) {
    write('site/update.json',{});
    paths.push('site/update.json');
  }
  git('add','--',...paths);
  git('-c','user.name=Le Brief','-c','user.email=brief@users.noreply.github.com',
    'commit','-m','Le Brief du '+window.date+' à '+window.edition+' h','--',...paths);
  for (let n=0;n<3;n++) {
    try {
      git('push','origin','HEAD:main');
      console.log('Édition envoyée',git('rev-parse','HEAD'));
      return;
    } catch (error) {
      if (n===2) throw error;
      git('fetch','origin','main');
      if (git('merge-base','HEAD','origin/main')===git('rev-parse','HEAD')) return;
      const changes = git('diff','--name-only','HEAD^...origin/main');
      assert(changes && changes.split('\n').every(p=>p.startsWith('data/')), 'Conflit hors collecte, vérifier avant de republier');
      git('-c','user.name=Le Brief','-c','user.email=brief@users.noreply.github.com','rebase','origin/main');
    }
  }
}

switch (command) {
  case 'preparer':
    guard();
    git('pull','--ff-only','origin','main');
    assert.equal(git('rev-parse','HEAD'),git('rev-parse','origin/main'),'Commit local à examiner');
    if (existsSync(file) && read(file).date === window.date) console.log('Déjà publié');
    else select();
    break;
  case 'local': select(); break;
  case 'verifier': check(); break;
  case 'publier': publish(); break;
  default: throw new Error('Commande attendue : preparer, local, verifier ou publier');
}
