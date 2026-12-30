import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Box, Level } from "./level";
import { LIGHT_MAX, atlas, lamps } from "./light";
import { STYLES, type Surface } from "./style";
import type { Style } from "./settings";
import { worldUVs } from "./textures";

// Turns a level's boxes into meshes (one per material, lit by the baked map) and colliders.

export type Host = { center: THREE.Vector3; half: THREE.Vector3; portal: boolean };

const glassMat = new THREE.MeshStandardMaterial({
  color: 0xcfe9e4,
  transparent: true,
  opacity: 0.14,
  roughness: 0.04,
  metalness: 0,
  depthWrite: false,
  envMapIntensity: 0.5,
});
const lampTrim = new THREE.MeshStandardMaterial({ color: 0x1a2225, roughness: 0.6 });

export function boxMesh(b: Box, material: THREE.Material, tiled = false): THREE.Mesh {
  const geo = new THREE.BoxGeometry(...b.s);
  if (tiled) worldUVs(geo, new THREE.Vector3(...b.p));
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(...b.p);
  return mesh;
}

/** A lit copy of a surface material: light from the baked map, reflections from the room. */
function baked(mat: THREE.MeshStandardMaterial, lightMap: THREE.Texture) {
  const m = mat.clone();
  m.lightMap = lightMap;
  m.lightMapIntensity = LIGHT_MAX;
  // The map already holds all diffuse light, so the room's reflection map may only add shine,
  // and less of it where the map says it is dark.
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <lights_fragment_maps>",
      THREE.ShaderChunk.lights_fragment_maps
        .replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "")
        .concat("\nradiance *= clamp(dot(lightMapTexel.rgb, vec3(3.0)), 0.04, 1.0);\n"),
    );
  };
  return m;
}

/** Builds meshes and fixed colliders; returns collider handle -> box, for the portal device. */
export function buildLevel(
  level: Level,
  scene: THREE.Scene,
  world: RAPIER.World,
  lightMap: THREE.Texture,
  style: Style,
): Map<number, Host> {
  const hosts = new Map<number, Host>();
  const { size, rects } = atlas(level.boxes);
  const { lamp, line, surfaces } = STYLES[style];
  const glassEdge = new THREE.LineBasicMaterial({ color: line });
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...lamp) });
  const geos: Record<Surface, THREE.BufferGeometry[]> = {
    light: [],
    dark: [],
    floor: [],
    ceiling: [],
  };
  level.boxes.forEach((b, k) => {
    if (b.glass) {
      const pane = boxMesh(b, glassMat);
      pane.add(new THREE.LineSegments(new THREE.EdgesGeometry(pane.geometry), glassEdge));
      scene.add(pane);
    } else {
      const geo = new THREE.BoxGeometry(...b.s);
      const uv = geo.getAttribute("uv");
      const uv1 = new Float32Array(uv.count * 2);
      for (let i = 0; i < uv.count; i++) {
        const r = rects[k * 6 + Math.floor(i / 4)]!;
        uv1[i * 2] = (r.x + 1 + uv.getX(i) * (r.w - 2)) / size;
        uv1[i * 2 + 1] = (r.y + 1 + uv.getY(i) * (r.h - 2)) / size;
      }
      geo.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
      worldUVs(geo, new THREE.Vector3(...b.p));
      geo.translate(...b.p);
      if (b.portal) geos.light.push(geo);
      else {
        const faces = [...geo.index!.array]; // six indices a face: ±x, top, bottom, ±z
        for (const part of ["floor", "ceiling"] as const) {
          const flat = geo.clone();
          flat.setIndex(faces.splice(12, 6));
          geos[part].push(flat);
        }
        geos.dark.push(geo.setIndex(faces));
      }
    }
    const half = new THREE.Vector3(...b.s).multiplyScalar(0.5);
    const c = world.createCollider(
      RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(...b.p),
    );
    hosts.set(c.handle, { center: new THREE.Vector3(...b.p), half, portal: !!b.portal });
  });
  const materials = surfaces();
  for (const s of Object.keys(geos) as Surface[])
    if (geos[s].length)
      scene.add(new THREE.Mesh(mergeGeometries(geos[s]), baked(materials[s], lightMap)));

  for (const l of lamps(level)) {
    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(l.s[0] + 0.08, 0.05, l.s[1] + 0.08),
      lampTrim,
    );
    const lit = new THREE.Mesh(new THREE.PlaneGeometry(l.s[0], l.s[1]), lampMat);
    trim.position.set(l.p[0], l.p[1] - 0.02, l.p[2]);
    lit.position.set(l.p[0], l.p[1] - 0.047, l.p[2]);
    lit.rotation.x = Math.PI / 2;
    scene.add(trim, lit);
  }
  return hosts;
}
