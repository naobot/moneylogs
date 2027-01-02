/**
 * Runs at most `max` of the tasks given to it at once, the rest in the order they came.
 * Each call resolves (or rejects) with its own task's result.
 */
export const limitConcurrency = (max: number) => {
  let running = 0;
  const waiting: Array<() => void> = [];
  const next = () => {
    if (running >= max) return;
    const start = waiting.shift();
    if (start) start();
  };
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        running++;
        task()
          .then(resolve, reject)
          .finally(() => {
            running--;
            next();
          });
      });
      next();
    });
};
