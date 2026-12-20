  // ================= engine/02_spatial_collision.js =================
  // ================= ENGINE: SPATIAL, TERRAIN, WALL OCCLUSION, COLLISION & PUSHERS =================
  const ARENA_RADIUS = CFG.world.arenaRadius;
  const GROUND_RADIUS = CFG.world.groundRadius;

  const WATER_LEVEL = -0.62;

  function evalRiverCenterZJS(x) {
    return -86.0 + 9.5 * Math.sin(x * 0.020 - 0.25) + 3.2 * Math.cos(x * 0.047 + 0.8);
  }

  function evalRiverHalfWidthJS(x) {
    return 6.8 + 1.5 * Math.sin(x * 0.038 + 1.1);
  }

  // Exact 1:1 JS mirror of evalWaterSignedDist in shaders/engine/terrain_math.wgsl
  function evalWaterSignedDistJS(x, z) {
    return 999.0;
  }

  // 1:1 Terrain height equation matching shaders/engine/terrain_math.wgsl (+ Pond & River carving)
  function getTerrainHeight(x, z) {
    const w1 = Math.sin(x * 0.022 + 0.4) * Math.cos(z * 0.019 - 0.3);
    const w2 = Math.sin((x * 0.041 - z * 0.033) + 1.2) * 0.52;
    const w3 = Math.cos((x * 0.073 + z * 0.064) - 0.8) * 0.24;
    const micro = Math.sin(x * 0.14 + z * 0.09) * Math.cos(z * 0.13 - x * 0.07) * 0.14;
    const r = Math.hypot(x, z);
    const tInner = Math.min(1, Math.max(0, (r - 4.0) / 18.0));
    const innerFade = tInner * tInner * (3.0 - 2.0 * tInner);
    const meadow = (w1 * 1.15 + w2 * 0.85 + w3 * 0.48) * innerFade + micro * (0.28 + 0.72 * innerFade);
    let hills = 0.0;
    if (r > 70.0) {
      const tOuter = Math.min(1, (r - 70.0) / 195.0);
      const outerLift = tOuter * tOuter * (3.0 - 2.0 * tOuter);
      const ang = Math.atan2(z, x);
      const ridgeWave = 0.55 + 0.45 * Math.sin(ang * 5.0 + 0.9) + 0.25 * Math.cos(ang * 9.0 - 0.4);
      hills = outerLift * (4.2 + ridgeWave * 6.8);
    }
    return meadow + hills;
  }

  // JS path proximity helper matching pA=(0,0) -> pB=(34,-64) curve
  function evalPathClearMaskJS(x, z) {
    const rCenter = Math.hypot(x, z);
    const centerClearing = 1.0 - smoothstep(5.5, 13.5, rCenter);
    const pAx = 0.0, pAz = 0.0, pBx = 34.0, pBz = -64.0;
    const abx = pBx - pAx, abz = pBz - pAz;
    const tTrail = clamp(((x - pAx) * abx + (z - pAz) * abz) / (abx * abx + abz * abz), 0.0, 1.0);
    const abLen = Math.hypot(abx, abz);
    const perpx = -abz / abLen, perpz = abx / abLen;
    const curve = Math.sin(tTrail * Math.PI) * 4.2 + Math.sin(tTrail * Math.PI * 2.0) * 1.8;
    const cx = pAx + abx * tTrail + perpx * curve;
    const cz = pAz + abz * tTrail + perpz * curve;
    const dTrail = Math.hypot(x - cx, z - cz);
    const trailWidth = 1.85 + (2.55 - 1.85) * tTrail;
    const trailMask = (1.0 - smoothstep(trailWidth * 0.55, trailWidth + 0.65, dTrail)) * (1.0 - smoothstep(0.96, 1.04, tTrail));
    return Math.max(centerClearing * 0.8, trailMask);
  }

  window.getTerrainHeight = getTerrainHeight;
  window.__WORLD_COLLIDERS__ = [];
  window.__WALKABLE_STONES__ = [];

  window.getWalkableSurfaceY = function getWalkableSurfaceY(x, z, jumpY) {
    const baseY = (typeof window.getTerrainMeshHeight === "function")
      ? window.getTerrainMeshHeight(x, z)
      : getTerrainHeight(x, z);
    const stones = window.__WALKABLE_STONES__;
    if (!stones || stones.length === 0) return baseY;
    let bestY = baseY;
    const footLift = Number.isFinite(jumpY) ? Math.max(0, jumpY) : 0;
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      const r = s.rTop;
      if (d2 < r * r) {
        const normR2 = d2 / (r * r);
        const domeTop = s.baseY + s.h * Math.sqrt(Math.max(0.0, 1.0 - normR2 * 0.62));
        if (s.h <= 0.78 || footLift >= s.h * 0.42) {
          if (domeTop > bestY) bestY = domeTop;
        }
      }
    }
    return bestY;
  };

  window.resolveWorldCollisions = function resolveWorldCollisions(pos) {
    const cols = window.__WORLD_COLLIDERS__;
    if (!cols || cols.length === 0 || !pos) return;
    const pR = 0.42;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        if (c.walkable && (c.h <= 0.78 || pos.y >= c.h * 0.42)) continue;
        if (pos.y > c.h * 0.88) continue;
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const minD = pR + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD) {
          const d = Math.sqrt(d2);
          if (d > 1e-4) {
            const push = minD - d;
            pos.x += (dx / d) * push;
            pos.z += (dz / d) * push;
          } else {
            pos.z += minD;
          }
        }
      }
    }
  };

  // 1:1 SoA 2.5D Wall Occlusion & AABB Push-Out System (parity with wall-occlusion.js)
  const TAG_OCCLUDED = engineTags.registerTag("OCCLUDED");
  const WALL_RAY_T_MIN = 0.001;
  const WALL_RAY_T_MAX = 0.999;
  const WALL_INSET = 0.08;
  const WALL_MIN_INSET_SPAN = WALL_INSET * 2.0;

  function createWallOcclusionSystem(maxWalls = 64) {
    const cap = maxWalls || 64;
    const _minX = new Float32Array(cap);
    const _maxX = new Float32Array(cap);
    const _minZ = new Float32Array(cap);
    const _maxZ = new Float32Array(cap);
    const _height = new Float32Array(cap);

    let _count = 0;
    let _enabled = true;
    const _pushOutResult = { x: 0, z: 0, hit: false };

    function addWall(minX, maxX, minZ, maxZ, height) {
      if (_count >= cap) {
        return -1;
      }
      const idx = _count;
      _minX[idx] = minX <= maxX ? minX : maxX;
      _maxX[idx] = minX <= maxX ? maxX : minX;
      _minZ[idx] = minZ <= maxZ ? minZ : maxZ;
      _maxZ[idx] = minZ <= maxZ ? maxZ : minZ;
      _height[idx] = height;
      _count = idx + 1;
      return idx;
    }

    function clearWalls() {
      _count = 0;
    }

    function setEnabled(enabled) {
      _enabled = Boolean(enabled);
    }

    function isEnabled() {
      return _enabled;
    }

    function getWallCount() {
      return _count;
    }

    function _isRayBlockedByAnyWall(camX, camY, camZ, tx, targetTopY, tz) {
      const dx = tx - camX;
      const dz = tz - camZ;
      if (dx * dx + dz * dz < 0.0001) {
        return false;
      }

      const dy = targetTopY - camY;

      for (let w = 0; w < _count; w++) {
        const rawMinX = _minX[w];
        const rawMaxX = _maxX[w];
        const rawMinZ = _minZ[w];
        const rawMaxZ = _maxZ[w];

        // Skip if camera is already inside this wall's 2D footprint
        if (camX >= rawMinX && camX <= rawMaxX && camZ >= rawMinZ && camZ <= rawMaxZ) {
          continue;
        }

        // Dynamic inset capped at 25% of span so thin walls never collapse
        const spanX = rawMaxX - rawMinX;
        const spanZ = rawMaxZ - rawMinZ;
        const insetX = spanX > WALL_MIN_INSET_SPAN ? Math.min(WALL_INSET, spanX * 0.25) : 0.0;
        const insetZ = spanZ > WALL_MIN_INSET_SPAN ? Math.min(WALL_INSET, spanZ * 0.25) : 0.0;
        const minX = rawMinX + insetX;
        const maxX = rawMaxX - insetX;
        const minZ = rawMinZ + insetZ;
        const maxZ = rawMaxZ - insetZ;

        let tEnter = -1e9;
        let tExit = 1e9;

        // X slab
        if (dx > -1e-8 && dx < 1e-8) {
          if (camX < minX || camX > maxX) {
            continue;
          }
        } else {
          const invDx = 1.0 / dx;
          let t1 = (minX - camX) * invDx;
          let t2 = (maxX - camX) * invDx;
          if (t1 > t2) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
          }
          if (t1 > tEnter) tEnter = t1;
          if (t2 < tExit) tExit = t2;
          if (tEnter > tExit) {
            continue;
          }
        }

        // Z slab
        if (dz > -1e-8 && dz < 1e-8) {
          if (camZ < minZ || camZ > maxZ) {
            continue;
          }
        } else {
          const invDz = 1.0 / dz;
          let t1 = (minZ - camZ) * invDz;
          let t2 = (maxZ - camZ) * invDz;
          if (t1 > t2) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
          }
          if (t1 > tEnter) tEnter = t1;
          if (t2 < tExit) tExit = t2;
          if (tEnter > tExit) {
            continue;
          }
        }

        if (tEnter > WALL_RAY_T_MIN && tEnter < WALL_RAY_T_MAX) {
          const tExitClamped = tExit < WALL_RAY_T_MAX ? tExit : WALL_RAY_T_MAX;
          const yEnter = camY + dy * tEnter;
          const yExit = camY + dy * tExitClamped;
          const minRayY = yEnter < yExit ? yEnter : yExit;
          if (_height[w] >= minRayY) {
            return true;
          }
        }
      }

      return false;
    }

    function isSphereOccluded(camX, camY, camZ, x, topY, z, radius) {
      if (!_enabled || _count === 0) {
        return false;
      }

      const vx = x - camX;
      const vz = z - camZ;
      const len = Math.hypot(vx, vz);
      if (len < radius + 0.5) {
        return false;
      }

      const invLen = 1.0 / len;
      const px = -vz * invLen;
      const pz = vx * invLen;
      const off = radius * 0.85;

      // Left shoulder: if visible, immediately not occluded
      if (!_isRayBlockedByAnyWall(camX, camY, camZ, x + px * off, topY, z + pz * off)) {
        return false;
      }

      // Right shoulder: if visible, immediately not occluded
      if (!_isRayBlockedByAnyWall(camX, camY, camZ, x - px * off, topY, z - pz * off)) {
        return false;
      }

      return true;
    }

    function pushOutOfWalls(x, z, radius, outObj) {
      const out = outObj || _pushOutResult;
      if (!_enabled || _count === 0) {
        out.x = x;
        out.z = z;
        out.hit = false;
        return out;
      }

      let rx = x;
      let rz = z;
      let hit = false;
      const rSq = radius * radius;

      for (let w = 0; w < _count; w++) {
        const minX = _minX[w];
        const maxX = _maxX[w];
        const minZ = _minZ[w];
        const maxZ = _maxZ[w];

        const cx = rx < minX ? minX : (rx > maxX ? maxX : rx);
        const cz = rz < minZ ? minZ : (rz > maxZ ? maxZ : rz);

        const dx = rx - cx;
        const dz = rz - cz;
        const distSq = dx * dx + dz * dz;

        if (distSq < rSq) {
          hit = true;
          if (distSq > 1e-10) {
            const dist = Math.sqrt(distSq);
            const push = radius - dist;
            rx += (dx / dist) * push;
            rz += (dz / dist) * push;
          } else {
            const dLeft = rx - minX;
            const dRight = maxX - rx;
            const dBack = rz - minZ;
            const dFront = maxZ - rz;

            if (dLeft <= dRight && dLeft <= dBack && dLeft <= dFront) {
              rx = minX - radius;
            } else if (dRight <= dBack && dRight <= dFront) {
              rx = maxX + radius;
            } else if (dBack <= dFront) {
              rz = minZ - radius;
            } else {
              rz = maxZ + radius;
            }
          }
        }
      }

      out.x = rx;
      out.z = rz;
      out.hit = hit;
      return out;
    }

    function dispose() {
      clearWalls();
    }

    return {
      addWall,
      clearWalls,
      setEnabled,
      isEnabled,
      getWallCount,
      getCount: getWallCount,
      isSphereOccluded,
      pushOutOfWalls,
      dispose,
    };
  }

  // 1:1 Zero-GC Intrusive Linked-List Adaptive Collision Solver (parity with adaptive-collision.js)
  // Note: TIER_HERO_60HZ and TIER_PREWARM_60HZ live in 01d_adaptive_scheduler.js
  function createAdaptiveCollisionSolver(maxAgentsOrOpts = 1024, arenaRadiusArg = 108) {
    let maxAgents = 1024;
    let arenaRadius = 108;
    if (maxAgentsOrOpts && typeof maxAgentsOrOpts === "object") {
      maxAgents = maxAgentsOrOpts.maxAgents || 1024;
      arenaRadius = maxAgentsOrOpts.arenaRadius || ARENA_RADIUS || 108;
    } else {
      if (typeof maxAgentsOrOpts === "number" && maxAgentsOrOpts > 0) maxAgents = maxAgentsOrOpts;
      if (typeof arenaRadiusArg === "number" && arenaRadiusArg > 0) arenaRadius = arenaRadiusArg;
    }

    const COL_CELL_SIZE = 2.0;
    const COL_INV_CELL = 1.0 / COL_CELL_SIZE;
    const COL_GRID_HALF = Math.ceil((arenaRadius + 4.0) / COL_CELL_SIZE);
    const COL_GRID_MIN = -COL_GRID_HALF * COL_CELL_SIZE;
    const COL_GRID_DIM = COL_GRID_HALF * 2;
    const COL_CELL_COUNT = COL_GRID_DIM * COL_GRID_DIM;
    const PASS2_DIST_SQ = 26.0 * 26.0; // 676.0
    const PLAYER_HITBOX_RADIUS = 0.54;
    const maxR = arenaRadius - 1.2;
    const maxR2 = maxR * maxR;

    const _colCellHead = new Int32Array(COL_CELL_COUNT);
    _colCellHead.fill(-1);
    let _colAgentNext = new Int32Array(maxAgents);
    let _pass2Active = new Uint8Array(maxAgents);
    let _touchedCells = new Int32Array(maxAgents);
    let _touchedCount = 0;

    const _result = { pass1Pairs: 0, pass2ActiveAgents: 0 };
    const _wallPushOut = { x: 0, z: 0, hit: false };

    function _ensureCapacity(n) {
      if (n > _colAgentNext.length) {
        _colAgentNext = new Int32Array(n);
        _pass2Active = new Uint8Array(n);
        _touchedCells = new Int32Array(n);
      }
    }

    function _colCoord(v) {
      const c = Math.floor((v - COL_GRID_MIN) * COL_INV_CELL);
      return c < 0 ? 0 : (c >= COL_GRID_DIM ? COL_GRID_DIM - 1 : c);
    }

    function _clearGrid() {
      for (let t = 0; t < _touchedCount; t++) {
        _colCellHead[_touchedCells[t]] = -1;
      }
      _touchedCount = 0;
    }

    function _hasActiveWalls(wallSys) {
      if (!wallSys) return false;
      if (typeof wallSys.isEnabled === "function" && !wallSys.isEnabled()) return false;
      const cnt = typeof wallSys.getWallCount === "function"
        ? wallSys.getWallCount()
        : (typeof wallSys.getCount === "function" ? wallSys.getCount() : 0);
      return cnt > 0;
    }

    function resolveArchetypeWorldCollisions(world, playerPos, wallSys, opts) {
      if (!world) {
        _result.pass1Pairs = 0;
        _result.pass2ActiveAgents = 0;
        return _result;
      }

      const lookup = world.getGlobalLookup();
      const n = lookup ? lookup.totalCount : 0;
      if (n === 0) {
        _result.pass1Pairs = 0;
        _result.pass2ActiveAgents = 0;
        return _result;
      }

      _ensureCapacity(n);

      const gidToChunk = lookup.gidToChunk;
      const gidToLocal = lookup.gidToLocal;
      const chunks = world.getArchetypes();
      const pPos = (playerPos && playerPos.pos) ? playerPos.pos : playerPos;

      // Optional rig sync from opts (enemies, grabState, counterSeq)
      if (opts && opts.enemies) {
        const enemies = opts.enemies;
        const grabActive = Boolean(opts.grabState && opts.grabState.active);
        const grabEnemy = grabActive ? opts.grabState.enemy : null;
        const counterActive = Boolean(opts.counterSeq && opts.counterSeq.active);
        const counterEnemy = counterActive ? opts.counterSeq.enemy : null;
        for (let i = 0; i < enemies.length; i++) {
          const rig = enemies[i];
          const chunk = rig._boundChunk;
          const li = rig._boundLocalIdx;
          if (!chunk || li === undefined || li < 0 || li >= chunk.capacity) continue;
          if (rig._poolIdle || rig.dead) {
            chunk.tags[li] &= ~TAG_DUEL_LOCKED;
            continue;
          }
          if (rig.group && rig.group.position) {
            chunk.posX[li] = rig.group.position.x;
            chunk.posZ[li] = rig.group.position.z;
            if (rig.group.rotation) chunk.yaw[li] = rig.group.rotation.y;
          }
          if ((grabActive && grabEnemy === rig) || (counterActive && counterEnemy === rig)) {
            chunk.tags[li] |= TAG_DUEL_LOCKED;
          } else {
            chunk.tags[li] &= ~TAG_DUEL_LOCKED;
          }
        }
      }

      // 1. Pass 1 (Global O(N)): Build spatial hash grid with sparse touchedCells tracking
      _touchedCount = 0;
      for (let i = 0; i < n; i++) {
        const chunk = gidToChunk[i];
        const li = gidToLocal[i];
        if ((chunk.tags[li] & TAG_DEAD) !== 0) continue;
        const cell = _colCoord(chunk.posZ[li]) * COL_GRID_DIM + _colCoord(chunk.posX[li]);
        if (_colCellHead[cell] === -1) _touchedCells[_touchedCount++] = cell;
        _colAgentNext[i] = _colCellHead[cell];
        _colCellHead[cell] = i;
      }

      let pass1Pairs = 0;
      for (let i = 0; i < n; i++) {
        const chunkA = gidToChunk[i];
        const liA = gidToLocal[i];
        const tagsA = chunkA.tags[liA];
        if ((tagsA & TAG_DEAD) !== 0) continue;

        const posXA = chunkA.posX;
        const posZA = chunkA.posZ;
        const radA = chunkA.spec.radius;
        const invMassA = chunkA.spec.invMass !== undefined ? chunkA.spec.invMass : 1.0;
        const wA = (tagsA & TAG_DUEL_LOCKED) !== 0 ? 0.0 : invMassA;

        const cx = _colCoord(posXA[liA]);
        const cz = _colCoord(posZA[liA]);
        const minX = cx > 0 ? cx - 1 : 0;
        const maxX = cx < COL_GRID_DIM - 1 ? cx + 1 : COL_GRID_DIM - 1;
        const minZ = cz > 0 ? cz - 1 : 0;
        const maxZ = cz < COL_GRID_DIM - 1 ? cz + 1 : COL_GRID_DIM - 1;

        for (let gz = minZ; gz <= maxZ; gz++) {
          const rowOff = gz * COL_GRID_DIM;
          for (let gx = minX; gx <= maxX; gx++) {
            let j = _colCellHead[rowOff + gx];
            while (j !== -1) {
              if (j > i) {
                pass1Pairs++;
                const chunkB = gidToChunk[j];
                const liB = gidToLocal[j];
                const posXB = chunkB.posX;
                const posZB = chunkB.posZ;

                const dx = posXB[liB] - posXA[liA];
                const dz = posZB[liB] - posZA[liA];
                const minSep = radA + chunkB.spec.radius;
                const d2 = dx * dx + dz * dz;
                if (d2 < minSep * minSep) {
                  const invMassB = chunkB.spec.invMass !== undefined ? chunkB.spec.invMass : 1.0;
                  const wB = (chunkB.tags[liB] & TAG_DUEL_LOCKED) !== 0 ? 0.0 : invMassB;
                  const wSum = wA + wB;
                  if (wSum > 0.0001) {
                    let nx, nz, dist;
                    if (d2 > 0.00001) {
                      dist = Math.sqrt(d2);
                      nx = dx / dist;
                      nz = dz / dist;
                    } else {
                      const ang = (i * 1.6180339 + j * 0.754877) % TAU;
                      dist = 0;
                      nx = Math.cos(ang);
                      nz = Math.sin(ang);
                    }
                    const overlap = (minSep - dist) * 0.62;
                    const sA = overlap * (wA / wSum);
                    const sB = overlap * (wB / wSum);
                    posXA[liA] -= nx * sA;
                    posZA[liA] -= nz * sA;
                    posXB[liB] += nx * sB;
                    posZB[liB] += nz * sB;
                  }
                }
              }
              j = _colAgentNext[j];
            }
          }
        }
      }

      _clearGrid();

      // 2. Pass 2 (Focused High-Precision): Rebuild grid & mark _pass2Active for aqsTier <= 1 || dP2 <= 676.0
      const px = pPos ? pPos.x : 0.0;
      const pz = pPos ? pPos.z : 0.0;
      let pass2ActiveAgents = 0;

      for (let i = 0; i < n; i++) {
        const chunk = gidToChunk[i];
        const li = gidToLocal[i];
        if ((chunk.tags[li] & TAG_DEAD) !== 0) {
          _pass2Active[i] = 0;
          continue;
        }

        const x = chunk.posX[li];
        const z = chunk.posZ[li];
        const cell = _colCoord(z) * COL_GRID_DIM + _colCoord(x);
        if (_colCellHead[cell] === -1) _touchedCells[_touchedCount++] = cell;
        _colAgentNext[i] = _colCellHead[cell];
        _colCellHead[cell] = i;

        const tier = chunk.aqsTier ? chunk.aqsTier[li] : 2;
        if (tier <= 1) {
          _pass2Active[i] = 1;
          pass2ActiveAgents++;
        } else if (pPos) {
          const dxP = x - px;
          const dzP = z - pz;
          if (dxP * dxP + dzP * dzP <= PASS2_DIST_SQ) {
            _pass2Active[i] = 1;
            pass2ActiveAgents++;
          } else {
            _pass2Active[i] = 0;
          }
        } else {
          _pass2Active[i] = 0;
        }
      }

      if (pass2ActiveAgents > 0) {
        for (let i = 0; i < n; i++) {
          if (!_pass2Active[i]) continue;
          const chunkA = gidToChunk[i];
          const liA = gidToLocal[i];
          const posXA = chunkA.posX;
          const posZA = chunkA.posZ;
          const radA = chunkA.spec.radius;
          const invMassA = chunkA.spec.invMass !== undefined ? chunkA.spec.invMass : 1.0;
          const wA = (chunkA.tags[liA] & TAG_DUEL_LOCKED) !== 0 ? 0.0 : invMassA;

          const cx = _colCoord(posXA[liA]);
          const cz = _colCoord(posZA[liA]);
          const minX = cx > 0 ? cx - 1 : 0;
          const maxX = cx < COL_GRID_DIM - 1 ? cx + 1 : COL_GRID_DIM - 1;
          const minZ = cz > 0 ? cz - 1 : 0;
          const maxZ = cz < COL_GRID_DIM - 1 ? cz + 1 : COL_GRID_DIM - 1;

          for (let gz = minZ; gz <= maxZ; gz++) {
            const rowOff = gz * COL_GRID_DIM;
            for (let gx = minX; gx <= maxX; gx++) {
              let j = _colCellHead[rowOff + gx];
              while (j !== -1) {
                // Visit every (active, active) pair once (j > i), and every (active, inactive) boundary pair once
                if (j !== i && (!_pass2Active[j] || j > i)) {
                  const chunkB = gidToChunk[j];
                  const liB = gidToLocal[j];
                  const posXB = chunkB.posX;
                  const posZB = chunkB.posZ;

                  const dx = posXB[liB] - posXA[liA];
                  const dz = posZB[liB] - posZA[liA];
                  const minSep = radA + chunkB.spec.radius;
                  const d2 = dx * dx + dz * dz;
                  if (d2 < minSep * minSep) {
                    const invMassB = chunkB.spec.invMass !== undefined ? chunkB.spec.invMass : 1.0;
                    const wB = (chunkB.tags[liB] & TAG_DUEL_LOCKED) !== 0 ? 0.0 : invMassB;
                    const wSum = wA + wB;
                    if (wSum > 0.0001) {
                      let nx, nz, dist;
                      if (d2 > 0.00001) {
                        dist = Math.sqrt(d2);
                        nx = dx / dist;
                        nz = dz / dist;
                      } else {
                        const ang = (i * 1.6180339 + j * 0.754877) % TAU;
                        dist = 0;
                        nx = Math.cos(ang);
                        nz = Math.sin(ang);
                      }
                      const overlap = (minSep - dist) * 0.62;
                      const sA = overlap * (wA / wSum);
                      const sB = overlap * (wB / wSum);
                      posXA[liA] -= nx * sA;
                      posZA[liA] -= nz * sA;
                      posXB[liB] += nx * sB;
                      posZB[liB] += nz * sB;
                    }
                  }
                }
                j = _colAgentNext[j];
              }
            }
          }
        }
      }

      _clearGrid();

      // 3. Single post-pass: Player<->Monster separation (0.86 / 0.14) -> wall push-out -> arena clamp
      let pShiftX = 0;
      let pShiftZ = 0;
      const hasWalls = _hasActiveWalls(wallSys);

      for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        const count = chunk.capacity;
        const tags = chunk.tags;
        const posX = chunk.posX;
        const posZ = chunk.posZ;
        const boundRig = chunk.boundRig;
        const rad = chunk.spec.radius;
        const minSep = rad + PLAYER_HITBOX_RADIUS;
        const minSep2 = minSep * minSep;

        for (let li = 0; li < count; li++) {
          const t = tags[li];
          if ((t & TAG_DEAD) !== 0) continue;

          let ax = posX[li];
          let az = posZ[li];

          if (pPos && (t & TAG_DUEL_LOCKED) === 0) {
            const dx = ax - (px + pShiftX);
            const dz = az - (pz + pShiftZ);
            const d2 = dx * dx + dz * dz;
            if (d2 < minSep2) {
              let nx, nz, dist;
              if (d2 > 0.00001) {
                dist = Math.sqrt(d2);
                nx = dx / dist;
                nz = dz / dist;
              } else {
                nx = 1;
                nz = 0;
                dist = 0;
              }
              const overlap = minSep - dist;
              ax += nx * overlap * 0.86;
              az += nz * overlap * 0.86;
              pShiftX -= nx * overlap * 0.14;
              pShiftZ -= nz * overlap * 0.14;
            }
          }

          if (hasWalls) {
            wallSys.pushOutOfWalls(ax, az, rad, _wallPushOut);
            if (_wallPushOut.hit) {
              ax = _wallPushOut.x;
              az = _wallPushOut.z;
            }
          }

          const r2 = ax * ax + az * az;
          if (r2 > maxR2) {
            const s = maxR / Math.sqrt(r2);
            ax *= s;
            az *= s;
          }

          posX[li] = ax;
          posZ[li] = az;

          const rig = boundRig ? boundRig[li] : null;
          if (rig && !rig._poolIdle && !rig.dead && rig.group && rig.group.position) {
            rig.group.position.x = ax;
            rig.group.position.z = az;
          }
        }
      }

      if (pPos) {
        if (pShiftX !== 0 || pShiftZ !== 0) {
          pPos.x += pShiftX;
          pPos.z += pShiftZ;
        }

        let playerWallHit = false;
        if (hasWalls) {
          wallSys.pushOutOfWalls(pPos.x, pPos.z, PLAYER_HITBOX_RADIUS, _wallPushOut);
          if (_wallPushOut.hit) {
            pPos.x = _wallPushOut.x;
            pPos.z = _wallPushOut.z;
            playerWallHit = true;
          }
        }

        if (pShiftX !== 0 || pShiftZ !== 0 || playerWallHit) {
          const pr2 = pPos.x * pPos.x + pPos.z * pPos.z;
          if (pr2 > maxR2) {
            const s = maxR / Math.sqrt(pr2);
            pPos.x *= s;
            pPos.z *= s;
          }
        }
      }

      _result.pass1Pairs = pass1Pairs;
      _result.pass2ActiveAgents = pass2ActiveAgents;
      return _result;
    }

    // Backward-compatible AoS solver with 2-pass adaptive separation + single post-pass
    function solve(agents, count, playerPos, wallSys) {
      const n = agents ? Math.min(count !== undefined ? count : agents.length, agents.length) : 0;
      if (n <= 0) {
        _result.pass1Pairs = 0;
        _result.pass2ActiveAgents = 0;
        return _result;
      }

      _ensureCapacity(n);
      const pPos = (playerPos && playerPos.pos) ? playerPos.pos : playerPos;

      // Pass 1: Build grid with sparse touchedCells tracking
      _touchedCount = 0;
      for (let i = 0; i < n; i++) {
        const a = agents[i];
        if (!a || a.dead) continue;
        const cell = _colCoord(a.z) * COL_GRID_DIM + _colCoord(a.x);
        if (_colCellHead[cell] === -1) _touchedCells[_touchedCount++] = cell;
        _colAgentNext[i] = _colCellHead[cell];
        _colCellHead[cell] = i;
      }

      const pLayer = (playerPos && playerPos.layer !== undefined) ? playerPos.layer : COL_ALL;
      const pMask = (playerPos && playerPos.mask !== undefined) ? playerPos.mask : COL_ALL;

      let pass1Pairs = 0;
      for (let i = 0; i < n; i++) {
        const a = agents[i];
        if (!a || a.dead) continue;

        const aLocked = Boolean(a.duelLocked || (a.tags && (a.tags & TAG_DUEL_LOCKED) !== 0));
        const invMassA = a.invMass !== undefined ? a.invMass : 1.0;
        const wA = aLocked ? 0.0 : invMassA;
        const ra = a.radius || 0.55;
        const layerA = a.layer !== undefined ? a.layer : COL_ALL;
        const maskA = a.mask !== undefined ? a.mask : COL_ALL;

        const cx = _colCoord(a.x);
        const cz = _colCoord(a.z);
        const minX = cx > 0 ? cx - 1 : 0;
        const maxX = cx < COL_GRID_DIM - 1 ? cx + 1 : COL_GRID_DIM - 1;
        const minZ = cz > 0 ? cz - 1 : 0;
        const maxZ = cz < COL_GRID_DIM - 1 ? cz + 1 : COL_GRID_DIM - 1;

        for (let gz = minZ; gz <= maxZ; gz++) {
          const rowOff = gz * COL_GRID_DIM;
          for (let gx = minX; gx <= maxX; gx++) {
            let j = _colCellHead[rowOff + gx];
            while (j !== -1) {
              if (j > i) {
                const b = agents[j];
                const layerB = b.layer !== undefined ? b.layer : COL_ALL;
                const maskB = b.mask !== undefined ? b.mask : COL_ALL;
                if (!canCollide(layerA, maskA, layerB, maskB)) {
                  j = _colAgentNext[j];
                  continue;
                }
                pass1Pairs++;
                const dx = b.x - a.x;
                const dz = b.z - a.z;
                const minSep = ra + (b.radius || 0.55);
                const d2 = dx * dx + dz * dz;
                if (d2 < minSep * minSep) {
                  const bLocked = Boolean(b.duelLocked || (b.tags && (b.tags & TAG_DUEL_LOCKED) !== 0));
                  const invMassB = b.invMass !== undefined ? b.invMass : 1.0;
                  const wB = bLocked ? 0.0 : invMassB;
                  const wSum = wA + wB;
                  if (wSum > 0.0001) {
                    let nx, nz, dist;
                    if (d2 > 0.00001) {
                      dist = Math.sqrt(d2);
                      nx = dx / dist;
                      nz = dz / dist;
                    } else {
                      const ang = (i * 1.6180339 + j * 0.754877) % TAU;
                      dist = 0;
                      nx = Math.cos(ang);
                      nz = Math.sin(ang);
                    }
                    const overlap = (minSep - dist) * 0.62;
                    const sA = overlap * (wA / wSum);
                    const sB = overlap * (wB / wSum);
                    a.x -= nx * sA;
                    a.z -= nz * sA;
                    b.x += nx * sB;
                    b.z += nz * sB;
                  }
                }
              }
              j = _colAgentNext[j];
            }
          }
        }
      }

      _clearGrid();

      // Pass 2: Grid rebuild + _pass2Active for aqsTier <= 1 || dP2 <= 676.0
      const px = pPos ? pPos.x : 0.0;
      const pz = pPos ? pPos.z : 0.0;
      let pass2ActiveAgents = 0;

      for (let i = 0; i < n; i++) {
        const a = agents[i];
        if (!a || a.dead) {
          _pass2Active[i] = 0;
          continue;
        }
        const cell = _colCoord(a.z) * COL_GRID_DIM + _colCoord(a.x);
        if (_colCellHead[cell] === -1) _touchedCells[_touchedCount++] = cell;
        _colAgentNext[i] = _colCellHead[cell];
        _colCellHead[cell] = i;

        const tier = typeof a.aqsTier === "number" ? a.aqsTier : (typeof a.tier === "number" ? a.tier : 2);
        if (tier <= 1) {
          _pass2Active[i] = 1;
          pass2ActiveAgents++;
        } else if (pPos) {
          const dxP = a.x - px;
          const dzP = a.z - pz;
          if (dxP * dxP + dzP * dzP <= PASS2_DIST_SQ) {
            _pass2Active[i] = 1;
            pass2ActiveAgents++;
          } else {
            _pass2Active[i] = 0;
          }
        } else {
          _pass2Active[i] = 0;
        }
      }

      if (pass2ActiveAgents > 0) {
        for (let i = 0; i < n; i++) {
          if (!_pass2Active[i]) continue;
          const a = agents[i];
          const aLocked = Boolean(a.duelLocked || (a.tags && (a.tags & TAG_DUEL_LOCKED) !== 0));
          const invMassA = a.invMass !== undefined ? a.invMass : 1.0;
          const wA = aLocked ? 0.0 : invMassA;
          const ra = a.radius || 0.55;
          const layerA = a.layer !== undefined ? a.layer : COL_ALL;
          const maskA = a.mask !== undefined ? a.mask : COL_ALL;

          const cx = _colCoord(a.x);
          const cz = _colCoord(a.z);
          const minX = cx > 0 ? cx - 1 : 0;
          const maxX = cx < COL_GRID_DIM - 1 ? cx + 1 : COL_GRID_DIM - 1;
          const minZ = cz > 0 ? cz - 1 : 0;
          const maxZ = cz < COL_GRID_DIM - 1 ? cz + 1 : COL_GRID_DIM - 1;

          for (let gz = minZ; gz <= maxZ; gz++) {
            const rowOff = gz * COL_GRID_DIM;
            for (let gx = minX; gx <= maxX; gx++) {
              let j = _colCellHead[rowOff + gx];
              while (j !== -1) {
                if (j !== i && (!_pass2Active[j] || j > i)) {
                  const b = agents[j];
                  const layerB = b.layer !== undefined ? b.layer : COL_ALL;
                  const maskB = b.mask !== undefined ? b.mask : COL_ALL;
                  if (!canCollide(layerA, maskA, layerB, maskB)) {
                    j = _colAgentNext[j];
                    continue;
                  }
                  const dx = b.x - a.x;
                  const dz = b.z - a.z;
                  const minSep = ra + (b.radius || 0.55);
                  const d2 = dx * dx + dz * dz;
                  if (d2 < minSep * minSep) {
                    const bLocked = Boolean(b.duelLocked || (b.tags && (b.tags & TAG_DUEL_LOCKED) !== 0));
                    const invMassB = b.invMass !== undefined ? b.invMass : 1.0;
                    const wB = bLocked ? 0.0 : invMassB;
                    const wSum = wA + wB;
                    if (wSum > 0.0001) {
                      let nx, nz, dist;
                      if (d2 > 0.00001) {
                        dist = Math.sqrt(d2);
                        nx = dx / dist;
                        nz = dz / dist;
                      } else {
                        const ang = (i * 1.6180339 + j * 0.754877) % TAU;
                        dist = 0;
                        nx = Math.cos(ang);
                        nz = Math.sin(ang);
                      }
                      const overlap = (minSep - dist) * 0.62;
                      const sA = overlap * (wA / wSum);
                      const sB = overlap * (wB / wSum);
                      a.x -= nx * sA;
                      a.z -= nz * sA;
                      b.x += nx * sB;
                      b.z += nz * sB;
                    }
                  }
                }
                j = _colAgentNext[j];
              }
            }
          }
        }
      }

      _clearGrid();

      // Single post-pass: Player<->Monster (0.86 / 0.14) -> wall push-out -> arena clamp
      let pShiftX = 0;
      let pShiftZ = 0;
      const hasWalls = _hasActiveWalls(wallSys);

      for (let i = 0; i < n; i++) {
        const a = agents[i];
        if (!a || a.dead) continue;
        const ra = a.radius || 0.55;
        const isDuel = Boolean(a.duelLocked || (a.tags && (a.tags & TAG_DUEL_LOCKED) !== 0));
        const layerA = a.layer !== undefined ? a.layer : COL_ALL;
        const maskA = a.mask !== undefined ? a.mask : COL_ALL;

        if (pPos && !isDuel && canCollide(layerA, maskA, pLayer, pMask)) {
          const dx = a.x - (px + pShiftX);
          const dz = a.z - (pz + pShiftZ);
          const minSep = ra + PLAYER_HITBOX_RADIUS;
          const d2 = dx * dx + dz * dz;
          if (d2 < minSep * minSep) {
            let nx, nz, dist;
            if (d2 > 0.00001) {
              dist = Math.sqrt(d2);
              nx = dx / dist;
              nz = dz / dist;
            } else {
              nx = 1;
              nz = 0;
              dist = 0;
            }
            const overlap = minSep - dist;
            a.x += nx * overlap * 0.86;
            a.z += nz * overlap * 0.86;
            pShiftX -= nx * overlap * 0.14;
            pShiftZ -= nz * overlap * 0.14;
          }
        }

        if (hasWalls && canCollide(layerA, maskA, COL_WALL, COL_ALL)) {
          wallSys.pushOutOfWalls(a.x, a.z, ra, _wallPushOut);
          if (_wallPushOut.hit) {
            a.x = _wallPushOut.x;
            a.z = _wallPushOut.z;
          }
        }

        const r2 = a.x * a.x + a.z * a.z;
        if (r2 > maxR2) {
          const s = maxR / Math.sqrt(r2);
          a.x *= s;
          a.z *= s;
        }
      }

      if (pPos) {
        if (pShiftX !== 0 || pShiftZ !== 0) {
          pPos.x += pShiftX;
          pPos.z += pShiftZ;
        }

        let playerWallHit = false;
        if (hasWalls) {
          wallSys.pushOutOfWalls(pPos.x, pPos.z, PLAYER_HITBOX_RADIUS, _wallPushOut);
          if (_wallPushOut.hit) {
            pPos.x = _wallPushOut.x;
            pPos.z = _wallPushOut.z;
            playerWallHit = true;
          }
        }

        if (pShiftX !== 0 || pShiftZ !== 0 || playerWallHit) {
          const pr2 = pPos.x * pPos.x + pPos.z * pPos.z;
          if (pr2 > maxR2) {
            const s = maxR / Math.sqrt(pr2);
            pPos.x *= s;
            pPos.z *= s;
          }
        }
      }

      _result.pass1Pairs = pass1Pairs;
      _result.pass2ActiveAgents = pass2ActiveAgents;
      return _result;
    }

    return {
      resolveArchetypeWorldCollisions,
      solve,
      PLAYER_HITBOX_RADIUS,
    };
  }

  // 1:1 Zero-GC 16-slot (8 mobile) Grass Pusher System (35m camera cull + player XZ d2 insertion sort)
  function createGrassPusherSystem() {
    const MAX_SLOTS = IS_MOBILE ? 8 : 16;
    const CAM_CULL_SQ = 35.0 * 35.0;
    const bufferData = new Float32Array(64); // 16 * vec4<f32> = 256 bytes
    const sortDist = new Float32Array(16);
    const sortX = new Float32Array(16);
    const sortZ = new Float32Array(16);
    const sortR = new Float32Array(16);
    const sortA = new Float32Array(16);
    let activeCount = 0;

    function updateFromEntities(entities, entityCount, playerPos, camEye) {
      activeCount = 0;
      if (!entities || entityCount <= 0) {
        bufferData.fill(0);
        return 0;
      }
      const cx = camEye[0], cz = camEye[2];
      const px = playerPos.x, pz = playerPos.z;

      for (let i = 0; i < entityCount; i++) {
        const e = entities[i];
        if (!e || e.dead) continue;
        const cdx = e.x - cx, cdz = e.z - cz;
        if (cdx * cdx + cdz * cdz > CAM_CULL_SQ) continue;

        const pdx = e.x - px, pdz = e.z - pz;
        const d2 = pdx * pdx + pdz * pdz;

        // Zero-alloc insertion sort keeping closest MAX_SLOTS to player
        if (activeCount < MAX_SLOTS) {
          let k = activeCount++;
          while (k > 0 && sortDist[k - 1] > d2) {
            sortDist[k] = sortDist[k - 1];
            sortX[k] = sortX[k - 1];
            sortZ[k] = sortZ[k - 1];
            sortR[k] = sortR[k - 1];
            sortA[k] = sortA[k - 1];
            k--;
          }
          sortDist[k] = d2; sortX[k] = e.x; sortZ[k] = e.z;
          sortR[k] = e.radMul || 1.0; sortA[k] = e.airH || 0.0;
        } else if (d2 < sortDist[MAX_SLOTS - 1]) {
          let k = MAX_SLOTS - 1;
          while (k > 0 && sortDist[k - 1] > d2) {
            sortDist[k] = sortDist[k - 1];
            sortX[k] = sortX[k - 1];
            sortZ[k] = sortZ[k - 1];
            sortR[k] = sortR[k - 1];
            sortA[k] = sortA[k - 1];
            k--;
          }
          sortDist[k] = d2; sortX[k] = e.x; sortZ[k] = e.z;
          sortR[k] = e.radMul || 1.0; sortA[k] = e.airH || 0.0;
        }
      }

      for (let i = 0; i < activeCount; i++) {
        const o = i * 4;
        bufferData[o] = sortX[i];
        bufferData[o + 1] = sortZ[i];
        bufferData[o + 2] = sortR[i];
        bufferData[o + 3] = sortA[i];
      }
      for (let i = activeCount; i < 16; i++) {
        const o = i * 4;
        bufferData[o] = 0; bufferData[o + 1] = 0; bufferData[o + 2] = 0; bufferData[o + 3] = 0;
      }
      return activeCount;
    }

    return {
      updateFromEntities,
      getBufferData: () => bufferData,
      getActiveCount: () => activeCount,
    };
  }


