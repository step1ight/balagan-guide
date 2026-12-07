import { DurableObject } from 'cloudflare:workers';
import { telegramApi } from './telegram-api.js';

const groupTitle='Балаган · Апдейты';
const groupTypes=new Set(['group','supergroup']);
const botUsername='balaganguidebot';
const broadcastPrompt='Ответь на это сообщение текстом рассылки. Бот сразу отправит его подписчикам.';
const batchSize=12;
const watchdogMs=30_000;
const sendIntervalMs=1_100;

export function botCommand(text){
  const parsed=/^\/(\w+)(?:@(\w+))?(?:\s|$)/i.exec(text??'');
  if(!parsed||(parsed[2]&&parsed[2].toLowerCase()!==botUsername))return null;
  return {name:parsed[1].toLowerCase(),body:text.slice(parsed[0].length).trim()};
}

export function isUpdatesMessage(message,command){
  const prompt=message?.reply_to_message;
  const isDraft=typeof message?.text==='string'&&prompt?.from?.is_bot&&
    prompt.from.username?.toLowerCase()===botUsername&&prompt.text===broadcastPrompt;
  return groupTypes.has(message?.chat?.type)&&Number.isSafeInteger(message.from?.id)&&!message.from.is_bot&&
    !message.sender_chat&&!message.forward_origin&&!message.via_bot&&
    (['updates_setup','broadcast','broadcast_status'].includes(command?.name)||isDraft);
}

