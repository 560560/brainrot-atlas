import {creatures as list} from './data.js';
import {framing} from './framing.js';
import {rotation} from './rotation.js';
import {artwork,picture} from './artwork.js';
import {narrator} from './narrator.js';

const $=id=>document.getElementById(id);
const root=$('atlas'),stage=$('stage'),subject=$('subject');
const collection=$('collection'),story=$('legend');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const portrait=matchMedia('(max-aspect-ratio: 1/1),(max-width:740px) and (min-height:560px)');
const wrap=i=>(i%list.length+list.length)%list.length;
const selected=()=>Math.max(0,list.findIndex(c=>c.id===location.hash.slice(1).split('/')[0]));
let index=selected(),transition=null,activeFilter='',favoritesOnly=false;
let noticeTimer,layoutFrame=0,audio;
const current=()=>list[index];
const dark=new Set(['village','skyline','forest','jungle','space','sea','reef','bamboo']);
const floating=new Set(['canopy','space','sea','reef','clouds']);
const pressed=(button,value)=>button.setAttribute('aria-pressed',String(value));
const icon=name=>'<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>';
const neighbours=()=>[current(),list[wrap(index+1)],list[wrap(index-1)]];
// Only 3D meshes need the wider window. Full-screen scenery stays limited
// to the active card and its two immediate neighbours.
const nearbyModels=(dir=1)=>[1,-1,2,-2,3,-3].map(offset=>list[wrap(index+offset*dir)].id);
const art=artwork({landscape:$('landscape'),posters:$('posters'),reduced,neighbours});
const notice=text=>{
  clearTimeout(noticeTimer);$('status').textContent=text;
  noticeTimer=setTimeout(()=>$('status').textContent='',2400);
};
const canvas=$('canvas');
const voice=narrator({notice,neighbours,duck:playing=>audio?.duck(playing)});
const viewing=rotation({canvas,stage,subject,root,current,reduced,notice,onStep:step,finishTransition,nearbyModels,onInspect:openModel,onDone:closeModel});
const modelHash=()=> '#'+current().id+'/3d';
const inModelEntry=()=>location.hash===modelHash()&&history.state?.atlas3d===current().id;
let closingModel=false;
function openModel(){
  voice.stop();
  if(!inModelEntry())history.pushState({atlas3d:current().id},'',modelHash());
}
function closeModel(){
  if(closingModel||!viewing.inspecting)return;
  if(inModelEntry()){
    closingModel=true;
    history.back();
  }
  else viewing.inspect(false);
}
function restoreLocation(){
  closingModel=false;
  const to=selected();
  const zoom=location.hash==='#'+list[to].id+'/3d';
  if(viewing.inspecting&&(!zoom||index!==to))viewing.inspect(false);
  if(index!==to||zoom){
    if(story.open)story.close();
    if(collection.open)collection.close();
    if(index!==to)go(to);
  }
  if(zoom&&!viewing.inspecting){
    // A shared /3d link has no parent card yet. Give Back a local destination.
    if(!inModelEntry())history.replaceState(null,'','#'+current().id);
    viewing.inspect(true);
  }
}
const savedKey='brainrot-atlas:stars:1';
let favorites=new Set();
try{favorites=new Set(JSON.parse(localStorage.getItem(savedKey)||'[]').filter(id=>list.some(c=>c.id===id)))}catch{}
const markFavorite=()=>{
  const marked=favorites.has(current().id);
  pressed($('like'),marked);
  $('like').title=marked?'Убрать из избранного':'В избранное';
};
$('like').onclick=()=>{
  const id=current().id;
  if(favorites.has(id))favorites.delete(id);else favorites.add(id);
  markFavorite();
  try{localStorage.setItem(savedKey,JSON.stringify([...favorites]))}
  catch{notice('Избранное сохранено до закрытия страницы')}
};
function hintOnInterest(button,c){
  const hint=()=>{art.hint(c);viewing.hint(c.id)};
  button.onpointerenter=e=>{if(e.pointerType==='mouse')hint()};
  button.onpointerdown=e=>{if(e.isPrimary&&e.button===0)viewing.hint(c.id,0)};
  button.onpointerleave=button.onblur=()=>{art.forgetHint();viewing.cancelHint()};
  button.onfocus=hint;
}
function renderStrip(amount){
  const strip=$('strip');
  const start=Math.max(0,Math.min(index-Math.floor(amount/2),list.length-amount));
  const slice=list.slice(start,start+amount);
  const keep=new Set(slice.map(c=>c.id));
  for(const node of [...strip.children]){
    if(!keep.has(node.dataset.id))node.remove();
  }
  for(const [i,c] of slice.entries()){
    let button=strip.children[i];
    if(button?.dataset.id!==c.id){
      button=document.createElement('button');
      button.setAttribute('aria-label','Открыть '+c.name);
      button.className='portrait';button.title=c.name;button.dataset.id=c.id;
      button.style.setProperty('--tile-bg',c.color);
      button.innerHTML='<img alt="" decoding="async" src="'+picture(c.id,true)+'">';
      button.onclick=()=>go(c.index);
      hintOnInterest(button,c);
      strip.insertBefore(button,strip.children[i]||null);
    }
    if(c===current())button.setAttribute('aria-current','true');
    else button.removeAttribute('aria-current');
  }
}
let stripSize=0,stripIndex=-1;
const titleWidths=new Map();
let width=root.clientWidth,height=root.clientHeight;
const ruler=document.createElement('canvas').getContext('2d');
function titleWidth(c){
  if(titleWidths.has(c.id))return titleWidths.get(c.id);
  let max;
  if(ruler){
    ruler.font='700 64px Unbounded, Arial, sans-serif';
    // Match the tracking of h1, including on canvases without letterSpacing.
    max=Math.max(...c.lines.map(line=>ruler.measureText(line).width-line.length*64*.026));
  }else{
    $('name').style.setProperty('--type','64px');
    max=Math.max(...Array.from($('name').children,n=>n.offsetWidth));
  }
  if(max>0)titleWidths.set(c.id,max);
  return max;
}

