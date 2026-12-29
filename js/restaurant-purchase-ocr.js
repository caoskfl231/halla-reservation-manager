import {parseReceipt,receiptReadComplete,preferReceiptRead} from './restaurant-purchase-recognition.js?v=receipt-layout-recovery-02';
import {detectStatementRulings,statementRowBands,cleanStatementBand,statementBandCells} from './restaurant-statement-grid.js?v=1';
// WebKit on older phones can reject createImageBitmap for otherwise valid
// photos. Decode via the normal image element when the bitmap API is missing
// or rejects; the same helper is embedded in the sandboxed OCR frame.
export async function decodeReceiptImage(blob,preferBitmap=true){
 if(preferBitmap&&typeof createImageBitmap==='function'){
  try{const source=await createImageBitmap(blob);return {source,width:source.width,height:source.height,close:()=>source.close?.()};}catch{}
 }
 const url=URL.createObjectURL(blob),source=new Image();
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>done(Error('사진을 열 수 없습니다. JPG 또는 PNG 사진으로 다시 선택해 주세요.')),25000);
   function done(error){clearTimeout(timer);source.onload=source.onerror=null;error?reject(error):resolve();}
   source.onload=()=>done();source.onerror=()=>done(Error('사진을 열 수 없습니다. JPG 또는 PNG 사진으로 다시 선택해 주세요.'));source.src=url;
  });
  const width=source.naturalWidth||source.width,height=source.naturalHeight||source.height;
  if(!width||!height)throw Error('사진 크기를 확인할 수 없습니다.');
  return {source,width,height,close:()=>{source.onload=source.onerror=null;source.removeAttribute('src');URL.revokeObjectURL(url);}};
 }catch(e){URL.revokeObjectURL(url);throw e;}
}
function freeReceiptCanvas(canvas){if(canvas){canvas.width=1;canvas.height=1;}}
export function isMobileReceiptDevice(nav=globalThis.navigator){
 return !!(nav&&(nav.userAgentData?.mobile||/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent||'')||(/Mac/i.test(nav.platform||'')&&nav.maxTouchPoints>1)));
}
export function receiptImageSize(width,height,mobile=false){
 const scale=Math.min(3,2600/width,4000/height,mobile?Math.sqrt(4800000/(width*height)):Infinity);
 return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))];
}
// Find an isolated light sheet against a darker background. Fit all four paper edges
// from interior boundary samples; use the original image whenever detection is uncertain.
function paperCorners(ctx,w,h){
 const scale=Math.min(1,320/w,420/h),sw=Math.round(w*scale),sh=Math.round(h*scale);
 const small=document.createElement('canvas');small.width=sw;small.height=sh;
 const c=small.getContext('2d',{willReadFrequently:true});c.drawImage(ctx.canvas,0,0,sw,sh);
 const rgba=c.getImageData(0,0,sw,sh).data,N=sw*sh;freeReceiptCanvas(small);let fallback=null,fallbackSize=0;
 for(const threshold of [195,185,175]){
  const mask=new Uint8Array(N),q=new Int32Array(N);for(let i=0;i<N;i++){
   const j=i*4,r=rgba[j],g=rgba[j+1],b=rgba[j+2];mask[i]=Math.min(r,g,b)>=threshold&&Math.max(r,g,b)-Math.min(r,g,b)<52?1:0;
  }
  let best=null;
  for(let i=0;i<N;i++)if(mask[i]===1){
   let start=0,end=1,x0=sw,x1=0,y0=sh,y1=0;q[0]=i;mask[i]=2;
   while(start<end){const at=q[start++],x=at%sw,y=Math.floor(at/sw);
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
    for(const t of [x>0?at-1:-1,x<sw-1?at+1:-1,y>0?at-sw:-1,y<sh-1?at+sw:-1])if(t>=0&&mask[t]===1){mask[t]=2;q[end++]=t;}
   }
   const bw=x1-x0+1,bh=y1-y0+1;
   if(end>N*.10&&end/(bw*bh)>.60&&bw>=sw*.2&&bh>=sh*.3&&x0>1&&y0>1&&x1<sw-2&&y1<sh-2&&(!best||end>best.pts.length))best={pts:q.slice(0,end),x0,x1,y0,y1};
  }
  if(!best)continue;
  // Creased or torn receipts do not always have four straight edges.
  // Retain a conservative expanded bounding rectangle as the fallback.
  if(best.pts.length>fallbackSize){
   const pad=Math.max(5,Math.round(Math.min(sw,sh)*.025));
   const x0=Math.max(0,(best.x0-pad)/scale),y0=Math.max(0,(best.y0-pad)/scale),x1=Math.min(w-1,(best.x1+pad)/scale),y1=Math.min(h-1,(best.y1+pad)/scale);
   fallback=[[x0,y0],[x1,y0],[x0,y1],[x1,y1]];fallbackSize=best.pts.length;
  }
  const L=new Array(sh).fill(sw),R=new Array(sh).fill(-1),T=new Array(sw).fill(sh),B=new Array(sw).fill(-1);
  for(const k of best.pts){const x=k%sw,y=Math.floor(k/sw);L[y]=Math.min(L[y],x);R[y]=Math.max(R[y],x);T[x]=Math.min(T[x],y);B[x]=Math.max(B[x],y);}
  const fit=(v,lo,hi)=>{const pts=[];for(let i=Math.ceil(lo+(hi-lo)*.22);i<hi-(hi-lo)*.22;i++)if(v[i]>=0&&v[i]<Math.max(sw,sh))pts.push([i,v[i]]);if(pts.length<12)return null;
   const mx=pts.reduce((s,p)=>s+p[0],0)/pts.length,my=pts.reduce((s,p)=>s+p[1],0)/pts.length,den=pts.reduce((s,p)=>s+(p[0]-mx)**2,0);if(!den)return null;
   const m=pts.reduce((s,p)=>s+(p[0]-mx)*(p[1]-my),0)/den,b=my-m*mx,err=pts.reduce((s,p)=>s+Math.abs(p[1]-m*p[0]-b),0)/pts.length;return err<5?{m,b}:null;
  };
  const l=fit(L,best.y0,best.y1),r=fit(R,best.y0,best.y1),t=fit(T,best.x0,best.x1),b=fit(B,best.x0,best.x1);
  if(!l||!r||!t||!b||Math.abs(l.m)>.35||Math.abs(r.m)>.35||Math.abs(t.m)>.35||Math.abs(b.m)>.35)continue;
  const cross=(v,h)=>{const y=(h.m*v.b+h.b)/(1-h.m*v.m);return [(v.m*y+v.b)/scale,y/scale]};
  const corners=[cross(l,t),cross(r,t),cross(l,b),cross(r,b)];
  if(corners.every(([x,y])=>x>=0&&x<w&&y>=0&&y<h))return corners;
 }
 return fallback;
}
// Flatten uneven illumination with interpolated local bright-background estimates.
export function flattenReceiptLighting(image){
 const {width:w,height:h,data}=image,step=Math.max(24,Math.round(Math.min(w,h)/28)),cols=Math.ceil(w/step),rows=Math.ceil(h/step),background=new Float32Array(cols*rows),hist=new Uint32Array(256);
 const gray=i=>Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2]);
 for(let by=0;by<rows;by++)for(let bx=0;bx<cols;bx++){
  hist.fill(0);let count=0;for(let y=by*step;y<Math.min(h,(by+1)*step);y+=2)for(let x=bx*step;x<Math.min(w,(bx+1)*step);x+=2){hist[gray((y*w+x)*4)]++;count++;}
  let sum=0,level=255;for(let k=0;k<256;k++){sum+=hist[k];if(sum>=count*.82){level=k;break}}background[by*cols+bx]=Math.max(105,level);
 }
 const bound=(n,max)=>Math.max(0,Math.min(max,n));
 for(let y=0;y<h;y++){const fy=y/step-.5,iy=Math.floor(fy),y0=bound(iy,rows-1),y1=bound(iy+1,rows-1),dy=fy-iy;for(let x=0;x<w;x++){const fx=x/step-.5,ix=Math.floor(fx),x0=bound(ix,cols-1),x1=bound(ix+1,cols-1),dx=fx-ix;const bg=(background[y0*cols+x0]*(1-dx)+background[y0*cols+x1]*dx)*(1-dy)+(background[y1*cols+x0]*(1-dx)+background[y1*cols+x1]*dx)*dy;const i=(y*w+x)*4,v=Math.round(Math.max(0,Math.min(255,255-(bg-gray(i))*1.8)));data[i]=data[i+1]=data[i+2]=v;}}
 return image;
}
async function prepareImage(file,enhanced=true,mobile=false){
 const img=await decodeReceiptImage(file,false);let c,out,closed=false;
 try{
  c=document.createElement('canvas');
  [c.width,c.height]=receiptImageSize(img.width,img.height,mobile);
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img.source,0,0,c.width,c.height);img.close();closed=true;
  out=c;
  if(enhanced){
   const corners=paperCorners(ctx,c.width,c.height);
   // Phone photos of narrow and very long slips often have a wide background.
   // Evaluate the detected paper shape rather than the outer photograph alone.
   const paperWidth=corners?(Math.hypot(corners[1][0]-corners[0][0],corners[1][1]-corners[0][1])+Math.hypot(corners[3][0]-corners[2][0],corners[3][1]-corners[2][1]))/2:0;
   const paperHeight=corners?(Math.hypot(corners[2][0]-corners[0][0],corners[2][1]-corners[0][1])+Math.hypot(corners[3][0]-corners[1][0],corners[3][1]-corners[1][1]))/2:0;
   const narrowPaper=paperHeight>=c.height*.55&&paperWidth>=c.width*.16&&paperWidth/paperHeight<.50;
   if(corners&&(c.width/c.height<.55||narrowPaper||paperWidth*paperHeight>=c.width*c.height*.55)){
    const [tl,tr,bl,br]=corners,dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    const width=(dist(tl,tr)+dist(bl,br))/2,height=(dist(tl,bl)+dist(tr,br))/2,ratio=Math.min(2,1900/width,3800/height,mobile?Math.sqrt(4500000/(width*height)):Infinity);
    out=document.createElement('canvas');out.width=Math.round(width*ratio)+20;out.height=Math.round(height*ratio)+20;
    const dest=out.getContext('2d',{willReadFrequently:true}),data=ctx.getImageData(0,0,c.width,c.height).data,im=dest.createImageData(out.width,out.height);im.data.fill(255);
    for(let y=10;y<out.height-10;y++){const v=(y-10)/(out.height-21),lx=tl[0]+v*(bl[0]-tl[0]),ly=tl[1]+v*(bl[1]-tl[1]),rx=tr[0]+v*(br[0]-tr[0]),ry=tr[1]+v*(br[1]-tr[1]);for(let x=10;x<out.width-10;x++){
     const u=(x-10)/(out.width-21),sx=Math.max(0,Math.min(c.width-1,Math.round(lx+u*(rx-lx)))),sy=Math.max(0,Math.min(c.height-1,Math.round(ly+u*(ry-ly)))),j=(sy*c.width+sx)*4,k=(y*out.width+x)*4,g=.299*data[j]+.587*data[j+1]+.114*data[j+2];
     im.data[k]=im.data[k+1]=im.data[k+2]=g;
    }}dest.putImageData(flattenReceiptLighting(im),0,0);
   }else{ctx.putImageData(flattenReceiptLighting(ctx.getImageData(0,0,c.width,c.height)),0,0);}
  }
  return await new Promise((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(Error('이미지 변환 실패')),'image/png'));
 }finally{if(!closed)img.close();if(out!==c)freeReceiptCanvas(out);freeReceiptCanvas(c);}
}
// Long slips lose tiny characters when a detector resizes the whole
// document to 1280px. Divide the already cropped paper into full-width
// contiguous regions at the lowest-ink seams, keeping every pixel once.
export function receiptTileBounds({width:w,height:h,data},mobile=false){
 if(w<=0||h<1500||h/w<2.8)return [[0,h]];
 const count=Math.min(5,Math.max(2,Math.ceil(h/(w*2.25)),mobile?Math.ceil(h/1450):0)),cuts=[0];
 for(let i=1;i<count;i++){
  const target=Math.round(h*i/count),radius=Math.round(Math.min(h/count*.18,w*.30)),start=Math.max(cuts.at(-1)+1,target-radius),end=Math.min(h-1,target+radius);
  let best=Infinity,seam=target;
  for(let y=start;y<=end;y+=2){
   let ink=0;
   for(let dy=-2;dy<=2;dy++)for(let x=0;x<w;x+=3)if(data[(Math.max(0,Math.min(h-1,y+dy))*w+x)*4]<120)ink++;
   const score=ink+Math.abs(y-target)/Math.max(1,radius);
   if(score<best){best=score;seam=y;}
  }
  cuts.push(seam);
 }
 cuts.push(h);
 return cuts.slice(1).map((bottom,i)=>[cuts[i],bottom]);
}
async function longReceiptTiles(blob,mobile=false){
 const img=await decodeReceiptImage(blob);let c;
 try{
  if(img.height<1500||img.height/img.width<2.8)return [blob];
  c=document.createElement('canvas');c.width=img.width;c.height=img.height;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img.source,0,0);
  const bounds=receiptTileBounds(ctx.getImageData(0,0,c.width,c.height),mobile),blobs=[];
  // Sequentially encode each tile so phones never hold all tile canvases at once.
  for(const [top,bottom] of bounds){
   const tile=document.createElement('canvas');tile.width=c.width;tile.height=bottom-top;
   try{tile.getContext('2d').drawImage(c,0,top,c.width,bottom-top,0,0,c.width,bottom-top);
    blobs.push(await new Promise((resolve,reject)=>tile.toBlob(b=>b?resolve(b):reject(Error('긴 영수증 구역 변환 실패')),'image/png')));
   }finally{freeReceiptCanvas(tile);}
  }
  return blobs;
 }finally{img.close();freeReceiptCanvas(c);}
}
// A full table can contain dozens of mostly empty lines. Do a high-resolution
// split scan of wide documents, keeping every row and both header/footer.
async function statementRegions(file){
 const img=new Image(),url=URL.createObjectURL(file);
 try{
  img.src=url;await img.decode();
  if(img.width/img.height<.55)return [];
  const c=document.createElement('canvas'),scale=Math.min(3,2600/img.width,4000/img.height);
  c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,c.width,c.height);
  const im=flattenReceiptLighting(ctx.getImageData(0,0,c.width,c.height));ctx.putImageData(im,0,0);
  // Pick a low-ink seam near the centre to avoid cutting a printed row.
  let seam=Math.round(c.height*.5),best=Infinity;
  for(let y=Math.round(c.height*.40);y<Math.round(c.height*.60);y+=3){
   let ink=0;for(let dy=-4;dy<=4;dy+=2)for(let x=Math.round(c.width*.07);x<c.width*.93;x+=4)if(im.data[((y+dy)*c.width+x)*4]<150)ink++;
   if(ink<best){best=ink;seam=y;}
  }
  const blobs=[];
  for(const [top,bottom] of [[0,seam],[seam,c.height]]){
   const tile=document.createElement('canvas');tile.width=c.width;tile.height=bottom-top;
   const tc=tile.getContext('2d');tc.drawImage(c,0,top,c.width,bottom-top,0,0,c.width,bottom-top);
   blobs.push(await new Promise((resolve,reject)=>tile.toBlob(b=>b?resolve(b):reject(Error('표 이미지 변환 실패')),'image/png')));
  }
  return blobs;
 }finally{URL.revokeObjectURL(url);}
}
// Physical row/cell scanning is separate from the ordinary text-page OCR.
async function prepareGridCells(file){
 const img=new Image(),url=URL.createObjectURL(file);
 try{
  img.src=url;await img.decode();if(img.width/img.height<.48)return [];
  const small=document.createElement('canvas'),ratio=Math.min(768/img.width,1200/img.height,1);
  small.width=Math.round(img.width*ratio);small.height=Math.round(img.height*ratio);const sc=small.getContext('2d',{willReadFrequently:true});sc.drawImage(img,0,0,small.width,small.height);
  const geometry=detectStatementRulings(sc.getImageData(0,0,small.width,small.height));if(!geometry)return [];
  const full=document.createElement('canvas'),scale=Math.min(1.5,2200/img.width,3600/img.height);
  full.width=Math.round(img.width*scale);full.height=Math.round(img.height*scale);const fc=full.getContext('2d',{willReadFrequently:true});fc.drawImage(img,0,0,full.width,full.height);
  const source=fc.getImageData(0,0,full.width,full.height),cells=[];
  for(const [row,band] of statementRowBands(source,geometry).entries()){
   cleanStatementBand(flattenReceiptLighting(band));
   const canvas=document.createElement('canvas');canvas.width=band.width;canvas.height=band.height;canvas.getContext('2d').putImageData(new ImageData(band.data,band.width,band.height),0,0);
   const parts=statementBandCells(band);
   // Blank numbered rows have at most a few narrow marks. Keep the whole
   // header and all data rows, skipping only nearly empty bands.
   if(row>7&&parts.filter(c=>c.right-c.x>band.height*.9).length===0)continue;
   for(const {x,right} of parts){
    const w=right-x,h=band.height,cell=document.createElement('canvas'),padding=6;
    cell.width=w+padding*2;cell.height=h+padding*2;const ctx=cell.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,cell.width,cell.height);ctx.drawImage(canvas,x,0,w,h,padding,padding,w,h);
    const blob=await new Promise(resolve=>cell.toBlob(resolve,'image/png'));if(blob)cells.push({row,x,blob});
   }
  }
  return cells.length<=450?cells:[];
 }finally{URL.revokeObjectURL(url)}
}
// Use the same pinned browser-only OCR architecture as the existing bank image recognition.
// The sandboxed frame has no same-origin credentials or access to the parent page.
function runOCR(blob,progress,language="kor+eng",psm="6",cells=null,timeoutMs=120000){
 const frame=document.createElement('iframe');frame.hidden=true;frame.setAttribute('sandbox','allow-scripts');
 frame.srcdoc=`<!doctype html><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"><\/script><script>
 onmessage=async e=>{if(e.source!==parent||e.data?.type!=='ocr')return;
 let worker;try{
  if(!globalThis.Tesseract)throw Error('OCR 모듈을 불러오지 못했습니다.');
  worker=await Tesseract.createWorker(e.data.language,1,{cacheMethod:'none',workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',logger:m=>parent.postMessage({type:'progress',status:m.status,progress:m.progress},'*')});
  await worker.setParameters({tessedit_pageseg_mode:e.data.psm,preserve_interword_spaces:'1'});
  const texts=[];
  if(e.data.cells){
   const rows=new Map();for(const c of e.data.cells){const result=await worker.recognize(c.blob),v=result.data.text.replace(/\\s+/g,' ').trim();if(v&&result.data.confidence>=30){if(!rows.has(c.row))rows.set(c.row,[]);rows.get(c.row).push({x:c.x,v});}}
   for(const [row,parts] of [...rows].sort((a,b)=>a[0]-b[0]))texts.push(parts.sort((a,b)=>a.x-b.x).map(p=>p.v).join(' '));
  }else for(const img of (e.data.blobs||[e.data.blob])){const result=await worker.recognize(img);texts.push(result.data.text);}
  parent.postMessage({type:'result',text:texts.join('\\n')},'*');
 }catch(e){parent.postMessage({type:'error',message:String(e.message||e)},'*');}finally{if(worker)await worker.terminate();}
 };<\/script>`;
 return new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>done(Error('사진 인식 시간이 초과되었습니다. 인터넷 연결을 확인하거나 원본 문자를 붙여넣어 주세요.')),timeoutMs);
  const done=(error,value)=>{clearTimeout(timeout);window.removeEventListener('message',receive);frame.remove();if(error)reject(error);else resolve(value)};
  const receive=e=>{if(e.source!==frame.contentWindow)return;const d=e.data||{};if(d.type==='progress')progress(d.status,d.progress);else if(d.type==='result')done(null,d.text);else if(d.type==='error')done(Error('사진 인식 모듈 또는 언어 모델을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'));};
  window.addEventListener('message',receive);frame.onload=()=>frame.contentWindow.postMessage({type:'ocr',blobs:Array.isArray(blob)?blob:[blob],language,psm,cells},'*');document.body.append(frame);
 });
}
// Local-only Korean PP-OCRv5: model files are downloaded; the photo never leaves the browser.
// The model runs in the same restricted iframe as the existing OCR engine.
async function paddleReceiptTask(event){
 if(event.source!==parent||event.data?.type!=='paddle')return;
 const notify=(status,progress)=>parent.postMessage({type:'progress',status,progress},'*');
 let det,rec;
 try{
  if(!globalThis.ort)throw Error('한글 OCR 실행 모듈 로딩 실패');
  ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
  ort.env.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
  const base='https://huggingface.co/Rheechan/paddleocr-v5-korean-onnx/resolve/main/';
  const fetchModel=async(name,hash)=>{const r=await fetch(base+name,{credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw Error('모델 다운로드 실패');const data=await r.arrayBuffer();const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');if(digest!==hash)throw Error('모델 무결성 검증 실패');return data;};
  notify('loading',0);
  const [d,r,dict]=await Promise.all([(event.data.cells?Promise.resolve(null):fetchModel('det.onnx','a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d')),fetchModel('rec.onnx','322f140154c820fcb83c3d24cfe42c9ec70dd1a1834163306a7338136e4f1eaa'),fetchModel('dict.txt','a88071c68c01707489baa79ebe0405b7beb5cca229f4fc94cc3ef992328802d7')]);
  const dictionary=['',...new TextDecoder().decode(dict).split(/\r?\n/).filter(x=>x!==''),' '];
  const options={executionProviders:['wasm'],graphOptimizationLevel:'all'};
  if(d)det=await ort.InferenceSession.create(d,options);rec=await ort.InferenceSession.create(r,options);
  notify('loading',1);
  if(event.data.cells){
   const rows=new Map();let n=0;
   for(const c of event.data.cells){
    const img=await decodeReceiptImage(c.blob),R=48,iw=Math.max(8,Math.min(2048,Math.round(img.width*R/img.height))),rw=Math.max(160,Math.ceil(iw/8)*8),cv=document.createElement('canvas');cv.width=iw;cv.height=R;
    const ctx=cv.getContext('2d',{willReadFrequently:true});ctx.fillStyle='white';ctx.fillRect(0,0,iw,R);ctx.drawImage(img.source,0,0,iw,R);img.close();
    const p=ctx.getImageData(0,0,iw,R).data;freeReceiptCanvas(cv);const grid=new Float32Array(3*R*rw);grid.fill(1);
    for(let y=0;y<R;y++)for(let x=0;x<iw;x++){const j=(y*iw+x)*4;for(let k=0;k<3;k++)grid[k*R*rw+y*rw+x]=(p[j+2-k]/255-.5)*2;}
    const result=await rec.run({[rec.inputNames[0]]:new ort.Tensor('float32',grid,[1,3,R,rw])}),output=result[rec.outputNames[0]],steps=output.dims.at(-2),classes=output.dims.at(-1),vals=output.data;
    if(classes!==dictionary.length&&classes!==dictionary.length-1)throw Error('한글 사전 버전 불일치');
    let value='',prev=-1,sum=0,count=0;for(let t=0;t<steps;t++){let best=0,max=vals[t*classes];for(let k=1;k<classes;k++)if(vals[t*classes+k]>max){max=vals[t*classes+k];best=k;}if(best&&best!==prev){value+=dictionary[best]||'';sum+=max;count++;}prev=best;}
    value=value.trim();if(value&&count&&sum/count>=.52){if(!rows.has(c.row))rows.set(c.row,[]);rows.get(c.row).push({x:c.x,value});}
    notify('reading',++n/event.data.cells.length);
   }
   const text=[...rows].sort((a,b)=>a[0]-b[0]).map(([,parts])=>parts.sort((a,b)=>a.x-b.x).map(v=>v.value).join(' ')).join('\n');
   if(!text.trim())throw Error('표 셀 인식 결과가 비어 있습니다.');parent.postMessage({type:'result',text},'*');return;
  }
  const allText=[],parts=event.data.blobs||[event.data.blob];
  for(const [tileIndex,part] of parts.entries()){
  const img=await decodeReceiptImage(part),canvas=document.createElement('canvas');
  canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(img.source,0,0);img.close();
  try{
  const limit=event.data.mobile&&parts.length>1?1280:canvas.width/canvas.height>=.55?1664:1280;
  const dw=Math.max(32,Math.round(canvas.width*Math.min(1,limit/Math.max(canvas.width,canvas.height))/32)*32),dh=Math.max(32,Math.round(canvas.height*Math.min(1,limit/Math.max(canvas.width,canvas.height))/32)*32);
  const bitmap=document.createElement('canvas');bitmap.width=dw;bitmap.height=dh;const bc=bitmap.getContext('2d',{willReadFrequently:true});bc.drawImage(canvas,0,0,dw,dh);const pixels=bc.getImageData(0,0,dw,dh).data,N=dw*dh;
  freeReceiptCanvas(bitmap);
  const data=new Float32Array(N*3),means=[.485,.456,.406],stds=[.229,.224,.225];for(let i=0;i<N;i++)for(let c=0;c<3;c++)data[c*N+i]=(pixels[i*4+2-c]/255-means[c])/stds[c];
  notify('detecting',tileIndex/parts.length);
  const detection=await det.run({[det.inputNames[0]]:new ort.Tensor('float32',data,[1,3,dh,dw])}),out=detection[det.outputNames[0]],H=out.dims.at(-2),W=out.dims.at(-1),prob=out.data;
  if(!(H>0&&W>0&&H*W===prob.length))throw Error('문자 영역 인식 실패');
  const visited=new Uint8Array(H*W),queue=new Int32Array(H*W),boxes=[];
  for(let k=0;k<prob.length;k++)if(!visited[k]&&prob[k]>=.3){
   let start=0,end=1,sum=0,sx=0,sy=0,xx=0,yy=0,xy=0;queue[0]=k;visited[k]=1;
   while(start<end){const i=queue[start++],x=i%W,y=Math.floor(i/W);sum+=prob[i];sx+=x;sy+=y;xx+=x*x;yy+=y*y;xy+=x*y;
    for(const j of [x>0?i-1:-1,x<W-1?i+1:-1,y>0?i-W:-1,y<H-1?i+W:-1])if(j>=0&&!visited[j]&&prob[j]>=.3){visited[j]=1;queue[end++]=j;}}
   if(end<6||sum/end<.46)continue;
   const cx=sx/end,cy=sy/end,angle=.5*Math.atan2(2*(xy/end-cx*cy),xx/end-cx*cx-(yy/end-cy*cy));
   // Text on receipts is near horizontal; use the component axis to straighten each line.
   const theta=Math.abs(angle)<.45?angle:0,cos=Math.cos(theta),sin=Math.sin(theta);let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity;
   for(let i=0;i<end;i++){const x=queue[i]%W-cx,y=Math.floor(queue[i]/W)-cy,u=x*cos+y*sin,v=-x*sin+y*cos;a=Math.min(a,u);b=Math.min(b,v);c=Math.max(c,u);d=Math.max(d,v);}
   let w=c-a+1,h=d-b+1;if(w<3||h<3||w/h<.30||h>H*.17)continue;
   const margin=Math.min(12,Math.max(2,Math.min(w,h)*.62));a-=margin;b-=margin;c+=margin;d+=margin;w=c-a;h=d-b;
   boxes.push({cx,cy,cos,sin,a,b,w,h,x:cx+(a+c)/2*cos-(b+d)/2*sin,y:cy+(a+c)/2*sin+(b+d)/2*cos});
  }
  if(!boxes.length)continue;
  boxes.sort((a,b)=>a.y-b.y);const lines=[];
  // Process detections in reading order and retain horizontal separation between numeric columns.
  const rx=canvas.width/W,ry=canvas.height/H;
  for(let n=0;n<Math.min(220,boxes.length);n++){
   const b=boxes[n],rawWidth=Math.max(8,Math.round(b.w*rx)),rawHeight=Math.max(8,Math.round(b.h*ry)),R=48,iw=Math.max(8,Math.min(2048,Math.round(rawWidth*R/rawHeight))),rw=Math.max(160,Math.ceil(iw/8)*8);
   const temp=document.createElement('canvas');temp.height=rawHeight;temp.width=rawWidth;const tt=temp.getContext('2d');tt.fillStyle='white';tt.fillRect(0,0,rawWidth,rawHeight);tt.setTransform(b.cos,-b.sin*ry/rx,b.sin*rx/ry,b.cos,-(b.cos*b.cx+b.sin*b.cy+b.a)*rx,(b.sin*b.cx-b.cos*b.cy-b.b)*ry);tt.drawImage(canvas,0,0);tt.resetTransform();
   const crop=document.createElement('canvas');crop.width=iw;crop.height=R;const cc=crop.getContext('2d',{willReadFrequently:true});cc.drawImage(temp,0,0,iw,R);const p=cc.getImageData(0,0,iw,R).data;freeReceiptCanvas(temp);freeReceiptCanvas(crop);const grid=new Float32Array(3*R*rw);
   for(let y=0;y<R;y++)for(let x=0;x<iw;x++){const j=(y*iw+x)*4;for(let c=0;c<3;c++)grid[c*R*rw+y*rw+x]=(p[j+2-c]/255-.5)*2;}
   try{const result=await rec.run({[rec.inputNames[0]]:new ort.Tensor('float32',grid,[1,3,R,rw])}),output=result[rec.outputNames[0]],steps=output.dims.at(-2),classes=output.dims.at(-1),vals=output.data;if(classes!==dictionary.length&&classes!==dictionary.length-1)throw Error('한글 사전 버전 불일치');
    let text='',prev=-1,score=0,count=0;for(let t=0;t<steps;t++){let best=0,max=vals[t*classes];for(let c=1;c<classes;c++){const v=vals[t*classes+c];if(v>max){max=v;best=c;}}if(best!==0&&best!==prev){text+=dictionary[best]||'';score+=max;count++;}prev=best;}
    text=text.trim();if(text&&count&&score/count>=(b.w/b.h<.65?.65:.38)){let line=lines.find(l=>Math.abs(l.y-b.y)<=Math.min(l.h,b.h)*.48);if(!line){line={y:b.y,h:b.h,parts:[]};lines.push(line);}line.parts.push({x:b.x,text});}
   }catch(e){if(String(e).includes('사전'))throw e;}
   notify('reading',(tileIndex+(n+1)/Math.min(220,boxes.length))/parts.length);
  }
  const text=lines.sort((a,b)=>a.y-b.y).map(l=>l.parts.sort((a,b)=>a.x-b.x).map(v=>v.text).join('  ')).join('\n');
  if(text.trim()){allText.push(text);parent.postMessage({type:'partial',text:allText.join('\n')},'*');}
  }finally{freeReceiptCanvas(canvas);}
  }
  if(!allText.length)throw Error('한글 OCR 결과가 비어 있습니다.');
  parent.postMessage({type:'result',text:allText.join('\n')},'*');
 }catch(e){parent.postMessage({type:'error',message:String(e?.message||e)},'*');}finally{if(det)await det.release();if(rec)await rec.release();}
}
function runPaddleOCR(blob,progress,cells=null,timeoutMs=100000,mobile=false){
 const frame=document.createElement('iframe');frame.hidden=true;frame.setAttribute('sandbox','allow-scripts');
 frame.srcdoc='<!doctype html><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.js"><'+'/script><script>'+decodeReceiptImage.toString()+';'+freeReceiptCanvas.toString()+';onmessage='+paddleReceiptTask.toString()+';<'+ '/script>';
 return new Promise((resolve,reject)=>{let partial='';const timer=setTimeout(()=>finish(partial?null:Error('한글 OCR 대기 시간 초과'),partial),timeoutMs);const finish=(e,v)=>{clearTimeout(timer);window.removeEventListener('message',receive);frame.remove();e?reject(e):resolve(v)};const receive=e=>{if(e.source!==frame.contentWindow)return;const d=e.data||{};if(d.type==='progress')progress(d.status,d.progress);else if(d.type==='partial')partial=String(d.text||'');else if(d.type==='result')finish(null,d.text);else if(d.type==='error')finish(partial?null:Error(d.message),partial);};window.addEventListener('message',receive);frame.onload=()=>frame.contentWindow.postMessage({type:'paddle',blob:Array.isArray(blob)?null:blob,blobs:Array.isArray(blob)?blob:null,cells,mobile},'*');document.body.append(frame);});
}

// Keep ordinary recognition responsive. Retry incomplete results within the
// existing deadline; a complete item-less card slip needs no slow fallback.
// The explicit detailed retry keeps the previously captured text on failure.
export async function runReceiptOCRPasses({suppliers=[],initialText='',precise=false,mobile=false,primary,alternate,extra,now=Date.now,setStatus=()=>{}}){
 const deadline=now()+(mobile?(precise?180000:145000):(precise?90000:60000));
 let text=String(initialText||''),lastError;const errors=[];
 const complete=t=>receiptReadComplete(t,suppliers);
 const usableSlip=t=>{const r=parseReceipt(t,suppliers);return r.type==='card'&&r.supplierName&&r.date&&r.total>0&&r.approval&&!r.rows.length&&!/상품명|품목명|품명|\[\s*POS\s+\d+\s*\]|총\s*구\s*매\s*액/.test(r.text)};
 const attempt=async(fn,max)=>{
  const remaining=deadline-now();if(!fn||remaining<3000)return;
  try{const value=await fn(Math.min(remaining,max));if(value?.trim())text=preferReceiptRead(text,value,suppliers);}
  catch(e){lastError=e;errors.push(String(e?.message||e));}
 };
 if(!precise||!text.trim()||(mobile&&!complete(text))){
  await attempt(primary,mobile?(precise?115000:105000):38000);
  if((!precise||mobile)&&(complete(text)||usableSlip(text)))return text;
 }
 // Missing essential fields or a partial item table needs a bounded fallback.
 await attempt(alternate,mobile?60000:precise?40000:60000);
 if(!complete(text)){
  const parsed=parseReceipt(text,suppliers);
  const table=parsed.type==='statement'&&!parsed.liquor&&/품\s*(?:목|명)|상\s*품\s*명|규\s*격/.test(parsed.text)&&/단\s*가|금\s*액|수\s*량/.test(parsed.text);
  // For an incomplete table, perform a bounded physical-column pass
  // automatically if the original recognition deadline still allows it.
  // Retain the best read and do not lengthen the quick-mode deadline.
  if(precise)await attempt(extra,90000);
  else if(table&&deadline-now()>=12000)await attempt(extra,mobile?35000:25000);
 }
 if(!text.trim()){
  if(errors.some(e=>e.includes('사진을 열 수 없습니다')))throw Error('사진을 열 수 없습니다. JPG 또는 PNG 사진으로 다시 선택해 주세요.');
  if(errors.some(e=>/모델|모듈|download|network|fetch|wasm|WebAssembly/i.test(e)))throw Error('한글 인식 모델을 실행하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');
  throw Error(lastError?'제한 시간 내에 글자를 읽지 못했습니다. 다시 인식하거나 원본 문자를 입력해 주세요.':'사진에서 글자를 읽지 못했습니다. 더 선명한 사진을 선택해 주세요.');
 }
 return text;
}
export async function recognizePurchasePhoto(photo,suppliers,setStatus=()=>{},options={}){
 const mobile=options.mobile??isMobileReceiptDevice();
 const progress=(status,p)=>setStatus('보조 문자 인식 중… '+(Number.isFinite(p)?Math.round(p*100)+'%':''));
 let prepared,tiles;
 const image=()=>prepared||(setStatus(mobile?'휴대폰 사진을 인식하기 좋게 준비 중…':'사진을 인식하기 좋게 준비 중…'),prepared=prepareImage(photo,true,mobile));
 const parts=()=>tiles||(tiles=image().catch(async()=>{
  setStatus('이미지 처리 방식을 바꿔 다시 준비합니다…');
  return prepareImage(photo,false,mobile);
 }).then(img=>longReceiptTiles(img,mobile).catch(()=>[img])));
 const withImage=async(ms,fn)=>{const started=Date.now(),img=await parts(),remaining=ms-(Date.now()-started);if(remaining<1000)throw Error('이미지 준비 시간 초과');return fn(img,remaining);};
 return runReceiptOCRPasses({suppliers,precise:!!options.precise,mobile,initialText:options.precise?options.initialText:'',
  setStatus,
  primary:ms=>withImage(ms,(img,left)=>runPaddleOCR(img.length===1?img[0]:img,(status,p)=>setStatus((status==='loading'?'무료 한글 인식 모델 준비':status==='detecting'?'영수증의 문자 영역 찾는 중':'영수증 글자 읽는 중')+' '+Math.round(p*100)+'%'),null,left,mobile)),
  alternate:async ms=>{setStatus('다른 문자 인식 방식으로 확인합니다…');return withImage(ms,(img,left)=>runOCR(img,progress,'kor+eng','4',null,left));},
  extra:async ms=>{
   const started=Date.now();setStatus('정밀 인식: 표의 품목 칸을 구역별로 읽습니다…');
   const cells=await prepareGridCells(photo);
   if(ms-(Date.now()-started)<3000)return '';
   if(cells.length)return runPaddleOCR(null,(status,p)=>setStatus('거래명세표 칸 인식 중… '+Math.round(p*100)+'%'),cells,ms-(Date.now()-started),mobile);
   const regions=await statementRegions(photo),remaining=ms-(Date.now()-started);
   if(remaining<3000)return '';
   return runOCR(regions.length?regions:await parts(),progress,'kor+eng','6',null,remaining);
  }
 });
}
