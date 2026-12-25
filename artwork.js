import {previews} from './previews.js';

export const picture=(id,small=false)=>'./'+(small?'thumbs':'portraits')+'/'+id+'.webp';
export function canPrepare(){
  const connection=navigator.connection;
  return !document.hidden&&!connection?.saveData&&!['2g','slow-2g'].includes(connection?.effectiveType);
}

const scenery=c=>'./scenery/'+c.scene+'.webp';
const urls=c=>[scenery(c),picture(c.id)];
const cache=new Map();

// Reuse the actual decoded image. A single backdrop can serve multiple characters.
function request(url,priority){
  const found=cache.get(url);
  if(found){
    if(!found.ready&&priority==='high')found.img.fetchPriority='high';
    return found;
  }
  const img=new Image();
  img.alt='';
  img.decoding='async';
  img.fetchPriority=priority;
  const entry={img,ready:false};
  cache.set(url,entry);
  const loaded=new Promise(resolve=>{
    img.onload=()=>resolve(true);
    img.onerror=()=>resolve(false);
  });
  img.src=url;
  entry.done=(img.decode?img.decode().then(()=>true,()=>img.complete?!!img.naturalWidth:loaded):loaded)
    .then(ok=>{
      img.onload=img.onerror=null;
      entry.ready=ok&&img.naturalWidth>0;
      if(!entry.ready&&cache.get(url)===entry)cache.delete(url);
      return entry.ready;
    });
  return entry;
}

function retain(cards){
  const keep=new Set(cards.flatMap(urls));
  for(const [url,entry] of cache){
    if(keep.has(url))continue;
    cache.delete(url);
    if(!entry.ready&&!entry.img.isConnected)entry.img.removeAttribute('src');
  }
}

function preview(src){
  const img=new Image();
  img.alt='';
  img.decoding='async';
  img.src=src;
  return img;
}

// A cold jump can show a cached shelf portrait and tiny landscape immediately.
// Late responses are local to the layer that asked for them, never the active slide by ID.
function fill(holder,entry,small,active,reduced){
  if(entry.ready){
    holder.replaceChildren(entry.img);
    return;
  }
  const low=preview(small);
  holder.replaceChildren(low);
  entry.done.then(ok=>{
    if(!ok||!active()||low.parentNode!==holder)return;
    const full=entry.img;
    if(!low.naturalWidth||reduced.matches||!full.animate){
      holder.replaceChildren(full);
      return;
    }
    holder.append(full);
    const fade=full.animate([{opacity:0},{opacity:1}],{duration:125});
    fade.onfinish=fade.oncancel=()=>low.remove();
  });
}

export function artwork({landscape,posters,reduced,neighbours}){
  let active,background,hintTimer,warmTimer;
  function warm(){
    if(!active||!canPrepare())return;
    const cards=neighbours();
    retain(cards);
    for(const c of cards.slice(1)){
      for(const url of urls(c))request(url,'low');
    }
  }
  function plan(){
    clearTimeout(warmTimer);
    const card=active;
    warmTimer=setTimeout(()=>{
      if(!canPrepare()||active!==card)return;
      if(window.requestIdleCallback)requestIdleCallback(()=>{
        if(active===card)warm();
      },{timeout:100});
      else warm();
    },75);
  }
  function hint(c){
    clearTimeout(hintTimer);
    if(!canPrepare()||neighbours().includes(c))return;
    hintTimer=setTimeout(()=>{
      if(!canPrepare())return;
      retain([...neighbours(),c]);
      for(const url of urls(c))request(url,'low');
    },120);
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      clearTimeout(warmTimer);clearTimeout(hintTimer);
      retain(neighbours().slice(0,1));
    }else if(active)plan();
  });
  function show(c){
    clearTimeout(warmTimer);clearTimeout(hintTimer);
    const card=active={};
    const current=()=>card===active;
    retain(neighbours());
    const portrait=request(picture(c.id),'high');
    const scene=request(scenery(c),'high');
    const previous=landscape.lastElementChild;
    const same=previous&&background===scene;
    const layer=same?previous:document.createElement('div');
    const fromScale=same?layer.style.transform:null;
    if(!same){
      background=scene;
      layer.className='land';
      layer.style.setProperty('--focus',(48+(c.index*17%29))+'%');
      landscape.append(layer);
    }
    layer.style.transform='scale('+(1.01+(c.index%5)*.021)+')';
    if(!same||!scene.ready)fill(layer,scene,previews[c.scene],current,reduced);
    fill(posters,portrait,picture(c.id,true),current,reduced);
    Promise.all([scene.done,portrait.done]).then(()=>{if(current())plan()});
    return {layer,old:same?null:previous,fromScale};
  }
  return {show,hint,forgetHint(){clearTimeout(hintTimer)}};
}
