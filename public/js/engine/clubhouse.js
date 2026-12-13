import * as F from './core/index.js';
import {canvasTex,seededRandom} from './textures.js';

// Sight lines stay open above the gallery. All distances in court metres.
const clubs=[
  {name:'M I A M I',club:'O C E A N   P A D E L   C L U B',plaster:'#d59977',ink:'#103136',trim:'#f9ba82',light:'#ffddab',glass:'#57404a',shade:'#16262c'},
  {name:'D U B A I',club:'M A R I N A   P A D E L   C L U B',plaster:'#433950',ink:'#111632',trim:'#e2b778',light:'#ffdc90',glass:'#373761',shade:'#090f26'},
  {name:'B A R C E L O N A',club:'C L U B   D E   P À D E L',plaster:'#e9c28e',ink:'#143e45',trim:'#c28251',light:'#fff2d6',glass:'#769da1',shade:'#173138'}
];

// Painted glazing, reflected sky, shutters and wall fixtures share one bay.
// Geometric piers and a projecting cornice provide parallax in replays.
function bay(city){
  const c=clubs[city],rand=seededRandom(716+city);
  return canvasTex(512,512,(g,w,h)=>{
    const gradient=(y0,y1,...colors)=>{
      const v=g.createLinearGradient(0,y0,0,y1);
      colors.forEach((v0,i)=>v.addColorStop(i/(colors.length-1),v0));
      return v;
    };
    const rect=(color,...args)=>{g.fillStyle=color;g.fillRect(...args)};
    rect(c.plaster,0,0,w,h);
    for(let i=0;i<4700;i++)rect(rand()<.5?'#44281613':'#fff0c51c',rand()*w,rand()*h,rand()*5,rand()*3);
    const portal=r=>{
      g.beginPath();g.moveTo(256-r,444);g.lineTo(256-r,226);
      if(city===2)g.arc(256,226,r,Math.PI,Math.PI*2);
      else if(city===1){
        g.bezierCurveTo(256-r,106,177,103,256,226-r);
        g.bezierCurveTo(335,103,256+r,106,256+r,226);
      }else{
        g.lineTo(256-r,78);g.quadraticCurveTo(256-r,50,284-r,50);
        g.lineTo(228+r,50);g.quadraticCurveTo(256+r,50,256+r,78);
      }
      g.lineTo(256+r,444);g.closePath();
    };
    for(let i=0;i<4;i++){
      portal(209-i*5);
      g.fillStyle=['#412623',c.trim,c.light,c.ink][i];g.fill();
    }
    g.save();portal(186);g.clip();
    rect(gradient(44,431,c.shade,c.glass,c.shade,c.ink),0,0,w,h);
    for(let x=70;x<450;x+=11){
      const high=196+rand()*65;
      rect('#0919274a',x,high,11,410-high);
      for(let y=high;y<335;y+=12)if(rand()>.74)rect('#ffbb6959',x+2,y,4,3);
    }
    for(let x=87;x<440;x+=87){
      const y=151+rand()*26;
      rect(c.ink,x,50,2,y-50);
      const glow=g.createRadialGradient(x,y,1,x,y,70);
      glow.addColorStop(0,'#ffb85da8');glow.addColorStop(1,'#ffab4400');
      rect(glow,x-70,y-70,140,140);
      rect(c.light,x-7,y,14,9);
    }
    if(city===1){
      g.strokeStyle='#f7c58178';g.lineWidth=2;
      for(let j=-10;j<13;j++)for(const d of [-1,1]){
        g.beginPath();g.moveTo(50*j,0);g.lineTo(50*j+310*d,460);g.stroke();
      }
    }
    if(city===2){
      for(const x of [72,375])for(let y=117;y<435;y+=9){
        rect('#0c3028',x,y,65,8);rect('#739182',x,y,65,2);
      }
    }
    for(let x=70;x<450;x+=62){
      rect('#091727',x,31,6,412);rect('#fff4ca73',x,31,1,412);
    }
    for(const y of [114,219,366])rect(c.ink,50,y,410,7);
    if(city===0)for(let y=53;y<106;y+=11)rect('#e3ab83',60,y,400,4);
    rect(gradient(45,355,'#050e20b8','#040d1700','#040d1766'),0,32,w,412);
    g.restore();
    for(const x of [28,484]){
      const glow=g.createRadialGradient(x,245,0,x,245,65);
      glow.addColorStop(0,'#ffd680ba');glow.addColorStop(1,'#ffbc5700');
      rect(glow,x-65,180,130,130);
      rect(c.ink,x-6,205,12,80);rect(c.light,x-4,212,8,66);
    }
    rect(gradient(0,125,'#141429cf','#17121c00'),0,0,w,125);
    rect(c.ink,0,433,w,80);
    for(let i=0;i<1100;i++){
      const x=rand()*w,y=394+rand()*54+Math.sin(x*.06)*7;
      rect(['#132623','#284037','#526843','#7b7d4a'][Math.floor(rand()*4)],x,y,2+rand()*5,rand()*10);
    }
    rect(c.trim,0,445,w,6);
    rect(gradient(450,512,c.shade,'#111424'),0,451,w,61);
  },{repeat:true});
}

