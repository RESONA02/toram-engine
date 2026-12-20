  // ================= engine/00d_proc_geo.js =================
// ================= TORAM PROCEDURAL GEOMETRY MATH LIBRARY (00d_proc_geo.js) =================
// Engine-First pure-JS CAD-grade procedural geometry core for WebGPU char_batcher & standalone preview.
(function () {
  "use strict";

// ============================================================================
// ToramProcGeo — 01: Math Core & Geometry Validators
// Pure ES6 module body (no import/export; wrapped inside IIFE during assembly)
// Vertex layouts:
//   default (hasUV: false): 24B interleaved Float32Array [px, py, pz, nx, ny, nz] (stride 6)
//   with UV (hasUV: true):  32B interleaved Float32Array [px, py, pz, nx, ny, nz, u, v] (stride 8)
// Indices: Uint16Array padded to even length for WebGPU 4-byte alignment; exact length in indexCount.
// ============================================================================

const _MAX_U16_VERTS = 65535;
const _NORM_EPS = 1e-8;

function _padIndicesUint16(arr) {
  const indexCount = arr.length;
  const paddedLen = (indexCount & 1) ? indexCount + 1 : indexCount;
  const out = new Uint16Array(paddedLen);
  for (let i = 0; i < indexCount; i++) out[i] = arr[i];
  return { indices: out, indexCount };
}

function _signedVolumeStrided(data, stride, indices, indexCount) {
  const triCount = Math.floor(indexCount / 3);
  let vol6 = 0;
  for (let t = 0; t < triCount; t++) {
    const o0 = indices[t * 3] * stride;
    const o1 = indices[t * 3 + 1] * stride;
    const o2 = indices[t * 3 + 2] * stride;

    const x0 = data[o0],     y0 = data[o0 + 1], z0 = data[o0 + 2];
    const x1 = data[o1],     y1 = data[o1 + 1], z1 = data[o1 + 2];
    const x2 = data[o2],     y2 = data[o2 + 1], z2 = data[o2 + 2];

    const cx = y1 * z2 - z1 * y2;
    const cy = z1 * x2 - x1 * z2;
    const cz = x1 * y2 - y1 * x2;
    vol6 += x0 * cx + y0 * cy + z0 * cz;
  }
  return vol6 / 6;
}

/**
 * Remove zero-area or collapsed triangles so subsequent normal math cannot produce NaN.
 * @param {Float32Array|number[]} positions - Flat [x, y, z, ...] array.
 * @param {Uint16Array|Uint32Array|number[]} indices - Triangle index list.
 * @param {number} [minArea=1e-10] - Minimum allowed triangle area.
 * @returns {Uint16Array} Pruned triangle indices (unpadded exact length = 3 * keptTris).
 */
function pruneDegenerateTriangles(positions, indices, minArea = 1e-10) {
  const triCount = Math.floor(indices.length / 3);
  const kept = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    if (i0 === i1 || i1 === i2 || i0 === i2) continue;

    const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
    const e1x = positions[o1]     - positions[o0];
    const e1y = positions[o1 + 1] - positions[o0 + 1];
    const e1z = positions[o1 + 2] - positions[o0 + 2];

    const e2x = positions[o2]     - positions[o0];
    const e2y = positions[o2 + 1] - positions[o0 + 1];
    const e2z = positions[o2 + 2] - positions[o0 + 2];

    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;

    const area = 0.5 * Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (Number.isFinite(area) && area > minArea) {
      kept.push(i0, i1, i2);
    }
  }
  return new Uint16Array(kept);
}

/**
 * Exact signed volume: (1/6) * sum(v0 . (v1 x v2)).
 * Positive for closed meshes with outward CCW winding.
 * @param {Float32Array|number[]} positions - Flat [x, y, z, ...] array.
 * @param {Uint16Array|Uint32Array|number[]} indices - Triangle index list.
 * @returns {number}
 */
function computeSignedVolume(positions, indices) {
  return _signedVolumeStrided(positions, 3, indices, indices.length);
}

/**
 * Ensure triangles use outward-facing CCW winding.
 * - Closed meshes (opts.closed !== false): flips winding if signed volume < 0.
 * - Open meshes (opts.closed === false): compares face normals against opts.refDir
 *   (or centroid-to-face outward direction if refDir is omitted) and flips if dot < 0.
 * @param {Float32Array|number[]} positions
 * @param {Uint16Array|Uint32Array|number[]} indices
 * @param {{closed?: boolean, refDir?: number[]|{x:number,y:number,z:number}}} [opts={}]
 * @returns {Uint16Array} New Uint16Array with outward winding.
 */
function ensureOutwardWinding(positions, indices, opts = {}) {
  const closed = opts.closed !== false;
  const out = new Uint16Array(indices.length);
  for (let i = 0; i < indices.length; i++) out[i] = indices[i];

  const triCount = Math.floor(out.length / 3);
  if (triCount === 0) return out;

  let shouldFlip = false;

  if (closed) {
    shouldFlip = computeSignedVolume(positions, out) < 0;
  } else {
    const ref = opts.refDir;
    let hasRef = false;
    let rx = 0, ry = 0, rz = 0;
    if (ref) {
      hasRef = true;
      if (Array.isArray(ref) || ArrayBuffer.isView(ref)) {
        rx = ref[0]; ry = ref[1]; rz = ref[2];
      } else {
        rx = ref.x; ry = ref.y; rz = ref.z;
      }
    }

    let cx0 = 0, cy0 = 0, cz0 = 0;
    if (!hasRef) {
      const vertCount = Math.floor(positions.length / 3);
      for (let v = 0; v < vertCount; v++) {
        const o = v * 3;
        cx0 += positions[o];
        cy0 += positions[o + 1];
        cz0 += positions[o + 2];
      }
      if (vertCount > 0) {
        cx0 /= vertCount; cy0 /= vertCount; cz0 /= vertCount;
      }
    }

    let dotSum = 0;
    for (let t = 0; t < triCount; t++) {
      const o0 = out[t * 3] * 3;
      const o1 = out[t * 3 + 1] * 3;
      const o2 = out[t * 3 + 2] * 3;

      const x0 = positions[o0], y0 = positions[o0 + 1], z0 = positions[o0 + 2];
      const e1x = positions[o1]     - x0;
      const e1y = positions[o1 + 1] - y0;
      const e1z = positions[o1 + 2] - z0;
      const e2x = positions[o2]     - x0;
      const e2y = positions[o2 + 1] - y0;
      const e2z = positions[o2 + 2] - z0;

      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;

      if (hasRef) {
        dotSum += nx * rx + ny * ry + nz * rz;
      } else {
        const fcx = (x0 + positions[o1]     + positions[o2])     / 3 - cx0;
        const fcy = (y0 + positions[o1 + 1] + positions[o2 + 1]) / 3 - cy0;
        const fcz = (z0 + positions[o1 + 2] + positions[o2 + 2]) / 3 - cz0;
        dotSum += nx * fcx + ny * fcy + nz * fcz;
      }
    }
    shouldFlip = dotSum < 0;
  }

  if (shouldFlip) {
    for (let t = 0; t < triCount; t++) {
      const idx = t * 3;
      const tmp = out[idx + 1];
      out[idx + 1] = out[idx + 2];
      out[idx + 2] = tmp;
    }
  }
  return out;
}

/**
 * Compute area-weighted smooth vertex normals (prevents inverted-hull outline cracking).
 * Guards len > 1e-8 and falls back to (0, 1, 0).
 * @param {Float32Array|number[]} positions
 * @param {Uint16Array|Uint32Array|number[]} indices
 * @param {Float32Array|number[]|null} [uvs=null]
 * @returns {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}}
 */
function computeSmoothNormals(positions, indices, uvs = null) {
  const vertCount = Math.floor(positions.length / 3);
  if (vertCount > _MAX_U16_VERTS) {
    throw new Error(`ToramProcGeo.computeSmoothNormals: vertex count ${vertCount} exceeds 65535`);
  }

  const pruned = pruneDegenerateTriangles(positions, indices);
  const triCount = Math.floor(pruned.length / 3);
  const norms = new Float64Array(vertCount * 3);

  for (let t = 0; t < triCount; t++) {
    const i0 = pruned[t * 3];
    const i1 = pruned[t * 3 + 1];
    const i2 = pruned[t * 3 + 2];

    const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
    const e1x = positions[o1]     - positions[o0];
    const e1y = positions[o1 + 1] - positions[o0 + 1];
    const e1z = positions[o1 + 2] - positions[o0 + 2];

    const e2x = positions[o2]     - positions[o0];
    const e2y = positions[o2 + 1] - positions[o0 + 1];
    const e2z = positions[o2 + 2] - positions[o0 + 2];

    // Cross product magnitude equals 2 * triangle area (area-weighted)
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;

    norms[o0] += cx; norms[o0 + 1] += cy; norms[o0 + 2] += cz;
    norms[o1] += cx; norms[o1 + 1] += cy; norms[o1 + 2] += cz;
    norms[o2] += cx; norms[o2 + 1] += cy; norms[o2 + 2] += cz;
  }

  const hasUV = Boolean(uvs && uvs.length >= vertCount * 2);
  const stride = hasUV ? 8 : 6;
  const vertices = new Float32Array(vertCount * stride);

  for (let v = 0; v < vertCount; v++) {
    const pOff = v * 3;
    const vOff = v * stride;
    let nx = norms[pOff], ny = norms[pOff + 1], nz = norms[pOff + 2];
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len > _NORM_EPS && Number.isFinite(len)) {
      const inv = 1 / len;
      nx *= inv; ny *= inv; nz *= inv;
    } else {
      nx = 0; ny = 1; nz = 0;
    }

    vertices[vOff]     = positions[pOff];
    vertices[vOff + 1] = positions[pOff + 1];
    vertices[vOff + 2] = positions[pOff + 2];
    vertices[vOff + 3] = nx;
    vertices[vOff + 4] = ny;
    vertices[vOff + 5] = nz;

    if (hasUV) {
      const uOff = v * 2;
      vertices[vOff + 6] = uvs[uOff];
      vertices[vOff + 7] = uvs[uOff + 1];
    }
  }

  const packed = _padIndicesUint16(pruned);
  return {
    vertices,
    indices: packed.indices,
    indexCount: packed.indexCount,
    hasUV
  };
}

/**
 * Compute crease-split vertex normals: splits where adjacent face normal angle >= angleDeg,
 * smooth-averages where < angleDeg. Guards len > 1e-8 (fallback (0, 1, 0)).
 * @param {Float32Array|number[]} positions
 * @param {Uint16Array|Uint32Array|number[]} indices
 * @param {number} [angleDeg=35]
 * @param {Float32Array|number[]|null} [uvs=null]
 * @returns {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}}
 */
