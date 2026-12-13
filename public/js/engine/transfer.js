// The root follows court coordinates. Only the skeleton carries momentum,
// so a remote correction cannot add range to the authoritative collision.
const sat=x=>Math.min(1,Math.max(0,x));
const smooth=x=>{x=sat(x);return x*x*(3-2*x)};
export function transfer(s,st,dt){
  const fresh=s.prevX===undefined || !(dt>0 && dt<.15) ||
    Math.hypot(st.x-s.prevX,st.z-s.prevZ)>12*dt || st.preview;
  if(fresh){
    s.vx=s.vz=s.brakeX=s.brakeZ=s.brake=0;
  }else{
    const vx=(st.x-s.prevX)/dt,vz=(st.z-s.prevZ)/dt;
    // Impulse opposing the previous velocity. Keep the pressure on the
    // old outside leg for a few frames even after the direction reverses.
    const speed=Math.hypot(s.vx,s.vz),drop=speed>.3?
      sat((speed-(s.vx*vx+s.vz*vz)/speed)/5.5):0;
    const decay=Math.exp(-dt*11);
    s.brakeX=s.brakeX*decay+drop*s.vx/Math.max(1,speed);
    s.brakeZ=s.brakeZ*decay+drop*s.vz/Math.max(1,speed);
    const length=Math.hypot(s.brakeX,s.brakeZ);
    if(length>1){s.brakeX/=length;s.brakeZ/=length;}
    s.brake+=(Math.min(length,1)-s.brake)*(1-Math.exp(-dt*28));
    s.vx=vx;s.vz=vz;
  }
  s.prevX=st.x;s.prevZ=st.z;
  const a=s.action,cp=s.target||a?.contact?.centre||a?.cp;
  const width=cp?Math.abs(cp[0]-st.x):.5;
  const height=a?.h??1;
  const ground=!s.over && s.kind!=='serve';
  const low=ground?smooth((1-height)/.52):0;
  const high=ground?smooth((height-1.08)/.54):0;
  const wide=ground?smooth((width-.60)/.42):0;
  const inside=ground?smooth((.46-width)/.35):0;
  s.compact=Math.max(inside,high*.68);
  s.low=low;s.wide=wide;
  // 30 fps shot intervals, Barcelona finals. Use the medians to time the
  // release of the shoulders, never to move the actual collision.
  const before=s.over?.233:s.kind==='serve'?.433:.167;
  const after=s.side<0||s.kind==='serve'?.200:.233;
  const uncoil=smooth((s.t+before)/before);
  const unwind=smooth(s.t/after);
  const arc=Math.sin(Math.PI*uncoil)+Math.sin(Math.PI*unwind)*.65;
  s.lag=s.weight*arc*(s.short?.026:s.over?.085:.067)*(1-.45*s.compact);
  s.pelvis=s.weight*s.side*((uncoil-1)*.105+unwind*.08)*(1-.56*s.compact);
  s.chase=s.weight*s.side*(unwind-smooth((s.t-after)/.23))*(s.short?.055:.16);
  s.dip=(wide*.048+low*.022)*s.weight;
  // Clear a lane beside the front hip for the underarm serve. Keep the
  // simulated ball release fixed relative to the player's court position.
  s.serveSpace=s.kind==='serve'?s.contact:0;
  s.shift-=.093*s.serveSpace;
  s.shift+=s.side*(wide*.052-inside*.028)*s.weight;
  // Only close, waist-high drives use both hands. The studio can isolate
  // either grip. Fade in on late snapshots rather than snapping across.
  const wants=!!cp && s.kind==='drive' && s.side<0 &&
    (a.twoHanded??(width<.76 && height>.72 && height<1.38));
  const target=wants?smooth(s.weight/.74)*(1-smooth((s.t-.035)/.165)):0;
  const last=s.twoHand||0;
  s.twoHand=fresh?target:last+Math.max(-dt*9,Math.min(dt*11,target-last));
}
