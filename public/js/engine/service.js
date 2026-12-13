import {C, teamSign} from '../physics.js';

const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));

// Intersect the actual screen ray with the aim ring's plane. Coordinates
// are in CSS pixels. The camera already includes the current aspect and FOV.
export function servicePoint(camera,x,y,width,height,team,serverX){
  const m=camera.matrixWorld.elements,p=camera.projectionMatrix.elements;
  const u=(2*x/width-1)/p[0],v=(1-2*y/height)/p[5];
  const dy=m[1]*u+m[5]*v-m[9];
  const t=(.022-m[13])/Math.min(-.001,dy);
  const xCourt=m[12]+(m[0]*u+m[4]*v-m[8])*t;
  const zCourt=m[14]+(m[2]*u+m[6]*v-m[10])*t;
  return {wide:-Math.sign(serverX||1)*xCourt,depth:-teamSign(team)*zCourt};
}

export function serviceInput(camera,x,y,width,height,team,serverX,drag){
  const p=servicePoint(camera,x,y,width,height,team,serverX);
  // A swipe begun below the court works as a thumb pad until it reaches
  // the marked box. Once acquired, clamp at the lines, even on release.
  if(p.wide>=-.12 && p.wide<=C.W+.12 && p.depth>=-.12 && p.depth<=C.SERVICE+.12)drag.direct=true;
  if(!drag.direct){
    const scale=clamp(Math.min(width,height)*.32,86,170);
    const [sx,sy]=drag.pts[0];
    p.wide=C.W*.5-teamSign(team)*Math.sign(serverX||1)*(x-sx)*2.5/scale;
    p.depth=4.75+(sy-y)*(y<sy?2.12:4.45)/scale;
  }
  return p;
}
