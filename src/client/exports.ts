import { replayDuration } from '../shared/replay.ts';

function stampedRoom(source: HTMLCanvasElement, url: string) {
  const canvas = document.createElement('canvas');
  canvas.width = source.width * 2;
  canvas.height = source.height * 2 + 40;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  function draw() {
    const background = ctx.createRadialGradient(canvas.width / 2, canvas.height / 2, 24, canvas.width / 2, canvas.height / 2, 440);
    background.addColorStop(0, '#4d3960'); background.addColorStop(1, '#1a1426');
    ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, source.height * 2);
    ctx.fillStyle = '#130f1c'; ctx.fillRect(0, canvas.height - 40, canvas.width, 40);
    ctx.fillStyle = '#ffbf61'; ctx.font = 'bold 17px monospace'; ctx.fillText('DEVWORLD', 20, canvas.height - 15);
    ctx.fillStyle = '#f6e9ff'; ctx.font = '17px monospace'; ctx.fillText(url, 142, canvas.height - 15, canvas.width - 162);
  }
  draw();
  return { canvas, draw };
}

function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 20_000);
}

export async function exportPNG(source: HTMLCanvasElement, url: string, id: string) {
  const { canvas } = stampedRoom(source, url);
  const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('The room PNG could not be created.');
  download(png, `devworld-${id}.png`);
}

export async function recordRoom(source: HTMLCanvasElement, url: string, id: string, countdown: (value: number) => void, render?: (elapsed: number) => void) {
  const mimeType = typeof MediaRecorder !== 'undefined' && ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType || !source.captureStream) throw new Error('WebM recording is unavailable in this browser.');
  render?.(0);
  const { canvas, draw } = stampedRoom(source, url);
  const stream = canvas.captureStream(30);
  let frame = 0;
  let stop: number | undefined;
  try {
    const recorder = new MediaRecorder(stream, { mimeType });
    const parts: Blob[] = [];
    const output = await new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      recorder.onerror = () => reject(new Error('The recording could not be saved.'));
      recorder.onstop = () => resolve(new Blob(parts, { type: 'video/webm' }));
      recorder.start();
      const start = performance.now();
      const end = start + replayDuration;
      let remaining = replayDuration / 1000;
      countdown(remaining);
      function paint(now: number) {
        render?.(now - start);
        draw();
        const next = Math.max(1, Math.ceil((end - now) / 1000));
        if (remaining !== next) { remaining = next; countdown(next); }
        frame = requestAnimationFrame(paint);
      }
      frame = requestAnimationFrame(paint);
      stop = window.setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); }, replayDuration);
    });
    if (!output.size) throw new Error('The recording was empty.');
    download(output, `devworld-${id}.webm`);
  } finally {
    cancelAnimationFrame(frame);
    window.clearTimeout(stop);
    stream.getTracks().forEach(track => track.stop());
    countdown(0);
  }
}

