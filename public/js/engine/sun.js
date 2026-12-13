// Source directions shared by the shadow camera and both shading backends.
// Magnitudes also determine the centre of the depth interval in sunMatrix.
export const venueSun=[
  [-15,5.55,-10.5],   // Biscayne Bay at sunset
  [7.6,16,-7.6],     // main light above the marina
  [-14,9.1,-9.8],    // sun through the timber pergola
  [-16,8,-9.28],     // west windows of the pavilion
];
export const sunGLSL=venueSun.map(([x,y,z],i)=>
  'if(cam.arena.x=='+i+'.0){sun=normalize(vec3('+[x,y,z].map(v=>v.toFixed(3)).join(',')+'));}'
).join('\n    ');
