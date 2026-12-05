import { spawn } from 'node:child_process';
import { rename, rm, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gifProfiles } from './demo-plan.ts';

const xLimit = 512_000_000;
const idealSize = 15_000_000;
const gifLimit = 8_000_000;
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';

function ffmpegRun(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let error = '';
    child.stderr.on('data', chunk => { error = (error + chunk).slice(-4096); });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with status ${code}: ${error.trim()}`));
    });
  });
}

export async function outputSize(path) {
  const { size } = await stat(path);
  console.log(`${path} · ${(size / 1_000_000).toFixed(2)} MB`);
  return size;
}

export async function exportDemo(raw, demoDir, root, capturedSeconds, { minimum, maximum, posterSeconds }) {
  try {
    await ffmpegRun(['-version']);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    console.warn('FFmpeg was not found. The raw WebM is ready.');
    console.warn('Install FFmpeg and add it to PATH, or set FFMPEG_PATH to its executable. https://ffmpeg.org/download.html');
    return;
  }

  const ratio = Math.min(1, maximum / capturedSeconds);
  if (ratio < 1) console.log(`Tightening a ${capturedSeconds.toFixed(1)}s take to fit the ${maximum}s export window.`);
  const playback = ratio < 1 ? `setpts=${ratio.toFixed(8)}*PTS,` : '';
  const timing = `${playback}tpad=stop_mode=clone:stop_duration=0.2,trim=duration=${Math.max(minimum, Math.min(maximum, capturedSeconds)).toFixed(3)}`;
  const source = ['-hide_banner', '-loglevel', 'error', '-y', '-filter_threads', '2', '-filter_complex_threads', '2', '-i', raw];
  const mp4 = ['-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', '-an'];
  const landscape = resolve(demoDir, 'devworld-x-16x9.mp4');
  const square = resolve(demoDir, 'devworld-x-square.mp4');
  const poster = resolve(demoDir, 'poster.png');
  const gif = resolve(root, 'docs/demo.gif');
  await ffmpegRun([...source, '-vf', `${timing},fps=30,scale=1280:720:flags=lanczos,setsar=1`, ...mp4, landscape]);
  const squareGraph = `[0:v]${timing},fps=30,split=2[fill][main];` +
    '[fill]scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080,setsar=1,boxblur=24:3[back];' +
    '[main]scale=1080:-2:flags=lanczos,setsar=1[front];[back][front]overlay=(W-w)/2:(H-h)/2[out]';
  await ffmpegRun([...source, '-filter_complex', squareGraph, '-map', '[out]', ...mp4, square]);
  await ffmpegRun(['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(posterSeconds), '-i', landscape, '-frames:v', '1',
    '-vf', 'scale=1200:675:flags=lanczos', '-update', '1', poster]);

  const trial = resolve(demoDir, 'demo-preview.gif');
  try {
    let fits = false;
    for (const { width, fps } of gifProfiles) {
      const gifGraph = `[0:v]${timing},fps=${fps},scale=${width}:-1:flags=lanczos,split[frames][colors];` +
        '[colors]palettegen=stats_mode=diff[palette];[frames][palette]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle[out]';
      await ffmpegRun([...source, '-filter_complex', gifGraph, '-map', '[out]', '-an', '-loop', '0', trial]);
      const { size } = await stat(trial);
      if (size < gifLimit) {
        await rename(trial, gif);
        console.log(`GIF encoded at ${width}px and ${fps} fps.`);
        fits = true;
        break;
      }
      console.log(`GIF at ${width}px/${fps}fps is over 8 MB. Reducing frame rate or width.`);
    }
    if (!fits) throw new Error('The GIF could not fit the 8 MB limit. The raw recording and MP4s are available.');
  } finally {
    await rm(trial, { force: true });
  }

  for (const video of [landscape, square]) {
    const size = await outputSize(video);
    if (size >= xLimit) throw new Error(`${video} exceeds the 512 MB X upload limit.`);
    console.log(size < idealSize ? '  Under the 512 MB X limit and the 15 MB target.' : '  Under the 512 MB X limit, above the 15 MB target.');
  }
  await outputSize(gif);
  console.log('  Under the 8 MB GIF target.');
  await outputSize(poster);
}
