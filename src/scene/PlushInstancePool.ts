import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CABINET_FLOOR_Y,
  CHUTE_CENTER_X,
  CHUTE_CENTER_Z,
  CHUTE_HALF_D,
  CHUTE_HALF_W,
  getFloorSurfaceY,
  type PlushSpeciesId,
} from '../physics/PhysicsConfig';
import { computeRotatedAabbExtents } from '../physics/plush/PileGenerator';
import {
  getEffectivePlushScale,
  PLUSH_CATALOG,
  SPECIES_ORDER,
} from '../physics/plush/PlushCatalog';
import { getContactShadowTexture } from './PlushMaterials';
import { createFluffylandPlushie } from './FluffylandPlushies';

interface MergedBucket {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
}

interface SpeciesPrototype {
  speciesId: PlushSpeciesId;
  buckets: MergedBucket[];
  localMinY: number;
  shadowRadiusX: number;
  shadowRadiusZ: number;
  /** Sampled vertices in unscaled species local space (for P1-B02 collider coverage QA) */
  localVertices: Float32Array;
}

export interface PlushInstancePoseInput {
  instanceId: string;
  speciesId: PlushSpeciesId;
  pos: { x: number; y: number; z: number };
  quat: { x: number; y: number; z: number; w: number };
  captured?: boolean;
  visible?: boolean;
}

const prototypeCache = new Map<PlushSpeciesId, SpeciesPrototype>();

function normalizeGeometryForMerge(
  source: THREE.BufferGeometry,
  matrix: THREE.Matrix4
): THREE.BufferGeometry {
  // Compute smooth vertex normals BEFORE toNonIndexed() so plush spheres & capsules stay velvety smooth!
  const cloned = source.clone();
  if (!cloned.getAttribute('normal')) {
    cloned.computeVertexNormals();
  }
  const geo = cloned.index ? cloned.toNonIndexed() : cloned;
  geo.applyMatrix4(matrix);

  // Flip triangle winding & invert normals if transform has negative determinant (mirrored mesh)
  if (matrix.determinant() < 0) {
    const pos = geo.getAttribute('position');
    if (pos) {
      for (let i = 0; i < pos.count; i += 3) {
        const x1 = pos.getX(i + 1);
        const y1 = pos.getY(i + 1);
        const z1 = pos.getZ(i + 1);
        pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
        pos.setXYZ(i + 2, x1, y1, z1);
      }
      pos.needsUpdate = true;
    }
    const norm = geo.getAttribute('normal');
    if (norm) {
      for (let i = 0; i < norm.count; i += 3) {
        const nx1 = norm.getX(i + 1);
        const ny1 = norm.getY(i + 1);
        const nz1 = norm.getZ(i + 1);
        norm.setXYZ(i + 1, norm.getX(i + 2), norm.getY(i + 2), norm.getZ(i + 2));
        norm.setXYZ(i + 2, nx1, ny1, nz1);
      }
      for (let i = 0; i < norm.count; i++) {
        norm.setXYZ(i, -norm.getX(i), -norm.getY(i), -norm.getZ(i));
      }
      norm.needsUpdate = true;
    }
    const uv = geo.getAttribute('uv');
    if (uv) {
      for (let i = 0; i < uv.count; i += 3) {
        const u1 = uv.getX(i + 1);
        const v1 = uv.getY(i + 1);
        uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2));
        uv.setXY(i + 2, u1, v1);
      }
      uv.needsUpdate = true;
    }
  }

  // Keep only consistent attributes (position, normal, uv) so mergeGeometries never fails
  const posAttr = geo.getAttribute('position');
  if (!geo.getAttribute('uv') && posAttr) {
    geo.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2)
    );
  }
  for (const attrName of Object.keys(geo.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      geo.deleteAttribute(attrName);
    }
  }
  return geo;
}