function computeCreaseNormals(positions, indices, angleDeg = 35, uvs = null) {
  const srcVertCount = Math.floor(positions.length / 3);
  const pruned = pruneDegenerateTriangles(positions, indices);
  const triCount = Math.floor(pruned.length / 3);
  const hasUV = Boolean(uvs && uvs.length >= srcVertCount * 2);
  const stride = hasUV ? 8 : 6;

  if (triCount === 0) {
    return {
      vertices: new Float32Array(0),
      indices: new Uint16Array(0),
      indexCount: 0,
      hasUV
    };
  }

  const faceNx = new Float64Array(triCount);
  const faceNy = new Float64Array(triCount);
  const faceNz = new Float64Array(triCount);
  const faceArea2 = new Float64Array(triCount);

  // Build vertex -> incident triangle list
  const vertFaces = new Array(srcVertCount);
  for (let v = 0; v < srcVertCount; v++) vertFaces[v] = [];

  for (let t = 0; t < triCount; t++) {
    const i0 = pruned[t * 3];
    const i1 = pruned[t * 3 + 1];
    const i2 = pruned[t * 3 + 2];

    const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
    const e1x = positions[o1]     - positions[o0];
    const e1y = positions[o1 + 1] - positions[o0 + 1];
    const e1z = positions[o1 + 2] - positions[o0 + 2];

    const e2x = positions[o2]     - positions[o0];
    const e2y = positions[o2 + 1] - positions[o0 + 1];
    const e2z = positions[o2 + 2] - positions[o0 + 2];

    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;

    const len = Math.sqrt(cx * cx + cy * cy + cz * cz);
    faceArea2[t] = len;
    if (len > _NORM_EPS && Number.isFinite(len)) {
      const inv = 1 / len;
      faceNx[t] = cx * inv;
      faceNy[t] = cy * inv;
      faceNz[t] = cz * inv;
    } else {
      faceNx[t] = 0; faceNy[t] = 1; faceNz[t] = 0;
    }

    vertFaces[i0].push(t);
    vertFaces[i1].push(t);
    vertFaces[i2].push(t);
  }

  const cosThreshold = Math.cos(angleDeg * Math.PI / 180);
  const outVerts = [];
  const outIndices = new Array(triCount * 3);
  const dedup = new Map();

  for (let t = 0; t < triCount; t++) {
    const baseNx = faceNx[t], baseNy = faceNy[t], baseNz = faceNz[t];
    for (let c = 0; c < 3; c++) {
      const cornerIdx = t * 3 + c;
      const v = pruned[cornerIdx];
      const inc = vertFaces[v];

      let sx = 0, sy = 0, sz = 0;
      for (let k = 0; k < inc.length; k++) {
        const f = inc[k];
        const dot = baseNx * faceNx[f] + baseNy * faceNy[f] + baseNz * faceNz[f];
        // Smooth-average when angle < angleDeg (dot > cosThreshold)
        if (dot > cosThreshold) {
          const w = faceArea2[f];
          sx += faceNx[f] * w;
          sy += faceNy[f] * w;
          sz += faceNz[f] * w;
        }
      }

      const len = Math.sqrt(sx * sx + sy * sy + sz * sz);
      if (len > _NORM_EPS && Number.isFinite(len)) {
        const inv = 1 / len;
        sx *= inv; sy *= inv; sz *= inv;
      } else {
        sx = baseNx; sy = baseNy; sz = baseNz;
        const blen = Math.sqrt(sx * sx + sy * sy + sz * sz);
        if (blen > _NORM_EPS && Number.isFinite(blen)) {
          const binv = 1 / blen;
          sx *= binv; sy *= binv; sz *= binv;
        } else {
          sx = 0; sy = 1; sz = 0;
        }
      }

      const key = `${v}|${Math.round(sx * 10000)}|${Math.round(sy * 10000)}|${Math.round(sz * 10000)}`;
      let newIdx = dedup.get(key);
      if (newIdx === undefined) {
        newIdx = outVerts.length / stride;
        if (newIdx > _MAX_U16_VERTS) {
          throw new Error(`ToramProcGeo.computeCreaseNormals: vertex count exceeds 65535`);
        }
        const pOff = v * 3;
        outVerts.push(positions[pOff], positions[pOff + 1], positions[pOff + 2], sx, sy, sz);
        if (hasUV) {
          const uOff = v * 2;
          outVerts.push(uvs[uOff], uvs[uOff + 1]);
        }
        dedup.set(key, newIdx);
      }
      outIndices[cornerIdx] = newIdx;
    }
  }

  const packed = _padIndicesUint16(outIndices);
  return {
    vertices: new Float32Array(outVerts),
    indices: packed.indices,
    indexCount: packed.indexCount,
    hasUV
  };
}

/**
 * Mirror a mesh across the X axis (px = -px, nx = -nx) and flip triangle winding.
 * @param {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}} mesh
 * @returns {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}}
 */
function mirrorX(mesh) {
  const hasUV = Boolean(mesh.hasUV);
  const stride = hasUV ? 8 : 6;
  const srcV = mesh.vertices;
  const outV = new Float32Array(srcV.length);
  outV.set(srcV);

  const vertCount = Math.floor(outV.length / stride);
  for (let v = 0; v < vertCount; v++) {
    const o = v * stride;
    outV[o] = -outV[o];
    outV[o + 3] = -outV[o + 3];
  }

  const indexCount = mesh.indexCount !== undefined ? mesh.indexCount : mesh.indices.length;
  const paddedLen = (indexCount & 1) ? indexCount + 1 : indexCount;
  const outI = new Uint16Array(paddedLen);
  for (let i = 0; i < indexCount; i++) outI[i] = mesh.indices[i];

  const triCount = Math.floor(indexCount / 3);
  for (let t = 0; t < triCount; t++) {
    const idx = t * 3;
    const tmp = outI[idx + 1];
    outI[idx + 1] = outI[idx + 2];
    outI[idx + 2] = tmp;
  }

  return {
    vertices: outV,
    indices: outI,
    indexCount,
    hasUV
  };
}

/**
 * Merge compatible { vertices, indices, indexCount, hasUV } meshes into one mesh.
 * Throws if vertex count exceeds 65535 or UV layouts mismatch.
 * @param {Array<{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}>} meshList
 * @returns {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}}
 */
function mergeMeshes(meshList) {
  if (!Array.isArray(meshList) || meshList.length === 0) {
    return {
      vertices: new Float32Array(0),
      indices: new Uint16Array(0),
      indexCount: 0,
      hasUV: false
    };
  }

  const hasUV = Boolean(meshList[0].hasUV);
  const stride = hasUV ? 8 : 6;
  let totalVerts = 0;
  let totalIndices = 0;

  for (let m = 0; m < meshList.length; m++) {
    const mesh = meshList[m];
    if (Boolean(mesh.hasUV) !== hasUV) {
      throw new Error(`ToramProcGeo.mergeMeshes: incompatible hasUV layout at index ${m}`);
    }
    const vCount = mesh.vertices.length / stride;
    if (!Number.isInteger(vCount)) {
      throw new Error(`ToramProcGeo.mergeMeshes: vertex buffer length not divisible by stride ${stride} at index ${m}`);
    }
    totalVerts += vCount;
    if (totalVerts > _MAX_U16_VERTS) {
      throw new Error(`ToramProcGeo.mergeMeshes: merged vertex count ${totalVerts} exceeds 65535`);
    }
    const ic = mesh.indexCount !== undefined ? mesh.indexCount : mesh.indices.length;
    totalIndices += ic;
  }

  const outV = new Float32Array(totalVerts * stride);
  const paddedLen = (totalIndices & 1) ? totalIndices + 1 : totalIndices;
  const outI = new Uint16Array(paddedLen);

  let vFloatOffset = 0;
  let vOffset = 0;
  let iOffset = 0;

  for (let m = 0; m < meshList.length; m++) {
    const mesh = meshList[m];
    outV.set(mesh.vertices, vFloatOffset);

    const ic = mesh.indexCount !== undefined ? mesh.indexCount : mesh.indices.length;
    for (let i = 0; i < ic; i++) {
      outI[iOffset + i] = mesh.indices[i] + vOffset;
    }

    vFloatOffset += mesh.vertices.length;
    vOffset += mesh.vertices.length / stride;
    iOffset += ic;
  }

  return {
    vertices: outV,
    indices: outI,
    indexCount: totalIndices,
    hasUV
  };
}

/**
 * Validate a mesh for NaN/Infinity, Uint16 vertex limit, index bounds,
 * even indices.length (WebGPU 4-byte alignment), and non-zero normals.
 * @param {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}} mesh
 * @returns {{ok: boolean, vertexCount: number, triCount: number, signedVolume: number, errors: string[]}}
 */
function validateMesh(mesh) {
  const errors = [];
  if (!mesh || !mesh.vertices || !mesh.indices) {
    return { ok: false, vertexCount: 0, triCount: 0, signedVolume: 0, errors: ['Mesh missing vertices or indices'] };
  }

  const hasUV = Boolean(mesh.hasUV);
  const stride = hasUV ? 8 : 6;
  const verts = mesh.vertices;
  const indices = mesh.indices;
  const indexCount = mesh.indexCount !== undefined ? mesh.indexCount : indices.length;

  if (verts.length % stride !== 0) {
    errors.push(`Vertex buffer length (${verts.length}) is not divisible by stride (${stride})`);
  }
  const vertexCount = Math.floor(verts.length / stride);

  if (vertexCount > _MAX_U16_VERTS) {
    errors.push(`Vertex count (${vertexCount}) exceeds Uint16 max (${_MAX_U16_VERTS})`);
  }

  if (indices.length % 2 !== 0) {
    errors.push(`indices.length (${indices.length}) is odd; must be even for WebGPU 4-byte alignment`);
  }

  if (indexCount < 0 || indexCount > indices.length) {
    errors.push(`indexCount (${indexCount}) out of bounds for indices.length (${indices.length})`);
  }
  if (indexCount % 3 !== 0) {
    errors.push(`indexCount (${indexCount}) is not a multiple of 3`);
  }

  const triCount = Math.floor(Math.min(indexCount, indices.length) / 3);

  let nonFiniteCount = 0;
  let zeroNormCount = 0;
  for (let v = 0; v < vertexCount; v++) {
    const o = v * stride;
    for (let k = 0; k < stride; k++) {
      if (!Number.isFinite(verts[o + k])) nonFiniteCount++;
    }
    const nx = verts[o + 3], ny = verts[o + 4], nz = verts[o + 5];
    const nLenSq = nx * nx + ny * ny + nz * nz;
    if (!Number.isFinite(nLenSq) || nLenSq <= 1e-12) {
      zeroNormCount++;
    }
  }
  if (nonFiniteCount > 0) {
    errors.push(`Found ${nonFiniteCount} NaN/Infinity value(s) in vertex buffer`);
  }
  if (zeroNormCount > 0) {
    errors.push(`Found ${zeroNormCount} zero-length normal(s)`);
  }

  let badIndexCount = 0;
  const safeIndexCount = Math.min(Math.max(0, indexCount), indices.length);
  for (let i = 0; i < safeIndexCount; i++) {
    const idx = indices[i];
    if (idx >= vertexCount) badIndexCount++;
  }
  if (badIndexCount > 0) {
    errors.push(`Found ${badIndexCount} out-of-bounds index value(s) (>= ${vertexCount})`);
  }

  const signedVolume = (badIndexCount === 0 && nonFiniteCount === 0 && vertexCount > 0 && triCount > 0)
    ? _signedVolumeStrided(verts, stride, indices, triCount * 3)
    : 0;

  return {
    ok: errors.length === 0,
    vertexCount,
    triCount,
    signedVolume,
    errors
  };
}


// 02_profiles_curves.js — Parametric 2D Profiles & Curvature-Adaptive 3D Curves
// Pure ES6 module body (no import/export); assembled inside window.ToramProcGeo IIFE.

/**
 * Safely evaluate a point on a superellipse (Lamé curve) in the XZ plane.
 * |x/rx|^n + |z/rz|^n = 1
 * @param {number} theta Angle in radians.
 * @param {number} [rx=1] Semi-axis along X.
 * @param {number} [rz=1] Semi-axis along Z.
 * @param {number} [n=2] Shape exponent (2 = ellipse, >2 = squircle/rect, <2 = star/diamond).
 * @returns {[number, number]} [x, z] coordinates.
 */
function evalSuperellipse(theta, rx = 1, rz = 1, n = 2) {
  const safeN = Math.max(0.05, Number.isFinite(n) ? n : 2);
  const exp = 2 / safeN;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const x = rx * Math.sign(c) * Math.pow(Math.max(0, Math.abs(c)), exp);
  const z = rz * Math.sign(s) * Math.pow(Math.max(0, Math.abs(s)), exp);
  return [x, z];
}

/**
 * Sample a closed ring of points around a superellipse in the XZ plane.
 * @param {number} rx Semi-axis along X.
 * @param {number} rz Semi-axis along Z.
 * @param {number} [n=2] Shape exponent.
 * @param {number} [segs=16] Number of samples around the ring (>= 3).
 * @param {number} [rotOffset=0] Rotation offset in radians.
 * @returns {Array<[number, number]>} Array of [x, z] points.
 */
function sampleSuperellipseRing(rx, rz, n = 2, segs = 16, rotOffset = 0) {
  const count = Math.max(3, Math.floor(segs));
  const ring = new Array(count);
  const step = (Math.PI * 2) / count;
  for (let i = 0; i < count; i++) {
    ring[i] = evalSuperellipse(rotOffset + i * step, rx, rz, n);
  }
  return ring;
}

/**
 * Safely evaluate a point using the Gielis Superformula in the XZ plane.
 * Strict zero-division, NaN, and Infinity guards are applied.
 * @param {number} theta Angle in radians.
 * @param {number} [m=4] Rotational symmetry factor.
 * @param {number} [n1=2] Overall curvature/pinch exponent.
 * @param {number} [n2=2] Cosine term exponent.
 * @param {number} [n3=2] Sine term exponent.
 * @param {number} [a=1] Cosine term divisor.
 * @param {number} [b=1] Sine term divisor.
 * @returns {[number, number]} [x, z] coordinates.
 */
function evalSuperformula(theta, m = 4, n1 = 2, n2 = 2, n3 = 2, a = 1, b = 1) {
  const safeA = Math.max(1e-4, Math.abs(a));
  const safeB = Math.max(1e-4, Math.abs(b));
  const safeN1 = Math.max(0.05, Math.abs(n1));
  const angle = (m * theta) * 0.25;

  const base1 = Math.abs(Math.cos(angle) / safeA);
  const base2 = Math.abs(Math.sin(angle) / safeB);

  const term1 = (base1 === 0 && n2 < 0) ? 0 : Math.pow(base1, n2);
  const term2 = (base2 === 0 && n3 < 0) ? 0 : Math.pow(base2, n3);
  const sum = term1 + term2;

  let r = 0;
  if (Number.isFinite(sum) && sum > 1e-12) {
    r = Math.pow(sum, -1 / safeN1);
    if (!Number.isFinite(r)) {
      r = 0;
    } else if (r > 1e4) {
      r = 1e4;
    } else if (r < -1e4) {
      r = -1e4;
    }
  }

  return [r * Math.cos(theta), r * Math.sin(theta)];
}

