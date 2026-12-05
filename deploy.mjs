import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=dirname(fileURLToPath(import.meta.url));
const cliRoot=join(root,'node_modules','@tgcloud','cli');
const cliPackage=JSON.parse(readFileSync(join(cliRoot,'package.json'),'utf8'));
const cli=join(cliRoot,typeof cliPackage.bin==='string'?cliPackage.bin:cliPackage.bin.tgcloud);

function run(args){
  execFileSync(process.execPath,[cli,...args],{cwd:root,stdio:'inherit'});
}
const result=spawnSync(process.execPath,[cli,'push'],{cwd:root,encoding:'utf8',stdio:['inherit','pipe','inherit']});
process.stdout.write(result.stdout??'');
if(result.status!==0)process.exit(result.status??1);
run(['migrate','--safe']);

const url=/https:\/\/app\d+\.tgcloud\.ai(?:\/|\b)/i.exec(result.stdout??'')?.[0];
if(url){
  // The menu configuration runs from the authenticated CLI and is not deployed.
  const name='configureMenu_'+Date.now();
  const module=join(root,'tgcloud','endpoints',name+'.js');
  const source=[
    "import {api,db} from 'sdk';",
    'export default async function(){',
    '  const url='+JSON.stringify(url)+';',
    '  const reportChat='+JSON.stringify(process.env.REPORT_CHAT_ID??'')+';',
    '  const reportThread='+JSON.stringify(process.env.REPORT_THREAD_ID??'')+';',
    "  const me=await api.getMe({});",
    "  if(me.username?.toLowerCase()!=='balaganguidebot')throw new Error('Use the @BalaganGuidebot token.');",
    "  if(reportChat){",
    "    const id=Number(reportChat);",
    "    if(!Number.isSafeInteger(id)||id>=0)throw new Error('Provide a private report group ID.');",
    "    const group=await api.getChat({chat_id:id});",
    "    if(!['group','supergroup'].includes(group.type)||group.username||group.active_usernames?.length)throw new Error('The report group must be private.');",
    "    await db.run('INSERT INTO report_inbox (id,chat_id,thread_id) VALUES (1,:chat,:thread) ON CONFLICT(id) DO UPDATE SET chat_id=excluded.chat_id,thread_id=excluded.thread_id',{':chat':id,':thread':Number(reportThread)||null});",
    "  }",
    "  await api.setChatMenuButton({menu_button:{type:'web_app',text:'Открыть справочник',web_app:{url}}});",
    "  await api.setMyCommands({commands:[{command:'start',description:'Открыть справочник'},{command:'report',description:'Сообщить о баге или предложить улучшение'}]});",
    "  await api.setMyCommands({language_code:'en',commands:[{command:'start',description:'Open the guide'},{command:'report',description:'Report a bug or suggest an improvement'}]});",
    '  return {url};',
    '}',
  ].join('\n');
  writeFileSync(module,source,{flag:'wx'});
  try{run(['run','endpoints/'+name,'{}'])}finally{unlinkSync(module)}
}else{
  console.log('Use the published Mini App URL in BotFather → Menu Button.');
}
try{run(['run','endpoints/getStats','{summary:true}'])}catch{
  console.warn('Initial stats refresh will retry automatically. The site includes a bundled snapshot.');
}