// Only the varying height of the text affects the stage between resizes.
// The observer runs after layout, before paint. Neither target changes the copy.
const intro=$('intro'),actions=$('actions');
let metrics;
const observer=window.ResizeObserver&&new ResizeObserver(([entry])=>{
  if(!viewing.inspecting&&entry.contentRect.height&&metrics){
    metrics.textHeight=entry.contentRect.height;
    place();
  }
});
observer?.observe(intro);
function layout(){
  const hero=$('name'),w=width,h=height;
  const mobile=portrait.matches,aspect=framing[current().id]||1;
  const slots=mobile||w<875?5:7;
  if(stripSize!==slots||stripIndex!==index){
    stripSize=slots;stripIndex=index;renderStrip(slots);
  }
  if(viewing.inspecting){
    const size=Math.min(w*.963,h*.752*Math.max(1,aspect),h*1.14);
    subject.style.setProperty('--size',size+'px');
    subject.style.setProperty('--y','49%');
    viewing.resize();return;
  }
  const max=titleWidth(current());
  const room=mobile?w*.91:w*.382;
  const desired=Math.min(room*64/max,mobile?w*.126:w*.068,
    (mobile?h*.147:h*.258)/Math.max(2,current().lines.length),mobile?78:133);
  hero.style.setProperty('--type',desired+'px');
  if(!observer||!metrics){
    const footer=document.querySelector('footer').getBoundingClientRect();
    const bounds=$('model-controls').getBoundingClientRect();
    metrics={anchor:intro.offsetTop,textHeight:intro.offsetHeight,
      limit:footer.top-actions.offsetHeight-18,base:bounds.height?bounds.top:footer.top};
  }
  place();
  viewing.resize();
}
function place(){
  const w=width,h=height,mobile=portrait.matches,aspect=framing[current().id]||1;
  const textBottom=metrics.anchor+metrics.textHeight*(mobile?1:.5);
  const gap=Math.min(h*.043,40);
  if(!mobile)actions.style.setProperty('--actions-y',Math.min(metrics.limit,textBottom+gap)+'px');
  const top=mobile?textBottom+Math.max(1,h*.005):Math.max(65,h*.128);
  const bottom=metrics.base-Math.max(3,h*.01);
  const size=Math.max(100,Math.min((bottom-top)*Math.max(1,aspect),mobile?w*.96:w*.523,mobile?h*.63:h*.84));
  const physicalHeight=size/Math.max(1,aspect)*.93;
  const baseline=bottom-5;
  const centered=(top+bottom)*.5;
  const cy=root.hasAttribute('data-float')?centered:Math.min(centered+(bottom-top-physicalHeight)*.37,baseline-physicalHeight/2);
  subject.style.setProperty('--size',size+'px');
  subject.style.setProperty('--y',cy+'px');
  subject.style.setProperty('--ground',(50+45.5/Math.max(1,aspect))+'%');
  subject.style.setProperty('--spread',Math.min(94,Math.max(30,aspect*76))+'%');
}
function requestLayout(){
  if(!layoutFrame)layoutFrame=requestAnimationFrame(()=>{
    layoutFrame=0;
    width=root.clientWidth;height=root.clientHeight;metrics=null;
    layout();
  });
}
window.addEventListener('resize',requestLayout);
function setInfo(c){
  voice.bind($('listen'),c.id,'card');
  root.dataset.scene=c.scene;
  root.toggleAttribute('data-dark',dark.has(c.scene));
  root.toggleAttribute('data-float',floating.has(c.scene)||c.id==='tortini');
  root.style.setProperty('--tint',c.color);
  $('name').replaceChildren(...c.lines.map((s,i)=>{
    const line=document.createElement('span');line.textContent=s+(i<c.lines.length-1?' ':'');return line;
  }));
  $('name').setAttribute('aria-label',c.name);
  $('habitat').textContent=c.habitat;
  $('description').textContent=c.description;
  $('number').textContent=String(index+1).padStart(2,'0');
  stage.setAttribute('aria-label',c.name+'. '+c.description+' Перетащите для вращения или нажмите Enter для осмотра.');
  document.title=c.name+' - Brainrot Atlas';
  document.querySelector('meta[name=theme-color]').content=dark.has(c.scene)?'#132342':c.color;
  if(location.hash!=='#'+c.id&&location.hash!==modelHash())history.replaceState(null,'','#'+c.id);
  markFavorite();layout();
  audio?.change(c.scene);
}
// The new slide owns all of its effects. Dispose synchronously before another
// navigation, including a fast reversal that reuses the same decoded images.
function removeExit(outgoing,resume=true){
  if(!outgoing)return;
  if(canvas.parentElement===outgoing){
    subject.append(canvas);
    if(resume)viewing.canvasReturned();
  }
  outgoing.remove();
}
function finishTransition(resume=true){
  const move=transition;
  if(!move)return;
  transition=null;
  for(const a of move.animations)a.cancel();
  move.old?.remove();
  removeExit(move.outgoing,resume);
}
function step(by){go(index+by,Math.sign(by))}
function go(to,dir=0){
  if(viewing.inspecting)return;
  to=wrap(to);
  if(to===index)return;
  // Silence even a pending play() before measuring or uploading the next model.
  voice.stop();
  const d=dir||((to-index+list.length)%list.length<=list.length/2?1:-1);
  const animate=!reduced.matches&&!!subject.animate&&!document.hidden;
  const from=animate?subject.getBoundingClientRect():null;
  // Skip the upload of a ready but already superseded model.
  finishTransition(false);
  let outgoing;
  if(from){
    outgoing=document.createElement('div');
    outgoing.className='outgoing';
    outgoing.style.cssText='width:'+from.width+'px;height:'+from.height+'px;left:'+from.x+'px;top:'+from.y+'px';
    // Let the already composited 3D frame leave like any other portrait.
    // No readPixels, second GL context or synchronous image export.
    if(root.classList.contains('live'))outgoing.append(canvas);
    else outgoing.append(...$('posters').children);
    root.append(outgoing);
  }
  viewing.clear();
  index=to;
  const {layer,old,fromScale}=art.show(current());
  setInfo(current());
  viewing.enter(d);
  if(!animate){old?.remove();return}
  const move=transition={animations:[],old,outgoing};
  const tween=(node,frames,duration)=>{
    const effect=node.animate(frames,{duration,fill:'forwards',easing:'cubic-bezier(.21,.72,.24,1)'});
    move.animations.push(effect);
    return effect;
  };
  if(outgoing){
    tween(outgoing,[{opacity:1,transform:'none'},
      {opacity:0,transform:'translateY('+(-d*12)+'vh) scale('+(d>0?1.19:.76)+')'}],170)
      .onfinish=()=>removeExit(outgoing);
  }
  // Fade a single arriving background over a stationary, fully opaque backdrop.
  const backdrop=tween(layer,old?[
    {opacity:0,transform:'translateY('+(d*2.5)+'%) scale(1.13)'},
    {opacity:1,transform:layer.style.transform}
  ]:[{transform:fromScale},{transform:layer.style.transform}],320);
  tween(intro,[{opacity:0,translate:'0 '+(d*20)+'px'},{opacity:1,translate:'0 0'}],245);
  tween(subject,[{opacity:0,transform:'translateY('+(d*7)+'%) scale(.94)'},
    {opacity:1,transform:'none'}],210);
  backdrop.onfinish=()=>{if(transition===move)finishTransition()};
}
reduced.addEventListener?.('change',()=>{if(reduced.matches)finishTransition()});
$('prev').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
$('home').onclick=e=>{e.preventDefault();go(0)};
$('random').onclick=()=>step(1+Math.floor(Math.random()*(list.length-1)));
window.addEventListener('popstate',restoreLocation);
window.addEventListener('hashchange',restoreLocation);
const modal=()=>collection.open||story.open;

