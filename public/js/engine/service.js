import {C,teamSign} from '../physics.js';

const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));

// The finger controls a relative pad anywhere on the screen. The first
// vertical stroke sets the serve. Steering after it never reclassifies it.
export function beginService(x,y,width,height,team,serverX){
  const span=clamp(Math.min(width,height)*.24,76,122);
  return {x,y,startY:y,span,direction:-teamSign(team)*Math.sign(serverX||1),
    wide:C.W/2,depth:4.75,swing:null,held:false};
}

export function steerService(p,x,y,duration){
  const dx=x-p.x,up=p.y-y;
  // Clamp the accumulator, not just the rendered ring. Reversing direction
  // at a line must move the cursor on the first pixel back.
  p.wide=clamp(p.wide+p.direction*dx*C.W/(1.55*p.span),.07,C.W-.105);
  if(!p.swing){
    const rise=p.startY-y;
    const windup=56;
    const back=clamp(rise,-windup,windup);
    // Keep a useful depth for a natural straight swipe. Once cocked, a
    // thumb-sized motion covers the entire length of the service box.
    p.depth=4.75+back*(back<0?.028:.012);
    if(Math.abs(rise)>=windup){
      const part=clamp((back-(p.startY-p.y))/up,0,1);
      const time=p.elapsed||0;
      p.swing={dx:0,dy:-back,dur:Math.max(.04,time+(duration-time)*part)};
      p.depth+=(rise-back)*C.SERVICE/p.span;
    }
  }else p.depth+=up*C.SERVICE/p.span;
  p.depth=clamp(p.depth,.38,C.SERVICE-.065);
  p.elapsed=duration;p.x=x;p.y=y;
  return p;
}
