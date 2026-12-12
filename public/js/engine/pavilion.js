import * as F from './core/index.js';
import {canvasTex,seededRandom} from './textures.js';

// The window module is 4.4 m wide, the sill sits 2 m above the floor.
// Dimensions are shared with the sunlight projection in native/shaders.
function wallBay(seed,daylight){
  const rand=seededRandom(seed);
  return canvasTex(512,1536,(g,w,h)=>{
    const shade=(x,y,r,color)=>{
      const gradient=g.createRadialGradient(x,y,0,x,y,r);
      gradient.addColorStop(0,color);gradient.addColorStop(1,'#00000000');
      g.fillStyle=gradient;g.fillRect(0,0,w,h);
    };
    g.fillStyle='#584533';g.fillRect(0,0,w,h);
    for(let i=0;i<80;i++)shade(rand()*w,rand()*h,35+rand()*200,rand()>.5?'#23191252':'#f1cb8822');
    for(let y=1256;y<h;y+=32)for(let x=0;x<w;x+=32){
      g.fillStyle=rand()<.3?'#1a373b':'#24454a';g.fillRect(x,y,30,30);
      if(y<1320){
        g.fillStyle='#987649';g.save();g.translate(x+15,y+15);g.rotate(Math.PI/4);
        g.fillRect(-6,-6,12,12);g.restore();
      }
    }
    const arch=(radius,bottom)=>{
      g.beginPath();g.moveTo(256-radius,bottom);g.lineTo(256-radius,486);
      g.arc(256,486,radius,Math.PI,Math.PI*2);g.lineTo(256+radius,bottom);g.closePath();
    };
    for(let i=0;i<5;i++){
      arch(238-i*8,1320-5*i);
      g.fillStyle=['#34291f','#987554','#c09a65','#312627','#191920'][i];g.fill();
    }
    g.save();arch(200,1303);g.clip();
    const sky=g.createLinearGradient(0,310,0,1310);
    sky.addColorStop(0,daylight?'#fdfbe5':'#809599');
    sky.addColorStop(.63,daylight?'#ffe5ab':'#b2a581');
    sky.addColorStop(1,daylight?'#c7ab79':'#324542');
    g.fillStyle=sky;g.fillRect(0,0,w,h);
    for(let i=0;i<1600;i++){
      const x=rand()*w,y=1140+rand()*220-440*Math.pow(Math.abs(x-260)/260,2);
      g.fillStyle=rand()<.6?'#38492f46':'#d197372a';
      g.beginPath();g.arc(x,y,2+rand()*22,0,Math.PI*2);g.fill();
    }
    for(let y=486;y<1320;y+=102)for(let x=56;x<456;x+=80){
      g.fillStyle='rgba(56,44,32,'+(rand()*.16)+')';g.fillRect(x,y,80,102);
    }
    g.strokeStyle='#2e2925';g.lineWidth=5;
    for(let i=0;i<=10;i++){
      const a=i*Math.PI/10;
      g.beginPath();g.moveTo(256,486);g.lineTo(256+201*Math.cos(a),486-201*Math.sin(a));g.stroke();
    }
    g.fillStyle='#24232a';
    for(let x=56;x<460;x+=80)g.fillRect(x-3,486,6,820);
    for(let y=486;y<1320;y+=102)g.fillRect(0,y-3,w,y===486?13:6);
    g.restore();
    for(let i=0;i<28000;i++){
      g.fillStyle=rand()<.5?'#251f1b1a':'#ffe6b41a';
      g.fillRect(rand()*w,rand()*h,1+3*rand(),1+5*rand());
    }
    const grad=g.createLinearGradient(0,0,0,h);
    grad.addColorStop(0,'#100d10f5');grad.addColorStop(.27,'#0e111600');
    grad.addColorStop(.74,'#110f0b00');grad.addColorStop(1,'#070d14bc');
    g.fillStyle=grad;g.fillRect(0,0,w,h);
  });
}

