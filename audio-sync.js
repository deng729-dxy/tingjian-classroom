(function(scope){
function isTrackActive(a,index){
 if(!a)return false;
 if(a.dataset&&a.dataset.inactive==='1')return false;
 if(index>0&&typeof a.getAttribute==='function'&&!a.currentSrc&&!a.getAttribute('src'))return false;
 return true;
}
function clampTrackTime(a,t){
 const dur=a&&Number.isFinite(a.duration)&&a.duration>0?a.duration:null;
 let target=Number.isFinite(t)?t:0;
 if(target<0)target=0;
 if(dur!==null&&target>dur)target=dur;
 return target;
}
function applyTrackRate(track,rate){
 if(!track)return;
 try{track.preservesPitch=true;}catch{}
 try{track.mozPreservesPitch=true;}catch{}
 try{track.webkitPreservesPitch=true;}catch{}
 if(Math.abs((track.playbackRate||1)-rate)>1e-4){
  try{track.playbackRate=rate;}catch{}
 }
}
class DualTrackSeek {
 constructor(tracks,options){
  this.tracks=Array.isArray(tracks)?tracks:[];
  this.serial=0;
  this.busy=false;
  this.pending=[];
  this.vocalOffsetMs=0;
  this.baseRate=1;
  this.hardThresholdSec=(options&&Number.isFinite(options.hardThresholdSec))?options.hardThresholdSec:0.25;
  this.hardCooldownMs=(options&&Number.isFinite(options.hardCooldownMs))?options.hardCooldownMs:5000;
  this.isSlaveAudible=(options&&typeof options.isSlaveAudible==='function')?options.isSlaveAudible:null;
  this.lastHardFixAt=0;
  this.driftTimer=null;
 }
 setVocalOffsetMs(ms){
  const n=Number(ms);
  this.vocalOffsetMs=Number.isFinite(n)?Math.max(-500,Math.min(500,Math.round(n))):0;
  return this.vocalOffsetMs;
 }
 getVocalOffsetMs(){return this.vocalOffsetMs}
 getVocalOffsetSec(){return this.vocalOffsetMs/1000}
 activeTracks(){
  return this.tracks.filter((a,i)=>isTrackActive(a,i));
 }
 hasDualTracks(){
  return this.activeTracks().length>=2;
 }
 targetTimeFor(track,index,masterTime){
  const raw=index===0?masterTime:(masterTime+this.getVocalOffsetSec());
  return clampTrackTime(track,raw);
 }
 resetRates(){
  this.tracks.forEach(a=>applyTrackRate(a,this.baseRate));
 }
 startDriftMonitor(intervalMs){
  this.stopDriftMonitor();
  if(!this.hasDualTracks())return false;
  const ms=Number.isFinite(intervalMs)&&intervalMs>=250?intervalMs:1000;
  this.driftTimer=setInterval(()=>{
   if(!this.hasDualTracks()){this.stopDriftMonitor();return;}
   this.checkDrift();
  },ms);
  return true;
 }
 stopDriftMonitor(){
  if(this.driftTimer!==null){
   clearInterval(this.driftTimer);
   this.driftTimer=null;
  }
  this.resetRates();
 }
 cancel(){this.serial++;this.pending.splice(0).forEach(fn=>fn());this.busy=false;this.resetRates()}
 async seek(time,resume){
  this.cancel();
  const serial=this.serial;
  this.busy=true;
  const active=this.activeTracks();
  this.tracks.forEach(a=>{if(a&&typeof a.pause==='function')a.pause()});
  if(!active.length){this.busy=false;return false}
  try{
   await Promise.all(active.map((a,i)=>new Promise((resolve,reject)=>{
    const target=this.targetTimeFor(a,i,time);
    let timer;
    const finish=error=>{
     clearTimeout(timer);
     a.removeEventListener('seeked',check);
     a.removeEventListener('canplay',check);
     a.removeEventListener('canplaythrough',check);
     a.removeEventListener('error',failed);
     this.pending=this.pending.filter(f=>f!==cancel);
     error?reject(error):resolve();
    };
    const isNearEnd=Number.isFinite(a.duration)&&a.duration>0&&target>=a.duration-0.05;
    const minReady=isNearEnd?2:3;
    const check=()=>{
     if(!a.seeking&&a.readyState>=minReady&&Math.abs(a.currentTime-target)<.15)finish();
    };
    const failed=()=>finish(Error('音轨定位失败'));
    const cancel=()=>finish();
    this.pending.push(cancel);
    a.addEventListener('seeked',check);
    a.addEventListener('canplay',check);
    a.addEventListener('canplaythrough',check);
    a.addEventListener('error',failed);
    timer=setTimeout(()=>finish(Error('音轨仍在缓冲，请稍后播放')),60000);
    // Reassigning the position even at 0 can restart the browser's range request.
    if(a.seeking||Math.abs(a.currentTime-target)>.001)a.currentTime=target;
    check();
   })));
   if(serial!==this.serial)return false;
   this.resetRates();
   this.lastHardFixAt=Date.now();
   if(resume){
    await Promise.all(active.map(a=>a.play()));
   }
   return serial===this.serial;
  }finally{if(serial===this.serial)this.busy=false}
 }
 checkDrift(now){
  if(this.busy)return false;
  const active=this.activeTracks();
  if(active.length<2)return false;
  const master=active[0],slave=active[1];
  if(!master||!slave||master.paused||slave.paused||master.seeking||slave.seeking)return false;
  if(slave.readyState<2)return false;
  const slaveAudible=this.isSlaveAudible
   ?Boolean(this.isSlaveAudible(slave,master))
   :(!slave.muted&&(slave.volume===undefined||slave.volume>0.001));
  if(!slaveAudible)return false;
  const expected=this.targetTimeFor(slave,1,master.currentTime||0);
  const absDrift=Math.abs((slave.currentTime||0)-expected);
  // Never oscillate playbackRate during continuous playback (causes WSOLA pitch-preserving crackle).
  // Only intervene with a single alignment when drift exceeds extreme threshold (>250ms) and cooldown (>=5000ms) has elapsed.
  if(absDrift<=this.hardThresholdSec)return false;
  const ts=typeof now==='number'?now:Date.now();
  if(ts-this.lastHardFixAt<this.hardCooldownMs)return false;
  this.lastHardFixAt=ts;
  applyTrackRate(slave,this.baseRate);
  try{slave.currentTime=expected;}catch{}
  return 'hard';
 }
 snapSlaveNow(){
  const active=this.activeTracks();
  if(active.length<2)return false;
  const master=active[0],slave=active[1];
  if(!master||!slave||slave.readyState<1)return false;
  const expected=this.targetTimeFor(slave,1,master.currentTime||0);
  this.lastHardFixAt=Date.now();
  applyTrackRate(slave,this.baseRate);
  try{
   if(Math.abs((slave.currentTime||0)-expected)>.001)slave.currentTime=expected;
   return true;
  }catch{return false}
 }
 async setPlaybackRate(rate,resume){
  const r=Number.isFinite(Number(rate))&&Number(rate)>0?Number(rate):1;
  this.baseRate=r;
  this.resetRates();
  const active=this.activeTracks();
  if(active.length<2)return true;
  const master=active[0];
  if(resume&&!this.busy&&master&&Number.isFinite(master.currentTime)){
   return this.seek(master.currentTime,true);
  }
  this.snapSlaveNow();
  return true;
 }
}
// Buffered time coverage is distinct from readiness at the playback position.
function bufferSnapshot(audio,expected){
 const pending=!!(expected&&audio.currentSrc&&audio.currentSrc!==expected);
 const duration=audio.duration,known=!pending&&Number.isFinite(duration)&&duration>0,ranges=[];
 if(known)for(let i=0;i<audio.buffered.length;i++){
  const start=Math.max(0,audio.buffered.start(i)),end=Math.min(duration,audio.buffered.end(i));
  if(end>start)ranges.push([start,end]);
 }
 ranges.sort((a,b)=>a[0]-b[0]);const merged=[];
 for(const range of ranges){const last=merged[merged.length-1];if(last&&range[0]<=last[1])last[1]=Math.max(last[1],range[1]);else merged.push(range.slice())}
 const seconds=merged.reduce((sum,r)=>sum+r[1]-r[0],0);
 const percent=known?(seconds>=duration-.02?100:Math.min(99,Math.floor(seconds/duration*100))):null;
 return {percent,seconds,error:!pending&&!!audio.error,ready:!pending&&!audio.error&&!audio.seeking&&audio.readyState>=3};
}
class AudioBufferProgress{
 constructor(tracks,root){
  this.tracks=tracks;this.root=root;this.active=false;this.expected=[];this.waiting=new Set();
  this.rows=[...root.querySelectorAll('[data-buffer-track]')];this.message=root.querySelector('[data-buffer-message]');
  tracks.forEach((a,i)=>['loadstart','progress','durationchange','loadedmetadata','loadeddata','canplay','canplaythrough','waiting','stalled','seeking','seeked','error','emptied','playing'].forEach(type=>a.addEventListener(type,()=>{
   if(type==='waiting'||type==='stalled')this.waiting.add(i);
   if(['canplay','canplaythrough','playing','loadstart','emptied'].includes(type))this.waiting.delete(i);
   this.refresh();
  })));
 }
 reset(){this.active=false;this.waiting.clear();this.root.hidden=true;this.expected=[]}
 start(){this.expected=this.tracks.map(a=>a.src);this.waiting.clear();this.active=true;this.refresh()}
 refresh(){
  if(!this.active)return;this.root.hidden=false;
  const states=this.tracks.map((a,i)=>bufferSnapshot(a,this.expected[i]));
  states.forEach((s,i)=>{const row=this.rows[i],bar=row.querySelector('progress'),label=row.querySelector('output');
   if(s.percent===null)bar.removeAttribute('value');else bar.value=s.percent;
   label.textContent=s.error?'读取失败':s.percent===null?'正在连接':s.percent+'%';
  });
  const ready=states.every((s,i)=>s.ready&&!this.waiting.has(i));
  this.message.textContent=states.some(s=>s.error)?'音频读取失败，请重选曲目或检查网络':this.tracks.some(a=>a.seeking)?'正在定位，等待两条音轨就绪':ready?'当前位置已就绪，可以播放 · 可边缓冲边播放':'音轨正在缓冲，请稍候 · 按已缓冲时长显示';
 }
}
scope.DualTrackSeek=DualTrackSeek;scope.AudioBufferProgress=AudioBufferProgress;
if(typeof module!=='undefined')module.exports={DualTrackSeek,bufferSnapshot,AudioBufferProgress};
})(typeof window!=='undefined'?window:globalThis);
