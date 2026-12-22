'use strict';
const IS_TEACHER_MODE=(()=>{
 const isLocal=location.protocol==='file:'||['127.0.0.1','localhost','::1','[::1]'].includes(location.hostname);
 if(!isLocal)return false;
 const ua=navigator.userAgent||'';
 const isMobileUA=/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|MicroMessenger|WeChat/i.test(ua);
 const isIpadDesktopUA=/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1;
 const isTouchNarrow=(navigator.maxTouchPoints>0||'ontouchstart'in window)&&window.innerWidth<=1024;
 return !isMobileUA&&!isIpadDesktopUA&&!isTouchNarrow;
})();
window.IS_TEACHER_MODE=IS_TEACHER_MODE;
document.body.classList.toggle('is-readonly',!IS_TEACHER_MODE);
let ownerAccess=false,builtinHidden=false,builtinLabel='';
let managementMode='',managementBusy=false;const selection=new Set();
let firstTitle=document.querySelector('header h1').textContent;
const originalScores=$('scores').innerHTML;
let selectedSong=null,lyricRows=[],librarySongs=[],activeLyric=-1,scoreMode=false,initialSongLoaded=false;
const importButton=document.createElement('button');importButton.className='import-button';importButton.textContent='＋ 导入新歌（简谱 + 视频）';importButton.hidden=true;document.querySelector('aside .song').after(importButton);
const songList=document.createElement('div');songList.className='library-list';importButton.after(songList);
const dialog=document.createElement('dialog');dialog.className='import-dialog';dialog.innerHTML=`<form method="dialog"><button class="close-dialog" aria-label="关闭">×</button></form><h2>导入一首新歌</h2><p>拖入 MV，自动分离伴奏与真人导唱、识别歌词时间，并将你上传的谱面图片合成独立 PDF。</p><p class="hint">请同时选择谱面图片。图片合成独立原谱 PDF，歌词匹配用于生成跟随指示条，结果需核对。</p><label class="drop-zone" tabindex="0">将视频拖到这里，或点击选择<input id="mvUpload" type="file" accept="video/*,.mp4,.mkv,.mov,.webm" hidden></label><label>曲目名称<input id="newSongTitle" maxlength="100" placeholder="自动使用文件名"></label><p id="importProgress" role="status">视频保留在本机。首次使用会下载识别模型，处理可能需要数分钟。</p><button id="beginImport" type="button" disabled>开始生成</button>`;document.body.append(dialog);
let picked=null,pickedPhotos=[],pickedOriginalPdf=null,importId='',soloDocConverting=false;let transferring=false;const importMeter=document.createElement('progress');importMeter.max=100;importMeter.value=0;importMeter.setAttribute('aria-label','导入进度');importMeter.style.width='100%';$('importProgress').before(importMeter);function importPercent(value,text){importMeter.value=value;$('importProgress').textContent=text+' · '+Math.round(value)+'%';}
function uploadWithProgress(url,file,onProgress){return new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('POST',url);xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.upload.onprogress=e=>{if(e.lengthComputable){if(onProgress)onProgress(e.loaded/e.total*100);else importPercent(e.loaded/e.total*100,'上传文件')}};xhr.onerror=()=>reject(Error('上传连接中断，请重试'));xhr.onload=()=>{let data;try{data=JSON.parse(xhr.responseText)}catch{return reject(Error('上传响应异常'))}if(xhr.status<200||xhr.status>=300)return reject(Error(data.error||'上传失败'));resolve(data)};xhr.send(file)})}

