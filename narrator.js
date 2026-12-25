// Recorded speech is separate from the optional ambient soundscape. No audio
// element or network request is created until somebody presses a listen button.
export function narrator({notice,duck}){
  let active;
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
    request?.abort();
    player.pause();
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
    const {button,part,player,src}=track;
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
          track.url=URL.createObjectURL(file);
        }
        player.src=track.url||src;
      }
      await player.play();
    }catch(error){
      if(active!==track||error.name==='AbortError')return;
      // A web view may require another gesture after an asynchronous download.
      if(error.name==='NotAllowedError'&&player.src)display(button,part);
      else track.fail();
    }
  }
  function bind(button,id,part){
    const row=button.closest('.story-player');
    const range=row?.querySelector('input'),time=row?.querySelector('time');
    if(time)import('./durations.js').then(({seconds})=>{
      if(!seconds[id])return;
      time.dataset.length=clock(seconds[id]);
      if(active?.button!==button)time.textContent=time.dataset.length;
    }).catch(()=>{});
    if(range)range.oninput=()=>{
      if(active?.button!==button)return;
      active.player.currentTime=+range.value;
      progress(active);
    };
    button.onclick=()=>{
      if(active?.button!==button)stop();
      if(active&&button.dataset.state==='waiting'){stop();return}
      if(active&&!active.player.paused){pause();return}
      if(!active){
        const player=new Audio();
        const track=active={button,part,player,range,time,src:'./voice/'+part+'/'+id+'.mp3'};
        const fail=()=>{
          if(active!==track)return;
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
          if(active===track&&!player.paused)display(button,part,'playing');
        };
        player.onpause=()=>{
          if(active===track&&player.paused&&!player.ended)display(button,part,'paused');
        };
      }
      if(row)row.nextElementSibling.textContent='';
      play(active);
    };
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
  window.addEventListener('pagehide',stop);
  return {bind,stop,get part(){return active?.part},get playing(){return active?.button.dataset.state==='playing'}};
}
