import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {createRequestLimits} from './request-limits.mjs';

for(const key of ['DATABASE_URL','ADMIN_TOKEN','DATA_KEY','BOT_TOKEN','TELEGRAM_WEBHOOK_SECRET','PUBLIC_ORIGIN'])if(!process.env[key])throw Error('Missing configuration: '+key);
const origin=new URL(process.env.PUBLIC_ORIGIN).origin;
const allowedOrigins=new Set([origin,'https://storojbot.online','https://lunadark323-gif.github.io']);
process.env.FRONTEND_ORIGIN=origin;
process.env.PUBLIC_SITE_URL=origin+'/';
const client=new pg.Client({connectionString:process.env.DATABASE_URL});
try{await client.connect();await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(72671001)');await client.query(await readFile(new URL('../cloud/schema.sql',import.meta.url),'utf8'));await client.query('COMMIT');}finally{await client.end();}
if(process.env.DATABASE_IMPORT_URL){
 const source=new pg.Client({connectionString:process.env.DATABASE_IMPORT_URL}),target=new pg.Client({connectionString:process.env.DATABASE_URL});
 try{await source.connect();await target.connect();await source.query('BEGIN READ ONLY');await target.query('BEGIN');await target.query('SELECT pg_advisory_xact_lock(72671002)');
  const imported=await target.query("SELECT value FROM settings WHERE key='neon-import-v1'");
  if(!imported.rowCount){for(const table of ['bookings','booking_contacts','bot_sessions','telegram_updates','booking_messages']){
   const {rows}=await source.query('SELECT * FROM '+table);for(const row of rows){const columns=Object.keys(row),params=columns.map((_,i)=>'$'+(i+1)).join(',');await target.query('INSERT INTO '+table+'('+columns.join(',')+') VALUES('+params+') ON CONFLICT DO NOTHING',columns.map(k=>row[k]));}
  }
  for(const [table,column]of [['bookings','created_seq'],['booking_messages','id']])await target.query("SELECT setval(pg_get_serial_sequence($1,$2),COALESCE((SELECT max("+column+") FROM "+table+"),1),EXISTS(SELECT 1 FROM "+table+"))",[table,column]);
  await target.query("INSERT INTO settings(key,value) VALUES('neon-import-v1','complete')");console.log('Предыдущие учебные заявки перенесены.');}
  await target.query('COMMIT');await source.query('COMMIT');
 }catch(error){try{await target.query('ROLLBACK');}catch{}throw Error('Import failed: '+(error.code||error.name));}finally{await source.end();await target.end();}
}
const {default:app}=await import('../cloud/generated/server.mjs');
const {pool}=await import('../cloud/database.mjs');
const requestLimit=createRequestLimits();
const root=fileURLToPath(new URL('../dist/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon'};
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,origin),isApi=/^\/(api|admin|telegram|apply)\//.test(url.pathname)||url.pathname==='/health';
  res.setHeader('Strict-Transport-Security','max-age=31536000');
  if(isApi){
   const requester=req.headers.origin;
   if(allowedOrigins.has(requester)){
    res.setHeader('Access-Control-Allow-Origin',requester);
    res.setHeader('Access-Control-Allow-Credentials','true');
    res.setHeader('Vary','Origin');
   }
   const retryAfter=requestLimit(req,url.pathname,Boolean(process.env.RAILWAY_ENVIRONMENT_ID));
   if(retryAfter){
    res.writeHead(429,{'Retry-After':retryAfter,'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'});
    return res.end(JSON.stringify({error:'Слишком много запросов. Повторите позже.'}));
   }
   if(req.method==='POST'&&url.pathname==='/api/bookings'&&requester&&!allowedOrigins.has(requester)){
    res.writeHead(403,{'Content-Type':'application/json; charset=utf-8'});
    return res.end(JSON.stringify({error:'Недопустимый источник запроса'}));
   }
   const headers=new Headers();for(const [key,value]of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(', '):value);
   // The application accepts both the server-hosted frontend and the existing GitHub Pages frontend.
   if(allowedOrigins.has(headers.get('origin')))headers.set('origin',origin);
   const init={method:req.method,headers};if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half';}
   const response=await app.fetch(new Request(url,init));res.statusCode=response.status;for(const [key,value]of response.headers)res.setHeader(key,value);
   if(allowedOrigins.has(req.headers.origin)){res.setHeader('Access-Control-Allow-Origin',req.headers.origin);res.setHeader('Vary','Origin');}
   if(req.method==='HEAD'||!response.body)return res.end();Readable.fromWeb(response.body).pipe(res);return;
  }
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
  res.setHeader('X-Content-Type-Options','nosniff');
  if(url.pathname==='/config.js'){const apiBase=req.headers.host==='storojbot.online'?'https://storojbot.online':origin;res.setHeader('Content-Type',types['.js']);res.setHeader('Cache-Control','no-store');return res.end('window.RENTAL_CONFIG='+JSON.stringify({apiBase,botUsername:'FaetonKMV_RentBot',botDisplayName:'Михаил'})+';');}
  const file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));if(!file.startsWith(root)){res.writeHead(403);return res.end();}
  if(path.extname(file)==='.html'){
   res.setHeader('Content-Security-Policy',`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${origin} https://storojbot.online; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'`);
   res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
   res.setHeader('X-Frame-Options','DENY');
  }
  const data=await readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:data);
 }catch(error){res.writeHead(error.code==='ENOENT'?404:500,{'Content-Type':'text/plain; charset=utf-8'});res.end(error.code==='ENOENT'?'Страница не найдена.':'Сервис временно недоступен.');}
});
server.requestTimeout=30000;
server.headersTimeout=15000;
server.listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('Фаэтон КМВ: сайт и API запущены.'));
async function shutdown(){server.close(async()=>{await pool.end();process.exit(0);});setTimeout(()=>process.exit(1),10000).unref();}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
