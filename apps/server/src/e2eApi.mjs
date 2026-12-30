import http from 'node:http'; import fs from 'node:fs';
const [port, dir] = process.argv.slice(2);
const textOf = (c) => typeof c === 'string' ? c : (c ?? []).map(b => b.type === 'text' ? b.text : '').join('\n');
http.createServer((req, res) => { let raw = ''; req.on('data', c => raw += c); req.on('end', async () => {
  if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) { res.setHeader('content-type','application/json'); return res.end(JSON.stringify(req.url.includes('count_tokens') ? {input_tokens:10} : {data:[]})); }
  const body = JSON.parse(raw || '{}'); const t = textOf(body.messages?.filter(m => m.role === 'user').at(-1)?.content);
  const mark = ['Check the release notes','Make the changelog file','Read the whole changelog','Say hello','Continue where you left off'].findLast(m => t.includes(m)) ?? 'other';
  if ((body.tools ?? []).length > 0) fs.appendFileSync(dir + '/prompts', mark + '\n');
  if (mark === 'Read the whole changelog') while (fs.existsSync(dir + '/hold')) await new Promise(r => setTimeout(r, 100));
  const usage = {input_tokens:10, output_tokens:5, cache_creation_input_tokens:0, cache_read_input_tokens:0};
  const message = {id:'msg_'+Date.now(), type:'message', role:'assistant', model:body.model, content:[], stop_reason:null, stop_sequence:null, usage};
  if (!body.stream) { res.setHeader('content-type','application/json'); return res.end(JSON.stringify({...message, content:[{type:'text',text:'Ready.'}], stop_reason:'end_turn'})); }
  const last = body.messages?.at(-1)?.content; const ask = (mark === 'Make the changelog file' || (mark.startsWith('Continue') && fs.existsSync(dir + '/askcontinue'))) && (body.tools ?? []).some(x => x.name === 'Bash') && !(Array.isArray(last) && last.some(b => b.type === 'tool_result'));
  res.setHeader('content-type','text/event-stream'); const send = (type,o) => res.write(`event: ${type}\ndata: ${JSON.stringify({type,...o})}\n\n`);
  send('message_start',{message}); send('content_block_start',{index:0,content_block: ask ? {type:'tool_use',id:'toolu_'+Date.now(),name:'Bash',input:{}} : {type:'text',text:''}}); send('content_block_delta',{index:0,delta: ask ? {type:'input_json_delta',partial_json:'{"command":"touch made-by-agent","description":"make a file"}'} : {type:'text_delta',text:'Ready.'}}); send('content_block_stop',{index:0});
  send('message_delta',{delta:{stop_reason: ask ? 'tool_use' : 'end_turn',stop_sequence:null},usage}); send('message_stop',{}); res.end();
});}).listen(+port,'127.0.0.1');