/**
 * Sample a closed ring of points using the Gielis Superformula in the XZ plane.
 * @param {Object} [opts={}] Configuration options.
 * @param {number} [opts.m=4] Rotational symmetry factor.
 * @param {number} [opts.n1=2] Overall exponent.
 * @param {number} [opts.n2=2] Cosine term exponent.
 * @param {number} [opts.n3=2] Sine term exponent.
 * @param {number} [opts.a=1] Cosine term divisor.
 * @param {number} [opts.b=1] Sine term divisor.
 * @param {number} [opts.scaleX=1] Horizontal X scale multiplier.
 * @param {number} [opts.scaleZ=1] Horizontal Z scale multiplier.
 * @param {number} [opts.segs=24] Number of samples around the ring (>= 3).
 * @param {number} [opts.rotOffset=0] Rotation offset in radians.
 * @returns {Array<[number, number]>} Array of [x, z] points.
 */
function sampleSuperformulaRing(opts = {}) {
  const {
    m = 4,
    n1 = 2,
    n2 = 2,
    n3 = 2,
    a = 1,
    b = 1,
    scaleX = 1,
    scaleZ = 1,
    segs = 24,
    rotOffset = 0
  } = opts;

  const count = Math.max(3, Math.floor(segs));
  const ring = new Array(count);
  const step = (Math.PI * 2) / count;
  for (let i = 0; i < count; i++) {
    const pt = evalSuperformula(rotOffset + i * step, m, n1, n2, n3, a, b);
    ring[i] = [pt[0] * scaleX, pt[1] * scaleZ];
  }
  return ring;
}

/**
 * Build a polygon ring with micro-beveled corners (2 vertices per corner)
 * so sharp polygonal parts keep continuous normals and never crack
 * inverted-hull anime outlines.
 * @param {number} [sides=6] Number of polygon sides (>= 3).
 * @param {number} [radius=1] Circumradius of the base polygon.
 * @param {number} [chamferFrac=0.12] Fraction of each adjacent edge to bevel, clamped to [0.01, 0.42].
 * @param {number} [rotOffset=0] Rotation offset in radians.
 * @returns {Array<[number, number]>} Array of [x, z] points (length = 2 * sides).
 */
function buildChamferedPolygonRing(sides = 6, radius = 1, chamferFrac = 0.12, rotOffset = 0) {
  const count = Math.max(3, Math.floor(sides));
  const cFrac = Math.min(0.42, Math.max(0.01, Number.isFinite(chamferFrac) ? chamferFrac : 0.12));
  const step = (Math.PI * 2) / count;

  const corners = new Array(count);
  for (let i = 0; i < count; i++) {
    const theta = rotOffset + i * step;
    corners[i] = [radius * Math.cos(theta), radius * Math.sin(theta)];
  }

  const ring = new Array(count * 2);
  for (let i = 0; i < count; i++) {
    const prev = corners[(i - 1 + count) % count];
    const curr = corners[i];
    const next = corners[(i + 1) % count];

    ring[i * 2] = [
      curr[0] + (prev[0] - curr[0]) * cFrac,
      curr[1] + (prev[1] - curr[1]) * cFrac
    ];
    ring[i * 2 + 1] = [
      curr[0] + (next[0] - curr[0]) * cFrac,
      curr[1] + (next[1] - curr[1]) * cFrac
    ];
  }
  return ring;
}

/**
 * Remove consecutive duplicate or near-zero-length segments from an array of 3D points.
 * @param {Array<[number, number, number]>} points Array of [x, y, z] points.
 * @param {number} [eps=1e-6] Minimum Euclidean distance between consecutive kept points.
 * @returns {Array<[number, number, number]>} Deduplicated array of [x, y, z] points.
 */
function dedupeCurvePoints(points, eps = 1e-6) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const epsSq = eps * eps;
  const out = [points[0]];
  let last = points[0];

  for (let i = 1; i < points.length; i++) {
    const curr = points[i];
    const dx = curr[0] - last[0];
    const dy = curr[1] - last[1];
    const dz = curr[2] - last[2];
    if (dx * dx + dy * dy + dz * dz > epsSq) {
      out.push(curr);
      last = curr;
    }
  }
  return out;
}

/**
 * Curvature-adaptive recursive subdivision of a 3D parametric curve.
 * Subdivides whenever the tangent turning angle between (p0->pm) and (pm->p1)
 * exceeds `maxAngleDeg` or the perpendicular chord deviation exceeds `maxChordErr`.
 * @param {function(number): [number, number, number]} evalFn Curve evaluator.
 * @param {number} [t0=0] Start parameter.
 * @param {number} [t1=1] End parameter.
 * @param {Object} [opts={}] Sampling options.
 * @param {number} [opts.maxAngleDeg=6] Maximum tangent turning angle in degrees.
 * @param {number} [opts.maxDepth=6] Maximum recursion depth per initial segment.
 * @param {number} [opts.minSteps=4] Minimum uniform segments before adaptive refinement.
 * @param {number} [opts.eps=1e-6] Deduplication distance threshold.
 * @param {number} [opts.maxChordErr=0.002] Maximum allowed midpoint chord deviation.
 * @returns {{ points: Array<[number, number, number]>, ts: Array<number> }}
 */
function sampleAdaptiveCurve(evalFn, t0 = 0, t1 = 1, opts = {}) {
  const maxAngleDeg = opts.maxAngleDeg !== undefined ? opts.maxAngleDeg : 6;
  const maxDepth = opts.maxDepth !== undefined ? opts.maxDepth : 6;
  const minSteps = Math.max(1, Math.floor(opts.minSteps !== undefined ? opts.minSteps : 4));
  const eps = opts.eps !== undefined ? opts.eps : 1e-6;
  const maxChordErr = opts.maxChordErr || 0.002;

  const maxAngleRad = (maxAngleDeg * Math.PI) / 180;
  const maxChordErrSq = maxChordErr * maxChordErr;
  const epsSq = eps * eps;

  const rawPoints = [];
  const rawTs = [];

  function shouldSubdivide(p0, pm, p1) {
    // Vectors for first and second half-chords: v0 = pm - p0, v1 = p1 - pm
    const v0x = pm[0] - p0[0];
    const v0y = pm[1] - p0[1];
    const v0z = pm[2] - p0[2];
    const l0Sq = v0x * v0x + v0y * v0y + v0z * v0z;

    const v1x = p1[0] - pm[0];
    const v1y = p1[1] - pm[1];
    const v1z = p1[2] - pm[2];
    const l1Sq = v1x * v1x + v1y * v1y + v1z * v1z;

    if (l0Sq <= epsSq || l1Sq <= epsSq) return false;

    const invLen = 1 / Math.sqrt(l0Sq * l1Sq);
    let cosTheta = (v0x * v1x + v0y * v1y + v0z * v1z) * invLen;
    if (cosTheta > 1) cosTheta = 1;
    else if (cosTheta < -1) cosTheta = -1;
    if (Math.acos(cosTheta) > maxAngleRad) return true;

    // Perpendicular distance squared from pm to chord (p0 -> p1)
    const cx = p1[0] - p0[0];
    const cy = p1[1] - p0[1];
    const cz = p1[2] - p0[2];
    const cLenSq = cx * cx + cy * cy + cz * cz;
    if (cLenSq <= epsSq) return false;

    const tProj = Math.max(0, Math.min(1, (v0x * cx + v0y * cy + v0z * cz) / cLenSq));
    const dx = v0x - cx * tProj;
    const dy = v0y - cy * tProj;
    const dz = v0z - cz * tProj;
    return (dx * dx + dy * dy + dz * dz) > maxChordErrSq;
  }

  function subdivide(ta, pa, tb, pb, depth) {
    if (depth >= maxDepth) {
      rawPoints.push(pb);
      rawTs.push(tb);
      return;
    }
    const tm = 0.5 * (ta + tb);
    const pm = evalFn(tm);
    if (shouldSubdivide(pa, pm, pb)) {
      subdivide(ta, pa, tm, pm, depth + 1);
      subdivide(tm, pm, tb, pb, depth + 1);
    } else {
      rawPoints.push(pb);
      rawTs.push(tb);
    }
  }

  let prevT = t0;
  let prevP = evalFn(t0);
  rawPoints.push(prevP);
  rawTs.push(prevT);

  const dt = (t1 - t0) / minSteps;
  for (let i = 1; i <= minSteps; i++) {
    const nextT = i === minSteps ? t1 : t0 + i * dt;
    const nextP = evalFn(nextT);
    subdivide(prevT, prevP, nextT, nextP, 0);
    prevT = nextT;
    prevP = nextP;
  }

  const points = dedupeCurvePoints(rawPoints, eps);
  const ts = [rawTs[0]];
  let lastKept = rawPoints[0];
  for (let i = 1; i < rawPoints.length; i++) {
    const curr = rawPoints[i];
    const dx = curr[0] - lastKept[0];
    const dy = curr[1] - lastKept[1];
    const dz = curr[2] - lastKept[2];
    if (dx * dx + dy * dy + dz * dz > epsSq) {
      ts.push(rawTs[i]);
      lastKept = curr;
    }
  }

  return { points, ts };
}


// ============================================================================
// 03_loft_sweep.js
// Parallel Transport (Bishop) Frames, Loft, Sweep & High-Craft Primitives
// Concatenated into ToramProcGeo IIFE after:
//   01_core_validators.js: pruneDegenerateTriangles, ensureOutwardWinding,
//     computeSmoothNormals, computeCreaseNormals, validateMesh
//   02_profiles_curves.js: dedupeCurvePoints, buildChamferedPolygonRing,
//     sampleSuperellipseRing
// ============================================================================

