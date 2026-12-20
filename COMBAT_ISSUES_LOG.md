# Combat & Anim Studio Issues Log

บันทึกปัญหา สาเหตุ แนวทางแก้ไข และจุดที่ควรติดตามต่อในโปรเจกต์ `toram-engine` (อัปเดตล่าสุดที่ commit `dfa4cdb`)

---

## 1. ปัญหาที่แก้ไขเรียบร้อยแล้ว (Resolved)

| # | ปัญหา | สาเหตุ (Root Cause) | การแก้ไข | ไฟล์ที่เกี่ยวข้อง |
|---|---|---|---|---|
| 1 | ฟันครั้งเดียวแล้วลายซ้อน 2–4 ชั้น ดูรกตาลาย | `spawnCrescentSlash` สร้าง `slot2` / `slot3` echo shells ซ้อน และ `dispatchMoveHit` เรียก `spawnSlashArc` เดิมซ้ำอีก 14 จุด | บังคับ **1 Hit = 1 Crescent**, ปิด `spawnSlashArc` เดิมเมื่อมี crescent ทำงานอยู่, ลด `sparkCount` เหลือ `2 / 3 / 5` | `src/game/18_combat_vfx.js` |
| 2 | Hitbox ไม่ตรงกับวงฟันที่ตาเห็น / Multi-Hit ทับค่ากัน | ใช้ `hit.range` แยกจากวงฟัน และแผนเดิมจะเก็บ `_lastSlashArc` ตัวเดียวซึ่งจะโดนเขียนทับในท่า Multi-Hit | เปลี่ยนเป็น `_liveSlashArcs[si]` เช็กคู่ `stage` + `moveSeq`, ใช้ `range = effRadius * 0.96` โดยคงทิศกระเด็น (`dirX/dirZ`) และ `dot` อ้างอิงจากตัวละคร | `src/game/18_combat_vfx.js` |
| 3 | ยืนชิดหุ่น (`0.09–0.80m`) แล้วขึ้น `MISS 5-zone` | เช็กชนเฉพาะเฟรมเดียวที่ `atkU >= hit.u` และเช็กเฉพาะปลายดาบ (`tip -> tip`) ซึ่งอ้อมเลยตัวหุ่นระยะประชิด | เพิ่ม **swept tip-arc + full-blade radial sweep** (`shoulder -> arc tip`) ช่วง `[hit.u - 0.14, hit.u + 0.16]` | `src/game/18_combat_vfx.js` |
| 4 | Hitbox ดาบบางเกินไป เล่นจริงฟันวืดง่าย | ใช้รัศมี cylinder ดิบโดยไม่เผื่อความหนาระดับเกมแอ็กชัน | เพิ่ม `BLADE_HIT_PAD = 0.18m` (เผื่อรัศมี `+0.18m`, ความสูง `±0.08m`) ซิงค์ 1:1 ทั้งเกมจริงและ Anim Studio | `src/game/18_combat_vfx.js`, `src/anim_studio/studio_engine.js` |
| 5 | Hitbox วงกลมกินพื้นที่ข้างหลัง แต่ด้านหน้าสั้น | วงกลมมีศูนย์กลางใกล้ตัวละครเกินไป | ปรับเป็น **วงรีพุ่งไปข้างหน้า**: `ellFwdBias = 0.92`, `rFwd = range * 1.18`, `rSide = range * 0.78` (ท่าหมุน `spin`/`whirlwind` คงเป็นวงกลม) | `src/game/18_combat_vfx.js`, `src/anim_studio/studio_engine.js` |
| 6 | Move 1 (`R-Kesa Solo`) ฟันไม่โดน / หลุดซ้าย / เล็งหัวสูงเกิน | คีย์เฟรมเดิมบิดตัวมากเกิน (`mid = (1.36, 0.49, -0.26)` หลังตัว / รอบถัดมา `midX = +0.86m` หลุดซ้าย) และเปิดคอมโบด้วยการฟันหัวซึ่งเล็งยาก | ปรับเป็นท่าฟันเฉียงกว้างระดับอก **`31.6°`** (`start=(-1.12, 1.65, 0.78)` → `mid=(+0.14, 0.81, +1.60)` → `end=(+1.24, 0.89, +0.79)`, `AlignDeg = 0.0°`) | `src/engine/00f_keyframe_clips.js`, `src/game/18_combat_vfx.js` |
| 7 | Move 8 (`Grand Outward X-Scissors`) beat 1 สั้นไปหน่อย | `midZ = 1.02m` สั้นกว่าระยะหุ่น `1.55m` | ดึง beat 1 พุ่งเข้ากลางตัว (`mid = (-0.48, 0.50, +1.42)`, `CL OK y=1.62m`, `AlignDeg = 0.0°`) | `src/engine/00f_keyframe_clips.js`, `src/game/18_combat_vfx.js` |
| 8 | Move 11 (`Rising Twin-Fang`) ขึ้น `CL HIGH/LOW y=2.13m` | `leapY` และ `aRRx` สูงเกินหัวหุ่น (`1.72m`) | กดมุมลงมาให้อยู่ในระยะหุ่น (`CL OK y=1.71m`, `12/12 | 0 failures`) | `src/engine/00f_keyframe_clips.js`, `src/game/18_combat_vfx.js` |
| 9 | ล็อกเป้าไกลแล้วกดตีฟันอากาศ | Move 1 ไม่มีระบบพุ่งเข้าหาเป้าหมาย (gap-closer) | เพิ่ม **Move 1 Gap-Closer Lunge** พุ่งเข้าหาเป้าที่ล็อกอยู่ทุกจุดที่ไกลกว่า `2.1m` (จำกัดระยะพุ่งสูงสุด `4.2m`, หยุดห่าง `1.45m`), **คูลดาวน์ `2.0s` ไม่ทำงานถ้ายืนใกล้** | `src/engine/04_input_camera.js` |
| 10 | ปุ่มค้างเดินไปเอง | `keys[e.code] = true` ทำงานแม้กด `Ctrl`/`Alt`/`Meta` และไม่มีตัวเคลียร์บน `visibilitychange` / `pagehide` / `pointerlockchange` / `focusin` | เพิ่ม `clearKeysOnly()` / `clearAllInputs()` กันคีย์ลัดระบบและผูกครบทุกอีเวนต์ | `src/engine/04_input_camera.js` |
| 11 | ไม่มีเครื่องมือตรวจ Hitbox / จุดวืดในเกมและ Studio | แก้ท่าจากความรู้สึกแทนข้อมูลจริง | เพิ่ม **Hitbox Debug `[B]`** ในเกมจริง และ **Vertical Centerline Spine (`CL OK / HIGH-LOW / WHIFF`)** ใน Anim Studio | `src/game/18_combat_vfx.js`, `anim_studio.html` |

