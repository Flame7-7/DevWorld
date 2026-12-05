import { createCanvas } from '@napi-rs/canvas';
import { artHeight, artWidth, drawRoomBase, drawRoomObjects } from '../client/art.ts';
import { githubRoomPath, roomAppearance, type Room } from '../shared/world.ts';
import { hashSeed } from '../shared/random.ts';
import { inactivityDays } from '../shared/layout.ts';
import { cityLanguage } from '../shared/city.ts';

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value: string) => value.replace(/[&<>"']/g, character => escapes[character]);

export function roomCard(origin: string, room: Room) {
  const login = room.id.slice('github-'.length);
  const projects = room.projects.length;
  const stats = room.metrics ? ` · ${room.metrics.stars.toLocaleString('en-US')} GitHub stars` : '';
  return {
    title: `@${room.profile?.login ?? login}’s DevWorld room`,
    description: `${cityLanguage(room)} district · ${projects} ${projects === 1 ? 'project' : 'projects'}${stats}. Walk through this pixel room on DevWorld.`,
    imageUrl: `${origin}/og/${encodeURIComponent(login)}.png`,
    roomUrl: `${origin}${githubRoomPath(login)}`,
  };
}

export function socialHead(origin: string, login: string) {
  const title = `@${login}’s DevWorld room`;
  const description = 'Walk through a pixel room built from this GitHub profile.';
  const url = `${origin}${githubRoomPath(login)}`;
  const image = `${origin}/og/${encodeURIComponent(login)}.png`;
  const openGraph = { title, description, url, image, 'image:width': '1200', 'image:height': '630', type: 'website' };
  const twitter = { card: 'summary_large_image', title, description, image };
  return `<link rel="canonical" href="${escape(url)}">` +
    Object.entries(openGraph).map(([key, value]) => `<meta property="og:${key}" content="${escape(value)}">`).join('') +
    Object.entries(twitter).map(([key, value]) => `<meta name="twitter:${key}" content="${escape(value)}">`).join('');
}

export function badge(online: number) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="268" height="34" viewBox="0 0 268 34" role="img" aria-label="Visit my DevWorld room · ${online} online"><rect width="268" height="34" rx="5" fill="#21172e"/><path d="M11 12h6v6h-6zm7 6h6v6h-6z" fill="#ffb94f"/><text x="32" y="22" fill="#fff0d4" font-family="monospace" font-size="12">Visit my DevWorld room</text><circle cx="204" cy="17" r="3" fill="#82dbac"/><text x="213" y="22" fill="#b4edca" font-family="monospace" font-size="11">${online} online</text></svg>`;
}

export function rarityLine(room: Room, rooms: Room[]) {
  const peers = rooms.filter(candidate => candidate.builtAt && candidate.metrics);
  if (!room.metrics || peers.length < 2) return 'Rarity pending · more rooms needed';
  const rank = 1 + peers.filter(candidate => candidate.metrics!.stars > room.metrics!.stars).length;
  return `Top ${Math.ceil(rank * 100 / peers.length)}% by stars · ${peers.length} rooms`;
}

export function roastLine(room: Room, now = Date.now()) {
  const metrics = room.metrics;
  if (!metrics) return 'The furniture declined to comment.';
  const days = inactivityDays(metrics, now);
  if (days !== null && days >= 30) return 'The cobwebs have been promoted to maintainers.';
  if (metrics.stars >= 1000 && (metrics.streak ?? 0) < 2) return 'The trophies are doing most of the work.';
  if ((metrics.streak ?? 0) >= 100) return 'The neon sign has never met a weekend.';
  if (!room.projects.length) return 'The empty shelves are a deliberate design choice.';
  if (metrics.followers > metrics.stars) return 'The chairs are ready. The applause is pending.';
  const lines = ['The room has a plan. The side projects have several.', 'The desk is tidy. The backlog has declined to comment.', 'The plants passed code review. The lamps are waiting.'];
  return lines[hashSeed(room.id) % lines.length];
}

export function drawShareCard(room: Room, options: { rarity?: string; roast?: string; neighbors?: number } = {}) {
  const scene = createCanvas(artWidth, artHeight);
  const ctx = scene.getContext('2d') as unknown as CanvasRenderingContext2D;
  const theme = roomAppearance(room);
  drawRoomBase(ctx, theme, room.layout, room.metrics);
  drawRoomObjects(ctx, theme, room.projects.length, 0, null, [], room.layout);

  const cover = createCanvas(1200, 630);
  const art = cover.getContext('2d');
  art.fillStyle = '#130f1c'; art.fillRect(0, 0, 1200, 630);
  const wash = art.createRadialGradient(826, 303, 40, 826, 303, 452);
  wash.addColorStop(0, '#483355'); wash.addColorStop(1, '#130f1c');
  art.fillStyle = wash; art.fillRect(0, 0, 1200, 630);
  art.fillStyle = '#72587d';
  for (let x = 460; x < 1180; x += 23) for (let y = 52; y < 595; y += 23) if ((x * 3 + y) % 7 < 2) art.fillRect(x, y, 2, 2);
  art.imageSmoothingEnabled = false;
  art.drawImage(scene, 409, 50, 774, 500);
  art.fillStyle = '#ffbf61'; art.font = 'bold 24px monospace'; art.fillText(options.roast ? 'DEVWORLD / ROAST' : 'DEVWORLD', 60, 76);
  art.fillStyle = '#fff0dc'; art.font = 'bold 66px sans-serif'; art.fillText(`@${room.profile?.login ?? 'guest'}`, 60, 243, 410);
  art.font = '28px sans-serif'; art.fillStyle = '#d9c7e7'; art.fillText(room.metrics?.languages[0] ?? 'GitHub room', 62, 296, 390);
  const { streak, source } = room.metrics ?? {};
  art.font = '21px monospace';
  const lines: string[] = [];
  if (options.roast) {
    let line = '';
    for (const word of options.roast.split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && art.measureText(candidate).width > 390) { lines.push(line); line = word; }
      else line = candidate;
    }
    if (line) lines.push(line);
  } else {
    lines.push(streak == null ? 'Streak unavailable' : `${streak}d ${source === 'calendar' ? 'public commit' : 'public push'} streak`);
    if (options.rarity) lines.push(options.rarity);
  }
  lines.forEach((line, index) => art.fillText(line, 62, 344 + 25 * index, 410));
  art.fillStyle = '#ffbf61'; art.fillRect(61, 427, 285, 64);
  art.fillStyle = '#22142b'; art.font = 'bold 25px sans-serif'; art.fillText('Visit my room', 85, 466);
  art.fillStyle = '#d0badc'; art.font = '20px monospace'; art.fillText(`/u/${room.profile?.login.toLowerCase() ?? 'guest'}`, 61, 564, 410);
  const { neighbors } = options;
  const neighborhood = neighbors === undefined ? 'Neighbors unavailable' : `${neighbors} ${neighbors === 1 ? 'neighbor' : 'neighbors'}`;
  art.textAlign = 'right';
  art.fillText(`${cityLanguage(room)} district · ${neighborhood}`, 1139, 564, 610);
  return cover.toBuffer('image/png');
}

export function discoverRooms(rooms: Room[], now = Date.now()) {
  const day = Math.floor(now / 86_400_000);
  const generated = rooms.filter(room => room.builtAt && room.profile).sort((a, b) => b.builtAt! - a.builtAt! || a.id.localeCompare(b.id));
  const existing = generated.filter(room => room.builtAt! < day * 86_400_000);
  const featured = existing.length ? [...existing].sort((a, b) => hashSeed(`${day}:${a.id}`) - hashSeed(`${day}:${b.id}`) || a.id.localeCompare(b.id))[0] : generated.at(-1);
  const card = (room: Room) => ({ login: room.id.slice('github-'.length), name: room.name, language: room.metrics?.languages[0] ?? null });
  return { featured: featured ? card(featured) : null, recent: generated.slice(0, 5).map(card) };
}