function _lsDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function _lsCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function _lsSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function _lsAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function _lsScale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function _lsLen(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function _lsNormalize(a, fallback) {
  const len = Math.hypot(a[0], a[1], a[2]);
  if (len > 1e-12) {
    return [a[0] / len, a[1] / len, a[2] / len];
  }
  return fallback ? [fallback[0], fallback[1], fallback[2]] : [0, 1, 0];
}

function _lsClamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/**
 * Rotates vector v around unit axis k by angle theta (radians) via Rodrigues' formula.
 */
function _lsRotateAroundAxis(v, k, theta) {
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const kCrossV = _lsCross(k, v);
  const kDotV = _lsDot(k, v);
  const oneMinusCos = 1.0 - cosT;
  return [
    v[0] * cosT + kCrossV[0] * sinT + k[0] * kDotV * oneMinusCos,
    v[1] * cosT + kCrossV[1] * sinT + k[1] * kDotV * oneMinusCos,
    v[2] * cosT + kCrossV[2] * sinT + k[2] * kDotV * oneMinusCos
  ];
}

/**
 * Minimum-rotation transport of vector v from unit tangent tPrev to unit tangent tCurr.
 */
function _lsTransportVector(v, tPrev, tCurr) {
  const c = _lsClamp(_lsDot(tPrev, tCurr), -1.0, 1.0);
  const axis = _lsCross(tPrev, tCurr);
  const sinLen = _lsLen(axis);
  if (sinLen > 1e-8) {
    const k = [axis[0] / sinLen, axis[1] / sinLen, axis[2] / sinLen];
    const theta = Math.atan2(sinLen, c);
    return _lsRotateAroundAxis(v, k, theta);
  }
  if (c < -0.999999) {
    // 180-degree reversal: negate component along tPrev while preserving orthogonal frame.
    const proj = _lsDot(v, tPrev);
    return [
      -(v[0] - 2.0 * proj * tPrev[0]),
      -(v[1] - 2.0 * proj * tPrev[1]),
      -(v[2] - 2.0 * proj * tPrev[2])
    ];
  }
  return [v[0], v[1], v[2]];
}

/**
 * Computes Parallel Transport (Bishop) frames along a 3D polyline curve.
 * Eliminates gimbal flip even when the curve passes through vertical tangents
 * or inflection points.
 *
 * @param {Array<Array<number>>} points - Array of [x, y, z] control points.
 * @param {Object} [opts]
 * @param {boolean} [opts.closed=false] - Treat curve as a closed loop.
 * @param {number} [opts.eps=1e-6] - Deduplication tolerance for near-zero segments.
 * @param {Array<number>} [opts.up=[0,1,0]] - Preferred initial reference up vector.
 * @param {boolean} [opts.matchSeam=true] - Distribute closing twist for closed loops.
 * @returns {Array<{pos: number[], T: number[], N: number[], B: number[], t: number}>}
 */
function computeBishopFrames(points, opts = {}) {
  const eps = opts.eps !== undefined ? opts.eps : 1e-6;
  const closed = !!opts.closed;
  const matchSeam = opts.matchSeam !== false;

  const pts = dedupeCurvePoints(points, eps).map(p => [p[0], p[1], p[2]]);

  // For closed loops, strip duplicate terminal point matching the start point.
  if (closed && pts.length > 1) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (_lsLen(_lsSub(last, first)) <= eps) {
      pts.pop();
    }
  }

  const n = pts.length;
  if (n < 2) {
    throw new Error('computeBishopFrames requires at least 2 distinct points.');
  }

  // 1. Cumulative arc-length parameterization t
  const cumLen = new Array(n);
  cumLen[0] = 0;
  for (let i = 1; i < n; i++) {
    cumLen[i] = cumLen[i - 1] + _lsLen(_lsSub(pts[i], pts[i - 1]));
  }
  const totalLen = closed
    ? cumLen[n - 1] + _lsLen(_lsSub(pts[0], pts[n - 1]))
    : cumLen[n - 1];

  const tParams = new Array(n);
  for (let i = 0; i < n; i++) {
    if (totalLen > 1e-12) {
      tParams[i] = cumLen[i] / totalLen;
    } else {
      tParams[i] = closed ? i / n : i / (n - 1);
    }
  }

  // 2. Smooth unit tangents T[i]
  const tangents = new Array(n);
  for (let i = 0; i < n; i++) {
    let dir;
    if (closed) {
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];
      const dIn = _lsNormalize(_lsSub(pts[i], prev), [0, 0, 0]);
      const dOut = _lsNormalize(_lsSub(next, pts[i]), [0, 0, 0]);
      dir = _lsAdd(dIn, dOut);
      if (_lsLen(dir) < 1e-8) {
        dir = _lsSub(next, prev);
      }
      if (_lsLen(dir) < 1e-8) {
        dir = dOut;
      }
    } else if (i === 0) {
      dir = _lsSub(pts[1], pts[0]);
    } else if (i === n - 1) {
      dir = _lsSub(pts[n - 1], pts[n - 2]);
    } else {
      const dIn = _lsNormalize(_lsSub(pts[i], pts[i - 1]), [0, 0, 0]);
      const dOut = _lsNormalize(_lsSub(pts[i + 1], pts[i]), [0, 0, 0]);
      dir = _lsAdd(dIn, dOut);
      if (_lsLen(dir) < 1e-8) {
        dir = _lsSub(pts[i + 1], pts[i - 1]);
      }
      if (_lsLen(dir) < 1e-8) {
        dir = dOut;
      }
    }
    const fallback = i > 0 ? tangents[i - 1] : [0, 0, 1];
    tangents[i] = _lsNormalize(dir, fallback);
  }

  // 3. Guaranteed non-collinear initial normal N[0] via Gram-Schmidt
  const T0 = tangents[0];
  let seed = _lsNormalize(opts.up || [0, 1, 0], [0, 1, 0]);
  if (Math.abs(_lsDot(T0, seed)) > 0.99) {
    seed = [1, 0, 0];
    if (Math.abs(_lsDot(T0, seed)) > 0.99) {
      seed = [0, 0, 1];
    }
  }
  const proj0 = _lsDot(seed, T0);
  const N0 = _lsNormalize([
    seed[0] - T0[0] * proj0,
    seed[1] - T0[1] * proj0,
    seed[2] - T0[2] * proj0
  ], [1, 0, 0]);
  const B0 = _lsNormalize(_lsCross(T0, N0), [0, 0, 1]);

  const normals = new Array(n);
  const binormals = new Array(n);
  normals[0] = N0;
  binormals[0] = B0;

  // 4. Parallel transport N[i-1] -> N[i] along curve
  for (let i = 1; i < n; i++) {
    const tPrev = tangents[i - 1];
    const tCurr = tangents[i];
    const transported = _lsTransportVector(normals[i - 1], tPrev, tCurr);
    const proj = _lsDot(transported, tCurr);
    const nCurr = _lsNormalize([
      transported[0] - tCurr[0] * proj,
      transported[1] - tCurr[1] * proj,
      transported[2] - tCurr[2] * proj
    ], normals[i - 1]);
    normals[i] = nCurr;
    binormals[i] = _lsNormalize(_lsCross(tCurr, nCurr), binormals[i - 1]);
  }

  // 5. Distribute holonomy twist evenly across closed loops so seam aligns cleanly
  if (closed && matchSeam && n >= 3) {
    const nEndTransported = _lsTransportVector(normals[n - 1], tangents[n - 1], tangents[0]);
    const projEnd = _lsDot(nEndTransported, tangents[0]);
    const nEndOrtho = _lsNormalize([
      nEndTransported[0] - tangents[0][0] * projEnd,
      nEndTransported[1] - tangents[0][1] * projEnd,
      nEndTransported[2] - tangents[0][2] * projEnd
    ], normals[0]);

    const cosPhi = _lsClamp(_lsDot(nEndOrtho, normals[0]), -1.0, 1.0);
    const sinPhi = _lsDot(_lsCross(nEndOrtho, normals[0]), tangents[0]);
    const twistAngle = Math.atan2(sinPhi, cosPhi);

    if (Math.abs(twistAngle) > 1e-6) {
      for (let i = 1; i < n; i++) {
        const theta = twistAngle * tParams[i];
        const rotated = _lsRotateAroundAxis(normals[i], tangents[i], theta);
        const p = _lsDot(rotated, tangents[i]);
        normals[i] = _lsNormalize([
          rotated[0] - tangents[i][0] * p,
          rotated[1] - tangents[i][1] * p,
          rotated[2] - tangents[i][2] * p
        ], normals[i]);
        binormals[i] = _lsNormalize(_lsCross(tangents[i], normals[i]), binormals[i]);
      }
    }
  }

  const frames = new Array(n);
  for (let i = 0; i < n; i++) {
    frames[i] = {
      pos: pts[i],
      T: tangents[i],
      N: normals[i],
      B: binormals[i],
      t: tParams[i]
    };
  }
  return frames;
}

/**
 * Lofts a sequence of 3D rings into an indexed triangle mesh with optional
 * centroid fan end caps, closed-loop stitching, outward winding correction,
 * smooth or crease normals, and optional parametric UVs.
 *
 * @param {Array<Array<Array<number>>>} rings - Array of R rings, each with M [x,y,z] points (M >= 3).
 * @param {Object} [opts]
 * @param {boolean} [opts.capStart=true] - Add centroid fan cap at start ring.
 * @param {boolean} [opts.capEnd=true] - Add centroid fan cap at end ring.
 * @param {boolean} [opts.closedLoop=false] - Connect last ring back to first ring.
 * @param {number|null|false} [opts.creaseDeg=null] - If number, uses computeCreaseNormals; else computeSmoothNormals.
 * @param {boolean} [opts.includeUV=false] - Include parametric (u, v) attributes in interleaved buffer.
 * @returns {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}}
 */
function loftProfiles(rings, opts = {}) {
  if (!Array.isArray(rings) || rings.length < 2) {
    throw new Error('loftProfiles requires at least 2 rings.');
  }

  const ringCount = rings.length;
  const ringSegs = rings[0].length;
  if (ringSegs < 3) {
    throw new Error('loftProfiles requires each ring to have at least 3 vertices.');
  }
  for (let r = 1; r < ringCount; r++) {
    if (!Array.isArray(rings[r]) || rings[r].length !== ringSegs) {
      throw new Error('loftProfiles requires all rings to have identical vertex counts.');
    }
  }

  const closedLoop = !!opts.closedLoop;
  const capStart = closedLoop ? false : (opts.capStart !== undefined ? !!opts.capStart : true);
  const capEnd = closedLoop ? false : (opts.capEnd !== undefined ? !!opts.capEnd : true);
  const includeUV = !!opts.includeUV;
  const isClosed = closedLoop || (capStart && capEnd);

  const positions = [];
  const uvs = [];
  const rawIndices = [];

  // Duplicate seam column/ring only when emitting UVs so non-UV anime meshes
  // stay fully welded for crack-free smooth outline extrusion.
  const uCols = includeUV ? ringSegs + 1 : ringSegs;
  const vRows = closedLoop ? (includeUV ? ringCount + 1 : ringCount) : ringCount;
  const vDenom = closedLoop ? ringCount : (ringCount - 1);

  for (let r = 0; r < vRows; r++) {
    const srcRing = rings[r % ringCount];
    const v = r / vDenom;
    for (let j = 0; j < uCols; j++) {
      const p = srcRing[j % ringSegs];
      positions.push(p[0], p[1], p[2]);
      if (includeUV) {
        uvs.push(j / ringSegs, v);
      }
    }
  }

  // Side quads (2 triangles per quad)
  const ringPairs = closedLoop ? ringCount : (ringCount - 1);
  for (let r = 0; r < ringPairs; r++) {
    const r0 = r;
    const r1 = (includeUV && closedLoop) ? (r + 1) : ((r + 1) % ringCount);
    for (let j = 0; j < ringSegs; j++) {
      const j0 = j;
      const j1 = includeUV ? (j + 1) : ((j + 1) % ringSegs);
      const a = r0 * uCols + j0;
      const b = r0 * uCols + j1;
      const c = r1 * uCols + j0;
      const d = r1 * uCols + j1;
      rawIndices.push(a, c, b);
      rawIndices.push(b, c, d);
    }
  }

  // Optional centroid fan cap at start ring
  if (capStart) {
    let cx = 0, cy = 0, cz = 0;
    const startRing = rings[0];
    for (let j = 0; j < ringSegs; j++) {
      cx += startRing[j][0];
      cy += startRing[j][1];
      cz += startRing[j][2];
    }
    const centerIdx = positions.length / 3;
    positions.push(cx / ringSegs, cy / ringSegs, cz / ringSegs);
    if (includeUV) {
      uvs.push(0.5, 0.5);
    }
    for (let j = 0; j < ringSegs; j++) {
      const a = j;
      const b = (j + 1) % ringSegs;
      rawIndices.push(centerIdx, a, b);
    }
  }

  // Optional centroid fan cap at end ring
  if (capEnd) {
    let cx = 0, cy = 0, cz = 0;
    const endRing = rings[ringCount - 1];
    for (let j = 0; j < ringSegs; j++) {
      cx += endRing[j][0];
      cy += endRing[j][1];
      cz += endRing[j][2];
    }
    const baseOffset = (ringCount - 1) * uCols;
    const centerIdx = positions.length / 3;
    positions.push(cx / ringSegs, cy / ringSegs, cz / ringSegs);
    if (includeUV) {
      uvs.push(0.5, 0.5);
    }
    for (let j = 0; j < ringSegs; j++) {
      const a = baseOffset + j;
      const b = baseOffset + ((j + 1) % ringSegs);
      rawIndices.push(centerIdx, b, a);
    }
  }

  // Validate / clean triangles & ensure consistent outward winding
  let cleanPositions = positions;
  let cleanIndices = pruneDegenerateTriangles(cleanPositions, rawIndices);
  if (cleanIndices && !Array.isArray(cleanIndices) && !(cleanIndices instanceof Uint16Array) && !(cleanIndices instanceof Uint32Array) && cleanIndices.indices) {
    cleanPositions = cleanIndices.positions || cleanPositions;
    cleanIndices = cleanIndices.indices;
  }

  const woundIndices = ensureOutwardWinding(cleanPositions, cleanIndices, { closed: isClosed });
  let finalPositions = cleanPositions;
  let finalIndices = woundIndices;
  if (woundIndices && !Array.isArray(woundIndices) && !(woundIndices instanceof Uint16Array) && !(woundIndices instanceof Uint32Array) && woundIndices.indices) {
    finalPositions = woundIndices.positions || finalPositions;
    finalIndices = woundIndices.indices;
  }

  // Compute smooth or crease normals (returns ready-to-use interleaved Mesh)
  const mesh = (typeof opts.creaseDeg === 'number')
    ? computeCreaseNormals(finalPositions, finalIndices, opts.creaseDeg, includeUV ? uvs : null)
    : computeSmoothNormals(finalPositions, finalIndices, includeUV ? uvs : null);

  if (typeof validateMesh === 'function') {
    validateMesh(mesh, { closed: isClosed, label: opts.label || 'loftProfiles' });
  }

  return mesh;
}

/**
 * Sweeps a 2D cross-section profile function along a 3D curve using Bishop frames.
 *
 * @param {Array<Array<number>>} points - 3D path points.
 * @param {Function} profileFn - (t, index, count) => Array<[lx, lz]> 2D ring points.
 * @param {Object} [opts] - Passed through to loftProfiles and computeBishopFrames.
 * @returns {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}}
 */
