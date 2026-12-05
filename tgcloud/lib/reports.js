import { botCommands } from './commands.js';

const choices={
  bug:{label:['Сообщить о баге','Report a bug'],prompt:[
    '🐞 Сообщение о баге\n\nОтветь на это сообщение. Напиши, что сломалось, где это произошло и как повторить. Можно приложить скриншот с подписью.',
    '🐞 Bug report\n\nReply to this message. Include what broke, where it happened and how to reproduce it. You can attach a screenshot with a caption.',
  ]},
  idea:{label:['Предложить улучшение','Suggest an improvement'],prompt:[
    '💡 Предложение по улучшению\n\nОтветь на это сообщение. Расскажи, что хочешь изменить и как это поможет в забеге. Можно приложить скриншот с подписью.',
    '💡 Improvement suggestion\n\nReply to this message. Explain what you would change and how it would help during a run. You can attach a screenshot with a caption.',
  ]},
};

const welcome=[
  'Добро пожаловать в Балаган безумия! 🎪\nЗдесь собраны тиры и билды героев, рецепты реликвий, примочки и сувениры. Открой справочник, чтобы собрать героя и спланировать покупки перед забегом.\n\nСправочник бесплатный для всех. Поддержка проекта добровольная.',
  'Welcome to the Midway of Madness! 🎪\nHero builds, relic recipes, augments and souvenirs. Open the guide to plan your next Dota 2 run.\n\nThe guide is free for everyone. Supporting the project is optional.',
];
const reportButton=['Репорт','Report'];
const supportButton=['Поддержать проект','Support the project'];
const supportUrl='https://pay.cloudtips.ru/p/e3e7082a';
const accountLanguage=user=>user?.language_code?.split('-')[0]==='en'?'en':'ru';
const languageIndex=locale=>locale==='en'?1:0;
const keyboard=inline_keyboard=>({inline_keyboard});
const reportRow=index=>[{text:reportButton[index],callback_data:'report'}];
const preview={is_disabled:true};
const reportTypes={bug:'🐞 Баг',idea:'💡 Предложение'};
const reportInterval=10*60_000;

async function reportNotice(services,chatId,index){
  const {blocked,nextAt}=await services.getReportRestrictions(chatId);
  if(blocked)return ['Отправка репортов для твоего аккаунта заблокирована.','Reporting is blocked for your account.'][index];
  const minutes=Math.ceil((nextAt-Date.now())/60_000);
  if(minutes>0)return [
    `Можно отправить один репорт каждые 10 минут. До следующего репорта ещё ${minutes} мин.`,
    `You can send one report every 10 minutes. Try again in ${minutes} min.`,
  ][index];
}

export async function onCallback(query,services){
  const {api,inbox,getLanguage,setLanguage}=services;
  const language=/^language:(ru|en)$/.exec(query.data??'')?.[1];
  if(!language&&!query.data?.match(/^report(?::(?:bug|idea|back))?$/))return;
  const chat=query.message?.chat;
  if(chat?.type!=='private'||chat.id!==query.from.id){
    await api.answerCallbackQuery({callback_query_id:query.id});
    return;
  }
  if(language){
    await setLanguage(chat.id,language);
    await api.answerCallbackQuery({callback_query_id:query.id});
    return showWelcome(chat.id,language,services);
  }
  const locale=await getLanguage(chat.id)??accountLanguage(query.from);
  const index=languageIndex(locale);
  const category=query.data.split(':')[1];
  if(category==='back'){
    await api.answerCallbackQuery({callback_query_id:query.id});
    return showWelcome(chat.id,locale,services,query.message.message_id);
  }
  const notice=await inbox()?await reportNotice(services,chat.id,index):
    ['Приём репортов ещё не подключён.','The report inbox is not connected yet.'][index];
  if(notice)return api.answerCallbackQuery({callback_query_id:query.id,show_alert:true,text:notice});
  await api.answerCallbackQuery({callback_query_id:query.id});
  if(!category)return showCategories(api,chat.id,index);
  await api.sendMessage({chat_id:chat.id,text:choices[category].prompt[index],
    reply_markup:{force_reply:true,input_field_placeholder:['Напиши сообщение','Write a reply'][index]}});
}

function showLanguages(api,chatId){
  return api.sendMessage({chat_id:chatId,text:'Выбери язык / Choose your language',
    reply_markup:keyboard([[{text:'RU',callback_data:'language:ru'},{text:'EN',callback_data:'language:en'}]])});
}

