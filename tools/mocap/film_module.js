import {makeView} from '/tools/mocap/view.js';
window.film=async(clip,n)=>{
 const w=220,h=330,draw=await makeView(w,h);
 const sheet=document.createElement('canvas');
 sheet.width=w*n;sheet.height=h;
 document.body.appendChild(sheet);
 const ctx=sheet.getContext('2d');
 for(let i=0;i<n;i++){
  const t=Math.max(0,Math.min(clip.duration-.01,clip.userData.contact-.75+i/Math.max(1,n-1)*1.2));
  const frame=draw(clip,t,i%2?1.6:3.2,1.4,i%2?3.2:1.2);
  ctx.drawImage(frame,i*w,0);
 }
 return true;
};