function sweepAlongCurve(points, profileFn, opts = {}) {
  const closedLoop = !!opts.closedLoop;
  const frames = computeBishopFrames(points, {
    closed: closedLoop,
    eps: opts.eps,
    up: opts.up,
    matchSeam: opts.matchSeam
  });

  const rings = new Array(frames.length);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const profile2D = profileFn(f.t, i, frames.length);
    const ring3D = new Array(profile2D.length);
    for (let j = 0; j < profile2D.length; j++) {
      const lx = profile2D[j][0];
      const lz = profile2D[j][1];
      ring3D[j] = [
        f.pos[0] + f.N[0] * lx + f.B[0] * lz,
        f.pos[1] + f.N[1] * lx + f.B[1] * lz,
        f.pos[2] + f.N[2] * lx + f.B[2] * lz
      ];
    }
    rings[i] = ring3D;
  }

  return loftProfiles(rings, opts);
}

/**
 * Creates a watertight micro-chamfered hexagonal/polygonal prism (stud, rivet, hub, nut)
 * centered at the origin along the Y axis (or Z axis if opts.axis === 'z').
 *
 * @param {number} radius - Outer polygon radius.
 * @param {number} height - Total prism height.
 * @param {number} [bevel=0.002] - Edge chamfer size.
 * @param {Object} [opts]
 * @param {number} [opts.sides=6] - Number of polygon sides.
 * @param {string} [opts.axis='y'] - 'y' or 'z' extrusion axis.
 * @param {number|null} [opts.creaseDeg=null] - Optional crease angle in degrees.
 * @param {boolean} [opts.includeUV=false] - Include parametric UVs.
 * @returns {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}}
 */
function createChamferedHexPrism(radius, height, bevel = 0.002, opts = {}) {
  const sides = opts.sides !== undefined ? opts.sides : 6;
  const alongZ = opts.axis === 'z';
  const halfH = height * 0.5;
  const b = Math.max(0, Math.min(bevel, radius * 0.45, halfH * 0.9));

  const ringBevel = b > 0 ? Math.min(b * 0.35, radius * 0.15) : 0;
  const innerRadius = Math.max(1e-5, radius - b);

  const outer2D = buildChamferedPolygonRing(sides, radius, ringBevel);
  const inner2D = b > 0 ? buildChamferedPolygonRing(sides, innerRadius, ringBevel) : outer2D;

  const toRing3D = (ring2D, coord) => {
    const out = new Array(ring2D.length);
    for (let i = 0; i < ring2D.length; i++) {
      const lx = ring2D[i][0];
      const lz = ring2D[i][1];
      out[i] = alongZ ? [lx, lz, coord] : [lx, coord, lz];
    }
    return out;
  };

  const rings = b > 0
    ? [
        toRing3D(inner2D, -halfH),
        toRing3D(outer2D, -halfH + b),
        toRing3D(outer2D, halfH - b),
        toRing3D(inner2D, halfH)
      ]
    : [
        toRing3D(outer2D, -halfH),
        toRing3D(outer2D, halfH)
      ];

  return loftProfiles(rings, {
    capStart: true,
    capEnd: true,
    closedLoop: false,
    creaseDeg: opts.creaseDeg !== undefined ? opts.creaseDeg : null,
    includeUV: !!opts.includeUV,
    label: opts.label || 'createChamferedHexPrism'
  });
}

/**
 * Creates a watertight torus / lanyard ring in the XY plane (or XZ plane if opts.plane === 'xz')
 * using sweepAlongCurve with closedLoop: true.
 *
 * @param {number} majorR - Major radius (center of torus to center of tube).
 * @param {number} minorR - Minor radius (tube radius).
 * @param {number} [majorSegs=24] - Segments around the major circle.
 * @param {number} [minorSegs=12] - Segments around the tube cross-section.
 * @param {Object} [opts]
 * @param {string} [opts.plane='xy'] - 'xy' or 'xz'.
 * @param {number} [opts.superellipseN] - Optional superellipse exponent for stylized ring profile.
 * @param {number|null} [opts.creaseDeg=null] - Optional crease angle in degrees.
 * @param {boolean} [opts.includeUV=false] - Include parametric UVs.
 * @returns {{vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean}}
 */
function createTorusRing(majorR, minorR, majorSegs = 24, minorSegs = 12, opts = {}) {
  const inXZ = opts.plane === 'xz';
  const centerPoints = new Array(majorSegs);
  for (let i = 0; i < majorSegs; i++) {
    const a = (i / majorSegs) * Math.PI * 2.0;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    centerPoints[i] = inXZ
      ? [majorR * ca, 0, majorR * sa]
      : [majorR * ca, majorR * sa, 0];
  }

  let baseProfile;
  if (typeof opts.superellipseN === 'number' && typeof sampleSuperellipseRing === 'function') {
    baseProfile = sampleSuperellipseRing(minorR, minorR, opts.superellipseN, minorSegs);
  } else {
    baseProfile = new Array(minorSegs);
    for (let j = 0; j < minorSegs; j++) {
      const b = (j / minorSegs) * Math.PI * 2.0;
      baseProfile[j] = [minorR * Math.cos(b), minorR * Math.sin(b)];
    }
  }

  const sweepOpts = Object.assign({}, opts, {
    closedLoop: true,
    capStart: false,
    capEnd: false,
    up: inXZ ? [0, 1, 0] : [0, 0, 1],
    label: opts.label || 'createTorusRing'
  });

  return sweepAlongCurve(centerPoints, () => baseProfile, sweepOpts);
}


// ============================================================================
// ToramProcGeo — 04: Vertex Curvature, Cavity AO & Tangent Space (TBN)
// Pure ES6 module body (no import/export; wrapped inside IIFE during assembly)
// Vertex layouts:
//   default (hasUV: false): 24B interleaved Float32Array [px, py, pz, nx, ny, nz] (stride 6)
//   with UV (hasUV: true):  32B interleaved Float32Array [px, py, pz, nx, ny, nz, u, v] (stride 8)
// Indices: Uint16Array (padded to even length for WebGPU alignment); exact count in indexCount.
// ============================================================================

const _AC_WELD_SCALE = 1e4;
const _AC_EPS = 1e-8;
const _AC_UV_DET_EPS = 1e-12;

function _acClamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

function _acGetLayout(mesh) {
  const hasUV = Boolean(mesh && mesh.hasUV);
  const stride = hasUV ? 8 : 6;
  const vertices = (mesh && mesh.vertices) ? mesh.vertices : new Float32Array(0);
  const indices = (mesh && mesh.indices) ? mesh.indices : new Uint16Array(0);
  const vertCount = Math.floor(vertices.length / stride);
  const rawIndexCount = (mesh && typeof mesh.indexCount === 'number')
    ? mesh.indexCount
    : indices.length;
  const indexCount = Math.min(indices.length, Math.max(0, rawIndexCount));
  return { hasUV, stride, vertices, indices, vertCount, indexCount };
}

function _acWeldKey(x, y, z) {
  const qx = Math.round(x * _AC_WELD_SCALE) || 0;
  const qy = Math.round(y * _AC_WELD_SCALE) || 0;
  const qz = Math.round(z * _AC_WELD_SCALE) || 0;
  return `${qx},${qy},${qz}`;
}

function _acNormalize3(x, y, z, fx = 0, fy = 1, fz = 0) {
  const len = Math.hypot(x, y, z);
  if (len > _AC_EPS && Number.isFinite(len)) {
    const inv = 1 / len;
    return [x * inv, y * inv, z * inv];
  }
  return [fx, fy, fz];
}

/**
 * Builds position-welded vertex adjacency so split/creased edges share
 * geometric neighborhoods and averaged smooth normals.
 */
function _acBuildWeldedAdjacency(vertices, stride, indices, indexCount, vertCount) {
  const keyToWeld = new Map();
  const vertToWeld = new Int32Array(vertCount);
  const weldPos = [];
  const weldNormSum = [];
  const weldVertCount = [];

  for (let i = 0; i < vertCount; i++) {
    const o = i * stride;
    const px = Number.isFinite(vertices[o]) ? vertices[o] : 0;
    const py = Number.isFinite(vertices[o + 1]) ? vertices[o + 1] : 0;
    const pz = Number.isFinite(vertices[o + 2]) ? vertices[o + 2] : 0;
    const nx = Number.isFinite(vertices[o + 3]) ? vertices[o + 3] : 0;
    const ny = Number.isFinite(vertices[o + 4]) ? vertices[o + 4] : 0;
    const nz = Number.isFinite(vertices[o + 5]) ? vertices[o + 5] : 0;

    const key = _acWeldKey(px, py, pz);
    let w = keyToWeld.get(key);
    if (w === undefined) {
      w = weldVertCount.length;
      keyToWeld.set(key, w);
      weldPos.push(px, py, pz);
      weldNormSum.push(0, 0, 0);
      weldVertCount.push(0);
    } else {
      const c = weldVertCount[w];
      const inv = 1 / (c + 1);
      weldPos[w * 3] = (weldPos[w * 3] * c + px) * inv;
      weldPos[w * 3 + 1] = (weldPos[w * 3 + 1] * c + py) * inv;
      weldPos[w * 3 + 2] = (weldPos[w * 3 + 2] * c + pz) * inv;
    }

    vertToWeld[i] = w;
    weldNormSum[w * 3] += nx;
    weldNormSum[w * 3 + 1] += ny;
    weldNormSum[w * 3 + 2] += nz;
    weldVertCount[w] += 1;
  }

  const weldCount = weldVertCount.length;
  const weldNormals = new Float32Array(weldCount * 3);
  for (let w = 0; w < weldCount; w++) {
    const o = w * 3;
    const n = _acNormalize3(weldNormSum[o], weldNormSum[o + 1], weldNormSum[o + 2]);
    weldNormals[o] = n[0];
    weldNormals[o + 1] = n[1];
    weldNormals[o + 2] = n[2];
  }

  const neighbors = new Array(weldCount);
  for (let w = 0; w < weldCount; w++) {
    neighbors[w] = new Set();
  }

  const triCount = Math.floor(indexCount / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    if (i0 >= vertCount || i1 >= vertCount || i2 >= vertCount) continue;

    const w0 = vertToWeld[i0];
    const w1 = vertToWeld[i1];
    const w2 = vertToWeld[i2];

    if (w0 !== w1) {
      neighbors[w0].add(w1);
      neighbors[w1].add(w0);
    }
    if (w1 !== w2) {
      neighbors[w1].add(w2);
      neighbors[w2].add(w1);
    }
    if (w2 !== w0) {
      neighbors[w2].add(w0);
      neighbors[w0].add(w2);
    }
  }

  const neighborArrays = new Array(weldCount);
  for (let w = 0; w < weldCount; w++) {
    neighborArrays[w] = Array.from(neighbors[w]);
  }

  return {
    weldCount,
    vertToWeld,
    weldPositions: new Float32Array(weldPos),
    weldNormals,
    neighbors: neighborArrays
  };
}

function _acComputeCurvatureFromAdj(adj, vertCount) {
  const { weldCount, vertToWeld, weldPositions, weldNormals, neighbors } = adj;
  const weldCurv = new Float32Array(weldCount);

  for (let w = 0; w < weldCount; w++) {
    const nbrs = neighbors[w];
    if (nbrs.length === 0) {
      weldCurv[w] = 0;
      continue;
    }

    const wo = w * 3;
    const px = weldPositions[wo];
    const py = weldPositions[wo + 1];
    const pz = weldPositions[wo + 2];
    const nx = weldNormals[wo];
    const ny = weldNormals[wo + 1];
    const nz = weldNormals[wo + 2];

    let sumWeighted = 0;
    let sumWeights = 0;

    for (let k = 0; k < nbrs.length; k++) {
      const nw = nbrs[k];
      const no = nw * 3;
      const dx = weldPositions[no] - px;
      const dy = weldPositions[no + 1] - py;
      const dz = weldPositions[no + 2] - pz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= _AC_EPS || !Number.isFinite(dist)) continue;

      // Positive when neighbors sit behind the tangent plane (convex ridge/bevel crest);
      // negative when neighbors rise above the tangent plane (concave crevice/fuller floor).
      const signed = -(nx * dx + ny * dy + nz * dz) / dist;
      const weight = 1 / (dist + _AC_EPS);
      sumWeighted += signed * weight;
      sumWeights += weight;
    }

    const raw = sumWeights > _AC_EPS ? (sumWeighted / sumWeights) : 0;
    weldCurv[w] = _acClamp(raw, -1, 1);
  }

  const out = new Float32Array(vertCount);
  for (let i = 0; i < vertCount; i++) {
    const v = weldCurv[vertToWeld[i]];
    out[i] = Number.isFinite(v) ? v : 0;
  }
  return out;
}

