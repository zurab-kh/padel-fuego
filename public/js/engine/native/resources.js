import { packVertices, packIndices, packInstances } from './draw-list.js';

// Object lifetime is independent of visibility. In particular switching sides
// hides a wall, but the next change of ends must not upload it again.
export function resources(driver) {
  const geo=new Map(), images=new Map();
  function track(map, key, value, release) {
    const drop = () => {
      key?.removeEventListener('dispose',drop);
      map.delete(key);
      release(value);
    };
    value.drop=drop;
    map.set(key,value);
    key?.addEventListener('dispose',drop);
    return value;
  }
  function geometry(o) {
    const key=o.isInstancedMesh ? o : o.geometry;
    if (geo.has(key)) return geo.get(key);
    const vertices=packVertices(o), indices=packIndices(o), instances=packInstances(o);
    const mesh=driver.mesh(vertices,indices,instances);
    mesh.vertices=vertices;
    mesh.count=indices.length;
    mesh.instances=instances.length/20;
    mesh.version=o.geometry.attributes.position.version+(o.geometry.attributes.color?.version || 0);
    return track(geo,key,mesh,driver.freeMesh);
  }
  function refresh(g,o) {
    driver.writeMesh(g,packVertices(o,g.vertices));
  }
  function texture(t) {
    if (!t?.image) t=null;
    const cached=images.get(t);
    if (cached) return cached;
    return track(images,t,driver.image(t,t?.detail?texture(t.detail):null),driver.freeImage);
  }
  function dispose() {
    for(const entry of geo.values()) entry.drop();
    for(const entry of images.values()) entry.drop();
  }
  return {geometry,refresh,texture,dispose,upload:driver.upload};
}

export const attributes = [
  [3,0],[3,12],[2,24],[4,32],[4,48],[4,64],
  [4,0],[4,16],[4,32],[4,48],[4,64]
];

export function trackDraw(stats,p) {
  stats.calls++;
  if (!p.lines) stats.triangles+=p.geometry.count*p.geometry.instances/3;
}
