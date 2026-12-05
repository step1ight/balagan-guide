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
