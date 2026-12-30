import assert from 'node:assert/strict';
import test from 'node:test';
import {counterpickUrl, statsFetchers} from '../tgcloud/lib/sources.js';

const main='<script type="module" src="/assets/index-7a.js"></script>';
const event="<link href='/assets/Event-97_C.js' rel='modulepreload'>";
const header='<th scope="row"><img src="/heroes/axe.png"><i aria-label="A tier"></i></th>';
const stats='const stats={updated:"2026-12-28T23:25:50.000Z",runs:0x14,winRate:55,'+
  'bands:[{band:0,runs:1e1,winRate:50},{band:1,runs:10,winRate:60}],'+
  'heroes:[{id:"axe",winRate:55,pickRate:100,strength:-.5,runs:0X14,'+
  'bands:{0:{runs:10,winRate:50},1:{runs:0xa,winRate:60}},'+
  'items:[{key:"item",name:"0xff",event:!0,winRate:65,runs:0x10}]}]};';

function fixture(page,assets){
  const requests=[];
  const loaders=statsFetchers(async url=>{
    if(url===counterpickUrl)return new Response(header+page);
    requests.push(url);
    const body=assets[new URL(url).pathname];
    return new Response(body,{status:body?200:404});
  });
  return {load:loaders.counterpick,requests};
}

test('reads the linked event module and decodes numeric literals without modifying strings',async()=>{
  const {load,requests}=fixture(main+event,{'/assets/Event-97_C.js':stats});
  const result=await load();
  assert.deepEqual(requests,['https://dotacounterpick.com/assets/Event-97_C.js']);
  assert.equal(result.heroes.axe.tier,'A');
  assert.equal(result.heroes.axe.strength,-0.5);
  assert.deepEqual(result.ranks.groups[1].heroes.axe,{wr:60,runs:10});
  assert.equal(result.ranks.runs,20);
  const [item]=result.heroItems.axe.rows;
  assert.equal(item.n,16);
  assert.equal(item.name,'0xff');
  assert.equal(item.event,true);
});

test('supports the old main bundle and skips unrelated or unavailable modules',async()=>{
  for(const page of [main,main+event,main+event+'<link rel="modulepreload" href="https://example.org/assets/Event-123.js">']){
    const {load,requests}=fixture(page,{'/assets/index-7a.js':stats,'/assets/Event-97_C.js':page===main+event?'const other=1;':null});
    assert.equal((await load()).heroes.axe.runs,20);
    assert.ok(requests.every(url=>url.startsWith('https://dotacounterpick.com/assets/')));
  }
});

test('finds both the event module and the main bundle under /static/',async()=>{
  const page=main.replace('/assets/','/static/')+event.replace('/assets/','/static/');
  const route='/static/Event-97_C.js';
  const entry='/static/index-7a.js';
  for(const path of [route,entry]){
    const {load,requests}=fixture(page,{[path]:stats});
    assert.equal((await load()).ranks.runs,20);
    assert.deepEqual(requests.map(url=>new URL(url).pathname),path===route?[route]:[route,entry]);
  }
});

test('rejects incomplete or inconsistent rank data',async()=>{
  for(const invalid of [stats.replace('0X14','18'),stats.replace('band:1','band:0'),stats.replace('runs:0x14','runs:21')]){
    const {load}=fixture(event,{'/assets/Event-97_C.js':invalid});
    await assert.rejects(load,/rank totals/);
  }
});