/**
 * Computes a position-welded discrete mean-curvature proxy per vertex.
 * Positive = convex ridge/bevel crest; negative = concave crevice/fuller floor.
 * Supports both 24B (hasUV: false, stride 6) and 32B (hasUV: true, stride 8) meshes.
 * @param {{vertices: Float32Array, indices: Uint16Array, indexCount?: number, hasUV?: boolean}} mesh
 * @returns {Float32Array} Curvature values clamped to [-1, 1] (zero NaNs guaranteed).
 */
function computeVertexCurvature(mesh) {
  const { stride, vertices, indices, vertCount, indexCount } = _acGetLayout(mesh);
  if (vertCount === 0) return new Float32Array(0);
  const adj = _acBuildWeldedAdjacency(vertices, stride, indices, indexCount, vertCount);
  return _acComputeCurvatureFromAdj(adj, vertCount);
}

function _acComputeCavityAOFromAdj(adj, curvature, vertCount, opts = {}) {
  const strength = _acClamp(opts.strength ?? 0.65, 0, 1);
  const rawRadius = opts.radius ?? 0.08;
  const radius = (Number.isFinite(rawRadius) && rawRadius > _AC_EPS) ? rawRadius : 0.08;
  const invRadiusSq = 1 / (radius * radius);

  const { weldCount, vertToWeld, weldPositions, weldNormals, neighbors } = adj;
  const weldAO = new Float32Array(weldCount);

  // Representative curvature per welded position
  const weldCurv = new Float32Array(weldCount);
  for (let i = 0; i < vertCount; i++) {
    weldCurv[vertToWeld[i]] = curvature[i];
  }

  for (let w = 0; w < weldCount; w++) {
    const nbrs = neighbors[w];
    const wo = w * 3;
    const px = weldPositions[wo];
    const py = weldPositions[wo + 1];
    const pz = weldPositions[wo + 2];
    const nx = weldNormals[wo];
    const ny = weldNormals[wo + 1];
    const nz = weldNormals[wo + 2];

    // 1. Direct welded neighbor hemisphere occlusion
    let occSum = 0;
    let occWeight = 0;
    for (let k = 0; k < nbrs.length; k++) {
      const nw = nbrs[k];
      const no = nw * 3;
      const dx = weldPositions[no] - px;
      const dy = weldPositions[no + 1] - py;
      const dz = weldPositions[no + 2] - pz;
      const distSq = dx * dx + dy * dy + dz * dz;
      const dist = Math.sqrt(distSq);
      if (dist <= _AC_EPS || !Number.isFinite(dist)) continue;

      const ndot = (nx * dx + ny * dy + nz * dz) / dist;
      const falloff = 1 / (1 + distSq * invRadiusSq);
      if (ndot > 0) {
        occSum += ndot * falloff;
      }
      occWeight += falloff;
    }

    const neighborOcc = occWeight > _AC_EPS ? (occSum / occWeight) : 0;

    // 2. Curvature cavity darkening (concave valleys darken; convex ridges stay exposed)
    const c = weldCurv[w];
    const concavity = c < 0 ? -c : 0;
    const convexity = c > 0 ? c : 0;

    const combinedOcc = _acClamp(
      neighborOcc * 0.65 + concavity * 0.85 - convexity * 0.15,
      0,
      1
    );

    weldAO[w] = _acClamp(1 - combinedOcc * strength, 0, 1);
  }

  const out = new Float32Array(vertCount);
  for (let i = 0; i < vertCount; i++) {
    const v = weldAO[vertToWeld[i]];
    out[i] = Number.isFinite(v) ? v : 1;
  }
  return out;
}

/**
 * Computes fast baked geometric ambient occlusion in [0..1] from welded vertex
 * adjacency and curvature. 1.0 = fully exposed ridge; lower in concave crevices.
 * @param {{vertices: Float32Array, indices: Uint16Array, indexCount?: number, hasUV?: boolean}} mesh
 * @param {{strength?: number, radius?: number}} [opts={}]
 * @returns {Float32Array} Ambient occlusion values in [0, 1] (zero NaNs guaranteed).
 */
function computeVertexCavityAO(mesh, opts = {}) {
  const { stride, vertices, indices, vertCount, indexCount } = _acGetLayout(mesh);
  if (vertCount === 0) return new Float32Array(0);
  const adj = _acBuildWeldedAdjacency(vertices, stride, indices, indexCount, vertCount);
  const curvature = _acComputeCurvatureFromAdj(adj, vertCount);
  return _acComputeCavityAOFromAdj(adj, curvature, vertCount, opts);
}

/**
 * Computes vertex tangents using Lengyel's tangent-space algorithm from triangle
 * edges and UV deltas when hasUV is true, with guaranteed orthonormal fallback
 * tangents for non-UV meshes or degenerate UV triangles.
 * @param {{vertices: Float32Array, indices: Uint16Array, indexCount?: number, hasUV?: boolean}} mesh
 * @returns {Float32Array} Float32Array(vertCount * 4) storing [tx, ty, tz, tw] per vertex.
 */
function computeVertexTangents(mesh) {
  const { hasUV, stride, vertices, indices, vertCount, indexCount } = _acGetLayout(mesh);
  const out = new Float32Array(vertCount * 4);
  if (vertCount === 0) return out;

  const tan1 = hasUV ? new Float32Array(vertCount * 3) : null;
  const tan2 = hasUV ? new Float32Array(vertCount * 3) : null;

  if (hasUV) {
    const triCount = Math.floor(indexCount / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = indices[t * 3];
      const i1 = indices[t * 3 + 1];
      const i2 = indices[t * 3 + 2];
      if (i0 >= vertCount || i1 >= vertCount || i2 >= vertCount) continue;

      const o0 = i0 * stride;
      const o1 = i1 * stride;
      const o2 = i2 * stride;

      const x1 = vertices[o1] - vertices[o0];
      const y1 = vertices[o1 + 1] - vertices[o0 + 1];
      const z1 = vertices[o1 + 2] - vertices[o0 + 2];

      const x2 = vertices[o2] - vertices[o0];
      const y2 = vertices[o2 + 1] - vertices[o0 + 1];
      const z2 = vertices[o2 + 2] - vertices[o0 + 2];

      const s1 = vertices[o1 + 6] - vertices[o0 + 6];
      const t1 = vertices[o1 + 7] - vertices[o0 + 7];
      const s2 = vertices[o2 + 6] - vertices[o0 + 6];
      const t2 = vertices[o2 + 7] - vertices[o0 + 7];

      const det = s1 * t2 - s2 * t1;
      if (!Number.isFinite(det) || Math.abs(det) < _AC_UV_DET_EPS) continue;

      const r = 1 / det;
      const sx = (t2 * x1 - t1 * x2) * r;
      const sy = (t2 * y1 - t1 * y2) * r;
      const sz = (t2 * z1 - t1 * z2) * r;

      const bx = (s1 * x2 - s2 * x1) * r;
      const by = (s1 * y2 - s2 * y1) * r;
      const bz = (s1 * z2 - s2 * z1) * r;

      if (
        !Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sz) ||
        !Number.isFinite(bx) || !Number.isFinite(by) || !Number.isFinite(bz)
      ) {
        continue;
      }

      const v0 = i0 * 3, v1 = i1 * 3, v2 = i2 * 3;
      tan1[v0] += sx; tan1[v0 + 1] += sy; tan1[v0 + 2] += sz;
      tan1[v1] += sx; tan1[v1 + 1] += sy; tan1[v1 + 2] += sz;
      tan1[v2] += sx; tan1[v2 + 1] += sy; tan1[v2 + 2] += sz;

      tan2[v0] += bx; tan2[v0 + 1] += by; tan2[v0 + 2] += bz;
      tan2[v1] += bx; tan2[v1 + 1] += by; tan2[v1 + 2] += bz;
      tan2[v2] += bx; tan2[v2 + 1] += by; tan2[v2 + 2] += bz;
    }
  }

  for (let i = 0; i < vertCount; i++) {
    const o = i * stride;
    const n = _acNormalize3(vertices[o + 3], vertices[o + 4], vertices[o + 5]);
    const nx = n[0], ny = n[1], nz = n[2];

    let tx = 0, ty = 0, tz = 0, tw = 1;
    let usedUV = false;

    if (hasUV) {
      const v3 = i * 3;
      const t1x = tan1[v3];
      const t1y = tan1[v3 + 1];
      const t1z = tan1[v3 + 2];

      // Gram-Schmidt orthogonalize T against N
      const nDotT = nx * t1x + ny * t1y + nz * t1z;
      const ox = t1x - nx * nDotT;
      const oy = t1y - ny * nDotT;
      const oz = t1z - nz * nDotT;
      const oLen = Math.hypot(ox, oy, oz);

      if (oLen > _AC_EPS && Number.isFinite(oLen)) {
        const inv = 1 / oLen;
        tx = ox * inv;
        ty = oy * inv;
        tz = oz * inv;

        // Handedness: w = sign(dot(cross(N, T), B))
        const cx = ny * tz - nz * ty;
        const cy = nz * tx - nx * tz;
        const cz = nx * ty - ny * tx;
        const hand = cx * tan2[v3] + cy * tan2[v3 + 1] + cz * tan2[v3 + 2];
        tw = hand < 0 ? -1 : 1;
        usedUV = true;
      }
    }

    if (!usedUV) {
      // Orthonormal fallback tangent perpendicular to N
      const ux = Math.abs(ny) > 0.99 ? 1 : 0;
      const uy = Math.abs(ny) > 0.99 ? 0 : 1;
      const uz = 0;

      // cross(up, N)
      const fx = uy * nz - uz * ny;
      const fy = uz * nx - ux * nz;
      const fz = ux * ny - uy * nx;
      const fb = _acNormalize3(fx, fy, fz, 1, 0, 0);
      tx = fb[0];
      ty = fb[1];
      tz = fb[2];
      tw = 1;
    }

    const outO = i * 4;
    out[outO] = tx;
    out[outO + 1] = ty;
    out[outO + 2] = tz;
    out[outO + 3] = tw;
  }

  return out;
}

/**
 * Computes and returns all baked vertex attributes for a mesh.
 * @param {{vertices: Float32Array, indices: Uint16Array, indexCount?: number, hasUV?: boolean}} mesh
 * @param {{strength?: number, radius?: number}} [opts={}]
 * @returns {{mesh: object, ao: Float32Array, curvature: Float32Array, tangents: Float32Array}}
 */
function bakeMeshAttributes(mesh, opts = {}) {
  const { stride, vertices, indices, vertCount, indexCount } = _acGetLayout(mesh);
  if (vertCount === 0) {
    return {
      mesh,
      ao: new Float32Array(0),
      curvature: new Float32Array(0),
      tangents: new Float32Array(0)
    };
  }
  const adj = _acBuildWeldedAdjacency(vertices, stride, indices, indexCount, vertCount);
  const curvature = _acComputeCurvatureFromAdj(adj, vertCount);
  const ao = _acComputeCavityAOFromAdj(adj, curvature, vertCount, opts);
  const tangents = computeVertexTangents(mesh);
  return { mesh, ao, curvature, tangents };
}


// ============================================================================
// ToramProcGeo — 05: OBJ Mesh Parser & Procedural Weapon Normal Map Baking
// Pure ES6 module body (no import/export; wrapped inside IIFE during assembly)
// Vertex layouts:
//   default (hasUV: false): 24B interleaved Float32Array [px, py, pz, nx, ny, nz] (stride 6)
//   with UV (hasUV: true):  32B interleaved Float32Array [px, py, pz, nx, ny, nz, u, v] (stride 8)
// Indices: Uint16Array padded to even length for WebGPU 4-byte alignment; exact length in indexCount.
// ============================================================================

const _TP_MAX_U16_VERTS = 65535;
const _TP_NORM_EPS = 1e-12;
const _TP_TWO_PI = Math.PI * 2;

function _tp_finiteOrZero(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function _tp_clamp01(val) {
  if (!Number.isFinite(val)) return 0;
  return val < 0 ? 0 : (val > 1 ? 1 : val);
}

function _tp_resolveObjIndex(raw, count) {
  if (!raw || raw.length === 0) return -1;
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed === 0) return -1;
  const idx = parsed > 0 ? parsed - 1 : count + parsed;
  return (idx >= 0 && idx < count) ? idx : -1;
}

