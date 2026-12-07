export function telegramApi(token){
  return new Proxy({},{
    get:(_,method)=>async params=>{
      let response,data;
      try{
        response=await fetch('https://api.telegram.org/bot'+token+'/'+method,{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params),
          signal:AbortSignal.timeout(10_000),
        });
        data=await response.json();
      }catch{throw new Error('Telegram '+method+' is unreachable.');}
      if(!response.ok||!data.ok){
        const telegramCode=data.error_code??response.status;
        throw Object.assign(new Error('Telegram '+method+' failed ('+telegramCode+')'),{
          telegramCode,retryAfter:data.parameters?.retry_after,telegramDescription:data.description,
        });
      }
      return data.result;
    },
  });
}
