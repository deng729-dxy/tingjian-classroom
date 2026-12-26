'use strict';
const $=id=>document.getElementById(id), audios=[new Audio(),new Audio()];
// 公开站的伴奏/导唱走 jsDelivr，对页面来说是跨域。Web Audio 的 MediaElementSource
// 遇到“跨域但没声明 CORS”的音源会直接输出全零采样（控制台报 outputs zeroes due to
// CORS access restrictions），表现就是谱面正常、进度条在走、却一点声音都没有。
// 必须在赋 src 之前声明 anonymous，浏览器才会带 CORS 取音频、Web Audio 才拿得到数据。
audios.forEach((a,i)=>{a.id=i?'vocalTrack':'backingTrack';a.hidden=true;a.crossOrigin='anonymous';a.playsInline=true;a.setAttribute('playsinline','');a.setAttribute('webkit-playsinline','');document.body.append(a)});
let ctx,gains,playing=false,events=[],duration=0,lastNote=-1,urls=[];
const bufferProgress=new AudioBufferProgress(audios,$("audioBuffer"));
const seekController=new DualTrackSeek(audios,{hardThresholdSec:0.25,hardCooldownMs:5000,isSlaveAudible:()=>Number($('vg')?.value||0)>0&&!audios[1].muted});let dragging=false,dragResume=false,previewTime=null,seekResume=false;
window.tjGetVocalOffsetMs=()=>seekController.getVocalOffsetMs();
window.tjSetVocalOffsetMs=ms=>{const v=seekController.setVocalOffsetMs(ms);if(!seekController.busy)seekController.snapSlaveNow();return v;};
let pitchCandidates=[],seekEpoch=0;
let lastFollowLine='';
let activeBeats=[],activeManual=null,activeTimeline=null,activeGrid=null,manualEditorOpen=false,gridCursorMode='highlight';
function setGridCursorMode(mode){
 gridCursorMode=mode==='highlight'?'highlight':'sweep';
 const sw=$('cursorModeSwitch');
 if(sw){
  sw.querySelectorAll('[data-cursor-mode]').forEach(btn=>{
   const on=btn.dataset.cursorMode===gridCursorMode;
   btn.classList.toggle('is-active',on);
   btn.setAttribute('aria-pressed',String(on));
  });
 }
 if(activeGrid){lastGridKey='';renderFollow(audios[0]?.currentTime||0);}
}
window.tjGetGridCursorMode=()=>gridCursorMode;
window.tjSetGridCursorMode=setGridCursorMode;
$('cursorModeSwitch')?.querySelectorAll('[data-cursor-mode]').forEach(btn=>{
 btn.addEventListener('click',()=>setGridCursorMode(btn.dataset.cursorMode));
});
const reducedFollowMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
let paintedCursor=null, paintedSweep=null, paintedRow='', paintedMapStatus='', sweepKey='', sweepEvents=null, sweepOrigin=0, lastGridRow=-1, lastGridKey='', activeGridSweepEl=null, lastClockText='', lastSeekPainted=-1;
function clearFollowPaint(){
 if(paintedCursor)paintedCursor.hidden=true;
 if(paintedSweep)paintedSweep.hidden=true;
 if(activeGridSweepEl){activeGridSweepEl.hidden=true;activeGridSweepEl=null;}
 $('scores')?.querySelectorAll('.grid-sweep-block').forEach(el=>{el.hidden=true;});
 paintedCursor=paintedSweep=null;
 paintedRow='';
 lastGridKey='';
}
function scrollScoreLineIntoView(pageEl,relY){
 if(!pageEl)return;
 const scoresEl=$('scores');
 const cs=scoresEl?getComputedStyle(scoresEl):null;
 const isLocalScroll=scoresEl&&cs&&(cs.overflowY==='auto'||cs.overflowY==='scroll')&&scoresEl.scrollHeight>scoresEl.clientHeight+4;
 if(isLocalScroll){
  const sRect=scoresEl.getBoundingClientRect();
  const pRect=pageEl.getBoundingClientRect();
  const yInView=(pRect.top-sRect.top)+relY*pRect.height;
  if(yInView>sRect.height-90||yInView<80){
   const targetTop=scoresEl.scrollTop+yInView-sRect.height*.30;
   scoresEl.scrollTo({top:Math.max(0,targetTop),behavior:'smooth'});
  }
  return;
 }
 const y=pageEl.getBoundingClientRect().top+relY*pageEl.clientHeight;
 if(y>innerHeight-(document.querySelector('footer')?.offsetHeight||0)-90||y<100){
  window.scrollTo({top:Math.max(0,scrollY+y-innerHeight*.30),behavior:'smooth'});
 }
}
function renderFollow(t){
 if(manualEditorOpen&&typeof manualEditorRender==='function'){manualEditorRender(t);return;}
 if(activeGrid&&typeof GridSweepEngine!=='undefined'){
  const cur=GridSweepEngine.stateAt(activeGrid,t,duration);
  if(!cur){
   if(lastGridKey!=='hidden'){
    if(activeGridSweepEl){activeGridSweepEl.hidden=true;activeGridSweepEl=null;}
    $('scores').querySelectorAll('.grid-sweep-block').forEach(el=>{el.hidden=true;});
    lastGridKey='hidden';
   }
   return;
  }
  const isHighlight=gridCursorMode==='highlight';
  const isLine=false;
  const gridKey=`${cur.index}:${cur.pageIndex}:${isHighlight?'h':'s'}`;
  let stage=null;
  if(gridKey!==lastGridKey||!activeGridSweepEl||!activeGridSweepEl.isConnected){
   const targetPageNum=activeGrid.perPage?(cur.pageIndex+1):1;
   stage=$('scores').querySelector(activeGrid.perPage?`.page[data-page="${targetPageNum}"]`:'.grid-score-stage');
   const sweepEl=stage?.querySelector('.grid-sweep-block');
   if(activeGridSweepEl&&activeGridSweepEl!==sweepEl)activeGridSweepEl.hidden=true;
   if(!stage||!sweepEl)return;
   // Read layout metric BEFORE mutating styles to avoid forced synchronous reflow.
   const borderW=isHighlight?(Math.max(1.5,(stage.clientWidth/900)*1.5).toFixed(2)+'px'):'';
   sweepEl.classList.toggle('is-highlight-mode',isHighlight);
   sweepEl.classList.toggle('is-line-only',isLine);
   sweepEl.style.top=(cur.y1*100)+'%';
   sweepEl.style.height=((cur.y2-cur.y1)*100)+'%';
   if(isHighlight){
    sweepEl.style.left=(cur.x1*100)+'%';
    sweepEl.style.width=((cur.x2-cur.x1)*100)+'%';
    sweepEl.style.borderWidth=borderW;
   }else{
    sweepEl.style.left=(cur.x1*100)+'%';
    sweepEl.style.width=(cur.width*100)+'%';
    sweepEl.style.borderWidth='';
   }
   sweepEl.hidden=false;
   activeGridSweepEl=sweepEl;
   lastGridKey=gridKey;
  }else if(!isHighlight){
   activeGridSweepEl.style.width=(cur.width*100)+'%';
  }
  // 始终自动上下滚动跟随当前高亮小节（内置 1.5s 平滑预滚）
  const aheadTime=t+1.5*Number($('speed').value||1);
  const ahead=GridSweepEngine.stateAt(activeGrid,aheadTime,duration)||cur;
  const rowKey=`${ahead.pageIndex}:${ahead.row}`;
  if(rowKey!==lastGridRow){
   lastGridRow=rowKey;
   const aheadPageNum=activeGrid.perPage?(ahead.pageIndex+1):1;
   const aheadStage=$('scores').querySelector(activeGrid.perPage?`.page[data-page="${aheadPageNum}"]`:'.grid-score-stage')||stage;
   scrollScoreLineIntoView(aheadStage,ahead.y1);
  }
  return;
 }
 const here=(activeTimeline&&typeof TimelineEngine!=='undefined'?TimelineEngine.positionAt(activeTimeline,t):null)||ManualPath.positionAt(activeManual,t)||scorePositionAt(events,t);
 if(!here){clearFollowPaint();return;}
 const note=here.source==='timeline'?null:(here.index>=0?events[here.index]:null);
 if($('scores').dataset.mode==='melody_alignment'||$('scores').dataset.mode==='timeline'){
  const message=here.source==='timeline'?(here.beforeStart?'前奏等待中':here.afterEnd?'演唱已结束':here.holding?'间奏等待中':'锚点同步跟随'):here.source==='manual'?'人工校准路径':note?.holding?'前奏 / 间奏等待中':here.between?'乐句衔接中':'主旋律跟随 · 音符 '+(note?.text||'');
  if(message!==paintedMapStatus||$('mapStatus').textContent!==message)$('mapStatus').textContent=paintedMapStatus=message;
 }
 const page=$('scores').querySelector(`[data-page="${here.page}"]`);
 if(!page){clearFollowPaint();return;}
 if(paintedCursor?.parentElement!==page){
  clearFollowPaint();
  paintedCursor=page.querySelector('.follow-bar')||page.appendChild(document.createElement('div'));
  paintedCursor.className='follow-bar follow-edge';
  paintedSweep=page.querySelector('.follow-sweep')||page.appendChild(document.createElement('div'));
  paintedSweep.className='follow-sweep';
 }
 const rowKey=here.page+':'+(here.lineIndex??'')+':'+here.y.toFixed(4)+':'+here.h.toFixed(4);
 if(rowKey!==paintedRow){
  for(const layer of [paintedCursor,paintedSweep]){
   layer.style.top=Math.max(0,here.y-.006)*100+'%';
   layer.style.height=(here.h+.012)*100+'%';
  }
  paintedRow=rowKey;
 }
 paintedCursor.hidden=false;
 paintedCursor.style.transform=`translateX(${here.x*100}%)`;
 const sweep=!here.holding&&!note?.holding;
 paintedSweep.hidden=!sweep;
 if(sweep){
  if(here.source==='timeline'&&Number.isFinite(here.sweepOrigin)){
   sweepOrigin=here.sweepOrigin;
  }else{
   const key=here.source==='manual'?rowKey:here.index;
   if(key!==sweepKey||sweepEvents!==events){
    sweepOrigin=scoreSweepStart(events,here);
    sweepKey=key;
    sweepEvents=events;
   }
  }
  paintedSweep.style.transform=`translateX(${sweepOrigin*100}%) scaleX(${Math.max(0,here.x-sweepOrigin)})`;
 }
 // 始终自动上下滚动跟随当前行（内置 1.5s 预滚）
 const aheadTime=t+1.5*Number($('speed').value||1);
 const ahead=(activeTimeline&&typeof TimelineEngine!=='undefined'?TimelineEngine.positionAt(activeTimeline,aheadTime):null)||ManualPath.positionAt(activeManual,aheadTime)||scorePositionAt(events,aheadTime)||here;
 const key=ahead.page+':'+(ahead.lineIndex??Math.round(ahead.y*100));
 if(key===lastFollowLine)return;
 lastFollowLine=key;
 const nextPage=document.querySelector(`[data-page="${ahead.page}"]`);
 if(!nextPage)return;
 scrollScoreLineIntoView(nextPage,ahead.y);
}
// 顶部工具栏「全屏」与小齿轮内「恢复 100% / 翻页笔按键设置」联动
(function(){
 const fsBtn=$('fullscreenBtn');
 const syncFsBtn=()=>{
  if(!fsBtn)return;
  const full=!!document.fullscreenElement;
  fsBtn.textContent=full?'退出全屏':'全屏';
  fsBtn.classList.toggle('is-active',full);
  fsBtn.setAttribute('aria-pressed',String(full));
 };
 fsBtn?.addEventListener('click',()=>{
  if(document.fullscreenElement){
   document.exitFullscreen?.().catch(()=>{});
  }else{
   document.documentElement.requestFullscreen?.().catch(()=>{});
  }
 });
 document.addEventListener('fullscreenchange',syncFsBtn);
 syncFsBtn();
 $('resetZoomBtn')?.addEventListener('click',()=>{
  window.tjMainScoreZoom?.reset();
  const pop=document.querySelector('.settings-popover');
  if(pop)pop.open=false;
 });
 $('openClickerFromSettings')?.addEventListener('click',()=>{
  const pop=document.querySelector('.settings-popover');
  if(pop)pop.open=false;
  document.getElementById('clickerToolbarBtn')?.click();
 });
})();
let statusHideTimer=null;
const status=t=>{
 const el=$('status');
 if(!el)return;
 clearTimeout(statusHideTimer);
 if(!t){el.textContent='';el.hidden=true;return;}
 el.textContent=t;
 el.hidden=false;
 if(!/加载|缓冲|失败|无法|请点击|起点/.test(t)){
  statusHideTimer=setTimeout(()=>{el.hidden=true;},3500);
 }
};
const clock=t=>`${Math.floor(t/60).toString().padStart(2,'0')}:${Math.floor(t%60).toString().padStart(2,'0')}`;
let loadingPlay=false,tracksUnlocked=false,lastVocalLevel=50;
function setPlayState(mode){
 const btn=$('play');
 if(!btn)return;
 if(mode==='loading'){btn.textContent='加载中…';btn.classList.add('is-loading');btn.setAttribute('aria-busy','true');}
 else if(mode==='playing'){btn.textContent='Ⅱ 暂停';btn.classList.remove('is-loading');btn.removeAttribute('aria-busy');}
 else{btn.textContent='▶ 播放';btn.classList.remove('is-loading');btn.removeAttribute('aria-busy');}
 if(typeof window.tjSyncMiniPlayer==='function')window.tjSyncMiniPlayer();
}
function pause(){seekResume=false;loadingPlay=false;seekController.stopDriftMonitor();audios.forEach(a=>{a.pause();a.muted=false;});playing=false;setPlayState('idle');}
function createPlaybackAudioContext(){
 const AC=window.AudioContext||window.webkitAudioContext;
 try{return new AC({latencyHint:'playback'});}catch{return new AC();}
}
function init(){
 if(ctx)return;
 ctx=createPlaybackAudioContext();
 const comp=ctx.createDynamicsCompressor();
 comp.threshold.value=-6;
 comp.knee.value=12;
 comp.ratio.value=6;
 comp.attack.value=0.003;
 comp.release.value=0.14;
 const master=ctx.createGain();
 master.gain.value=0.92;
 comp.connect(master);
 master.connect(ctx.destination);
 gains=audios.map(a=>{const g=ctx.createGain();ctx.createMediaElementSource(a).connect(g).connect(comp);return g});
 volume();
}
// iOS 与微信内置浏览器只允许在用户手势里启动 AudioContext；来电、锁屏、切后台
// 之后上下文会被打断成 suspended，不补一次 resume 就永久静音。
function resumeAudio(){if(ctx&&ctx.state!=='running'){const p=ctx.resume();if(p&&p.catch)p.catch(()=>{})}}
['pointerdown','touchend','keydown'].forEach(t=>document.addEventListener(t,resumeAudio,{passive:true}));
document.addEventListener('WeixinJSBridgeReady',()=>{try{resumeAudio();}catch(e){}},false);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeAudio()});
// 在同一次用户点击回调内同步解锁 AudioContext 与双轨 <audio>，适配微信 iOS/Android 自动播放限制
function unlockTracksInGesture(){
 try{init();resumeAudio();}catch(e){}
 if(tracksUnlocked)return;
 let attempted=0;
 audios.forEach(a=>{
  if(!(a.currentSrc||a.getAttribute('src')))return;
  attempted++;
  const prevMuted=a.muted;
  a.muted=true;
  try{
   const p=a.play();
   if(p&&typeof p.then==='function'){
    p.then(()=>{if(!playing&&!seekController.busy)a.pause();a.muted=prevMuted;}).catch(()=>{a.muted=prevMuted;});
   }else{
    if(!playing&&!seekController.busy)a.pause();
    a.muted=prevMuted;
   }
  }catch(e){a.muted=prevMuted;}
 });
 if(attempted===audios.length)tracksUnlocked=true;
}
function syncVocalToggleUI(){
 const btn=$('vocalToggleBtn');
 const vgEl=$('vg');
 if(!btn||!vgEl)return;
 const v=Number(vgEl.value);
 if(v>0)lastVocalLevel=v;
 const on=v>0;
 btn.textContent=on?'导唱:开':'纯伴奏';
 btn.classList.toggle('is-active',on);
 btn.setAttribute('aria-pressed',String(on));
}
let prevVocalGain=0.5;
function volume(){['bg','vg'].forEach((id,i)=>{const v=Number($(id).value)/100;$(id+'Value').value=Math.round(v*100)+'%';if(gains)gains[i].gain.setTargetAtTime(v,ctx.currentTime,.015);if(i===1){const wasSilent=prevVocalGain<=0.001;prevVocalGain=v;if(wasSilent&&v>0.001&&playing&&!seekController.busy&&seekController.hasDualTracks()){const expected=seekController.targetTimeFor(audios[1],1,audios[0].currentTime||0);if(Math.abs((audios[1].currentTime||0)-expected)>0.08)seekController.snapSlaveNow();}}});syncVocalToggleUI();}
['bg','vg'].forEach(id=>$(id).oninput=volume);
$('vocalToggleBtn')?.addEventListener('click',()=>{
 const vgEl=$('vg');
 if(!vgEl)return;
 vgEl.value=Number(vgEl.value)>0?'0':String(lastVocalLevel||50);
 volume();
});
['backFile','voiceFile'].forEach((id,i)=>$(id).onchange=()=>{pause();const f=$(id).files[0];if(!f)return;delete audios[i].dataset.inactive;if(urls[i])URL.revokeObjectURL(urls[i]);urls[i]=URL.createObjectURL(f);audios[i].src=urls[i];$('play').disabled=true;audios[i].load();bufferProgress.start();status('正在加载 '+f.name)});
function syncTracksDuration(){
 const master=audios[0],slave=audios[1];
 const masterReady=Number.isFinite(master.duration)&&master.duration>0;
 const slaveInactive=slave.dataset.inactive==='1'||(!slave.currentSrc&&!slave.getAttribute('src')&&!slave.dataset.pendingSrc);
 const slaveReady=!slaveInactive&&Number.isFinite(slave.duration)&&slave.duration>0;
 if(masterReady&&(slaveInactive||slaveReady)){
  duration=slaveInactive?master.duration:Math.min(master.duration,slave.duration);
  $('seek').max=duration;$('seek').disabled=false;$('play').disabled=false;
  const diffMsg=!slaveInactive&&Math.abs(master.duration-slave.duration)>.2?'（两轨时长略有差异，以较短轨为准）':'';
  status((slaveInactive?'单轨音频已就绪':'音频已就绪')+'，点击播放或点击简谱音符即可练唱'+diffMsg);
  return true;
 }
 return false;
}
audios.forEach((a,i)=>{a.preload='metadata';a.preservesPitch=true;a.onloadedmetadata=()=>{syncTracksDuration()};a.onerror=()=>{if(switchToOrigin(a))return;if(i===1&&!audios[0].error){a.dataset.inactive='1';a.removeAttribute('src');syncTracksDuration();return;}pause();$('play').disabled=true;status('音频读取失败：'+(a.error&&a.error.code?a.error.code:'未知'))};if(i===0)a.onended=pause;});
// 谱面优先：曲目切换时只取元数据，等谱面解码完成或用户点播放时才真正缓冲音轨，
// 避免两条 6MB 音轨同时抢带宽把谱面和歌词挤到后面（手机与低带宽下差别最大）。
// 同源音频通过 fetch 预加载为内存 Blob URL，让 <audio> 直接从内存解码播放，杜绝磁盘流欠载杂音。
let warmedFor='';
const memAudioBlobs=new Map();
const memAudioPromises=new Map();
let memAudioAbort=null;
function normalizeAudioKey(url){
 try{return new URL(url,location.href).href;}catch{return String(url||'');}
}
window.tjRevokeMemAudioBlobs=function(){
 if(memAudioAbort){try{memAudioAbort.abort();}catch{}memAudioAbort=null;}
 memAudioPromises.clear();
 for(const blobUrl of memAudioBlobs.values()){
  try{URL.revokeObjectURL(blobUrl);}catch{}
 }
 memAudioBlobs.clear();
 warmedFor='';
};
window.tjGetPreloadedBlob=function(url){
 if(!url)return null;
 return memAudioBlobs.get(normalizeAudioKey(url))||null;
};
window.tjPreloadAudioBlob=function(url){
 if(!url)return Promise.resolve(null);
 const key=normalizeAudioKey(url);
 if(memAudioBlobs.has(key))return Promise.resolve(memAudioBlobs.get(key));
 if(memAudioPromises.has(key))return memAudioPromises.get(key);
 let sameOrigin=false;
 try{sameOrigin=new URL(key).origin===location.origin;}catch{}
 if(!sameOrigin)return Promise.resolve(null);
 if(!memAudioAbort&&typeof AbortController!=='undefined')memAudioAbort=new AbortController();
 const signal=memAudioAbort?memAudioAbort.signal:undefined;
 const p=fetch(key,{signal})
  .then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.blob();})
  .then(blob=>{
   if(signal&&signal.aborted)return null;
   const objUrl=URL.createObjectURL(blob);
   memAudioBlobs.set(key,objUrl);
   return objUrl;
  })
  .catch(()=>null)
  .finally(()=>{memAudioPromises.delete(key);});
 memAudioPromises.set(key,p);
 return p;
};
// 顺序很重要：先设 preload 再设 src，只触发一次加载。
// 之前先 src 再 load() 会让浏览器连续加载两次，第一次被中止后它会从中间位置续传，
// 换歌时容易拿到不带文件头的片段而报“格式不支持”。
function warmTracks(){
 const needResolve=typeof window.tjResolveCachedAudio==='function'&&typeof selectedSong!=='undefined'&&selectedSong&&typeof window.tjIsSongCached==='function'&&window.tjIsSongCached(selectedSong.id)&&!('serviceWorker'in navigator&&navigator.serviceWorker.controller);
 const loadEpoch=typeof songLoadVersion==='number'?songLoadVersion:0;
 let startedAny=false;
 audios.forEach(a=>{
  const pending=a.dataset.pendingSrc;
  if(!pending)return;
  delete a.dataset.pendingSrc;
  a.preload='auto';
  startedAny=true;
  if(needResolve){
   window.tjResolveCachedAudio(pending).then(blobUrl=>{
    if(typeof songLoadVersion==='number'&&songLoadVersion!==loadEpoch)return;
    if(!a.getAttribute('src'))a.src=blobUrl||pending;
   }).catch(()=>{
    if(typeof songLoadVersion==='number'&&songLoadVersion!==loadEpoch)return;
    if(!a.getAttribute('src'))a.src=pending;
   });
   return;
  }
  const existingBlob=window.tjGetPreloadedBlob(pending);
  if(existingBlob){
   a.src=existingBlob;
   return;
  }
  let sameOrigin=false;
  try{sameOrigin=new URL(pending,location.href).origin===location.origin;}catch{}
  if(sameOrigin){
   window.tjPreloadAudioBlob(pending).then(blobUrl=>{
    if(typeof songLoadVersion==='number'&&songLoadVersion!==loadEpoch)return;
    if(!a.getAttribute('src'))a.src=blobUrl||pending;
   }).catch(()=>{
    if(typeof songLoadVersion==='number'&&songLoadVersion!==loadEpoch)return;
    if(!a.getAttribute('src'))a.src=pending;
   });
  }else{
   a.src=pending;
  }
 });
 const key=audios.map(a=>a.currentSrc||a.getAttribute('src')||'').join('|');
 if(startedAny){bufferProgress.start();return;}
 if(!key||warmedFor===key)return;
 warmedFor=key;
 audios.forEach(a=>{if(!(a.currentSrc||a.getAttribute('src')))return;if(a.preload!=='auto'){a.preload='auto';a.load()}});
 bufferProgress.start();
}
// CDN（jsDelivr）在个别网络下会被拦；这首曲子的地址一旦取不到，
// 就把这一轨换回本站 GitHub Pages 地址再加载一次，不让整首歌卡死。
function switchToOrigin(a){
 const origin=a.dataset.originSrc;
 if(!origin)return false;
 const current=a.currentSrc||a.getAttribute('src')||'';
 if(current===origin)return false;
 delete a.dataset.originSrc;
 a.preload='auto';a.src=origin;
 status('备用线路加载中…');
 bufferProgress.start();
 return true;
}
// 点播放时先等两条音轨拿到元数据：慢网下不再 10 秒就判“播放失败”，
// 进度条会显示缓冲百分比，就绪后自动开声。
function waitBothTracks(ms){
 return new Promise(resolve=>{
  let finished=false;
  const cleanup=()=>{clearTimeout(timer);audios.forEach(a=>{a.removeEventListener('loadedmetadata',done);a.removeEventListener('error',done)})};
  const done=()=>{if(finished)return;if(syncTracksDuration()){finished=true;cleanup();resolve(true)}};
  const timer=setTimeout(()=>{if(finished)return;finished=true;cleanup();resolve(false)},ms);
  audios.forEach(a=>{a.addEventListener('loadedmetadata',done);a.addEventListener('error',done)});
  done();
 });
}
$('play').onclick=async()=>{
 if(loadingPlay)return;
 if(seekController.busy){seekController.cancel();pause();return}
 if(playing){pause();return}
 // 同一次用户点击手势内同步加载并解锁 AudioContext 与伴奏/人声双轨
 warmTracks();
 unlockTracksInGesture();
 loadingPlay=true;
 setPlayState('loading');
 status('正在加载双轨音频…');
 if(!duration&&!await waitBothTracks(25000)){pause();status('音轨还没有就绪，请保持网络后重试，或先点“离线缓存”。');return}
 try{
  init();
  if(ctx.state!=='running')await ctx.resume();
  audios.forEach(a=>{a.muted=false;});
  seekResume=true;
  await seek(audios[0].currentTime>=duration-.05?0:audios[0].currentTime);
  loadingPlay=false;
  status(ctx.state==='running'?'正在播放 · 点击简谱任意音符可跳转':'音频已加载，再点一次“播放”即可出声');
 }catch(e){
  if(audios.some(a=>a.dataset.originSrc)){
   audios.forEach(switchToOrigin);
   await waitBothTracks(20000);
   try{
    audios.forEach(a=>{a.muted=false;});
    await seek(audios[0].currentTime>=duration-.05?0:audios[0].currentTime);
    loadingPlay=false;
    status('已切换备用线路，正在播放');
    return;
   }catch(err){pause();status('无法播放：'+err.message);return}
  }
  pause();status('无法播放：'+e.message);
 }
};
async function seek(t){
 const epoch=++seekEpoch;
 t=Math.max(0,Math.min(duration,t));const resume=playing||seekResume;seekResume=resume;playing=false;audios.forEach(a=>{a.pause();a.muted=false;});lastNote=-1;
 try{const done=await seekController.seek(t,resume);if(done&&epoch===seekEpoch){playing=resume;seekResume=false;loadingPlay=false;if(playing){seekController.startDriftMonitor(1000);startRenderLoop();}else seekController.stopDriftMonitor();setPlayState(playing?'playing':'idle');render();}}catch(error){if(epoch===seekEpoch){pause();status(error.message)}}
}
function beginScrub(){if(dragging)return;dragging=true;dragResume=playing||seekResume;seekController.cancel();pause();previewTime=audios[0].currentTime;startRenderLoop();}
function previewScrub(t){previewTime=Math.max(0,Math.min(duration,t));renderFollow(previewTime);$('time').textContent=`${clock(previewTime)} / ${clock(duration)}`;}
function endScrub(){if(!dragging)return;const t=previewTime;dragging=false;previewTime=null;seekResume=dragResume;seek(t);}
$('seek').onpointerdown=beginScrub;
$('seek').oninput=()=>{if(!dragging)beginScrub();previewScrub(Number($('seek').value))};
$('seek').onchange=endScrub;$('seek').onpointerup=endScrub;$('seek').onpointercancel=endScrub;$('seek').onkeyup=endScrub;
$('speed').onchange=()=>{const rate=Number($('speed').value);seekController.setPlaybackRate(rate,playing).catch(()=>{})};
// A stalled stem must never leave the other stem playing alone.
let stallTimer=null;
function watchStall(){clearTimeout(stallTimer);stallTimer=setTimeout(()=>{if(!playing||seekController.busy)return;if(seekController.activeTracks().some(a=>a.readyState<3)){pause();status('网络较慢，双轨已暂停缓冲；就绪后点“播放”继续。')}},3000)}
audios.forEach(a=>{a.addEventListener('waiting',()=>{if(playing&&!seekController.busy)watchStall()});a.addEventListener('playing',()=>clearTimeout(stallTimer));a.addEventListener('canplay',()=>clearTimeout(stallTimer))});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){pause();status('页面进入后台，已暂停双轨。')}});
function validate(data){if(data.version!==1||!Array.isArray(data.notes)||!data.notes.length)throw Error('需要 version:1 和非空 notes 数组');let prev=-1;for(const n of data.notes){if(![n.start,n.end,n.midi,n.x,n.y,n.w,n.h].every(Number.isFinite)||!Number.isInteger(n.page)||n.page<1||n.start<prev||n.end<=n.start||n.start<0||n.midi<0||n.midi>127||n.x<0||n.y<0||n.w<=0||n.h<=0||n.x+n.w>1||n.y+n.h>1)throw Error('标注时间、音高或页面坐标无效');prev=n.start}return data.notes}
$('mapFile').onchange=async()=>{try{const f=$('mapFile').files[0];if(!f)return;const parsed=validate(JSON.parse(await f.text()));events=parsed;document.querySelectorAll('.notes').forEach(e=>e.replaceChildren());events.forEach((n,i)=>{const b=document.createElement('button');b.className='note';b.style.cssText=`left:${n.x*100}%;top:${n.y*100}%;width:${n.w*100}%;height:${n.h*100}%`;b.setAttribute('aria-label',`跳转到 ${clock(n.start)}，音高 ${n.midi}`);b.onclick=()=>{if(!duration){status('请先加载双轨音频');return}seek(n.start)};b.dataset.index=i;document.querySelector(`[data-page="${n.page}"] .notes`).append(b)});$('mapStatus').textContent=`已载入 ${events.length} 个音符标注`;lastNote=-1;}catch(e){status('标注未加载：'+e.message)}};
function draw(){}
function render(){if(manualEditorOpen){manualEditorRender(audios[0].currentTime||0);return}if(dragging){renderFollow(previewTime||0);return}const t=audios[0].currentTime||0;if(playing&&duration>0&&t>=duration){pause();return}if(typeof window.tjCheckABLoop==='function')window.tjCheckABLoop(t);renderFollow(t);const clockText=`${clock(t)} / ${clock(duration)}`;if(clockText!==lastClockText){$('time').textContent=lastClockText=clockText;}if(!playing||Math.abs(t-lastSeekPainted)>=0.05){$('seek').value=t;lastSeekPainted=t;}if(!events.length)return;let idx=events.findIndex(n=>t>=n.start&&t<n.end);const manual=ManualPath.positionAt(activeManual,t);if(manual){idx=events.findIndex(n=>!n.holding&&n.page===manual.page&&manual.x>=n.x&&manual.x<=n.x+n.w&&Math.abs((n.followY??n.y)-manual.y)<manual.h);}if(idx!==lastNote){for(const index of [lastNote,lastNote+1])if(index>=0)document.querySelector(`.note[data-index="${index}"]`)?.classList.remove('active','next');if(idx>=0){document.querySelector(`.note[data-index="${idx}"]`)?.classList.add('active');document.querySelector(`.note[data-index="${idx+1}"]`)?.classList.add('next');}lastNote=idx}}
let mainRafId=0;
function startRenderLoop(){if(!mainRafId)mainRafId=requestAnimationFrame(animationFrame);}
function animationFrame(){mainRafId=0;if(playing||dragging){render();if(playing||dragging)mainRafId=requestAnimationFrame(animationFrame);}}
// Built-in stems share the untouched MV timeline. No automatic playback.
// The library selects the initial song; do not download the built-in tracks first.
$('reference').addEventListener('play',pause);
const oldPlay=$('play').onclick;
$('play').onclick=async()=>{$('reference').pause();await oldPlay()};
// 排查“有进度没声音”这类只在真机复现的问题用：?debug=1 时暴露音频上下文，
// 可用一个 AnalyserNode 直接测实际输出采样是否为 0。正常访问不留任何全局变量。
if(/[?&]debug=1/.test(location.search))window.__tjAudio={audios,getCtx:()=>ctx,getGains:()=>gains};

