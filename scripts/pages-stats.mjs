import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { parseStatsDota, statsDotaUrl, statsFetchers } from '../tgcloud/lib/sources.js';
import { moscowDay } from '../tgcloud/lib/daily.js';

// StatsDota publishes its build tables in the rendered event page.
async function loadStatsDotaPage(){
  const profile=await mkdtemp(join(tmpdir(),'balagan-stats-'));
  try{
    const {stdout}=await promisify(execFile)(process.env.CHROME_BIN || 'google-chrome',[
      '--headless','--disable-gpu','--no-first-run','--disable-background-networking',
      '--user-data-dir='+profile,'--dump-dom',statsDotaUrl,
    ],{timeout:45000,maxBuffer:12_000_000,windowsHide:true});
    return parseStatsDota(stdout);
  }finally{
    await rm(profile,{recursive:true,force:true,maxRetries:3});
  }
}

function checkSnapshot(name,snapshot,reference){
  if(!Number.isFinite(Date.parse(snapshot.sampleAt)))throw new Error('Missing sample date');
  const roster=name==='counterpick'?'heroes':'builds';
  if(!Object.keys(snapshot[roster]??{}).length)throw new Error('Empty '+roster);
  if(name==='counterpick'&&!snapshot.records?.length)throw new Error('Missing teams');
  if(name==='counterpick'){
    if(!snapshot.ranks)throw new Error('Missing or inconsistent medal breakdown');
    for(const [band,group] of Object.entries(reference?.ranks?.groups??{})){
      const current=snapshot.ranks.groups[band];
      if(!current)throw new Error('Missing rank '+band);
      for(const hero of Object.keys(group.heroes)){
        if(!current.heroes[hero])throw new Error('Missing rank '+band+' for '+hero);
      }
    }
  }
  if(!Object.keys(snapshot.heroItems??{}).length)throw new Error('Missing item rates');
  for(const hero of Object.keys(reference?.[roster]??{})){
    if(!snapshot[roster][hero])throw new Error('Missing '+roster+' for '+hero);
    if(name==='counterpick'&&reference.heroes[hero].tier&&!snapshot.heroes[hero].tier)throw new Error('Missing tier for '+hero);
    if(name==='statsdota'&&reference.builds[hero].order?.length&&!snapshot.builds[hero].order?.length)throw new Error('Missing skill order for '+hero);
    if(name==='statsdota'&&!snapshot.builds[hero].core?.length)throw new Error('Missing core items for '+hero);
  }
  for(const hero of Object.keys(reference?.heroItems??{})){
    const items=snapshot.heroItems[hero];
    if(!(items?.rows??items)?.length)throw new Error('Missing items for '+hero);
  }
}

const file=new URL('../dist/index.html',import.meta.url);
const html=await readFile(file,'utf8');
await writeFile(file,html
  .replace('<head>','<head><meta name="pages-statistics">')
  .replaceAll('"/assets/','"./assets/'));

const baseUrl=process.env.PAGES_URL;
let previous={sources:{}};
if(baseUrl){
  try{
    const url=new URL(baseUrl.replace(/\/$/,'')+'/stats.json');
    const response=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(12000)});
    if(response.ok)previous=await response.json();
  }catch{
    console.warn('Previous stats snapshot is unavailable.');
  }
}
const now=Date.now();
const day=moscowDay(now);
const sources={...previous.sources};
const timestamp=value=>Date.parse(value)||0;
function saveSnapshot(name,snapshot){
  const cached=sources[name];
  const comparison=timestamp(snapshot.sampleAt)-timestamp(cached?.sampleAt)||
    timestamp(snapshot.fetchedAt)-timestamp(cached?.fetchedAt);
  if(!cached||comparison>=0)sources[name]=snapshot;
}
const manualFile=new URL('manual-stats.json',import.meta.url);
const manualText=await readFile(manualFile,'utf8').catch(error=>{
  if(error.code==='ENOENT')return '{}';
  throw error;
});
for(const [name,snapshot] of Object.entries(JSON.parse(manualText)))saveSnapshot(name,snapshot);
const {counterpick}=statsFetchers((url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(30_000)}));
const fetchers=Object.entries({counterpick,statsdota:loadStatsDotaPage});
const results=await Promise.allSettled(fetchers.map(async ([name,load])=>{
  const cached=sources[name];
  const hasLegacyBexKey=name==='counterpick'?Object.hasOwn(cached?.heroes??{},'bex_bogg'):
    Object.hasOwn(cached?.builds??{},'')||Object.hasOwn(cached?.heroItems??{},'');
  if(process.env.GITHUB_EVENT_NAME!=='workflow_dispatch'&&!hasLegacyBexKey&&cached?.fetchedAt&&moscowDay(Date.parse(cached.fetchedAt))===day)return;
  const snapshot=await load();
  checkSnapshot(name,snapshot,hasLegacyBexKey?null:cached);
  if(timestamp(snapshot.sampleAt)<timestamp(cached?.sampleAt))throw new Error('Source returned an older sample');
  saveSnapshot(name,{...snapshot,fetchedAt:new Date(now).toISOString()});
}));
results.forEach((result,index)=>{
  const name=fetchers[index][0];
  if(result.status==='rejected')console.warn('::warning::Stats not refreshed for '+name+': '+result.reason.message.split('\n')[0]);
  if(now-timestamp(sources[name]?.sampleAt)>86400000)console.warn('::warning::'+name+' data is older than 24 hours');
  console.log(name,'sample:',sources[name]?.sampleAt,'fetched:',sources[name]?.fetchedAt);
});
if(fetchers.some(([name],index)=>!sources[name]||(baseUrl&&!previous.sources?.[name]&&results[index].status==='rejected'))){
  throw new Error('Cannot safely publish without current or previously published statistics.');
}
await writeFile(new URL('../dist/stats.json',import.meta.url),JSON.stringify({day,sources}));
