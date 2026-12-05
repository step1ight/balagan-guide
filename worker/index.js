import { DurableObject } from 'cloudflare:workers';
import { onCallback, onMessage } from '../tgcloud/lib/reports.js';

function telegramApi(token){
  return new Proxy({},{
    get:(_,method)=>async params=>{
      let response;
      try{
        response=await fetch('https://api.telegram.org/bot'+token+'/'+method,{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params),
          signal:AbortSignal.timeout(10_000),
        });
      }catch{throw new Error('Telegram '+method+' is unreachable.');}
      const data=await response.json();
      if(!response.ok||!data.ok)throw new Error('Telegram '+method+' failed ('+(data.error_code??response.status)+')');
      return data.result;
    },
  });
}

export default {
  async fetch(request,env){
    if(new URL(request.url).pathname!=='/telegram')return new Response(null,{status:404});
    if(request.method!=='POST')return new Response(null,{status:405});
    if(!env.WEBHOOK_SECRET||request.headers.get('X-Telegram-Bot-Api-Secret-Token')!==env.WEBHOOK_SECRET){
      return new Response(null,{status:403});
    }

    const update=await request.json();
    const chat=update.message?.chat??update.callback_query?.message?.chat;
    if(!Number.isSafeInteger(chat?.id))return new Response(null,{status:204});
    if(chat.type!=='private'&&!(update.message?.reply_to_message&&chat.id===Number(env.REPORT_CHAT_ID)&&
      ['group','supergroup'].includes(chat.type)))return new Response(null,{status:204});
    return env.REPORT_CHATS.getByName(String(chat.id)).fetch(new Request(request.url,{
      method:'POST',body:JSON.stringify(update),
    }));
  },
};

export class ReportChat extends DurableObject {
  async #reportRestrictions(){
    const values=await this.ctx.storage.get(['report:blocked','report:next-at']);
    return {blocked:values.get('report:blocked')===true,nextAt:values.get('report:next-at')??0};
  }

  async setReportBan(blocked){
    if(blocked)await this.ctx.storage.put('report:blocked',true);
    else await this.ctx.storage.delete('report:blocked');
  }

  async fetch(request){
    const update=await request.json();
    return this.ctx.blockConcurrencyWhile(async ()=>{
      try{
        const services={
          api:telegramApi(this.env.BOT_TOKEN??this.env.token),
          botUsername:'BalaganGuideBot',
          appUrl:async()=>this.env.MINI_APP_URL,
          getLanguage:()=>this.ctx.storage.get('language'),
          setLanguage:(_chatId,language)=>this.ctx.storage.put('language',language),
          getReportRestrictions:()=>this.#reportRestrictions(),
          setReportBan:(chatId,blocked)=>this.env.REPORT_CHATS.getByName(String(chatId)).setReportBan(blocked),
          claimReportSlot:async(_chatId,now,nextAt)=>{
            const restrictions=await this.#reportRestrictions();
            if(restrictions.blocked||restrictions.nextAt>now)return false;
            await this.ctx.storage.put('report:next-at',nextAt);
            return true;
          },
          releaseReportSlot:()=>this.ctx.storage.delete('report:next-at'),
          inbox:async()=>this.env.REPORT_CHAT_ID?{
            chatId:Number(this.env.REPORT_CHAT_ID),threadId:Number(this.env.REPORT_THREAD_ID)||null,
          }:null,
          claimDelivery:async key=>{
            if(await this.ctx.storage.get('sent:'+key))return false;
            await this.ctx.storage.put('sent:'+key,Date.now());
            return true;
          },
          saveDelivery:async()=>{
            if(!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(Date.now()+2*86_400_000);
          },
          releaseDelivery:key=>this.ctx.storage.delete('sent:'+key),
        };
        const key='update:'+update.update_id;
        if(await this.ctx.storage.get(key))return new Response(null,{status:204});
        if(update.callback_query)await onCallback(update.callback_query,services);
        else if(update.message)await onMessage(update.message,services);
        await this.ctx.storage.put(key,Date.now());
        if(!await this.ctx.storage.getAlarm())await this.ctx.storage.setAlarm(Date.now()+2*86_400_000);
        return new Response(null,{status:204});
      }catch(error){
        console.warn('Telegram update could not be processed',error.message);
        return new Response(null,{status:502});
      }
    });
  }

  async alarm(){
    const cutoff=Date.now()-2*86_400_000;
    const prefixes=['sent:','update:'];
    const recentEntries=await Promise.all(prefixes.map(prefix=>this.ctx.storage.list({prefix})));
    const entries=new Map(recentEntries.flatMap(group=>[...group]));
    const expired=[...entries].filter(([,time])=>time<=cutoff).map(([key])=>key);
    for(let start=0;start<expired.length;start+=100)await this.ctx.storage.delete(expired.slice(start,start+100));
    if(expired.length<entries.size)await this.ctx.storage.setAlarm(Date.now()+86_400_000);
  }
}