function getMaterialMergeKey(mat: THREE.Material): string {
  if (mat instanceof THREE.MeshPhysicalMaterial) {
    return [
      'phys',
      mat.color.getHexString(),
      mat.roughness.toFixed(2),
      mat.metalness.toFixed(2),
      mat.sheen.toFixed(2),
      mat.sheenRoughness.toFixed(2),
      mat.sheenColor.getHexString(),
      mat.clearcoat.toFixed(2),
      mat.clearcoatRoughness.toFixed(2),
      mat.emissive.getHexString(),
      mat.emissiveIntensity.toFixed(2),
      mat.envMapIntensity.toFixed(2),
      mat.map ? `m:${mat.map.uuid}` : 'm0',
      mat.normalMap ? `n:${mat.normalMap.uuid}:${mat.normalScale.x.toFixed(2)}` : 'n0',
      mat.roughnessMap ? `r:${mat.roughnessMap.uuid}` : 'r0',
      mat.bumpMap ? `b:${mat.bumpMap.uuid}` : 'b0',
      mat.side,
    ].join('|');
  }
  if (mat instanceof THREE.MeshStandardMaterial) {
    return [
      'std',
      mat.color.getHexString(),
      mat.roughness.toFixed(2),
      mat.metalness.toFixed(2),
      mat.emissive.getHexString(),
      mat.emissiveIntensity.toFixed(2),
      mat.envMapIntensity.toFixed(2),
      mat.map ? `m:${mat.map.uuid}` : 'm0',
      mat.normalMap ? `n:${mat.normalMap.uuid}:${mat.normalScale.x.toFixed(2)}` : 'n0',
      mat.roughnessMap ? `r:${mat.roughnessMap.uuid}` : 'r0',
      mat.side,
    ].join('|');
  }
  if (mat instanceof THREE.MeshBasicMaterial) {
    return [
      'basic',
      mat.color.getHexString(),
      mat.opacity.toFixed(2),
      mat.map ? `m:${mat.map.uuid}` : 'm0',
      mat.side,
    ].join('|');
  }
  return mat.uuid;
}

/**
 * Merges opaque, untextured static Mesh children inside `group` by identical material
 * and shadow flags into single draw calls without changing visual appearance or mutating
 * any shared cached BufferGeometries.
 */
export function mergeStaticGroupMeshes(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const invGroup = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const localMat = new THREE.Matrix4();

  const buckets = new Map<
    string,
    {
      material: THREE.Material;
      castShadow: boolean;
      receiveShadow: boolean;
      meshes: THREE.Mesh[];
    }
  >();

  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj instanceof THREE.InstancedMesh) return;
    if (obj.name === 'contact-shadow' || obj.renderOrder !== 0) return;
    if (Array.isArray(obj.material)) return;
    const mat = obj.material;
    if (mat.transparent) return;
    if ('emissiveMap' in mat && (mat as THREE.MeshStandardMaterial).emissiveMap) {
      return;
    }

    const key = `${getMaterialMergeKey(mat)}|c${obj.castShadow ? 1 : 0}|r${obj.receiveShadow ? 1 : 0}`;
    const entry = buckets.get(key);
    if (entry) {
      entry.meshes.push(obj);
    } else {
      buckets.set(key, {
        material: mat,
        castShadow: obj.castShadow,
        receiveShadow: obj.receiveShadow,
        meshes: [obj],
      });
    }
  });

  for (const entry of buckets.values()) {
    if (entry.meshes.length < 2) continue;
    const bakedGeos: THREE.BufferGeometry[] = [];
    for (const m of entry.meshes) {
      localMat.multiplyMatrices(invGroup, m.matrixWorld);
      bakedGeos.push(normalizeGeometryForMerge(m.geometry, localMat));
    }
    const merged = mergeGeometries(bakedGeos, false);
    for (const g of bakedGeos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    for (const m of entry.meshes) {
      m.parent?.remove(m);
    }
    const mergedMesh = new THREE.Mesh(merged, entry.material);
    mergedMesh.castShadow = entry.castShadow;
    mergedMesh.receiveShadow = entry.receiveShadow;
    group.add(mergedMesh);
  }
}

/**
 * Builds and caches the merged multi-bucket prototype for a single Fluffyland plushie species.
 * Preserves 100% of original fabric PBR materials (velboa/sherpa/knit/plaid normal & roughness maps,
 * sheen, tush tags, glass bead eyes) while merging each species into minimal draw calls for InstancedMesh.
 */