---

## 2. ปัญหาและจุดปรับปรุงที่ควรติดตามต่อ (Open / Backlog)

- [ ] **Move 8 (`Grand Outward X-Scissors`) มุมคมดาบ (`Hasuji`)**: ช่วงโดน `LEGS` ยังขึ้น **`82° SLAP`** (ดาเมจเบา `15 dmg`) ควรปรับ `swordRoll` / `swordRollL` ให้ฟันเข้า **`EDGE`** (`≤ 30°`)
- [ ] **ตัวตรวจ `CL` (Centerline Spine) ใน `anim_studio.html`**: ปัจจุบันเช็กทั้งคลิป `0..1` ทำให้ Move 1 บางครั้งจับช่วงง้างดาบด้านบนมาโชว์ `CL HIGH/LOW` แทนช่วง **`ACTIVE`** อย่างเดียว — ควรกรองเฉพาะช่วง `windupEnd..followEnd`
- [ ] **Move 2 / Move 6 (`midZ`)**: จากผลสแกน `sampleBeat` ควรตรวจยืนยันซ้ำใน Anim Studio ว่าจังหวะฟันจริงโดนเป้า `TORSO` ที่ `1.55m` ชัดเจนทุกจังหวะ
- [ ] **ค่าเริ่มต้น `HITBOX [B]` ก่อนปล่อยเล่นจริง**: ตอนนี้ตั้งเปิดไว้ (`window.__HITBOX_DEBUG__ = true`) เพื่อช่วยดีบัก — เมื่อจูนคอมแบทจบควรเปลี่ยนเป็น `false` (กด `[B]` เปิดได้เหมือนเดิม)
- [ ] **Browser Cache ตอนทดสอบ**: บางครั้งแท็บเกมจำไฟล์เก่าใน cache ทำให้เห็น hitbox แบบเก่า — เวลาเทสหลัง build ควรใช้ Hard Reload (`Ctrl + Shift + R`) หรือ `?v=N`
- [ ] **โฟลเดอร์ untracked `vfx_renders/`**: ยังไม่ได้ commit เข้า repo (เก็บไว้พิจารณาว่าจะเพิ่มใน `.gitignore` หรือลบทิ้ง)

---

## 3. คำสั่งตรวจสอบมาตรฐานหลังแก้ไข

```powershell
Set-Location 'C:\Users\XRAY\.gemini\antigravity\scratch\toram-engine'
node tools/build.mjs
node tools/build.mjs --check
node tools/calibrate_slash_planes.mjs
node --check src/anim_studio/studio_engine.js
```