export function pavilion(){
  const root=new F.Group(),parts=[],wood=0x66442d,iron=0x252731,brass=0xb08448;
  const box=(x,y,z,w,h,d,c,roll=0)=>parts.push([x,y,z,w,h,d,c,roll]);
  function facade(side,sign,count){
    const map=wallBay(count+sign,side&&sign<0);
    map.wrapS=F.RepeatWrapping;map.repeat.x=count;
    const material=new F.MeshBasicMaterial({map,side:F.DoubleSide});
    material.userData.fuego=10;
    const wall=new F.Mesh(new F.PlaneGeometry(4.4*count,13.2),material);
    wall.position.set(side?sign*13.2:0,6.6,side?0:sign*22);
    wall.rotation.y=side?Math.PI/2:0;
    root.add(wall);
    for(let i=0;i<=count;i++){
      const at=(i-count/2)*4.4,x=side?sign*13:at,z=side?at:sign*21.8;
      box(x,6.5,z,.38,13,.38,iron);
      for(const y of [.5,2.1,8.95,10.8,12.5]){
        box(x,y,z,.54,.25,.54,wood);
        box(x,y+.13,z,.59,.044,.59,brass);
      }
    }
    for(const y of [.22,2.03,11.35,12.4]){
      box(side?sign*13:0,y,side?0:sign*21.8,side?.22:26.4,.15,side?44:.22,wood);
    }
  }
  for(const sign of [-1,1]){
    facade(true,sign,10);facade(false,sign,6);
    for(let i=0;i<11;i++){
      const z=4.4*(i-5);
      box(sign*6.55,13.1,z,13.68,.24,.25,iron,sign*-.238);
      box(sign*11.52,10.45,z,4.23,.23,.22,iron,sign*-.86);
      box(sign*6.55,11.68,z,13.2,.1,.11,brass);
      for(let j=0;j<7;j++){
        const x=1+j*1.72,h=2.76-.24*x;
        box(sign*x,11.7+h/2,z,.085,h,.085,iron);
      }
    }
    for(let j=0;j<9;j++){
      const x=j*1.55+.45;
      box(sign*x,14.6-.24*x,0,.15,.22,44,wood);
    }
  }
  // Timber gallery benches and cast-iron radiators below the windows.
  for(const s of [-1,1]){
    for(let i=-4;i<=4;i++){
      const z=4.4*i;
      for(let j=0;j<21;j++)box(s*12.69,.75,z-1.42+j*.142,.29,1.04,.097,0x293734);
      for(const h of [.28,1.12])box(s*12.7,h,z,.18,.13,3.28,brass);
    }
    for(const x of [-8.8,-4.4,0,4.4,8.8]){
      const z=s*18.15;
      for(let j=0;j<5;j++){
        box(x,.49,z+s*(j*.12-.24),3.7,.083,.101,0x925532);
        box(x,.65+j*.116,z+s*.34,3.7,.085,.064,0x6a381d);
      }
      for(const end of [-1,1]){
        box(x+end*1.52,.23,z,.115,.46,.53,iron);
        box(x+end*1.52,.77,z+s*.39,.085,.76,.09,iron);
        box(x+end*1.52,1.16,z+s*.33,.092,.073,.12,brass);
      }
    }
    for(const x of [-11,-6.6,6.6,11]){
      for(let j=0;j<5;j++)box(x,.105+j*.19,17.35*s,.64+j*.055,.188,.64+j*.055,j===4?brass:0x833e28);
      box(x,1.35,17.35*s,.1,1.24,.1,wood);
    }
  }
  const leaves=new F.InstancedMesh(new F.SphereGeometry(1,8,6),new F.MeshStandardMaterial({roughness:.88}),8*26);
  const sprig=new F.Object3D(),rand=seededRandom(576);
  let index=0;
  for(const s of [-1,1])for(const x of [-11,-6.6,6.6,11])for(let i=0;i<26;i++){
    const a=rand()*6.283,h=rand()*1.7,r=.14+.25*Math.sin(h*1.85);
    sprig.position.set(x+Math.cos(a)*r,1.55+h,s*17.35+Math.sin(a)*r);
    sprig.rotation.set(.32*rand(),a,rand()-.5);
    sprig.scale.set(.18+rand()*.16,.35+rand()*.14,.25);
    sprig.updateMatrix();leaves.setMatrixAt(index,sprig.matrix);
    leaves.setColorAt(index++,new F.Color([0x263e23,0x444e25,0x506135,0x2d441e][i%4]));
  }
  root.add(leaves);
  // Leave the central roof open to the overhead replay camera.
  const metal=new F.MeshStandardMaterial({roughness:.48,metalness:.31});
  const beams=new F.InstancedMesh(new F.BoxGeometry(),metal,parts.length);
  const tmp=new F.Object3D(),color=new F.Color();
  parts.forEach(([x,y,z,w,h,d,c,a],i)=>{
    tmp.position.set(x,y,z);tmp.rotation.z=a;tmp.scale.set(w,h,d);tmp.updateMatrix();
    beams.setMatrixAt(i,tmp.matrix);beams.setColorAt(i,color.set(c));
  });
  root.add(beams);
  const signTex=canvasTex(1024,256,(g,w,h)=>{
    g.fillStyle='#102528';g.fillRect(0,0,w,h);g.lineWidth=5;g.strokeStyle='#d3a462';g.strokeRect(9,9,w-18,h-18);
    g.textAlign='center';g.fillStyle='#e6c690';g.font='bold 54px Georgia, serif';g.fillText('C L U B E   D E   P A D E L',512,86);
    g.fillStyle='#fff2d6';g.font='bold 110px Georgia, serif';g.fillText('L I S B O A',512,204);
  });
  const signMat=new F.MeshBasicMaterial({map:signTex});
  for(const side of [-1,1]){
    const plaque=new F.Mesh(new F.PlaneGeometry(6.4,1.6),signMat);
    plaque.position.set(0,4.7,side*21.38);if(side>0)plaque.rotation.y=Math.PI;
    root.add(plaque);
  }
  return root;
}