export function getSpeciesPrototype(
  speciesId: PlushSpeciesId
): SpeciesPrototype {
  const cached = prototypeCache.get(speciesId);
  if (cached) return cached;

  const rawGroup = createFluffylandPlushie(speciesId);
  rawGroup.updateMatrixWorld(true);

  const grouped = new Map<
    string,
    {
      material: THREE.Material;
      geos: THREE.BufferGeometry[];
      castShadow: boolean;
      receiveShadow: boolean;
    }
  >();

  let minY = Infinity;
  let maxExtentX = 1.4;
  let maxExtentZ = 1.4;
  const allVerts: number[] = [];

  rawGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.name === 'contact-shadow') return;
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!mat) return;

    const baked = normalizeGeometryForMerge(obj.geometry, obj.matrixWorld);
    baked.computeBoundingBox();
    const bSize = baked.boundingBox
      ? baked.boundingBox.max.distanceTo(baked.boundingBox.min)
      : 0;
    const isShadowCasterPart = obj.castShadow && bSize >= 0.65;
    const posAttr = baked.getAttribute('position');
    if (posAttr) {
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);
        if (vy < minY) minY = vy;
        if (Math.abs(vx) > maxExtentX) maxExtentX = Math.abs(vx);
        if (Math.abs(vz) > maxExtentZ) maxExtentZ = Math.abs(vz);
        allVerts.push(vx, vy, vz);
      }
    }

    const key = getMaterialMergeKey(mat);
    const entry = grouped.get(key);
    if (entry) {
      entry.geos.push(baked);
      entry.castShadow = entry.castShadow || isShadowCasterPart;
      entry.receiveShadow = entry.receiveShadow || obj.receiveShadow;
    } else {
      grouped.set(key, {
        material: mat,
        geos: [baked],
        castShadow: isShadowCasterPart,
        receiveShadow: obj.receiveShadow,
      });
    }
  });

  const buckets: MergedBucket[] = [];
  for (const entry of grouped.values()) {
    const merged = mergeGeometries(entry.geos, false);
    for (const g of entry.geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    buckets.push({
      geometry: merged,
      material: entry.material,
      // Tiny unlit eye/mouth accents don't need to cast shadow map passes
      castShadow:
        entry.castShadow && !(entry.material instanceof THREE.MeshBasicMaterial),
      receiveShadow:
        entry.receiveShadow && !(entry.material instanceof THREE.MeshBasicMaterial),
    });
  }

  // Downsample vertices evenly (up to ~1800 vertices) for fast browser collider-coverage QA
  const totalVerts = allVerts.length / 3;
  const stride = Math.max(1, Math.floor(totalVerts / 1800));
  const sampled: number[] = [];
  for (let i = 0; i < totalVerts; i += stride) {
    sampled.push(allVerts[i * 3], allVerts[i * 3 + 1], allVerts[i * 3 + 2]);
  }

  const proto: SpeciesPrototype = {
    speciesId,
    buckets,
    localMinY: Number.isFinite(minY) ? minY : 0,
    shadowRadiusX: Math.min(2.4, maxExtentX * 0.92),
    shadowRadiusZ: Math.min(2.4, maxExtentZ * 0.92),
    localVertices: new Float32Array(sampled),
  };
  prototypeCache.set(speciesId, proto);
  return proto;
}

export interface SpeciesColliderCoverageReport {
  speciesId: PlushSpeciesId;
  totalVertices: number;
  coveredVertices: number;
  coverageRatio: number;
  volumeExcessRatio: number;
}

/**
 * Creates a lightweight merged static showcase mesh (~5-7 draw calls instead of ~35)
 * reusing cached prototype geometries & materials for display rails and neighbor bays.
 */
export function createMergedStaticPlushie(
  speciesId: PlushSpeciesId,
  opts: { castShadow?: boolean; receiveShadow?: boolean } = {}
): THREE.Group {
  const proto = getSpeciesPrototype(speciesId);
  const group = new THREE.Group();
  const castShadow = opts.castShadow ?? false;
  const receiveShadow = opts.receiveShadow ?? true;
  for (const bucket of proto.buckets) {
    const mesh = new THREE.Mesh(bucket.geometry, bucket.material);
    mesh.castShadow = castShadow && bucket.castShadow;
    mesh.receiveShadow = receiveShadow && bucket.receiveShadow;
    group.add(mesh);
  }
  return group;
}