function _tp_hash2i(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function _tp_tileNoise(u, v, periodX, periodY, seed) {
  const px = Math.max(1, periodX | 0);
  const py = Math.max(1, periodY | 0);
  const wu = u - Math.floor(u);
  const wv = v - Math.floor(v);
  const x = wu * px;
  const y = wv * py;

  const x0 = Math.floor(x) % px;
  const y0 = Math.floor(y) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;

  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = _tp_hash2i(x0, y0, seed);
  const n10 = _tp_hash2i(x1, y0, seed);
  const n01 = _tp_hash2i(x0, y1, seed);
  const n11 = _tp_hash2i(x1, y1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function _tp_tileWorleyDimples(u, v, cells, seed, jitter) {
  const n = Math.max(1, cells | 0);
  const wu = u - Math.floor(u);
  const wv = v - Math.floor(v);
  const x = wu * n;
  const y = wv * n;
  const gx = Math.floor(x);
  const gy = Math.floor(y);

  let minDistSq = 1e9;
  let secondDistSq = 1e9;

  for (let oy = -1; oy <= 1; oy++) {
    const cy = ((gy + oy) % n + n) % n;
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ((gx + ox) % n + n) % n;
      const px = gx + ox + 0.5 + (_tp_hash2i(cx, cy, seed) - 0.5) * jitter;
      const py = gy + oy + 0.5 + (_tp_hash2i(cx, cy, seed + 7919) - 0.5) * jitter;
      const dx = x - px;
      const dy = y - py;
      const d2 = dx * dx + dy * dy;
      if (d2 < minDistSq) {
        secondDistSq = minDistSq;
        minDistSq = d2;
      } else if (d2 < secondDistSq) {
        secondDistSq = d2;
      }
    }
  }

  const d1 = Math.sqrt(minDistSq);
  const d2 = Math.sqrt(secondDistSq);
  // Concave bowl inside each cell with subtle raised ridge near cell boundaries
  const bowl = Math.min(1, d1 * d1 * 1.85);
  const ridge = Math.max(0, 1 - (d2 - d1) * 4.5);
  return _tp_clamp01(bowl * 0.85 + ridge * 0.15);
}

/**
 * Lightweight zero-dependency Wavefront .obj parser.
 * Supports v, vt, vn, and f lines (triangles, quads, and convex n-gons via fan triangulation),
 * v / v/vt / v//vn / v/vt/vn index formats, and negative relative indices.
 *
 * @param {string} objText - Raw Wavefront .obj file contents.
 * @param {object} [opts={}] - Parser options.
 * @param {number} [opts.scale=1.0] - Uniform position scale multiplier.
 * @param {boolean} [opts.includeUV=false] - Force 32B stride-8 UV vertex layout even without vt.
 * @returns {{ vertices: Float32Array, indices: Uint16Array, indexCount: number, hasUV: boolean, vertexCount: number, triCount: number }}
 */
function parseObjMesh(objText, opts = {}) {
  const options = opts && typeof opts === 'object' ? opts : {};
  const includeUVOpt = Boolean(options.includeUV);
  const rawScale = options.scale || 1.0;
  const scale = Number.isFinite(rawScale) ? rawScale : 1.0;

  if (!objText || typeof objText !== 'string') {
    return {
      vertices: new Float32Array(0),
      indices: new Uint16Array(0),
      indexCount: 0,
      hasUV: includeUVOpt,
      vertexCount: 0,
      triCount: 0,
    };
  }

  const positions = []; // flat [x, y, z, ...]
  const texcoords = []; // flat [u, v, ...]
  const normals = [];   // flat [nx, ny, nz, ...]

  const vertMap = new Map();
  const uniqueV = [];
  const uniqueVT = [];
  const uniqueVN = [];
  const rawIndices = [];

  let hasAnyFaceVN = false;
  let hasAnyFaceVT = false;

  const lines = objText.split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    let line = lines[li];
    const hashIdx = line.indexOf('#');
    if (hashIdx !== -1) line = line.slice(0, hashIdx);
    line = line.trim();
    if (line.length === 0) continue;

    const parts = line.split(/\s+/);
    const tag = parts[0];

    if (tag === 'v') {
      if (parts.length < 4) continue;
      positions.push(
        _tp_finiteOrZero(parts[1]) * scale,
        _tp_finiteOrZero(parts[2]) * scale,
        _tp_finiteOrZero(parts[3]) * scale
      );
    } else if (tag === 'vt') {
      if (parts.length < 2) continue;
      texcoords.push(
        _tp_finiteOrZero(parts[1]),
        parts.length >= 3 ? _tp_finiteOrZero(parts[2]) : 0
      );
    } else if (tag === 'vn') {
      if (parts.length < 4) continue;
      normals.push(
        _tp_finiteOrZero(parts[1]),
        _tp_finiteOrZero(parts[2]),
        _tp_finiteOrZero(parts[3])
      );
    } else if (tag === 'f') {
      if (parts.length < 4) continue;
      const vCount = positions.length / 3;
      const vtCount = texcoords.length / 2;
      const vnCount = normals.length / 3;

      const faceVerts = [];
      for (let pi = 1; pi < parts.length; pi++) {
        const segs = parts[pi].split('/');
        const vi = _tp_resolveObjIndex(segs[0], vCount);
        if (vi < 0) continue;
        const vti = segs.length > 1 ? _tp_resolveObjIndex(segs[1], vtCount) : -1;
        const vni = segs.length > 2 ? _tp_resolveObjIndex(segs[2], vnCount) : -1;

        if (vti >= 0) hasAnyFaceVT = true;
        if (vni >= 0) hasAnyFaceVN = true;

        const key = `${vi}|${vti}|${vni}`;
        let outIdx = vertMap.get(key);
        if (outIdx === undefined) {
          outIdx = uniqueV.length;
          if (outIdx >= _TP_MAX_U16_VERTS) {
            throw new RangeError(
              `parseObjMesh: vertex count exceeds Uint16 limit (${_TP_MAX_U16_VERTS})`
            );
          }
          vertMap.set(key, outIdx);
          uniqueV.push(vi);
          uniqueVT.push(vti);
          uniqueVN.push(vni);
        }
        faceVerts.push(outIdx);
      }

      // Fan triangulation for triangles, quads, and convex n-gons
      const fc = faceVerts.length;
      if (fc >= 3) {
        const i0 = faceVerts[0];
        for (let k = 1; k < fc - 1; k++) {
          const i1 = faceVerts[k];
          const i2 = faceVerts[k + 1];
          if (i0 === i1 || i1 === i2 || i0 === i2) continue;
          rawIndices.push(i0, i1, i2);
        }
      }
    }
  }

  const vertexCount = uniqueV.length;
  const indexCount = rawIndices.length;
  const hasUV = Boolean(texcoords.length > 0 || hasAnyFaceVT || includeUVOpt);
  const stride = hasUV ? 8 : 6;
  const vertices = new Float32Array(vertexCount * stride);

  // Fill positions, explicit normals (if present), and UVs
  for (let i = 0; i < vertexCount; i++) {
    const o = i * stride;
    const vi = uniqueV[i] * 3;
    vertices[o]     = positions[vi];
    vertices[o + 1] = positions[vi + 1];
    vertices[o + 2] = positions[vi + 2];

    const vni = uniqueVN[i];
    if (vni >= 0) {
      const no = vni * 3;
      let nx = normals[no];
      let ny = normals[no + 1];
      let nz = normals[no + 2];
      const len = Math.hypot(nx, ny, nz);
      if (Number.isFinite(len) && len > _TP_NORM_EPS) {
        nx /= len; ny /= len; nz /= len;
      } else {
        nx = 0; ny = 1; nz = 0;
      }
      vertices[o + 3] = nx;
      vertices[o + 4] = ny;
      vertices[o + 5] = nz;
    }

    if (hasUV) {
      const vti = uniqueVT[i];
      if (vti >= 0) {
        const to = vti * 2;
        vertices[o + 6] = texcoords[to];
        vertices[o + 7] = texcoords[to + 1];
      } else {
        vertices[o + 6] = 0;
        vertices[o + 7] = 0;
      }
    }
  }

  // Compute smooth area-weighted normals automatically when vn is missing
  const needsAutoNormals = !hasAnyFaceVN || uniqueVN.some((n) => n < 0);
  if (needsAutoNormals && indexCount >= 3) {
    const accum = new Float32Array(vertexCount * 3);
    const tris = Math.floor(indexCount / 3);
    for (let t = 0; t < tris; t++) {
      const i0 = rawIndices[t * 3];
      const i1 = rawIndices[t * 3 + 1];
      const i2 = rawIndices[t * 3 + 2];
      const o0 = i0 * stride;
      const o1 = i1 * stride;
      const o2 = i2 * stride;

      const e1x = vertices[o1]     - vertices[o0];
      const e1y = vertices[o1 + 1] - vertices[o0 + 1];
      const e1z = vertices[o1 + 2] - vertices[o0 + 2];
      const e2x = vertices[o2]     - vertices[o0];
      const e2y = vertices[o2 + 1] - vertices[o0 + 1];
      const e2z = vertices[o2 + 2] - vertices[o0 + 2];

      // Raw cross product magnitude equals 2 * triangle area
      const cx = e1y * e2z - e1z * e2y;
      const cy = e1z * e2x - e1x * e2z;
      const cz = e1x * e2y - e1y * e2x;

      if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(cz)) {
        const a0 = i0 * 3, a1 = i1 * 3, a2 = i2 * 3;
        accum[a0]     += cx; accum[a0 + 1] += cy; accum[a0 + 2] += cz;
        accum[a1]     += cx; accum[a1 + 1] += cy; accum[a1 + 2] += cz;
        accum[a2]     += cx; accum[a2 + 1] += cy; accum[a2 + 2] += cz;
      }
    }

    for (let i = 0; i < vertexCount; i++) {
      if (uniqueVN[i] >= 0) continue;
      const o = i * stride;
      const a = i * 3;
      const nx = accum[a];
      const ny = accum[a + 1];
      const nz = accum[a + 2];
      const len = Math.hypot(nx, ny, nz);
      if (Number.isFinite(len) && len > _TP_NORM_EPS) {
        vertices[o + 3] = nx / len;
        vertices[o + 4] = ny / len;
        vertices[o + 5] = nz / len;
      } else {
        vertices[o + 3] = 0;
        vertices[o + 4] = 1;
        vertices[o + 5] = 0;
      }
    }
  } else if (needsAutoNormals) {
    // Vertices exist without any triangles to derive normals from
    for (let i = 0; i < vertexCount; i++) {
      if (uniqueVN[i] >= 0) continue;
      const o = i * stride;
      vertices[o + 3] = 0;
      vertices[o + 4] = 1;
      vertices[o + 5] = 0;
    }
  }

  // Final NaN guard on packed vertex buffer
  for (let i = 0; i < vertices.length; i++) {
    if (!Number.isFinite(vertices[i])) vertices[i] = 0;
  }

  // Pad Uint16Array indices to even length for WebGPU 4-byte alignment
  const paddedLen = (indexCount & 1) ? indexCount + 1 : indexCount;
  const indices = new Uint16Array(paddedLen);
  for (let i = 0; i < indexCount; i++) indices[i] = rawIndices[i];

  return {
    vertices,
    indices,
    indexCount,
    hasUV,
    vertexCount,
    triCount: Math.floor(indexCount / 3),
  };
}

/**
 * Bake a seamless, tileable tangent-space RGBA normal map from a heightfield function
 * using a wrapping 3x3 Sobel filter.
 *
 * @param {number} width - Output texture width in pixels.
 * @param {number} height - Output texture height in pixels.
 * @param {(u: number, v: number) => number} heightFn - Periodic height callback for u, v in [0..1).
 * @param {number} [strength=2.0] - Normal slope intensity multiplier.
 * @returns {Uint8ClampedArray} RGBA pixel buffer of length width * height * 4.
 */
function bakeProceduralNormalMap(width, height, heightFn, strength = 2.0) {
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  const s = Number.isFinite(strength) ? strength : 2.0;

  // Pre-sample heightfield once across the grid
  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const val = heightFn(u, v);
      heights[row + x] = Number.isFinite(val) ? val : 0;
    }
  }

  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    const rowM = ym * w;
    const rowC = y * w;
    const rowP = yp * w;

    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;

      const tl = heights[rowM + xm];
      const tc = heights[rowM + x];
      const tr = heights[rowM + xp];
      const ml = heights[rowC + xm];
      const mr = heights[rowC + xp];
      const bl = heights[rowP + xm];
      const bc = heights[rowP + x];
      const br = heights[rowP + xp];

      const dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

      let nx = -dx * s;
      let ny = -dy * s;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      if (Number.isFinite(len) && len > _TP_NORM_EPS) {
        nx /= len;
        ny /= len;
        nz /= len;
      } else {
        nx = 0;
        ny = 0;
        nz = 1;
      }

      const o = (rowC + x) * 4;
      out[o]     = Math.round((nx * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }

  return out;
}

/**
 * Generate a suite of deterministic, strictly tileable procedural weapon normal maps.
 *
 * @param {number} [size=256] - Square texture resolution in pixels.
 * @returns {{
 *   damascus: { width: number, height: number, data: Uint8ClampedArray },
 *   whetstone: { width: number, height: number, data: Uint8ClampedArray },
 *   hammered: { width: number, height: number, data: Uint8ClampedArray }
 * }}
 */
