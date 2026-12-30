// drive.mjs <side> <tree> <port> <apiPort> [only,only]: history, silent request, follow-up, SIGTERM, start, look, question, resume twice
import fs from 'node:fs';import {spawn,execFileSync} from 'node:child_process';import {DatabaseSync} from 'node:sqlite';
const [,,side,tree,port,api,only]=process.argv,R=process.env.RIG,D=`${R}/sstate/${side}`,LOG=`${R}/api-${side}.jsonl`,MODE=`${R}/mode-${side}`,zz=ms=>new Promise(r=>setTimeout(r,ms)),id=()=>crypto.randomUUID();
const t0=Date.now(),say_=(...a)=>console.log(`[${((Date.now()-t0)/1000).toFixed(0)}s ${side}]`,...a);
fs.writeFileSync(MODE,'reply');fs.writeFileSync(LOG,'');
const CP=String(+api+10),CU=`http://127.0.0.1:${CP}`,A2=null;
const env={...process.env,CURSOR_BACKEND_URL:CU,CURSOR_API_ENDPOINT:CU,T3CODE_TELEMETRY_ENABLED:'false'};for(const k of ['T3CODE_PORT','T3CODE_HOST','T3CODE_HOME'])delete env[k];let srv,token,ws,n=1;const wait=new Map();
const up=async()=>{const o=fs.openSync(D+'/server.log','a');srv=spawn(process.execPath,['src/bin.ts','--mode','web','--no-browser','--host','127.0.0.1','--port',port,'--base-dir',D,'--auto-bootstrap-project-from-cwd',R+'/demo-'+side],{cwd:tree+'/apps/server',env,stdio:['ignore',o,o]});
 for(let i=0;;i++){try{if((await fetch(`http://127.0.0.1:${port}/.well-known/t3/environment`)).ok)break}catch{}if(i>200)throw new Error('server did not start');await zz(150)}
 token??=execFileSync(process.execPath,[tree+'/apps/server/src/bin.ts','auth','session','issue','--base-dir',D,'--token-only'],{encoding:'utf8',env,stdio:['ignore','pipe','ignore']}).trim();
 const j=await(await fetch(`http://127.0.0.1:${port}/api/auth/websocket-ticket`,{method:'POST',headers:{authorization:'Bearer '+token}})).json();ws=new WebSocket(`ws://127.0.0.1:${port}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(j.ticket??j.token)}`);
 await new Promise((r,x)=>{ws.onopen=r;ws.onerror=()=>x(new Error('ws failed'))});ws.onmessage=e=>{for(const m of [JSON.parse(e.data)].flat())if(m._tag==='Exit'){wait.get(m.requestId)?.(m.exit);wait.delete(m.requestId)}}};
