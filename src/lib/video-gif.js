// gifenc 1.0.3，随扩展打包的 npm 原始源码和 MIT 许可见 ./gifenc/。
import { GIFEncoder, quantize, applyPalette } from './gifenc/index.js';

function waitFor(video, event, start) {
  return new Promise((resolve, reject) => {
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error(video.error?.message || 'gif-decode-failed')); };
    const timer = setTimeout(fail, 15000);
    function cleanup() {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener('error', fail);
    }
    video.addEventListener(event, done);
    video.addEventListener('error', fail);
    try { start(); } catch (e) { cleanup(); reject(e); }
  });
}

// X 的 animated_gif 以 MP4 分发。离屏文档中逐帧定位，不依赖后台播放或屏幕刷新。
export async function videoToGif(blob) {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(blob);
  try {
    await waitFor(video, 'loadeddata', () => { video.src = url; });
    const { duration, videoWidth: w, videoHeight: h } = video;
    if (!w || !h || !Number.isFinite(duration) || duration <= 0 || duration > 60) {
      throw new Error('invalid-gif-source');
    }
    // 最高 20 帧/秒。长动画限制总采样量，等比缩小大画面，保留完整时长。
    const frames = Math.min(400, Math.max(1, Math.round(duration * 20)));
    const scale = Math.min(1, 1920 / Math.max(w, h), Math.sqrt(80000000 / (frames * w * h)));
    const width = Math.max(1, Math.round(w * scale));
    const height = Math.max(1, Math.round(h * scale));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    const gif = GIFEncoder();
    let previous, start = 0;
    function flush(end) {
      const palette = quantize(previous, 256, { format: 'rgb444' });
      const pixels = applyPalette(previous, palette, 'rgb444');
      // GIF 以百分之一秒计时，对累计时间取整以免误差逐帧累积。
      gif.writeFrame(pixels, width, height, { palette, repeat: 0, delay: (end - start) * 10 });
      start = end;
    }
    for (let i = 0; i < frames; i++) {
      if (i) await waitFor(video, 'seeked', () => { video.currentTime = duration * i / frames; });
      ctx.drawImage(video, 0, 0, width, height);
      const { data } = ctx.getImageData(0, 0, width, height);
      // 低帧率素材常连续取得同一帧，合并其显示时间，避免重复编码。
      if (previous) {
        const a = new Uint32Array(previous.buffer), b = new Uint32Array(data.buffer);
        let j = 0;
        while (j < a.length && a[j] === b[j]) j++;
        if (j === a.length) continue;
        flush(Math.round(duration * 100 * i / frames));
      }
      previous = data;
    }
    flush(Math.max(2, Math.round(duration * 100)));
    gif.finish();
    return gif.bytesView();
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
