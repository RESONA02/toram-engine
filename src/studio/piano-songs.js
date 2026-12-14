// =========================================================================
// BUILT-IN 2-HAND FINGER-ANNOTATED PIANO DEMO SONGS & PC KEYBOARD MAPPING
// Finger IDs: 1 = Thumb, 2 = Index, 3 = Middle, 4 = Ring, 5 = Pinky
// =========================================================================

// Computer keyboard layout (using e.code so TH/EN keyboard layouts both work!)
// Treble row (Middle C = baseOctave): A W S E D F T G Y H U J K O L P ;
export const PC_TREBLE_MAP = {
  KeyA: 0,  // C
  KeyW: 1,  // C#
  KeyS: 2,  // D
  KeyE: 3,  // D#
  KeyD: 4,  // E
  KeyF: 5,  // F
  KeyT: 6,  // F#
  KeyG: 7,  // G
  KeyY: 8,  // G#
  KeyH: 9,  // A
  KeyU: 10, // A#
  KeyJ: 11, // B
  KeyK: 12, // C+1
  KeyO: 13, // C#+1
  KeyL: 14, // D+1
  KeyP: 15, // D#+1
  Semicolon: 16 // E+1
};

// Bass row (1 octave below baseOctave): Z X C V B N M
export const PC_BASS_MAP = {
  KeyZ: -12, // C-1
  KeyX: -10, // D-1
  KeyC: -8,  // E-1
  KeyV: -7,  // F-1
  KeyB: -5,  // G-1
  KeyN: -3,  // A-1
  KeyM: -1   // B-1
};

function buildFingerExercise() {
  const notes = [];
  let b = 0;
  // Bar 1-2: Right-hand 5-finger walk (C4-D4-E4-F4-G4-F4-E4-D4) with left C3 chord
  notes.push({ beat: 0, dur: 3.6, midi: 48, hand: 'L', finger: 5, vel: 0.65 });
  notes.push({ beat: 0, dur: 3.6, midi: 52, hand: 'L', finger: 3, vel: 0.58 });
  notes.push({ beat: 0, dur: 3.6, midi: 55, hand: 'L', finger: 1, vel: 0.62 });
  const rWalk = [
    [60, 1], [62, 2], [64, 3], [65, 4], [67, 5], [65, 4], [64, 3], [62, 2]
  ];
  rWalk.forEach(([m, f]) => {
    notes.push({ beat: b, dur: 0.45, midi: m, hand: 'R', finger: f, vel: 0.80 });
    b += 0.5;
  });

  // Bar 3-4: Left-hand 5-finger walk (C3-D3-E3-F3-G3-F3-E3-D3) with right C4-E4-G4 chord
  notes.push({ beat: b, dur: 3.6, midi: 60, hand: 'R', finger: 1, vel: 0.62 });
  notes.push({ beat: b, dur: 3.6, midi: 64, hand: 'R', finger: 3, vel: 0.64 });
  notes.push({ beat: b, dur: 3.6, midi: 67, hand: 'R', finger: 5, vel: 0.66 });
  const lWalk = [
    [48, 5], [50, 4], [52, 3], [53, 2], [55, 1], [53, 2], [52, 3], [50, 4]
  ];
  lWalk.forEach(([m, f]) => {
    notes.push({ beat: b, dur: 0.45, midi: m, hand: 'L', finger: f, vel: 0.78 });
    b += 0.5;
  });

  // Bar 5-6: Contrary motion 5-finger mirror run (both hands fan outward 1->5 and back)
  const rOut = [[60, 1], [62, 2], [64, 3], [65, 4], [67, 5], [65, 4], [64, 3], [62, 2]];
  const lOut = [[55, 1], [53, 2], [52, 3], [50, 4], [48, 5], [50, 4], [52, 3], [53, 2]];
  for (let i = 0; i < rOut.length; i++) {
    notes.push({ beat: b, dur: 0.44, midi: rOut[i][0], hand: 'R', finger: rOut[i][1], vel: 0.82 });
    notes.push({ beat: b, dur: 0.44, midi: lOut[i][0], hand: 'L', finger: lOut[i][1], vel: 0.74 });
    b += 0.5;
  }

  // Bar 7-8: Rising arpeggios testing black keys + wide octave shift + final rich 6-finger chord
  const arpR = [[60, 1], [64, 2], [67, 3], [72, 5], [76, 5], [72, 3], [67, 2], [64, 1]];
  const arpL = [[48, 5], [52, 3], [55, 2], [60, 1], [55, 2], [52, 3], [48, 5], [43, 5]];
  for (let i = 0; i < arpR.length; i++) {
    notes.push({ beat: b, dur: 0.45, midi: arpR[i][0], hand: 'R', finger: arpR[i][1], vel: 0.82 });
    notes.push({ beat: b, dur: 0.45, midi: arpL[i][0], hand: 'L', finger: arpL[i][1], vel: 0.70 });
    b += 0.5;
  }
  // Final cadence chord (6 simultaneous fingers!)
  [48, 55, 60].forEach((m, idx) => notes.push({ beat: b, dur: 1.8, midi: m, hand: 'L', finger: idx === 0 ? 5 : (idx === 1 ? 2 : 1), vel: 0.78 }));
  [64, 67, 72].forEach((m, idx) => notes.push({ beat: b, dur: 1.8, midi: m, hand: 'R', finger: idx === 0 ? 1 : (idx === 1 ? 2 : 5), vel: 0.85 }));
  return { lengthBeats: b + 2.0, notes };
}