// The document does not scroll. Leave browser zoom and native dialog scrolling alone.
// Treat a reversal or a new gesture independently of the previous inertial tail.
let lastWheel=-Infinity,lastStep=-Infinity,wheelSum=0,lastDirection=0,lastMagnitude=0;
root.addEventListener('wheel',e=>{
  if(modal()||viewing.dragging||e.ctrlKey||e.metaKey||!e.deltaY||Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
  const delta=e.deltaY*(e.deltaMode===1?20:e.deltaMode===2?innerHeight:1);
  if(viewing.inspecting){viewing.wheel(delta);return}
  const now=performance.now(),dir=Math.sign(delta),magnitude=Math.abs(delta);
  const fresh=now-lastWheel>130||dir!==lastDirection;
  const tail=!fresh&&magnitude<16&&magnitude<=lastMagnitude+1;
  lastWheel=now;lastDirection=dir;lastMagnitude=magnitude;
  if(fresh){wheelSum=0;lastStep=-Infinity}
  const elapsed=now-lastStep;
  if(elapsed<300||tail&&elapsed<650)return;
  wheelSum+=magnitude;
  if(wheelSum>=(elapsed<650?86:38)){
    wheelSum=0;lastStep=now;
    step(dir);
  }
},{passive:true});
window.addEventListener('keydown',e=>{
  if(modal()||e.metaKey||e.ctrlKey||e.altKey||e.target.matches('input:not([type=range]),textarea,select'))return;
  if(viewing.inspecting){
    if(e.target.matches('input')&&e.key!=='Escape')return;
    if(['Escape','ArrowLeft','ArrowUp','ArrowDown','ArrowRight','-','+','='].includes(e.key)){
      e.preventDefault();viewing.keyboard(e.key);
    }
    return;
  }
  if(e.key==='/'&&!e.repeat){e.preventDefault();$('open').click();return}
  if(e.key==='Enter'&&e.target===stage){e.preventDefault();$('inspect').click();return}
  if(e.key===' '&&e.target.closest('button,a'))return;
  const next=['ArrowRight','ArrowDown','PageDown',' '].includes(e.key);
  const back=['ArrowLeft','ArrowUp','PageUp'].includes(e.key);
  if(next||back){e.preventDefault();if(!e.repeat||!transition)step(next?1:-1)}
  if(e.key==='Home')go(0);
  if(e.key==='End')go(-1);
});


// Search accepts either spelling, accents, word stems and the names of the habitats.
function normalize(s){
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/g,' ').trim();
}
function stem(s){
  return s.length>4?s.replace(/(ами|ями|ыми|им[ия]|ах|ях|ов|ей|[аеиуяыо])$/,''):s;
}
const search=list.map(c=>normalize([c.name,c.original,c.aliases,c.habitat,c.description,c.biome,c.family].join(' ')));
function showDialog(d){
  voice.stop();
  finishTransition();
  art.forgetHint();
  viewing.pause(true);
  if(!d.open)d.showModal();
}
for(const d of [collection,story]){
  d.querySelector('.close').onclick=()=>d.close();
  d.addEventListener('close',()=>{
    if(d===story&&!d.open&&voice.part==='story')voice.stop();
    if(d===collection&&!d.open)stopWatching();
    if(!d.open)(d===collection?$('grid'):$('article')).replaceChildren();
    viewing.pause(modal());
  });
  d.addEventListener('click',e=>{
    if(e.target!==d)return;
    const r=d.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();
  });
}
for(const category of ['',...new Set(list.map(c=>c.family))]){
  const button=document.createElement('button');
  button.textContent=category||'Все';
  button.dataset.group=category;
  button.onclick=()=>{
    activeFilter=category;
    button.scrollIntoView({block:'nearest',inline:'nearest'});
    showResults();
  };
  $('filters').append(button);
}
// Wait for the grid to settle. Only cards that are still on screen enter
// the queue. Hover, focus and touch remain available without this API.
let gridObserver,gridTimer;
function stopWatching(clear=true){
  gridObserver?.disconnect();
  gridObserver=null;
  clearTimeout(gridTimer);
  if(clear)viewing.catalogue([]);
}
function watchResults(){
  if(!window.IntersectionObserver||!collection.open||document.hidden)return;
  const visible=new Set();
  gridObserver=new IntersectionObserver((entries,observer)=>{
    if(observer!==gridObserver||!collection.open)return;
    for(const entry of entries){
      const card=entry.target;
      if(entry.isIntersecting&&entry.intersectionRatio>=.1)visible.add(card);
      else visible.delete(card);
    }
    clearTimeout(gridTimer);
    gridTimer=setTimeout(()=>{
      if(collection.open&&observer===gridObserver){
        viewing.catalogue(Array.from(visible,button=>button.dataset.id));
      }
    },140);
  },{root:$('results'),threshold:.1});
  for(const item of $('grid').children)gridObserver.observe(item);
}
document.addEventListener('visibilitychange',()=>{
  if(!collection.open)return;
  if(document.hidden)stopWatching();
  else watchResults();
});
function showResults(){
  // Keep the previous results until the new ones are measured. A matching
  // card can then survive each keystroke without a fresh download.
  stopWatching(false);
  for(const chip of $('filters').children)pressed(chip,chip.dataset.group===activeFilter);
  pressed($('likes'),favoritesOnly);
  const words=normalize($('query').value).split(' ').filter(Boolean).map(stem);
  const result=list.filter(c=>(!favoritesOnly||favorites.has(c.id))&&(!activeFilter||c.family===activeFilter)
   &&words.every(word=>search[c.index].includes(word)));
  $('found').textContent=result.length+' из '+list.length;
  $('results').scrollTop=0;
  $('empty').hidden=result.length!==0;
  $('about').hidden=!result.length;
  if(!result.length){
    const noLikes=favoritesOnly&&!favorites.size;
    $('empty').querySelector('strong').textContent=noLikes?'Избранное пока пусто':'Ничего не нашлось';
    $('empty').querySelector('p').textContent=noLikes?'Нажми на сердечко рядом с легендой, чтобы сохранить героя.':'Попробуй другое имя или сбрось фильтры.';
  }
  $('grid').replaceChildren(...result.map(c=>{
    const button=document.createElement('button');
    button.className='item';
    button.dataset.id=c.id;
    button.setAttribute('aria-label',c.name);
    button.style.setProperty('--tile-bg',c.color);
    if(c.index===index)button.setAttribute('aria-current','true');
    const heart=favorites.has(c.id)?'<span class="pin">'+icon('heart')+'</span>':'';
    button.innerHTML='<span class="thumb"><img loading="lazy" decoding="async" alt="" src="'+picture(c.id,true)+'">'+heart+'</span><strong>'+c.name+'</strong>';
    hintOnInterest(button,c);
    button.onclick=()=>{collection.close();viewing.pause(modal());go(c.index)};
    return button;
  }));
  watchResults();
}
$('open').onclick=()=>{showDialog(collection);showResults()};
$('query').oninput=showResults;
$('query').onkeydown=e=>{if(e.key==='Enter')$('grid').firstElementChild?.click()};
$('likes').onclick=()=>{favoritesOnly=!favoritesOnly;showResults()};
$('clear').onclick=()=>{
  activeFilter='';favoritesOnly=false;$('query').value='';
  showResults();$('query').focus();
};
$('story').onclick=async()=>{
  const c=current();
  const article=$('article');
  article.innerHTML=`
    <div class="story-top" style="--tile-bg:${c.color}">
      <div><div class="biome">${icon('pin')}${c.habitat}</div>
        <h2 id="story-name">${c.name}</h2><p>${c.description}</p></div>
      <img alt="" src="${picture(c.id)}">
    </div>
    <div class="story-body"><h3>Авторская легенда</h3>
      <div class="story-player">
        <button class="primary listen" id="listen-story" aria-label="Слушать легенду">${icon('voice')}<span>Слушать</span></button>
        <input type="range" min="0" max="1" value="0" step="0.05" disabled aria-label="Позиция в записи">
        <time data-length="">0:00</time>
      </div>
      <div class="voice-error" role="status"></div>
      <section aria-live="polite">Открываем легенду…</section>
    </div>`;
  showDialog(story);
  voice.bind($('listen-story'),c.id,'story');
  story.scrollTop=0;
  try{
    let info;
    if(c.index<4)info=(await import('./first.js')).first[c.id];
    else{
      const legend=(await import('./legends.js')).legends[c.id];
      info={story:legend.slice(1,3)};
    }
    if(!story.open||c!==current())return;
    const section=article.querySelector('section');
    section.innerHTML=info.story.map(p=>'<p>'+p+'</p>').join('')+
      (info.origin?'<h3>Происхождение мема</h3><p class="origin">'+info.origin+'</p>':'')+
      '<div class="links"><button id="copy-link">'+icon('link')+'Скопировать ссылку</button><a href="https://en.wikipedia.org/wiki/Italian_brainrot#Characters" target="_blank" rel="noopener noreferrer">О жанре</a></div>'+
      '<p class="narration-credit">Синтез речи · Голос "Евгений" · <a href="https://github.com/snakers4/silero-models" target="_blank" rel="noopener noreferrer">Silero TTS</a></p>';
    $('copy-link').onclick=async e=>{
      const button=e.currentTarget;
      const link=location.href.split('#')[0]+'#'+c.id;
      try{await navigator.clipboard.writeText(link);button.textContent='Ссылка скопирована'}
      catch{
        const input=document.createElement('input');input.readOnly=true;input.value=link;
        input.setAttribute('aria-label','Ссылка на героя');button.replaceWith(input);input.select();
      }
    };
  }catch{
    if(!story.open||c!==current())return;
    article.querySelector('section').textContent='Легенда не загрузилась. Закрой окно и попробуй ещё раз.';
  }
};

