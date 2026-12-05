import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const files=new Map([['/',['index.html','text/html']],['/qa.html',['qa.html','text/html']],['/bridge.css',['bridge.css','text/css']],['/bridge.js',['bridge.js','text/javascript']]]);
createServer(async(req,res)=>{let f=files.get(req.url);if(!f){res.writeHead(404).end();return;}try{res.setHeader('Content-Type',f[1]+'; charset=utf-8');res.end(await readFile(new URL(f[0], import.meta.url)));}catch{res.writeHead(500).end();}}).listen(49174,'127.0.0.1');
