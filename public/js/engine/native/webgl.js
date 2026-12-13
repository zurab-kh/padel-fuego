import { glScene } from './shaders.js';
import { createDrawList, MAX_DRAWS, MAX_SKINS, BONES } from './draw-list.js';
import { attributes, resources, trackDraw } from './resources.js';

export function webGL(canvas) {
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'});
  if(!gl)throw Error('WebGL2 unavailable');
  const hdr=!!gl.getExtension('EXT_color_buffer_float');
  const fmt=hdr?gl.RGBA16F:gl.RGBA8;
  const samples=gl.getInternalformatParameter(gl.RENDERBUFFER,fmt,gl.SAMPLES)?.find(n=>n<=4)||1;
  const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
  const FB=gl.FRAMEBUFFER, TEX=gl.TEXTURE_2D, UBO=gl.UNIFORM_BUFFER;
  const programs=[];
  function program(vert,frag) {
    const p=gl.createProgram();
    for(const [type,src] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]) {
      const sh=gl.createShader(type);
      gl.shaderSource(sh,src);gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(p,sh);gl.deleteShader(sh);
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    ['Camera','ObjectData','Rig'].forEach((name,i)=>{
      const block=gl.getUniformBlockIndex(p,name);
      if(block!==gl.INVALID_INDEX)gl.uniformBlockBinding(p,block,i);
    });
    programs.push(p);
    return p;
  }
  const main=program(glScene.vs,glScene.fs);
  const loc=(p,name)=>gl.getUniformLocation(p,name);
  gl.uniform1i(loc(main,'albedo'),0);gl.uniform1i(loc(main,'fibers'),1);gl.uniform1i(loc(main,'depthMap'),2);gl.uniform1i(loc(main,'skyline'),3);gl.uniform1i(loc(main,'detailMap'),4);
  gl.uniform1i(loc(main,'indirect'),5);
  gl.uniform1i(loc(main,'complexions'),6);
  const depth=program(glScene.vs,glScene.depth);
  gl.uniform1i(loc(depth,'shadowPass'),1);
  const post=program(glScene.screen,glScene.post);
  gl.uniform1i(loc(post,'sceneMap'),0);gl.uniform1i(loc(post,'glowMap'),1);
  const portrait=loc(post,'portrait');
  const step=loc(post,'stepUV'),extract=loc(post,'extract'),bloomOn=loc(post,'bloomOn');
  function buffer(type,data) {
    const b=gl.createBuffer();
    gl.bindBuffer(type,b);gl.bufferData(type,data,gl.DYNAMIC_DRAW);
    return b;
  }
  const cameraData=buffer(UBO,256), itemData=buffer(UBO,MAX_DRAWS*256), boneData=buffer(UBO,MAX_SKINS*BONES*64);
  gl.bindBufferBase(UBO,0,cameraData);
  const bind=(unit,texture)=>{gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(TEX,texture);};
  function newTexture(repeat,mips=false) {
    const tex=gl.createTexture();bind(0,tex);
    gl.texParameteri(TEX,gl.TEXTURE_MIN_FILTER,mips?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
    gl.texParameteri(TEX,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(TEX,gl.TEXTURE_WRAP_S,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE);
    gl.texParameteri(TEX,gl.TEXTURE_WRAP_T,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE);
    return tex;
  }

  const pool=resources({
    mesh(vertices,indices,instances) {
      const vao=gl.createVertexArray();gl.bindVertexArray(vao);
      const v=buffer(gl.ARRAY_BUFFER,vertices),i=buffer(gl.ELEMENT_ARRAY_BUFFER,indices);
      const m=buffer(gl.ARRAY_BUFFER,instances);
      attributes.forEach(([n,offset],j)=>{
        gl.bindBuffer(gl.ARRAY_BUFFER,j<6?v:m);
        gl.enableVertexAttribArray(j);gl.vertexAttribPointer(j,n,gl.FLOAT,false,80,offset);
        if(j>=6)gl.vertexAttribDivisor(j,1);
      });
      gl.bindVertexArray(null);return {vao,v,i,m};
    },
    freeMesh(g) {gl.deleteVertexArray(g.vao);gl.deleteBuffer(g.v);gl.deleteBuffer(g.i);gl.deleteBuffer(g.m);},
    writeMesh(g,src) {gl.bindBuffer(gl.ARRAY_BUFFER,g.v);gl.bufferSubData(gl.ARRAY_BUFFER,0,src);},
    upload(view,draws,n,bones,count) {
      gl.bindBuffer(UBO,cameraData);gl.bufferSubData(UBO,0,view);
      gl.bindBuffer(UBO,itemData);gl.bufferSubData(UBO,0,draws,0,n*64);
      gl.bindBuffer(UBO,boneData);gl.bufferSubData(UBO,0,bones,0,count*BONES*16);
    },
    image(t,detail) {
      const tex=newTexture(t?.wrapS===1000,true);
      if(t) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,t.flipY);
        gl.texImage2D(TEX,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,t.image);
      } else gl.texImage2D(TEX,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
      if(aniso)gl.texParameterf(TEX,aniso.TEXTURE_MAX_ANISOTROPY_EXT,4);
      gl.generateMipmap(TEX);
      return {tex,detail:detail?.tex};
    },
    freeImage:t=>gl.deleteTexture(t.tex)
  });
  const collect=createDrawList(pool);
  let t,quality;
  const stats={backend:'webgl2',calls:0,triangles:0,hdr};
  function resize(w,h,q,grass) {
    if(t && w===t.w && h===t.h && q===quality)return;
    t?.dispose();
    quality=q;
    const high=q==='high',sz=high?2048:q==='mid'?1024:1;
    const owned=[],fbos=[],rbs=[];
    const frame=()=>{const f=gl.createFramebuffer();fbos.push(f);gl.bindFramebuffer(FB,f);return f;};
    function check() {
      if(gl.checkFramebufferStatus(FB)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Fuego framebuffer incomplete');
    }
    function attach(width,height,shadow=false) {
      const tex=newTexture(false);owned.push(tex);
      gl.texStorage2D(TEX,1,shadow?gl.DEPTH_COMPONENT24:fmt,width,height);
      if(shadow) {
        gl.texParameteri(TEX,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
        gl.texParameteri(TEX,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
        gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
      }
      gl.framebufferTexture2D(FB,shadow?gl.DEPTH_ATTACHMENT:gl.COLOR_ATTACHMENT0,TEX,tex,0);
      return tex;
    }
    const count=high?samples:1;
    function rb(format,slot) {
      const b=gl.createRenderbuffer();rbs.push(b);gl.bindRenderbuffer(gl.RENDERBUFFER,b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER,count>1?count:0,format,w,h);
      gl.framebufferRenderbuffer(FB,slot,gl.RENDERBUFFER,b);
    }
    const shadowFB=frame(),shadow=attach(sz,sz,true);check();
    const colorFB=frame(),color=attach(w,h);check();
    const mainFB=count>1?frame():colorFB;
    if(count>1)rb(fmt,gl.COLOR_ATTACHMENT0);
    rb(gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT);check();
    const bw=high?Math.ceil(w/4):1,bh=high?Math.ceil(h/4):1;
    const glowFB=frame(),glow=attach(bw,bh);check();
    gl.bindFramebuffer(FB,null);
    t={w,h,sz,bw,bh,shadowFB,shadow,colorFB,color,mainFB,glowFB,glow,grass:pool.texture(grass).tex,
      dispose(){owned.forEach(x=>gl.deleteTexture(x));fbos.forEach(x=>gl.deleteFramebuffer(x));rbs.forEach(x=>gl.deleteRenderbuffer(x));}};
    Object.assign(stats,{width:w,height:h,samples:count,shadow:sz,bloom:high?[bw,bh]:null});
  }
  function draw(items,cast) {
    gl.useProgram(cast?depth:main);
    gl.depthMask(true);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);
    if(cast) {
      gl.bindFramebuffer(FB,t.shadowFB);gl.viewport(0,0,t.sz,t.sz);gl.clear(gl.DEPTH_BUFFER_BIT);
    } else {
      gl.bindFramebuffer(FB,t.mainFB);gl.viewport(0,0,t.w,t.h);
      gl.clearColor(0.002,0.004,0.013,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      bind(4,t.grass);bind(1,t.grass);bind(2,t.shadow);
    }
    for(const p of items) {
      if(cast && (p.mirror || !p.o.castShadow))continue;
      gl.bindBufferRange(UBO,1,itemData,p.slot*256,256);
      gl.bindBufferRange(UBO,2,boneData,p.skin*BONES*64,BONES*64);
      if(!cast) {
        bind(0,p.texture.tex);if(p.texture.detail)bind(4,p.texture.detail);
        if(p.cull){gl.enable(gl.CULL_FACE);gl.cullFace(p.cull===1?gl.BACK:gl.FRONT);}
        else gl.disable(gl.CULL_FACE);
        if(p.depth)gl.enable(gl.DEPTH_TEST);else gl.disable(gl.DEPTH_TEST);
        gl.depthMask(p.depth===2);
        if(p.blend) {gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,p.blend===2?gl.ONE:gl.ONE_MINUS_SRC_ALPHA);}
        else gl.disable(gl.BLEND);
      }
      const g=p.geometry;gl.bindVertexArray(g.vao);
      gl.drawElementsInstanced(p.lines?gl.LINES:gl.TRIANGLES,g.count,gl.UNSIGNED_INT,0,g.instances);
      trackDraw(stats,p);
    }
    gl.bindVertexArray(null);
  }
  function render(scene,camera,time) {
    if(gl.isContextLost())return;
    stats.calls=stats.triangles=0;
    const items=collect(scene,camera,quality,time);
    bind(3,pool.texture(scene.userData.skyline).tex);
    bind(5,pool.texture(scene.userData.indirect).tex);
    bind(6,pool.texture(scene.userData.complexions).tex);
    if(quality!=='low')draw(items,true);
    draw(items,false);
    const {w,h}=t;
    gl.disable(gl.CULL_FACE);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
    if(t.colorFB!==t.mainFB) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,t.colorFB);
      gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    }
    gl.useProgram(post);gl.uniform1i(portrait,scene.userData.portrait?1:0);gl.uniform2f(step,1/w,1/h);bind(0,t.color);
    const high=quality==='high';
    if(high) {
      gl.bindFramebuffer(FB,t.glowFB);gl.viewport(0,0,t.bw,t.bh);
      bind(1,t.color);gl.uniform1i(extract,1);gl.drawArrays(gl.TRIANGLES,0,3);stats.calls++;
    }
    gl.bindFramebuffer(FB,null);gl.viewport(0,0,w,h);bind(1,t.glow);
    gl.uniform1i(extract,0);gl.uniform1i(bloomOn,high?1:0);
    gl.drawArrays(gl.TRIANGLES,0,3);stats.calls++;
  }
  function dispose() {
    pool.dispose();t?.dispose();
    programs.forEach(x=>gl.deleteProgram(x));
    for(const b of [cameraData,itemData,boneData])gl.deleteBuffer(b);
  }
  return {resize,render,dispose,stats};
}
