import {venueSun} from './sun.js';
import { canvasTex } from './textures.js';

// Diffuse patch transport in court metres. Fixed geometry only. Bake three
// horizontal probe planes into one linear RGB texture on first venue entry.
const sun = [[1.55,0.78,0.49],[0.44,0.59,1.08],[1.31,1.44,1.56],[2.5,1.55,0.71]];
const air = [[0.32,0.33,0.51],[0.11,0.16,0.39],[0.60,0.74,0.92],[0.21,0.31,0.46]];
const W=17,H=25;

export function bakeCourt(city) {
  const hall=city===3, patches=[];
  function patch(x,y,z,nx,ny,nz,area,rho,exposure) {
    const direct=rho.map((r,c)=>r*(air[city][c]+sun[city][c]*exposure));
    patches.push({x,y,z,nx,ny,nz,area,rho,direct});
  }
  for(let x=-11;x<12;x+=2)for(let z=-15;z<16;z+=2) {
    const grass=Math.abs(x)<=5 && Math.abs(z)<10;
    const slit=(z-(x+13.2)*0.58)/4.4;
    const light=venueSun[city];
    const slope=light[1]/Math.abs(light[0]);
    const exposed=(x+12)*slope>3.9;
    const pool=(Math.abs(x)-2.65)**2+(Math.abs(z)-5.25)**2;
    const exterior=city===1?.54+.46*Math.exp(-pool*.11):exposed?.84:.2;
    const beam=hall ? +(Math.abs(slit-Math.floor(slit)-0.5)<0.37 && x<7 && x>-10) : exterior;
    patch(x,0,z,0,1,0,4,grass?[0.022,0.27,0.39]:hall?[0.38,0.29,0.21]:[0.075,0.082,0.14],beam);
  }
  for(const s of [-1,1]) {
    if(!hall){
      const reflectance=[[.27,.17,.13],[.066,.093,.19],[.32,.26,.18]][city];
      for(let i=-4;i<4;i++)patch(s*12,1.9,4*(i+.5),-s,0,0,15.2,reflectance,s>0?.68:.14);
      for(let i=-3;i<3;i++)patch(4*(i+.5),1.9,s*16,0,0,-s,15.2,reflectance,.26);
      continue;
    }
    const rho=[0.49,0.38,0.28];
    for(let i=-5;i<5;i++)patch(s*13.2,4,4.4*(i+0.5),-s,0,0,31,rho,s>0?0.68:0.14);
    for(let i=-3;i<3;i++)patch(4.4*(i+0.5),4,s*22,0,0,-s,31,rho,0.24);
  }
  const rgb=[0,0,0];
  function gather(x,y,z,receiver) {
    rgb.fill(0);
    for(const p of patches) {
      const dx=x-p.x, dy=y-p.y, dz=z-p.z;
      const out=p.nx*dx+p.ny*dy+p.nz*dz;
      if(out<=0)continue;
      const rr=dx*dx+dy*dy+dz*dz;
      // Area regularization bounds near-field energy at the patch centre.
      const d=rr+p.area/Math.PI;
      const incoming=receiver?Math.max(0,-receiver.nx*dx-receiver.ny*dy-receiver.nz*dz):Math.sqrt(d)*0.5;
      const weight=p.area*out*incoming/(Math.PI*d*d);
      const light=receiver?p.direct:p.total;
      for(let c=0;c<3;c++)rgb[c]+=light[c]*weight;
    }
  }
  for(const p of patches){
    gather(p.x,p.y,p.z,p);
    p.total=p.direct.map((v,c)=>v+p.rho[c]*rgb[c]);
  }
  const pixels=new Uint8ClampedArray(W*H*3*4);
  for(let level=0;level<3;level++)for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    gather(i*1.5-12,0.65+level*3,j*1.5-18,null);
    const k=4*((level*H+j)*W+i);
    for(let c=0;c<3;c++)pixels[k+c]=rgb[c]*255;
    pixels[k+3]=255;
  }
  return pixels;
}

export function courtLight(city) {
  const map=canvasTex(W,H*3,(g,w,h)=>{
    const image=g.createImageData(w,h);
    image.data.set(bakeCourt(city));
    g.putImageData(image,0,0);
  });
  map.flipY=false;
  map.colorSpace='';
  return map;
}
