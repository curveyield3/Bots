import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Tokenizer} from '@huggingface/tokenizers';
const sha=(v)=>createHash('sha256').update(v).digest('hex');
const modelRev='5e62ea33e012fda8c02802b906664c915ebd1bb1';
export const tokenizerRoot='https://huggingface.co/BAAI/bge-small-en-v1.5/resolve/'+modelRev;
const capTokens=380,capText=1120;
const pilot=process.argv[2]||'docs:boosthub/five-ways-boosthub-increases-yield';
const registry=JSON.parse(await fs.readFile(new URL('./sources.json',import.meta.url),'utf8'));
const wanted=registry.sources.find(s=>s.source_id===pilot&&s.status==='CURRENT');
if(!wanted)throw Error('approved current source not found');
const conf=wanted.location&&new URL(wanted.location);
if(!conf||conf.origin!=='https://docs.curveyield.com'||!conf.pathname.endsWith('.md')||conf.search||conf.hash)throw Error('host is not allowlisted');
async function website(url,kind){
 const z=await fetch(url,{signal:AbortSignal.timeout(18000),redirect:kind==='model'?'follow':'error'});
 if(!z.ok)throw Error('source HTTP '+z.status);
 const t=await z.text();if(!t||t.length>1500000)throw Error('bad source size');
 return t;
}
const readOrFetch=async (file)=>{
 const local=process.env.CY_TOKENIZER_CACHE;
 if(local)try{return await fs.readFile(new URL(file,new URL(local)),'utf8');}catch{}
 return website(tokenizerRoot+'/'+file,'model');
};
const [tj,tc,markdown]=await Promise.all([readOrFetch('tokenizer.json'),readOrFetch('tokenizer_config.json'),website(wanted.location,'docs')]);
if(wanted.version!=='sha256:'+sha(markdown))throw Error('source changed; refresh and review registry before ingestion');
const tokenizer=new Tokenizer(JSON.parse(tj),JSON.parse(tc));
const words=s=>tokenizer.encode(s,{add_special_tokens:true}).ids.length;
const output=[];
const paragraphs=markdown
 .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'')
 .replace(/^> For the complete documentation index.*$/gm,'')
 .replace(/```[\s\S]*?```/g,'')
 .replace(/<!--[^]*?-->/g,'').split(/\r?\n/);
let heading=wanted.title,paragraph='',buffer='';
function content(text){return wanted.title+' | '+heading+'\n'+text;}
function flush(){if(buffer.trim()){const text=content(buffer.trim());const tokenCount=words(text);if(tokenCount>capTokens||text.length>capText)throw Error('chunk cap exceeded');
 const id=sha([wanted.source_id,wanted.version,heading,String(output.length),text].join('\n')).slice(0,40);
 output.push({id,text,tokenCount,metadata:{sourceId:wanted.source_id,title:wanted.title,section:heading,version:wanted.version,effectiveDate:wanted.effective_date,status:wanted.status,sourceType:wanted.source_type,url:wanted.location}});buffer='';}}
function add(p){p=p.trim();if(!p)return;const tryText=buffer?buffer+'\n\n'+p:p;if(content(tryText).length<=capText&&words(content(tryText))<=capTokens){buffer=tryText;return;}flush();
 if(content(p).length<=capText&&words(content(p))<=capTokens){buffer=p;return;}
 for(const tok of p.split(/\s+/)){
  const x=buffer?buffer+' '+tok:tok;
  if(content(x).length>capText||words(content(x))>capTokens){flush();if(content(tok).length>capText||words(content(tok))>capTokens)throw Error('one token-like source span is too long');}
  buffer=buffer?buffer+' '+tok:tok;
 }}
function addParagraph(){add(paragraph);paragraph='';}
for(const line of paragraphs){const h=line.match(/^#{1,6}\s+(.+?)\s*#*$/);if(h){addParagraph();flush();heading=h[1].slice(0,170);continue;}if(!line.trim()){addParagraph();continue;}paragraph+=(paragraph?'\n':'')+line.trim();}
addParagraph();flush();
if(!output.length)throw Error('no safe source chunks');
await fs.writeFile(process.argv[3]||'knowledge/pilot-chunks.json',JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({source:wanted.source_id,chunks:output.length,largestTokenCount:Math.max(...output.map(x=>x.tokenCount)),charsCap:capText,tokenizerRev:modelRev}));
