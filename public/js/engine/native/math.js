// Column-major transforms for the Fuego GPU packets. All destinations are
// preallocated. Matrix multiplication accepts non-overlapping views.
export const identity = new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
export function product(out,offset,a,b,start=0) {
  for(let col=0;col<4;col++,start+=4,offset+=4) {
    const x=b[start],y=b[start+1],z=b[start+2],w=b[start+3];
    for(let i=0;i<4;i++) out[offset+i]=a[i]*x+a[i+4]*y+a[i+8]*z+a[i+12]*w;
  }
}
export const axisLength=(m,k)=>Math.hypot(m[k],m[k+1],m[k+2]);
export function normals(out,k,m) {
  const x=m[0],y=m[1],z=m[2], a=m[4],b=m[5],c=m[6], u=m[8],v=m[9],w=m[10];
  const nx=b*w-c*v,ny=c*u-a*w,nz=a*v-b*u, det=x*nx+y*ny+z*nz;
  if(Math.abs(det)<1e-14){out.set(identity,k);return}
  const d=1/det;
  out[k]=nx*d;out[k+1]=ny*d;out[k+2]=nz*d;
  out[k+4]=(v*z-w*y)*d;out[k+5]=(w*x-u*z)*d;out[k+6]=(u*y-v*x)*d;
  out[k+8]=(y*c-z*b)*d;out[k+9]=(z*a-x*c)*d;out[k+10]=(x*b-y*a)*d;
  out[k+3]=out[k+7]=out[k+11]=out[k+12]=out[k+13]=out[k+14]=0;out[k+15]=1;
}
export function sunMatrix(out,k,x,y,z) {
  const len=Math.hypot(x,y,z),flat=Math.hypot(x,z);
  const a=z/flat,b=-x/flat;
  out.set([a/12,y*b/len/12,-x/len/16,0,0,flat/len/12,-y/len/16,0,
    b/12,-y*a/len/12,-z/len/16,0,0,0,(len-20)/16,1],k);
}
export function clippingPlanes(out,m){
  for(let i=0;i<6;i++) {
    const row=i>>1,s=i%2?-1:1,k=i*4;
    for(let j=0;j<4;j++)out[k+j]=m[j*4+3]+s*m[j*4+row];
    const len=axisLength(out,k)||1;
    for(let j=0;j<4;j++)out[k+j]/=len;
  }
}
export function inView(planes,o) {
  const geo=o.isInstancedMesh ? o : o.geometry;
  if(!geo.boundingSphere)geo.computeBoundingSphere();
  const {center:p,radius}=geo.boundingSphere,m=o.matrixWorld.elements;
  const r=radius*Math.max(axisLength(m,0),axisLength(m,4),axisLength(m,8));
  const x=m[0]*p.x+m[4]*p.y+m[8]*p.z+m[12], y=m[1]*p.x+m[5]*p.y+m[9]*p.z+m[13],
        z=m[2]*p.x+m[6]*p.y+m[10]*p.z+m[14];
  for(let i=0;i<24;i+=4)if(x*planes[i]+y*planes[i+1]+z*planes[i+2]+planes[i+3]<-r)return false;
  return true;
}
