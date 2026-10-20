/**
 * capture/timeout.ts — 收尾期可选通道的单次求值上限（票 #65）。
 *
 * 资源元数据与 DOM 骨架都是「有则更好」的补充证据：某个 frame 的 `evaluate` 卡住时，
 * 不能阻塞 finalize / snapshot 主链路。超时后调用方按 blocked/skipped 如实登记。
 */
export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(what + ' 超时 ' + ms + 'ms')), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
