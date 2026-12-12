// Bundle only the CPU-side primitives, glTF decoder and animation utilities.
// No WebGL/WebGPU renderer or postprocessing passes from the scene library.
const fs=require('node:fs');
const files=['scene','engine/roster','engine/arena','engine/surfaces','engine/textures','engine/trail','engine/native/draw-list'];
const symbols=new Set(['Frustum','OrthographicCamera','Sphere','Euler']);
for (const path of files) {
  const src=fs.readFileSync('public/js/'+path+'.js','utf8');
  for(const [,name] of src.matchAll(/\b(?:THREE|T)\.([A-Z][A-Za-z0-9_]*)/g))symbols.add(name);
}
const contents=[
  'export { '+[...symbols].sort().join(',')+' } from "three";',
  'export {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";',
  'export {clone as cloneRig} from "three/addons/utils/SkeletonUtils.js";',
  'export {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";',
  'export {MeshoptDecoder} from "three/addons/libs/meshopt_decoder.module.js";'
].join('\n');
require('esbuild').build({
  plugins:[{name:'cpu-only',setup(build){
    build.onResolve({filter:/^three$/},()=>({path:require('node:path').resolve('node_modules/three/src/Three.js'),sideEffects:false}));
  }}],stdin:{contents,resolveDir:process.cwd()},bundle:true,
  minify:true,format:'esm',target:'es2020',outfile:'public/js/vendor/geometry.js',
  banner:{js:'/*! Three.js r160 (MIT), meshoptimizer (MIT). See licenses.txt */'}});
fs.writeFileSync('public/js/vendor/licenses.txt',fs.readFileSync('node_modules/three/LICENSE','utf8')+
  '\n\nMeshoptimizer decoder\nCopyright (c) 2016-2023 Arseny Kapoulkine\n'+
  fs.readFileSync('node_modules/three/LICENSE','utf8').split('Permission is hereby').map((v,i)=>i?'Permission is hereby'+v:'').join(''));
