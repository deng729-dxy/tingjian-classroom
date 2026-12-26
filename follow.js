// Positions are derived only from timed score annotations, never total song duration.
(function(scope){
function sameRowNote(a,b){
 if(!a||!b||a.holding||b.holding||a.page!==b.page)return false;
 const ay=a.followY??a.y,ah=a.followH??a.h,by=b.followY??b.y,bh=b.followH??b.h;
 return Math.abs(by-ay)<Math.max(ah,bh)*.7;
}
function positionAt(notes,time){
 if(!Array.isArray(notes)||!notes.length)return null;
 let i=-1;
 for(let k=0;k<notes.length;k++){
  if(time>=notes[k].start&&time<notes[k].end){i=k;break;}
 }
 if(i>=0){
  const a=notes[i],b=notes[i+1];
  const span=Math.max(1e-4,a.end-a.start);
  const progress=Math.max(0,Math.min(1,(time-a.start)/span));
  const y=a.followY??a.y,h=a.followH??a.h;
  if(a.holding){
   return {page:a.page,x:a.x,y,h,index:i,holding:true};
  }
  const contiguous=sameRowNote(a,b)&&b.x>a.x&&Math.abs(b.start-a.end)<.06;
  // Sweep smoothly across the printed glyph width (a.x -> a.x + a.w),
  // and bridge cleanly toward the next note's left edge when contiguous on the same line.
  const targetX=contiguous?Math.max(a.x+a.w,b.x):a.x+a.w;
  const x=a.sweep?a.x+a.w*progress:a.x+(targetX-a.x)*progress;
  return {page:a.page,x,y,h,index:i,holding:false};
 }
 // Bridge short breath/barline gaps on the same line so the sweep highlight does not flicker off.
 for(let k=0;k<notes.length-1;k++){
  const prev=notes[k],next=notes[k+1];
  if(time>=prev.end&&time<next.start){
   if(sameRowNote(prev,next)&&next.x>prev.x&&(next.start-prev.end)<=1.5){
    const y=prev.followY??prev.y,h=prev.followH??prev.h;
    return {page:prev.page,x:prev.x+prev.w,y,h,index:k,holding:false,between:true};
   }
   break;
  }
 }
 return null;
}
function sweepStart(notes,position){
 const {page,y,h,index,x}=position;
 const sameRow=note=>note.page===page&&!note.holding&&Math.abs((note.followY??note.y)-y)<Math.max(h,note.followH??note.h)*.7;
 if(index<0){
  // Manual paths supply the active row and time. Find its printed left edge.
  const candidates=notes.filter(sameRow);
  return candidates.length?Math.min(x,...candidates.map(note=>note.x)):x;
 }
 let first=index;
 while(first>0&&sameRow(notes[first-1])&&notes[first].x>=notes[first-1].x)first--;
 return Math.min(x,notes[first].x);
}
scope.scoreSweepStart=sweepStart;
scope.scorePositionAt=positionAt;
function beatPulseAt(grid,time){
 let lo=0,hi=grid.length-1,found=-1;
 while(lo<=hi){const mid=(lo+hi)>>1;if(grid[mid].time<=time){found=mid;lo=mid+1}else hi=mid-1;}
 while(found>=0&&grid[found].isBeat===false)found--;
 if(found<0)return 0;const delta=time-grid[found].time;
 return delta<.18?Math.pow(1-delta/.18,2):0;
}
scope.scoreBeatPulseAt=beatPulseAt;

// ---------- Anchor-driven Timeline Engine (piecewise linear interpolation) ----------
function normalizeTimeline(raw){
 if(!raw||!Array.isArray(raw.anchors))return null;
 const defaultH=Number.isFinite(raw.defaultLineHeight)&&raw.defaultLineHeight>0?raw.defaultLineHeight:0.046;
 const lineMap=new Map();
 if(Array.isArray(raw.lines)){
  for(const l of raw.lines){
   if(Number.isInteger(l.page)&&Number.isInteger(l.lineIndex)){
    lineMap.set(`${l.page}:${l.lineIndex}`,{
     page:l.page,
     lineIndex:l.lineIndex,
     y:Number.isFinite(l.y)?l.y:null,
     h:Number.isFinite(l.h)&&l.h>0?l.h:defaultH,
    });
   }
  }
 }
 const anchors=raw.anchors
  .filter(a=>a&&Number.isInteger(a.page)&&a.page>=1&&Number.isFinite(a.x)&&Number.isFinite(a.y))
  .map((a,idx)=>{
   const lineIndex=Number.isInteger(a.lineIndex)?a.lineIndex:0;
   const lm=lineMap.get(`${a.page}:${lineIndex}`);
   return {
    id:a.id||('a-'+String(idx+1).padStart(3,'0')),
    page:a.page,
    lineIndex,
    x:Math.max(0,Math.min(1,Number(a.x))),
    y:Math.max(0,Math.min(1,Number(a.y))),
    h:Number.isFinite(a.h)&&a.h>0?a.h:(lm?lm.h:defaultH),
    timestamp:Number.isFinite(a.timestamp)&&a.timestamp>=0?Number(a.timestamp):null,
    type:a.type==='sub'?'sub':'barline',
    hold:Boolean(a.hold),
   };
  });
 // Compute left-most sweep origin per (page, lineIndex)
 const lineOrigins=new Map();
 for(const a of anchors){
  const key=`${a.page}:${a.lineIndex}`;
  const prev=lineOrigins.get(key);
  if(prev===undefined||a.x<prev)lineOrigins.set(key,a.x);
 }
 // Keep timed anchors in playback order (strictly non-decreasing timestamp)
 const timed=anchors
  .filter(a=>a.timestamp!==null)
  .sort((a,b)=>a.timestamp-b.timestamp);
 return {
  version:raw.version||1,
  songId:raw.songId||'',
  title:raw.title||'',
  pages:Array.isArray(raw.pages)?raw.pages.slice():[],
  defaultLineHeight:defaultH,
  lines:Array.from(lineMap.values()),
  anchors,
  timed,
  lineOrigins,
 };
}

function sameTimelineLine(a,b){
 return Boolean(a&&b&&a.page===b.page&&a.lineIndex===b.lineIndex);
}

function timelinePositionAt(timeline,time){
 if(!timeline||!Array.isArray(timeline.timed)||!timeline.timed.length||!Number.isFinite(time))return null;
 const list=timeline.timed;
 const first=list[0],last=list[list.length-1];
 if(time<first.timestamp){
  const origin=timeline.lineOrigins?.get(`${first.page}:${first.lineIndex}`)??first.x;
  return {
   page:first.page,lineIndex:first.lineIndex,
   x:first.x,y:first.y,h:first.h,
   index:0,anchorId:first.id,
   sweepOrigin:origin,
   holding:true,beforeStart:true,source:'timeline',
  };
 }
 if(time>=last.timestamp){
  const origin=timeline.lineOrigins?.get(`${last.page}:${last.lineIndex}`)??last.x;
  return {
   page:last.page,lineIndex:last.lineIndex,
   x:last.x,y:last.y,h:last.h,
   index:list.length-1,anchorId:last.id,
   sweepOrigin:origin,
   holding:true,afterEnd:true,source:'timeline',
  };
 }
 // Binary search largest i where list[i].timestamp <= time
 let lo=0,hi=list.length-1;
 while(lo<hi){
  const mid=(lo+hi+1)>>1;
  if(list[mid].timestamp<=time)lo=mid;
  else hi=mid-1;
 }
 const a=list[lo],b=list[lo+1];
 const origin=timeline.lineOrigins?.get(`${a.page}:${a.lineIndex}`)??a.x;
 if(!b||a.hold){
  return {
   page:a.page,lineIndex:a.lineIndex,
   x:a.x,y:a.y,h:a.h,
   index:lo,anchorId:a.id,
   sweepOrigin:origin,
   holding:Boolean(a.hold),source:'timeline',
  };
 }
 const span=b.timestamp-a.timestamp;
 // Same page, same line, moving forward -> piecewise linear interpolation
 if(sameTimelineLine(a,b)&&b.x>=a.x&&span>1e-5){
  const u=Math.max(0,Math.min(1,(time-a.timestamp)/span));
  return {
   page:a.page,lineIndex:a.lineIndex,
   x:a.x+(b.x-a.x)*u,
   y:a.y+(b.y-a.y)*u,
   h:a.h+(b.h-a.h)*u,
   index:lo,anchorId:a.id,
   sweepOrigin:origin,
   holding:false,source:'timeline',
  };
 }
 // Cross-line, cross-page, or backward repeat jump -> discrete step (hold cleanly at A until B.timestamp)
 return {
  page:a.page,lineIndex:a.lineIndex,
  x:a.x,y:a.y,h:a.h,
  index:lo,anchorId:a.id,
  sweepOrigin:origin,
  holding:false,lineEnd:true,source:'timeline',
 };
}

function timelineSegments(timeline){
 if(!timeline||!Array.isArray(timeline.timed)||timeline.timed.length<2)return [];
 const list=timeline.timed;
 const segs=[];
 for(let i=0;i<list.length-1;i++){
  const a=list[i],b=list[i+1];
  if(a.hold||b.timestamp<=a.timestamp)continue;
  if(sameTimelineLine(a,b)&&b.x>a.x){
   segs.push({
    index:i,
    anchorId:a.id,
    page:a.page,
    lineIndex:a.lineIndex,
    x:a.x,
    y:Math.max(0,a.y-a.h*0.1),
    w:Math.max(0.015,b.x-a.x),
    h:a.h,
    followY:a.y,
    followH:a.h,
    start:a.timestamp,
    end:b.timestamp,
    type:a.type,
    text:`锚点 ${i+1}`,
   });
  }else{
   // End-of-line or repeat-boundary clickable target around A
   segs.push({
    index:i,
    anchorId:a.id,
    page:a.page,
    lineIndex:a.lineIndex,
    x:Math.max(0,a.x-0.012),
    y:Math.max(0,a.y-a.h*0.1),
    w:0.03,
    h:a.h,
    followY:a.y,
    followH:a.h,
    start:a.timestamp,
    end:b.timestamp,
    type:a.type,
    text:`锚点 ${i+1}`,
   });
  }
 }
 return segs;
}

const TimelineEngine={normalize:normalizeTimeline,positionAt:timelinePositionAt,segments:timelineSegments};
scope.TimelineEngine=TimelineEngine;

// ---------- Grid-Measure Sweep Engine (supports both v2 per-page 0~1 and v1 stitched 0~1) ----------
function normalizeGridTimeline(raw){
 if(!raw||!Array.isArray(raw.measures)||!Array.isArray(raw.timeline))return null;
 const perPage=raw.coordinateMode==='per_page_normalized_0_1'||(Array.isArray(raw.pages)&&raw.pages.length>0)||raw.measures.some(m=>Number.isInteger(Number(m?.pageIndex)));
 const measures=raw.measures
  .filter(m=>m&&Number.isInteger(Number(m.id))&&[m.x1,m.y1,m.x2,m.y2].every(Number.isFinite)&&m.x2>m.x1&&m.y2>m.y1)
  .map(m=>({
   id:Number(m.id),
   pageIndex:Number.isInteger(Number(m.pageIndex))?Number(m.pageIndex):0,
   row:Number.isInteger(Number(m.row))?Number(m.row):0,
   col:Number.isInteger(Number(m.col))?Number(m.col):0,
   x1:Math.max(0,Math.min(1,Number(m.x1))),
   y1:Math.max(0,Math.min(1,Number(m.y1))),
   x2:Math.max(0,Math.min(1,Number(m.x2))),
   y2:Math.max(0,Math.min(1,Number(m.y2))),
  }));
 if(!measures.length)return null;
 const measuresById=new Map(measures.map(m=>[m.id,m]));
 const timeline=raw.timeline
  .filter(t=>t&&measuresById.has(Number(t.measureId))&&Number.isFinite(Number(t.startTime)))
  .map((t,i)=>({
   seq:i+1,
   measureId:Number(t.measureId),
   startTime:Number(t.startTime),
   endTime:t.endTime===null||t.endTime===undefined?null:Number(t.endTime),
  }));
 for(let i=0;i<timeline.length-1;i++){
  if(timeline[i].endTime===null||timeline[i].endTime<=timeline[i].startTime){
   timeline[i].endTime=timeline[i+1].startTime;
  }
 }
 const pageNames=Array.isArray(raw.pages)&&raw.pages.length
  ?raw.pages.map((p,i)=>typeof p==='string'?p:(p?.name||`page-${i+1}.jpg`))
  :(Array.isArray(raw.images)?raw.images.slice():[]);
 const rawOffset=Number(raw.vocalOffsetMs);
 const vocalOffsetMs=Number.isFinite(rawOffset)?Math.max(-500,Math.min(500,Math.round(rawOffset))):0;
 return {
  version:raw.version||(perPage?2:1),
  perPage,
  coordinateMode:perPage?'per_page_normalized_0_1':'stitched_normalized_0_1',
  cursorMode:raw.cursorMode==='highlight'?'highlight':'sweep',
  vocalOffsetMs,
  images:pageNames,
  pages:Array.isArray(raw.pages)?raw.pages.slice():null,
  grid:raw.grid||null,
  measures,
  measuresById,
  timeline,
 };
}

function gridStateAt(grid,time,duration){
 if(!grid||!grid.timeline.length||!Number.isFinite(time))return null;
 const list=grid.timeline;
 for(let i=0;i<list.length;i++){
  const item=list[i];
  const endT=Number.isFinite(item.endTime)&&item.endTime>item.startTime?item.endTime:(Number.isFinite(duration)&&duration>item.startTime?duration:item.startTime+2);
  if(time>=item.startTime&&time<endT){
   const m=grid.measuresById.get(item.measureId);
   if(!m)return null;
   const span=Math.max(1e-4,endT-item.startTime);
   const progress=Math.max(0,Math.min(1,(time-item.startTime)/span));
   return {
    source:'grid',
    index:i,
    seq:item.seq,
    measureId:m.id,
    pageIndex:m.pageIndex||0,
    page:(m.pageIndex||0)+1,
    row:m.row,
    col:m.col,
    x1:m.x1,y1:m.y1,x2:m.x2,y2:m.y2,
    x:m.x1+(m.x2-m.x1)*progress,
    y:m.y1,
    h:m.y2-m.y1,
    width:(m.x2-m.x1)*progress,
    progress,
    startTime:item.startTime,
    endTime:endT,
    holding:false,
   };
  }
 }
 return null;
}

function gridSegments(grid,duration){
 if(!grid||!grid.measures.length)return [];
 const timesByMeasure=new Map();
 for(const item of grid.timeline){
  const endT=Number.isFinite(item.endTime)&&item.endTime>item.startTime?item.endTime:(Number.isFinite(duration)&&duration>item.startTime?duration:item.startTime+2);
  if(!timesByMeasure.has(item.measureId))timesByMeasure.set(item.measureId,[]);
  timesByMeasure.get(item.measureId).push({seq:item.seq,start:item.startTime,end:endT});
 }
 const segs=[];
 for(const m of grid.measures){
  const occ=timesByMeasure.get(m.id);
  if(!occ||!occ.length)continue;
  segs.push({
   page:grid.perPage?(m.pageIndex+1):1,
   pageIndex:m.pageIndex||0,
   measureId:m.id,
   row:m.row,
   col:m.col,
   x:m.x1,y:m.y1,w:m.x2-m.x1,h:m.y2-m.y1,
   followY:m.y1,followH:m.y2-m.y1,
   start:occ[0].start,
   end:occ[0].end,
   occurrences:occ,
   text:`小节 ${m.id}`,
  });
 }
 return segs;
}

function drawGridIndicator(ctx,box,mode){
 if(!ctx||!box)return;
 const isHighlight=mode==='highlight';
 ctx.save();
 if(isHighlight){
  const x=box.x,y=box.y,w=Math.max(2,box.fullW||box.w||0),h=Math.max(2,box.h||0),r=3;
  ctx.beginPath();
  if(typeof ctx.roundRect==='function'){ctx.roundRect(x,y,w,h,r);}
  else{ctx.rect(x,y,w,h);}
  ctx.globalCompositeOperation='multiply';
  ctx.fillStyle='rgba(236, 72, 153, 0.14)';
  ctx.fill();
  ctx.globalCompositeOperation='source-over';
  ctx.lineWidth=1.5;
  ctx.strokeStyle='#ec4899';
  ctx.stroke();
 }else{
  if((box.w||0)>2){
   const grad=ctx.createLinearGradient(box.x,box.y,box.x+box.w,box.y);
   grad.addColorStop(0,'rgba(244, 114, 182, 0.22)');
   grad.addColorStop(1,'rgba(236, 72, 153, 0.36)');
   ctx.fillStyle=grad;
   ctx.fillRect(box.x,box.y,box.w,box.h);
  }
  ctx.fillStyle='#ec4899';
  ctx.fillRect((box.edgeX??(box.x+(box.w||0)))-1.5,box.y,3.5,box.h);
 }
 ctx.restore();
}

const GridSweepEngine={normalize:normalizeGridTimeline,stateAt:gridStateAt,segments:gridSegments,drawIndicator:drawGridIndicator};
scope.GridSweepEngine=GridSweepEngine;
if(typeof module!=='undefined')module.exports={positionAt,beatPulseAt,sweepStart,TimelineEngine,GridSweepEngine};
})(typeof window!=='undefined'?window:globalThis);
