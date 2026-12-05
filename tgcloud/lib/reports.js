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
  'Добро пожаловать в Балаган безумия! 🎪\nЗдесь собраны тиры и билды героев, рецепты реликвий, примочки и сувениры. Открой справочник, чтобы собрать героя и спланировать покупки перед забегом.',
  'Welcome to the Midway of Madness! 🎪\nHero builds, relic recipes, augments and souvenirs. Open the guide to plan your next Dota 2 run.',
];
const reportButton=['Репорт','Report'];
const lang=user=>user?.language_code?.split('-')[0]==='en'?1:0;
const keyboard=inline_keyboard=>({inline_keyboard});
const reportRow=index=>[{text:reportButton[index],callback_data:'report'}];
const preview={is_disabled:true};

export async function onCallback(query,{api,inbox}){
  if(!query.data?.match(/^report(?::(?:bug|idea))?$/))return;
  const index=lang(query.from);
  const chat=query.message?.chat;
  if(chat?.type!=='private'||chat.id!==query.from.id){
    await api.answerCallbackQuery({callback_query_id:query.id});
    return;
  }
  if(!await inbox()){
    await api.answerCallbackQuery({callback_query_id:query.id,show_alert:true,
      text:['Приём репортов ещё не подключён.','The report inbox is not connected yet.'][index]});
    return;
  }
  await api.answerCallbackQuery({callback_query_id:query.id});
  const category=query.data.split(':')[1];
  if(!category)return showCategories(api,chat.id,index);
  await api.sendMessage({chat_id:chat.id,text:choices[category].prompt[index],
    reply_markup:{force_reply:true,input_field_placeholder:['Напиши сообщение','Write a reply'][index]}});
}

async function showCategories(api,chatId,index){
  await api.sendMessage({chat_id:chatId,text:['Выбери тип репорта','Choose a report type'][index],
    reply_markup:keyboard(Object.entries(choices).map(([id,choice])=>[{text:choice.label[index],callback_data:'report:'+id}]))});
}

export async function onMessage(message,{api,inbox,claimDelivery,saveDelivery,releaseDelivery,botUsername,appUrl}){
  if(message.chat?.type!=='private'||!message.from||message.from.is_bot)return;
  const index=lang(message.from);
  const chatId=message.chat.id;
  const command=/^\/(start|report)(?:@(\w+))?(?:\s|$)/i.exec(message.text??'');
  if(command&&(!command[2]||command[2].toLowerCase()===botUsername.toLowerCase())){
    if(command[1].toLowerCase()==='report'){
      if(await inbox())await showCategories(api,chatId,index);
      else await api.sendMessage({chat_id:chatId,text:['Приём репортов ещё не подключён.','The report inbox is not connected yet.'][index]});
      return;
    }
    const url=await appUrl();
    const rows=[reportRow(index)];
    if(url)rows.unshift([{text:['Открыть справочник','Open the guide'][index],web_app:{url}}]);
    const markup=keyboard(rows);
    if(url){
      try{
        const base=url.endsWith('/')?url:url+'/';
        await api.sendPhoto({chat_id:chatId,photo:base+'bot/welcome.png',caption:welcome[index],reply_markup:markup});
        return;
      }catch{ /* The buttons remain available when Telegram cannot fetch the welcome image. */ }
    }
    await api.sendMessage({chat_id:chatId,text:welcome[index],reply_markup:markup});
    return;
  }

  const prompt=message.reply_to_message;
  if(!prompt?.from?.is_bot||prompt.from.username?.toLowerCase()!==botUsername.toLowerCase())return;
  const category=Object.keys(choices).find(id=>choices[id].prompt.includes(prompt.text));
  if(!category)return;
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
  const author=message.from.username?'@'+message.from.username:message.from.first_name;
  const header=(category==='bug'?'🐞 Баг':'💡 Предложение')+' · '+author+' · ID '+message.from.id;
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
  try{
    if(photo)await api.sendPhoto({...target,photo,caption:report});
    else if(document)await api.sendDocument({...target,document,caption:report});
    else await api.sendMessage({...target,text:report,link_preview_options:preview});
  }catch(error){
    await releaseDelivery(key);
    await api.sendMessage({chat_id:chatId,text:['Не удалось доставить репорт. Ответь на исходное сообщение чуть позже.','Could not deliver the report. Reply to the original message again in a moment.'][index]});
    return;
  }
  await saveDelivery(key);
  await api.sendMessage({chat_id:chatId,text:['Репорт отправлен. Спасибо!','Report sent. Thank you!'][index],
    reply_markup:keyboard([reportRow(index)])});
}