function plaque(city){
  const c=clubs[city];
  return canvasTex(1024,224,(g,w,h)=>{
    g.fillStyle=c.ink;g.fillRect(0,0,w,h);
    g.strokeStyle=c.trim;g.lineWidth=4;g.strokeRect(10,9,w-20,h-18);
    g.textAlign='center';g.fillStyle=c.light;
    g.font='bold 39px Georgia, serif';g.fillText(c.club,512,70,890);
    g.font=city===0?'italic bold 102px Georgia, serif':'bold 100px Georgia, serif';
    g.fillStyle='#ffecc9';g.fillText(c.name,512,177,875);
    for(const x of [52,972]){
      g.save();g.translate(x,h/2);g.rotate(Math.PI/4);g.fillStyle=c.trim;g.fillRect(-8,-8,16,16);g.restore();
    }
  });
}

function instances(root,geometry,material,items){
  const mesh=new F.InstancedMesh(geometry,material,items.length);
  const t=new F.Object3D(),color=new F.Color();
  items.forEach(([x,y,z,w,h,d,c,ry=0,rz=0],i)=>{
    t.position.set(x,y,z);t.scale.set(w,h,d);t.rotation.set(0,ry,rz);
    t.updateMatrix();mesh.setMatrixAt(i,t.matrix);
    if(c!==undefined)mesh.setColorAt(i,color.set(c));
  });
  mesh.frustumCulled=false;
  root.add(mesh);
  return mesh;
}

// Bent fronds are opaque triangles, including gaps between leaflets. No
// alpha-tested cards in the depth pass or extra image downloads.
function palms(root){
  const pos=[],rgb=[],rand=seededRandom(727);
  function tri(a,b,c,shade){
    pos.push(...a,...b,...c);
    for(let j=0;j<3;j++)rgb.push(.016*shade,.035*shade,.019*shade);
  }
  for(let f=0;f<16;f++){
    const a=2.4*f,dx=Math.sin(a),dz=Math.cos(a);
    const lift=.6+rand()*2.9,len=1.6+rand()*1.25,shade=.42+rand();
    const at=(u,off=0,drop=0)=>[dx*len*u+dz*off,lift*u-2.27*u*u-drop,dz*len*u-dx*off];
    for(let i=0;i<17;i++){
      const u=i/17,r=.024*(1-u)+.008;
      for(const s of [-1,1]){
        const spread=Math.sin(Math.PI*(u+.04))*(.32+.17*rand());
        const tip=at(u+.13,spread*s,.09+spread*.95);
        tri(at(u),at(u+.054,s*r),tip,shade*(.72+rand()*.45));
        tri(at(u,-r*s),at(u+.06),at(u+.06,r*s),shade);
      }
    }
  }
  const geo=new F.BufferGeometry();
  geo.setAttribute('position',new F.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new F.Float32BufferAttribute(rgb,3));
  geo.computeVertexNormals();
  const tops=[],trunks=[];
  for(const s of [-1,1])for(const x of [-10.2,-6.45,6.45,10.2]){
    const h=5.3+rand()*2.1,scale=.77+rand()*.37;
    tops.push([x,h,s*15.25,scale,scale,scale,undefined,rand()*6.28]);
    trunks.push([x,h*.5,s*15.25,1,h,1,0x684930]);
  }
  instances(root,new F.CylinderGeometry(.087,.15,1,9),new F.MeshStandardMaterial(),trunks);
  const leaves=instances(root,geo,new F.MeshStandardMaterial({vertexColors:true,side:F.DoubleSide}),tops);
  leaves.castShadow=true;
}

