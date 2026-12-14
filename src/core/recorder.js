import { SFX } from './audio.js';
import { showToast } from '../ui/hud.js';
import { renderer, targetMaxPR } from './scene.js';

// 3B. 60 FPS GAMEPLAY VIDEO RECORDER (Canvas 60 FPS + Web Audio SFX)
// =========================================================================
export function initGameplayRecorder() {
  const btnRec = document.getElementById('btn-rec');
  const recDot = document.getElementById('rec-dot');
  const recLabel = document.getElementById('rec-label');
  const modal = document.getElementById('rec-preview-modal');
  const previewVid = document.getElementById('rec-preview-video');
  const btnDl = document.getElementById('btn-rec-download');
  const btnShare = document.getElementById('btn-rec-share');
  const btnClose = document.getElementById('btn-rec-close');
  const recMeta = document.getElementById('rec-meta');
  if (!btnRec) return;

  let recorder = null;
  let chunks = [];
  let isRecording = false;
  let recStartTime = 0;
  let timerInterval = null;
  let lastBlobUrl = null;
  let lastBlob = null;
  let lastFileName = 'toram_60fps.webm';
  let lastMime = 'video/webm';
  let activeMime = 'video/webm';

  function pickSupportedMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    // Prioritize hardware-accelerated H.264 & fast VP8 BEFORE CPU-heavy VP9 to prevent gameplay lag!
    const candidates = [
      'video/webm;codecs=h264,opus',
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    for (const m of candidates) {
      try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (_) {}
    }
    return '';
  }

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function setRecordingUI(active) {
    if (active) {
      btnRec.classList.remove('opacity-65', 'border-white/20', 'bg-black/45');
      btnRec.classList.add('opacity-100', 'border-red-500/80', 'bg-red-950/75', 'text-red-100');
      recDot.classList.add('rec-dot-live');
      recLabel.textContent = '00:00 · 60FPS';
    } else {
      btnRec.classList.add('opacity-65', 'border-white/20', 'bg-black/45');
      btnRec.classList.remove('opacity-100', 'border-red-500/80', 'bg-red-950/75', 'text-red-100');
      recDot.classList.remove('rec-dot-live');
      recLabel.textContent = 'REC 60';
    }
  }

  function startRecording() {
    SFX.unlock();
    if (typeof renderer.domElement.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      showToast('เบราว์เซอร์นี้ไม่รองรับการอัดวิดีโอ Canvas', 2400);
      return;
    }
    try {
      // Temporarily lower pixelRatio to 1.0 during recording (4x faster GPU->CPU capture on mobile/Retina = smooth 60 FPS!)
      const prevPR = renderer.getPixelRatio();
      if (prevPR > 1.0) {
        renderer.setPixelRatio(1.0);
        renderer.setSize(window.innerWidth, window.innerHeight, false);
      }
      const canvasStream = renderer.domElement.captureStream(60);
      const tracks = [...canvasStream.getVideoTracks()];
      if (SFX.recDest && SFX.recDest.stream) {
        tracks.push(...SFX.recDest.stream.getAudioTracks());
      }
      const combinedStream = new MediaStream(tracks);
      activeMime = pickSupportedMime();
      const opts = { videoBitsPerSecond: 3800000 };
      if (activeMime) opts.mimeType = activeMime;
      recorder = new MediaRecorder(combinedStream, opts);
      chunks = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
        // Restore crisp native pixelRatio immediately after recording stops
        const restorePR = Math.min(window.devicePixelRatio || 1, targetMaxPR);
        renderer.setPixelRatio(restorePR);
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        setRecordingUI(false);
        isRecording = false;
        if (chunks.length === 0) return;
        const finalMime = (recorder && recorder.mimeType) || activeMime || 'video/webm';
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunks, { type: finalMime });
        if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
        lastBlob = blob;
        lastMime = finalMime;
        lastBlobUrl = URL.createObjectURL(blob);
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        lastFileName = `toram_60fps_${stamp}.${ext}`;
        if (recMeta) {
          const mb = (blob.size / (1024 * 1024)).toFixed(2);
          const dur = formatSec((performance.now() - recStartTime) / 1000);
          recMeta.textContent = `${renderer.domElement.width}×${renderer.domElement.height} · ${dur} · ${mb} MB`;
        }
        if (previewVid && modal) {
          previewVid.src = lastBlobUrl;
          modal.classList.remove('hidden');
        }
        showToast('เรนเดอร์วิดีโอ 60 FPS เสร็จแล้ว!', 2200);
      };
      recorder.start(1000);
      isRecording = true;
      recStartTime = performance.now();
      setRecordingUI(true);
      timerInterval = setInterval(() => {
        recLabel.textContent = formatSec((performance.now() - recStartTime) / 1000) + ' · 60FPS';
      }, 250);
      showToast('กำลังอัดวิดีโอ 60 FPS...', 1400);
    } catch (err) {
      console.error('Recorder error:', err);
      showToast('เริ่มอัดวิดีโอไม่สำเร็จ', 2000);
    }
  }

  function stopRecording() {
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  }

  btnRec.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isRecording) stopRecording();
    else startRecording();
  });

  async function shareRecordedVideo() {
    if (!lastBlob) return false;
    try {
      const file = new File([lastBlob], lastFileName, { type: lastMime });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        await navigator.share({ files: [file], title: lastFileName });
        showToast('แชร์/บันทึกวิดีโอแล้ว!', 1800);
        return true;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return true;
    }
    return false;
  }

  async function downloadRecordedVideo() {
    if (!lastBlob || !lastBlobUrl) return;
    // 1) Try File System Access API (Desktop Chromium)
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const ext = lastFileName.endsWith('.mp4') ? '.mp4' : '.webm';
        const handle = await window.showSaveFilePicker({
          suggestedName: lastFileName,
          types: [{ description: 'Gameplay Video', accept: { [lastMime.split(';')[0]]: [ext] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(lastBlob);
        await writable.close();
        showToast('บันทึกวิดีโอเรียบร้อย!', 2000);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    // 2) On mobile/Android where iframe <a download> is often blocked, try native Share/Save Sheet first!
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (isMobile) {
      const shared = await shareRecordedVideo();
      if (shared) return;
    }
    // 3) Standard <a download> trigger
    try {
      const a = document.createElement('a');
      a.href = lastBlobUrl;
      a.download = lastFileName;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('เริ่มดาวน์โหลดแล้ว (หากแอปบล็อก ให้กดปุ่ม ⋮ มุมขวาล่างของวิดีโอ)', 3200);
    } catch (_) {
      // 4) Final fallback: open blob in new tab so browser native save can grab it
      try { window.open(lastBlobUrl, '_blank'); } catch (__) {}
    }
  }

  if (modal) {
    modal.addEventListener('pointerdown', (e) => e.stopPropagation());
    modal.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
  }
  if (btnShare) {
    btnShare.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await shareRecordedVideo();
      if (!ok) downloadRecordedVideo();
    });
  }
  if (btnDl) {
    btnDl.addEventListener('click', (e) => {
      e.stopPropagation();
      downloadRecordedVideo();
    });
  }
  if (btnClose && modal && previewVid) {
    btnClose.addEventListener('click', (e) => {
      e.stopPropagation();
      previewVid.pause();
      modal.classList.add('hidden');
    });
  }
}
