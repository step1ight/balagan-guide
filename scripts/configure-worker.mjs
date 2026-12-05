import { createHash } from 'node:crypto';

const {BOT_TOKEN,MINI_APP_URL,WEBHOOK_URL,REPORT_CHAT_ID,REPORT_THREAD_ID}=process.env;
if(!BOT_TOKEN||!MINI_APP_URL||!WEBHOOK_URL||!/^-(?:100)?\d+$/.test(REPORT_CHAT_ID??'')){
  throw new Error('Configure BOT_TOKEN, MINI_APP_URL, WEBHOOK_URL and a private report group ID.');
}
const webhook=new URL('/telegram',WEBHOOK_URL);
const appUrl=new URL(MINI_APP_URL);
if(webhook.protocol!=='https:'||appUrl.protocol!=='https:')throw new Error('HTTPS required.');
const secret=createHash('sha256').update('balagan-webhook:'+BOT_TOKEN).digest('hex');
if(process.argv.includes('--worker-secrets')){
  process.stdout.write(JSON.stringify({
    BOT_TOKEN,WEBHOOK_SECRET:secret,MINI_APP_URL:appUrl.href,
    REPORT_CHAT_ID,REPORT_THREAD_ID:REPORT_THREAD_ID??'',
  }));
  process.exit();
}

async function telegram(method,body={}){
  let response;
  try{
    response=await fetch('https://api.telegram.org/bot'+BOT_TOKEN+'/'+method,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      signal:AbortSignal.timeout(15_000),
    });
  }catch{
    throw new Error('Could not reach the Telegram Bot API.');
  }
  const data=await response.json();
  if(!response.ok||!data.ok)throw new Error(method+' failed: '+data.description);
  return data.result;
}

const me=await telegram('getMe');
if(me.username?.toLowerCase()!=='balaganguidebot')throw new Error('The token must belong to @BalaganGuidebot.');
const group=await telegram('getChat',{chat_id:Number(REPORT_CHAT_ID)});
if(!['group','supergroup'].includes(group.type)||group.username||group.active_usernames?.length){
  throw new Error('Reports require a private group.');
}
const membership=await telegram('getChatMember',{chat_id:group.id,user_id:me.id});
if(!['member','administrator','creator'].includes(membership.status))throw new Error('Add the bot to the report group.');
await telegram('setMyCommands',{commands:[
  {command:'start',description:'Открыть справочник'},{command:'report',description:'Сообщить о баге или предложить улучшение'},
]});
await telegram('setMyCommands',{language_code:'en',commands:[
  {command:'start',description:'Open the guide'},{command:'report',description:'Report a bug or suggest an improvement'},
]});
await telegram('setChatMenuButton',{menu_button:{type:'web_app',text:'Открыть справочник',web_app:{url:appUrl.href}}});
await telegram('setWebhook',{url:webhook.href,secret_token:secret,allowed_updates:['message','callback_query']});
const status=await telegram('getWebhookInfo');
if(status.url!==webhook.href)throw new Error('Telegram returned a different webhook URL.');
console.log('Webhook and chat menu configured for @BalaganGuidebot.');