export function clubhouse(city){
  const root=new F.Group(),walls=[],signs=[],stone=[],light=[],shade=[];
  root.name='Club '+city;
  const night=city===1,day=city===2;
  const brass=night?0xb89255:day?0x905739:0xb8674d;
  const plaster=night?0x28213d:day?0xe4c398:0xf4c5a6;
  const warm=night?new F.Color(2.4,1.31,.45):new F.Color(1.35,.67,.29);
  const strip=night?new F.Color(.13,1.3,1.9):warm;
  for(const s of [-1,1]){
    for(const side of [false,true]){
      const run=side?16:12,edge=side?12:16,rot=side?-s*Math.PI/2:s<0?0:Math.PI;
      const place=(u,y,v,w,h,d,color)=>side?[s*(edge-v),y,u,w,h,d,color,rot]:[u,y,s*(edge-v),w,h,d,color,rot];
      for(let i=-run;i<=run;i+=4){
        if(i<run)walls.push(place(i+2,1.92,0,4,3.84,1));
        stone.push(place(i,1.88,.085,.23,3.76,.28,plaster),place(i,.44,.12,.41,.88,.40,brass));
        for(const y of [.91,3.46,3.62])stone.push(place(i,y,.16,.34,.075,.36,brass));
        if(night)light.push(place(i,2.24,.24,.046,2.28,.032,warm));
      }
      stone.push(place(0,3.81,.18,2*run+.34,.23,.91,plaster),
        place(0,3.64,.18,2*run+.34,.105,.85,brass),
        place(0,.29,.2,2*run,.58,.64,night?0x161b31:0x745243));
      light.push(place(0,3.7,.645,2*run,.046,.026,strip),
        place(0,.53,.53,2*run,.022,.024,warm));
      if(!day)for(let j=0;j<2;j++)stone.push(place(0,3.99+j*.15,.22,run*2,.09,.69,brass));
      if(!side){
        signs.push(s);
      }
      if(side){
        // A freestanding shade canopy outside the playable run-off.
        for(let z=-14;z<=14;z+=4)shade.push(place(z,4.2,.36,.19,4.4,.22,brass));
        for(const v of [.36,2.5])shade.push(place(0,6.28,v,29,.19,.16,brass));
        for(let i=-28;i<=28;i++)shade.push(place(i*.5,6.37,1.43,.125,.095,2.52,day?0x8b5232:brass));
        if(night)light.push(place(0,6.19,2.5,29,.062,.1,strip));
      }
    }
    for(const x of [-7.75,7.75]){
      stone.push([x,.58,s*15.5,1.55,1.16,.83,0x122330]);
      light.push([x,1.16,s*15.5,1.55,.038,.85,warm]);
    }
  }
  // Low planters hide the gallery plinth. Upright cypresses leave
  // the central skyline and serve sight line open on the daylight court.
  const sprigs=[],rng=seededRandom(531+city);
  for(const s of [-1,1]){
    for(const z of [-12.9,-8.55,0,8.55,12.9]){
      const x=s*11.18;
      stone.push([x,.32,z,.62,.64,2.7,night?0x172343:0x824932],
        [x,.64,z,.72,.07,2.79,brass]);
      for(let j=0;j<21;j++){
        const a=rng()*6.28, h=.21+rng()*.23;
        sprigs.push([x+Math.cos(a)*.14,.72+h*.4,z+(rng()-.5)*2.46,.12,h,.23,
          [0x273c26,0x425431,0x35513c,0x76804c][j%4],a,(rng()-.5)*1.5]);
      }
    }
    for(const x of [-10.2,-6.45,6.45,10.2]){
      for(let j=0;j<4;j++)stone.push([x,.1+j*.21,s*15.25,.62+j*.09,.21,.6+j*.085,j===3?brass:0x654333]);
      for(let j=0;j<21;j++){
        const a=rng()*6.28, h=day?2.45+rng()*(Math.abs(x)>8?2.4:1.55):.55+rng()*.67;
        const rad=day?.32+.18*(1-h/5):.23;
        sprigs.push([x+Math.cos(a)*rad,.82+h*.45,s*15.25+Math.sin(a)*rad,
          .16,h*.54,.2,[0x192f22,0x33401e,0x2d4b37,0x566031][j%4],a,day?-.085:(rng()-.5)*1.9]);
      }
    }
    for(const x of [-3.1,3.1]){
      stone.push([x,.36,s*15.17,5.02,.72,.21,0x142a33],
        [x,.74,s*15.17,5.04,.055,.26,brass]);
      light.push([x,.66,s*15.05,4.92,.025,.023,warm]);
    }
  }
  const plants=instances(root,new F.SphereGeometry(1,6,4),new F.MeshStandardMaterial({roughness:.89}),sprigs);
  const face=new F.MeshBasicMaterial({map:bay(city),side:F.DoubleSide});
  face.userData.fuego=13;
  const plane=new F.PlaneGeometry(1,1),block=new F.BoxGeometry();
  instances(root,plane,face,walls);
  // Match cameras sit outside the enclosure. Hide the near sign with
  // its entire backing when the camera travels behind that baseline.
  const signMaterial=new F.MeshBasicMaterial({map:plaque(city)});
  const frameMaterial=new F.MeshStandardMaterial({color:brass,metalness:.18,roughness:.56});
  const plates=signs.map(s=>{
    const board=new F.Group();
    board.name=s<0?'North sign':'South sign';
    const panel=new F.Mesh(plane,signMaterial);
    panel.scale.set(6.1,1.335,1);panel.position.z=.16;
    const frame=new F.Mesh(block,frameMaterial);
    frame.scale.set(6.22,1.46,.26);
    board.add(panel);board.add(frame);
    board.position.set(0,4.53,s*15.29);
    if(s>0)board.rotation.y=Math.PI;
    root.add(board);
    return board;
  });
  instances(root,block,new F.MeshStandardMaterial({roughness:.56,metalness:.18}),stone);
  instances(root,block,new F.MeshBasicMaterial(),light);
  const awning=instances(root,block,new F.MeshStandardMaterial({roughness:.63}),shade);
  if(!day)palms(root);
  return {root,view(cameraZ){
    plates[0].visible=cameraZ>-12;
    plates[1].visible=cameraZ<12;
  },quality(level){
    awning.visible=level!=='low' || day;
    plants.visible=level!=='low' || day;
  }};
}
