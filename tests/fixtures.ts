const repo = (name: string, stars: number, extras: { fork?: boolean; private?: boolean; created_at?: string } = {}) => ({
  name, stargazers_count: stars, description: `${name} is a test repository.`, language: 'TypeScript',
  private: false, fork: false, ...extras,
});

export const fixtureFetch: typeof fetch = async input => {
  const url = new URL(String(input));
  if (url.hostname !== 'api.github.com') throw new Error('Unexpected GitHub host');
  if (url.pathname === '/users/testdev') {
    return Response.json({ login: 'testdev', name: 'Test Developer', bio: 'Building small developer tools.', public_repos: 2, created_at: '2019-02-12T12:00:00Z', followers: 240 });
  }
  if (url.pathname === '/users/testdev/repos') {
    return Response.json([repo('little-tools', 2, { created_at: '2021-03-08T08:00:00Z' }),
      repo('pixel-playground', 18, { created_at: '2023-07-04T08:00:00Z' }),
      repo('some-fork', 50, { fork: true, created_at: '2019-06-01T08:00:00Z' }),
      repo('private-tools', 100, { private: true, created_at: '2019-04-01T08:00:00Z' })]);
  }
  if (['/users/testdev/followers', '/users/testdev/following'].includes(url.pathname)) {
    return Response.json([{ login: 'gallerydev' }, { login: 'door-dev' }, { login: 'missing-neighbor' }]);
  }
  if (url.pathname === '/users/door-dev') return Response.json({ login: 'door-dev', name: 'Door Developer', public_repos: 1 });
  if (url.pathname === '/users/door-dev/repos') return Response.json([repo('room-keys', 13)]);
  if (url.pathname === '/users/analyticsdev') return Response.json({ login: 'analyticsdev', name: 'Analytics Developer', public_repos: 1 });
  if (url.pathname === '/users/analyticsdev/repos') return Response.json([repo('counter', 3)]);
  if (url.pathname.endsWith('/events/public')) return Response.json([]);
  if (url.pathname === '/users/gallerydev') {
    return Response.json({ login: 'gallerydev', name: 'Gallery Developer', bio: null, public_repos: 27 });
  }
  if (url.pathname === '/users/gallerydev/repos') {
    return Response.json(Array.from({ length: 27 }, (_, index) => repo(`gallery-${index + 1}`, 27 - index)));
  }
  return new Response(null, { status: 404 });
};
