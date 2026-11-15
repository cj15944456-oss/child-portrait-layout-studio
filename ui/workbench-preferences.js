// Browser-local audio, download preferences and permission-gated file writes.
export const TONES=[
  {id:'glass',name:'玻璃轻响',notes:[[1046,0,.38],[1568,.12,.48]]},
  {id:'triple',name:'三音轻讯',notes:[[880,0,.18],[1175,.14,.18],[1568,.28,.3]]},
  {id:'bell',name:'柔和铃声',notes:[[784,0,.65],[1175,.04,.5]]},
  {id:'drop',name:'水滴',notes:[[1397,0,.2],[1046,.2,.28]]},
  {id:'rise',name:'完成和弦',notes:[[660,0,.32],[880,.13,.32],[1046,.26,.4]]}
];
export function normalizePreferences(value={}){
  return {tone:TONES.some(t=>t.id===value.tone)||value.tone==='custom'?value.tone:'glass',volume:Number.isFinite(value.volume)?Math.max(0,Math.min(1,value.volume)):.55,downloadMode:['browser','folder','ask'].includes(value.downloadMode)?value.downloadMode:'browser'};
}
export function createPreferenceStore(idb=globalThis.indexedDB){
  let opening;
  const db=()=>opening||(opening=new Promise((resolve,reject)=>{
    if(!idb){reject(new Error('当前浏览器无法持久保存偏好设置。'));return}
    const r=idb.open('portrait-preferences',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('settings');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  }));
  return {
    async get(key){const d=await db();return new Promise((resolve,reject)=>{const r=d.transaction('settings','readonly').objectStore('settings').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})},
    async set(key,value){const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction('settings','readwrite');tx.objectStore('settings').put(value,key);tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(tx.error||new Error('本机存储空间不足。'))})}
  };
}
export async function writeImageFile(handle,blob){
  if(!blob?.size)throw new Error('图片内容为空，未保存文件。');
  const stream=await handle.createWritable();
  try{await stream.write(blob);await stream.close()}catch(error){try{await stream.abort()}catch{}throw error}
}
export async function saveInDirectory(directory,filename,blob){
  const options={mode:'readwrite'};
  if(await directory.queryPermission(options)!=='granted'&&await directory.requestPermission(options)!=='granted')throw new Error('尚未获得文件夹写入权限。请重新选择文件夹，或改用“每次询问位置”。');
  // Avoid replacing existing images when a filename already exists.
  const dot=filename.lastIndexOf('.'),base=filename.slice(0,dot),extension=filename.slice(dot);
  const content=typeof blob==='function'?await blob():blob;
  let name=filename;
  for(let i=0;i<100;i++){
    try{await directory.getFileHandle(name);name=`${base}_${i+1}${extension}`}
    catch(error){if(error.name!=='NotFoundError')throw error;const handle=await directory.getFileHandle(name,{create:true});await writeImageFile(handle,content);return name}
  }
  throw new Error('同名文件过多，请稍后重试。');
}
export async function saveWithPicker(picker,filename,getBlob){
  // Show the native picker before fetching image data, while user activation is live.
  const extension=filename.slice(filename.lastIndexOf('.'));
  const type=extension==='.jpg'?'image/jpeg':extension==='.webp'?'image/webp':'image/png';
  const handle=await picker({suggestedName:filename,types:[{description:'生成的图片',accept:{[type]:[extension]}}]});
  await writeImageFile(handle,await getBlob());return handle.name||filename;
}
export function synthesizeTone(context,id,volume=.55){
  const tone=TONES.find(t=>t.id===id)||TONES[0];
  for(const [frequency,offset,duration] of tone.notes){
    const oscillator=context.createOscillator(),gain=context.createGain(),t=context.currentTime+offset;
    oscillator.type='sine';oscillator.frequency.value=frequency;
    gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(volume*.2/tone.notes.length,t+.012);gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
    oscillator.connect(gain);gain.connect(context.destination);oscillator.start(t);oscillator.stop(t+duration+.02);
  }
}
export function setupWorkbenchPreferences({document,window,toast}){
  const $=id=>document.getElementById(id),store=createPreferenceStore(window.indexedDB);
  let prefs=normalizePreferences(),directory=null,custom=null,context=null,customBuffer=null,source=null,playback=0;
  let saving=Promise.resolve(),downloading=false,uploading=false,hydrated=false;
  const folderSupported=typeof window.showDirectoryPicker==='function',askSupported=typeof window.showSaveFilePicker==='function';
  function status(message,error=false){$('preferencesStatus').textContent=message;$('preferencesStatus').classList.toggle('error',error)}
  function render(){
    $('toneChoice').value=prefs.tone;$('soundVolume').value=Math.round(prefs.volume*100);$('soundVolumeValue').textContent=Math.round(prefs.volume*100)+'%';
    $('customSoundName').textContent=custom?.name||'未添加自定义声音';$('toneCustom').disabled=!custom;$('removeCustomSound').disabled=!custom;
    $('downloadMode').value=prefs.downloadMode;$('downloadFolderName').textContent=directory?'已选择：'+directory.name:'尚未选择文件夹';
    $('folderControls').hidden=!folderSupported;$('downloadFolderOption').disabled=!folderSupported;$('downloadAskOption').disabled=!askSupported;
    $('downloadSupport').textContent=folderSupported?'选择后，点击成图上的“下载”即可保存到该文件夹。重启后若系统要求，请再次授权。':'当前浏览器不支持固定文件夹。可使用浏览器默认下载；修改保存位置请在浏览器下载设置中开启“下载前询问”。';
    $('saveImage').title=prefs.downloadMode==='folder'&&directory?'下载到 '+directory.name:prefs.downloadMode==='ask'?'选择位置并下载':'下载图片';
  }
  function persist(){
    const snapshot={...prefs};saving=saving.catch(()=>{}).then(()=>store.set('preferences',snapshot));
    saving.then(()=>status('设置已保存在本机。'),()=>status('设置本次已生效，但无法在本机保存。',true));
    return saving;
  }
  const ready=Promise.all([store.get('preferences'),store.get('directory'),store.get('customSound')]).then(([p,d,c])=>{
    prefs=normalizePreferences(p);directory=d||null;custom=c||null;
    if(prefs.tone==='custom'&&!custom)prefs.tone='glass';
    if(prefs.downloadMode==='folder'&&(!directory||!folderSupported)||prefs.downloadMode==='ask'&&!askSupported)prefs.downloadMode='browser';
    render();
  }).catch(()=>{render();status('本机设置存储不可用，偏好仅在本次页面生效。',true)});
  $('preferencesOpen').disabled=true;ready.finally(()=>{hydrated=true;$('preferencesOpen').disabled=false});
  $('preferencesOpen').onclick=()=>{$('workbenchPreferences').showModal()};
  $('preferencesClose').onclick=()=>{$('workbenchPreferences').close()};
  $('preferencesDone').onclick=()=>{$('workbenchPreferences').close()};
  async function unlock(){
    if(!context){const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw new Error('当前浏览器不支持音频播放。');context=new Audio()}
    if(context.state==='suspended')await context.resume();
  }
  function stop(){playback++;if(source){try{source.stop()}catch{}source=null}}
  async function play(force=false){
    if(!force&&!$('soundEnabled').checked)return;
    try{await ready;await unlock();stop();const current=playback;
      if(prefs.tone==='custom'&&custom){
        const buffer=customBuffer||await context.decodeAudioData(await custom.blob.arrayBuffer());
        if(current!==playback)return;customBuffer=buffer;
        source=context.createBufferSource();const gain=context.createGain();source.buffer=buffer;gain.gain.value=prefs.volume;source.connect(gain);gain.connect(context.destination);source.start();
      }else synthesizeTone(context,prefs.tone,prefs.volume);
    }catch{if(force)status('声音无法播放，请检查音频格式与系统音量。',true)}
  }
  $('toneChoice').onchange=()=>{stop();prefs.tone=$('toneChoice').value;persist();play(true)};
  $('soundVolume').oninput=()=>{prefs.volume=Number($('soundVolume').value)/100;$('soundVolumeValue').textContent=$('soundVolume').value+'%'};
  $('soundVolume').onchange=()=>{persist();play(true)};
  $('preferencesPreview').onclick=()=>play(true);
  $('customSound').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';if(!file||uploading)return;
    if(file.size>5*1024*1024){status('请选择不超过 5 MB 的音频文件。',true);return}
    uploading=true;$('toneChoice').disabled=true;$('removeCustomSound').disabled=true;$('preferencesDone').disabled=true;status('正在检查音频…');
    try{await unlock();const buffer=await context.decodeAudioData(await file.arrayBuffer());if(buffer.duration>15||buffer.duration<=0)throw new Error('提示音请控制在 15 秒以内。');
      const next={name:file.name,blob:file};await store.set('customSound',next);custom=next;customBuffer=buffer;prefs.tone='custom';await persist();render();play(true);
    }catch(error){status(error.message.includes('15 秒')?error.message:'音频无法读取或保存，请换用 MP3、WAV 或 M4A。',true)}
    finally{uploading=false;$('toneChoice').disabled=false;$('removeCustomSound').disabled=!custom;$('preferencesDone').disabled=false}
  };
  $('removeCustomSound').onclick=async()=>{stop();try{await store.set('customSound',null);custom=null;customBuffer=null;if(prefs.tone==='custom')prefs.tone='glass';await persist();render()}catch{status('自定义声音未能移除，请重试。',true)}};
  $('downloadMode').onchange=()=>{
    const mode=$('downloadMode').value;
    if(mode==='folder'&&!directory){render();status('先点击“选择文件夹”指定保存位置。');return}
    prefs.downloadMode=mode;render();persist();
  };
  $('chooseDownloadFolder').onclick=async()=>{
    try{const handle=await window.showDirectoryPicker({id:'portrait-downloads',mode:'readwrite',startIn:directory||'pictures'});
      directory=handle;prefs.downloadMode='folder';render();
      try{await store.set('directory',directory);await persist()}catch{status('文件夹本次已生效，但未能记住。下次打开请重新选择。',true)}
    }catch(error){if(error.name!=='AbortError')status('浏览器未允许选择此文件夹。请在 Chrome 独立窗口中重试，或使用浏览器默认下载位置。',true)}
  };
  async function download(version,filename){
    if(!hydrated){toast('设置正在恢复，请稍后再点下载。');return}if(downloading)return;downloading=true;$('saveImage').setAttribute('aria-busy','true');
    const getBlob=async()=>{if(version.blob)return version.blob;const response=await window.fetch(version.url);if(!response.ok)throw new Error('图片读取失败，请重试。');return response.blob()};
    try{
      // Preferences are hydrated before downloads become visible in normal usage.
      if(prefs.downloadMode==='folder'&&directory){
        const name=await saveInDirectory(directory,filename,getBlob);toast('已保存到 '+directory.name+' / '+name);
      }else if(prefs.downloadMode==='ask'&&askSupported){const name=await saveWithPicker(options=>window.showSaveFilePicker(options),filename,getBlob);toast('已保存：'+name)}
      else{const a=document.createElement('a');a.href=version.url;a.download=filename;a.rel='noopener noreferrer';if(version.url.startsWith('https:'))a.target='_blank';document.body.append(a);a.click();a.remove()}
    }catch(error){if(error.name!=='AbortError'){const message=['SecurityError','NotAllowedError'].includes(error.name)?'浏览器未允许保存到此位置。请重新选择文件夹，或切换到浏览器默认下载位置。':error.message;toast('保存未完成：'+message);status('保存未完成：'+message,true);if(!$('workbenchPreferences').open)$('workbenchPreferences').showModal()}}
    finally{downloading=false;$('saveImage').removeAttribute('aria-busy')}
  }
  return {ready,unlock:()=>unlock().catch(()=>{}),play,download};
}
