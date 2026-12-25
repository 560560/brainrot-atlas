import {canPrepare} from './artwork.js';

// Keep short recordings only for the current card and its immediate neighbours.
// The first press opts into warming for this visit. Stories are always on demand.
const recording=(part,id)=>'./voice/'+part+'/'+id+'.mp3?v=2';
export function narrator({notice,duck,neighbours}){
  let active,enabled=false,warmTimer,revision=0;
  const clips=new Map();
  function discard(id){
    clips.get(id)?.request?.abort();
    clips.delete(id);
  }
  function warm(){
    const visit=++revision;
    clearTimeout(warmTimer);
    if(!enabled)return;
    const ids=canPrepare()?neighbours().map(c=>c.id):[];
    for(const id of clips.keys())if(!ids.includes(id))discard(id);
    if(!ids.length)return;
    // Let the current gesture, playback and model take precedence.
    warmTimer=setTimeout(async()=>{
      for(const id of ids){
        if(visit!==revision||!canPrepare())return;
        if(clips.has(id)||active?.id===id)continue;
        const request=new AbortController();
        const clip={request};
        clips.set(id,clip);
        try{
          const response=await fetch(recording('card',id),{signal:request.signal,priority:'low'});
          if(!response.ok||response.headers.get('content-type')?.includes('text/html'))throw Error();
          const blob=await response.blob();
          if(!blob.size)throw Error();
          clip.blob=blob.slice(0,blob.size,'audio/mpeg');
          clip.request=null;
        }catch{
          if(clips.get(id)===clip)clips.delete(id);
        }
      }
    },120);
  }
  function clock(seconds){
    const t=Math.max(0,Math.round(seconds));
    return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
  }
  function display(button,part,state='idle'){
    const story=part==='story';
    const what=story?'легенду':'описание';
    const [icon,label,title]={
      idle:['voice','Слушать','Слушать '+what],
      waiting:['pause','Загрузка','Загрузка. Отменить'],
      playing:['pause','Пауза','Пауза'],
      paused:['play','Дальше','Дальше. Продолжить '+what]
    }[state];
    button.querySelector('use').setAttribute('href','#i-'+icon);
    button.querySelector('span').textContent=label;
    button.title=title;
    button.setAttribute('aria-label',title);
    button.dataset.state=state;
    if(state==='idle')button.style.removeProperty('--played');
    duck(state==='playing');
  }
  function progress(track){
    const {button,player,range,time}=track;
    if(active!==track||!Number.isFinite(player.duration)||!player.duration)return;
    const pos=player.currentTime,total=player.duration;
    const fraction=Math.min(100,100*pos/total)+'%';
    if(range){
      range.disabled=false;
      range.max=total;
      range.value=pos;
      range.setAttribute('aria-valuetext',clock(pos)+' из '+clock(total));
      time.textContent=clock(total-pos);
    }else button.style.setProperty('--played',fraction);
  }
  function stop(){
    if(!active)return;
    const {player,button,part,range,time,request,url}=active;
    active=null;
    player.muted=true;
    player.onpause=player.onplaying=player.onended=player.onerror=null;
    player.onloadedmetadata=player.ontimeupdate=null;
    player.pause();
    request?.abort();
    player.removeAttribute('src');
    player.load();
    if(url)URL.revokeObjectURL(url);
    display(button,part);
    if(range){
      range.value=0;
      range.disabled=true;
      range.removeAttribute('aria-valuetext');
      time.textContent=time.dataset.length||'0:00';
    }
  }
  function pause(){
    if(!active)return;
    const {button,part,player}=active;
    if(!player.src){stop();return}
    player.pause();
    display(button,part,'paused');
  }
  async function play(track){
    const {button,part,player,src,id}=track;
    display(button,part,'waiting');
    try{
      // Some static hosts serve a complete 200 response to byte range requests.
      // A local URL makes even those short MP3s seekable without another round trip.
      if(!player.src){
        if(track.range){
          track.request=new AbortController();
          const response=await fetch(src,{signal:track.request.signal,priority:'high'});
          if(!response.ok)throw Error('Missing story');
          const file=await response.blob();
          if(active!==track)return;
          track.url=URL.createObjectURL(file.slice(0,file.size,'audio/mpeg'));
        }else{
          // A cold tap must call play in this very gesture, including on iOS.
          const clip=clips.get(id);
          if(clip?.blob)track.url=URL.createObjectURL(clip.blob);
          else if(clip)discard(id);
        }
        player.src=track.url||src;
      }
      await player.play();
      if(active!==track)player.pause();
    }catch(error){
      if(active!==track)return;
      if(error.name==='AbortError'){
        if(button.dataset.state==='waiting')stop();
        return;
      }
      // A web view may require another gesture after an asynchronous download.
      if(error.name==='NotAllowedError'&&player.src){
        display(button,part);
        const msg='Запись готова. Нажми "Слушать" ещё раз, чтобы включить звук.';
        if(track.range)button.closest('.story-player').nextElementSibling.textContent=msg;
        else notice(msg);
      }
      else track.fail();
    }
  }
  function bind(button,id,part){
    if(part==='card')warm();
    const row=button.closest('.story-player');
    const range=row?.querySelector('input'),time=row?.querySelector('time');
    if(time)import('./durations.js').then(({seconds})=>{
      if(!seconds[id])return;
      time.dataset.length=clock(seconds[id]);
      if(active?.button!==button)time.textContent=time.dataset.length;
    }).catch(()=>{});
    if(range)range.oninput=()=>{
      if(active?.button!==button||active.id!==id)return;
      active.player.currentTime=+range.value;
      progress(active);
    };
    button.onclick=()=>{
      if(id!==neighbours()[0].id||document.hidden)return;
      if(active?.button!==button||active.id!==id)stop();
      if(active&&button.dataset.state==='waiting'){stop();return}
      if(active&&!active.player.paused){pause();return}
      if(!active){
        const player=new Audio();
        const track=active={id,button,part,player,range,time,src:recording(part,id)};
        const fail=()=>{
          if(active!==track)return;
          if(part==='card')discard(id);
          stop();
          const msg='Запись не загрузилась. Нажми ещё раз, чтобы повторить.';
          if(row)row.nextElementSibling.textContent=msg;
          else notice(msg);
        };
        track.fail=fail;
        player.onended=()=>{if(active===track)stop()};
        player.onerror=fail;
        player.onloadedmetadata=player.ontimeupdate=()=>progress(track);
        player.onplaying=()=>{
          if(active!==track||player.paused)return;
          display(button,part,'playing');
          if(part==='card'){enabled=true;warm()}
        };
        player.onpause=()=>{
          if(active===track&&player.paused&&!player.ended)display(button,part,'paused');
        };
      }
      if(row)row.nextElementSibling.textContent='';
      play(active);
    };
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)pause();
    warm();
  });
  window.addEventListener('pagehide',stop);
  return {bind,stop,get part(){return active?.part},get playing(){return active?.button.dataset.state==='playing'}};
}
