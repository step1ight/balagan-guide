const moscowOffset=3*60*60*1000;
const leaseMs=120_000;
const retryMs=30*60*1000;

export function moscowDay(now=Date.now()){
  return new Date(now+moscowOffset).toISOString().slice(0,10);
}

export async function collectDaily(db,fetchers,now=Date.now()){
  const day=moscowDay(now);
  const sources={};
  const current=[];
  await Promise.all(Object.entries(fetchers).map(async ([provider,fetchSource])=>{
    await db.run('INSERT INTO midway_stats (provider) VALUES (:provider) ON CONFLICT(provider) DO NOTHING',{':provider':provider});
    const lease=now+leaseMs;
    const claim=await db.run(
      'UPDATE midway_stats SET locked_until=:lease WHERE provider=:provider AND sample_day<>:day AND locked_until<=:now AND retry_after<=:now',
      {':provider':provider,':day':day,':lease':lease,':now':now},
    );
    if(claim.rowsAffected){
      try{
        const result=await fetchSource();
        const payload=JSON.stringify({...result,fetchedAt:new Date(now).toISOString()});
        await db.run(
          'UPDATE midway_stats SET payload=:payload, sample_day=:day, locked_until=0, retry_after=0 WHERE provider=:provider AND locked_until=:lease',
          {':payload':payload,':day':day,':provider':provider,':lease':lease},
        );
      }catch(error){
        console.warn('Stats source failed',provider,error.message);
        await db.run(
          'UPDATE midway_stats SET locked_until=0, retry_after=:retry WHERE provider=:provider AND locked_until=:lease',
          {':provider':provider,':lease':lease,':retry':now+retryMs},
        );
      }
    }
    const stored=await db.get('SELECT payload,sample_day FROM midway_stats WHERE provider=:provider',{':provider':provider});
    if(stored?.payload)sources[provider]=JSON.parse(stored.payload);
    if(stored?.sample_day===day)current.push(provider);
  }));
  return {day,sources,current};
}
