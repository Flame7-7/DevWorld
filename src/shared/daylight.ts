export const roomLights = {
  dawn: { sky: '#c6a4ca', high: '#9b85b1', windows: '#ffb18a', beam: '#ffd0a333', label: 'Dawn' },
  day: { sky: '#bce3df', high: '#a7bbd7', windows: '#fff0bc', beam: '#fff0c330', label: 'Daylight' },
  dusk: { sky: '#aa789d', high: '#6d6088', windows: '#ffd092', beam: '#efb78d28', label: 'Dusk' },
  night: { sky: '#514e84', high: '#3c3b68', windows: '#b7c4ed', beam: '#aeb1ed13', label: 'Moonlight' },
} as const;

export type RoomLight = keyof typeof roomLights;

export function localLight(date: Date): RoomLight {
  const hour = date.getHours();
  if (hour < 5 || hour >= 20) return 'night';
  if (hour < 8) return 'dawn';
  if (hour >= 17) return 'dusk';
  return 'day';
}

export function movementBlend(elapsedMs: number) {
  return 1 - Math.exp(-Math.max(0, elapsedMs) / 57);
}