async function showWelcome(chatId,locale,{api,appUrl},messageId){
  const index=languageIndex(locale);
  const currentUrl=await appUrl();
  const [address,fragment]=(currentUrl??'').split('#',2);
  const [path,query='']=address.split('?',2);
  const params=query.split('&').filter(param=>param&&!param.startsWith('lang='));
  const url=path?path+'?'+[...params,'lang='+locale].join('&')+(fragment?'#'+fragment:''):null;
  const rows=[reportRow(index),[{text:supportButton[index],url:supportUrl}]];
  if(url)rows.unshift([{text:['Открыть справочник','Open the guide'][index],web_app:{url}}]);
  const markup=keyboard(rows);
  if(messageId)return api.editMessageText({chat_id:chatId,message_id:messageId,text:welcome[index],reply_markup:markup});
  const settings=[
    api.setMyCommands({scope:{type:'chat',chat_id:chatId},commands:botCommands(locale)}),
  ];
  if(url)settings.push(api.setChatMenuButton({chat_id:chatId,menu_button:{type:'web_app',text:'Open',web_app:{url}}}));
  const applied=Promise.allSettled(settings);
  try{
    if(url){
      const photo=path.replace(/\/$/,'')+'/bot/welcome.png';
      try{
        await api.sendPhoto({chat_id:chatId,photo,caption:welcome[index],reply_markup:markup});
        return;
      }catch{ /* Keep the welcome actions if the image cannot be fetched. */ }
    }
    await api.sendMessage({chat_id:chatId,text:welcome[index],reply_markup:markup});
  }finally{
    const results=await applied;
    if(results.some(result=>result.status==='rejected'))console.warn('Could not update localized Telegram chat controls.');
  }
}

async function showCategories(api,chatId,index){
  const rows=Object.entries(choices).map(([id,choice])=>[{text:choice.label[index],callback_data:'report:'+id}]);
  rows.push([{text:['← Назад','← Back'][index],callback_data:'report:back'}]);
  await api.sendMessage({chat_id:chatId,text:['Выбери тип репорта','Choose a report type'][index],
    reply_markup:keyboard(rows)});
}

