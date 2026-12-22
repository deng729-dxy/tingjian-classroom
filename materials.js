'use strict';
const materialsDialog=document.createElement('dialog');materialsDialog.className='import-dialog materials-dialog';document.body.append(materialsDialog);
let materialsDraft=null;
function materialsProgress(value,message){const meter=materialsDialog.querySelector('progress'),text=materialsDialog.querySelector('[role="status"]');if(meter)meter.value=value;if(text)text.textContent=message;}
let reloadingMaterialKey='';
function observeMaterialUpdates(){
 if(materialsDraft?.token){const song=librarySongs.find(s=>s.id===materialsDraft.song.id),revision=song?.replacement;if(revision?.token===materialsDraft.token&&!materialsDraft.uploading){materialsProgress(revision.progress,revision.message);const close=materialsDialog.querySelector('[data-close]');if(close)close.disabled=false;}}
 const latest=librarySongs.find(s=>s.id===selectedSong?.id);
 const revChanged=latest&&((latest.mediaRevision&&latest.mediaRevision!==selectedSong.mediaRevision)||(latest.materialUpdatedAt&&latest.materialUpdatedAt!==selectedSong.materialUpdatedAt));
 if(revChanged){
  const key=`${latest.id}|${latest.mediaRevision||''}|${latest.materialUpdatedAt||''}`;
  if(reloadingMaterialKey===key)return;
  reloadingMaterialKey=key;
  if(typeof window.tjClearSongMemoryCaches==='function')window.tjClearSongMemoryCaches(latest.id);
  Promise.resolve(typeof window.tjInvalidateSongCaches==='function'?window.tjInvalidateSongCaches(latest):null)
   .catch(()=>{})
   .finally(()=>{loadSong(latest);status('替换完成，已载入新版素材。');});
 }
}
async function materialsRequest(path,data){const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw Error(result.error||'素材更新失败');return result;}
async function releaseMediaHandles(songId){
 let hadSrc=false;
 try{if(typeof pause==='function')pause();}catch{}
 try{if(typeof selectedSong!=='undefined'&&selectedSong?.id===songId&&typeof resetTracks==='function')resetTracks();}catch{}
 const mediaEls=new Set(document.querySelectorAll('audio, video'));
 if(typeof audios!=='undefined'&&Array.isArray(audios))audios.forEach(a=>mediaEls.add(a));
 for(const el of mediaEls){
  if(!el)continue;
  try{el.pause();}catch{}
  if(el.hasAttribute('src')||el.getAttribute('src')){
   hadSrc=true;
   try{el.removeAttribute('src');el.load();}catch{}
  }
 }
 if(hadSrc)await new Promise(resolve=>setTimeout(resolve,80));
}
function revokeMaterialsPreviews(){if(!materialsDraft?.items)return;for(const it of materialsDraft.items){if(it?.previewUrl)try{URL.revokeObjectURL(it.previewUrl)}catch{}}}
function openMaterials(song){
 if(!ownerAccess||song.id==='builtin')return;
 revokeMaterialsPreviews();
 materialsDraft={song,items:[],originalPdf:null,converting:false,uploading:false,token:null};materialsDialog.replaceChildren();
 const heading=document.createElement('h2');heading.textContent='修改素材 · '+song.title;
 const intro=document.createElement('p');intro.textContent='纯替换模式：可只换谱图（支持图片、PDF 或 Word）、只换视频/音频（仅分离伴奏与导唱），或一起替换。保留曲目编号、名称与顺序。';
 const close=document.createElement('button');close.type='button';close.dataset.close='';close.textContent='关闭';close.onclick=()=>materialsDialog.close();
 const meter=document.createElement('progress');meter.max=100;meter.value=0;meter.setAttribute('aria-label','素材更新进度');const message=document.createElement('p');message.setAttribute('role','status');materialsDialog.append(close,heading,intro,meter,message);
 const revision=song.replacement;
 if(revision&&['uploading','processing','promoting'].includes(revision.status)){
  materialsDraft.token=revision.token;materialsProgress(revision.progress,revision.message);
  if(revision.status==='uploading'){const cancel=document.createElement('button');cancel.textContent='取消未完成上传';cancel.onclick=async()=>{cancel.disabled=true;try{await materialsRequest('/api/admin/materials/cancel?token='+revision.token,{});await refreshLibrary();openMaterials(librarySongs.find(s=>s.id===song.id)||song)}catch(error){materialsProgress(0,error.message);cancel.disabled=false}};materialsDialog.append(cancel)}
  materialsDialog.showModal();return;
 }
 const form=document.createElement('form');
 const acceptAttr=window.TJ_SCORE_ACCEPT||'image/jpeg,image/png,image/webp,application/pdf,.pdf,.docx,.doc';
 form.innerHTML=`<label class="materials-choice"><input type="checkbox" name="replaceScore" checked> 替换谱图</label><section data-score><p>选择完整的新版简谱（支持图片 JPG/PNG/WebP、PDF 或 Word，1至20页），支持调序、删页与末尾追加。</p><div class="ch-pages-manager" data-mat-pages hidden></div><label class="drop-zone photo-drop-zone" data-mat-drop tabindex="0"><span data-mat-drop-text>将新版简谱图片、PDF 或 Word（.docx/.doc）拖到这里，或点击选择</span><input name="photos" type="file" accept="${acceptAttr}" multiple hidden></label></section><label class="materials-choice"><input type="checkbox" name="replaceAudio"> 替换音频 / MV</label><section data-audio hidden><label>新版音频或视频（不超过500 MB）<input name="media" type="file" accept="audio/*,video/*,.mp4,.mp3,.wav,.m4a,.flac,.aac,.mov,.mkv,.webm"></label><p>仅提取音轨并分离人声（导唱）与伴奏，直接覆盖替换当前曲目音频，不做自动识别。</p></section><p class="hint">只换谱图会复用原音轨；只换音频会保留现有跟谱格子。</p><button type="submit">保存并替换</button>`;
 materialsDialog.append(form);const score=form.elements.replaceScore,audio=form.elements.replaceAudio,photos=form.elements.photos;
 const dropZone=form.querySelector('[data-mat-drop]'),dropText=form.querySelector('[data-mat-drop-text]'),pagesMgr=form.querySelector('[data-mat-pages]'),submitBtn=form.querySelector('button[type="submit"]');
 const draft=materialsDraft;
 function renderPages(){
  pagesMgr.replaceChildren();
  if(!draft.items.length){
   pagesMgr.hidden=true;dropZone.classList.remove('has-files');
   dropText.textContent='将新版简谱图片、PDF 或 Word（.docx/.doc）拖到这里，或点击选择';
   return;
  }
  pagesMgr.hidden=false;dropZone.classList.add('has-files');
  dropText.textContent=`已选 ${draft.items.length} 页新版简谱${draft.originalPdf?'（已关联原谱 PDF）':''} · 继续拖入可追加到末尾`;
  const grid=document.createElement('div');grid.className='ch-pages-grid';
  draft.items.forEach((item,index)=>{
   const card=document.createElement('div');card.className='ch-page-thumb-card';
   const prev=document.createElement('div');prev.className='ch-page-thumb-preview';
   const img=document.createElement('img');img.src=item.previewUrl;img.alt=`第 ${index+1} 页`;prev.append(img);
   const meta=document.createElement('div');meta.className='ch-page-thumb-meta';meta.textContent=`第 ${index+1} 页 · ${item.file.name}`;meta.title=item.file.name;
   const actions=document.createElement('div');actions.className='ch-page-thumb-actions';
   for(const [text,title,offset] of [['↑','上移一页',-1],['↓','下移一页',1],['×','移除此页',0]]){
    const button=document.createElement('button');button.type='button';button.className='btn-secondary ch-pg-btn'+(offset===0?' is-danger':'');
    button.textContent=text;button.title=title;button.setAttribute('aria-label',title+'第'+(index+1)+'页');
    button.disabled=draft.converting||draft.uploading||(offset===-1&&index===0)||(offset===1&&index===draft.items.length-1);
    button.onclick=()=>{
     draft.originalPdf=null;
     if(offset===0){const [removed]=draft.items.splice(index,1);if(removed?.previewUrl)try{URL.revokeObjectURL(removed.previewUrl)}catch{}}
     else [draft.items[index],draft.items[index+offset]]=[draft.items[index+offset],draft.items[index]];
     renderPages();
    };
    actions.append(button);
   }
   card.append(prev,meta,actions);grid.append(card);
  });
  pagesMgr.append(grid);
 }
 async function handleMatFiles(fileList){
  if(draft.converting||draft.uploading)return;
  const files=Array.from(fileList||[]);
  if(!files.length)return;
  const isImg=window.tjIsScoreImage||(f=>/^image\/(jpeg|png|webp)$/i.test(f.type)||/\.(jpe?g|png|webp)$/i.test(f.name||''));
  const isPdf=window.tjIsScorePdf||(f=>f.type==='application/pdf'||/\.pdf$/i.test(f.name||''));
  const isWord=window.tjIsScoreWord||(f=>/\.(docx|doc)$/i.test(f.name||''));
  const imgs=files.filter(isImg);
  const docs=files.filter(f=>isPdf(f)||isWord(f));
  if(!imgs.length&&!docs.length){materialsProgress(0,'仅支持 JPG、PNG、WebP 图片、PDF 或 Word（.docx / .doc）简谱文件');return}
  if(imgs.some(f=>f.size>20*1024*1024)){materialsProgress(0,'每张谱图不能超过 20 MB');return}
  const wasEmpty=draft.items.length===0;
  if(imgs.length){
   if(draft.items.length+imgs.length>20){materialsProgress(0,'新版谱图最多支持 20 页');return}
   draft.originalPdf=null;
   imgs.forEach(f=>draft.items.push({file:f,previewUrl:URL.createObjectURL(f)}));
   renderPages();
  }
  if(docs.length){
   draft.converting=true;submitBtn.disabled=true;renderPages();
   try{
    for(const doc of docs){
     const remain=20-draft.items.length;
     if(remain<=0){materialsProgress(0,'新版谱图已达 20 页上限');break}
     const res=await window.tjConvertScoreDoc(doc,{maxPages:remain,onStatus:msg=>materialsProgress(0,msg)});
     res.pages.forEach(f=>draft.items.push({file:f,previewUrl:URL.createObjectURL(f)}));
     if(wasEmpty&&!imgs.length&&docs.length===1&&res.pdfFile)draft.originalPdf=res.pdfFile;
     else draft.originalPdf=null;
     renderPages();
     materialsProgress(0,`已解析 ${res.pages.length} 页新版简谱${draft.originalPdf?'，并已保留原谱 PDF':''}。`);
    }
   }catch(err){
    materialsProgress(0,err.message||'文档转换失败');
   }finally{
    draft.converting=false;submitBtn.disabled=false;renderPages();
   }
  }
 }
 photos.onchange=()=>{handleMatFiles(photos.files);photos.value='';};
 dropZone.ondragover=e=>{e.preventDefault();dropZone.classList.add('dragging')};
 dropZone.ondragleave=e=>{if(!dropZone.contains(e.relatedTarget))dropZone.classList.remove('dragging')};
 dropZone.ondrop=e=>{e.preventDefault();dropZone.classList.remove('dragging');handleMatFiles(e.dataTransfer.files)};
 dropZone.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();photos.click()}};
 score.onchange=()=>form.querySelector('[data-score]').hidden=!score.checked;audio.onchange=()=>form.querySelector('[data-audio]').hidden=!audio.checked;
 form.onsubmit=async event=>{
  event.preventDefault();if(draft.converting||draft.uploading)return;
  const replaceScore=score.checked,replaceAudio=audio.checked,media=form.elements.media.files[0],files=replaceScore?draft.items.map(x=>x.file):[];
  if(!replaceScore&&!replaceAudio){materialsProgress(0,'请至少选择替换一种素材');return}
  if(replaceScore&&(!files.length||files.length>20||files.some(file=>file.size>20*1024*1024||!file.size))){materialsProgress(0,'请选择1至20页完整简谱，每页不超过20 MB');return}
  if(replaceAudio&&(!media||!media.size||media.size>500*1024*1024)){materialsProgress(0,'请选择500 MB以内的新版音频或MV');return}
  draft.uploading=true;close.disabled=true;form.querySelectorAll('input,button').forEach(input=>input.disabled=true);
  await releaseMediaHandles(song.id);
  try{
   const session=await materialsRequest('/api/admin/materials',{id:song.id,replaceScore,replaceAudio,imageCount:files.length});draft.token=session.token;
   const uploads=[...files.map((file,index)=>({file,kind:'score',index:index+1})),...(replaceScore&&draft.originalPdf?[{file:draft.originalPdf,kind:'score_pdf',index:0}]:[]),...(replaceAudio?[{file:media,kind:'audio',index:0}]:[])],total=uploads.reduce((sum,item)=>sum+item.file.size,0);let sent=0;
   for(const upload of uploads){await uploadWithProgress(`/api/admin/materials/file?token=${session.token}&kind=${upload.kind}&index=${upload.index}`,upload.file,percent=>materialsProgress((sent+upload.file.size*percent/100)/total*100,'上传新版素材 · '+Math.round((sent+upload.file.size*percent/100)/total*100)+'%'));sent+=upload.file.size;}
   await materialsRequest('/api/admin/materials/start?token='+session.token,{});materialsProgress(1,replaceAudio?'上传完成，正在分离音轨…':'上传完成，正在替换谱图…');form.hidden=true;managementMode='';selection.clear();await refreshLibrary();
  }catch(error){
   materialsProgress(0,error.message+'。原曲目保留。');
   if(draft.token)try{await materialsRequest('/api/admin/materials/cancel?token='+draft.token,{});draft.token=null}catch{}
   form.querySelectorAll('input,button').forEach(input=>input.disabled=false);renderPages();
  }finally{draft.uploading=false;close.disabled=false;}
 };
 materialsProgress(0,'选择要替换的素材，然后点击「保存并替换」。');materialsDialog.showModal();
}
materialsDialog.addEventListener('close',revokeMaterialsPreviews);
materialsDialog.addEventListener('cancel',event=>{if(materialsDraft?.uploading||materialsDraft?.converting)event.preventDefault()});
