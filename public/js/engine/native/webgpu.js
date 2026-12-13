import { gpuScene, gpuPost } from './shaders.js';
import { createDrawList, MAX_DRAWS, MAX_SKINS, BONES } from './draw-list.js';
import { resources, attributes, trackDraw } from './resources.js';

export async function webGPU(canvas, fail) {
  const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
  if (!adapter) throw Error('WebGPU unavailable');
  const device=await adapter.requestDevice();
  const context=canvas.getContext('webgpu');
  if (!context) { device.destroy(); throw Error('Cannot create WebGPU surface'); }
  const format=navigator.gpu.getPreferredCanvasFormat();
  context.configure({device,format,alphaMode:'opaque'});
  let disposed=false, ready=false;
  device.lost.then(e=>{ if (!disposed) fail(e.message || e.reason); });
  device.addEventListener('uncapturederror',e=>{ if(!disposed && ready) fail(e.error.message); });
  const shader=device.createShaderModule({code:gpuScene,label:'Fuego arena'});
  const post=device.createShaderModule({code:gpuPost,label:'Fuego lens'});
  for(const module of [shader,post]) {
    const {messages}=await module.getCompilationInfo();
    const errors=messages.filter(m=>m.type==='error');
    if(errors.length) {
      disposed=true; device.destroy();
      throw Error(errors.map(e=>e.lineNum+' '+e.message).join('\n'));
    }
  }
  const U=GPUBufferUsage,T=GPUTextureUsage,V=GPUShaderStage.VERTEX,F=GPUShaderStage.FRAGMENT;
  const buffer=(size,usage=U.UNIFORM)=>device.createBuffer({size,usage:usage|U.COPY_DST});
  const filled=(data,usage)=>{
    const b=buffer(data.byteLength,usage);
    device.queue.writeBuffer(b,0,data);
    return b;
  };
  const globals=buffer(256), objects=buffer(MAX_DRAWS*256), rigs=buffer(MAX_SKINS*BONES*64);
  const binding=(layout,list)=>device.createBindGroup({layout,entries:list.map((resource,binding)=>({binding,resource}))});
  const uniform=(binding,visibility,dynamic=false)=>({binding,visibility,buffer:{type:'uniform',hasDynamicOffset:dynamic}});
  const tex=(binding,sampleType='float')=>({binding,visibility:F,texture:{sampleType}});
  const sampler=(binding,type='filtering')=>({binding,visibility:F,sampler:{type}});
  const layout=(...entries)=>device.createBindGroupLayout({entries});
  const sceneLayout=layout(uniform(0,V|F),tex(1,'depth'),sampler(2,'comparison'),tex(3),sampler(4),tex(5),tex(6),tex(7));
  const depthLayout=layout(uniform(0,V));
  const drawLayout=layout(uniform(0,V|F,true),uniform(1,V,true));
  const materialLayout=layout(tex(0),sampler(1),tex(2));
  const lensLayout=layout(tex(0),tex(1),sampler(2));
  const pipeLayout=(...bindGroupLayouts)=>device.createPipelineLayout({bindGroupLayouts});
  const depthPipe=pipeLayout(depthLayout,drawLayout), scenePipe=pipeLayout(sceneLayout,drawLayout,materialLayout);
  const drawGroup=binding(drawLayout,[{buffer:objects,size:256},{buffer:rigs,size:BONES*64}]);
  const depthGroup=binding(depthLayout,[{buffer:globals}]);
  const compare=device.createSampler({compare:'less-equal',minFilter:'linear',magFilter:'linear'});
  const linear=device.createSampler({minFilter:'linear',magFilter:'linear'});
  const filters=new Map();
  function filter(repeat) {
    if(!filters.has(repeat)) {
      const mode=repeat?'repeat':'clamp-to-edge';
      filters.set(repeat,device.createSampler({minFilter:'linear',magFilter:'linear',mipmapFilter:'linear',
        addressModeU:mode,addressModeV:mode,maxAnisotropy:4}));
    }
    return filters.get(repeat);
  }
  const full=(entryPoint,target)=>device.createRenderPipeline({
    layout:pipeLayout(lensLayout),vertex:{module:post,entryPoint:'screen'},
    fragment:{module:post,entryPoint,targets:[{format:target}]}
  });
  const portrait=full('portraitView',format);
  const bright=full('extract','rgba16float'), output=full('composite',format), mip=full('downsample','rgba8unorm');
  function screen(encoder,view,pipeline,group) {
    const pass=encoder.beginRenderPass({colorAttachments:[{view,loadOp:'clear',storeOp:'store'}]});
    pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.draw(3);pass.end();
  }
  const driver={
    mesh:(v,i,m)=>({v:filled(v,U.VERTEX),i:filled(i,U.INDEX),m:filled(m,U.VERTEX)}),
    freeMesh:g=>{g.v.destroy();g.i.destroy();g.m.destroy();},
    writeMesh:(g,v)=>device.queue.writeBuffer(g.v,0,v),
    upload(view,draws,n,bones,count) {
      device.queue.writeBuffer(globals,0,view);
      device.queue.writeBuffer(objects,0,draws,0,n*64);
      device.queue.writeBuffer(rigs,0,bones,0,count*BONES*16);
    },
    image(t,detail) {
      const img=t?.image,w=img?.width || 1,h=img?.height || 1;
      const levels=1+Math.floor(Math.log2(Math.max(w,h)));
      const texture=device.createTexture({size:[w,h],mipLevelCount:levels,format:'rgba8unorm',
        usage:T.COPY_DST|T.TEXTURE_BINDING|T.RENDER_ATTACHMENT});
      if(img) {
        device.queue.copyExternalImageToTexture({source:img,flipY:t.flipY},{texture},[w,h]);
        const enc=device.createCommandEncoder();
        const level=i=>texture.createView({baseMipLevel:i,mipLevelCount:1});
        let src=level(0);
        for(let i=1;i<levels;i++) {
          const dst=level(i);
          screen(enc,dst,mip,binding(lensLayout,[src,src,linear]));
          src=dst;
        }
        device.queue.submit([enc.finish()]);
      } else device.queue.writeTexture({texture},new Uint8Array([255,255,255,255]),{bytesPerRow:4},[1,1]);
      const view=texture.createView();
      const group=binding(materialLayout,[view,filter(t?.wrapS===1000),detail?.view??view]);
      return {texture,view,group};
    },
    freeImage:t=>t.texture.destroy()
  };
  const pool=resources(driver), collect=createDrawList(pool);
  const buffers=[0,6].map((first,i)=>({arrayStride:80,stepMode:i?'instance':'vertex',
    attributes:attributes.slice(first,i?11:6).map(([n,offset],j)=>({shaderLocation:j+first,offset,format:'float32x'+n}))}));
  const pipelines=new Map();
  let targets, quality;
  function pipeline(p,cast) {
    const id=cast ? -1 : p.cull+4*p.depth+16*p.blend+64*Number(p.lines)+128*targets.samples;
    if(pipelines.has(id))return pipelines.get(id);
    const blend=p.blend ? {
      color:{srcFactor:'src-alpha',dstFactor:p.blend===2?'one':'one-minus-src-alpha'},
      alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}
    } : undefined;
    const pipe=device.createRenderPipeline({
      layout:cast?depthPipe:scenePipe,
      vertex:{module:shader,entryPoint:cast?'depthMain':'vertexMain',buffers},
      primitive:{topology:!cast&&p.lines?'line-list':'triangle-list',cullMode:cast?'none':['none','back','front'][p.cull]},
      depthStencil:{format:'depth24plus',depthWriteEnabled:cast||p.depth===2,depthCompare:cast||p.depth?'less-equal':'always'},
      multisample:{count:cast?1:targets.samples},
      fragment:cast?undefined:{module:shader,entryPoint:'fragmentMain',targets:[{format:'rgba16float',blend}]}
    });
    pipelines.set(id,pipe);return pipe;
  }
  const stats={backend:'webgpu',calls:0,triangles:0};
  function resize(w,h,q,grass) {
    if(targets && targets.w===w && targets.h===h && q===quality) return;
    targets?.dispose(); quality=q;
    const owned=[];
    const make=(width,height,format='rgba16float',sampleCount=1)=>{
      const texture=device.createTexture({format,sampleCount,size:[width,height],usage:T.RENDER_ATTACHMENT|T.TEXTURE_BINDING});
      owned.push(texture);return texture.createView();
    };
    const high=q==='high',samples=high?4:1,sz=high?2048:q==='mid'?1024:1;
    const shadow=make(sz,sz,'depth24plus'),depth=make(w,h,'depth24plus',samples);
    const color=make(w,h),ms=high?make(w,h,'rgba16float',4):null;
    const blur=high?make(Math.ceil(w/4),Math.ceil(h/4)):make(1,1);
    const lighting=[{buffer:globals},shadow,compare,pool.texture(grass).view,filter(true)];
    targets={w,h,shadow,depth,color,ms,samples,blur,lighting,extract:binding(lensLayout,[color,color,linear]),
      finish:binding(lensLayout,[color,blur,linear]),dispose:()=>owned.forEach(t=>t.destroy())};
    Object.assign(stats,{width:w,height:h,samples,shadow:sz,bloom:high?[Math.ceil(w/4),Math.ceil(h/4)]:null});
  }
  const offsets=new Uint32Array(2);
  function paint(enc,items,cast) {
    const t=targets;
    const pass=enc.beginRenderPass({
      colorAttachments:cast?[]:[{view:t.ms||t.color,resolveTarget:t.ms?t.color:undefined,loadOp:'clear',
        clearValue:[0.002,0.004,0.013,1],storeOp:t.ms?'discard':'store'}],
      depthStencilAttachment:{view:cast?t.shadow:t.depth,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:cast?'store':'discard'}
    });
    pass.setBindGroup(0,cast?depthGroup:t.global);
    let last=null;
    for(const p of items) {
      if(cast && (p.mirror || !p.o.castShadow))continue;
      const pipe=pipeline(p,cast),g=p.geometry;
      if(last!==pipe){pass.setPipeline(pipe);last=pipe;}
      offsets[0]=p.slot*256;offsets[1]=p.skin*BONES*64;
      pass.setBindGroup(1,drawGroup,offsets,0,2);
      if(!cast)pass.setBindGroup(2,p.texture.group);
      pass.setVertexBuffer(0,g.v);pass.setVertexBuffer(1,g.m);
      pass.setIndexBuffer(g.i,'uint32');pass.drawIndexed(g.count,g.instances);
      trackDraw(stats,p);
    }
    pass.end();
  }
  function render(scene,camera,time) {
    stats.calls=stats.triangles=0;
    const items=collect(scene,camera,quality,time),enc=device.createCommandEncoder();
    const sky=pool.texture(scene.userData.skyline).view;
    const light=pool.texture(scene.userData.indirect).view;
    const faces=pool.texture(scene.userData.complexions).view;
    if(targets.sky!==sky || targets.light!==light || targets.faces!==faces){
      targets.faces=faces;
      targets.sky=sky;targets.light=light;
      targets.global=binding(sceneLayout,[...targets.lighting,sky,light,faces]);
    }
    if(quality!=='low') paint(enc,items,true);
    paint(enc,items,false);
    if(quality==='high') {screen(enc,targets.blur,bright,targets.extract);stats.calls++;}
    screen(enc,context.getCurrentTexture().createView(),scene.userData.portrait?portrait:output,targets.finish);
    stats.calls++;
    device.queue.submit([enc.finish()]);
  }
  function dispose() {
    disposed=true;targets?.dispose();pool.dispose();context.unconfigure();device.destroy();
  }
  ready=true;
  return {resize,render,dispose,stats};
}
