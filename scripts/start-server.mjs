import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';

for(const key of ['DATABASE_URL','ADMIN_TOKEN','DATA_KEY','BOT_TOKEN','TELEGRAM_WEBHOOK_SECRET','PUBLIC_ORIGIN'])if(!process.env[key])throw Error('Missing configuration: '+key);
const origin=new URL(process.env.PUBLIC_ORIGIN).origin;
process.env.FRONTEND_ORIGIN=origin;
process.env.PUBLIC_SITE_URL=origin+'/';
const client=new pg.Client({connectionString:process.env.DATABASE_URL});
try{await client.connect();await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(72671001)');await client.query(await readFile(new URL('../cloud/schema.sql',import.meta.url),'utf8'));await client.query('COMMIT');}finally{await client.end();}
const {default:app}=await import('../cloud/generated/server.mjs');
const {pool}=await import('../cloud/database.mjs');
const root=fileURLToPath(new URL('../dist/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon'};
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,origin),isApi=/^\/(api|admin|telegram|apply)\//.test(url.pathname)||url.pathname==='/health';
  if(isApi){const headers=new Headers();for(const [key,value]of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value);
   // The application accepts both the server-hosted frontend and the existing GitHub Pages frontend.
   const allowed=[origin,'https://lunadark323-gif.github.io'];if(allowed.includes(headers.get('origin')))headers.set('origin',origin);
   const init={method:req.method,headers};if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half';}
   const response=await app.fetch(new Request(url,init));res.statusCode=response.status;for(const [key,value]of response.headers)res.setHeader(key,value);
   if(allowed.includes(req.headers.origin)){res.setHeader('Access-Control-Allow-Origin',req.headers.origin);res.setHeader('Vary','Origin');}
   if(req.method==='HEAD'||!response.body)return res.end();Readable.fromWeb(response.body).pipe(res);return;
  }
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
  res.setHeader('X-Content-Type-Options','nosniff');
  if(url.pathname==='/config.js'){res.setHeader('Content-Type',types['.js']);res.setHeader('Cache-Control','no-store');return res.end('window.RENTAL_CONFIG='+JSON.stringify({apiBase:origin,botUsername:'FaetonKMV_RentBot',botDisplayName:'Михаил'})+';');}
  const file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));if(!file.startsWith(root)){res.writeHead(403);return res.end();}
  const data=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:data);
 }catch(error){res.writeHead(error.code==='ENOENT'?404:500,{'Content-Type':'text/plain; charset=utf-8'});res.end(error.code==='ENOENT'?'Страница не найдена.':'Сервис временно недоступен.');}
});
server.listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('Фаэтон КМВ: сайт и API запущены.'));
async function shutdown(){server.close(async()=>{await pool.end();process.exit(0);});setTimeout(()=>process.exit(1),10000).unref();}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
