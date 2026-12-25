import {canPrepare} from './artwork.js';

// Keep compressed bytes only for cards the visitor actually opened. The full
// catalogue is about 25 MB. Only the working set is kept decoded in RAM.
export function modelCache(modules){
  const packed=new Map(),decoded=new Map(),pending=new Map();
  const maxVisible=navigator.deviceMemory<=4?10:20;
  let selected,adjacent=[],visible=[],interest,interestTimer;
  let queue=[],timer;

  function keep(id){
    return id===selected||adjacent.includes(id)||visible.includes(id)||id===interest;
  }
  function prune(){
    for(const [id,job] of pending){
      if(!keep(id)){
        pending.delete(id);
        job.controller.abort();
      }
    }
    for(const id of decoded.keys())if(!keep(id))decoded.delete(id);
  }
  function load(id){
    const hit=decoded.get(id);
    if(hit)return Promise.resolve(hit.model);
    const waiting=pending.get(id);
    if(waiting)return waiting.done;
    const controller=new AbortController();
    const {signal}=controller;
    const job={controller,visited:id===selected};
    const bytes=packed.get(id)??fetch('./forms/'+id+'.bin',{
      signal,priority:job.visited?'high':'low'
    }).then(response=>{
      if(!response.ok)throw Error('Missing model');
      return response.arrayBuffer();
    });
    job.done=Promise.all([modules(),bytes]).then(async ([lib,buffer])=>{
      if(signal.aborted)return;
      const model=await lib.decode(buffer);
      if(signal.aborted)return;
      if(job.visited)packed.set(id,buffer);
      if(keep(id))decoded.set(id,{model,buffer});
      return model;
    }).finally(()=>{
      if(pending.get(id)===job){
        pending.delete(id);
        schedule();
      }
    });
    pending.set(id,job);
    return job.done;
  }

  // At most two background transfers, staggered so decoding does not arrive
  // in one burst. User selections and direct pointer intent bypass the queue.
  function schedule(delay=65){
    if(timer||!queue.length||!canPrepare())return;
    if(pending.size-Number(pending.has(selected))>=2)return;
    timer=setTimeout(()=>{
      timer=null;
      if(!canPrepare())return;
      if(pending.size-Number(pending.has(selected))>=2)return;
      while(queue.length){
        const id=queue.shift();
        if(id===selected||!keep(id)||pending.has(id)||decoded.has(id))continue;
        load(id).catch(()=>{});
        break;
      }
      schedule();
    },delay);
  }
  function stop(){
    clearTimeout(timer);
    timer=null;
    queue=[];
  }
  function warm(){
    stop();
    if(!canPrepare())return;
    // Prioritise the first visible search hits while the collection is open.
    queue=[...new Set([...visible,...adjacent])].filter(id=>id!==selected&&!decoded.has(id)&&!pending.has(id));
    schedule(0);
  }
  function cancelHint(){
    clearTimeout(interestTimer);
    interest=null;
  }
  function hint(id,delay=70){
    cancelHint();
    if(id===selected||!canPrepare())return;
    const start=()=>{
      if(!canPrepare())return;
      interest=id;
      prune();
      load(id).catch(()=>{});
      schedule();
    };
    if(delay)interestTimer=setTimeout(start,delay);
    else start();
  }
  function select(id,neighbours){
    stop();
    cancelHint();
    selected=id;
    adjacent=canPrepare()?neighbours:[];
    visible=[];
    const hit=decoded.get(id);
    if(hit)packed.set(id,hit.buffer);
    const waiting=pending.get(id);
    if(waiting)waiting.visited=true;
    prune();
  }
  function catalogue(ids){
    if(!ids.length)cancelHint();
    if(!visible.length&&!ids.length){prune();return}
    visible=canPrepare()?ids.slice(0,maxVisible):[];
    prune();
    warm();
  }
  function trim(){
    stop();cancelHint();
    adjacent=[];visible=[];
    prune();
  }
  return {select,warm,load,hint,cancelHint,catalogue,trim};
}
