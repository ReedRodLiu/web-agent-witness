/**
 * capture/transport.ts — 采集器自身事件出口的**传输层**（票 03，spec §2.1「语义层与传输层分离」）
 *
 * 注入脚本只负责「取事件 + 拼记录」；把记录送出去这件事由传输层承担，两条路径：
 *   ① **CDP `Runtime.addBinding` 优先**：Node 侧 `context.exposeBinding('__acSend')`，页内调用
 *      `window.__acSend(rec)`。CSP `connect-src` 与 Chromium Private Network Access 均免疫（01 定案）。
 *   ② **fetch collector 回退**：本文件实现的 Node 侧本地收集器（127.0.0.1 随机端口 + `/ac` 端点），
 *      接收页内 `fetch(keepalive)` 送来的 `[rec]` 数组。桥不可用（无 binding 环境 / 桥抛错）时兜底。
 *
 * 边界（**不是**票 04 的页面网络抓取）：本模块只收「采集器自己产生的事件记录」，
 * 不 tap 被采集页面的 `net.*` 请求/响应。
 *
 * 已知局限（如实标注，不得当作已验证）：页面来自公网 https 源时，Chromium Private Network Access 会拦
 * 「公网 → 127.0.0.1」的 fetch（22 原型实测，预检响应加头亦无效）。该场景下回退通道不可用，
 * 但主通道（binding）不受影响；本地/内网同源场景回退可用。
 */
import http from 'http';
import type { AddressInfo } from 'net';

export interface CollectorOptions {
  /** 单请求体上限（字节），防恶意/异常巨包打爆内存。默认 2MB。 */
  maxBodyBytes?: number;
}

export interface CollectorHandle {
  /** 注入脚本使用的回退端点（`http://127.0.0.1:<port>/ac`）。 */
  url: string;
  /** 已经由本通道（fetch 回退）送达并被回调处理的记录条数。 */
  received: () => number;
  /** 无法解析的请求体条数（如实计数，不静默吞掉）。 */
  badPayloads: () => number;
  close: () => void;
}

/**
 * 启动本地 fetch collector。`onRecord` 对每条记录调用一次（与 binding 路径共用同一处理器）。
 */
export function startCollector(
  onRecord: (rec: unknown) => void,
  opts?: CollectorOptions,
): Promise<CollectorHandle> {
  const maxBodyBytes = opts?.maxBodyBytes ?? 2 * 1024 * 1024;
  let received = 0;
  let badPayloads = 0;

  const server = http.createServer((req, res) => {
    // CORS + Private Network Access：预检放行 / 简单请求（Content-Type: text/plain）直接放行
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'POST' || (req.url || '').split('?')[0] !== '/ac') {
      res.writeHead(200);
      res.end('collector');
      return;
    }
    let body = '';
    let aborted = false;
    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      body += chunk.toString('utf8');
      if (body.length > maxBodyBytes) {
        aborted = true;
        req.destroy();
      }
    });
    req.on('end', () => {
      res.writeHead(204);
      res.end();
      if (aborted) {
        badPayloads++;
        return;
      }
      try {
        const parsed = JSON.parse(body) as unknown;
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        for (const rec of arr) {
          received++;
          onRecord(rec);
        }
      } catch {
        badPayloads++;
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        url: 'http://127.0.0.1:' + port + '/ac',
        received: () => received,
        badPayloads: () => badPayloads,
        close: () => {
          try {
            server.close();
          } catch {
            /* 关闭失败不阻塞收尾 */
          }
        },
      });
    });
  });
}