async function onInboxReply(message,{api,inbox,claimDelivery,saveDelivery,releaseDelivery,botUsername,setReportBan}){
  const report=message.reply_to_message;
  if(message.sender_chat||!report?.from?.is_bot||report.from.username?.toLowerCase()!==botUsername.toLowerCase())return;
  const contents=report.text??report.caption??'';
  const header=contents.split('\n',1)[0];
  const match=/^(🐞 Баг|💡 Предложение) · .+ · ID ([1-9]\d*)(?: · #([1-9]\d*))?$/u.exec(header);
  if(!match||(!match[3]&&contents.match(/ · ID [1-9]\d*/gu)?.length!==1))return;
  const chatId=Number(match[2]);
  const originalId=Number(match[3]);
  if(!Number.isSafeInteger(chatId))return;
  const moderation=/^\/(reportban|reportunban)(?:@(\w+))?(?:\s|$)/i.exec(message.text??'');
  if(moderation?.[2]&&moderation[2].toLowerCase()!==botUsername.toLowerCase())return;
  const destination=await inbox();
  if(message.chat.id!==destination?.chatId||
     (destination.threadId&&message.message_thread_id!==destination.threadId))return;
  const admins=await api.getChatAdministrators({chat_id:message.chat.id});
  if(!admins.some(member=>member.status==='creator'&&member.user.id===message.from.id))return;

  if(moderation){
    const blocked=moderation[1].toLowerCase()==='reportban';
    await setReportBan(chatId,blocked);
    return api.sendMessage({chat_id:message.chat.id,
      text:blocked?`Репорты от пользователя ${chatId} заблокированы.`:`Репорты от пользователя ${chatId} снова разрешены.`,
      reply_parameters:{message_id:message.message_id,allow_sending_without_reply:true},
      ...(message.message_thread_id?{message_thread_id:message.message_thread_id}:{})});
  }

  const key='inbox-reply:'+message.chat.id+':'+message.message_id;
  if(!await claimDelivery(key))return;
  const reply=Number.isSafeInteger(originalId)?{
    reply_parameters:{message_id:originalId,allow_sending_without_reply:true},
  }:{};
  const title=match[1]===reportTypes.bug?'💬 Ответ на баг-репорт':'💬 Ответ на предложение';
  const prefix=title+'\n\n';
  try{
    if(message.text&&prefix.length+message.text.length<=4096){
      await api.sendMessage({chat_id:chatId,text:prefix+message.text,
        entities:message.entities?.map(entity=>({...entity,offset:entity.offset+prefix.length})),
        link_preview_options:message.link_preview_options??preview,...reply});
    }else{
      const hasCaption=message.photo||message.document||message.video||message.animation||message.audio||message.voice;
      const caption=message.caption??'';
      await api.copyMessage({chat_id:chatId,from_chat_id:message.chat.id,message_id:message.message_id,...reply,
        ...(hasCaption&&prefix.length+caption.length<=1024?{
          caption:caption?prefix+caption:title,
          caption_entities:message.caption_entities?.map(entity=>({...entity,offset:entity.offset+prefix.length})),
        }:{})});
    }
  }catch(error){
    await releaseDelivery(key);
    throw error;
  }
  await saveDelivery(key);
}

export async function onMessage(message,services){
  if(!message.from||message.from.is_bot)return;
  if(['group','supergroup'].includes(message.chat?.type)){
    try{
      await onInboxReply(message,services);
    }catch(error){
      if(message.chat.id!==(await services.inbox())?.chatId)throw error;
      await services.api.sendMessage({chat_id:message.chat.id,text:'Не удалось обработать сообщение в чате репортов.',
        ...(message.message_thread_id?{message_thread_id:message.message_thread_id}:{}),
        reply_parameters:{message_id:message.message_id,allow_sending_without_reply:true}});
    }
    return;
  }
  if(message.chat?.type!=='private')return;
  const {api,inbox,claimDelivery,saveDelivery,releaseDelivery,botUsername,getLanguage,claimReportSlot,releaseReportSlot}=services;
  const chatId=message.chat.id;
  const command=/^\/(start|report|language)(?:@(\w+))?(?:\s|$)/i.exec(message.text??'');
  if(command&&(!command[2]||command[2].toLowerCase()===botUsername.toLowerCase())){
    const action=command[1].toLowerCase();
    if(action==='language')return showLanguages(api,chatId);
    const locale=await getLanguage(chatId);
    if(action==='report'){
      const index=languageIndex(locale??accountLanguage(message.from));
      const notice=await inbox()?await reportNotice(services,chatId,index):
        ['Приём репортов ещё не подключён.','The report inbox is not connected yet.'][index];
      if(notice)await api.sendMessage({chat_id:chatId,text:notice});
      else await showCategories(api,chatId,index);
      return;
    }
    return locale?showWelcome(chatId,locale,services):showLanguages(api,chatId);
  }

  const prompt=message.reply_to_message;
  if(!prompt?.from?.is_bot||prompt.from.username?.toLowerCase()!==botUsername.toLowerCase())return;
  const category=Object.keys(choices).find(id=>choices[id].prompt.includes(prompt.text));
  if(!category)return;
  const index=languageIndex(await getLanguage(chatId)??accountLanguage(message.from));
  const destination=await inbox();
  if(!destination){
    await api.sendMessage({chat_id:chatId,text:['Приём репортов ещё не подключён.','The report inbox is not connected yet.'][index]});
    return;
  }
  const text=(message.text??message.caption??'').trim();
  const photo=message.photo?.at(-1)?.file_id;
  const document=message.document?.mime_type?.startsWith('image/')&&message.document.file_id;
  if(!text&&!photo&&!document){
    await api.sendMessage({chat_id:chatId,text:['Ответь на исходное сообщение текстом или приложи скриншот.','Reply to the original message with text or a screenshot.'][index]});
    return;
  }
  const author=(message.from.username?'@'+message.from.username:message.from.first_name).replace(/\s+/gu,' ').trim();
  const header=reportTypes[category]+' · '+author+' · ID '+message.from.id+' · #'+message.message_id;
  const report=header+(text?'\n\n'+text:'');
  const target={chat_id:destination.chatId,...(destination.threadId?{message_thread_id:destination.threadId}:{})};
  if(report.length>((photo||document)?1024:4096)){
    await api.sendMessage({chat_id:chatId,text:['Сократи текст и ответь на исходное сообщение ещё раз.','Shorten the text and reply to the original message again.'][index]});
    return;
  }
  const key=chatId+':'+prompt.message_id;
  if(Date.now()/1000-prompt.date>86_400||!await claimDelivery(key)){
    await api.sendMessage({chat_id:chatId,text:['Для нового репорта нажми кнопку ниже.','Use the button below to send another report.'][index],
      reply_markup:keyboard([reportRow(index)])});
    return;
  }
  const now=Date.now();
  const nextAt=now+reportInterval;
  let reserved;
  try{
    reserved=await claimReportSlot(chatId,now,nextAt);
    if(!reserved){
      await releaseDelivery(key);
      const notice=await reportNotice(services,chatId,index)??
        ['Попробуй отправить репорт ещё раз.','Please try sending your report again.'][index];
      return api.sendMessage({chat_id:chatId,text:notice});
    }
    if(photo)await api.sendPhoto({...target,photo,caption:report});
    else if(document)await api.sendDocument({...target,document,caption:report});
    else await api.sendMessage({...target,text:report,link_preview_options:preview});
  }catch(error){
    if(reserved)await releaseReportSlot(chatId,nextAt);
    await releaseDelivery(key);
    await api.sendMessage({chat_id:chatId,text:['Не удалось доставить репорт. Ответь на исходное сообщение чуть позже.','Could not deliver the report. Reply to the original message again in a moment.'][index]});
    return;
  }
  await saveDelivery(key);
  await api.sendMessage({chat_id:chatId,text:['Репорт отправлен. Спасибо!','Report sent. Thank you!'][index],
    reply_markup:keyboard([reportRow(index)])});
}