// ---------- 桌面端左侧边栏拖拽调宽（200px ~ 480px）+ 简谱区 Ctrl 缩放（50% ~ 300%）与 Shift 平移 ----------
(function(){
 const resizer=$('sidebarResizer');
 if(resizer){
  const savedW=Number(localStorage.getItem('tj_sidebar_w'));
  if(Number.isFinite(savedW)&&savedW>=200&&savedW<=480){
   document.documentElement.style.setProperty('--sidebar-w',savedW+'px');
  }
  let draggingSidebar=false;
  resizer.addEventListener('pointerdown',e=>{
   if(e.button!==0)return;
   e.preventDefault();
   draggingSidebar=true;
   document.body.classList.add('is-resizing-sidebar');
   resizer.classList.add('is-dragging');
   resizer.setPointerCapture(e.pointerId);
  });
  resizer.addEventListener('pointermove',e=>{
   if(!draggingSidebar)return;
   const maxW=Math.min(480,Math.max(200,window.innerWidth-320));
   const w=Math.max(200,Math.min(maxW,Math.round(e.clientX)));
   document.documentElement.style.setProperty('--sidebar-w',w+'px');
   try{localStorage.setItem('tj_sidebar_w',String(w));}catch{}
  });
  const endResize=()=>{
   if(!draggingSidebar)return;
   draggingSidebar=false;
   document.body.classList.remove('is-resizing-sidebar');
   resizer.classList.remove('is-dragging');
  };
  resizer.addEventListener('pointerup',endResize);
  resizer.addEventListener('pointercancel',endResize);
 }

 const scoresEl=$('scores');
 if(!scoresEl)return;
 let scoreZoom=1;
 let scoreBaseW=0;

 function hasOpenDialog(){
  return !!document.querySelector('dialog[open]');
 }

 function applyMainScoreZoom(newZoom,pivotClientX,pivotClientY){
  if(window.innerWidth<=768)return;
  const oldZoom=scoreZoom;
  scoreZoom=Math.max(0.5,Math.min(3.0,Math.round(newZoom*20)/20));
  const avail=Math.max(260,scoresEl.clientWidth-48);
  if(!scoreBaseW||oldZoom===1||scoreZoom===1)scoreBaseW=Math.min(920,avail);
  const targetW=Math.round(scoreBaseW*scoreZoom);

  const pages=Array.from(scoresEl.querySelectorAll(':scope > .page, :scope > .grid-score-stage'));
  if(!pages.length)return;

  let anchorPage=null,relX=0.5,relY=0.5;
  if(Number.isFinite(pivotClientX)&&Number.isFinite(pivotClientY)){
   anchorPage=pages.find(p=>{const r=p.getBoundingClientRect();return pivotClientY>=r.top&&pivotClientY<=r.bottom;})||pages[0];
   const rBefore=anchorPage.getBoundingClientRect();
   if(rBefore.width>0&&rBefore.height>0){
    relX=(pivotClientX-rBefore.left)/rBefore.width;
    relY=(pivotClientY-rBefore.top)/rBefore.height;
   }
  }

  const marginVal=targetW>avail?'0':'0 auto';
  for(const p of pages){
   p.style.width=targetW+'px';
   p.style.maxWidth='none';
   p.style.margin=marginVal;
  }

  if(anchorPage&&Number.isFinite(pivotClientX)&&Number.isFinite(pivotClientY)){
   const rAfter=anchorPage.getBoundingClientRect();
   scoresEl.scrollLeft+=(rAfter.left+relX*rAfter.width)-pivotClientX;
   scoresEl.scrollTop+=(rAfter.top+relY*rAfter.height)-pivotClientY;
  }
  if(activeGrid){lastGridKey='';renderFollow(dragging?(previewTime||0):(audios[0]?.currentTime||0));}
  window.dispatchEvent(new CustomEvent('tj-score-zoom-change',{detail:{zoom:scoreZoom}}));
 }

 window.tjMainScoreZoom={
  get:()=>scoreZoom,
  set:(z,px,py)=>applyMainScoreZoom(z,px,py),
  reset:()=>{scoreBaseW=Math.min(920,Math.max(260,scoresEl.clientWidth-48));applyMainScoreZoom(1);}
 };

 scoresEl.addEventListener('wheel',e=>{
  if(window.innerWidth<=768||hasOpenDialog())return;
  if(e.ctrlKey){
   e.preventDefault();
   const delta=e.deltaY<0?0.15:-0.15;
   applyMainScoreZoom(scoreZoom+delta,e.clientX,e.clientY);
   return;
  }
  if(e.shiftKey){
   e.preventDefault();
   const step=Math.abs(e.deltaY)>=Math.abs(e.deltaX)?e.deltaY:e.deltaX;
   scoresEl.scrollLeft+=step;
  }
 },{passive:false});

 // 拦截主页面 Ctrl+加/减/0 缩放，改为仅缩放简谱容器，避免整页放大遮挡
 document.addEventListener('keydown',e=>{
  if(window.innerWidth<=768||hasOpenDialog())return;
  if(e.key==='Shift')scoresEl.classList.add('shift-pan-ready');
  if((e.ctrlKey||e.metaKey)&&(e.key==='='||e.key==='+'||e.key==='-'||e.key==='_'||e.key==='0')){
   e.preventDefault();
   if(e.key==='0'){
    scoreBaseW=Math.min(920,Math.max(260,scoresEl.clientWidth-48));
    applyMainScoreZoom(1);
   }else{
    applyMainScoreZoom(scoreZoom+(e.key==='-'||e.key==='_'?-0.15:0.15));
   }
  }
 });
 document.addEventListener('keyup',e=>{
  if(e.key==='Shift')scoresEl.classList.remove('shift-pan-ready');
 });

 // Shift + 鼠标左键拖拽平移简谱
 let pan=null,suppressClick=false;
 scoresEl.addEventListener('pointerdown',e=>{
  if(window.innerWidth<=768||hasOpenDialog()||e.button!==0||!e.shiftKey)return;
  e.preventDefault();
  e.stopPropagation();
  pan={id:e.pointerId,x:e.clientX,y:e.clientY,l:scoresEl.scrollLeft,t:scoresEl.scrollTop,moved:false};
  scoresEl.classList.add('is-panning');
  scoresEl.setPointerCapture(e.pointerId);
 },{capture:true});
 scoresEl.addEventListener('pointermove',e=>{
  if(!pan||e.pointerId!==pan.id)return;
  const dx=e.clientX-pan.x,dy=e.clientY-pan.y;
  if(Math.abs(dx)>2||Math.abs(dy)>2)pan.moved=true;
  scoresEl.scrollLeft=pan.l-dx;
  scoresEl.scrollTop=pan.t-dy;
 });
 const endPan=e=>{
  if(!pan||(e&&e.pointerId!==pan.id))return;
  if(pan.moved)suppressClick=true;
  pan=null;
  scoresEl.classList.remove('is-panning');
  setTimeout(()=>{suppressClick=false;},60);
 };
 scoresEl.addEventListener('pointerup',endPan);
 scoresEl.addEventListener('pointercancel',endPan);
 scoresEl.addEventListener('click',e=>{
  if(suppressClick){e.preventDefault();e.stopPropagation();suppressClick=false;}
 },{capture:true});

 // 侧边栏拖拽或窗口尺寸变化时保持 100% 视图自适应，切歌载入新谱页时同步应用缩放
 if(typeof ResizeObserver!=='undefined'){
  new ResizeObserver(()=>{
   if(window.innerWidth<=768)return;
   if(scoreZoom===1)scoreBaseW=Math.min(920,Math.max(260,scoresEl.clientWidth-48));
   applyMainScoreZoom(scoreZoom);
  }).observe(scoresEl);
 }
 if(typeof MutationObserver!=='undefined'){
  new MutationObserver(()=>{
   if(window.innerWidth<=768)return;
   requestAnimationFrame(()=>applyMainScoreZoom(scoreZoom));
  }).observe(scoresEl,{childList:true});
 }
 requestAnimationFrame(()=>applyMainScoreZoom(1));
})();