export class Updates extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.sql=ctx.storage.sql;
    this.api=telegramApi(env.BOT_TOKEN??env.token);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS updates_group (id INTEGER PRIMARY KEY CHECK(id=1), chat_id INTEGER, owner_id INTEGER);
      CREATE TABLE IF NOT EXISTS updates_prompt (id INTEGER PRIMARY KEY CHECK(id=1), message_id INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS updates_users (chat_id INTEGER PRIMARY KEY, active INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS updates_jobs (
        id INTEGER PRIMARY KEY, chat_id INTEGER NOT NULL, message_id INTEGER NOT NULL,
        body TEXT, status TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0,
        unavailable INTEGER NOT NULL DEFAULT 0, unconfirmed INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS updates_targets (
        job INTEGER NOT NULL, chat_id INTEGER NOT NULL, state TEXT NOT NULL,
        PRIMARY KEY(job,chat_id)
      );
    `);
  }

  setSubscription(chatId,active){
    this.sql.exec(`INSERT INTO updates_users VALUES (?,?)
      ON CONFLICT(chat_id) DO UPDATE SET active=excluded.active`,chatId,Number(active));
  }

  #one(query,...bindings){return this.sql.exec(query,...bindings).toArray()[0];}
  #active(){return this.#one("SELECT * FROM updates_jobs WHERE status='active' ORDER BY id LIMIT 1");}
  #say(chatId,messageId,text,replyMarkup){
    return this.api.sendMessage({chat_id:chatId,text,reply_markup:replyMarkup,
      reply_parameters:{message_id:messageId,allow_sending_without_reply:true}});
  }

  async #connect(message){
    const reportId=Number(this.env.REPORT_CHAT_ID);
    const {chat,from}=message;
    if(!Number.isSafeInteger(reportId)||!reportId||chat.id===reportId||chat.title!==groupTitle)return;
    const [existing,newGroup,newAdmins]=await Promise.all([
      this.api.getChatAdministrators({chat_id:reportId}),
      this.api.getChat({chat_id:chat.id}),
      this.api.getChatAdministrators({chat_id:chat.id}),
    ]);
    const owns=admins=>admins.some(member=>member.status==='creator'&&member.user.id===from.id);
    if(newGroup.username||newGroup.active_usernames?.length||!owns(existing)||!owns(newAdmins))return;
    this.sql.exec('INSERT OR IGNORE INTO updates_group VALUES (1,?,?)',chat.id,from.id);
  }

  async onMessage(message,updateId){
    const command=botCommand(message?.text);
    if(!isUpdatesMessage(message,command)||!Number.isSafeInteger(updateId))return;
    const {chat,from,message_id:messageId}=message;
    let group=this.#one('SELECT chat_id,owner_id FROM updates_group WHERE id=1');
    if(command?.name==='updates_setup'&&!group){
      await this.#connect(message);
      group=this.#one('SELECT chat_id,owner_id FROM updates_group WHERE id=1');
    }
    if(!group||group.chat_id!==chat.id||group.owner_id!==from.id)return;
    if(command?.name==='updates_setup'){
      await this.#say(chat.id,messageId,
        'Группа подключена. Отправь /broadcast@BalaganGuideBot, затем пришли текст ответом на запрос бота. /broadcast_status покажет результат.');
      return;
    }
    if(command?.name==='broadcast_status'){
      const {count}=this.#one('SELECT COUNT(*) AS count FROM updates_users WHERE active=1');
      const last=this.#one('SELECT * FROM updates_jobs ORDER BY id DESC LIMIT 1');
      const status=!last?'Рассылок пока не было.':last.status==='active'?'Рассылка выполняется.':this.#summary(last);
      await this.#say(chat.id,messageId,'Подписчиков: '+count+'. '+status);
      return;
    }
    const previous=this.#one('SELECT status FROM updates_jobs WHERE id=?',updateId);
    if(previous){
      if(previous.status==='active'&&await this.ctx.storage.getAlarm()===null){
        await this.ctx.storage.setAlarm(Date.now()+1);
      }
      return;
    }
    const direct=command?.name==='broadcast';
    if(direct&&!command.body){
      const prompt=await this.#say(chat.id,messageId,broadcastPrompt,
        {force_reply:true,selective:true,input_field_placeholder:'Текст рассылки'});
      this.sql.exec('INSERT OR REPLACE INTO updates_prompt VALUES (1,?)',prompt.message_id);
      return;
    }
    const promptId=message.reply_to_message?.message_id;
    if(!direct&&(!Number.isSafeInteger(promptId)||this.#one('SELECT message_id FROM updates_prompt WHERE id=1')?.message_id!==promptId))return;
    const body=direct?command.body:message.text.trim();
    if(!body||body.length>4096){
      await this.#say(chat.id,messageId,'Текст рассылки должен содержать от 1 до 4096 символов.');
      return;
    }
    const result=this.ctx.storage.transactionSync(()=>{
      if(this.#active())return null;
      const {count}=this.#one('SELECT COUNT(*) AS count FROM updates_users WHERE active=1');
      if(!count)return 0;
      this.sql.exec("INSERT INTO updates_jobs (id,chat_id,message_id,body,status) VALUES (?,?,?,?,'active')",updateId,chat.id,messageId,body);
      this.sql.exec("INSERT INTO updates_targets SELECT ?,chat_id,'pending' FROM updates_users WHERE active=1",updateId);
      this.sql.exec('DELETE FROM updates_prompt WHERE id=1');
      return count;
    });
    if(result===null){
      await this.#say(chat.id,messageId,'Предыдущая рассылка ещё выполняется. Проверь /broadcast_status.');
      return;
    }
    if(!result){
      await this.#say(chat.id,messageId,'В списке рассылки пока нет подписчиков.');
      return;
    }
    await this.ctx.storage.setAlarm(Date.now()+1);
    await this.#say(chat.id,messageId,'Рассылка запущена. Получателей: '+result+'.');
  }

  #summary(job){
    return 'Рассылка завершена. Доставлено: '+job.sent+'. Недоступны: '+job.unavailable+
      '. Доставка не подтверждена: '+job.unconfirmed+'.';
  }

  async #deliver(job,chatId){
    if(this.#one('SELECT active FROM updates_users WHERE chat_id=?',chatId)?.active!==1)return {chatId,state:'unavailable'};
    try{
      await this.api.sendMessage({chat_id:chatId,text:job.body,link_preview_options:{is_disabled:true},
        reply_markup:{inline_keyboard:[[{text:'Отключить апдейты / Stop updates',callback_data:'updates:stop'}]]}});
      return {chatId,state:'sent'};
    }catch(error){
      if(error.telegramCode===429){
        return {chatId,state:'pending',delay:Math.max(sendIntervalMs,(Number(error.retryAfter)||5)*1000+100)};
      }
      if(error.telegramCode===403||(error.telegramCode===400&&/chat not found/i.test(error.telegramDescription??''))){
        this.setSubscription(chatId,false);
        return {chatId,state:'unavailable'};
      }
      return {chatId,state:'unconfirmed'};
    }
  }

  async alarm(){
    const job=this.#active();
    if(!job)return;
    await this.ctx.storage.setAlarm(Date.now()+watchdogMs);
    const targets=this.ctx.storage.transactionSync(()=>{
      this.sql.exec("UPDATE updates_targets SET state='unconfirmed' WHERE job=? AND state='sending'",job.id);
      const batch=this.sql.exec("SELECT chat_id FROM updates_targets WHERE job=? AND state='pending' ORDER BY chat_id LIMIT ?",job.id,batchSize).toArray();
      for(const row of batch)this.sql.exec("UPDATE updates_targets SET state='sending' WHERE job=? AND chat_id=?",job.id,row.chat_id);
      return batch;
    });
    if(targets.length){
      const results=await Promise.all(targets.map(({chat_id})=>this.#deliver(job,chat_id)));
      this.ctx.storage.transactionSync(()=>{
        for(const row of results)this.sql.exec('UPDATE updates_targets SET state=? WHERE job=? AND chat_id=?',row.state,job.id,row.chatId);
      });
      await this.ctx.storage.setAlarm(Date.now()+Math.max(sendIntervalMs,...results.map(result=>result.delay??0)));
      return;
    }
    const counts=Object.fromEntries(this.sql.exec('SELECT state, COUNT(*) AS total FROM updates_targets WHERE job=? GROUP BY state',job.id).toArray().map(row=>[row.state,row.total]));
    this.ctx.storage.transactionSync(()=>{
      this.sql.exec("UPDATE updates_jobs SET status='done',body=NULL,sent=?,unavailable=?,unconfirmed=? WHERE id=?",
        counts.sent??0,counts.unavailable??0,counts.unconfirmed??0,job.id);
      this.sql.exec('DELETE FROM updates_targets WHERE job=?',job.id);
    });
    await this.ctx.storage.deleteAlarm();
    const finished=this.#one('SELECT * FROM updates_jobs WHERE id=?',job.id);
    try{await this.#say(job.chat_id,job.message_id,this.#summary(finished));}catch{/* /broadcast_status keeps the result available. */}
  }
}