/**
 * Evaluates visual mesh vertex coverage against the compound collider recipe in PlushCatalog
 * (for P1-B02 automated browser verification across all 9 Fluffyland plushie species).
 */
export function evaluateSpeciesColliderCoverage(
  speciesId: PlushSpeciesId
): SpeciesColliderCoverageReport {
  const proto = getSpeciesPrototype(speciesId);
  const spec = PLUSH_CATALOG[speciesId];
  const verts = proto.localVertices;
  const n = verts.length / 3;

  // Precompute inverse rotations for capsule/cuboid/ellipsoid primitives in unscaled local space
  const primInvQuats = spec.colliders.map((p) => {
    if ('rotEuler' in p && p.rotEuler) {
      return new THREE.Quaternion()
        .setFromEuler(new THREE.Euler(p.rotEuler[0], p.rotEuler[1], p.rotEuler[2]))
        .invert();
    }
    return null;
  });

  // Margin of 0.14 unscaled units (~0.17 cm) accounts for surface seam ridges/eyes/cheeks
  const tol = 0.16;
  const pt = new THREE.Vector3();
  let covered = 0;

  let meshMinX = Infinity;
  let meshMaxX = -Infinity;
  let meshMinY = Infinity;
  let meshMaxY = -Infinity;
  let meshMinZ = Infinity;
  let meshMaxZ = -Infinity;

  for (let i = 0; i < n; i++) {
    const vx = verts[i * 3];
    const vy = verts[i * 3 + 1];
    const vz = verts[i * 3 + 2];
    if (vx < meshMinX) meshMinX = vx;
    if (vx > meshMaxX) meshMaxX = vx;
    if (vy < meshMinY) meshMinY = vy;
    if (vy > meshMaxY) meshMaxY = vy;
    if (vz < meshMinZ) meshMinZ = vz;
    if (vz > meshMaxZ) meshMaxZ = vz;

    let inside = false;
    for (let pIdx = 0; pIdx < spec.colliders.length; pIdx++) {
      const prim = spec.colliders[pIdx];
      pt.set(vx - prim.pos[0], vy - prim.pos[1], vz - prim.pos[2]);
      const invQ = primInvQuats[pIdx];
      if (invQ) pt.applyQuaternion(invQ);

      if (prim.kind === 'ball') {
        if (pt.length() <= prim.radius + tol) {
          inside = true;
          break;
        }
      } else if (prim.kind === 'capsule') {
        const clampedY = Math.max(-prim.halfHeight, Math.min(prim.halfHeight, pt.y));
        const dist = Math.hypot(pt.x, pt.y - clampedY, pt.z);
        if (dist <= prim.radius + tol) {
          inside = true;
          break;
        }
      } else if (prim.kind === 'cuboid') {
        if (
          Math.abs(pt.x) <= prim.halfExtents[0] + tol &&
          Math.abs(pt.y) <= prim.halfExtents[1] + tol &&
          Math.abs(pt.z) <= prim.halfExtents[2] + tol
        ) {
          inside = true;
          break;
        }
      } else {
        const nx = pt.x / (prim.radii[0] + tol);
        const ny = pt.y / (prim.radii[1] + tol);
        const nz = pt.z / (prim.radii[2] + tol);
        if (nx * nx + ny * ny + nz * nz <= 1.0) {
          inside = true;
          break;
        }
      }
    }
    if (inside) covered++;
  }

  // Approximate collider excess outside mesh bounding envelope via grid sampling
  let colSamples = 0;
  let colExcess = 0;
  const step = 0.25;
  for (let x = meshMinX - 0.5; x <= meshMaxX + 0.5; x += step) {
    for (let y = meshMinY - 0.3; y <= meshMaxY + 0.5; y += step) {
      for (let z = meshMinZ - 0.5; z <= meshMaxZ + 0.5; z += step) {
        let inCollider = false;
        for (let pIdx = 0; pIdx < spec.colliders.length; pIdx++) {
          const prim = spec.colliders[pIdx];
          pt.set(x - prim.pos[0], y - prim.pos[1], z - prim.pos[2]);
          const invQ = primInvQuats[pIdx];
          if (invQ) pt.applyQuaternion(invQ);
          if (prim.kind === 'ball') {
            if (pt.length() <= prim.radius) {
              inCollider = true;
              break;
            }
          } else if (prim.kind === 'capsule') {
            const cy = Math.max(-prim.halfHeight, Math.min(prim.halfHeight, pt.y));
            if (Math.hypot(pt.x, pt.y - cy, pt.z) <= prim.radius) {
              inCollider = true;
              break;
            }
          } else if (prim.kind === 'cuboid') {
            if (
              Math.abs(pt.x) <= prim.halfExtents[0] &&
              Math.abs(pt.y) <= prim.halfExtents[1] &&
              Math.abs(pt.z) <= prim.halfExtents[2]
            ) {
              inCollider = true;
              break;
            }
          } else {
            const nx = pt.x / prim.radii[0];
            const ny = pt.y / prim.radii[1];
            const nz = pt.z / prim.radii[2];
            if (nx * nx + ny * ny + nz * nz <= 1.0) {
              inCollider = true;
              break;
            }
          }
        }
        if (!inCollider) continue;
        colSamples++;
        const outOfMeshBox =
          x < meshMinX - 0.12 ||
          x > meshMaxX + 0.12 ||
          y < meshMinY - 0.12 ||
          y > meshMaxY + 0.12 ||
          z < meshMinZ - 0.12 ||
          z > meshMaxZ + 0.12;
        if (outOfMeshBox) colExcess++;
      }
    }
  }

  return {
    speciesId,
    totalVertices: n,
    coveredVertices: covered,
    coverageRatio: n > 0 ? covered / n : 1,
    volumeExcessRatio: colSamples > 0 ? colExcess / colSamples : 0,
  };
}