const down=()=>new Promise(r=>{srv.once('exit',r);srv.kill(process.env.SIG??'SIGTERM')});
const rpc=async p=>{const i=String(n++),x=await new Promise((r,f)=>{wait.set(i,r);setTimeout(()=>f(new Error('rpc timeout '+p.type)),30000);ws.send(JSON.stringify({_tag:'Request',id:i,tag:'orchestration.dispatchCommand',payload:p,headers:[]}))});if(x._tag!=='Success')throw new Error(p.type+' '+JSON.stringify(x).slice(0,400));return x.value};
const q=(s,...a)=>{const d=new DatabaseSync(D+'/userdata/statev2.sqlite',{readOnly:true});try{return d.prepare(s).all(...a)}finally{d.close()}};
const rows=(t,th)=>q(`select payload_json p from orchestration_v2_projection_${t} where thread_id=?`,th).map(r=>JSON.parse(r.p));
const by={createdBy:'user',creationSource:'web'},LIVE=['preparing','starting','running','waiting','pending'];
const log=()=>fs.readFileSync(LOG,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const T={claude:['claudeAgent','claude-haiku-5-5'],codex:['codex','stub'],opencode:['opencode','brk/x'],pi:['pi','loc/stub'],muse:['muse','muse-spark-1.2'],regopencode:['regopencode','default'],reghermes:['reghermes','default'],regcc:['regcc','local/deepseek/deepseek-v4.1-flash'],opencode2:['opencode2','brk/x'],agy:['agy','gemini-4-neon'],cursor:['cur','composer-2']},K=(only?only.split(','):Object.keys(T)),th={};
const view=k=>{const ms=new Map(rows('messages',th[k]).map(m=>[m.id,m.text]));return rows('runs',th[k]).sort((a,b)=>a.ordinal-b.ordinal).map(r=>`${(ms.get(r.userMessageId)??'?').replace(/\s+/g,' ').slice(0,34)}=${r.status}${r.queueHeld?'(held)':''}`).join(' | ')};
const rpcTag=async(tag,p)=>{const i=String(n++),x=await new Promise(r=>{wait.set(i,r);ws.send(JSON.stringify({_tag:'Request',id:i,tag,payload:p,headers:[]}))});if(x._tag!=='Success')throw new Error(tag+' '+JSON.stringify(x).slice(0,400));return x.value};
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const image=async()=>{const u=await rpcTag('attachments.createUploadUrl',{type:'image',name:'pic.png',mimeType:'image/png',sizeBytes:PNG.length});const r=await fetch(`http://127.0.0.1:${port}${u.relativeUrl}`,{method:'POST',body:PNG,headers:{'content-type':'image/png'}});if(!r.ok)throw new Error('upload '+r.status);return{type:'image',id:u.attachmentId,name:'pic.png',mimeType:'image/png',sizeBytes:PNG.length}};
const send=async(k,text,mode={type:'start_immediately'})=>rpc({type:'message.dispatch',...by,commandId:id(),threadId:th[k],messageId:id(),text,attachments:process.env.IMG&&text.startsWith('ORIGINAL')?[await image()]:[],dispatchMode:mode});
const settle=async(k,ms)=>{const e=Date.now()+ms;while(Date.now()<e){if(!rows('runs',th[k]).some(r=>LIVE.includes(r.status)))return true;await zz(150)}return false};
const sent=(k,m)=>log().filter(l=>l.t>m&&l.via===k&&l.tools+1).map(l=>`[${l.marks.map(x=>x.join('+')).join(' > ')}]`);const mark=()=>Date.now();
const each=(ks,f)=>Promise.all(ks.map(k=>f(k).catch(e=>say_(k,'ERR',e.message.slice(0,400)))));

// scripted.mjs <side> <tree> <port> 0 : every case on one server
const S=`${R}/agent-${side}`;fs.rmSync(S,{recursive:true,force:true});fs.rmSync(D,{recursive:true,force:true});fs.mkdirSync(S,{recursive:true});fs.mkdirSync(D+'/userdata',{recursive:true});
const modes=['keep','lose','compact','quiet','slowkeep'],I={};for(const m of modes)I['s'+m]={driver:'acpRegistry',displayName:m,enabled:true,config:{source:'local',commandPath:process.execPath,commandArgs:[R+'/agent.mjs',m,`${S}/${m}`]}};
for(const k of ['cursor','grok','antigravity'])I[k]={driver:k,enabled:false};fs.writeFileSync(D+'/userdata/settings.json',JSON.stringify({continueThreadsAfterServerUpdate:true,providerInstances:I}));
const O='ORIGINALMARK write the report',chip='See [T line 1](t3-context://v1/terminal/ctx_1) then ORIGINALMARK write it',cite='[quote](t3-citation://v1/a/b/c?text=A+quote&start=0&end=7&prefix=&suffix=) ORIGINALMARK explain',LONG='HISTORYMARK '+'x'.repeat(70000);
// name: [mode, history texts, request, expected copies at the agent]
const C={'kept plain':['keep',['HISTORYMARK a'],O,1],'kept with chip':['keep',['HISTORYMARK a'],chip,1],'kept with citation':['keep',['HISTORYMARK a'],cite,1],'kept then compacted':['compact',['HISTORYMARK a'],O,1],'kept, replays nothing':['quiet',['HISTORYMARK a'],O,1],'kept, many chunks':['slowkeep',['HISTORYMARK a'],O+' '+'y '.repeat(20000),1],
'lost':['lose',['HISTORYMARK a'],O,1],'lost with chip':['lose',['HISTORYMARK a'],chip,1],'lost with citation':['lose',['HISTORYMARK a'],cite,1],'lost first message':['lose',[],O,1],'lost, words in the message before':['lose',['HISTORYMARK explain how to tally the walnut crates'],'tally the walnut crates',1],'lost, words two messages before':['lose',['HISTORYMARK explain how to tally the walnut crates','HISTORYMARK b'],'tally the walnut crates',1],'kept, words in the message before':['keep',['HISTORYMARK explain how to tally the walnut crates'],'tally the walnut crates',1]};
const N=Object.keys(C),rec=()=>{try{return fs.readFileSync(S+'/prompts.jsonl','utf8').trim().split('\n').map(JSON.parse)}catch{return[]}};
const native=n=>rows('provider_threads',th[n]).map(x=>x.nativeThreadRef?.nativeId).find(Boolean);
const show=label=>{for(const n of N){const last=rec().filter(x=>x.session===native(n)).at(-1),c=last?.cont?last.original:'no continuation';const e=C[n][3];say_(label,n.padEnd(34),'copies:',c,e==='?'?'':c===e?'ok':'WRONG')}};
try{await up();const projectId=q('select project_id p from projection_projects limit 1')[0].p;say_('server up');
 await each(N,async k=>{th[k]=id();await rpc({type:'thread.create',...by,commandId:id(),threadId:th[k],projectId,title:k,titleRenamed:true,modelSelection:{instanceId:'s'+C[k][0],model:'default'},runtimeMode:'full-access',interactionMode:'default',branch:null,worktreePath:null});for(const h of C[k][1]){await send(k,h);await settle(k,30000)}});
 fs.writeFileSync(S+'/silent','');const before=rec().length;await each(N,k=>send(k,C[k][2]));for(let i=0;i<200&&rec().length<before+N.length;i++)await zz(100);say_('silent prompts',rec().length-before,'of',N.length);await zz(700);
 const wait2=async()=>{const m=Date.now();await up();for(let i=0;i<200&&rec().filter(x=>x.at>m&&x.cont).length<N.length;i++)await zz(100);await zz(800)};
 await down();await wait2();show('first restart ');
 await down();fs.rmSync(S+'/silent');await wait2();show('second restart');
}catch(e){say_('FATAL',e.stack)}finally{await down();process.exit(0)}