function buildTwinkle() {
  const melody = [
    [60, 1, 1], [60, 1, 1], [67, 5, 1], [67, 5, 1], [69, 5, 1], [69, 5, 1], [67, 4, 2],
    [65, 3, 1], [65, 3, 1], [64, 2, 1], [64, 2, 1], [62, 2, 1], [62, 2, 1], [60, 1, 2],
    [67, 5, 1], [67, 5, 1], [65, 4, 1], [65, 4, 1], [64, 3, 1], [64, 3, 1], [62, 2, 2],
    [67, 5, 1], [67, 5, 1], [65, 4, 1], [65, 4, 1], [64, 3, 1], [64, 3, 1], [62, 2, 2]
  ];
  const notes = [];
  let b = 0;
  // Alberti bass accompaniment patterns per 2-beat segment
  const bassChords = [
    [48, 55, 52, 55], [48, 55, 52, 55], [53, 57, 55, 57], [48, 55, 52, 55],
    [53, 57, 53, 57], [48, 55, 52, 55], [43, 50, 47, 50], [48, 55, 52, 55],
    [48, 55, 52, 55], [53, 57, 53, 57], [48, 55, 52, 55], [43, 50, 47, 50],
    [48, 55, 52, 55], [53, 57, 53, 57], [48, 55, 52, 55], [43, 50, 47, 50]
  ];
  melody.forEach(([m, f, d]) => {
    notes.push({ beat: b, dur: d * 0.88, midi: m, hand: 'R', finger: f, vel: 0.84 });
    b += d;
  });
  let lb = 0;
  bassChords.forEach((pat) => {
    const fMap = [5, 1, 3, 1];
    pat.forEach((m, i) => {
      if (lb < b) {
        notes.push({ beat: lb, dur: 0.45, midi: m, hand: 'L', finger: fMap[i], vel: 0.62 });
      }
      lb += 0.5;
    });
  });
  return { lengthBeats: b + 1.0, notes };
}

function buildFurElise() {
  // Classic motif in A minor: E5-D#5-E5-D#5-E5-B4-D5-C5-A4 + left hand arpeggios
  const notes = [];
  const seqR = [
    [0.0, 0.45, 76, 5], [0.5, 0.45, 75, 4], [1.0, 0.45, 76, 5], [1.5, 0.45, 75, 4],
    [2.0, 0.45, 76, 5], [2.5, 0.45, 71, 2], [3.0, 0.45, 74, 4], [3.5, 0.45, 72, 3],
    [4.0, 1.35, 69, 1],
    [5.5, 0.45, 60, 1], [6.0, 0.45, 64, 2], [6.5, 0.45, 69, 4], [7.0, 1.35, 71, 5],
    [8.5, 0.45, 64, 1], [9.0, 0.45, 68, 2], [9.5, 0.45, 71, 4], [10.0, 1.35, 72, 5],
    [11.5, 0.45, 64, 1],
    [12.0, 0.45, 76, 5], [12.5, 0.45, 75, 4], [13.0, 0.45, 76, 5], [13.5, 0.45, 75, 4],
    [14.0, 0.45, 76, 5], [14.5, 0.45, 71, 2], [15.0, 0.45, 74, 4], [15.5, 0.45, 72, 3],
    [16.0, 1.45, 69, 1]
  ];
  seqR.forEach(([beat, dur, midi, finger]) => {
    notes.push({ beat, dur, midi, hand: 'R', finger, vel: 0.80 });
  });
  const seqL = [
    [4.0, 0.48, 45, 5], [4.5, 0.48, 52, 2], [5.0, 0.48, 57, 1],
    [7.0, 0.48, 40, 5], [7.5, 0.48, 47, 2], [8.0, 0.48, 56, 1],
    [10.0, 0.48, 45, 5], [10.5, 0.48, 52, 2], [11.0, 0.48, 57, 1],
    [16.0, 0.55, 45, 5], [16.5, 0.55, 52, 2], [17.0, 0.85, 57, 1]
  ];
  seqL.forEach(([beat, dur, midi, finger]) => {
    notes.push({ beat, dur, midi, hand: 'L', finger, vel: 0.66 });
  });
  return { lengthBeats: 18.5, notes };
}

