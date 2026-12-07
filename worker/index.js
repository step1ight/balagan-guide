import { DurableObject } from 'cloudflare:workers';
import { onCallback, onMessage } from '../tgcloud/lib/reports.js';
import { telegramApi } from './telegram-api.js';
import { botCommand, isUpdatesCommand } from './updates.js';
export { Updates } from './updates.js';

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
    const command=botCommand(update.message?.text);
    if(isUpdatesCommand(update.message,command)){
      try{
        await env.UPDATES.getByName('broadcasts').onCommand(update.message,update.update_id);
        return new Response(null,{status:204});
      }catch(error){
        console.warn('Telegram updates command failed',error.message);
        return new Response(null,{status:502});
      }
    }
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
        const message=update.message;
        const callback=update.callback_query;
        const command=botCommand(message?.text);
        const stopButton=callback?.data==='updates:stop'&&callback.message?.chat.type==='private'&&
          callback.from?.id===callback.message.chat.id;
        if(message?.chat.type==='private'&&message.from?.id===message.chat.id&&!message.from.is_bot&&
          ['start','stop_updates'].includes(command?.name)){
          await this.env.UPDATES.getByName('broadcasts').setSubscription(message.chat.id,command.name==='start');
          if(command.name==='stop_updates'){
            const language=await services.getLanguage()??message.from.language_code;
            await services.api.sendMessage({chat_id:message.chat.id,text:
              language?.startsWith('en')?'Updates are off. Send /start to subscribe again.':
                'Рассылка отключена. Чтобы снова получать обновления, отправь /start.'});
          }
        }
        if(stopButton){
          const user=callback.from;
          await this.env.UPDATES.getByName('broadcasts').setSubscription(user.id,false);
          const language=await services.getLanguage()??user.language_code;
          await services.api.answerCallbackQuery({callback_query_id:callback.id,text:
            language?.startsWith('en')?'Updates are off. Send /start to subscribe again.':
              'Рассылка отключена. Чтобы снова получать обновления, отправь /start.'});
        }else if(callback)await onCallback(callback,services);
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
