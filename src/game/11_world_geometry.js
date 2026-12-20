  // ================= game/11_world_geometry.js =================
  // Spatial 16x16 Chunked Indexed 600x600 Terrain Mesh (shared VBO/IBO, zero seams, per-chunk frustum culling)
  function buildTerrainMesh(device) {
    const CHUNK_GRID = 16;
    const rawSegs = (window.__TORAM_RES__ && window.__TORAM_RES__.grid) ? window.__TORAM_RES__.grid : (IS_MOBILE ? 160 : 224);
    const segs = Math.ceil(rawSegs / CHUNK_GRID) * CHUNK_GRID;
    const segsPerChunk = segs / CHUNK_GRID;
    const half = CFG.world.groundRadius;   // 300
    const yBias = CFG.world.groundYBias;   // -0.01
    const cols = segs + 1;
    const vertCount = cols * cols;
    const verts = new Float32Array(vertCount * 6); // pos(3) + norm(3)
    const heightGrid = new Float32Array(vertCount);

    for (let iz = 0; iz <= segs; iz++) {
      const vz = -half + (iz / segs) * (half * 2.0);
      for (let ix = 0; ix <= segs; ix++) {
        const vx = -half + (ix / segs) * (half * 2.0);
        const vy = getTerrainHeight(vx, vz) + yBias;
        heightGrid[iz * cols + ix] = vy;
        const gx = getTerrainHeight(vx + 0.5, vz) - getTerrainHeight(vx - 0.5, vz);
        const gz = getTerrainHeight(vx, vz + 0.5) - getTerrainHeight(vx, vz - 0.5);
        const nLen = Math.hypot(-gx, 1.0, -gz) || 1.0;
        const o = (iz * cols + ix) * 6;
        verts[o]     = vx;
        verts[o + 1] = vy;
        verts[o + 2] = vz;
        verts[o + 3] = -gx / nLen;
        verts[o + 4] =  1.0 / nLen;
        verts[o + 5] = -gz / nLen;
      }
    }

    const indexCount = segs * segs * 6;
    const indices = new Uint32Array(indexCount);
    const chunks = [];
    let ptr = 0;

    for (let cz = 0; cz < CHUNK_GRID; cz++) {
      const iz0 = cz * segsPerChunk;
      const iz1 = iz0 + segsPerChunk;
      for (let cx = 0; cx < CHUNK_GRID; cx++) {
        const ix0 = cx * segsPerChunk;
        const ix1 = ix0 + segsPerChunk;
        const firstIndex = ptr;
        let minX = 1e9, minY = 1e9, minZ = 1e9;
        let maxX = -1e9, maxY = -1e9, maxZ = -1e9;

        for (let iz = iz0; iz <= iz1; iz++) {
          for (let ix = ix0; ix <= ix1; ix++) {
            const o = (iz * cols + ix) * 6;
            const vx = verts[o], vy = verts[o + 1], vz = verts[o + 2];
            if (vx < minX) minX = vx; if (vx > maxX) maxX = vx;
            if (vy < minY) minY = vy; if (vy > maxY) maxY = vy;
            if (vz < minZ) minZ = vz; if (vz > maxZ) maxZ = vz;
          }
        }
        for (let iz = iz0; iz < iz1; iz++) {
          for (let ix = ix0; ix < ix1; ix++) {
            const a = iz * cols + ix;
            const b = a + 1;
            const c = a + cols;
            const d = c + 1;
            // CCW winding when viewed from +Y
            indices[ptr++] = a; indices[ptr++] = c; indices[ptr++] = b;
            indices[ptr++] = b; indices[ptr++] = c; indices[ptr++] = d;
          }
        }
        const midX = (minX + maxX) * 0.5;
        const midY = (minY + maxY) * 0.5;
        const midZ = (minZ + maxZ) * 0.5;
        const radius = Math.hypot(maxX - midX, maxY - midY, maxZ - midZ) + 0.5;
        chunks.push({
          firstIndex,
          indexCount: ptr - firstIndex,
          cx: midX,
          cy: midY,
          cz: midZ,
          radius,
        });
      }
    }

    const vbo = device.createBuffer({
      label: "TerrainVBO",
      size: verts.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(vbo, 0, verts);

    const ibo = device.createBuffer({
      label: "TerrainIBO",
      size: indices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(ibo, 0, indices);

    // Exact barycentric height on the rendered terrain triangles ((a,c,b) / (b,c,d)) — eliminates coarse-grid foot sinking
    const invSpan = segs / (half * 2.0);
    window.getTerrainMeshHeight = function getTerrainMeshHeight(x, z) {
      const u = (x + half) * invSpan;
      const v = (z + half) * invSpan;
      const ix = Math.max(0, Math.min(segs - 1, Math.floor(u)));
      const iz = Math.max(0, Math.min(segs - 1, Math.floor(v)));
      const fx = Math.max(0.0, Math.min(1.0, u - ix));
      const fz = Math.max(0.0, Math.min(1.0, v - iz));
      const idx = iz * cols + ix;
      const a = heightGrid[idx];
      const b = heightGrid[idx + 1];
      const c = heightGrid[idx + cols];
      const d = heightGrid[idx + cols + 1];
      return (fx + fz <= 1.0)
        ? a + (b - a) * fx + (c - a) * fz
        : d + (c - d) * (1.0 - fx) + (b - d) * (1.0 - fz);
    };

    return { vbo, ibo, indexCount, chunks };
  }


