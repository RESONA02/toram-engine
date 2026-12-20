  // ================= engine/01b_archetype_world.js =================
  // ================= ENGINE: ARCHETYPE CHUNK ECS WORLD =================
  // Hybrid-SoA TypedArray Archetype Chunk ECS World with zero per-frame allocations,
  // O(1) global-ID resolution, and bitwise tag filtering.
  // Uses TAG_ACTIVE..TAG_DUEL_LOCKED and matchesFilter from 00b_tag_registry.js.

  function createArchetypeWorld(options = {}) {
    const _chunks = [];
    const _chunkById = new Map();
    let _totalCount = 0;

    // Flat O(1) global-ID lookup tables (rebuilt whenever defineArchetype is called)
    const _gidToChunk = [];
    let _gidToLocal = null;

    // Pre-allocated scratch objects for zero-allocation queries
    const _lookupScratch = {
      gidToChunk: _gidToChunk,
      gidToLocal: _gidToLocal,
      totalCount: 0,
    };

    const _resolveScratch = {
      chunk: null,
      localIdx: -1,
    };

    const _summaryScratch = {
      total: 0,
      active: 0,
      dead: 0,
      inView: 0,
      prewarm: 0,
      bound3D: 0,
    };

    function _rebuildGlobalLookup() {
      _gidToChunk.length = _totalCount;
      _gidToLocal = new Int32Array(_totalCount);

      let g = 0;
      for (let c = 0, nc = _chunks.length; c < nc; c++) {
        const chunk = _chunks[c];
        const cap = chunk.capacity;
        for (let i = 0; i < cap; i++) {
          _gidToChunk[g] = chunk;
          _gidToLocal[g] = i;
          g++;
        }
      }

      _lookupScratch.gidToChunk = _gidToChunk;
      _lookupScratch.gidToLocal = _gidToLocal;
      _lookupScratch.totalCount = _totalCount;
    }

    function defineArchetype(id, capacity, spec = {}) {
      if (id === undefined || id === null || id === '') {
        throw new Error('Archetype id must be a non-empty identifier.');
      }
      if (_chunkById.has(id)) {
        throw new Error(`Duplicate archetype id: "${id}".`);
      }
      if (
        typeof capacity !== 'number' ||
        !Number.isInteger(capacity) ||
        capacity <= 0
      ) {
        throw new RangeError(
          `Archetype "${id}" capacity must be a positive integer, received: ${capacity}.`
        );
      }

      const frozenSpec = Object.freeze({
        id,
        name: spec.name || id,
        speed: spec.speed ?? 1.5,
        cadence: spec.cadence ?? 5.0,
        radius: spec.radius ?? 0.6,
        invMass: spec.invMass ?? 1.0,
        maxHp: spec.maxHp ?? 100,
        cullRad: spec.cullRad ?? 1.7,
        baseTags: (spec.baseTags || 0) & 0xffff,
        extra: spec.extra ? Object.freeze({ ...spec.extra }) : null,
      });

      const hp = new Float32Array(capacity);
      hp.fill(frozenSpec.maxHp);

      const tags = new Uint16Array(capacity);
      tags.fill((TAG_ACTIVE | frozenSpec.baseTags) & 0xffff);

      const chunk = {
        id,
        chunkIndex: _chunks.length,
        capacity,
        globalOffset: _totalCount,
        spec: frozenSpec,
        cloud: null,

        // Contiguous Hybrid-SoA TypedArrays
        posX: new Float32Array(capacity),
        posZ: new Float32Array(capacity),
        homeX: new Float32Array(capacity),
        homeZ: new Float32Array(capacity),
        patrolX: new Float32Array(capacity),
        patrolZ: new Float32Array(capacity),
        yaw: new Float32Array(capacity),
        walkPhase: new Float32Array(capacity),
        phase: new Float32Array(capacity),
        idlePause: new Float32Array(capacity),
        hp,
        respawnTimer: new Float32Array(capacity),
        tags,
        aqsTier: new Uint8Array(capacity),
        visClass: new Uint8Array(capacity),
        boundRig: new Array(capacity).fill(null),
      };

      _chunks.push(chunk);
      _chunkById.set(id, chunk);
      _totalCount += capacity;
      _rebuildGlobalLookup();

      return chunk;
    }

    function getArchetype(id) {
      return _chunkById.get(id) ?? null;
    }

    function getArchetypes() {
      return _chunks;
    }

    function getTotalCount() {
      return _totalCount;
    }

    function getGlobalLookup() {
      _lookupScratch.gidToChunk = _gidToChunk;
      _lookupScratch.gidToLocal = _gidToLocal;
      _lookupScratch.totalCount = _totalCount;
      return _lookupScratch;
    }

    function resolveGlobal(gid, outObj = _resolveScratch) {
      if (_gidToLocal === null || gid < 0 || gid >= _totalCount) {
        return null;
      }
      outObj.chunk = _gidToChunk[gid];
      outObj.localIdx = _gidToLocal[gid];
      return outObj;
    }

    function countByMask(includeMask, excludeMask = 0) {
      let count = 0;
      for (let c = 0, nc = _chunks.length; c < nc; c++) {
        const chunk = _chunks[c];
        const tags = chunk.tags;
        const cap = chunk.capacity;
        for (let i = 0; i < cap; i++) {
          if (matchesFilter(tags[i], includeMask, excludeMask)) {
            count++;
          }
        }
      }
      return count;
    }

    function forEachMatching(includeMask, excludeMask, callback) {
      const excl = excludeMask || 0;
      for (let c = 0, nc = _chunks.length; c < nc; c++) {
        const chunk = _chunks[c];
        const tags = chunk.tags;
        const cap = chunk.capacity;
        const baseGid = chunk.globalOffset;
        for (let i = 0; i < cap; i++) {
          if (matchesFilter(tags[i], includeMask, excl)) {
            callback(chunk, i, baseGid + i);
          }
        }
      }
    }

    function getTagSummary(outObj = _summaryScratch) {
      let active = 0;
      let dead = 0;
      let inView = 0;
      let prewarm = 0;
      let bound3D = 0;

      for (let c = 0, nc = _chunks.length; c < nc; c++) {
        const chunk = _chunks[c];
        const tags = chunk.tags;
        const cap = chunk.capacity;
        for (let i = 0; i < cap; i++) {
          const t = tags[i];
          if (t & TAG_ACTIVE) active++;
          if (t & TAG_DEAD) dead++;
          if (t & TAG_IN_VIEW) inView++;
          if (t & TAG_PREWARM) prewarm++;
          if (t & TAG_BOUND_3D) bound3D++;
        }
      }

      outObj.total = _totalCount;
      outObj.active = active;
      outObj.dead = dead;
      outObj.inView = inView;
      outObj.prewarm = prewarm;
      outObj.bound3D = bound3D;
      return outObj;
    }

    function dispose() {
      for (let c = 0, nc = _chunks.length; c < nc; c++) {
        const chunk = _chunks[c];
        if (chunk.boundRig) {
          chunk.boundRig.fill(null);
        }
        chunk.cloud = null;
        chunk.posX = null;
        chunk.posZ = null;
        chunk.homeX = null;
        chunk.homeZ = null;
        chunk.patrolX = null;
        chunk.patrolZ = null;
        chunk.yaw = null;
        chunk.walkPhase = null;
        chunk.phase = null;
        chunk.idlePause = null;
        chunk.hp = null;
        chunk.respawnTimer = null;
        chunk.tags = null;
        chunk.aqsTier = null;
        chunk.visClass = null;
        chunk.boundRig = null;
      }

      _chunks.length = 0;
      _chunkById.clear();
      _gidToChunk.length = 0;
      _gidToLocal = null;
      _totalCount = 0;

      _lookupScratch.gidToChunk = _gidToChunk;
      _lookupScratch.gidToLocal = null;
      _lookupScratch.totalCount = 0;

      _resolveScratch.chunk = null;
      _resolveScratch.localIdx = -1;

      _summaryScratch.total = 0;
      _summaryScratch.active = 0;
      _summaryScratch.dead = 0;
      _summaryScratch.inView = 0;
      _summaryScratch.prewarm = 0;
      _summaryScratch.bound3D = 0;
    }

    return {
      options,
      defineArchetype,
      getArchetype,
      getArchetypes,
      getTotalCount,
      getGlobalLookup,
      resolveGlobal,
      countByMask,
      forEachMatching,
      getTagSummary,
      dispose,
    };
  }


