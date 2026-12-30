export const counterpickUrl='https://dotacounterpick.com/midway-of-madness';
export const statsDotaUrl='https://statsdota.com/en/events/balagan-bezumiya';
const userAgent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141.0.0.0 Safari/537.36';

function slug(value){
  const key=value.toLowerCase().replace(/[- ]/g,'_');
  return ({timbersaw:'shredder',windranger:'windrunner',bex_bogg:'bex',bex_and_bogg:'bex'})[key]??key;
}
function isRate(value){return Number.isFinite(value)&&value>=0&&value<=100}
function clean(markup){
  return markup.replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/\s+/g,' ').trim();
}

function readCounterLiteral(bundle,field){
  const start=new RegExp('\\{updated:(?:\x60[^\x60]+\x60|"[^"]+"),'+field+':').exec(bundle)?.index;
  if(start===undefined)throw new Error('DotaCounterPick data block is missing');
  // Decode the public bundle's object literals as JSON without running its scripts.
  const token=new RegExp('"(?:[^"\\\\]|\\\\.)*"|\x60(?:[^\x60\\\\]|\\\\.)*\x60|!0|!1|-?(?:0[xX][\\da-fA-F]+|(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[eE][+-]?\\d+)?)|[A-Za-z_$][\\w$]*|[{}\\[\\]:,]|\\s+','sy');
  token.lastIndex=start;
  const json=[];
  let depth=0;
  for(let match; (match=token.exec(bundle));){
    const word=match[0];
    if(/^\s/.test(word))continue;
    if(word==='{'||word==='[')depth++;
    if(word==='}'||word===']')depth--;
    if(word.charCodeAt(0)===96){
      const body=word.slice(1,-1).replace(/\\\x60/g,'\x60').replace(/\\'/g,"'").replace(/(?<!\\)"/g,'\\"');
      json.push('"'+body.replace(/\r/g,'\\r').replace(/\n/g,'\\n')+'"');
    }else if(/^-?0x/i.test(word)){
      json.push(String(Number.parseInt(word,16)));
    }else if(word==='!0'||word==='!1'){
      json.push(word==='!0'?'true':'false');
    }else if(word[0]!=='"'&&bundle[token.lastIndex]===':'){
      json.push(JSON.stringify(word));
    }else{
      json.push(word.replace(/^(-?)\./,(_,sign)=>sign+'0.'));
    }
    if(depth===0)return JSON.parse(json.join(''));
  }
  throw new Error('DotaCounterPick data block is incomplete');
}

function rankStats(source,heroes){
  if(!Array.isArray(source.bands)||!source.bands.length)return null;
  const valid=row=>Number.isSafeInteger(row?.runs)&&row.runs>0&&isRate(row.winRate);
  const groups={};
  let total=0;
  for(const row of source.bands){
    if(!Number.isInteger(row.band)||row.band<0||row.band>8||groups[row.band]||!valid(row))return null;
    groups[row.band]={runs:row.runs,wr:row.winRate,heroes:{}};
    total+=row.runs;
  }
  if(total!==source.runs||!isRate(source.winRate))return null;
  for(const row of source.heroes){
    if(!heroes[slug(row.id)])continue;
    let count=0;
    for(const [key,stat] of Object.entries(row.bands??{})){
      if(!Object.hasOwn(groups,key)||!valid(stat)||stat.runs>groups[key].runs)return null;
      groups[key].heroes[slug(row.id)]={runs:stat.runs,wr:stat.winRate};
      count+=stat.runs;
    }
    if(count!==row.runs)return null;
  }
  return {runs:source.runs,wr:source.winRate,groups};
}

export function parseCounterpick(page,bundle){
  const source=readCounterLiteral(bundle,'runs');
  const tiers={};
  for(const [,cell] of page.matchAll(/<th\b[^>]*\bscope="row"[^>]*>(.*?)<\/th>/gis)){
    const id=/\/heroes\/([\w-]+)\.(?:png|webp)/.exec(cell)?.[1];
    const tier=/aria-label="([SABCD]) tier"/.exec(cell)?.[1];
    if(id&&tier)tiers[slug(id)]=tier;
  }
  const heroes={};
  const heroItems={};
  for(const row of source.heroes??[]){
    if(typeof row.id!=='string'||!isRate(row.winRate)||!Number.isFinite(row.strength))continue;
    const id=slug(row.id);
    heroes[id]={wr:row.winRate,pick:row.pickRate,strength:row.strength,runs:row.runs,tier:tiers[id]??null};
    const items=(row.items??[]).filter(item=>typeof item.key==='string'&&typeof item.name==='string'&&isRate(item.winRate))
      .map(item=>({key:item.key,name:item.name,wr:item.winRate,share:item.share,n:item.runs,event:item.event===true}));
    if(items.length)heroItems[id]={sample:row.sample,rows:items};
  }
  if(!Object.keys(heroes).length||!Number.isFinite(Date.parse(source.updated)))throw new Error('DotaCounterPick hero records are empty');
  const records=[];
  for(const [,heading,list] of page.matchAll(/<h3\b[^>]*>((?:(?!<\/h3>).)*)<\/h3>\s*<ul\b[^>]*>(.*?)<\/ul>/gis)){
    if(!['Best teams','Teams to avoid'].includes(clean(heading)))continue;
    for(const [,line] of list.matchAll(/<li\b[^>]*>(.*?)<\/li>/gis)){
      const lineup=[...line.matchAll(/\/heroes\/([\w-]+)\.(?:png|webp)/g)].map(([,id])=>slug(id));
      const result=/(\d+(?:\.\d+)?)\s*%\s*([\d, ]+)\s*runs/.exec(clean(line));
      if(lineup.length===4&&result&&isRate(Number(result[1])))records.push({
        heroes:lineup,wr:Number(result[1]),games:Number(result[2].replace(/\D/g,'')),
      });
    }
  }
  return {heroes,heroItems,records,ranks:rankStats(source,heroes),sampleAt:source.updated};
}

