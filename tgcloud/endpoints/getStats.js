import { db, fetch } from 'sdk';
import { statsFetchers } from '../lib/sources.js';
import { collectDaily } from '../lib/daily.js';

export default async function (input={}){
  const fetchers=statsFetchers(fetch);
  const stats=await collectDaily(db,fetchers);
  if(input.summary===true){
    if(stats.current.length<Object.keys(fetchers).length){
      throw new Error('Some sources have not updated for '+stats.day);
    }
    return {day:stats.day,updated:stats.current};
  }
  return stats;
}
