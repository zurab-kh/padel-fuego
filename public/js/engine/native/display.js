import { webGPU } from './webgpu.js';
import { webGL } from './webgl.js';

// A canvas can only bind one API. Negotiate on a detached canvas, then
// replace only the 3D surface. HUD, input elements and match state stay live.
export async function openDisplay(initial, preference='auto') {
  if (preference==='three') return null;
  let canvas=initial, driver=null, width=1, height=1, quality='high', turf;
  let failed=false, disposed=false;
  const fresh=()=>canvas.cloneNode(false);
  function mount(el,next) {
    canvas.replaceWith(el);
    canvas=el;
    driver=next;
    canvas.dataset.renderer=driver.stats.backend;
    if (driver.stats.backend==='webgl2') {
      el.addEventListener('webglcontextlost',event=>event.preventDefault());
      el.addEventListener('webglcontextrestored',()=>{
        if (el!==canvas || disposed) return;
        driver.dispose();
        driver=webGL(el);
        driver.resize(width,height,quality,turf);
      });
    }
  }
  function recover(error) {
    if(disposed || failed) return;
    console.warn('Fuego GPU fallback',error);
    failed=true;
    const el=fresh();
    el.width=width; el.height=height;
    const next=webGL(el);
    next.resize(width,height,quality,turf);
    driver?.dispose();
    mount(el,next);
  }
  if(preference!=='webgl2' && navigator.gpu) {
    const el=fresh();
    try {
      const next=await webGPU(el,recover);
      if(!failed) mount(el,next);
      else next.dispose();
    } catch(e) { console.warn('Fuego WebGPU startup',e); }
  }
  if(!driver) {
    try {
      const el=fresh();
      mount(el,webGL(el));
    } catch(e) { console.warn('Fuego WebGL2 startup',e);return null; }
  }
  return {
    resize(w,h,q,grass) {
      width=w;height=h;quality=q;turf=grass;
      if(canvas.width!==w)canvas.width=w;
      if(canvas.height!==h)canvas.height=h;
      driver.resize(w,h,q,grass);
    },
    render(scene,camera,time) {
      try {driver.render(scene,camera,time);}
      catch(e) {
        if(driver.stats.backend!=='webgpu')throw e;
        recover(e);
        driver.render(scene,camera,time);
      }
    },
    metrics:()=>({...driver.stats}),
    dispose() {disposed=true;driver.dispose();}
  };
}
