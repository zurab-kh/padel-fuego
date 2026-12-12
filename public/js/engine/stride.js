const styles=[
  {cadence:1.04,stance:0.019,jump:0.148},
  {cadence:0.96,stance:0,jump:0.18},
  {cadence:1,stance:0.012,jump:0.16},
  {cadence:1.07,stance:0.028,jump:0.166}
];
export const variantStyle=index=>styles[index%styles.length];
// Keep a supporting ankle at its recorded world position during the
// weight-bearing part of a stride. Release before toe-off or a pivot.
export function pinFoot(anchor,p,dt,support,clearance=p.y-0.09) {
  // The actual sole may be grounded even on a rig with a high ankle.
  if(!support || dt>0.08 || clearance>0.06){anchor.locked=false;return}
  if(!anchor.locked){
    if(clearance>0.015)return;
    anchor.locked=true;anchor.x=p.x;anchor.z=p.z;anchor.t=0;
  }
  anchor.t+=dt;
  const dx=anchor.x-p.x,dz=anchor.z-p.z;
  if(dx*dx+dz*dz>0.0256 || anchor.t>0.18){anchor.locked=false;return}
  const blend=Math.max(0,Math.min(1,(0.06-clearance)*24,(0.18-anchor.t)*22));
  p.x+=dx*blend;p.z+=dz*blend;
}