window.TJ_SCORE_ACCEPT='image/jpeg,image/png,image/webp,application/pdf,.pdf,.docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword';
window.tjIsScoreImage=f=>!!f&&(/^image\/(jpeg|png|webp)$/i.test(f.type)||/\.(jpe?g|png|webp)$/i.test(f.name||''));
window.tjIsScorePdf=f=>!!f&&(f.type==='application/pdf'||/\.pdf$/i.test(f.name||''));
window.tjIsScoreWord=f=>!!f&&/\.(docx|doc)$/i.test(f.name||'');
window.tjConvertScoreDoc=async function(file,{maxPages=30,onStatus}={}){
 const isWord=window.tjIsScoreWord(file);
 if(!file||!file.size)throw Error('所选文档为空');
 if(file.size>60*1024*1024)throw Error('文档大小不能超过 60 MB');
 if(typeof onStatus==='function')onStatus(isWord?'正在转换 Word 简谱，请稍候…':'正在解析 PDF 简谱页面，请稍候…');
 const res=await fetch(`/api/admin/convert-score-doc?name=${encodeURIComponent(file.name||(isWord?'score.docx':'score.pdf'))}&maxPages=${maxPages}`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
 const data=await res.json().catch(()=>({}));
 if(!res.ok||!data.ok)throw Error(data.error||(isWord?'Word 简谱转换失败':'PDF 简谱解析失败'));
 try{
  const pages=[];
  for(let i=0;i<data.pages.length;i++){
   const p=data.pages[i];
   if(typeof onStatus==='function')onStatus(isWord?`正在加载转换后的简谱第 ${i+1} / ${data.pages.length} 页…`:`正在加载 PDF 第 ${i+1} / ${data.pages.length} 页…`);
   const r=await fetch(p.url,{cache:'no-store'});
   if(!r.ok)throw Error(`读取第 ${i+1} 页简谱失败`);
   const blob=await r.blob();
   pages.push(new File([blob],p.name||`page-${i+1}.jpg`,{type:'image/jpeg'}));
  }
  let pdfFile=null;
  if(data.hasPdf&&data.pdfUrl){
   const pr=await fetch(data.pdfUrl,{cache:'no-store'});
   if(pr.ok){const pblob=await pr.blob();pdfFile=new File([pblob],data.pdfName||'score.pdf',{type:'application/pdf'});}
  }
  return {pages,pdfFile,sourceType:data.sourceType,engine:data.engine};
 }finally{
  if(data.token)fetch(`/api/admin/convert-score-doc?token=${encodeURIComponent(data.token)}`,{method:'DELETE'}).catch(()=>{});
 }
};

const photoLabel=document.createElement('div');photoLabel.className='photo-label';photoLabel.textContent='简谱文件（支持图片 JPG/PNG/WebP、PDF 或 Word，最多20页）';
const soloPagesMgr=document.createElement('div');soloPagesMgr.className='ch-pages-manager';soloPagesMgr.hidden=true;
const photoDrop=document.createElement('label');photoDrop.className='drop-zone photo-drop-zone';photoDrop.tabIndex=0;
const photoDropText=document.createTextNode('将简谱图片、PDF 或 Word（.docx/.doc）拖到这里，或点击选择（支持末尾追加）');
const photoInput=document.createElement('input');photoInput.type='file';photoInput.accept=window.TJ_SCORE_ACCEPT;photoInput.multiple=true;photoInput.id='scorePhotos';photoInput.hidden=true;
photoDrop.append(photoDropText,photoInput);
$('newSongTitle').parentElement.after(photoLabel,soloPagesMgr,photoDrop);
function renderSoloImportPages(){
 soloPagesMgr.replaceChildren();
 if(!pickedPhotos.length){
  soloPagesMgr.hidden=true;
  photoDropText.textContent='将简谱图片、PDF 或 Word（.docx/.doc）拖到这里，或点击选择（支持末尾追加）';
  photoDrop.classList.remove('has-files');
  return;
 }
 soloPagesMgr.hidden=false;
 photoDrop.classList.add('has-files');
 photoDropText.textContent=`已选 ${pickedPhotos.length} 页简谱${pickedOriginalPdf?'（已关联原谱 PDF）':''} · 继续拖入可追加到末尾`;
 const grid=document.createElement('div');grid.className='ch-pages-grid';
 pickedPhotos.forEach((item,idx)=>{
  const card=document.createElement('div');card.className='ch-page-thumb-card';
  const prev=document.createElement('div');prev.className='ch-page-thumb-preview';
  const img=document.createElement('img');img.src=item.previewUrl;img.alt=`第 ${idx+1} 页`;prev.append(img);
  const meta=document.createElement('div');meta.className='ch-page-thumb-meta';meta.textContent=`第 ${idx+1} 页 · ${item.file.name}`;meta.title=item.file.name;
  const actions=document.createElement('div');actions.className='ch-page-thumb-actions';
  for(const [label,title,offset] of [['↑','上移一页',-1],['↓','下移一页',1],['×','删除此页',0]]){
   const btn=document.createElement('button');btn.type='button';btn.className='btn-secondary ch-pg-btn'+(offset===0?' is-danger':'');
   btn.textContent=label;btn.title=title;btn.disabled=soloDocConverting||(offset===-1&&idx===0)||(offset===1&&idx===pickedPhotos.length-1);
   btn.onclick=()=>{
    pickedOriginalPdf=null;
    if(offset===0){const [removed]=pickedPhotos.splice(idx,1);if(removed?.previewUrl)try{URL.revokeObjectURL(removed.previewUrl)}catch{}}
    else [pickedPhotos[idx],pickedPhotos[idx+offset]]=[pickedPhotos[idx+offset],pickedPhotos[idx]];
    renderSoloImportPages();
   };
   actions.append(btn);
  }
  card.append(prev,meta,actions);grid.append(card);
 });
 soloPagesMgr.append(grid);
}
importButton.onclick=()=>{if(!IS_TEACHER_MODE||!ownerAccess)return;dialog.showModal();};
const drop=document.querySelector('.drop-zone');
function pick(file){if(!file)return;if(file.size>500*1024*1024){$('importProgress').textContent='请选择 500 MB 以内的视频';return}picked=file;$('newSongTitle').value=file.name.replace(/\.[^.]+$/,'');drop.firstChild.textContent=file.name;drop.classList.add('has-files');$('beginImport').disabled=false}
async function pickPhotos(fileList){
 if(soloDocConverting)return;
 const files=Array.from(fileList||[]);
 if(!files.length)return;
 const imgs=files.filter(window.tjIsScoreImage);
 const docs=files.filter(f=>window.tjIsScorePdf(f)||window.tjIsScoreWord(f));
 if(!imgs.length&&!docs.length){$('importProgress').textContent='仅支持 JPG、PNG、WebP 图片、PDF 或 Word（.docx / .doc）简谱文件';return}
 if(imgs.some(f=>f.size>20*1024*1024)){$('importProgress').textContent='每张图片需要小于 20 MB';return}
 const wasEmpty=pickedPhotos.length===0;
 if(imgs.length){
  if(pickedPhotos.length+imgs.length>20){$('importProgress').textContent='简谱最多支持 20 页';return}
  pickedOriginalPdf=null;
  imgs.forEach(f=>pickedPhotos.push({file:f,previewUrl:URL.createObjectURL(f)}));
  renderSoloImportPages();
 }
 if(docs.length){
  soloDocConverting=true;$('beginImport').disabled=true;
  try{
   for(const doc of docs){
    const remain=20-pickedPhotos.length;
    if(remain<=0){$('importProgress').textContent='简谱已达 20 页上限';break}
    const res=await window.tjConvertScoreDoc(doc,{maxPages:remain,onStatus:msg=>{$('importProgress').textContent=msg;}});
    res.pages.forEach(f=>pickedPhotos.push({file:f,previewUrl:URL.createObjectURL(f)}));
    if(wasEmpty&&!imgs.length&&docs.length===1&&res.pdfFile)pickedOriginalPdf=res.pdfFile;
    else pickedOriginalPdf=null;
    if(!$('newSongTitle').value.trim()) $('newSongTitle').value=doc.name.replace(/\.[^.]+$/,'');
    renderSoloImportPages();
    $('importProgress').textContent=`已解析 ${res.pages.length} 页简谱${pickedOriginalPdf?'，并已保留原谱 PDF':''}，可调序、删页或继续追加。`;
   }
  }catch(err){
   $('importProgress').textContent=err.message||'文档转换失败';
  }finally{
   soloDocConverting=false;$('beginImport').disabled=!picked;renderSoloImportPages();
  }
 }
}
$('mvUpload').onchange=()=>{pick($('mvUpload').files[0]);$('mvUpload').value='';};
photoInput.onchange=()=>{pickPhotos(photoInput.files);photoInput.value='';};
drop.ondragover=e=>{e.preventDefault();drop.classList.add('dragging')};drop.ondragleave=e=>{if(!drop.contains(e.relatedTarget))drop.classList.remove('dragging')};drop.ondrop=e=>{e.preventDefault();drop.classList.remove('dragging');pick(e.dataTransfer.files[0])};drop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('mvUpload').click()}};
photoDrop.ondragover=e=>{e.preventDefault();photoDrop.classList.add('dragging')};photoDrop.ondragleave=e=>{if(!photoDrop.contains(e.relatedTarget))photoDrop.classList.remove('dragging')};photoDrop.ondrop=e=>{e.preventDefault();photoDrop.classList.remove('dragging');pickPhotos(e.dataTransfer.files)};photoDrop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();photoInput.click()}};
$('beginImport').onclick=async()=>{if(!IS_TEACHER_MODE||!ownerAccess||!picked||soloDocConverting)return;const photos=pickedPhotos.map(x=>x.file);if(!photos.length||photos.length>20){$('importProgress').textContent='请先选择1至20页简谱（支持图片、PDF 或 Word）';return}if(photos.some(f=>f.size>20*1024*1024)){$('importProgress').textContent='每页图片需要小于 20 MB';return}$('beginImport').disabled=true;importId='song-'+Date.now();try{for(let i=0;i<photos.length;i++){$('importProgress').textContent=`正在保存原谱第 ${i+1} / ${photos.length} 页`;const r=await fetch(`/api/image?id=${importId}&index=${i+1}`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:photos[i]});if(!r.ok)throw Error((await r.json()).error)}if(pickedOriginalPdf){$('importProgress').textContent='正在保存原谱 PDF…';const pr=await fetch(`/api/score-pdf?id=${importId}`,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:pickedOriginalPdf});if(!pr.ok)throw Error((await pr.json()).error||'原谱 PDF 保存失败')}$('importProgress').textContent='正在传入 MV，请勿关闭网页…';transferring=true;try{await uploadWithProgress('/api/import?id='+importId+'&title='+encodeURIComponent($('newSongTitle').value.trim()||picked.name),picked);}finally{transferring=false;}importPercent(0,'上传完成，正在分离伴奏与导唱…');$('importProgress').textContent='已接收，正在后台分轨与合成原谱，完成后点「制作跟谱」即可切分小节。';pickedPhotos.forEach(x=>{if(x.previewUrl)try{URL.revokeObjectURL(x.previewUrl)}catch{}});pickedPhotos=[];pickedOriginalPdf=null;renderSoloImportPages();await refreshLibrary()}catch(e){$('importProgress').textContent=e.message;$('beginImport').disabled=false}};

