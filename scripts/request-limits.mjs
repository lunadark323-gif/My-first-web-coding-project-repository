import {isIP} from 'node:net';

export function createRequestLimits(now=Date.now){
  const entries=new Map();
  let nextSweep=0;
  return (req,pathname,railway)=>{
    const time=now();
    if(time>=nextSweep){
      for(const [key,value] of entries)if(value.until<=time)entries.delete(key);
      nextSweep=time+60000;
    }
    const forwarded=req.headers['x-real-ip'];
    const ip=railway&&typeof forwarded==='string'&&isIP(forwarded)?forwarded:req.socket.remoteAddress;
    const take=(key,max,window)=>{
      let entry=entries.get(key);
      if(!entry||entry.until<=time){
        if(entries.size>=10000&&!entries.has(key))return 60;
        entry={count:0,until:time+window};
        entries.set(key,entry);
      }
      if(entry.count>=max)return Math.max(1,Math.ceil((entry.until-time)/1000));
      entry.count++;
      return 0;
    };
    if(req.method==='POST'&&pathname==='/admin/session')return take('login:'+ip,8,900000)||take('login:all',60,60000);
    if(req.method==='POST'&&pathname==='/api/bookings')return take('booking:'+ip,10,60000)||take('booking:all',80,60000);
    if(pathname.startsWith('/admin/')&&req.method!=='OPTIONS')return take('admin:'+ip,120,60000);
    return 0;
  };
}
