  // ================= engine/07_static_batcher_and_prewarm.js =================
  // ================= ENGINE: STATIC GEOMETRY BATCHER & ASYNC PIPELINE PREWARMER =================

  // Compute upper-3x3 determinant of a column-major 4x4 matrix
  function _batchMat3Det(m) {
    const a00 = m[0], a01 = m[4], a02 = m[8];
    const a10 = m[1], a11 = m[5], a12 = m[9];
    const a20 = m[2], a21 = m[6], a22 = m[10];
    return (
      a00 * (a11 * a22 - a12 * a21) -
      a01 * (a10 * a22 - a12 * a20) +
      a02 * (a10 * a21 - a11 * a20)
    );
  }

  // Compute 3x3 inverse-transpose normal matrix (9 floats, row-major 3x3) from column-major mat4
  function _batchNormalMat3(out9, m) {
    const a00 = m[0], a01 = m[4], a02 = m[8];
    const a10 = m[1], a11 = m[5], a12 = m[9];
    const a20 = m[2], a21 = m[6], a22 = m[10];

    const c00 = a11 * a22 - a12 * a21;
    const c01 = -(a10 * a22 - a12 * a20);
    const c02 = a10 * a21 - a11 * a20;

    const c10 = -(a01 * a22 - a02 * a21);
    const c11 = a00 * a22 - a02 * a20;
    const c12 = -(a00 * a21 - a01 * a20);

    const c20 = a01 * a12 - a02 * a11;
    const c21 = -(a00 * a12 - a02 * a10);
    const c22 = a00 * a11 - a01 * a10;

    const det = a00 * c00 + a01 * c01 + a02 * c02;
    if (Math.abs(det) < 1e-8) {
      out9[0] = 1; out9[1] = 0; out9[2] = 0;
      out9[3] = 0; out9[4] = 1; out9[5] = 0;
      out9[6] = 0; out9[7] = 0; out9[8] = 1;
      return out9;
    }
    const invDet = 1.0 / det;
    // Cofactor matrix divided by det IS the inverse-transpose!
    out9[0] = c00 * invDet; out9[1] = c01 * invDet; out9[2] = c02 * invDet;
    out9[3] = c10 * invDet; out9[4] = c11 * invDet; out9[5] = c12 * invDet;
    out9[6] = c20 * invDet; out9[7] = c21 * invDet; out9[8] = c22 * invDet;
    return out9;
  }

  function _batchComputeFlatNormals(positions, indices, vertCount) {
    const out = new Float32Array(vertCount * 3);
    const idxCount = indices ? indices.length : vertCount;
    for (let t = 0; t + 2 < idxCount; t += 3) {
      const i0 = indices ? indices[t]     : t;
      const i1 = indices ? indices[t + 1] : t + 1;
      const i2 = indices ? indices[t + 2] : t + 2;

      const ax = positions[i0 * 3], ay = positions[i0 * 3 + 1], az = positions[i0 * 3 + 2];
      const bx = positions[i1 * 3], by = positions[i1 * 3 + 1], bz = positions[i1 * 3 + 2];
      const cx = positions[i2 * 3], cy = positions[i2 * 3 + 1], cz = positions[i2 * 3 + 2];

      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;

      out[i0 * 3] += nx; out[i0 * 3 + 1] += ny; out[i0 * 3 + 2] += nz;
      out[i1 * 3] += nx; out[i1 * 3 + 1] += ny; out[i1 * 3 + 2] += nz;
      out[i2 * 3] += nx; out[i2 * 3 + 1] += ny; out[i2 * 3 + 2] += nz;
    }
    for (let i = 0; i < vertCount; i++) {
      const o = i * 3;
      const len = Math.hypot(out[o], out[o + 1], out[o + 2]);
      if (len > 1e-6) {
        const inv = 1.0 / len;
        out[o] *= inv; out[o + 1] *= inv; out[o + 2] *= inv;
      } else {
        out[o] = 0.0; out[o + 1] = 1.0; out[o + 2] = 0.0;
      }
    }
    return out;
  }

  function _batchMergeBucket(bucketParts, invRootMat) {
    let totalVerts = 0;
    let totalIndices = 0;
    let anyUvs = false;

    const prepared = [];
    const tmpMat = new Float32Array(16);
    const normMat3 = new Float32Array(9);

    for (let p = 0; p < bucketParts.length; p++) {
      const part = bucketParts[p];
      if (!part || !part.positions || part.positions.length < 3) continue;
      const vCount = Math.floor(part.positions.length / 3);
      const rawIndices = part.indices || null;
      const idxCount = rawIndices ? rawIndices.length : vCount;
      if (idxCount === 0) continue;

      if (part.uvs) anyUvs = true;

      let m = part.modelMat || null;
      if (invRootMat) {
        if (m) {
          mat4Mul(tmpMat, invRootMat, m);
          m = new Float32Array(tmpMat);
        } else {
          m = invRootMat;
        }
      }

      const flipWinding = m ? (_batchMat3Det(m) < 0.0) : false;
      prepared.push({ part, vCount, rawIndices, idxCount, mat: m, flipWinding });
      totalVerts += vCount;
      totalIndices += idxCount;
    }

    const useU32 = totalVerts > 65535;
    const paddedIdxLen = useU32 ? totalIndices : ((totalIndices + 1) & ~1);
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = anyUvs ? new Float32Array(totalVerts * 2) : null;
    const indices = useU32 ? new Uint32Array(paddedIdxLen) : new Uint16Array(paddedIdxLen);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    let vertOffset = 0;
    let idxOffset = 0;

    for (let p = 0; p < prepared.length; p++) {
      const item = prepared[p];
      const { part, vCount, rawIndices, idxCount, mat, flipWinding } = item;
      const srcPos = part.positions;
      const srcNorm = part.normals || _batchComputeFlatNormals(srcPos, rawIndices, vCount);
      const srcUv = part.uvs || null;

      if (mat) _batchNormalMat3(normMat3, mat);

      for (let i = 0; i < vCount; i++) {
        const s3 = i * 3;
        const d3 = (vertOffset + i) * 3;
        const lx = srcPos[s3], ly = srcPos[s3 + 1], lz = srcPos[s3 + 2];
        let wx = lx, wy = ly, wz = lz;
        if (mat) {
          wx = mat[0] * lx + mat[4] * ly + mat[8]  * lz + mat[12];
          wy = mat[1] * lx + mat[5] * ly + mat[9]  * lz + mat[13];
          wz = mat[2] * lx + mat[6] * ly + mat[10] * lz + mat[14];
        }
        positions[d3]     = wx;
        positions[d3 + 1] = wy;
        positions[d3 + 2] = wz;

        if (wx < minX) minX = wx;
        if (wy < minY) minY = wy;
        if (wz < minZ) minZ = wz;
        if (wx > maxX) maxX = wx;
        if (wy > maxY) maxY = wy;
        if (wz > maxZ) maxZ = wz;

        const lnx = srcNorm[s3], lny = srcNorm[s3 + 1], lnz = srcNorm[s3 + 2];
        let wnx = lnx, wny = lny, wnz = lnz;
        if (mat) {
          wnx = normMat3[0] * lnx + normMat3[1] * lny + normMat3[2] * lnz;
          wny = normMat3[3] * lnx + normMat3[4] * lny + normMat3[5] * lnz;
          wnz = normMat3[6] * lnx + normMat3[7] * lny + normMat3[8] * lnz;
        }
        const nLen = Math.hypot(wnx, wny, wnz);
        if (nLen > 1e-6) {
          const invN = 1.0 / nLen;
          normals[d3]     = wnx * invN;
          normals[d3 + 1] = wny * invN;
          normals[d3 + 2] = wnz * invN;
        } else {
          normals[d3] = 0.0; normals[d3 + 1] = 1.0; normals[d3 + 2] = 0.0;
        }

        if (uvs && srcUv) {
          const s2 = i * 2;
          const d2 = (vertOffset + i) * 2;
          uvs[d2]     = srcUv[s2];
          uvs[d2 + 1] = srcUv[s2 + 1];
        }
      }

      if (rawIndices) {
        if (flipWinding) {
          for (let t = 0; t + 2 < idxCount; t += 3) {
            indices[idxOffset + t]     = rawIndices[t]     + vertOffset;
            indices[idxOffset + t + 1] = rawIndices[t + 2] + vertOffset;
            indices[idxOffset + t + 2] = rawIndices[t + 1] + vertOffset;
          }
        } else {
          for (let t = 0; t < idxCount; t++) {
            indices[idxOffset + t] = rawIndices[t] + vertOffset;
          }
        }
      } else {
        if (flipWinding) {
          for (let t = 0; t + 2 < idxCount; t += 3) {
            indices[idxOffset + t]     = vertOffset + t;
            indices[idxOffset + t + 1] = vertOffset + t + 2;
            indices[idxOffset + t + 2] = vertOffset + t + 1;
          }
        } else {
          for (let t = 0; t < idxCount; t++) {
            indices[idxOffset + t] = vertOffset + t;
          }
        }
      }

      vertOffset += vCount;
      idxOffset += idxCount;
    }

    const bounds = totalVerts > 0
      ? {
          min: [minX, minY, minZ],
          max: [maxX, maxY, maxZ],
          center: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5],
          radius: Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5,
        }
      : { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], radius: 0 };

    return {
      positions,
      normals,
      uvs,
      indices,
      indexCount: totalIndices,
      indexFormat: useU32 ? "uint32" : "uint16",
      vertexCount: totalVerts,
      bounds,
      partsMerged: prepared.length,
    };
  }

  function _batchPartQuadrant(part, invRootMat) {
    const pos = part.positions;
    if (!pos || pos.length < 3) return "NE";
    let minX = Infinity, maxX = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    let m = part.modelMat || null;
    if (invRootMat) {
      const tmp = new Float32Array(16);
      m = m ? mat4Mul(tmp, invRootMat, m) : invRootMat;
    }
    for (let i = 0; i < pos.length; i += 3) {
      const lx = pos[i], ly = pos[i + 1], lz = pos[i + 2];
      const wx = m ? (m[0] * lx + m[4] * ly + m[8]  * lz + m[12]) : lx;
      const wz = m ? (m[2] * lx + m[6] * ly + m[10] * lz + m[14]) : lz;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const ns = cz < 0.0 ? "N" : "S";
    const ew = cx >= 0.0 ? "E" : "W";
    return ns + ew;
  }

  /**
   * Merges static geometry parts into indexed WebGPU-ready buffers.
   * Bakes local-to-root mat4 into positions, inverse-transpose into normals,
   * flips triangle winding when det < 0, pads Uint16Array to even length (or
   * promotes to Uint32Array when vertexCount > 65535), and supports optional
   * NE/NW/SE/SW quadrant splitting.
   */
  function mergeStaticGeometryParts(parts, opts) {
    const options = opts || {};
    const list = Array.isArray(parts) ? parts : [];
    const splitQuadrants = Boolean(options.splitQuadrants);
    const groupByMaterial = Boolean(options.groupByMaterial);
    let invRootMat = null;
    if (options.rootMat) {
      invRootMat = mat4Invert(new Float32Array(16), options.rootMat);
    }

    if (!splitQuadrants && !groupByMaterial) {
      return _batchMergeBucket(list, invRootMat);
    }

    const buckets = new Map();
    for (let i = 0; i < list.length; i++) {
      const part = list[i];
      if (!part || !part.positions || part.positions.length < 3) continue;
      const matKey = groupByMaterial ? String(part.materialKey || "default") : "default";
      const quadKey = splitQuadrants ? _batchPartQuadrant(part, invRootMat) : "ALL";
      const key = matKey + "|" + quadKey;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { key, materialKey: matKey, quadrant: quadKey, parts: [] };
        buckets.set(key, bucket);
      }
      bucket.parts.push(part);
    }

    const batches = [];
    let totalVertices = 0;
    let totalIndices = 0;
    buckets.forEach((bucket) => {
      const merged = _batchMergeBucket(bucket.parts, invRootMat);
      if (merged.vertexCount === 0) return;
      merged.key = bucket.key;
      merged.materialKey = bucket.materialKey;
      merged.quadrant = bucket.quadrant;
      batches.push(merged);
      totalVertices += merged.vertexCount;
      totalIndices += merged.indexCount;
    });

    return {
      batches,
      stats: {
        inputParts: list.length,
        batchesCreated: batches.length,
        totalVertices,
        totalIndices,
      },
    };
  }

  // ================= ASYNC WEBGPU PIPELINE PREWARMER =================
  function createPipelinePrewarmer(device) {
    const _entries = [];
    const _compiled = new Map();
    const _stats = {
      compiledCount: 0,
      prewarmMs: 0,
      done: false,
    };

    function register(spec) {
      if (!spec || !spec.descriptor) return;
      const kind = spec.kind === "compute" ? "compute" : "render";
      const label = spec.label || (spec.descriptor.label || ("Pipeline_" + _entries.length));
      _entries.push({
        label,
        kind,
        descriptor: spec.descriptor,
        onReady: typeof spec.onReady === "function" ? spec.onReady : null,
        compiled: false,
      });
    }

    function registerMany(list) {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) register(list[i]);
    }

    async function prewarm(opts) {
      const force = Boolean(opts && opts.force);
      const pending = [];
      for (let i = 0; i < _entries.length; i++) {
        if (force || !_entries[i].compiled) pending.push(_entries[i]);
      }
      if (pending.length === 0) {
        return {
          compiledCount: _stats.compiledCount,
          prewarmMs: _stats.prewarmMs,
        };
      }

      const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();

      const tasks = new Array(pending.length);
      for (let i = 0; i < pending.length; i++) {
        const entry = pending[i];
        const promise = entry.kind === "compute"
          ? device.createComputePipelineAsync(entry.descriptor)
          : device.createRenderPipelineAsync(entry.descriptor);
        tasks[i] = promise.then((pipeline) => {
          entry.compiled = true;
          _compiled.set(entry.label, pipeline);
          if (entry.onReady) entry.onReady(pipeline);
          return pipeline;
        });
      }

      await Promise.all(tasks);

      const t1 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
      const elapsedMs = Number((t1 - t0).toFixed(2));
      _stats.compiledCount = _compiled.size;
      _stats.prewarmMs = elapsedMs;
      _stats.done = true;

      return {
        compiledCount: pending.length,
        prewarmMs: elapsedMs,
      };
    }

    function getPipeline(label) {
      return _compiled.get(label) || null;
    }

    function getStats() {
      return {
        compiledCount: _stats.compiledCount,
        prewarmMs: _stats.prewarmMs,
        done: _stats.done,
        registeredCount: _entries.length,
      };
    }

    function clear() {
      _entries.length = 0;
      _compiled.clear();
      _stats.compiledCount = 0;
      _stats.prewarmMs = 0;
      _stats.done = false;
    }

    return {
      register,
      registerMany,
      prewarm,
      getPipeline,
      getStats,
      clear,
    };
  }


