// Browser-only grid rectification. Detect repeated horizontal table rulings in a
// narrow strip and follow them jointly across a fold. No document-specific
// coordinates, amounts, suppliers or item names are used.
export function detectStatementRulings({width:w,height:h,data}){
 if(w<200||h<180||w/h<.48)return null;
 const grey=new Uint8Array(w*h),integral=new Uint32Array((w+1)*(h+1)),stride=w+1;
 for(let y=0;y<h;y++){let sum=0;for(let x=0;x<w;x++){const k=y*w+x,j=k*4;grey[k]=Math.round(.299*data[j]+.587*data[j+1]+.114*data[j+2]);sum+=grey[k];integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+sum;}}
 const ink=new Uint8Array(w*h),radius=Math.max(6,Math.round(w/62));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const a=Math.max(0,x-radius),b=Math.min(w,x+radius+1),c=Math.max(0,y-radius),d=Math.min(h,y+radius+1),avg=(integral[d*stride+b]-integral[c*stride+b]-integral[d*stride+a]+integral[c*stride+a])/((b-a)*(d-c)),g=grey[y*w+x];
  ink[y*w+x]=g<165&&g<avg-24?1:0;
 }
 const at=(x,y)=>x>=0&&x<w&&y>=0&&y<h?ink[y*w+x]:0;
 const anchor=Math.round(w*.792),half=Math.round(w*.052),profile=new Uint16Array(h);
 for(const slope of [-.12,-.09,-.06,-.03,0,.03,.06,.09,.12])for(let y=0;y<h;y++){
  let n=0;for(let x=anchor-half;x<anchor+half;x++)n+=at(x,Math.round(y+slope*(x-anchor)));
  if(n>profile[y])profile[y]=n;
 }
 const low=Math.round(half*2*.42),separation=Math.max(6,Math.round(w*.012)),peaks=[];
 // Nonmax suppression leaves one seed per visible ruling.
 const candidates=Array.from({length:h},(_,i)=>i).filter(y=>profile[y]>=low&&profile[y]>=profile[y-1]&&profile[y]>=profile[y+1]).sort((a,b)=>profile[b]-profile[a]);
 for(const y of candidates)if(!peaks.some(p=>Math.abs(y-p)<separation))peaks.push(y);
 peaks.sort((a,b)=>a-b);
 // Ignore isolated edges and require a regularly spaced run of ruled rows.
 const runs=[];let current=[];
 for(const y of peaks){if(current.length&&((y-current.at(-1))<w*.012||(y-current.at(-1))>w*.065)){runs.push(current);current=[];}current.push(y);}runs.push(current);
 const run=runs.filter(a=>a.length>=7&&a.at(-1)-a[0]>w*.12).sort((a,b)=>b.length-a.length)[0];
 if(!run)return null;
 const spacing=run.slice(1).map((v,i)=>v-run[i]).sort((a,b)=>a-b),med=spacing[Math.floor(spacing.length/2)];
 if(spacing.filter(n=>n>=med*.60&&n<=med*1.65).length<spacing.length*.72)return null;
 const step=Math.max(5,Math.round(w/96)),maxShift=Math.round(w*.124),N=maxShift*2+1,dyMax=Math.max(3,Math.round(step*.625));
 const left=[anchor],right=[anchor];for(let x=anchor-step;x>=w*.052;x-=step)left.push(x);for(let x=anchor+step;x<=w*.973;x+=step)right.push(x);
 const xs=[...left.slice().reverse(),...right.slice(1)],segments=[];
 // Trace a common displacement through several neighboring row boundaries.
 // Dynamic programming prevents independent lines from hopping to another row.
 const trace=(positions,seeds)=>{
  let score=new Float32Array(N).fill(-1e6);score[maxShift]=0;const history=[];
  for(let k=1;k<positions.length;k++){
   const x0=positions[k-1],x1=positions[k],next=new Float32Array(N).fill(-1e6),parent=new Int8Array(N);
   for(let j=0;j<N;j++){
    const shift=j-maxShift;
    for(let dy=-dyMax;dy<=dyMax;dy++){
     const prev=j-dy;if(prev<0||prev>=N||score[prev]<-1e5)continue;
     let count=0;for(let t=0;t<=6;t++){const f=t/6,x=Math.round(x0+(x1-x0)*f),delta=Math.round(shift-dy*(1-f));for(const y of seeds)count+=at(x,y+delta);}
     const value=score[prev]+count/seeds.length-Math.abs(dy)*.14;
     if(value>next[j]){next[j]=value;parent[j]=dy;}
    }
   }
   score=next;history.push(parent);
  }
  let j=0;for(let i=1;i<N;i++)if(score[i]>score[j])j=i;
  const path=[j-maxShift];for(let k=history.length-1;k>=0;k--){j-=history[k][j];path.push(j-maxShift);}return path.reverse();
 };
 // First group includes the printed header while using the many parallel
 // data-row lines below it to estimate the deformation at the paper crease.
 for(let first=0;first<Math.min(run.length-1,61);first+=14){
  const last=Math.min(first+14,run.length-1),seedStart=first===0&&last>=10?first+4:first;
  const seeds=run.slice(seedStart,last+1);
  if(seeds.length<3)break;
  const offsets=[...trace(left,seeds).reverse(),...trace(right,seeds).slice(1)];
  if(offsets.some(v=>Math.abs(v)>=maxShift-1))continue;
  segments.push({rulings:run.slice(first,last+1),xs,offsets});
 }
 return segments.length?{width:w,height:h,segments}:null;
}
export function statementRowBands(source,geometry){
 const {width:w,height:h,data}=source,{width:gw,height:gh,segments}=geometry,sx=w/gw,sy=h/gh,output=[];
 const left=Math.max(0,Math.round(w*.052)),right=Math.min(w,Math.round(w*.96)),bandWidth=right-left;
 for(const {rulings,xs,offsets} of segments){
  const shifts=new Float32Array(bandWidth);let k=0;
  for(let x=0;x<bandWidth;x++){const gx=(x+left)/sx;while(k<xs.length-2&&gx>xs[k+1])k++;const p=Math.min(1,Math.max(0,(gx-xs[k])/(xs[k+1]-xs[k])));shifts[x]=sy*(offsets[k]+p*(offsets[k+1]-offsets[k]));}
  for(let i=0;i<rulings.length-1;i++){
   const gap=(rulings[i+1]-rulings[i])*sy;if(gap<9||gap>h*.08)continue;
   const height=Math.round(gap+2),pixels=new Uint8ClampedArray(bandWidth*height*4).fill(255);
   for(let y=0;y<height;y++)for(let x=0;x<bandWidth;x++){const srcY=Math.round(rulings[i]*sy+shifts[x]+y-1);if(srcY<0||srcY>=h)continue;const j=(srcY*w+x+left)*4,k=(y*bandWidth+x)*4;pixels[k]=data[j];pixels[k+1]=data[j+1];pixels[k+2]=data[j+2];}
   output.push({width:bandWidth,height,data:pixels,rowY:rulings[i]});
  }
 }
 return output;
}
export function cleanStatementBand(band){
 const {width:w,height:h,data}=band,cols=new Uint16Array(w),rows=new Uint16Array(h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(data[(y*w+x)*4]<120){cols[x]++;rows[y]++;}
 const vertical=new Uint8Array(w),horizontal=new Uint8Array(h);
 for(let x=0;x<w;x++)if(cols[x]>h*.82){for(let j=Math.max(0,x-1);j<=Math.min(w-1,x+1);j++)vertical[j]=1;}
 for(let y=0;y<h;y++)if(rows[y]>w*.65){for(let j=Math.max(0,y-1);j<=Math.min(h-1,y+1);j++)horizontal[j]=1;}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(vertical[x]||horizontal[y]){const k=(y*w+x)*4;data[k]=data[k+1]=data[k+2]=255;}
 // A slightly curved ruling may survive the projection filter. Remove only
 // isolated, thin connected components much wider than any ordinary glyph.
 const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
 for(let p=0;p<w*h;p++)if(!seen[p]&&data[p*4]<125){
  let n=1,head=0,minX=w,maxX=0,minY=h,maxY=0;queue[0]=p;seen[p]=1;
  while(head<n){const q=queue[head++],x=q%w,y=Math.floor(q/w);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
   for(let yy=-1;yy<=1;yy++)for(let xx=-1;xx<=1;xx++){const a=x+xx,b=y+yy,z=b*w+a;if(a>=0&&a<w&&b>=0&&b<h&&!seen[z]&&data[z*4]<125){seen[z]=1;queue[n++]=z;}}
  }
  const bw=maxX-minX+1,bh=maxY-minY+1;
  if(bw>Math.max(65,h*2.5)&&bw/bh>7&&bh<h*.65){for(let i=0;i<n;i++){const j=queue[i]*4;data[j]=data[j+1]=data[j+2]=255;}}
 }
 return band;
}

// The text fields in each rectified physical row are separated by the empty
// space between printed cells. Return image bounds, not guessed field values.
export function statementBandCells({width:w,height:h,data}){
 const dark=new Uint16Array(w);
 for(let y=Math.floor(h*.16);y<Math.ceil(h*.84);y++)for(let x=0;x<w;x++)if(data[(y*w+x)*4]<125)dark[x]++;
 const cells=[];let start=-1,last=-1,count=0;
 const finish=()=>{if(start>=0&&last-start>=2&&count>=Math.max(12,h*.45))cells.push({x:Math.max(0,start-3),right:Math.min(w,last+4)});start=last=-1;count=0;};
 for(let x=0;x<w;x++)if(dark[x]>1){if(last>=0&&x-last>Math.max(10,h*.39))finish();if(start<0)start=x;last=x;count+=dark[x];}
 finish();return cells;
}