interface SpeciesInstancedGroup {
  speciesId: PlushSpeciesId;
  capacity: number;
  meshes: THREE.InstancedMesh[];
  proto: SpeciesPrototype;
}

/**
 * Instanced high-performance plushie pool rendering ~80+ multi-instance Fluffyland plushies
 * in compact draw calls (+1 draw call for all floor-proximity contact shadows).
 */
export class PlushInstancePool {
  public readonly root = new THREE.Group();
  private readonly speciesGroups = new Map<PlushSpeciesId, SpeciesInstancedGroup>();
  private readonly shadowMesh: THREE.InstancedMesh;
  private readonly maxShadows: number;
  private readonly castShadows: boolean;
  private lastShadowedInstanceIds: string[] = [];

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpShadowMat = new THREE.Matrix4();
  private readonly tmpShadowQuat = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    -Math.PI * 0.5
  );
  private readonly tmpComOffset = new THREE.Vector3();

  constructor(opts: { maxPerSpecies?: number; castShadows?: boolean } = {}) {
    const maxPerSpecies = opts.maxPerSpecies ?? 24;
    this.castShadows = opts.castShadows ?? true;
    this.maxShadows = maxPerSpecies * SPECIES_ORDER.length;

    for (const speciesId of SPECIES_ORDER) {
      const proto = getSpeciesPrototype(speciesId);
      const meshes: THREE.InstancedMesh[] = [];
      for (const bucket of proto.buckets) {
        const im = new THREE.InstancedMesh(
          bucket.geometry,
          bucket.material,
          maxPerSpecies
        );
        im.count = 0;
        im.frustumCulled = false;
        im.castShadow = this.castShadows && bucket.castShadow;
        im.receiveShadow = bucket.receiveShadow;
        this.root.add(im);
        meshes.push(im);
      }
      this.speciesGroups.set(speciesId, {
        speciesId,
        capacity: maxPerSpecies,
        meshes,
        proto,
      });
    }

    // Single InstancedMesh for floor-proximity contact shadows (only drawn when near floor < 0.5cm)
    const shadowGeo = new THREE.PlaneGeometry(2, 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.InstancedMesh(
      shadowGeo,
      shadowMat,
      this.maxShadows
    );
    this.shadowMesh.count = 0;
    this.shadowMesh.frustumCulled = false;
    this.shadowMesh.renderOrder = 1;
    this.root.add(this.shadowMesh);
  }

  /**
   * Syncs all live plushie transforms from a ClawSimulationSnapshot (or rival snapshot)
   * in a single zero-allocation pass.
   */
  public syncFromStates(
    states: PlushInstancePoseInput[],
    opts: { showShadows?: boolean; hideCapturedDeep?: boolean } = {}
  ): void {
    const showShadows = opts.showShadows ?? true;
    const hideCapturedDeep = opts.hideCapturedDeep ?? true;

    const counters = new Map<PlushSpeciesId, number>();
    for (const sp of SPECIES_ORDER) counters.set(sp, 0);

    let shadowIdx = 0;
    const shadowedIds: string[] = [];

    for (const st of states) {
      if (st.visible === false) continue;
      if (hideCapturedDeep && st.captured && st.pos.y < CABINET_FLOOR_Y - 9.0) {
        continue;
      }

      const grp = this.speciesGroups.get(st.speciesId);
      if (!grp) continue;
      const idx = counters.get(st.speciesId) ?? 0;
      if (idx >= grp.capacity) continue;
      counters.set(st.speciesId, idx + 1);

      const scale = getEffectivePlushScale(st.speciesId);
      this.tmpPos.set(st.pos.x, st.pos.y, st.pos.z);
      this.tmpQuat.set(st.quat.x, st.quat.y, st.quat.z, st.quat.w);
      this.tmpScale.set(scale, scale, scale);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

      for (const im of grp.meshes) {
        im.setMatrixAt(idx, this.tmpMat);
      }

      // Ground contact shadow ONLY when plushie exact rotated lowest point is < 0.5 cm above floor!
      if (showShadows && !st.captured && shadowIdx < this.maxShadows) {
        const spec = PLUSH_CATALOG[st.speciesId];
        const ext = computeRotatedAabbExtents(st.speciesId, st.quat);
        const lowestWorldY = st.pos.y + ext.minY;
        this.tmpComOffset
          .set(0, spec.waistHeight * scale, 0)
          .applyQuaternion(this.tmpQuat)
          .add(this.tmpPos);
        const floorY = getFloorSurfaceY(this.tmpComOffset.z);
        const heightAboveFloor = lowestWorldY - floorY;
        const overChuteHole =
          Math.abs(this.tmpComOffset.x - CHUTE_CENTER_X) < CHUTE_HALF_W + 0.15 &&
          Math.abs(this.tmpComOffset.z - CHUTE_CENTER_Z) < CHUTE_HALF_D + 0.15;

        if (!overChuteHole && heightAboveFloor < 0.5 && heightAboveFloor >= -0.8) {
          const rx = grp.proto.shadowRadiusX * scale * 0.95;
          const rz = grp.proto.shadowRadiusZ * scale * 0.95;
          this.tmpPos.set(this.tmpComOffset.x, floorY + 0.035, this.tmpComOffset.z);
          this.tmpScale.set(rx, rz, 1);
          this.tmpShadowMat.compose(this.tmpPos, this.tmpShadowQuat, this.tmpScale);
          this.shadowMesh.setMatrixAt(shadowIdx, this.tmpShadowMat);
          shadowedIds.push(st.instanceId);
          shadowIdx++;
        }
      }
    }

    this.lastShadowedInstanceIds = shadowedIds;

    for (const [sp, grp] of this.speciesGroups) {
      const count = counters.get(sp) ?? 0;
      for (const im of grp.meshes) {
        im.count = count;
        im.instanceMatrix.needsUpdate = true;
      }
    }

    this.shadowMesh.count = shadowIdx;
    this.shadowMesh.instanceMatrix.needsUpdate = true;
  }

  public getShadowedInstanceIds(): string[] {
    return [...this.lastShadowedInstanceIds];
  }

  public dispose(): void {
    for (const grp of this.speciesGroups.values()) {
      for (const im of grp.meshes) {
        im.dispose();
      }
    }
    this.shadowMesh.geometry.dispose();
    (this.shadowMesh.material as THREE.Material).dispose();
    this.shadowMesh.dispose();
  }
}
