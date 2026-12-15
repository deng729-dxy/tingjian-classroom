'use strict';
let ownerAccess=false,builtinHidden=false,builtinLabel='';
let managementMode='',managementBusy=false;const selection=new Set();
let firstTitle=document.querySelector('header h1').textContent;
const originalScores=$('scores').innerHTML;
let selectedSong=null,lyricRows=[],librarySongs=[],activeLyric=-1,scoreMode=false,initialSongLoaded=false;
const importButton=document.createElement('button');importButton.className='import-button';importButton.textContent='＋ 导入新歌（简谱 + 视频）';importButton.hidden=true;document.querySelector('aside .song').after(importButton);
const songList=document.createElement('div');songList.className='library-list';importButton.after(songList);
const dialog=document.createElement('dialog');dialog.className='import-dialog';dialog.innerHTML=`<form method="dialog"><button class="close-dialog" aria-label="关闭">×</button></form><h2>导入一首新歌</h2><p>拖入 MV，自动分离伴奏与真人导唱、识别歌词时间，并将你上传的谱面图片合成独立 PDF。</p><p class="hint">请同时选择谱面图片。图片合成独立原谱 PDF，歌词匹配用于生成跟随指示条，结果需核对。</p><label class="drop-zone" tabindex="0">将视频拖到这里，或点击选择<input id="mvUpload" type="file" accept="video/*,.mp4,.mkv,.mov,.webm" hidden></label><label>曲目名称<input id="newSongTitle" maxlength="100" placeholder="自动使用文件名"></label><p id="importProgress" role="status">视频保留在本机。首次使用会下载识别模型，处理可能需要数分钟。</p><button id="beginImport" type="button" disabled>开始生成</button>`;document.body.append(dialog);
let picked=null,importId='';let transferring=false;const importMeter=document.createElement('progress');importMeter.max=100;importMeter.value=0;importMeter.setAttribute('aria-label','导入进度');importMeter.style.width='100%';$('importProgress').before(importMeter);function importPercent(value,text){importMeter.value=value;$('importProgress').textContent=text+' · '+Math.round(value)+'%';}
function uploadWithProgress(url,file,onProgress){return new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('POST',url);xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.upload.onprogress=e=>{if(e.lengthComputable){if(onProgress)onProgress(e.loaded/e.total*100);else importPercent(e.loaded/e.total*100,'上传文件')}};xhr.onerror=()=>reject(Error('上传连接中断，请重试'));xhr.onload=()=>{let data;try{data=JSON.parse(xhr.responseText)}catch{return reject(Error('上传响应异常'))}if(xhr.status<200||xhr.status>=300)return reject(Error(data.error||'上传失败'));resolve(data)};xhr.send(file)})}

const QUICK_HINT_CHIPS=['4/4拍','3/4拍','6/8拍','不反复','有反复跳1房子','从头唱两遍','1房子上方有伴奏小行','弱起小节','有延长音','前奏约30秒'];
function buildHintChips(textarea){
 const wrap=document.createElement('div');wrap.className='hint-chips';
 QUICK_HINT_CHIPS.forEach(text=>{
  const chip=document.createElement('button');chip.type='button';chip.className='hint-chip';chip.textContent='+ '+text;
  chip.onclick=()=>{const cur=textarea.value.trim();if(cur.includes(text))return;textarea.value=cur?(cur+'，'+text):text;textarea.focus();};
  wrap.append(chip);
 });
 return wrap;
}
const photoLabel=document.createElement('label');photoLabel.className='photo-label';photoLabel.textContent='谱面图片（按页面顺序选择，最多20张）';const photoInput=document.createElement('input');photoInput.type='file';photoInput.accept='image/jpeg,image/png,image/webp';photoInput.multiple=true;photoInput.id='scorePhotos';photoLabel.append(photoInput);$('newSongTitle').parentElement.after(photoLabel);
const hintLabel=document.createElement('label');hintLabel.className='photo-label';hintLabel.textContent='给识别引擎的文字提示（选填：可提前告知反复、小节数、拍号、伴奏行或入唱时间）';const hintInput=document.createElement('textarea');hintInput.id='newSongHints';hintInput.className='align-hints-input';hintInput.rows=3;hintInput.maxLength=600;hintInput.placeholder='例如：1=F，4/4拍，共36小节，第2页第1行是伴奏不唱，第二遍跳过1房子唱结束句，约38秒开始唱';hintLabel.append(hintInput,buildHintChips(hintInput));photoLabel.after(hintLabel);
importButton.onclick=()=>{if(ownerAccess)dialog.showModal();};
function pick(file){if(!file)return;if(file.size>500*1024*1024){$('importProgress').textContent='请选择 500 MB 以内的视频';return}picked=file;$('newSongTitle').value=file.name.replace(/\.[^.]+$/,'');document.querySelector('.drop-zone').firstChild.textContent=file.name;$('beginImport').disabled=false}
$('mvUpload').onchange=()=>pick($('mvUpload').files[0]);
const drop=document.querySelector('.drop-zone');drop.ondragover=e=>{e.preventDefault();drop.classList.add('dragging')};drop.ondragleave=()=>drop.classList.remove('dragging');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('dragging');pick(e.dataTransfer.files[0])};drop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('mvUpload').click()}};
$('beginImport').onclick=async()=>{if(!ownerAccess||!picked)return;const photos=Array.from(photoInput.files);if(!photos.length||photos.length>20){$('importProgress').textContent='请先选择1至20张原谱图片，按页面顺序排列';return}if(photos.some(f=>f.size>20*1024*1024)){$('importProgress').textContent='每张图片需要小于20 MB';return}$('beginImport').disabled=true;importId='song-'+Date.now();try{for(let i=0;i<photos.length;i++){$('importProgress').textContent=`正在保存原谱第 ${i+1} / ${photos.length} 页`;const r=await fetch(`/api/image?id=${importId}&index=${i+1}`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:photos[i]});if(!r.ok)throw Error((await r.json()).error)}$('importProgress').textContent='正在传入 MV，请勿关闭网页…';transferring=true;try{await uploadWithProgress('/api/import?id='+importId+'&title='+encodeURIComponent($('newSongTitle').value.trim()||picked.name)+'&hints='+encodeURIComponent(($('newSongHints')?.value||'').trim()),picked);}finally{transferring=false;}importPercent(0,'上传完成，开始处理（按阶段估算）');$('importProgress').textContent='已接收，正在后台处理。可以关闭此窗口，左侧会显示进度。';await refreshLibrary()}catch(e){$('importProgress').textContent=e.message;$('beginImport').disabled=false}};

