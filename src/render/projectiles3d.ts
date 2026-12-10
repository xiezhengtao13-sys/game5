import * as THREE from 'three';

/**
 * Small typed projectile models, authored pointing down local +Z so `lookAt` along the flight
 * path aims them. Templates are built once and cloned per shot (clones share geometry and
 * materials, so nothing needs disposing when a shot lands).
 */
const cache = new Map<string, THREE.Object3D>();

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });
const glow = (color: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending });

let glowTex: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Soft camera-facing glow (additive), diameter in world units. */
function halo(color: number, diameter: number, opacity = 0.9): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  s.scale.set(diameter, diameter, 1);
  s.renderOrder = 7;
  return s;
}

function along(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  // Cylinder/cone geometry is built along +Y; turn it to run along +Z
  geo.rotateX(Math.PI / 2);
  return geo;
}

function orb(core: number, haloColor: number, r: number, haloR: number): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), glow(core)));
  g.add(halo(haloColor, haloR * 3.2));
  return g;
}

function build(type: string): THREE.Object3D {
  const g = new THREE.Group();
  switch (type) {
    case 'arrow': {
      g.add(new THREE.Mesh(along(new THREE.CylinderGeometry(0.35, 0.35, 15, 5)), lambert(0x9a6b3c)));
      const head = new THREE.Mesh(along(new THREE.ConeGeometry(1, 3, 5)), lambert(0xcbd5e1));
      head.position.z = 8.8;
      g.add(head);
      const fl = lambert(0xf1f5f9);
      for (const rz of [0, Math.PI / 2]) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.2, 3.4), fl);
        f.position.z = -6;
        f.rotation.z = rz;
        g.add(f);
      }
      break;
    }
    case 'spear': {
      g.add(new THREE.Mesh(along(new THREE.CylinderGeometry(0.5, 0.5, 22, 6)), lambert(0x7c4a24)));
      const head = new THREE.Mesh(along(new THREE.ConeGeometry(1.5, 5, 4)), lambert(0xd6d3d1));
      head.position.z = 13.4;
      g.add(head);
      const tassel = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 2.6), lambert(0xb91c1c));
      tassel.position.z = 9.6;
      g.add(tassel);
      break;
    }
    case 'axe': {
      // Spins about local X while flying
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 11, 6), lambert(0x6b4423)));
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.8, 4.4, 5.2), lambert(0xa8b0ba));
      blade.position.set(0, 4, 2.2);
      g.add(blade);
      break;
    }
    case 'bullet': {
      const tracer = new THREE.Mesh(along(new THREE.CylinderGeometry(0.55, 0.2, 12, 6)), glow(0xfff1b8));
      g.add(tracer);
      const h = halo(0xfbbf24, 9, 0.7);
      h.position.z = 4;
      g.add(h);
      break;
    }
    case 'fireball':
      g.add(orb(0xfff1c1, 0xf97316, 2.8, 5.4));
      break;
    case 'frostbolt': {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(2.6, 0), glow(0xe0f2fe));
      shard.scale.set(0.8, 0.8, 2.1);
      g.add(shard);
      g.add(halo(0x38bdf8, 15));
      break;
    }
    case 'lightning':
      g.add(orb(0xffffff, 0x60a5fa, 2.2, 5.6));
      break;
    case 'holy':
      g.add(orb(0xfffbeb, 0xfacc15, 2.6, 6));
      break;
    case 'venom': {
      const blob = new THREE.Mesh(new THREE.SphereGeometry(2.4, 10, 8), glow(0xa3e635));
      blob.scale.set(1, 1, 1.5);
      g.add(blob);
      g.add(halo(0x22c55e, 12));
      break;
    }
    case 'boulder': {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(4.6, 0), new THREE.MeshLambertMaterial({ color: 0x57534e, emissive: 0x7c2d12, emissiveIntensity: 0.6 }));
      g.add(rock);
      g.add(halo(0xf97316, 26, 0.85));
      break;
    }
    default:
      g.add(orb(0xfef9c3, 0xfde68a, 2.4, 4));
      break;
  }
  return g;
}

export function projectileTemplate(type: string): THREE.Object3D {
  let t = cache.get(type);
  if (!t) {
    t = build(type);
    cache.set(type, t);
  }
  return t;
}
