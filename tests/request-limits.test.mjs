import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequestLimits} from '../scripts/request-limits.mjs';

test('separates clients, login and bookings and resets counters on expiry',()=>{
  let time=0;
  const limit=createRequestLimits(()=>time);
  const request=ip=>({method:'POST',headers:{'x-real-ip':ip},socket:{remoteAddress:'127.0.0.1'}});
  const first=request('192.0.2.1'),second=request('192.0.2.2');
  for(let i=0;i<8;i++)assert.equal(limit(first,'/admin/session',true),0);
  assert.equal(limit(first,'/admin/session',true),900);
  assert.equal(limit(second,'/admin/session',true),0);
  for(let i=0;i<10;i++)assert.equal(limit(first,'/api/bookings',true),0);
  assert.equal(limit(first,'/api/bookings',true),60);
  assert.equal(limit(first,'/telegram/webhook',true),0);
  time=900000;
  assert.equal(limit(first,'/admin/session',true),0);
});
