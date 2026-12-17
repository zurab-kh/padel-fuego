// A thumb on the dial always controls movement. Outside the dial either
// hand can still initiate a serve, even when the movement thumb is down.
export function pointerRole({serving, committed, onStick, insideStick=false, stickDown, stroke, touch}){
  if(insideStick && !stickDown)return 'stick';
  if(serving && committed)return onStick && !stickDown ? 'stick' : 'ignore';
  if(serving && !stroke)return 'stroke';
  if(onStick && !stickDown)return 'stick';
  // A second finger can take over serving if the first landed on the
  // movement side, just outside the dial.
  if(serving && touch && !stickDown && stroke?.onStick)return 'swap';
  return stroke ? 'ignore' : 'stroke';
}

export function stickSide(x,width,lefty){
  return lefty ? x>width*.55 : x<width*.45;
}

// The fixed 124px dial has a 2px rim and a 50px knob. Leave a small
// gap even at full deflection. Only the knob and the velocity change.
export function steerStick(joy,x,y,scale){
  const radius=34*scale;
  const dx=x-joy.ox,dy=y-joy.oy,d=Math.hypot(dx,dy);
  const reach=Math.min(1,radius/(d||1));
  joy.dx=dx*reach;joy.dy=dy*reach;
  const u=Math.max(0,Math.min(1,(d-2*scale)/(radius-2*scale)));
  const gain=u*(1+.25*(1-u))/(d||1);
  joy.vx=dx*gain;joy.vy=dy*gain;
}