// ---------- 统一三边收起（左曲目栏、顶工具栏、底播放栏）+ 底部悬浮胶囊 + 音量折叠与坐标自适应 ----------
(function(){
 const menuBtn=$('mobileMenuBtn');
 const closeBtn=$('mobileDrawerClose');
 const backdrop=$('sidebarBackdrop');
 const sidebar=document.querySelector('aside.sidebar');
 const mixerBtn=$('mobileMixerBtn');
 const mixerSliders=$('mixerSliders');
 const sidebarCollapseBtn=$('sidebarCollapseBtn');
 const sidebarExpandBtn=$('sidebarExpandBtn');
 const headerCollapseBtn=$('headerCollapseBtn');
 const headerExpandOrb=$('headerExpandOrb');
 const songHeader=document.querySelector('header.song-header');
 const playerMiniCapsule=$('playerMiniCapsule');
 const miniPlayBtn=$('miniPlayBtn');
 const playerExpandBtn=$('playerExpandBtn');

 // 每次打开/刷新默认全部收起，不从 localStorage 恢复；本次会话中手动展开后保持不变
 let sidebarCollapsed=true;
 let headerCollapsed=true;
 let playerCollapsed=true;

 function setMixerOpen(open){
  if(!mixerSliders||!mixerBtn)return;
  const show=!!open&&window.innerWidth<=768;
  mixerSliders.classList.toggle('is-open',show);
  mixerBtn.setAttribute('aria-expanded',String(show));
 }
 mixerBtn?.addEventListener('click',e=>{
  e.stopPropagation();
  setMixerOpen(!mixerSliders?.classList.contains('is-open'));
 });
 document.addEventListener('click',e=>{
  if(mixerSliders?.classList.contains('is-open')&&!mixerSliders.contains(e.target)&&e.target!==mixerBtn){
   setMixerOpen(false);
  }
 });
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){setMixerOpen(false);}
 });

 // 屏幕尺寸变化或横竖屏切换时，重置谱页尺寸并重算扫色光标/小节点亮/标记坐标（不改变三边展开状态）
 let layoutTimer=null;
 function refreshScoreLayout(){
  const isMobile=window.innerWidth<=768;
  document.body.classList.toggle('mobile-drawer-open',!sidebarCollapsed&&isMobile);
  if(backdrop)backdrop.hidden=sidebarCollapsed||!isMobile;
  if(!isMobile){
   setMixerOpen(false);
  }else{
   $('scores')?.querySelectorAll(':scope > .page').forEach(p=>{
    p.style.width='';
    p.style.maxWidth='';
    p.style.margin='';
   });
  }
  paintedRow='';
  sweepKey='';
  lastFollowLine='';
  lastGridRow=-1;
  lastGridKey='';
  renderFollow(dragging?(previewTime||0):(audios[0].currentTime||0));
  window.dispatchEvent(new CustomEvent('tj-layout-change'));
 }
 function scheduleLayoutRefresh(){
  requestAnimationFrame(refreshScoreLayout);
  clearTimeout(layoutTimer);
  layoutTimer=setTimeout(refreshScoreLayout,180);
 }
 window.addEventListener('resize',scheduleLayoutRefresh,{passive:true});
 window.addEventListener('orientationchange',scheduleLayoutRefresh,{passive:true});
 if(window.visualViewport){
  window.visualViewport.addEventListener('resize',scheduleLayoutRefresh,{passive:true});
 }
 syncVocalToggleUI();

 let panelRelayoutTimer=null;
 function scheduleRelayoutAfterTransition(el,propName){
  clearTimeout(panelRelayoutTimer);
  let done=false;
  const finish=()=>{
   if(done)return;
   done=true;
   clearTimeout(panelRelayoutTimer);
   el?.removeEventListener('transitionend',onEnd);
   refreshScoreLayout();
  };
  const onEnd=e=>{
   if(e.target===el&&(!propName||e.propertyName===propName))finish();
  };
  el?.addEventListener('transitionend',onEnd);
  panelRelayoutTimer=setTimeout(finish,240);
 }

 function setSidebarCollapsed(collapsed){
  sidebarCollapsed=!!collapsed;
  const isMobile=window.innerWidth<=768;
  document.body.classList.toggle('sidebar-collapsed',sidebarCollapsed);
  document.body.classList.toggle('desktop-sidebar-collapsed',sidebarCollapsed);
  document.body.classList.toggle('mobile-drawer-open',!sidebarCollapsed&&isMobile);
  if(backdrop)backdrop.hidden=sidebarCollapsed||!isMobile;
  if(sidebarCollapseBtn)sidebarCollapseBtn.setAttribute('aria-expanded',String(!sidebarCollapsed));
  if(menuBtn)menuBtn.setAttribute('aria-expanded',String(!sidebarCollapsed));
  if(sidebarExpandBtn){
   sidebarExpandBtn.hidden=!sidebarCollapsed;
   sidebarExpandBtn.setAttribute('aria-expanded',String(!sidebarCollapsed));
  }
 }

 function setHeaderCollapsed(collapsed){
  headerCollapsed=!!collapsed;
  document.body.classList.toggle('header-collapsed',headerCollapsed);
  document.body.classList.toggle('desktop-header-collapsed',headerCollapsed);
  if(headerCollapseBtn)headerCollapseBtn.setAttribute('aria-expanded',String(!headerCollapsed));
  if(headerExpandOrb){
   headerExpandOrb.hidden=!headerCollapsed;
   headerExpandOrb.setAttribute('aria-expanded',String(!headerCollapsed));
  }
  scheduleRelayoutAfterTransition(songHeader,'max-height');
 }

 function setPlayerCollapsed(collapsed){
  playerCollapsed=!!collapsed;
  document.body.classList.toggle('player-collapsed',playerCollapsed);
  if(playerCollapsed)setMixerOpen(false);
  document.querySelectorAll('[data-player-collapse]').forEach(btn=>{
   btn.setAttribute('aria-expanded',String(!playerCollapsed));
  });
  if(playerExpandBtn)playerExpandBtn.setAttribute('aria-expanded',String(!playerCollapsed));
  if(playerMiniCapsule)playerMiniCapsule.hidden=!playerCollapsed;
  syncMiniPlayerState();
  scheduleLayoutRefresh();
 }

 // 底部悬浮胶囊播放状态同步（兼容单声部与合唱多声部）
 function getActivePlayButton(){
  if(document.body.classList.contains('is-chorus-mode')){
   return document.querySelector('.chorus-player-bar [data-ch-play]');
  }
  return $('play');
 }

 function syncMiniPlayerState(){
  if(!miniPlayBtn)return;
  const btn=getActivePlayButton();
  const text=(btn?.textContent||'').trim();
  const isPlaying=/暂停/.test(text);
  const isLoading=/加载/.test(text)||!!btn?.classList.contains('is-loading');
  miniPlayBtn.textContent=isLoading?'…':(isPlaying?'⏸':'▶');
  miniPlayBtn.classList.toggle('is-playing',isPlaying);
  miniPlayBtn.classList.toggle('is-loading',isLoading);
  miniPlayBtn.setAttribute('aria-label',isLoading?'加载中':(isPlaying?'暂停':'播放'));
  miniPlayBtn.title=isLoading?'音频加载中…':(isPlaying?'暂停':'播放');
 }
 window.tjSyncMiniPlayer=syncMiniPlayerState;

 miniPlayBtn?.addEventListener('click',()=>{
  const btn=getActivePlayButton();
  if(!btn)return;
  if(btn.disabled){
   if(!document.body.classList.contains('is-chorus-mode')&&audios.some(a=>a.dataset.pendingSrc)){
    warmTracks();
    status('正在缓冲音频，就绪后即可播放…');
   }
   return;
  }
  btn.click();
 });

 // 监听单声部与合唱播放按钮文本/状态变化，保证悬浮胶囊实时同步
 const playObserver=typeof MutationObserver!=='undefined'?new MutationObserver(()=>syncMiniPlayerState()):null;
 function observePlayButton(el){
  if(!playObserver||!el||el.dataset.tjMiniObserved)return;
  el.dataset.tjMiniObserved='1';
  playObserver.observe(el,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['disabled','class']});
 }
 observePlayButton($('play'));
 if(typeof MutationObserver!=='undefined'){
  new MutationObserver(()=>{
   observePlayButton(document.querySelector('.chorus-player-bar [data-ch-play]'));
   syncMiniPlayerState();
  }).observe(document.body,{attributes:true,attributeFilter:['class']});
  const rightCol=document.querySelector('.app-right-col');
  if(rightCol){
   new MutationObserver(()=>{
    observePlayButton(document.querySelector('.chorus-player-bar [data-ch-play]'));
    document.querySelectorAll('[data-player-collapse]').forEach(btn=>{
     btn.setAttribute('aria-expanded',String(!playerCollapsed));
    });
    syncMiniPlayerState();
   }).observe(rightCol,{childList:true});
  }
 }

 // 事件绑定：所有三边仅由用户主动点击收起/展开按钮改变状态
 sidebarCollapseBtn?.addEventListener('click',()=>setSidebarCollapsed(true));
 closeBtn?.addEventListener('click',()=>setSidebarCollapsed(true));
 backdrop?.addEventListener('click',()=>setSidebarCollapsed(true));
 sidebarExpandBtn?.addEventListener('click',()=>setSidebarCollapsed(false));
 menuBtn?.addEventListener('click',()=>setSidebarCollapsed(!sidebarCollapsed));

 headerCollapseBtn?.addEventListener('click',()=>setHeaderCollapsed(true));
 headerExpandOrb?.addEventListener('click',()=>setHeaderCollapsed(false));

 document.addEventListener('click',e=>{
  if(e.target.closest('[data-player-collapse]')){
   setPlayerCollapsed(true);
  }
 });
 playerExpandBtn?.addEventListener('click',()=>setPlayerCollapsed(false));

 window.tjPanels={
  isSidebarCollapsed:()=>sidebarCollapsed,
  setSidebarCollapsed,
  isHeaderCollapsed:()=>headerCollapsed,
  setHeaderCollapsed,
  isPlayerCollapsed:()=>playerCollapsed,
  setPlayerCollapsed
 };

 // 初始化为三边全部收起
 setSidebarCollapsed(true);
 setHeaderCollapsed(true);
 setPlayerCollapsed(true);
})();