function buildCanonFlow() {
  // Pachelbel Canon chord progression in C major (C - G - Am - Em - F - C - F - G)
  const prog = [
    { bass: [48, 52, 55, 60], mel: [[76, 5], [72, 3], [74, 4], [76, 5]] },
    { bass: [43, 47, 50, 55], mel: [[74, 4], [71, 2], [72, 3], [74, 4]] },
    { bass: [45, 48, 52, 57], mel: [[72, 3], [69, 1], [71, 2], [72, 3]] },
    { bass: [40, 43, 47, 52], mel: [[71, 3], [67, 1], [69, 2], [71, 3]] },
    { bass: [41, 45, 48, 53], mel: [[69, 2], [65, 1], [67, 2], [69, 3]] },
    { bass: [48, 52, 55, 60], mel: [[67, 2], [64, 1], [67, 2], [72, 5]] },
    { bass: [41, 45, 48, 53], mel: [[69, 2], [72, 4], [74, 5], [72, 4]] },
    { bass: [43, 47, 50, 55], mel: [[71, 3], [74, 5], [72, 4], [71, 3]] }
  ];
  const notes = [];
  let b = 0;
  const lf = [5, 3, 2, 1];
  prog.forEach((bar) => {
    bar.bass.forEach((m, i) => {
      notes.push({ beat: b + i * 0.5, dur: 0.72, midi: m, hand: 'L', finger: lf[i], vel: 0.66 });
    });
    bar.mel.forEach(([m, f], i) => {
      notes.push({ beat: b + i * 0.5, dur: 0.55, midi: m, hand: 'R', finger: f, vel: 0.80 });
    });
    b += 2.0;
  });
  return { lengthBeats: b + 0.5, notes };
}

function buildHeroicAnime() {
  // Energetic RPG / Anime piano theme in D minor / F major
  const notes = [];
  const bars = [
    // Dm
    { lh: [[38, 5], [45, 2], [50, 1]], rh: [[69, 4, 0], [65, 2, 0.5], [69, 4, 1.0], [72, 5, 1.5], [74, 5, 2.0], [72, 4, 2.5], [69, 3, 3.0], [65, 1, 3.5]] },
    // Bb
    { lh: [[46, 5], [53, 2], [58, 1]], rh: [[70, 4, 0], [69, 3, 0.5], [65, 1, 1.0], [69, 3, 1.5], [70, 4, 2.0], [74, 5, 2.5], [72, 4, 3.0], [70, 3, 3.5]] },
    // C
    { lh: [[48, 5], [55, 2], [60, 1]], rh: [[72, 3, 0], [74, 4, 0.5], [76, 5, 1.0], [72, 3, 1.5], [74, 4, 2.0], [72, 3, 2.5], [67, 1, 3.0], [72, 4, 3.5]] },
    // A7 -> Dm resolve
    { lh: [[45, 5], [52, 2], [57, 1]], rh: [[73, 4, 0], [69, 2, 0.5], [73, 4, 1.0], [76, 5, 1.5], [74, 5, 2.0], [69, 3, 2.5], [65, 2, 3.0], [62, 1, 3.5]] }
  ];
  let b = 0;
  bars.forEach((bar) => {
    // Rhythmic left-hand chord pulse
    [0, 1.5, 2.0, 3.0].forEach((off, idx) => {
      bar.lh.forEach(([m, f]) => {
        notes.push({ beat: b + off, dur: idx === 0 || idx === 2 ? 1.1 : 0.45, midi: m, hand: 'L', finger: f, vel: 0.72 });
      });
    });
    bar.rh.forEach(([m, f, off]) => {
      notes.push({ beat: b + off, dur: 0.44, midi: m, hand: 'R', finger: f, vel: 0.86 });
    });
    b += 4.0;
  });
  return { lengthBeats: b, notes };
}

export const PIANO_SONGS = {
  FingerExercise: {
    name: '5-Finger Scale & Arpeggio',
    defaultBpm: 108,
    ...buildFingerExercise()
  },
  Twinkle: {
    name: 'Twinkle Mozart Variations',
    defaultBpm: 112,
    ...buildTwinkle()
  },
  FurElise: {
    name: 'Für Elise Motif',
    defaultBpm: 118,
    ...buildFurElise()
  },
  CanonFlow: {
    name: 'Canon Arpeggio Flow',
    defaultBpm: 96,
    ...buildCanonFlow()
  },
  HeroicAnime: {
    name: 'Anime RPG Heroic Theme',
    defaultBpm: 126,
    ...buildHeroicAnime()
  }
};
