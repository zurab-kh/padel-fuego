// A first swipe may serve from anywhere. During aiming, release and
// wind-up reserve the movement thumb independently of the serving hand.
export function pointerRole({serving, committed, onStick, stickDown, stroke, touch}){
  if(serving && committed)return onStick && !stickDown ? 'stick' : 'ignore';
  if(serving && !stroke)return 'stroke';
  if(onStick && !stickDown)return 'stick';
  // The thumb landed first. Its original anchor and travel must survive
  // when the other hand starts the actual serve.
  if(serving && touch && !stickDown && stroke?.onStick)return 'swap';
  return stroke ? 'ignore' : 'stroke';
}

export function stickSide(x,width,lefty){
  return lefty ? x>width*.55 : x<width*.45;
}

// A moving centre avoids a long dead return when a thumb overshoots
// the rim. Keep fine control close to centre and cap diagonal speed.
export function steerStick(joy,x,y,scale){
  const radius=39*scale;
  const dx=x-joy.ox,dy=y-joy.oy,d=Math.hypot(dx,dy);
  const reach=Math.min(1,radius/(d||1));
  joy.dx=dx*reach;joy.dy=dy*reach;
  if(d>radius){joy.ox=x-joy.dx;joy.oy=y-joy.dy;}
  const u=Math.max(0,Math.min(1,(d-2*scale)/(radius-2*scale)));
  const gain=u*(1+.25*(1-u))/(d||1);
  joy.vx=dx*gain;joy.vy=dy*gain;
}
