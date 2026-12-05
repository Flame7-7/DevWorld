import { createWorld } from './app.ts';
import { analyticsConfig } from '../shared/analytics.ts';

const port = Number(process.env.PORT ?? 3001);
const { http, io } = await createWorld({
  dataPath: process.env.DEVWORLD_DATA || '.data/world.sqlite', githubToken: process.env.GITHUB_TOKEN, staticDir: 'dist',
  publicOrigin: process.env.PUBLIC_ORIGIN, trustProxy: process.env.TRUST_PROXY === '1',
  analytics: analyticsConfig(process.env),
});
http.listen(port, '0.0.0.0', () => console.log(`DevWorld server listening on http://localhost:${port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { void io.close(); });
