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
if(typeof module!=='undefined')module.exports={positionAt,beatPulseAt,sweepStart};
})(typeof window!=='undefined'?window:globalThis);
