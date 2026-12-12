import { readFile, writeFile } from 'node:fs/promises';
import { statsFetchers } from '../tgcloud/lib/sources.js';
import { moscowDay } from '../tgcloud/lib/daily.js';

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
    const response=await fetch(url,{signal:AbortSignal.timeout(8000)});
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
const fetchers=Object.entries(statsFetchers((url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(30_000)})));
const results=await Promise.allSettled(fetchers.map(async ([name,load])=>{
  const cached=sources[name];
  const hasLegacyBexKey=name==='counterpick'?Object.hasOwn(cached?.heroes??{},'bex_bogg'):
    Object.hasOwn(cached?.builds??{},'')||Object.hasOwn(cached?.heroItems??{},'');
  if(!hasLegacyBexKey&&cached?.fetchedAt&&moscowDay(Date.parse(cached.fetchedAt))===day)return;
  const snapshot=await load();
  saveSnapshot(name,{...snapshot,fetchedAt:new Date(now).toISOString()});
}));
results.forEach((result,index)=>{
  if(result.status==='rejected')console.warn('Stats not refreshed for '+fetchers[index][0]+': '+result.reason.message);
});
if(!Object.keys(sources).length&&process.env.GITHUB_EVENT_NAME==='schedule'){
  throw new Error('No stats are available. Keep the existing published version.');
}
await writeFile(new URL('../dist/stats.json',import.meta.url),JSON.stringify({day,sources}));
