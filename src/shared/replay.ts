import { buildLayout, plantCount, seatCount, trophyCount, type RoomLayout, type RoomMetrics } from './layout.ts';
import { fallbackProp, languageProps } from './props/catalog.ts';
import type { Room } from './world.ts';

export type RoomObservation = Pick<RoomMetrics, 'stars' | 'followers' | 'streak' | 'commits'> & { year: number };
export type ReplayStage = { year: number; layout: RoomLayout; projectIndices: number[] };
export const replayDuration = 10_000;
const earliestYear = 2008;
const yearOf = (date?: number) => new Date(date ?? NaN).getUTCFullYear();
const validYear = (year: number | null | undefined, end: number): year is number =>
  typeof year === 'number' && Number.isInteger(year) && year >= earliestYear && year <= end;

function observation(metrics: RoomMetrics, year: number): RoomObservation {
  const { stars, followers, streak, commits } = metrics;
  return { year, stars, followers, streak, commits };
}

export function recordRoomObservation(previous: Room | undefined, metrics: RoomMetrics, now: number) {
  const year = yearOf(now);
  const years = new Map((previous?.observations ?? []).filter(entry => validYear(entry.year, year)).map(entry => [entry.year, entry]));
  const previousYear = yearOf(previous?.refreshedAt ?? previous?.builtAt);
  if (previous?.metrics && validYear(previousYear, year) && !years.has(previousYear)) {
    years.set(previousYear, observation(previous.metrics, previousYear));
  }
  years.set(year, observation(metrics, year));
  return [...years.values()].sort((a, b) => a.year - b.year);
}

export function replayStages(room: Room, now = Date.now()): ReplayStage[] {
  const end = yearOf(now);
  const joined = room.metrics?.joined;
  const creationYears = room.projects.map(project => yearOf(project.createdAt));
  const validCreation = creationYears.filter(year => validYear(year, end));
  const start = validYear(joined, end) ? joined : Math.min(end, ...validCreation);
  const projectYears = creationYears.map(year => validYear(year, end) ? Math.max(start, year) : end);
  const metrics: RoomMetrics = room.metrics ?? {
    joined: null, stars: 0, followers: 0, languages: [], commits: null, streak: null, source: 'unavailable',
  };
  const login = room.profile?.login ?? room.id;
  const currentLayout = room.layout ?? buildLayout(login, metrics, room.projects.length, now);
  const history = new Map((room.observations ?? []).filter(entry => validYear(entry.year, end)).map(entry => [entry.year, entry]));
  const lastMeasured = yearOf(room.refreshedAt ?? room.builtAt);
  if (room.metrics && validYear(lastMeasured, end) && !history.has(lastMeasured)) {
    history.set(lastMeasured, observation(room.metrics, lastMeasured));
  }
  const activityYear = yearOf(room.metrics?.lastActiveAt);
  const firstGrowth = Math.max(start, Math.min(end, ...validCreation, validYear(activityYear, end) ? activityYear : end));
  const languages = new Map<string, number>();
  for (const language of room.metrics?.languages ?? []) {
    const dated = room.languageYears && Object.hasOwn(room.languageYears, language) ? room.languageYears[language] : undefined;
    const year = validYear(dated, end) ? Math.max(start, dated) :
      Math.min(end, ...room.projects.flatMap((project, index) => project.language === language ? [projectYears[index]] : []));
    const spec = Object.hasOwn(languageProps, language) ? languageProps[language] : fallbackProp;
    languages.set(spec.kind, Math.min(year, languages.get(spec.kind) ?? end));
  }

  const stages: ReplayStage[] = [];
  let measured: RoomObservation | undefined;
  for (let year = start; year <= end; year++) {
    measured = history.get(year) ?? measured;
    const projectIndices = projectYears.flatMap((built, index) => built <= year ? [index] : []);
    if (year === end) { stages.push({ year, layout: currentLayout, projectIndices }); continue; }
    const plants = measured ? plantCount(measured) : Number(year >= firstGrowth);
    const seats = measured ? seatCount(measured.followers) : 0;
    const stars = measured?.stars ?? 0;
    const historicalLayout = measured && (
      plants > plantCount(metrics) || seats > seatCount(metrics.followers) ||
      (stars > 0 && metrics.stars === 0) || ((measured.streak ?? 0) >= 100 && (metrics.streak ?? 0) < 100)
    ) ? buildLayout(login, { ...metrics, ...measured }, room.projects.length, Date.UTC(year, 11, 31)) : currentLayout;
    let planted = 0, seated = 0;
    const props = historicalLayout.props.flatMap(prop => {
      switch (prop.kind) {
        case 'plant': return planted++ < plants ? [prop] : [];
        case 'seat': return seated++ < seats ? [prop] : [];
        case 'trophy': case 'gold-trophy': {
          const amount = trophyCount(stars);
          return amount ? [{ ...prop, kind: stars >= 1000 ? 'gold-trophy' as const : 'trophy' as const, width: Math.min(prop.width, amount > 2 ? 3 : 2), amount }] : [];
        }
        case 'neon': return (measured?.streak ?? 0) >= 100 ? [prop] : [];
        case 'lamp': return [prop];
        default: return year >= (languages.get(prop.kind) ?? end) ? [prop] : [];
      }
    });
    const primary = room.metrics?.languages[0];
    const signature = primary && Object.hasOwn(languageProps, primary) ? languageProps[primary] : fallbackProp;
    const hasTheme = year >= (languages.get(signature.kind) ?? end);
    stages.push({ year, projectIndices, layout: { ...historicalLayout, props,
      walls: hasTheme ? currentLayout.walls : ['#78677a', '#a48792'], poster: hasTheme ? currentLayout.poster : 'WORKSHOP',
      glow: measured ? Math.min(.85, .32 + (measured.streak ?? 0) * .05) : .32, vitality: .9, dusty: false,
    } });
  }
  return stages;
}

export function replayPosition(elapsed: number, stageCount: number, duration = replayDuration) {
  if (stageCount <= 1) return 0;
  const segment = duration / stageCount;
  return Math.min(stageCount - 1, Math.max(0, elapsed) / segment);
}