function generateWeaponNormalMaps(size = 256) {
  const s = Math.max(8, size | 0);

  // Damascus: folded watered-steel layers using integer-harmonic domain warping
  const damascusHeight = (u, v) => {
    const warp =
      0.24 * Math.sin(_TP_TWO_PI * (2 * u + v)) +
      0.16 * Math.cos(_TP_TWO_PI * (3 * u - 2 * v)) +
      0.11 * (_tp_tileNoise(u, v, 4, 4, 101) - 0.5);
    const bandA = Math.sin(_TP_TWO_PI * (9 * v + 3 * u + warp));
    const bandB = Math.sin(_TP_TWO_PI * (18 * v + 6 * u + 1.2 * warp));
    const grain = _tp_tileNoise(u, v, 16, 16, 137) - 0.5;
    return _tp_clamp01(0.5 + 0.30 * bandA + 0.14 * bandB + 0.08 * grain);
  };

  // Whetstone: fine directional honing micro-striations (anisotropic along u)
  const whetstoneHeight = (u, v) => {
    const streakCoarse = _tp_tileNoise(u, v, 2, 32, 211);
    const streakFine = _tp_tileNoise(u, v, 4, 96, 307);
    const groove = 0.5 + 0.5 * Math.sin(_TP_TWO_PI * (28 * v) + 0.65 * Math.sin(_TP_TWO_PI * (2 * u)));
    const grit = _tp_tileNoise(u, v, 32, 32, 409);
    return _tp_clamp01(0.38 * streakCoarse + 0.34 * streakFine + 0.20 * groove + 0.08 * grit);
  };

  // Hammered (tsuchime): overlapping forged dimple marks using wrapped Worley cells
  const hammeredHeight = (u, v) => {
    const primary = _tp_tileWorleyDimples(u, v, 6, 503, 0.72);
    const secondary = _tp_tileWorleyDimples(u, v, 10, 617, 0.65);
    const micro = _tp_tileNoise(u, v, 20, 20, 727) - 0.5;
    return _tp_clamp01(primary * 0.78 + secondary * 0.18 + 0.04 * (micro + 0.5));
  };

  return {
    damascus: {
      width: s,
      height: s,
      data: bakeProceduralNormalMap(s, s, damascusHeight, 1.6),
    },
    whetstone: {
      width: s,
      height: s,
      data: bakeProceduralNormalMap(s, s, whetstoneHeight, 1.25),
    },
    hammered: {
      width: s,
      height: s,
      data: bakeProceduralNormalMap(s, s, hammeredHeight, 2.6),
    },
  };
}


  // ---- Ergonomic Polymorphic Overloads (accepts both raw (positions, indices) and Mesh objects) ----
  function _extractMeshPos(mesh) {
    const stride = mesh.hasUV ? 8 : 6;
    const vCount = (mesh.vertices.length / stride) | 0;
    const pos = new Float32Array(vCount * 3);
    const uvs = mesh.hasUV ? new Float32Array(vCount * 2) : null;
    for (let i = 0; i < vCount; i++) {
      const b = i * stride;
      pos[i * 3] = mesh.vertices[b];
      pos[i * 3 + 1] = mesh.vertices[b + 1];
      pos[i * 3 + 2] = mesh.vertices[b + 2];
      if (uvs) {
        uvs[i * 2] = mesh.vertices[b + 6];
        uvs[i * 2 + 1] = mesh.vertices[b + 7];
      }
    }
    const idxLen = mesh.indexCount !== undefined ? mesh.indexCount : mesh.indices.length;
    const indices = mesh.indices.subarray ? mesh.indices.subarray(0, idxLen) : mesh.indices.slice(0, idxLen);
    return { pos, indices, uvs };
  }

  function _isMeshClosed(mesh) {
    const stride = mesh.hasUV ? 8 : 6;
    const v = mesh.vertices;
    const idx = mesh.indices;
    const idxLen = mesh.indexCount !== undefined ? mesh.indexCount : idx.length;
    if (idxLen < 12) return false;
    // Quantize vertex positions so welded/split corners share topological edge keys
    const keyOf = (vi) => {
      const b = vi * stride;
      return Math.round(v[b] * 1e4) + "," + Math.round(v[b + 1] * 1e4) + "," + Math.round(v[b + 2] * 1e4);
    };
    const edgeCounts = new Map();
    for (let i = 0; i + 2 < idxLen; i += 3) {
      const k0 = keyOf(idx[i]), k1 = keyOf(idx[i + 1]), k2 = keyOf(idx[i + 2]);
      const pairs = [[k0, k1], [k1, k2], [k2, k0]];
      for (let p = 0; p < 3; p++) {
        const a = pairs[p][0], b = pairs[p][1];
        if (a === b) continue;
        const ek = a < b ? a + "|" + b : b + "|" + a;
        edgeCounts.set(ek, (edgeCounts.get(ek) || 0) + 1);
      }
    }
    if (edgeCounts.size === 0) return false;
    for (const c of edgeCounts.values()) {
      if (c < 2) return false;
    }
    return true;
  }

  function apiComputeSignedVolume(a, b) {
    if (b === undefined && a && a.vertices && a.indices) {
      const ex = _extractMeshPos(a);
      return computeSignedVolume(ex.pos, ex.indices);
    }
    return computeSignedVolume(a, b);
  }

  function apiPruneDegenerateTriangles(a, b, c) {
    if (a && a.vertices && a.indices && (b === undefined || typeof b === "number")) {
      const ex = _extractMeshPos(a);
      const pruned = pruneDegenerateTriangles(ex.pos, ex.indices, b);
      const idx = pruned instanceof Uint16Array ? pruned : (pruned.indices || pruned);
      const outIdx = idx instanceof Uint16Array ? idx : new Uint16Array(idx);
      return { vertices: a.vertices, indices: outIdx, indexCount: outIdx.length, hasUV: Boolean(a.hasUV) };
    }
    return pruneDegenerateTriangles(a, b, c);
  }

  function apiEnsureOutwardWinding(a, b, c) {
    if (a && a.vertices && a.indices && (b === undefined || typeof b === "object")) {
      const ex = _extractMeshPos(a);
      const fixedIdx = ensureOutwardWinding(ex.pos, ex.indices, b || {});
      const idx = fixedIdx instanceof Uint16Array ? fixedIdx : (fixedIdx.indices || fixedIdx);
      return computeSmoothNormals(ex.pos, idx, ex.uvs);
    }
    return ensureOutwardWinding(a, b, c);
  }

  function apiComputeSmoothNormals(a, b, c) {
    if (a && a.vertices && a.indices && b === undefined) {
      const ex = _extractMeshPos(a);
      return computeSmoothNormals(ex.pos, ex.indices, ex.uvs);
    }
    return computeSmoothNormals(a, b, c);
  }

  function apiComputeCreaseNormals(a, b, c, d) {
    if (a && a.vertices && a.indices && (b === undefined || typeof b === "number")) {
      const ex = _extractMeshPos(a);
      return computeCreaseNormals(ex.pos, ex.indices, b === undefined ? 35 : b, ex.uvs);
    }
    return computeCreaseNormals(a, b, c, d);
  }

  function apiValidateMesh(mesh) {
    const rep = validateMesh(mesh);
    rep.closed = _isMeshClosed(mesh);
    return rep;
  }

  function apiSampleAdaptiveCurve(evalFnOrPts, t0, t1, opts) {
    if (Array.isArray(evalFnOrPts)) {
      const deduped = dedupeCurvePoints(evalFnOrPts, 1e-6);
      if (deduped.length < 2) return deduped;
      const o = (t0 && typeof t0 === "object") ? t0 : {};
      // Build piecewise-linear Catmull/polyline evaluator
      const segs = deduped.length - 1;
      const evalPoly = (t) => {
        const u = Math.max(0, Math.min(1, t)) * segs;
        const i = Math.min(segs - 1, Math.floor(u));
        const f = u - i;
        const p0 = deduped[i], p1 = deduped[i + 1];
        return [
          p0[0] + (p1[0] - p0[0]) * f,
          p0[1] + (p1[1] - p0[1]) * f,
          p0[2] + (p1[2] - p0[2]) * f,
        ];
      };
      // For polylines, check turning angle at interior vertices and subdivide near sharp bends
      const out = [deduped[0]];
      const tol = o.tolerance !== undefined ? o.tolerance : 0.01;
      for (let i = 1; i < deduped.length - 1; i++) {
        const prev = deduped[i - 1], curr = deduped[i], next = deduped[i + 1];
        const ax = curr[0] - prev[0], ay = curr[1] - prev[1], az = curr[2] - prev[2];
        const bx = next[0] - curr[0], by = next[1] - curr[1], bz = next[2] - curr[2];
        const la = Math.hypot(ax, ay, az) || 1, lb = Math.hypot(bx, by, bz) || 1;
        const dot = (ax * bx + ay * by + az * bz) / (la * lb);
        if (dot < 0.995) {
          // Sharp bend: insert chamfer/curve subdivision samples around the bend
          const steps = Math.max(2, Math.min(8, Math.ceil((1 - dot) / Math.max(0.005, tol * 2))));
          for (let s = 1; s < steps; s++) {
            const f = s / steps;
            const q0x = prev[0] + (curr[0] - prev[0]) * (0.5 + 0.5 * f);
            const q0y = prev[1] + (curr[1] - prev[1]) * (0.5 + 0.5 * f);
            const q0z = prev[2] + (curr[2] - prev[2]) * (0.5 + 0.5 * f);
            const q1x = curr[0] + (next[0] - curr[0]) * (0.5 * f);
            const q1y = curr[1] + (next[1] - curr[1]) * (0.5 * f);
            const q1z = curr[2] + (next[2] - curr[2]) * (0.5 * f);
            out.push([
              q0x + (q1x - q0x) * f,
              q0y + (q1y - q0y) * f,
              q0z + (q1z - q0z) * f,
            ]);
          }
        }
      }
      out.push(deduped[deduped.length - 1]);
      return dedupeCurvePoints(out, 1e-6);
    }
    return sampleAdaptiveCurve(evalFnOrPts, t0, t1, opts);
  }

  function apiSweepAlongCurve(points, profileFnOrRing, opts) {
    const fn = Array.isArray(profileFnOrRing) ? (() => profileFnOrRing) : profileFnOrRing;
    return sweepAlongCurve(points, fn, opts);
  }

  function apiCreateChamferedHexPrism(radiusOrOpts, height, bevel, opts) {
    if (radiusOrOpts && typeof radiusOrOpts === "object") {
      const o = radiusOrOpts;
      const r = o.radius !== undefined ? o.radius : 0.01;
      const h = o.height !== undefined ? o.height : 0.01;
      const b = o.bevel !== undefined ? o.bevel : (o.chamfer !== undefined ? o.chamfer : 0.002);
      return createChamferedHexPrism(r, h, b, o);
    }
    return createChamferedHexPrism(radiusOrOpts, height, bevel, opts);
  }

  function apiCreateTorusRing(majorROrOpts, minorR, majorSegs, minorSegs, opts) {
    if (majorROrOpts && typeof majorROrOpts === "object") {
      const o = majorROrOpts;
      const maj = o.majorR !== undefined ? o.majorR : (o.majorRadius !== undefined ? o.majorRadius : 0.012);
      const min = o.minorR !== undefined ? o.minorR : (o.minorRadius !== undefined ? o.minorRadius : 0.003);
      const ms = o.majorSegs !== undefined ? o.majorSegs : 24;
      const ns = o.minorSegs !== undefined ? o.minorSegs : 12;
      return createTorusRing(maj, min, ms, ns, o);
    }
    return createTorusRing(majorROrOpts, minorR, majorSegs, minorSegs, opts);
  }

  window.ToramProcGeo = Object.freeze({
    pruneDegenerateTriangles: apiPruneDegenerateTriangles,
    computeSignedVolume: apiComputeSignedVolume,
    ensureOutwardWinding: apiEnsureOutwardWinding,
    computeSmoothNormals: apiComputeSmoothNormals,
    computeCreaseNormals: apiComputeCreaseNormals,
    mirrorX,
    mergeMeshes,
    validateMesh: apiValidateMesh,
    evalSuperellipse,
    sampleSuperellipseRing,
    evalSuperformula,
    sampleSuperformulaRing,
    buildChamferedPolygonRing,
    dedupeCurvePoints,
    sampleAdaptiveCurve: apiSampleAdaptiveCurve,
    computeBishopFrames,
    loftProfiles,
    sweepAlongCurve: apiSweepAlongCurve,
    createChamferedHexPrism: apiCreateChamferedHexPrism,
    createTorusRing: apiCreateTorusRing,
    // Phase 4: AO, Curvature, Tangents, OBJ Loader & Procedural Normal Maps
    computeVertexCurvature,
    computeVertexCavityAO,
    computeVertexTangents,
    bakeMeshAttributes,
    parseObjMesh,
    bakeProceduralNormalMap,
    generateWeaponNormalMaps,
  });
})();