function* flightProps(page){
  const wire=[...page.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map(([,part])=>JSON.parse(part)).join('');
  for(const row of wire.split('\n')){
    const colon=row.indexOf(':');
    if(colon<0||!['[','{'].includes(row[colon+1]))continue;
    let stack;
    try{stack=[JSON.parse(row.slice(colon+1))]}catch{continue}
    while(stack.length){
      const entry=stack.pop();
      if(!entry||typeof entry!=='object')continue;
      if(Array.isArray(entry.heroes)&&entry.heroes.length)yield entry;
      for(const value of Object.values(entry))if(value&&typeof value==='object')stack.push(value);
    }
  }
}
function statsDotaRecord(row){
  if(typeof row?.name!=='string')return null;
  const key=/\/([\w-]+)\.(?:png|webp)$/.exec(row.img??'')?.[1]??'';
  return {id:row.id??null,name:row.name.slice(0,120),key,event:row.event===true||row.name.includes('(event)')};
}
export function parseStatsDota(page,now=new Date()){
  const builds={};
  const heroItems={};
  for(const {heroes} of flightProps(page)){
    for(const row of heroes){
      const id=Number(row?.id)===150?'bex':typeof row?.slug==='string'?slug(row.slug):'';
      if(!id)continue;
      if(Array.isArray(row.items)){
        const items=row.items.filter(item=>isRate(item?.wr)&&Number.isInteger(item.n)&&item.n>0)
          .flatMap(item=>{
            const info=statsDotaRecord(item);
            return info?[{...info,wr:item.wr,n:item.n,share:item.pct??null}]:[];
          });
        if(items.length)heroItems[id]=items;
      }
      if(!Array.isArray(row.core)||!Array.isArray(row.order))continue;
      const build={ult:statsDotaRecord(row.ult)};
      for(const kind of ['core','extra','prio','order']){
        build[kind]=Array.isArray(row[kind])?row[kind].map(statsDotaRecord).filter(Boolean):[];
      }
      if(build.core.length||build.prio.length)builds[id]=build;
    }
  }
  if(!Object.keys(builds).length)throw new Error('StatsDota builds are empty');
  const stamp=/updated ([A-Za-z]+ \d+) at (\d{1,2}:\d\d [AP]M) UTC/i.exec(clean(page));
  let sampleAt=null;
  if(stamp){
    const year=now.getUTCFullYear();
    const parse=value=>Date.parse(stamp[1]+' '+value+' '+stamp[2]+' UTC');
    const estimate=parse(year);
    if(Number.isFinite(estimate))sampleAt=new Date(estimate>now.getTime()+86_400_000?parse(year-1):estimate).toISOString();
  }
  return {builds,heroItems,sampleAt};
}

// The event can be split into its own module or included in the main bundle.
// Resolve the current asset hashes from the public event page on every refresh.
function counterpickAssets(page){
  const route=[...page.matchAll(/<link\b(?=[^>]*\brel=["']modulepreload["'])[^>]*\bhref=["'](\/(?:assets|static)\/(?:Event|Midway)(?:[-.][\w.-]+)?\.js)["']/gi)];
  const main=[...page.matchAll(/<script\b(?=[^>]*\btype=["']module["'])[^>]*\bsrc=["'](\/(?:assets|static)\/[\w.-]+\.js)["']/gi)];
  return new Set([...route,...main].map(match=>match[1]));
}

export function statsFetchers(fetch){
  async function fetchText(url,referer){
    const headers={'User-Agent':userAgent,'Cache-Control':'no-cache'};
    if(referer)headers.Referer=referer;
    const response=await fetch(url,{headers});
    if(!response.ok)throw new Error('HTTP '+response.status);
    return response.text();
  }
  return {
    async counterpick(){
      const page=await fetchText(counterpickUrl);
      let problem;
      for(const path of counterpickAssets(page)){
        try{
          const bundle=await fetchText(new URL(path,counterpickUrl).href,counterpickUrl);
          if(!/\{updated:(?:\x60[^\x60]+\x60|"[^"]+"),runs:/.test(bundle))continue;
          const result=parseCounterpick(page,bundle);
          if(!result.ranks)throw new Error('Inconsistent DotaCounterPick rank totals');
          return result;
        }catch(error){problem=error}
      }
      throw problem??new Error('No DotaCounterPick event data in linked modules');
    },
    async statsdota(){return parseStatsDota(await fetchText(statsDotaUrl))},
  };
}