const managementBar=document.createElement('section');managementBar.className='library-management';managementBar.hidden=true;managementBar.setAttribute('aria-label','曲目管理');
managementBar.innerHTML='<div class="management-modes"><button type="button" data-mode="rename">改名</button><button type="button" data-mode="delete">删除</button><button type="button" data-mode="replace">修改素材</button><button type="button" data-mode="manual">人工校准</button></div><div class="management-selection" hidden><p role="status"></p><div><button type="button" data-action="all">全选</button><button type="button" data-action="apply">下一步</button><button type="button" data-action="cancel">取消</button></div></div>';
document.querySelector('aside .label').after(managementBar);
const builtinCheckbox=document.createElement('label');builtinCheckbox.className='song-select builtin-select';builtinCheckbox.hidden=true;const builtinInput=document.createElement('input');builtinInput.type='checkbox';builtinInput.setAttribute('aria-label','选择内置曲目');builtinCheckbox.append(builtinInput,document.createTextNode('选择'));document.querySelector('aside > .song').before(builtinCheckbox);builtinInput.onchange=()=>toggleSelection('builtin',builtinInput.checked);
function manageableSongs(){return [...(!builtinHidden?[{id:'builtin',title:firstTitle,displayLabel:builtinLabel}]:[]),...librarySongs.map((s,i)=>({...s,displayLabel:s.displayLabel??('曲目 '+(i+2))}))];}
function canManage(song){if(!song||['uploading','processing','promoting'].includes(song.replacement?.status))return false;if(['replace','manual'].includes(managementMode)&&song.id==='builtin')return false;return song.id==='builtin'||(['ready','failed'].includes(song.state)&&song.alignmentState!=='processing');}
function toggleSelection(id,checked){if(checked)selection.add(id);else selection.delete(id);renderManagement();}
function addSelection(entry,id,title){const label=document.createElement('label');label.className='song-select';label.hidden=!managementMode;const input=document.createElement('input');input.type='checkbox';input.dataset.songId=id;input.checked=selection.has(id);input.disabled=managementBusy||!canManage(librarySongs.find(s=>s.id===id));input.setAttribute('aria-label','选择 '+title);input.onchange=()=>toggleSelection(id,input.checked);label.append(input);entry.prepend(label);entry.classList.toggle('selecting',!!managementMode);}
function renderManagement(){const valid=new Set(manageableSongs().filter(canManage).map(s=>s.id));for(const id of selection)if(!valid.has(id))selection.delete(id);managementBar.querySelector('.management-selection').hidden=!managementMode;managementBar.querySelector('p').textContent=`已选 ${selection.size} 首 · ${managementMode==='delete'?'删除后可在回收区恢复':managementMode==='manual'?'一次选一首，录制局部人工路径':managementMode==='replace'?'一次选择一首，替换后自动重新对齐':'可分别修改编号文字与曲名'}`;managementBar.querySelectorAll('[data-mode]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.mode===managementMode));b.disabled=managementBusy});managementBar.querySelector('[data-action="apply"]').textContent=managementMode==='delete'?'删除所选':managementMode==='manual'?'打开人工校准':managementMode==='replace'?'打开素材修改':'修改所选';managementBar.querySelector('[data-action="apply"]').disabled=!selection.size||managementBusy||(['replace','manual'].includes(managementMode)&&selection.size!==1);managementBar.querySelectorAll('[data-action]').forEach(b=>{if(b.dataset.action!=='apply')b.disabled=managementBusy});builtinCheckbox.hidden=!ownerAccess||!managementMode||builtinHidden;builtinInput.checked=selection.has('builtin');builtinInput.disabled=managementBusy;document.querySelectorAll('.library-entry').forEach(entry=>{entry.classList.toggle('selecting',!!managementMode);const label=entry.querySelector('.song-select');if(label)label.hidden=!managementMode;const input=label?.querySelector('input');if(input){input.checked=selection.has(input.dataset.songId);input.disabled=managementBusy||!canManage(librarySongs.find(s=>s.id===input.dataset.songId))}});}
managementBar.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{managementMode=managementMode===b.dataset.mode?'':b.dataset.mode;selection.clear();refreshLibrary();renderManagement()});
managementBar.querySelector('[data-action="cancel"]').onclick=()=>{managementMode='';selection.clear();renderManagement()};
managementBar.querySelector('[data-action="all"]').onclick=()=>{const songs=manageableSongs().filter(canManage);if(songs.every(s=>selection.has(s.id)))selection.clear();else songs.forEach(s=>selection.add(s.id));renderManagement()};
const renameDialog=document.createElement('dialog');renameDialog.className='import-dialog batch-rename-dialog';document.body.append(renameDialog);
async function batchManage(action,items){managementBusy=true;renderManagement();try{const response=await fetch('/api/admin/songs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,items})});const data=await response.json();if(!response.ok)throw Error(data.error);if(action==='delete'&&items.some(item=>item.id===selectedSong?.id)){resetTracks();selectedSong=null;initialSongLoaded=false}if(action==='rename'){const renamed=items.find(item=>item.id===selectedSong?.id);if(renamed){selectedSong.title=renamed.title.trim();document.querySelector('header h1').textContent=selectedSong.title;}}renameDialog.close();managementMode='';selection.clear();await refreshLibrary();status(action==='delete'?'所选曲目已移入回收区，公开课堂正在自动更新。':'编号文字与曲名已保存，公开课堂正在自动更新。原谱印刷标题保留。');return true}catch(error){status(error.message);const message=renameDialog.querySelector('[role="alert"]');if(message)message.textContent=error.message;return false}finally{managementBusy=false;renderManagement()}}
managementBar.querySelector('[data-action="apply"]').onclick=()=>{const songs=manageableSongs().filter(s=>selection.has(s.id));if(!songs.length)return;if(managementMode==='manual'){if(songs.length===1)openManualEditor(songs[0]);return}if(managementMode==='replace'){if(songs.length===1)openMaterials(songs[0]);return}if(managementMode==='delete'){renameDialog.replaceChildren();const heading=document.createElement('h2');heading.textContent=`删除 ${songs.length} 首曲目？`;const hint=document.createElement('p');hint.textContent='确认后移入回收区，并自动更新公开课堂；以后可以恢复。';const list=document.createElement('ul');songs.forEach(song=>{const item=document.createElement('li');item.textContent=song.title;list.append(item)});const message=document.createElement('p');message.setAttribute('role','alert');const confirmDelete=document.createElement('button');confirmDelete.textContent='确认移入回收区';const cancel=document.createElement('button');cancel.textContent='取消';cancel.onclick=()=>renameDialog.close();confirmDelete.onclick=async()=>{confirmDelete.disabled=cancel.disabled=true;if(songs.some(s=>s.id===selectedSong?.id)){pause();$('reference').pause()}await batchManage('delete',songs.map(s=>({id:s.id})));confirmDelete.disabled=cancel.disabled=false};renameDialog.append(heading,hint,list,message,confirmDelete,cancel);renameDialog.showModal();return}renameDialog.replaceChildren();const form=document.createElement('form');const title=document.createElement('h2');title.textContent=`改名 · ${songs.length} 首`;form.append(title);const fields=songs.map(song=>{const field=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=song.title;field.append(legend);const inputs={id:song.id};for(const [key,label,value,max] of [['displayLabel','编号文字（可清空，如“曲目 2”）',song.displayLabel,40],['title','曲目名称',song.title,100]]){const row=document.createElement('label'),input=document.createElement('input');row.textContent=label;input.type='text';input.maxLength=max;input.value=value||'';input.required=key==='title';row.append(input);field.append(row);inputs[key]=input}form.append(field);return inputs});const message=document.createElement('p');message.setAttribute('role','alert');const save=document.createElement('button');save.type='submit';save.textContent='保存全部';const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消';cancel.onclick=()=>renameDialog.close();form.append(message,save,cancel);form.onsubmit=async e=>{e.preventDefault();save.disabled=cancel.disabled=true;await batchManage('rename',fields.map(f=>({id:f.id,title:f.title.value,displayLabel:f.displayLabel.value})));save.disabled=cancel.disabled=false};renameDialog.append(form);renameDialog.showModal();};
renameDialog.addEventListener('cancel',e=>{if(managementBusy)e.preventDefault()});
let lastLibrarySignature='';
function updateActiveSongHighlight(){
 const activeId=selectedSong?.id||'';
 document.querySelectorAll('aside .song').forEach(btn=>{
  btn.classList.toggle('is-active',btn.dataset.songId===activeId);
 });
 const total=(builtinHidden?0:1)+librarySongs.filter(s=>ownerAccess||s.state==='ready').length;
 const labelEl=document.querySelector('aside .label');
 if(labelEl)labelEl.textContent=`曲目列表 · ${String(total).padStart(2,'0')}`;
}
async function refreshLibrary(){try{const [stateResponse,r]=await Promise.all([fetch('library-state.json?v='+Date.now(),{cache:'no-store'}),fetch('catalog.json?v='+Date.now(),{cache:'no-store'})]);if(stateResponse.ok){const state=await stateResponse.json();builtinHidden=!!state.builtinHidden;builtinLabel=state.builtinLabel||'';if(state.builtinTitle){firstTitle=state.builtinTitle;document.querySelector('aside > .song').firstChild.textContent=firstTitle+' ';if(selectedSong?.id==='builtin')document.querySelector('header h1').textContent=firstTitle;}document.querySelector('aside > .song').firstChild.textContent=(builtinLabel?builtinLabel+' · ':'')+firstTitle+' ';document.querySelector('aside > .song').hidden=builtinHidden;}if(!r.ok)return;librarySongs=await r.json();if(!initialSongLoaded){initialSongLoaded=true;const targetSongId=new URLSearchParams(location.search).get('song');const linked=targetSongId&&librarySongs.find(s=>s.id===targetSongId&&s.state==='ready');if(linked)loadSong(linked);else if(librarySongs.some(s=>s.state==='ready'))loadSong(librarySongs.find(s=>s.state==='ready'));else if(!builtinHidden)loadSong({id:'builtin',title:firstTitle,base:'assets/',reference:'assets/mv-reference.m4a'});else emptyLibrary()}const sig=JSON.stringify({owner:ownerAccess,mode:managementMode,builtinHidden,builtinLabel,firstTitle,songs:librarySongs.map(s=>[s.id,s.title,s.displayLabel,s.state,s.stage,s.progress,s.alignmentState,s.manualRangeCount,s.cloudSync,s.cloudMessage,s.replacement?.status,s.replacement?.progress])});if(sig!==lastLibrarySignature){lastLibrarySignature=sig;songList.replaceChildren();librarySongs.forEach((song,i)=>{const b=document.createElement('button');b.className='song';b.dataset.songId=song.id;const row=document.createElement('span');row.className='song-row';const title=document.createElement('span');title.className='song-title';title.textContent=`${song.displayLabel??('曲目 '+(i+2))}${(song.displayLabel??('曲目 '+(i+2)))?' · ':''}${song.title}`;row.append(title);if(ownerAccess){const dot=document.createElement('i');const syncState=song.state!=='ready'||song.alignmentState==='processing'||song.cloudSync==='uploading'||song.cloudSync==='pending'?'syncing':song.cloudSync==='synced'?'synced':'error';dot.className='sync-dot is-'+syncState;dot.title=song.state!=='ready'?(song.stage||'处理中'):song.alignmentState==='processing'?'正在重新对齐':song.cloudSync==='synced'?'已同步上线':(song.cloudMessage||'同步待重试');row.append(dot);}b.append(row);if(ownerAccess&&(song.state!=='ready'||song.alignmentState==='processing'||song.replacement)){const sub=document.createElement('small');sub.textContent=song.state!=='ready'?(song.stage||'处理中…'):song.alignmentState==='processing'?'正在重新对齐…':(song.replacement.message+(song.replacement.status==='processing'?' ('+song.replacement.progress+'%)':''));b.append(sub);}b.disabled=song.state!=='ready';b.onclick=()=>loadSong(song);const entry=document.createElement('div');entry.className='library-entry';entry.append(b);if(ownerAccess&&song.replacement&&['uploading','processing','failed'].includes(song.replacement.status)){const details=document.createElement('button');details.className='delete-song';details.textContent='查看素材更新';details.onclick=()=>openMaterials(song);entry.append(details)}addSelection(entry,song.id,song.title);songList.append(entry)});renderManagement();}updateActiveSongHighlight();observeMaterialUpdates();if(!manualEditorOpen&&selectedSong){const current=librarySongs.find(s=>s.id===selectedSong.id);if(current&&(current.manualFollowRevision||0)!==(selectedSong.manualFollowRevision||0)){selectedSong.manualFollowRevision=current.manualFollowRevision;readManualForSong(current);}}const current=librarySongs.find(s=>s.id===importId);if(current&&!transferring)importPercent(current.progress||0,current.stage+'（处理阶段估算）');const running=librarySongs.find(s=>s.state==='processing');if(!current&&!transferring&&running)$('importProgress').textContent=running.stage;}catch{}}
function resetTracks(){bufferProgress.reset();seekController.cancel();seekEpoch++;dragging=false;previewTime=null;pause();$('reference').pause();if(typeof window.tjResetABLoop==='function')window.tjResetABLoop();audios.forEach(a=>{a.removeAttribute('src');delete a.dataset.pendingSrc;delete a.dataset.originSrc;a.playbackRate=1});events=[];activeManual=null;activeTimeline=null;activeBeats=[];lastNote=-1;lastFollowLine='';pitchCandidates=[];duration=0;$('seek').disabled=true;$('play').disabled=true;activeLyric=-1;$('speed').value='1';$('bg').value='100';$('vg').value='50';volume();}
const songMapCache=new Map(),songManualCache=new Map(),songTimelineCache=new Map();
let songLoadVersion=0;
function scoreImage(base,name,song,index){
 const image=document.createElement('img');
 image.decoding='async';
 image.loading=index?'lazy':'eager';
 if(!index)image.fetchPriority='high';
 image.alt='上传原谱第'+(index+1)+'页';
 const original=versionedUrl(base+name,song);
 const optimized=song.scoreImages?.[name];
 image.addEventListener('load',()=>image.parentElement?.style.setProperty('--digit-image',`url('${image.currentSrc}')`));
 if(optimized){
  image.addEventListener('error',()=>{image.src=original;},{once:true});
  image.src=versionedUrl(base+optimized,song);
 }else image.src=original;
 return image;
}
function startSong(song,base){
 resetTracks();
 selectedSong=song;
 scoreMode=false;
 lyricRows=[];
 document.querySelector('header h1').textContent=song.title;
 document.querySelector('header a').href=versionedUrl(base+'practice.pdf',song);
 document.querySelector('header a').textContent='下载练唱 PDF ↗';
 $('reference').src=versionedUrl(song.reference||base+'source.mp4',song);
 updateActiveSongHighlight();
 $('scores').dataset.mode='';
 $('scores').replaceChildren();
 $('mapStatus').textContent='正在加载谱面…';
 status('正在加载伴奏和导唱…');
 // 公开站音频走 jsDelivr（国内实测 200~300KB/s，GitHub Pages 只有 10~60KB/s）；
 // 同时记下同源地址，CDN 拿不到时 app.js 会自动切回来。
 audios[0].dataset.originSrc=versionedUrl(base+'accompaniment.m4a',song);
 audios[1].dataset.originSrc=versionedUrl(base+'vocals.m4a',song);
 audios[0].dataset.pendingSrc=tjMediaUrl(base+'accompaniment.m4a',song);
 audios[1].dataset.pendingSrc=tjMediaUrl(base+'vocals.m4a',song);
 // 音轨此刻不设 src、不发请求：先让谱面与时间轴把带宽用完，再由 warmTracks() 装载音频与启动缓冲进度。
 dialog.close();
}
async function showLyricFallback(song,base,version){
 try{
  const response=await fetch(versionedUrl(base+'lyrics.json',song),{cache:'no-cache'});
  if(!response.ok)throw Error('歌词文件不可用');
  const data=await response.json();
  if(version!==songLoadVersion||scoreMode)return;
  if(activeManual){renderManualFallback(song);return;}
  lyricRows=data.lyrics;
  const caption=document.createElement('p');
  caption.className='notice';
  caption.textContent='歌词跟随模式 · 点击句子可跳转';
  const content=document.createDocumentFragment();
  content.append(caption);
  lyricRows.forEach((line,i)=>{
   const row=document.createElement('button');
   row.className='lyric-row';
   row.dataset.lyric=i;
   const time=document.createElement('small');
   time.textContent=clock(line.start);
   const text=document.createElement('span');
   text.textContent=line.text;
   const bar=document.createElement('i');
   bar.className='lyric-follow-bar';
   bar.hidden=true;
   row.append(time,text,bar);
   row.onclick=()=>seek(line.start);
   content.append(row);
  });
  $('scores').replaceChildren(content);
  $('mapStatus').textContent='按识别歌词时间跟随 · 未人工校准';
 }catch(error){
  if(version===songLoadVersion&&!scoreMode)$('mapStatus').textContent='谱面暂不可用：'+error.message;
 }
}
document.querySelector('aside > .song').onclick=()=>loadSong({id:'builtin',title:firstTitle,base:'assets/',reference:'assets/mv-reference.m4a'});
setInterval(()=>{if(!selectedSong||scoreMode)return;const t=audios[0].currentTime||0;const i=lyricRows.findIndex(l=>t>=l.start&&t<l.end);document.querySelectorAll('.lyric-row').forEach((row,j)=>{row.classList.toggle('active',i===j);const bar=row.querySelector('i');bar.hidden=i!==j||!$('showBar').checked;if(i===j)bar.style.left=(12+Math.min(1,Math.max(0,(t-lyricRows[j].start)/(lyricRows[j].end-lyricRows[j].start)))*84)+'%'});const ahead=t+Number($('lookAhead').value)*Number($('speed').value);const next=lyricRows.findIndex(l=>ahead>=l.start&&ahead<l.end);if(next!==activeLyric&&next>=0&&$('follow').checked){activeLyric=next;const el=document.querySelector(`[data-lyric="${next}"]`);const rect=el.getBoundingClientRect();if(rect.top<100||rect.bottom>innerHeight-document.querySelector('footer').offsetHeight-50)window.scrollTo({top:Math.max(0,scrollY+rect.top-innerHeight*.3),behavior:'smooth'})}},80);
async function loadSong(song){
 const version=++songLoadVersion;
 const base=song.base||`library/${song.id}/`;
 startSong(song,base);
 const firstPage=song.firstScorePage;
 const previewImage=firstPage?scoreImage(base,firstPage,song,0):null;
 const warm=()=>{if(version===songLoadVersion){warmTracks();if(typeof window.tjAutoCacheSong==='function')window.tjAutoCacheSong(song);}};
 if(previewImage){
  const preview=document.createElement('div');
  preview.className='page';
  preview.append(previewImage);
  $('scores').append(preview);
  previewImage.addEventListener('error',warm,{once:true});
  (previewImage.decode?previewImage.decode():Promise.resolve()).catch(()=>{}).then(warm);
 }
 // 曲库曲目的谱页由时间轴渲染后才插入：等第一张谱页真正 load 完再缓冲音频，
 // 15 秒兜底保证谱面异常或缺失时仍能播放。
 $('scores').addEventListener('load',warm,{capture:true,once:true});
 setTimeout(warm,15000);
 const mapUrl=base+'score-map.json'+(song.scoreRevision?'?v='+song.scoreRevision:'');
 const mapRequest=songMapCache.has(mapUrl)?Promise.resolve(songMapCache.get(mapUrl)):fetch(mapUrl,{cache:song.scoreRevision?'default':'no-cache'})
  .then(response=>response.ok?response.json():null).then(data=>{if(data)songMapCache.set(mapUrl,data);return data;}).catch(()=>null);
 const timelineRev=song.timelineRevision||song.scoreRevision||'';
 const timelineUrl=base+'timeline.json'+(timelineRev?'?v='+timelineRev:'');
 const timelineRequest=(!ownerAccess&&songTimelineCache.has(timelineUrl))?Promise.resolve(songTimelineCache.get(timelineUrl)):fetch(timelineUrl,{cache:'no-cache'})
  .then(response=>response.ok?response.json():null).then(raw=>{const norm=raw&&typeof TimelineEngine!=='undefined'?TimelineEngine.normalize(raw):null;if(norm&&norm.timed.length>=2){if(!ownerAccess)songTimelineCache.set(timelineUrl,norm);return norm;}return null;}).catch(()=>null);
 let mapUnavailable=false;
 fetchManualForSong(song).then(data=>{
  if(version!==songLoadVersion||selectedSong?.id!==song.id)return;
  activeManual=data;
  if(data&&!scoreMode&&mapUnavailable)renderManualFallback(song);
 });
 try{
 const [timeline,map]=await Promise.all([timelineRequest,mapRequest]);
 if(version!==songLoadVersion||selectedSong?.id!==song.id)return;
 if(timeline&&timeline.timed.length>=2){
  activeTimeline=timeline;
  scoreMode=true;
  activeBeats=[];
  $('scores').dataset.mode='timeline';
  const pdfLink=document.querySelector('header a');if(pdfLink){pdfLink.href=versionedUrl(base+'score.pdf',song);pdfLink.textContent='原谱 PDF ↗';}
  $('scores').replaceChildren();
  const pages=timeline.pages.length?timeline.pages:(map?.pages?.length?map.pages:[...new Set(timeline.anchors.map(a=>a.page))].sort((a,b)=>a-b).map(p=>'page-'+p+'.jpg'));
  pages.forEach((name,i)=>{
   const page=document.createElement('div');page.className='page';page.dataset.page=i+1;
   const img=i===0&&previewImage&&name===firstPage?previewImage:scoreImage(base,name,song,i);
   const notes=document.createElement('div');notes.className='notes';
   const bar=document.createElement('div');bar.className='follow-bar';bar.hidden=true;
   page.append(img,notes,bar);$('scores').append(page);
  });
  events=TimelineEngine.segments(timeline);
  events.forEach((seg,i)=>{
   const page=document.querySelector(`[data-page="${seg.page}"]`);if(!page)return;
   const b=document.createElement('button');
   b.className='note';b.dataset.index=i;
   b.style.cssText=`left:${seg.x*100}%;top:${seg.y*100}%;width:${seg.w*100}%;height:${seg.h*100}%`;
   b.setAttribute('aria-label',`跳到第${seg.page}页第${seg.lineIndex+1}行，${clock(seg.start)}`);
   b.onclick=()=>{
    if(typeof window.tjHandleNoteClick==='function'&&window.tjHandleNoteClick(seg))return;
    seek(seg.start);
   };
   page.querySelector('.notes').append(b);
  });
  if(map&&typeof window.tjSetScoreMap==='function')window.tjSetScoreMap(map);
  if(typeof window.tjLoadAnnotations==='function')window.tjLoadAnnotations(song);
  $('mapStatus').textContent=`锚点时间轴已就绪 · ${timeline.timed.length} 个锚点`;
  lastNote=-1;lastFollowLine='';
  renderFollow(audios[0].currentTime||0);
  return;
 }
 if(!map){
  mapUnavailable=true;
  if(activeManual)renderManualFallback(song);
  else await showLyricFallback(song,base,version);
  return;
 }

 scoreMode=true;activeBeats=(map.beatGrid||[]).slice().sort((a,b)=>a.time-b.time);$('scores').dataset.mode=map.mode;const pdfLink=document.querySelector('header a');if(pdfLink){pdfLink.href=versionedUrl(base+'score.pdf',song);pdfLink.textContent='原谱 PDF ↗';}$('scores').replaceChildren();
 const warning=document.createElement('p');warning.className='notice teacher-only';warning.textContent=map.mode==='melody_alignment'?`主旋律自动对齐 · ${map.quality?`识别 ${map.quality.recognizedRows} 行，路线覆盖 ${map.quality.visitedRows} 行。`:''}${map.routeDescription||'按谱面顺序'}。`:`原谱歌词匹配覆盖 ${Math.round(map.coverage*100)}%。`;if(ownerAccess)$('scores').append(warning);
 map.pages.forEach((name,i)=>{const duplicate=(map.duplicatePages||[]).find(p=>p.page===i+1);if(duplicate&&ownerAccess){const notice=document.createElement('p');notice.className='notice teacher-only';notice.textContent=`第${i+1}张图片是第${duplicate.duplicateOf}张的重复内容。原图保留，不重复加入演奏路线。`;$('scores').append(notice)}const page=document.createElement('div');page.className='page';page.dataset.page=i+1;const img=i===0&&previewImage&&name===firstPage?previewImage:scoreImage(base,name,song,i);if(img.complete&&img.naturalWidth)page.style.setProperty('--digit-image',`url('${img.currentSrc}')`);const notes=document.createElement('div');notes.className='notes';const bar=document.createElement('div');bar.className='follow-bar';bar.hidden=true;page.append(img,notes,bar);$('scores').append(page)});
 let choices={};try{choices=JSON.parse(localStorage.getItem(song.id+'-'+(song.mediaRevision||'original')+'-repeat-choices')||'{}')}catch{}
 function redraw(){document.querySelectorAll('.notes').forEach(el=>el.replaceChildren());const manual=(map.unresolved||[]).flatMap((u,i)=>{const candidate=u.candidates[choices[i]];return candidate?[{...candidate,start:u.start,end:u.end}]:[]});events=[...map.regions,...manual].sort((a,b)=>a.start-b.start).map(n=>({...n,sweep:map.mode!=='melody_alignment',midi:n.midi||0,y:map.mode==='melody_alignment'?n.y:Math.max(0,n.y-.028),h:map.mode==='melody_alignment'?n.h:n.h+.025}));events.forEach((n,i)=>{const b=document.createElement('button');const page=document.querySelector(`[data-page="${n.page}"]`);if(!page)return;b.className='note';b.dataset.index=i;b.style.cssText=`left:${n.x*100}%;top:${n.y*100}%;width:${n.w*100}%;height:${n.h*100}%`;b.setAttribute('aria-label',`跳到${map.mode==='melody_alignment'?'音符':'歌词'} ${n.text}，${clock(n.start)}`);if(map.mode==='melody_alignment'){b.classList.add('music-digit');b.style.backgroundSize=`${100/n.w}% ${100/n.h}%`;b.style.backgroundPosition=`${n.x/(1-n.w)*100}% ${n.y/(1-n.h)*100}%`;}b.onclick=()=>{const same=Number.isInteger(n.scoreIndex)?events.filter(e=>e.scoreIndex===n.scoreIndex&&(e.scorePart||0)===(n.scorePart||0)&&!e.holding):[n];const time=audios[0].currentTime||0;const nearest=same.reduce((a,b)=>Math.abs(a.start-time)<=Math.abs(b.start-time)?a:b);if(typeof window.tjHandleNoteClick==='function'&&window.tjHandleNoteClick(nearest))return;seek(nearest.start)};page.querySelector('.notes').append(b)});lastNote=-1;lastFollowLine=''}
 const review=document.createElement('details');review.className='notice teacher-only teacher-diagnostics';const summary=document.createElement('summary');summary.textContent=map.mode==='melody_alignment'?'教师对齐诊断与快速工具':`反复路线待核对：${(map.unresolved||[]).length} 处歌词歧义`;review.append(summary);
 if(ownerAccess&&song.id!=='builtin'){
  const hintBox=document.createElement('div');hintBox.className='diag-hints-box';
  const hintTitle=document.createElement('label');hintTitle.textContent='给识别引擎的文字提示（反复、小节数、拍号、伴奏行、入唱时间等）：';
  const hintArea=document.createElement('textarea');hintArea.className='align-hints-input';hintArea.rows=2;hintArea.maxLength=600;
  hintArea.value=song.alignHints||map.appliedHints?.raw||'';
  hintArea.placeholder='例如：4/4拍，共36小节，第2页第1行是伴奏不唱，第二遍跳过1房子，38秒开始唱';
  hintBox.append(hintTitle,hintArea,buildHintChips(hintArea));
  review.append(hintBox);
  if(map.appliedHints?.summary?.length){
   const applied=document.createElement('p');applied.className='applied-hints-summary';
   applied.textContent='引擎已采纳提示：'+map.appliedHints.summary.join('；');
   review.append(applied);
  }
  const quickRow=document.createElement('div');quickRow.className='diag-actions';
  const realignBtn=document.createElement('button');realignBtn.type='button';realignBtn.textContent='按提示重新自动扫描对齐';realignBtn.disabled=song.alignmentState==='processing';realignBtn.onclick=()=>realignSong(song.id,realignBtn,hintArea.value);
  const manualBtn=document.createElement('button');manualBtn.type='button';manualBtn.textContent='打开人工校准';manualBtn.onclick=()=>openManualEditor(song);
  quickRow.append(realignBtn,manualBtn);review.append(quickRow);
 }
 if(map.measureGrid){const grid=document.createElement('p');grid.textContent='小节拍数自检：'+map.measureGrid.matchedMeasures+' / '+map.measureGrid.measures.length+' 小节匹配；'+map.measureGrid.reviewMeasures+' 小节需核对。录音中已约束 '+(map.measureTiming||[]).length+' 次小节。';review.append(grid);}if(map.voiceSystems?.length){const voices=document.createElement('p');voices.textContent='识别到 '+map.voiceSystems.length+' 组同时演唱的合唱声部；扫色沿上方主旋律行移动。';review.append(voices)}if(map.alignmentDiagnostics){const d=document.createElement('p');const names={previous:'保留原有时间定位',score_and_audio:'谱面与音频匹配',vocal_focused:'人声重点匹配',rhythm_and_lyrics:'节奏与歌词约束'};d.textContent='自动复核当前采用：'+(names[map.alignmentDiagnostics.selected]||map.alignmentDiagnostics.selected)+'。';review.append(d);}if(map.mode==='melody_alignment'){const explanation=document.createElement('p');explanation.textContent=(map.routeDescription||'按谱面顺序')+(map.routeInferred?'（含录音推断返回路线）':'');review.append(explanation);if(map.quality){const q=document.createElement('p');q.textContent=`主旋律对齐区间：${clock(map.quality.alignedStart)}—${clock(map.quality.alignedEnd)}`;review.append(q)}}
 const timingIssues=map.timingReview||[];
 if(timingIssues.length){
  const list=document.createElement('ul');
  for(const issue of timingIssues){
   const item=document.createElement('li');
   const button=document.createElement('button');
   button.textContent=clock(issue.start)+' 定位试听';
   button.onclick=()=>seek(issue.start);
   item.append(button,document.createTextNode(' 第'+issue.page+'页第'+(issue.row+1)+'行 '+issue.text+' · '+issue.reason));
   list.append(item);
  }
  review.append(list);
 }
 (map.unresolved||[]).forEach((u,i)=>{const row=document.createElement('p');const label=document.createElement('label');label.textContent=clock(u.start)+' '+u.text+' ';const select=document.createElement('select');select.add(new Option('待确认，暂不显示',''));u.candidates.forEach((c,n)=>select.add(new Option(`第${c.page}页，距页顶${Math.round(c.y*100)}%：${c.text}`,n)));select.value=choices[i]??'';select.onchange=()=>{if(select.value==='')delete choices[i];else choices[i]=Number(select.value);try{localStorage.setItem(song.id+'-'+(song.mediaRevision||'original')+'-repeat-choices',JSON.stringify(choices))}catch{status('浏览器无法保存，请允许本机存储')}redraw()};const listen=document.createElement('button');listen.textContent='定位试听';listen.onclick=()=>seek(u.start);label.append(select);row.append(label,listen);review.append(row)});if(ownerAccess)warning.after(review);redraw();if(typeof window.tjSetScoreMap==='function')window.tjSetScoreMap(map);if(typeof window.tjLoadAnnotations==='function')window.tjLoadAnnotations(song);
 $('mapStatus').textContent=map.mode==='melody_alignment'?'主旋律跟谱已就绪':'歌词跟谱已就绪';lastNote=-1;lastFollowLine='';
 }catch(e){
  if(version!==songLoadVersion)return;
  scoreMode=false;mapUnavailable=true;
  if(activeManual)renderManualFallback(song);
  else await showLyricFallback(song,base,version);
 }
}

// Teacher access is enforced by the local server as well as the interface.
const teacherControls=document.createElement('div');teacherControls.className='teacher-controls';
const teacherLogin=document.createElement('button');teacherLogin.textContent='教师管理';
const teacherLogout=document.createElement('button');teacherLogout.textContent='退出管理';teacherLogout.hidden=true;
const recycleButton=document.createElement('button');recycleButton.textContent='回收区';recycleButton.hidden=true;
teacherControls.append(teacherLogin,teacherLogout,recycleButton);document.querySelector('aside .label').before(teacherControls);
const ownerDialog=document.createElement('dialog');ownerDialog.className='import-dialog';ownerDialog.innerHTML='<form method="dialog"><button aria-label="关闭教师管理窗口">关闭</button></form><h2>教师管理</h2><p>请打开你电脑上保存的“教师管理入口.html”。这个文件相当于你的管理钥匙，请勿分享。</p><details><summary>使用管理凭据登录</summary><form id="ownerLoginForm"><label>管理凭据<input id="ownerKey" type="password" autocomplete="current-password" required></label><button type="submit">进入管理</button></form></details><p id="ownerMessage" role="status"></p>';
document.body.append(ownerDialog);
teacherLogin.onclick=()=>ownerDialog.showModal();
function emptyLibrary(){resetTracks();selectedSong=null;document.querySelector('header h1').textContent='暂无曲目';$('scores').replaceChildren();$('mapStatus').textContent='请由教师新增曲目';}
async function setOwner(value){ownerAccess=value;document.body.classList.toggle('teacher-mode',value);document.body.classList.toggle('student-mode',!value);importButton.hidden=!value;teacherLogin.hidden=value;teacherLogout.hidden=!value;recycleButton.hidden=!value;managementBar.hidden=!value;syncButton.hidden=!value;textCalibrationButton.hidden=!value;if(typeof window.tjSyncTeacherTools==='function')window.tjSyncTeacherTools(value);if(!value){managementMode='';selection.clear();}lastLibrarySignature='';await refreshLibrary();}
async function loginOwner(key){const response=await fetch('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key})});const data=await response.json();if(!response.ok)throw Error(data.error);$('ownerKey').value='';ownerDialog.close();await setOwner(true);status('教师管理已开启；新增和删除仅限本机教师身份。');}
$('ownerLoginForm').onsubmit=async e=>{e.preventDefault();try{await loginOwner($('ownerKey').value)}catch(error){$('ownerMessage').textContent=error.message}};
teacherLogout.onclick=async()=>{await fetch('/api/admin/logout',{method:'POST'});await setOwner(false);status('已退出教师管理。');};
const recycleDialog=document.createElement('dialog');recycleDialog.className='import-dialog';document.body.append(recycleDialog);
recycleButton.onclick=async()=>{if(!ownerAccess)return;try{const r=await fetch('/api/admin/trash');const entries=await r.json();if(!r.ok)throw Error(entries.error);recycleDialog.replaceChildren();const close=document.createElement('button');close.textContent='关闭';close.onclick=()=>recycleDialog.close();const title=document.createElement('h2');title.textContent='曲目回收区';recycleDialog.append(close,title);if(!entries.length){const p=document.createElement('p');p.textContent='回收区为空';recycleDialog.append(p)}entries.forEach(entry=>{const p=document.createElement('p');p.textContent=entry.title+' ';const restore=document.createElement('button');restore.textContent='恢复';restore.onclick=async()=>{restore.disabled=true;try{const response=await fetch('/api/admin/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entry:entry.entry})});const data=await response.json();if(!response.ok)throw Error(data.error);recycleDialog.close();initialSongLoaded=!!selectedSong;await refreshLibrary();status('曲目已恢复，正在自动同步公开课堂。')}catch(error){status(error.message);restore.disabled=false}};p.append(restore);recycleDialog.append(p)});recycleDialog.showModal();}catch(error){status(error.message)}};
(async()=>{
 const local=['127.0.0.1','localhost'].includes(location.hostname);teacherControls.hidden=!local;
 document.body.classList.toggle('student-mode',!local);
 if(!local)return;
 const fragment=new URLSearchParams(location.hash.slice(1)),key=fragment.get('owner');
 if(key){history.replaceState(null,'',location.pathname+location.search);try{await loginOwner(key)}catch(error){status(error.message)}return;}
 try{const r=await fetch('/api/admin/status',{cache:'no-store'});if(r.ok)await setOwner((await r.json()).owner)}catch{await setOwner(false)}
})();

async function realignSong(id,button,alignHints){
 if(!ownerAccess)return;button.disabled=true;
 try{const payload=typeof alignHints==='string'?{id,alignHints}:{id};const response=await fetch('/api/admin/realign',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const data=await response.json();if(!response.ok)throw Error(data.error);status('已按你的文字提示开始重新自动扫描对齐，完成后重新点选曲目即可查看效果。');await refreshLibrary();}catch(error){status(error.message);button.disabled=false}
}


function versionedUrl(url,song){return song.mediaRevision?url+(url.includes('?')?'&':'?')+'v='+encodeURIComponent(song.mediaRevision):url}
// 公开站的音频改由 jsDelivr 分发：同样是 GitHub 上的文件，但国内实测 200~300KB/s，
// 而 Pages 只有 10~60KB/s（一首 6MB 要下几分钟，播放器会因为等不到数据而报错）。
// 本机教师端（127.0.0.1）仍然读磁盘，课堂现场不受网络影响。
const TJ_CDN_BASE='https://cdn.jsdelivr.net/gh/deng729-dxy/tingjian-classroom@main/';
const TJ_LOCAL_HOSTS=['127.0.0.1','localhost','::1','[::1]'];
// ?cdn=1 可在本机强制走 CDN，用于验证备用线路是否可用。
const TJ_FORCE_CDN=/[?&]cdn=1/.test(location.search);
function tjMediaUrl(path,song){
 if((!TJ_FORCE_CDN&&TJ_LOCAL_HOSTS.includes(location.hostname))||!path)return versionedUrl(path,song);
 return versionedUrl(TJ_CDN_BASE+path.replace(/^\.?\//,''),song);
}
window.tjMediaUrl=tjMediaUrl;

async function fetchManualForSong(song){
 if(song.id==='builtin'||song.manualFollowRevision===0)return null;
 try{
  const base=song.base||`library/${song.id}/`;
  const url=base+'follow-path.json'+(song.manualFollowRevision?'?v='+song.manualFollowRevision:'');
  if(!ownerAccess&&songManualCache.has(url))return songManualCache.get(url);
  const response=await fetch(url,{cache:'no-cache'});
  const data=response.ok?await response.json():null;
  if(data&&!ownerAccess)songManualCache.set(url,data);
  return data;
 }catch{return null;}
}
async function readManualForSong(song){
 const version=songLoadVersion;
 const data=await fetchManualForSong(song);
 if(version===songLoadVersion&&selectedSong?.id===song.id)activeManual=data;
}

function renderManualFallback(song){if(selectedSong?.id!==song.id)return;scoreMode=true;events=[];$('scores').dataset.mode='manual_only';$('scores').replaceChildren();const message=document.createElement('p');message.className='notice teacher-only';message.textContent='自动定位暂不可用；人工片段按教师记录播放，未录制的时段不显示指示条。';if(ownerAccess)$('scores').append(message);const pages=activeManual.pages||[...new Set(activeManual.tracks.map(t=>t.page))].sort((a,b)=>a-b).map(p=>'page-'+p+'.jpg');pages.forEach((name,i)=>{const page=document.createElement('div');page.className='page';page.dataset.page=i+1;const img=document.createElement('img');img.src=versionedUrl((song.base||`library/${song.id}/`)+name,song);img.alt='原谱第'+(i+1)+'页';const bar=document.createElement('div');bar.className='follow-bar';bar.hidden=true;page.append(img,bar);$('scores').append(page)});$('mapStatus').textContent='教师人工片段';}

const syncButton=document.createElement('button');syncButton.textContent='公网同步';syncButton.className='teacher-tool-btn';syncButton.hidden=true;managementBar.querySelector('.management-modes').append(syncButton);
syncButton.onclick=async()=>{try{const r=await fetch('/api/admin/sync');const d=await r.json();if(!r.ok)throw Error(d.error);const box=document.createElement('dialog');box.className='import-dialog';const title=document.createElement('h2');title.textContent='公网同步状态';box.append(title);for(const j of d.songs){const p=document.createElement('p');p.textContent=j.title+'：'+(j.message||j.state||'等待同步')+(j.lastSuccessAt?'；最近成功：'+new Date(j.lastSuccessAt).toLocaleString():'');box.append(p)}const retry=document.createElement('button');retry.textContent='立即同步到公开网站';retry.onclick=async()=>{retry.disabled=true;try{const r=await fetch('/api/admin/sync',{method:'POST'});if(!r.ok)throw Error('同步请求失败');retry.textContent='已加入同步队列，可关闭窗口';}catch(e){retry.textContent=e.message;retry.disabled=false}};const close=document.createElement('button');close.textContent='关闭';close.onclick=()=>box.close();box.append(retry,close);box.onclose=()=>box.remove();document.body.append(box);box.showModal()}catch(e){status(e.message)}};

const textCalibrationButton=document.createElement('button');textCalibrationButton.textContent='文字校准';textCalibrationButton.className='teacher-tool-btn';textCalibrationButton.hidden=true;managementBar.querySelector('.management-modes').append(textCalibrationButton);
textCalibrationButton.onclick=()=>{const ready=librarySongs.filter(s=>s.state==='ready');if(!ready.length)return status('请先导入一首歌曲');const box=document.createElement('dialog');box.className='import-dialog';const title=document.createElement('h2');title.textContent='选择文字校准曲目';const select=document.createElement('select');for(const song of ready)select.add(new Option(song.title,song.id));if(ready.some(s=>s.id===selectedSong?.id))select.value=selectedSong.id;const open=document.createElement('button');open.textContent='打开校准';open.onclick=async()=>{const song=ready.find(s=>s.id===select.value);box.close();await openManualEditor(song);const panel=manualDialog.querySelector('[data-text-panel]');if(panel){panel.open=true;panel.querySelector('textarea').focus()}};const close=document.createElement('button');close.textContent='取消';close.onclick=()=>box.close();box.append(title,select,open,close);box.onclose=()=>box.remove();document.body.append(box);box.showModal()};

refreshLibrary();setInterval(refreshLibrary,15000);
