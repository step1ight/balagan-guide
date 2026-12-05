export function botCommands(locale){
  return locale==='en'?[
    {command:'start',description:'Open the guide'},
    {command:'report',description:'Report a bug or suggest an improvement'},
    {command:'language',description:'Change language'},
  ]:[
    {command:'start',description:'Открыть справочник'},
    {command:'report',description:'Сообщить о баге или предложить улучшение'},
    {command:'language',description:'Сменить язык'},
  ];
}