const managementBar=document.createElement('section');managementBar.className='library-management';managementBar.hidden=true;managementBar.setAttribute('aria-label','曲目管理');
managementBar.innerHTML='<div class="management-modes"><button type="button" data-mode="rename">改名</button><button type="button" data-mode="delete">删除</button><button type="button" data-mode="replace">修改素材</button></div><div class="management-selection" hidden><p role="status"></p><div><button type="button" data-action="all">全选</button><button type="button" data-action="apply">下一步</button><button type="button" data-action="cancel">取消</button></div></div>';
document.querySelector('aside .label').after(managementBar);
const builtinCheckbox=document.createElement('label');builtinCheckbox.className='song-select builtin-select';builtinCheckbox.hidden=true;const builtinInput=document.createElement('input');builtinInput.type='checkbox';builtinInput.setAttribute('aria-label','选择内置曲目');builtinCheckbox.append(builtinInput,document.createTextNode('选择'));document.querySelector('aside > .song').before(builtinCheckbox);builtinInput.onchange=()=>toggleSelection('builtin',builtinInput.checked);
function manageableSongs(){return [...(!builtinHidden?[{id:'builtin',title:firstTitle,displayLabel:builtinLabel}]:[]),...librarySongs.map((s,i)=>({...s,displayLabel:s.displayLabel??('曲目 '+(i+2))}))];}
function canManage(song){if(!song||['uploading','processing','promoting'].includes(song.replacement?.status))return false;if(['replace','manual'].includes(managementMode)&&song.id==='builtin')return false;return song.id==='builtin'||(['ready','failed'].includes(song.state)&&song.alignmentState!=='processing');}
function toggleSelection(id,checked){if(checked)selection.add(id);else selection.delete(id);renderManagement();}
function addSelection(entry,id,title){const label=document.createElement('label');label.className='song-select';label.hidden=!managementMode;const input=document.createElement('input');input.type='checkbox';input.dataset.songId=id;input.checked=selection.has(id);input.disabled=managementBusy||!canManage(librarySongs.find(s=>s.id===id));input.setAttribute('aria-label','选择 '+title);input.onchange=()=>toggleSelection(id,input.checked);label.append(input);entry.prepend(label);entry.classList.toggle('selecting',!!managementMode);}
function renderManagement(){const valid=new Set(manageableSongs().filter(canManage).map(s=>s.id));for(const id of selection)if(!valid.has(id))selection.delete(id);managementBar.querySelector('.management-selection').hidden=!managementMode;managementBar.querySelector('p').textContent=`已选 ${selection.size} 首 · ${managementMode==='delete'?'删除后可在回收区恢复':managementMode==='manual'?'一次选一首，录制局部人工路径':managementMode==='replace'?'一次选择一首，替换后自动重新对齐':'可分别修改编号文字与曲名'}`;managementBar.querySelectorAll('[data-mode]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.mode===managementMode));b.disabled=managementBusy});managementBar.querySelector('[data-action="apply"]').textContent=managementMode==='delete'?'删除所选':managementMode==='manual'?'打开人工校准':managementMode==='replace'?'打开素材修改':'修改所选';managementBar.querySelector('[data-action="apply"]').disabled=!selection.size||managementBusy||(['replace','manual'].includes(managementMode)&&selection.size!==1);managementBar.querySelectorAll('[data-action]').forEach(b=>{if(b.dataset.action!=='apply')b.disabled=managementBusy});builtinCheckbox.hidden=!ownerAccess||!managementMode||builtinHidden;builtinInput.checked=selection.has('builtin');builtinInput.disabled=managementBusy;document.querySelectorAll('.library-entry').forEach(entry=>{entry.classList.toggle('selecting',!!managementMode);const label=entry.querySelector('.song-select');if(label)label.hidden=!managementMode;const input=label?.querySelector('input');if(input){input.checked=selection.has(input.dataset.songId);input.disabled=managementBusy||!canManage(librarySongs.find(s=>s.id===input.dataset.songId))}});}
managementBar.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
 const activeChorus=typeof window.tjGetActiveChorusSong==='function'?window.tjGetActiveChorusSong():null;
 if(activeChorus&&IS_TEACHER_MODE&&ownerAccess){
  managementMode='';selection.clear();renderManagement();
  if(b.dataset.mode==='replace'){
   if(typeof window.tjOpenChorusEditModal==='function')window.tjOpenChorusEditModal(activeChorus);
   return;
  }
  if(b.dataset.mode==='rename'){
   renameDialog.replaceChildren();
   const form=document.createElement('form');
   const h2=document.createElement('h2');h2.textContent=`改名 · 合唱曲目《${activeChorus.title}》`;
   const hint=document.createElement('p');hint.className='hint';hint.textContent='当前操作对象为合唱曲目（不会影响上方单声部曲库）。';
   const titleLbl=document.createElement('label');titleLbl.textContent='合唱曲目名称';
   const titleInp=document.createElement('input');titleInp.type='text';titleInp.maxLength=100;titleInp.required=true;titleInp.value=activeChorus.title||'';
   titleLbl.append(titleInp);
   const subLbl=document.createElement('label');subLbl.textContent='副标题（选填）';
   const subInp=document.createElement('input');subInp.type='text';subInp.maxLength=80;subInp.value=activeChorus.subtitle||'';
   subLbl.append(subInp);
   const msg=document.createElement('p');msg.setAttribute('role','alert');
   const save=document.createElement('button');save.type='submit';save.textContent='保存修改';
   const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消';cancel.onclick=()=>renameDialog.close();
   form.append(h2,hint,titleLbl,subLbl,msg,save,cancel);
   form.onsubmit=async e=>{
    e.preventDefault();save.disabled=cancel.disabled=true;msg.textContent='';
    try{
     const r=await fetch('/api/admin/chorus/rename',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:activeChorus.id,title:titleInp.value,subtitle:subInp.value})});
     const d=await r.json();if(!r.ok)throw Error(d.error||'改名失败');
     renameDialog.close();
     if(typeof window.tjOnChorusRenamed==='function')await window.tjOnChorusRenamed(d.song);
     status(`合唱曲目《${d.song.title}》已改名，已标记待同步。`);
    }catch(err){msg.textContent=err.message;save.disabled=cancel.disabled=false;}
   };
   renameDialog.append(form);renameDialog.showModal();
   return;
  }
  if(b.dataset.mode==='delete'){
   renameDialog.replaceChildren();
   const h2=document.createElement('h2');h2.textContent=`删除合唱曲目《${activeChorus.title}》？`;
   const hint=document.createElement('p');hint.textContent='确认后将把该合唱曲目移入「回收区」，以后可以随时恢复；仅在回收区执行「彻底删除」时才会清理本地简谱图片、跟谱数据和音频文件。';
   const msg=document.createElement('p');msg.setAttribute('role','alert');
   const confirmBtn=document.createElement('button');confirmBtn.textContent='确认移入回收区';
   const cancel=document.createElement('button');cancel.textContent='取消';cancel.onclick=()=>renameDialog.close();
   confirmBtn.onclick=async()=>{
    confirmBtn.disabled=cancel.disabled=true;msg.textContent='';
    try{
     if(typeof window.tjLeaveChorus==='function')window.tjLeaveChorus();
     pause();$('reference').pause();
     const r=await fetch('/api/admin/chorus/song?id='+encodeURIComponent(activeChorus.id),{method:'DELETE'});
     const d=await r.json();if(!r.ok)throw Error(d.error||'删除失败');
     renameDialog.close();
     if(typeof window.tjRefreshChorusCatalog==='function')await window.tjRefreshChorusCatalog();
     resetTracks();selectedSong=null;initialSongLoaded=false;
     await refreshLibrary();
     status(`合唱曲目《${activeChorus.title}》已移入回收区，请点击「公网同步」更新公开课堂。`);
    }catch(err){msg.textContent=err.message;confirmBtn.disabled=cancel.disabled=false;}
   };
   renameDialog.append(h2,hint,msg,confirmBtn,cancel);renameDialog.showModal();
   return;
  }
 }
 managementMode=managementMode===b.dataset.mode?'':b.dataset.mode;selection.clear();refreshLibrary();renderManagement();
});
managementBar.querySelector('[data-action="cancel"]').onclick=()=>{managementMode='';selection.clear();renderManagement()};
managementBar.querySelector('[data-action="all"]').onclick=()=>{const songs=manageableSongs().filter(canManage);if(songs.every(s=>selection.has(s.id)))selection.clear();else songs.forEach(s=>selection.add(s.id));renderManagement()};
const renameDialog=document.createElement('dialog');renameDialog.className='import-dialog batch-rename-dialog';document.body.append(renameDialog);
async function batchManage(action,items){if(!IS_TEACHER_MODE)return false;managementBusy=true;renderManagement();try{const response=await fetch('/api/admin/songs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,items})});const data=await response.json();if(!response.ok)throw Error(data.error);if(action==='delete'&&items.some(item=>item.id===selectedSong?.id)){resetTracks();selectedSong=null;initialSongLoaded=false}if(action==='rename'){const renamed=items.find(item=>item.id===selectedSong?.id);if(renamed){selectedSong.title=renamed.title.trim();document.querySelector('header h1').textContent=selectedSong.title;}}renameDialog.close();managementMode='';selection.clear();await refreshLibrary();status(action==='delete'?'所选曲目已移入回收区，请点击「公网同步」更新公开课堂。':'编号文字与曲名已保存，请点击「公网同步」发布到公开课堂。原谱印刷标题保留。');return true}catch(error){status(error.message);const message=renameDialog.querySelector('[role="alert"]');if(message)message.textContent=error.message;return false}finally{managementBusy=false;renderManagement()}}
managementBar.querySelector('[data-action="apply"]').onclick=()=>{const songs=manageableSongs().filter(s=>selection.has(s.id));if(!songs.length)return;if(managementMode==='manual'){if(songs.length===1)openManualEditor(songs[0]);return}if(managementMode==='replace'){if(songs.length===1)openMaterials(songs[0]);return}if(managementMode==='delete'){renameDialog.replaceChildren();const heading=document.createElement('h2');heading.textContent=`删除 ${songs.length} 首曲目？`;const hint=document.createElement('p');hint.textContent='确认后移入回收区，并自动更新公开课堂；以后可以恢复。';const list=document.createElement('ul');songs.forEach(song=>{const item=document.createElement('li');item.textContent=song.title;list.append(item)});const message=document.createElement('p');message.setAttribute('role','alert');const confirmDelete=document.createElement('button');confirmDelete.textContent='确认移入回收区';const cancel=document.createElement('button');cancel.textContent='取消';cancel.onclick=()=>renameDialog.close();confirmDelete.onclick=async()=>{confirmDelete.disabled=cancel.disabled=true;if(songs.some(s=>s.id===selectedSong?.id)){pause();$('reference').pause()}await batchManage('delete',songs.map(s=>({id:s.id})));confirmDelete.disabled=cancel.disabled=false};renameDialog.append(heading,hint,list,message,confirmDelete,cancel);renameDialog.showModal();return}renameDialog.replaceChildren();const form=document.createElement('form');const title=document.createElement('h2');title.textContent=`改名 · ${songs.length} 首`;form.append(title);const fields=songs.map(song=>{const field=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=song.title;field.append(legend);const inputs={id:song.id};for(const [key,label,value,max] of [['displayLabel','编号文字（可清空，如“曲目 2”）',song.displayLabel,40],['title','曲目名称',song.title,100]]){const row=document.createElement('label'),input=document.createElement('input');row.textContent=label;input.type='text';input.maxLength=max;input.value=value||'';input.required=key==='title';row.append(input);field.append(row);inputs[key]=input}form.append(field);return inputs});const message=document.createElement('p');message.setAttribute('role','alert');const save=document.createElement('button');save.type='submit';save.textContent='保存全部';const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消';cancel.onclick=()=>renameDialog.close();form.append(message,save,cancel);form.onsubmit=async e=>{e.preventDefault();save.disabled=cancel.disabled=true;await batchManage('rename',fields.map(f=>({id:f.id,title:f.title.value,displayLabel:f.displayLabel.value})));save.disabled=cancel.disabled=false};renameDialog.append(form);renameDialog.showModal();};
renameDialog.addEventListener('cancel',e=>{if(managementBusy)e.preventDefault()});
let lastLibrarySignature='';
function updateActiveSongHighlight(){
 const activeChorus=typeof window.tjGetActiveChorusSong==='function'?window.tjGetActiveChorusSong():null;
 const activeId=activeChorus?'':(selectedSong?.id||'');
 document.querySelectorAll('aside > .song[data-song-id], .library-list .song[data-song-id]').forEach(btn=>{
  btn.classList.toggle('is-active',!!activeId&&btn.dataset.songId===activeId);
 });
 document.querySelectorAll('.chorus-list .song[data-chorus-id]').forEach(btn=>{
  btn.classList.toggle('is-active',!!activeChorus&&btn.dataset.chorusId===activeChorus.id);
 });
 const total=(builtinHidden?0:1)+librarySongs.filter(s=>ownerAccess||s.state==='ready').length;
 const labelEl=document.querySelector('aside .label');
 if(labelEl)labelEl.textContent=`曲目列表 · ${String(total).padStart(2,'0')}`;
}
window.tjClearSoloSelection=function(){
 resetTracks();
 selectedSong=null;
 managementMode='';
 selection.clear();
 renderManagement();
 updateActiveSongHighlight();
};
window.tjUpdateSidebarHighlight=updateActiveSongHighlight;
async function refreshLibrary(){try{const [stateResponse,r]=await Promise.all([fetch('library-state.json?v='+Date.now(),{cache:'no-store'}),fetch('catalog.json?v='+Date.now(),{cache:'no-store'})]);if(stateResponse.ok){const state=await stateResponse.json();builtinHidden=!!state.builtinHidden;builtinLabel=state.builtinLabel||'';if(state.builtinTitle){firstTitle=state.builtinTitle;document.querySelector('aside > .song').firstChild.textContent=firstTitle+' ';if(selectedSong?.id==='builtin')document.querySelector('header h1').textContent=firstTitle;}document.querySelector('aside > .song').firstChild.textContent=(builtinLabel?builtinLabel+' · ':'')+firstTitle+' ';document.querySelector('aside > .song').hidden=builtinHidden;}if(!r.ok)return;librarySongs=await r.json();if(!initialSongLoaded){initialSongLoaded=true;const targetSongId=new URLSearchParams(location.search).get('song');const linked=targetSongId&&librarySongs.find(s=>s.id===targetSongId&&s.state==='ready');if(linked)loadSong(linked);else if(librarySongs.some(s=>s.state==='ready'))loadSong(librarySongs.find(s=>s.state==='ready'));else if(!builtinHidden)loadSong({id:'builtin',title:firstTitle,base:'assets/',reference:'assets/mv-reference.m4a'});else emptyLibrary()}const sig=JSON.stringify({owner:ownerAccess,mode:managementMode,builtinHidden,builtinLabel,firstTitle,songs:librarySongs.map(s=>[s.id,s.title,s.displayLabel,s.state,s.stage,s.progress,s.alignmentState,s.manualRangeCount,s.mediaRevision,s.materialUpdatedAt,s.cloudSync,s.cloudMessage,s.replacement?.status,s.replacement?.progress])});if(sig!==lastLibrarySignature){lastLibrarySignature=sig;songList.replaceChildren();librarySongs.forEach((song,i)=>{const b=document.createElement('button');b.className='song';b.dataset.songId=song.id;const row=document.createElement('span');row.className='song-row';const title=document.createElement('span');title.className='song-title';title.textContent=`${song.displayLabel??('曲目 '+(i+2))}${(song.displayLabel??('曲目 '+(i+2)))?' · ':''}${song.title}`;row.append(title);if(ownerAccess){const dot=document.createElement('i');const syncState=song.state!=='ready'||song.alignmentState==='processing'||song.cloudSync==='uploading'||song.cloudSync==='pending'?'syncing':song.cloudSync==='synced'?'synced':'error';dot.className='sync-dot is-'+syncState;dot.title=song.state!=='ready'?(song.stage||'处理中'):song.alignmentState==='processing'?'正在重新对齐':song.cloudSync==='synced'?'已同步上线':(song.cloudMessage||'同步待重试');row.append(dot);}b.append(row);if(ownerAccess&&(song.state!=='ready'||song.alignmentState==='processing'||song.replacement)){const sub=document.createElement('small');sub.textContent=song.state!=='ready'?(song.stage||'处理中…'):song.alignmentState==='processing'?'正在重新对齐…':(song.replacement.message+(song.replacement.status==='processing'?' ('+song.replacement.progress+'%)':''));b.append(sub);}b.disabled=song.state!=='ready';b.onclick=()=>loadSong(song);const entry=document.createElement('div');entry.className='library-entry';entry.append(b);if(ownerAccess&&song.replacement&&['uploading','processing','failed'].includes(song.replacement.status)){const details=document.createElement('button');details.className='delete-song';details.textContent='查看素材更新';details.onclick=()=>openMaterials(song);entry.append(details)}addSelection(entry,song.id,song.title);songList.append(entry)});renderManagement();}updateActiveSongHighlight();observeMaterialUpdates();if(!manualEditorOpen&&selectedSong){const current=librarySongs.find(s=>s.id===selectedSong.id);if(current&&(current.manualFollowRevision||0)!==(selectedSong.manualFollowRevision||0)){selectedSong.manualFollowRevision=current.manualFollowRevision;readManualForSong(current);}}const current=librarySongs.find(s=>s.id===importId);if(current&&!transferring)importPercent(current.progress||0,current.stage+'（处理阶段估算）');const running=librarySongs.find(s=>s.state==='processing');if(!current&&!transferring&&running)$('importProgress').textContent=running.stage;}catch{}}
function resetTracks(){if(typeof window.tjRevokeAudioBlobs==='function')window.tjRevokeAudioBlobs();bufferProgress.reset();seekController.cancel();seekEpoch++;dragging=false;previewTime=null;pause();$('reference').pause();if(typeof window.tjResetABLoop==='function')window.tjResetABLoop();audios.forEach(a=>{a.removeAttribute('src');delete a.dataset.pendingSrc;delete a.dataset.originSrc;a.playbackRate=1});events=[];activeManual=null;activeTimeline=null;activeGrid=null;activeBeats=[];lastNote=-1;lastFollowLine='';lastGridRow=-1;pitchCandidates=[];duration=0;$('seek').disabled=true;$('play').disabled=true;activeLyric=-1;$('speed').value='1';$('bg').value='100';$('vg').value='50';volume();}
const songMapCache=new Map(),songManualCache=new Map(),songTimelineCache=new Map(),songGridCache=new Map();
window.tjClearSongMemoryCaches=function(songId){
 if(!songId)return;
 const needle='/'+songId+'/';
 for(const cache of [songMapCache,songManualCache,songTimelineCache,songGridCache]){
  for(const key of Array.from(cache.keys())){
   if(key.includes(needle))cache.delete(key);
  }
 }
};
const gridStudioBtn=document.createElement('button');gridStudioBtn.id='gridStudioBtn';gridStudioBtn.type='button';gridStudioBtn.className='btn-secondary teacher-only';gridStudioBtn.textContent='制作跟谱';gridStudioBtn.hidden=true;gridStudioBtn.onclick=()=>{if(!IS_TEACHER_MODE)return;const target=(typeof window.tjGetActiveChorusSong==='function'&&window.tjGetActiveChorusSong())||selectedSong;if(ownerAccess&&target&&typeof window.openGridStudio==='function')window.openGridStudio(target);};document.querySelector('.header-actions')?.prepend(gridStudioBtn);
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
 if(typeof window.tjRefreshOfflineButton==='function')window.tjRefreshOfflineButton(song);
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
 if(typeof window.tjLeaveChorus==='function')window.tjLeaveChorus();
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
 const songCached=typeof window.tjIsSongCached==='function'&&window.tjIsSongCached(song.id);
 const fastFetch=(u,o)=>songCached&&typeof window.tjCachedFetch==='function'?window.tjCachedFetch(u,o):fetch(u,o);
 const gridRev=song.gridTimelineRevision||'';
 const gridUrl=base+'grid-timeline.json'+(gridRev?'?v='+gridRev:'');
 const gridRequest=(!ownerAccess&&songGridCache.has(gridUrl))?Promise.resolve(songGridCache.get(gridUrl)):fastFetch(gridUrl,{cache:'no-cache'})
  .then(response=>response.ok?response.json():null).catch(()=>null).then(raw=>{
   let chosen=raw;
   if(ownerAccess){
    try{
     const lsRaw=localStorage.getItem('tj_grid_timeline_'+song.id);
     if(lsRaw){
      const parsed=JSON.parse(lsRaw);
      if(parsed&&(!chosen||(Number(parsed.savedAt)||0)>=(Number(chosen.savedAt)||0)))chosen=parsed;
     }
    }catch{}
   }
   const norm=chosen&&typeof GridSweepEngine!=='undefined'?GridSweepEngine.normalize(chosen):null;
   if(norm&&norm.measures.length&&norm.timeline.length){if(!ownerAccess)songGridCache.set(gridUrl,norm);return norm;}
   return null;
  });
 const mapUrl=versionedUrl(base+'score-map.json'+(song.scoreRevision?'?v='+song.scoreRevision:''),song);
 const mapRequest=songMapCache.has(mapUrl)?Promise.resolve(songMapCache.get(mapUrl)):fastFetch(mapUrl,{cache:'no-cache'})
  .then(response=>response.ok?response.json():null).then(data=>{if(data)songMapCache.set(mapUrl,data);return data;}).catch(()=>null);
 const timelineRev=song.timelineRevision||song.scoreRevision||'';
 const timelineUrl=base+'timeline.json'+(timelineRev?'?v='+timelineRev:'');
 const timelineRequest=(!ownerAccess&&songTimelineCache.has(timelineUrl))?Promise.resolve(songTimelineCache.get(timelineUrl)):fastFetch(timelineUrl,{cache:'no-cache'})
  .then(response=>response.ok?response.json():null).then(raw=>{const norm=raw&&typeof TimelineEngine!=='undefined'?TimelineEngine.normalize(raw):null;if(norm&&norm.timed.length>=2){if(!ownerAccess)songTimelineCache.set(timelineUrl,norm);return norm;}return null;}).catch(()=>null);
 let mapUnavailable=false;
 fetchManualForSong(song).then(data=>{
  if(version!==songLoadVersion||selectedSong?.id!==song.id)return;
  activeManual=data;
  if(data&&!scoreMode&&mapUnavailable)renderManualFallback(song);
 });
 try{
 const [grid,timeline,map]=await Promise.all([gridRequest,timelineRequest,mapRequest]);
 if(version!==songLoadVersion||selectedSong?.id!==song.id)return;
 if(grid&&grid.measures.length&&grid.timeline.length){
  activeGrid=grid;
  if(typeof window.tjSetGridCursorMode==='function')window.tjSetGridCursorMode('highlight');
  scoreMode=true;
  activeBeats=[];
  $('scores').dataset.mode='grid_timeline';
  const pdfLink=document.querySelector('header a');if(pdfLink){pdfLink.href=versionedUrl(base+'score.pdf',song);pdfLink.textContent='原谱 PDF ↗';}
  $('scores').replaceChildren();
  const pages=grid.images.length?grid.images:(map?.pages?.length?map.pages:(song.id==='builtin'?['score-1.jpg','score-2.jpg']:['page-1.jpg']));
  if(grid.perPage){
   pages.forEach((name,i)=>{
    const page=document.createElement('div');
    page.className='page';
    page.dataset.page=String(i+1);
    const img=i===0&&previewImage&&name===firstPage?previewImage:scoreImage(base,name,song,i);
    const notes=document.createElement('div');notes.className='notes';
    const sweep=document.createElement('div');sweep.className='grid-sweep-block';sweep.hidden=true;
    page.append(img,notes,sweep);
    $('scores').append(page);
   });
  }else{
   const stage=document.createElement('div');
   stage.className='page grid-score-stage';
   stage.dataset.page='1';
   const stitched=document.createElement('div');
   stitched.className='grid-stitched-images';
   pages.forEach((name,i)=>{
    const img=i===0&&previewImage&&name===firstPage?previewImage:scoreImage(base,name,song,i);
    stitched.append(img);
   });
   const notes=document.createElement('div');notes.className='notes';
   const sweep=document.createElement('div');sweep.className='grid-sweep-block';sweep.hidden=true;
   stage.append(stitched,notes,sweep);
   $('scores').append(stage);
  }
  events=GridSweepEngine.segments(grid,duration);
  events.forEach((seg,i)=>{
   const pageEl=$('scores').querySelector(`.page[data-page="${seg.page}"] .notes`);
   if(!pageEl)return;
   const b=document.createElement('button');
   b.className='note';b.dataset.index=i;
   b.style.cssText=`left:${seg.x*100}%;top:${seg.y*100}%;width:${seg.w*100}%;height:${seg.h*100}%`;
   b.setAttribute('aria-label',`跳到小节 ${seg.measureId}，${clock(seg.start)}`);
   b.onclick=()=>{
    const curT=audios[0].currentTime||0;
    const occ=seg.occurrences||[{start:seg.start,end:seg.end}];
    const nearest=occ.reduce((a,c)=>Math.abs(c.start-curT)<=Math.abs(a.start-curT)?c:a);
    const chosen={...seg,start:nearest.start,end:nearest.end};
    if(typeof window.tjHandleNoteClick==='function'&&window.tjHandleNoteClick(chosen))return;
    seek(chosen.start);
   };
   pageEl.append(b);
  });
  if(typeof window.tjLoadAnnotations==='function')window.tjLoadAnnotations(song);
  $('mapStatus').textContent=`网格小节扫色已就绪 · ${grid.measures.length} 小节`;
  lastNote=-1;lastFollowLine='';lastGridRow='';
  renderFollow(audios[0].currentTime||0);
  return;
 }
 if(map&&map.mode==='grid_pending'&&Array.isArray(map.pages)&&map.pages.length){
  scoreMode=true;activeBeats=[];events=[];
  $('scores').dataset.mode='grid_pending';
  const pdfLink=document.querySelector('header a');if(pdfLink){pdfLink.href=versionedUrl(base+'score.pdf',song);pdfLink.textContent='原谱 PDF ↗';}
  $('scores').replaceChildren();
  if(ownerAccess){
   const banner=document.createElement('div');banner.className='notice teacher-only grid-pending-banner';
   const txt=document.createElement('span');txt.textContent='音轨与原谱已就绪，尚未制作网格跟谱。';
   const go=document.createElement('button');go.type='button';go.className='btn-secondary is-active';go.textContent='立即制作跟谱';
   go.onclick=()=>{if(typeof window.openGridStudio==='function')window.openGridStudio(song);};
   banner.append(txt,go);$('scores').append(banner);
  }
  map.pages.forEach((name,i)=>{
   const page=document.createElement('div');page.className='page';page.dataset.page=i+1;
   const img=i===0&&previewImage&&name===firstPage?previewImage:scoreImage(base,name,song,i);
   page.append(img);$('scores').append(page);
  });
  if(typeof window.tjLoadAnnotations==='function')window.tjLoadAnnotations(song);
  $('mapStatus').textContent='原谱已就绪 · 待制作网格跟谱';
  return;
 }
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
 $('scores').replaceChildren();
 map.pages.forEach((name,i)=>{const page=document.createElement('div');page.className='page';page.dataset.page=i+1;const img=i===0&&previewImage&&name===firstPage?previewImage:scoreImage(base,name,song,i);if(img.complete&&img.naturalWidth)page.style.setProperty('--digit-image',`url('${img.currentSrc}')`);const notes=document.createElement('div');notes.className='notes';const bar=document.createElement('div');bar.className='follow-bar';bar.hidden=true;page.append(img,notes,bar);$('scores').append(page)});
 function redraw(){document.querySelectorAll('.notes').forEach(el=>el.replaceChildren());events=[...(map.regions||[])].sort((a,b)=>a.start-b.start).map(n=>({...n,sweep:map.mode!=='melody_alignment',midi:n.midi||0,y:map.mode==='melody_alignment'?n.y:Math.max(0,n.y-.028),h:map.mode==='melody_alignment'?n.h:n.h+.025}));events.forEach((n,i)=>{const b=document.createElement('button');const page=document.querySelector(`[data-page="${n.page}"]`);if(!page)return;b.className='note';b.dataset.index=i;b.style.cssText=`left:${n.x*100}%;top:${n.y*100}%;width:${n.w*100}%;height:${n.h*100}%`;b.setAttribute('aria-label',`跳到${map.mode==='melody_alignment'?'音符':'歌词'} ${n.text}，${clock(n.start)}`);if(map.mode==='melody_alignment'){b.classList.add('music-digit');b.style.backgroundSize=`${100/n.w}% ${100/n.h}%`;b.style.backgroundPosition=`${n.x/(1-n.w)*100}% ${n.y/(1-n.h)*100}%`;}b.onclick=()=>{const same=Number.isInteger(n.scoreIndex)?events.filter(e=>e.scoreIndex===n.scoreIndex&&(e.scorePart||0)===(n.scorePart||0)&&!e.holding):[n];const time=audios[0].currentTime||0;const nearest=same.reduce((a,b)=>Math.abs(a.start-time)<=Math.abs(b.start-time)?a:b);if(typeof window.tjHandleNoteClick==='function'&&window.tjHandleNoteClick(nearest))return;seek(nearest.start)};page.querySelector('.notes').append(b)});lastNote=-1;lastFollowLine=''}
 redraw();if(typeof window.tjLoadAnnotations==='function')window.tjLoadAnnotations(song);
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
async function setOwner(value){if(!IS_TEACHER_MODE)value=false;ownerAccess=value;document.body.classList.toggle('teacher-mode',value);document.body.classList.toggle('student-mode',!value);document.body.classList.toggle('is-readonly',!IS_TEACHER_MODE);importButton.hidden=!value;teacherLogin.hidden=value;teacherLogout.hidden=!value;recycleButton.hidden=!value;managementBar.hidden=!value;syncButton.hidden=!value;gridStudioBtn.hidden=!value;if(typeof window.tjSyncTeacherTools==='function')window.tjSyncTeacherTools(value);if(!value){managementMode='';selection.clear();}lastLibrarySignature='';await refreshLibrary();}
async function loginOwner(key){if(!IS_TEACHER_MODE)return;const response=await fetch('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key})});const data=await response.json();if(!response.ok)throw Error(data.error);$('ownerKey').value='';ownerDialog.close();await setOwner(true);status('教师管理已开启；新增和删除仅限本机教师身份。');}
$('ownerLoginForm').onsubmit=async e=>{e.preventDefault();if(!IS_TEACHER_MODE)return;try{await loginOwner($('ownerKey').value)}catch(error){$('ownerMessage').textContent=error.message}};
teacherLogout.onclick=async()=>{await fetch('/api/admin/logout',{method:'POST'});await setOwner(false);status('已退出教师管理。');};
const recycleDialog=document.createElement('dialog');recycleDialog.className='import-dialog';document.body.append(recycleDialog);
recycleButton.onclick=async()=>{if(!IS_TEACHER_MODE||!ownerAccess)return;try{const r=await fetch('/api/admin/trash');const entries=await r.json();if(!r.ok)throw Error(entries.error);recycleDialog.replaceChildren();const close=document.createElement('button');close.textContent='关闭';close.onclick=()=>recycleDialog.close();const title=document.createElement('h2');title.textContent='曲目回收区';recycleDialog.append(close,title);if(!entries.length){const p=document.createElement('p');p.textContent='回收区为空';recycleDialog.append(p)}entries.forEach(entry=>{const p=document.createElement('p');p.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap;';const tag=entry.kind==='chorus'?'【合唱】':'【单声部】';const nameSpan=document.createElement('span');nameSpan.style.flex='1';nameSpan.textContent=tag+entry.title;const restore=document.createElement('button');restore.textContent='恢复';restore.onclick=async()=>{restore.disabled=true;try{const response=await fetch('/api/admin/restore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entry:entry.entry})});const data=await response.json();if(!response.ok)throw Error(data.error);recycleDialog.close();if(data.kind==='chorus'&&typeof window.tjRefreshChorusCatalog==='function')await window.tjRefreshChorusCatalog();initialSongLoaded=!!selectedSong;await refreshLibrary();status((entry.kind==='chorus'?'合唱曲目':'曲目')+'已恢复，正在自动同步公开课堂。')}catch(error){status(error.message);restore.disabled=false}};p.append(nameSpan,restore);if(entry.entry!=='builtin'){const purge=document.createElement('button');purge.textContent='彻底删除';purge.style.cssText='color:#b42318;border-color:#e4a1a1;';purge.onclick=async()=>{if(!confirm(`确定彻底删除${entry.kind==='chorus'?'合唱曲目':'单声部曲目'}《${entry.title}》吗？\n\n此操作将永久清理本地对应的简谱图片、跟谱数据和音频文件，不可恢复。`))return;purge.disabled=restore.disabled=true;try{const response=await fetch('/api/admin/trash/purge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entry:entry.entry})});const data=await response.json();if(!response.ok)throw Error(data.error);p.remove();if(!recycleDialog.querySelectorAll('p').length){const empty=document.createElement('p');empty.textContent='回收区为空';recycleDialog.append(empty)}status(`已彻底删除${entry.kind==='chorus'?'合唱曲目':'曲目'}《${entry.title}》并清理本地文件。`)}catch(error){status(error.message);purge.disabled=restore.disabled=false}};p.append(purge);}recycleDialog.append(p)});recycleDialog.showModal();}catch(error){status(error.message)}};
(async()=>{
 teacherControls.hidden=!IS_TEACHER_MODE;
 document.body.classList.toggle('student-mode',!IS_TEACHER_MODE);
 document.body.classList.toggle('is-readonly',!IS_TEACHER_MODE);
 if(!IS_TEACHER_MODE){await setOwner(false);return;}
 const fragment=new URLSearchParams(location.hash.slice(1)),key=fragment.get('owner');
 if(key){history.replaceState(null,'',location.pathname+location.search);try{await loginOwner(key)}catch(error){status(error.message)}return;}
 try{const r=await fetch('/api/admin/status',{cache:'no-store'});if(r.ok)await setOwner((await r.json()).owner)}catch{await setOwner(false)}
})();

async function realignSong(id,button,alignHints){
 if(!IS_TEACHER_MODE||!ownerAccess)return;button.disabled=true;
 try{const payload=typeof alignHints==='string'?{id,alignHints}:{id};const response=await fetch('/api/admin/realign',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const data=await response.json();if(!response.ok)throw Error(data.error);status('已按你的文字提示开始重新自动扫描对齐，完成后重新点选曲目即可查看效果。');await refreshLibrary();}catch(error){status(error.message);button.disabled=false}
}


function versionedUrl(url,song){
 if(!song)return url;
 const params=[];
 if(song.mediaRevision)params.push('v='+encodeURIComponent(song.mediaRevision));
 if(song.materialUpdatedAt)params.push('t='+encodeURIComponent(song.materialUpdatedAt));
 if(!params.length)return url;
 return url+(url.includes('?')?'&':'?')+params.join('&');
}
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
const syncStageBanner=document.createElement('p');syncStageBanner.className='sync-stage-banner';syncStageBanner.hidden=true;syncStageBanner.style.cssText='margin:6px 0 0;padding:6px 8px;border-radius:8px;font-size:11px;line-height:1.45;background:rgba(255,255,255,.08);color:#e2f3ec;';
managementBar.append(syncStageBanner);
let syncPollTimer=null,syncWaitStartedAt=0,activeSyncDialogStage=null,syncLiveResetTimer=null;
function renderSyncStage(stage,stageText){
 const text=stageText||(stage==='pushing'?'1/3 正在推送到 GitHub…':stage==='waiting_pages'?'2/3 已推送，等待 GitHub Pages 刷新（期间可继续在本地操作）':stage==='live'?'3/3 公网已生效':stage==='failed'?'同步失败，请稍后重试':'');
 if(activeSyncDialogStage){activeSyncDialogStage.textContent=text||'当前无进行中的同步任务';activeSyncDialogStage.hidden=!text;}
 if(!ownerAccess||!text||stage==='idle'||stage==='pending'){syncStageBanner.hidden=true;return;}
 syncStageBanner.textContent=text;
 syncStageBanner.style.color=stage==='live'?'#86efac':stage==='failed'?'#fca5a5':'#fde68a';
 syncStageBanner.hidden=false;
 if(stage==='live'){
  clearTimeout(syncLiveResetTimer);
  syncLiveResetTimer=setTimeout(()=>{if(syncStageBanner.textContent==='3/3 公网已生效')syncStageBanner.hidden=true;},12000);
 }
}
async function pollPublicSync(){
 if(!IS_TEACHER_MODE||!ownerAccess)return;
 clearTimeout(syncPollTimer);
 try{
  const r=await fetch('/api/admin/sync',{cache:'no-store'});
  if(!r.ok)return;
  const d=await r.json();
  renderSyncStage(d.stage,d.stageText);
  if(d.running||d.stage==='pushing'){
   syncWaitStartedAt=0;
   syncPollTimer=setTimeout(pollPublicSync,2000);
   return;
  }
  if(d.stage==='waiting_pages'){
   if(!syncWaitStartedAt)syncWaitStartedAt=Date.now();
   const elapsed=Date.now()-syncWaitStartedAt;
   let isLive=false;
   if(d.publicUrl&&d.pushedToken){
    try{
     const pr=await fetch(d.publicUrl.replace(/\/?$/,'/')+'sync-version.json?t='+Date.now(),{cache:'no-store'});
     if(pr.ok){
      const pv=await pr.json();
      if(pv&&pv.token===d.pushedToken)isLive=true;
     }
    }catch{}
   }
   if(isLive){
    try{
     const cr=await fetch('/api/admin/sync/check-public',{method:'POST'});
     if(cr.ok){
      const cd=await cr.json();
      renderSyncStage(cd.stage||'live',cd.stageText||'3/3 公网已生效');
      await refreshLibrary();
      if(typeof window.tjRefreshChorusSyncDots==='function')window.tjRefreshChorusSyncDots();
      if(cd.stage==='live'||cd.live)return;
     }
    }catch{}
   }
   if(elapsed<300000){
    const interval=elapsed<60000?4000:8000;
    syncPollTimer=setTimeout(pollPublicSync,interval);
   }
   return;
  }
  if(d.stage==='live'){
   await refreshLibrary();
   if(typeof window.tjRefreshChorusSyncDots==='function')window.tjRefreshChorusSyncDots();
  }
 }catch{}
}
syncButton.onclick=async()=>{if(!IS_TEACHER_MODE||!ownerAccess)return;try{const r=await fetch('/api/admin/sync',{cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error);const box=document.createElement('dialog');box.className='import-dialog';const title=document.createElement('h2');title.textContent='公网同步状态';box.append(title);const stageBox=document.createElement('p');stageBox.style.cssText='padding:8px 10px;border-radius:8px;background:#eef6f2;color:#113d32;font-weight:600;margin:6px 0 10px;';activeSyncDialogStage=stageBox;box.append(stageBox);renderSyncStage(d.stage,d.stageText);const audioAlerts=Array.isArray(d.largeFiles)?d.largeFiles:[];if(audioAlerts.length){const warn=document.createElement('div');warn.style.cssText='padding:10px 12px;margin:8px 0 12px;border-radius:10px;background:#fff7ed;border:1.5px solid #f59e0b;color:#9a3412;font-size:13px;line-height:1.55;';const strong=document.createElement('strong');strong.textContent=`⚠ 音频防胖提醒：检测到 ${audioAlerts.length} 个未压缩 .wav 或超过 15 MB 的待推送音频：`;warn.append(strong);const ul=document.createElement('ul');ul.style.cssText='margin:6px 0 6px;padding-left:18px;';audioAlerts.forEach(f=>{const li=document.createElement('li');const tag=f.kind==='chorus'?'【合唱】':f.kind==='builtin'?'【内置】':'【单声部】';const reasons=[];if(f.isWav)reasons.push('未压缩 WAV');if(f.isLarge||Number(f.sizeMB)>15)reasons.push('超过 15 MB');li.textContent=`${tag}《${f.title}》${f.file}（${f.sizeMB} MB${reasons.length?' · '+reasons.join(' / '):''}）`;ul.append(li)});warn.append(ul);const tip=document.createElement('div');tip.style.cssText='font-size:12px;color:#7c2d12;';tip.textContent='建议优先转为 .m4a / .mp3 以避免公网仓库膨胀和手机端加载卡顿；如确认无误可继续点击同步。';warn.append(tip);box.append(warn);}const soloTitle=document.createElement('p');soloTitle.style.cssText='font-weight:700;margin:8px 0 4px;';soloTitle.textContent=`单声部曲库（${(d.songs||[]).length} 首）`;box.append(soloTitle);for(const j of (d.songs||[])){const p=document.createElement('p');p.textContent=j.title+'：'+(j.message||j.state||'等待同步')+(j.lastSuccessAt?'；最近成功：'+new Date(j.lastSuccessAt).toLocaleString():'');box.append(p)}if(Array.isArray(d.chorusSongs)&&d.chorusSongs.length){const chTitle=document.createElement('p');chTitle.style.cssText='font-weight:700;margin:12px 0 4px;';chTitle.textContent=`合唱专栏（${d.chorusSongs.length} 首）`;box.append(chTitle);for(const c of d.chorusSongs){const p=document.createElement('p');p.textContent='【合唱】'+c.title+'：'+(c.message||c.state||'待同步')+(c.lastSuccessAt?'；最近成功：'+new Date(c.lastSuccessAt).toLocaleString():'');box.append(p)}}const retry=document.createElement('button');retry.textContent=audioAlerts.length?'我已知晓，仍要同步到公开网站':'立即同步到公开网站';retry.onclick=async()=>{if(audioAlerts.length){const listText=audioAlerts.slice(0,5).map(f=>`- ${f.file} (${f.sizeMB} MB)`).join('\n')+(audioAlerts.length>5?`\n...等共 ${audioAlerts.length} 个文件`:'');if(!window.confirm(`检测到未压缩 .wav 或大于 15 MB 的音频文件：\n${listText}\n\n建议优先转为 .m4a / .mp3 后再推送，以免仓库膨胀与手机端卡顿。\n确定要继续同步到公开网站吗？`))return;}retry.disabled=true;try{syncWaitStartedAt=0;renderSyncStage('pushing','1/3 正在推送到 GitHub…');const r=await fetch('/api/admin/sync',{method:'POST'});if(!r.ok)throw Error('同步请求失败');retry.textContent='1/3 正在推送到 GitHub…（可关闭窗口）';pollPublicSync();if(typeof window.tjRefreshChorusSyncDots==='function')window.tjRefreshChorusSyncDots();}catch(e){retry.textContent=e.message;retry.disabled=false}};const close=document.createElement('button');close.textContent='关闭';close.onclick=()=>box.close();box.append(retry,close);box.onclose=()=>{activeSyncDialogStage=null;box.remove();};document.body.append(box);box.showModal();if(d.running||d.stage==='waiting_pages')pollPublicSync();}catch(e){status(e.message)}};

window.tjApplyGridTimeline=async function(songId,payload){
 if(!IS_TEACHER_MODE)return;
 songGridCache.clear();
 if(payload){try{localStorage.setItem('tj_grid_timeline_'+songId,JSON.stringify(payload));}catch{}}
 await refreshLibrary();
 if(selectedSong&&selectedSong.id===songId){
  const updated=librarySongs.find(s=>s.id===songId)||selectedSong;
  await loadSong(updated);
 }
};

refreshLibrary();setInterval(refreshLibrary,15000);