// Quiet, non-musical filtered wind and surf. Allocate audio only on explicit request.
function atmosphere(){
  const context=new AudioContext(),gain=context.createGain(),filter=context.createBiquadFilter();
  const source=context.createBufferSource(),noise=context.createBuffer(1,context.sampleRate*6,context.sampleRate);
  const data=noise.getChannelData(0);
  for(let i=0;i<data.length;i++){
    const swell=Math.sin(Math.PI*i/data.length);
    data[i]=(Math.random()*2-1)*(.18+.74*swell*swell);
  }
  source.buffer=noise;
  source.loop=true;
  filter.type='lowpass';filter.Q.value=-2;
  source.connect(filter).connect(gain).connect(context.destination);gain.gain.value=.18;
  source.start();
  let active=false;
  const change=scene=>filter.frequency.setTargetAtTime(({beach:1140,sea:255,forest:680,harbor:910,space:145,canopy:1500})[scene]||460,context.currentTime,.45);
  const duck=playing=>gain.gain.setTargetAtTime(playing ? .043 : .18,context.currentTime,.09);
  return {change,duck,async toggle(){
    duck(voice.playing);
    if(active)await context.suspend();else await context.resume();
    active=!active;
    change(current().scene);return active;
  },visibility(){if(active){if(document.hidden)context.suspend();else context.resume()}}};
}
$('sound').onclick=async()=>{
  try{
    audio??=atmosphere();
    const on=await audio.toggle();
    $('sound').innerHTML=icon(on?'sound':'silent');pressed($('sound'),on);
  }catch{notice('Звук недоступен в этом браузере')}
};
document.addEventListener('visibilitychange',()=>audio?.visibility());
$('total').textContent=list.length;
$('count').textContent='/ '+list.length;
art.show(current());
setInfo(current());
viewing.enter();
restoreLocation();
document.fonts.ready.then(()=>{titleWidths.clear();requestLayout()});
