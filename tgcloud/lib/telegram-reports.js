import { api, db } from 'sdk';

export const reportServices={
  api,
  botUsername:'BalaganGuideBot',
  async appUrl(){
    const menu=await api.getChatMenuButton({});
    return menu?.type==='web_app'?menu.web_app.url:null;
  },
  async getLanguage(chatId){
    const row=await db.get('SELECT language FROM bot_languages WHERE chat_id=:chat',{':chat':chatId});
    return row?.language;
  },
  async setLanguage(chatId,language){
    await db.run('INSERT INTO bot_languages (chat_id,language) VALUES (:chat,:language) ON CONFLICT(chat_id) DO UPDATE SET language=excluded.language',
      {':chat':chatId,':language':language});
  },
  async getReportRestrictions(chatId){
    const row=await db.get('SELECT blocked,next_at FROM report_limits WHERE chat_id=:chat',{':chat':chatId});
    return {blocked:row?.blocked===1,nextAt:row?.next_at??0};
  },
  async setReportBan(chatId,blocked){
    await db.run('INSERT INTO report_limits (chat_id,blocked) VALUES (:chat,:blocked) ON CONFLICT(chat_id) DO UPDATE SET blocked=excluded.blocked',
      {':chat':chatId,':blocked':Number(blocked)});
  },
  async claimReportSlot(chatId,now,nextAt){
    const result=await db.run(`INSERT INTO report_limits (chat_id,next_at) VALUES (:chat,:next)
      ON CONFLICT(chat_id) DO UPDATE SET next_at=excluded.next_at WHERE blocked=0 AND next_at<=:now`,
      {':chat':chatId,':now':now,':next':nextAt});
    return Boolean(result.rowsAffected);
  },
  async releaseReportSlot(chatId,nextAt){
    await db.run('UPDATE report_limits SET next_at=0 WHERE chat_id=:chat AND next_at=:next',{':chat':chatId,':next':nextAt});
  },
  async inbox(){
    const row=await db.get('SELECT chat_id,thread_id FROM report_inbox WHERE id=1');
    return row?{chatId:row.chat_id,threadId:row.thread_id}:null;
  },
  async claimDelivery(key){
    const now=Date.now();
    await db.run('DELETE FROM report_deliveries WHERE expires_at<:now',{':now':now});
    const result=await db.run('INSERT OR IGNORE INTO report_deliveries (report_key,expires_at) VALUES (:key,:time)',
      {':key':key,':time':now+120_000});
    return Boolean(result.rowsAffected);
  },
  async saveDelivery(key){
    await db.run('UPDATE report_deliveries SET expires_at=:time WHERE report_key=:key',
      {':key':key,':time':Date.now()+2*86_400_000});
  },
  async releaseDelivery(key){
    await db.run('DELETE FROM report_deliveries WHERE report_key=:key',{':key':key});
  },
};
