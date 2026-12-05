export class QueueFullError extends Error {}

export function requestQueue(concurrency: number, backlog: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return function run<T>(task: () => Promise<T>) {
    if (active >= concurrency && waiting.length >= backlog) return Promise.reject<T>(new QueueFullError('The workshop queue is full. Try again shortly.'));
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        active++;
        void Promise.resolve().then(task).then(resolve, reject).finally(() => {
          active--;
          waiting.shift()?.();
        });
      };
      if (active < concurrency) start();
      else waiting.push(start);
    });
  };
}
