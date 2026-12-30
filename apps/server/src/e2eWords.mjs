// one process: chat completions for OpenCode (18080) and messages for Claude (8899), one shared log
import http from 'node:http'; import fs from 'node:fs';
const LOG=process.env.E2E_DIR+'/kinds.jsonl';
const txt=c=>typeof c==='string'?c:Array.isArray(c)?c.map(p=>p.text??'').join('\n'):'';
const reply=u=>{const form=(u.at(-1)??'').match(/<template>([\s\S]*?)<\/template>/);if(form)return form[1].trim()+'\n- '+[...new Set(u.slice(0,-1).concat(u.at(-1).split('<template>')[0]).join('\n').match(/\b(?:BLUE|ORANGE|NECT)-[a-z]+/g)??[])].join(' ');const w=[...new Set(u.join('\n').match(/\b(?:BLUE|ORANGE|NECT|PARENT)-[a-z]+/g)??[])];return w.length?'I know '+w.join(', ').toLowerCase():'I have no earlier conversation.'};
const body=(req,f)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{let j={};try{j=JSON.parse(b)}catch{}f(j)})};
const log=o=>fs.appendFileSync(LOG,JSON.stringify({at:Date.now(),...o})+'\n');
http.createServer((req,res)=>body(req,async j=>{
  if(req.method==='GET'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({object:'list',data:[{id:'a',object:'model'},{id:'b',object:'model'}]}))}
  const users=(j.messages??[]).filter(m=>m.role==='user').map(m=>txt(m.content));const agent=(j.tools?.length??0)>0;
  if(agent)log({api:'opencode',users});if(agent&&/SLOW/.test(users.at(-1)??''))await new Promise(r=>setTimeout(r,8000));
  res.writeHead(200,{'content-type':'text/event-stream'});
  const send=o=>res.write('data: '+JSON.stringify({id:'c1',object:'chat.completion.chunk',created:1,model:j.model,...o})+'\n\n');
  send({choices:[{index:0,delta:{role:'assistant',content:agent?reply(users):'Words'},finish_reason:null}]});
  send({choices:[{index:0,delta:{},finish_reason:'stop'}],usage:{prompt_tokens:200,completion_tokens:2,total_tokens:202}});res.end('data: [DONE]\n\n');
})).listen(18080,'127.0.0.1');
http.createServer((req,res)=>body(req,j=>{
  if(!req.url.startsWith('/v1/messages')||req.url.includes('count_tokens')){res.setHeader('content-type','application/json');return res.end(JSON.stringify(req.url.includes('count_tokens')?{input_tokens:10}:{data:[]}))}
  const users=(j.messages??[]).filter(m=>m.role==='user').map(m=>txt(m.content));const agent=(j.tools?.length??0)>0;if(agent)log({api:'claude',users});
  const usage={input_tokens:10,output_tokens:5,cache_creation_input_tokens:0,cache_read_input_tokens:0};const text=agent?reply(users):'Words';
  const message={id:'msg_'+Date.now()+Math.random().toString(36).slice(2),type:'message',role:'assistant',model:j.model,content:[],stop_reason:null,stop_sequence:null,usage};
  if(!j.stream){res.setHeader('content-type','application/json');return res.end(JSON.stringify({...message,content:[{type:'text',text}],stop_reason:'end_turn'}))}
  res.setHeader('content-type','text/event-stream');const send=(type,o)=>res.write(`event: ${type}\ndata: ${JSON.stringify({type,...o})}\n\n`);
  send('message_start',{message});send('content_block_start',{index:0,content_block:{type:'text',text:''}});send('content_block_delta',{index:0,delta:{type:'text_delta',text}});send('content_block_stop',{index:0});
  send('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage});send('message_stop',{});res.end();
})).listen(8899,'127.0.0.1');
