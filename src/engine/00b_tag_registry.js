  // ================= engine/00b_tag_registry.js =================
  // ================= ENGINE: 16-BIT TAG BITMASK REGISTRY =================
  // Godot-style 16-bit Tag Bitmask Registry backing Uint16Array entity flag buffers.
  // Bits 0..7 are reserved for Engine Standard Tags; bits 8..15 are extensible custom tags.

  const TAG_ACTIVE      = 1 << 0;
  const TAG_DEAD        = 1 << 1;
  const TAG_IN_VIEW     = 1 << 2;
  const TAG_PREWARM     = 1 << 3;
  const TAG_BOUND_3D    = 1 << 4;
  const TAG_LOCKED      = 1 << 5;
  const TAG_MOVING      = 1 << 6;
  const TAG_DUEL_LOCKED = 1 << 7;

  const _TAG_MAX_BITS = 16;

  const _TAG_BUILTIN_TAGS = Object.freeze([
    ['ACTIVE',      TAG_ACTIVE],
    ['DEAD',        TAG_DEAD],
    ['IN_VIEW',     TAG_IN_VIEW],
    ['PREWARM',     TAG_PREWARM],
    ['BOUND_3D',    TAG_BOUND_3D],
    ['LOCKED',      TAG_LOCKED],
    ['MOVING',      TAG_MOVING],
    ['DUEL_LOCKED', TAG_DUEL_LOCKED],
  ]);

  // Zero-allocation hot-path bitwise helpers
  function hasTag(mask, bit) {
    return (mask & bit) !== 0;
  }

  function hasAllTags(mask, reqMask) {
    return (mask & reqMask) === reqMask;
  }

  function hasAnyTag(mask, anyMask) {
    return (mask & anyMask) !== 0;
  }

  function matchesFilter(mask, includeMask, excludeMask = 0) {
    return ((mask & includeMask) === includeMask) && ((mask & excludeMask) === 0);
  }

  // Physics / Collision Layer Bitmasks
  const COL_PLAYER = 1 << 0;
  const COL_ENEMY  = 1 << 1;
  const COL_SLIME  = 1 << 2;
  const COL_WALL   = 1 << 3;
  const COL_SKILL  = 1 << 4;
  const COL_ALL    = 0xFFFF;

  function canCollide(layerA, maskA, layerB, maskB) {
    return ((layerA & maskB) !== 0) && ((layerB & maskA) !== 0);
  }

  // Extensible 16-bit Tag Registry Factory
  function createTagRegistry() {
    const nameToMask = new Map();
    const bitToName = new Array(_TAG_MAX_BITS);

    for (let i = 0; i < _TAG_BUILTIN_TAGS.length; i++) {
      const [name, mask] = _TAG_BUILTIN_TAGS[i];
      nameToMask.set(name, mask);
      bitToName[i] = name;
    }

    let nextBit = _TAG_BUILTIN_TAGS.length; // 8

    function registerTag(name) {
      if (typeof name !== 'string' || name.length === 0) {
        throw new TypeError('Tag name must be a non-empty string.');
      }
      const existing = nameToMask.get(name);
      if (existing !== undefined) {
        return existing;
      }
      if (nextBit >= _TAG_MAX_BITS) {
        throw new Error(
          `Tag registry capacity exhausted (max ${_TAG_MAX_BITS} bits for Uint16Array); cannot register tag "${name}".`
        );
      }
      const mask = 1 << nextBit;
      nameToMask.set(name, mask);
      bitToName[nextBit] = name;
      nextBit++;
      return mask;
    }

    function getTagMask(name) {
      const mask = nameToMask.get(name);
      return mask !== undefined ? mask : 0;
    }

    function decodeTags(mask) {
      const m = mask & 0xFFFF;
      const result = [];
      for (let bit = 0; bit < nextBit; bit++) {
        if ((m & (1 << bit)) !== 0) {
          const name = bitToName[bit];
          if (name !== undefined) {
            result.push(name);
          }
        }
      }
      return result;
    }

    function listRegistered() {
      const out = {};
      for (const [name, mask] of nameToMask) {
        out[name] = mask;
      }
      return out;
    }

    return {
      TAG_ACTIVE,
      TAG_DEAD,
      TAG_IN_VIEW,
      TAG_PREWARM,
      TAG_BOUND_3D,
      TAG_LOCKED,
      TAG_MOVING,
      TAG_DUEL_LOCKED,
      registerTag,
      getTagMask,
      decodeTags,
      listRegistered,
    };
  }

  // Shared Default Engine Tag Registry Singleton
  const engineTags = createTagRegistry();


