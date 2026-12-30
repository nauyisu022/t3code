// agent.mjs <mode> <stateDir>: scripted ACP agent. HISTORY gets an answer; ORIGINAL and the first continuation stay silent while the "silent" file exists.
// keep: saves a request at once. lose: saves it once answered. compact: replays a summary of what it kept. quiet: keeps all, replays nothing. slowkeep: like keep, replay sent just before the load answer in many chunks.
import fs from 'node:fs';import readline from 'node:readline';
const [,,mode,S]=process.argv;fs.mkdirSync(S,{recursive:true});const file=i=>`${S}/${i}.json`,read=i=>{try{return JSON.parse(fs.readFileSync(file(i),'utf8'))}catch{return[]}},save=(i,h)=>fs.writeFileSync(file(i),JSON.stringify(h));
const out=o=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...o})+'\n'),up=(sessionId,sessionUpdate,text)=>out({method:'session/update',params:{sessionId,update:{sessionUpdate,content:{type:'text',text}}}});
const lose=mode==='lose';
for await(const l of readline.createInterface({input:process.stdin})){let m;try{m=JSON.parse(l)}catch{continue}const p=m.params??{},ok=result=>out({id:m.id,result});
 if(m.method==='initialize')ok({protocolVersion:1,agentCapabilities:{loadSession:true,promptCapabilities:{image:true}},authMethods:[]});
 else if(m.method==='session/new'){const i=crypto.randomUUID();save(i,[]);ok({sessionId:i})}
 else if(m.method==='session/load'){const h=read(p.sessionId);
  if(mode==='compact'&&h.length>2){up(p.sessionId,'user_message_chunk','Summary of the conversation so far.');up(p.sessionId,'agent_message_chunk','Understood.')}
  else if(mode!=='quiet')for(const x of h)for(let i=0;i<x.t.length;i+=mode==='slowkeep'?400:1e9)up(p.sessionId,x.r==='u'?'user_message_chunk':'agent_message_chunk',x.t.slice(i,i+(mode==='slowkeep'?400:1e9)));
  ok({})}
 else if(m.method==='session/prompt'){const t=(p.prompt??[]).map(b=>b.text??'').join('\n'),h=read(p.sessionId),all=[...h,{r:'u',t}];
  const n=all.filter(x=>x.r==='u').reduce((a,x)=>a+(x.t.match(/ORIGINALMARK|(?<!explain how to )tally the walnut crates/g)??[]).length,0),silent=fs.existsSync(S+'/../silent')&&!t.includes('HISTORYMARK');
  fs.appendFileSync(S+'/../prompts.jsonl',JSON.stringify({at:Date.now(),mode,session:p.sessionId,first:h.length===0,original:n,silent,cont:/continue where you left off/i.test(t)})+'\n');
  if(!lose)save(p.sessionId,all);if(silent)continue;
  up(p.sessionId,'agent_message_chunk','Answered.');save(p.sessionId,[...all,{r:'a',t:'Answered.'}]);ok({stopReason:'end_turn'})}
 else if(m.id!==undefined&&m.method)ok({})}
