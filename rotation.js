import {canPrepare} from './artwork.js';
import {modelCache} from './models-cache.js';

export function rotation({canvas,stage,subject,root,notice,onStep,current,reduced,finishTransition,nearbyModels,onInspect,onDone}){
  const $=id=>document.getElementById(id);
  let view,loaded,starting,library,request,unavailable=false;
  let releaseTimer,loadingTimer,bounce;
  let frame=0,previous=0,yaw=0,pitch=0,velocity=0,zoom=1,target=1,spin=false;
  let relativeSize=1,inspecting=false,gesture=null,focusBefore=null,paused=false;
  const pointers=new Map();
  const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
  const models=modelCache(modules);
  let visit,ready;
  const preparing=$('preparing');
  function clearProgress(){
    clearTimeout(loadingTimer);
    preparing.hidden=true;
    stage.removeAttribute('aria-busy');
  }
  function progress(delay){
    clearTimeout(loadingTimer);
    if(loaded||unavailable||paused||document.hidden)return;
    loadingTimer=setTimeout(()=>{
      if(loaded||!request||paused||document.hidden)return;
      preparing.hidden=false;
      stage.setAttribute('aria-busy','true');
    },delay);
  }
  function enter(direction){
    visit={id:current().id};
    models.select(visit.id,nearbyModels(direction));
    if(!unavailable&&!document.hidden)activate();
  }
  function modules(){
    return library??=import('./viewer.js').catch(error=>{library=null;throw error});
  }
  function renderer(){
    if(view)return Promise.resolve(view);
    if(starting)return starting;
    const boot=starting=modules().then(lib=>lib.prepareViewer(canvas)).then(result=>{
      if(starting!==boot){result.dispose();return}
      view=result;
      return view;
    }).finally(()=>{if(starting===boot)starting=null});
    return boot;
  }
  // An old, already drawn frame can use this canvas for 170 ms on exit.
  // Never upload a new mesh to it until it belongs to the new subject.
  function present(){
    if(!ready||canvas.parentElement!==subject||paused||document.hidden||!view)return;
    clearTimeout(releaseTimer);
    clearProgress();
    const model=ready;ready=null;
    view.load(model);
    loaded=visit.id;
    size();schedule();
  }
  function activate(){
    if(unavailable||loaded||request||!visit||document.hidden)return;
    if(ready){present();return}
    if(!window.WebGL2RenderingContext){fallback();return}
    const token=request=visit;
    Promise.all([renderer(),models.load(token.id)]).then(([renderer,model])=>{
      if(request!==token||visit!==token||!renderer||!model)return;
      ready=model;
      present();
    }).catch(error=>{
      if(request!==token||visit!==token)return;
      clearProgress();
      if(!window.WebGL2RenderingContext||error.message.includes('WebGL')){
        fallback();models.trim();if(inspecting)setZoom(target);
      }else if(error.name!=='AbortError'){
        notice('3D не загрузилось. Потяни фигурку, чтобы повторить.');
      }
    }).finally(()=>{if(request===token)request=null});
    if(!paused)models.warm();
  }
  function ensure(){
    finishTransition();
    if(loaded)schedule();
    else{
      activate();
      progress(115);
    }
  }
  function size(){
    if(!view||!loaded)return;
    const width=canvas.clientWidth,height=canvas.clientHeight;
    if(!width||!height)return;
    // Fill the viewport on close-up, with a fixed pixel budget on high-density displays.
    const cap=inspecting?2250000:1800000;
    const dpr=Math.min(devicePixelRatio||1,2,Math.sqrt(cap/(width*height)),4096/Math.max(width,height));
    const w=Math.round(width*dpr),h=Math.round(height*dpr);
    relativeSize=subject.offsetWidth/height;
    if(canvas.width!==w)canvas.width=w;
    if(canvas.height!==h)canvas.height=h;
  }
  function paint(){
    if(!view||loaded!==current().id||paused||document.hidden)return;
    const adjustment=view.draw(yaw,pitch,zoom,relativeSize);
    root.classList.add('live');
    if(inspecting)return;
    const shadow=$('shadow');
    shadow.style.opacity=String(.85*Math.max(0,1-Math.abs(pitch)*1.6));
    shadow.style.transform='translateY('+(455*adjustment)+'%) skewX(-19deg) scaleX('+(1-.32*Math.abs(Math.sin(yaw)))+')';
  }
  function update(now){
    frame=0;
    if(document.hidden||paused||!loaded)return;
    const dt=previous?Math.min(.05,(now-previous)/1000):0;
    previous=now;
    if(spin)yaw+=dt*.68;
    else if(!gesture&&Math.abs(velocity)>.015){
      yaw+=velocity*dt;
      velocity*=Math.exp(-dt*5.8);
    }
    zoom+= (target-zoom)*(1-Math.exp(-dt*17));
    if(Math.abs(target-zoom)<.001)zoom=target;
    paint();
    if(spin||!gesture&&Math.abs(velocity)>.015||zoom!==target)schedule();
  }
  function schedule(){
    if(!frame&&!document.hidden&&!paused&&loaded)frame=requestAnimationFrame(update);
  }
  function suspend(){
    cancelAnimationFrame(frame);frame=0;previous=0;
  }
  function still(){
    suspend();spin=false;velocity=0;
    $('autoplay').setAttribute('aria-pressed','false');
  }
  function fallback(){
    unavailable=true;
    root.classList.remove('live');
    $('help').querySelector('span').textContent='Режим иллюстраций';
    $('help').querySelector('svg').setAttribute('hidden','');
    $('autoplay').hidden=$('reset').hidden=true;
    notice('3D недоступно. Можно увеличивать иллюстрации.');
  }
  function setZoom(value){
    target=clamp(value,.7,2.5);
    $('zoom').value=target;
    if(reduced.matches)zoom=target;
    if(unavailable)$('posters').style.scale=String(target);
    else schedule();
  }
  function reset(){
    still();yaw=pitch=0;setZoom(1);schedule();
  }
  function inspection(active){
    if(inspecting===active)return;
    releaseTravel(false);
    if(active)focusBefore=document.activeElement;
    else{gesture=null;pointers.clear()}
    inspecting=active;
    root.classList.toggle('inspecting',active);
    $('inspect-head').hidden=$('panel').hidden=!active;
    $('inspect-name').textContent=current().name;
    if(active){
      onInspect();
      $('done').focus({preventScroll:true});
      ensure();
    }else{
      still();zoom=target=1;$('zoom').value='1';
      $('posters').style.scale='';
      const back=focusBefore?.matches('button')?focusBefore:stage;
      back.focus({preventScroll:true});
      if(document.activeElement!==back)stage.focus({preventScroll:true});
    }
    window.dispatchEvent(new Event('resize'));
    schedule();
  }
  function clear(){
    still();gesture=null;pointers.clear();
    releaseTravel(false);
    clearProgress();visit=request=ready=null;
    if(loaded&&view){
      // Keep at most one allocation across quick switches. Only resize the
      // drawing buffer after the transition and a period of inactivity.
      loaded=null;
      clearTimeout(releaseTimer);
      releaseTimer=setTimeout(()=>{
        if(loaded||!view)return;
        view.release();
        canvas.width=canvas.height=1;
      },1800);
    }
    yaw=pitch=0;zoom=target=1;
    root.classList.remove('live');
    $('shadow').removeAttribute('style');
  }
  function toggleSpin(){
    spin=!spin;velocity=0;
    $('autoplay').setAttribute('aria-pressed',String(spin));
    schedule();
  }
  function pair(){
    const [a,b]=pointers.values();
    return Math.hypot(a.x-b.x,a.y-b.y);
  }
  // Follow the finger on the vertical axis without touching layout. The exit
  // animation reads the translated rectangle before clear() resets this layer.
  function releaseTravel(animate){
    bounce?.cancel();bounce=null;
    const from=stage.style.transform;
    if(!from)return;
    stage.style.transform='';
    if(animate&&stage.animate&&!reduced.matches){
      bounce=stage.animate([{transform:from},{transform:'none'}],
        {duration:155,easing:'ease-out'});
    }
  }
  stage.addEventListener('pointerdown',e=>{
    if(e.button!==0||paused||!e.isPrimary&&pointers.size===0)return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===2){
      if(!inspecting)inspection(true);
      gesture={kind:'pinch',span:Math.max(1,pair()),scale:target};
      return;
    }
    if(pointers.size>1)return;
    still();
    gesture={ratio:Math.PI*1.48/Math.max(280,subject.offsetWidth),x:e.clientX,y:e.clientY,firstX:e.clientX,firstY:e.clientY,t:e.timeStamp,touch:e.pointerType==='touch'};
    // WebViews that deliver the screen edge to the page instead of the OS.
    if(inspecting&&gesture.touch&&e.clientX<=22)gesture.edge=true;
    ensure();
  });
  stage.addEventListener('pointermove',e=>{
    if(!gesture||!pointers.has(e.pointerId)||paused)return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const g=gesture;
    if(g.kind==='pinch'){
      if(pointers.size===2)setZoom(g.scale*pair()/g.span);
      return;
    }
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(!g.kind){
      const x=Math.abs(e.clientX-g.firstX),y=Math.abs(e.clientY-g.firstY);
      if(Math.hypot(x,y)<5)return;
      if(g.edge&&dx>0&&x>y*1.5)g.kind='back';
      else g.kind=g.touch&&!inspecting&&y>x*1.12?'travel':'rotate';
    }
    if(g.kind==='travel'&&!reduced.matches){
      const shift=64*Math.tanh((e.clientY-g.firstY)/128);
      stage.style.transform='translateY('+shift+'px)';
    }
    if(g.kind==='rotate'){
      const ratio=g.ratio;
      yaw+=dx*ratio;
      pitch=clamp(pitch+dy*ratio*.62,-1.55,1.42);
      velocity=reduced.matches?0:clamp(dx*ratio*1000/Math.max(12,e.timeStamp-g.t),-4,4);
      schedule();
    }
    g.x=e.clientX;g.y=e.clientY;g.t=e.timeStamp;
  });
  function release(e){
    if(!pointers.delete(e.pointerId))return;
    const g=gesture;if(!g)return;
    if(g.kind==='pinch'&&pointers.size){
      if(pointers.size===1){
        const [p]=pointers.values();
        gesture={...p,kind:'rotate',t:e.timeStamp,ratio:Math.PI*1.48/Math.max(280,subject.offsetWidth)};
      }
      return;
    }
    gesture=null;
    if(e.type==='pointercancel'||e.type==='lostpointercapture'){velocity=0;releaseTravel(true);return}
    const dy=e.clientY-g.firstY;
    if(g.kind==='back'&&e.clientX-g.firstX>55&&inspecting)onDone();
    else if(g.kind==='travel'&&Math.abs(dy)>36)onStep(dy<0?1:-1);
    else if(g.kind==='travel')releaseTravel(true);
    else if(g.kind==='rotate'){if(e.timeStamp-g.t>70)velocity=0;schedule()}
  }
  stage.addEventListener('pointerup',release);
  stage.addEventListener('pointercancel',release);
  stage.addEventListener('lostpointercapture',release);
  stage.addEventListener('dblclick',reset);
  $('autoplay').onclick=toggleSpin;
  $('out').onclick=()=>setZoom(target-.15);
  $('in').onclick=()=>setZoom(target+.15);
  $('zoom').oninput=e=>setZoom(Number(e.target.value));
  $('reset').onclick=reset;
  $('done').onclick=onDone;
  $('inspect').onclick=$('mobile-zoom').onclick=()=>inspection(true);
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    still();clearProgress();clearTimeout(releaseTimer);
    loaded=request=ready=view=starting=null;
    visit={id:current().id};
    root.classList.remove('live');
    notice('Показываю иллюстрацию, пока восстанавливается 3D.');
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    unavailable=false;activate();
  });
  reduced.addEventListener?.('change',()=>{
    if(reduced.matches){velocity=0;releaseTravel(false);schedule()}
  });
  function resume(){
    present();
    if(loaded){schedule();models.warm()}
    else if(request)models.warm();
    else activate();
  }
  function pause(value){
    if(paused===value)return;
    paused=value;
    if(paused){
      suspend();clearProgress();releaseTravel(false);
      pointers.clear();gesture=null;velocity=0;
    }else if(!document.hidden)resume();
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      suspend();clearProgress();releaseTravel(false);
      pointers.clear();gesture=null;velocity=0;models.trim();
    }else{
      models.select(current().id,nearbyModels());
      if(!paused)resume();
    }
  });
  return {
    clear,enter,pause,inspect:inspection,canvasReturned:present,
    hint(id,delay){if(!unavailable&&canPrepare())models.hint(id,delay)},
    catalogue(ids){if(!unavailable)models.catalogue(ids)},
    cancelHint:models.cancelHint,
    get dragging(){return pointers.size>0},
    get inspecting(){return inspecting},
    resize(){size();schedule()},
    wheel(delta){setZoom(target-delta*.0015)},
    keyboard(key){
      if(key==='Escape')onDone();
      if(key==='+'||key==='=')setZoom(target+.15);
      if(key==='-')setZoom(target-.15);
      if(key.startsWith('Arrow')){
        still();
        if(key==='ArrowRight')yaw+=.18;
        if(key==='ArrowLeft')yaw-=.18;
        if(key==='ArrowDown')pitch=clamp(pitch+.13,-1.55,1.42);
        if(key==='ArrowUp')pitch=clamp(pitch-.13,-1.55,1.42);
        schedule();
      }
    }
  };
}
