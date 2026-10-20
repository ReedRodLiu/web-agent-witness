/**
 * capture/storage.ts — 浏览器状态记录通道（票 09；spec §2.8 / docs/schema-v0.1.md 工单16 追记）
 *
 * 定案（16 定案，用户 HITL 拍板；本文件是其 V1 落地）：
 *  - **`storage.snapshot`**：时点 = **随快照采**（页面稳定、快照落行时 `evaluate` 读一次 LocalStorage /
 *    SessionStorage——低侵入，只观察不改动）；形态 = **逐键 `{key, valueType, valueLen}`**；
 *  - **秘密键**（token / password / session / auth / …）在**采集期写盘前**只落
 *    `sha256:前8` 指纹或 `<password>` 占位符；**非秘密键不落值**（防 MB 级业务缓存撑爆档案）；
 *  - **`storage.cookies`**：走 CDP `Network.getCookies`（**HttpOnly 唯一通道**），字段含
 *    `name / value(指纹) / domain / path / httpOnly / secure / sameSite / expires`；
 *  - 与网络层（Set-Cookie 观测）**双来源合并去重**：同一 Cookie 只出现**一行**，行内用
 *    `sources:['cdp'|'network']` 标注来源（V1 口径）。
 *
 * **KR10 缺口修复（spec §6 V1 必修项 5；票 09 落地、票 11 统一）**：16/13 的原型里 `password` 一类规则
 * 是 jsonKey 靶向，未进 storage 键名索引，导致 storage 的 `password` 键漏拦、原值落盘。
 * **票 11 起键名规则统一来自 `capture/suppress.ts` 的规则引擎**（本文件不再自带词表）——统一词表含
 * password 类（`PASSWORD_KEY_RE` 先于通用秘密键判定），KR10 修复语义不变；词表为既有窄词表的超集
 * （additive：refresh_token / sessionid 等并入）。
 *
 * 复用统一引擎（不另造规则引擎）：指纹走全仓库唯一的 `fingerprint8`（capture/suppress.ts）。
 *
 * 时钟纪律（schema §3）：本通道无事件自带刻度，`ts` 取 Node 侧采集时刻 `Date.now()`（best-effort）。
 * 通用框架纪律（硬约束③）：不含任何靶场键名 / 选择器 / URL 特判 / 端口硬编码——键名规则由通用词表给出。
 */
import type { CDPSession, Page } from 'playwright';
import type { TimelineRowInput } from '../timeline/writer';
import { PASSWORD_KEY_RE, SECRET_KEY_RE, fingerprint8, isSecretKeyName, isPasswordKeyName } from './suppress';
import type { CookieObservation } from './network';

// ------------------------------------------------------------------ 秘密键词表（票 11 统一引擎；保留导出名供既有引用/测试）
/** storage 秘密键词表 = 统一引擎词表（键名匹配；含 **password 类**，KR10 修复的落点）。 */
export const STORAGE_SECRET_KEY_RE = SECRET_KEY_RE;
/** password 类专表（走 `<password>` 占位符；先于通用秘密键判定——KR10 修复的核心）。 */
export const STORAGE_PASSWORD_KEY_RE = PASSWORD_KEY_RE;

export type StorageArea = 'local' | 'session';

/** 页内读到的原始键（`value` 仅在**秘密键**时带回，非秘密键不回传值）。 */
export interface StorageRawEntry {
  area: StorageArea;
  key: string;
  valueType: string;
  valueLen: number;
  value?: string;
}

/** 写盘形态的键条目（非秘密键**只有** key/valueType/valueLen，无任何值字段）。 */
export interface StorageEntry {
  area: StorageArea;
  key: string;
  valueType: string;
  valueLen: number;
  secret?: true;
  valueForm?: string;
}

/** 秘密键判定 + 落盘形态（纯函数；KR10 修复与反证单测的直接对象）。 */
export function storageValueForm(key: string, value: unknown): { secret: boolean; valueForm?: string } {
  const k = String(key ?? '');
  // 票 #66：键名判定 = 整词边界 ∪ camelCase 复合键（与引擎同一判定器，避免两套方言）。
  if (!isSecretKeyName(k)) return { secret: false };
  const v = typeof value === 'string' ? value : String(value ?? '');
  if (isPasswordKeyName(k)) return { secret: true, valueForm: '<password>' };
  return { secret: true, valueForm: 'sha256:' + fingerprint8(v) };
}

/**
 * 采集期写盘前的 storage 值形态归一（capture-time secret suppression 的 storage 落点）：
 * 逐键只留 `{area, key, valueType, valueLen}`；秘密键附加 `valueForm`（指纹 / `<password>`）。
 * **原值一律不进入返回结构**——写盘前即已只剩指纹/占位符。
 */
export function suppressStorageEntries(
  list: readonly StorageRawEntry[],
  engine?: { suppressStorageValue(key: string, value: string): { secret: boolean; valueForm?: string } },
): StorageEntry[] {
  return list.map((e) => {
    const out: StorageEntry = {
      area: e.area,
      key: String(e.key ?? ''),
      valueType: String(e.valueType ?? 'undefined'),
      valueLen: typeof e.valueLen === 'number' && Number.isFinite(e.valueLen) ? e.valueLen : 0,
    };
    // 票 11：注入统一引擎实例时走引擎（命中计数入 manifest）；缺省用同一规则库的模块级实现（语义一致）
    const form = engine ? engine.suppressStorageValue(out.key, typeof e.value === 'string' ? e.value : String(e.value ?? '')) : storageValueForm(out.key, e.value);
    if (form.secret) {
      out.secret = true;
      out.valueForm = form.valueForm;
    }
    return out;
  });
}

// ------------------------------------------------------------------ Cookie（CDP + 网络双来源）
export interface StorageCookieEntry {
  name: string;
  /** 值形态 = `sha256:前8` 指纹（ADR-0002：Cookie 属高危秘密，原值永不写盘）。 */
  value: string;
  domain: string;
  path: string;
  httpOnly: boolean | null;
  secure: boolean | null;
  sameSite: string | null;
  expires: number | null;
  /** 本行该 Cookie 的来源（双来源合并去重的可读证据）：'cdp' / 'network'。 */
  sources: string[];
}

/** CDP `Network.getCookies` 返回的元素（只取本通道需要的字段）。 */
export interface CdpCookie {
  name?: unknown;
  value?: unknown;
  domain?: unknown;
  path?: unknown;
  httpOnly?: unknown;
  secure?: unknown;
  sameSite?: unknown;
  expires?: unknown;
}

export function normalizeDomain(d: unknown): string {
  return String(d ?? '')
    .replace(/^\./, '')
    .toLowerCase();
}

export function normalizePath(p: unknown): string {
  const s = String(p ?? '');
  return s && s.startsWith('/') ? s : '/';
}

/** Cookie 身份键（合并去重的唯一依据）：name + domain + path。 */
export function cookieIdentity(name: unknown, domain: unknown, path: unknown): string {
  return String(name ?? '') + '|' + normalizeDomain(domain) + '|' + normalizePath(path);
}

function cookieValueFp(value: unknown): string {
  return 'sha256:' + fingerprint8(String(value ?? ''));
}

/**
 * 双来源合并去重（V1 口径）：CDP 是权威清单（含 HttpOnly），网络 Set-Cookie 观测并入——
 * 同身份（name|domain|path）只留**一行**并追加 `sources`；网络独有（CDP 未见到）者如实补一行。
 * 结果行内的身份唯一 ⇒「不产生重复行」是可断言的客观事实。
 */
export function mergeCookieSources(
  cdp: readonly CdpCookie[],
  network: readonly CookieObservation[],
): {
  entries: StorageCookieEntry[];
  cdp: number;
  network: number;
  merged: number;
  cdpOnly: number;
  networkOnly: number;
} {
  const map = new Map<string, StorageCookieEntry>();
  for (const c of cdp) {
    const id = cookieIdentity(c.name, c.domain, c.path);
    if (!id || id === '|/') continue;
    const existing = map.get(id);
    if (existing) {
      // CDP 自身重复（多 target 同名同域同路径）：合并，不产生第二行
      if (!existing.sources.includes('cdp')) existing.sources.push('cdp');
      continue;
    }
    map.set(id, {
      name: String(c.name ?? ''),
      value: cookieValueFp(c.value),
      domain: normalizeDomain(c.domain),
      path: normalizePath(c.path),
      httpOnly: typeof c.httpOnly === 'boolean' ? c.httpOnly : null,
      secure: typeof c.secure === 'boolean' ? c.secure : null,
      sameSite: c.sameSite == null ? null : String(c.sameSite),
      expires: typeof c.expires === 'number' && Number.isFinite(c.expires) ? c.expires : null,
      sources: ['cdp'],
    });
  }
  const cdpCount = map.size;
  let merged = 0;
  let networkOnly = 0;
  for (const n of network) {
    const id = cookieIdentity(n.name, n.domain, n.path);
    if (!id || id === '|/') continue;
    const hit = map.get(id);
    if (hit) {
      if (!hit.sources.includes('network')) hit.sources.push('network');
      merged++;
      continue;
    }
    networkOnly++;
    map.set(id, {
      name: String(n.name ?? ''),
      value: cookieValueFp(n.value),
      domain: normalizeDomain(n.domain),
      path: normalizePath(n.path),
      // 网络 Set-Cookie 观测拿不到 HttpOnly/secure/sameSite/expires 的可靠值 → 如实记 null（不冒充）
      httpOnly: null,
      secure: null,
      sameSite: null,
      expires: null,
      sources: ['network'],
    });
  }
  const entries = [...map.values()];
  return {
    entries,
    cdp: cdpCount,
    network: network.length,
    merged,
    cdpOnly: entries.filter((e) => e.sources.length === 1 && e.sources[0] === 'cdp').length,
    networkOnly,
  };
}

// ------------------------------------------------------------------ 采集器
export interface StorageSink {
  /** 提交一行（经首行门 + TimelineWriter；**绝不绕开写盘出口**）；返回该行是否被接受（缓冲也算）。 */
  emit(input: TimelineRowInput): boolean;
}

export interface StorageCaptureOptions {
  /** 网络层 Set-Cookie 观测来源（网络通道提供；双来源合并去重用）。 */
  networkCookieSource?: () => CookieObservation[];
  /**
   * capture-time 统一规则引擎实例（票 11；由组合根注入）——秘密键判定经它处理，
   * 命中计数汇入 `manifest.capture.suppression`。缺省时用模块级实现（同一规则库，仅无计数）。
   */
  engine?: { suppressStorageValue(key: string, value: string): { secret: boolean; valueForm?: string } };
  onWarn?: (message: string) => void;
}

/** `collectForSnapshot` 的上下文（由快照通道在 kept 快照落行后给出）。 */
export interface SnapshotKeptContext {
  page: Page;
  snapshotId: string;
  snapSeq: number;
  url: string;
  title: string;
}

/** 页内读取函数（自包含；`value` 仅在**秘密键**时回传，非秘密键不回传值）。 */
function readStorageState(arg: { secretSrc: string; secretFlags: string }): {
  local: StorageRawEntry[];
  session: StorageRawEntry[];
  areas: { local: { count: number; bytes: number }; session: { count: number; bytes: number } };
} {
  const g = globalThis as unknown as {
    localStorage?: { length: number; key(i: number): string | null; getItem(k: string): string | null };
    sessionStorage?: { length: number; key(i: number): string | null; getItem(k: string): string | null };
  };
  const re = new RegExp(arg.secretSrc, arg.secretFlags);
  const read = (
    area: StorageArea,
    store: { length: number; key(i: number): string | null; getItem(k: string): string | null } | undefined,
  ): { entries: StorageRawEntry[]; count: number; bytes: number } => {
    const entries: StorageRawEntry[] = [];
    let count = 0;
    let bytes = 0;
    if (!store) return { entries, count, bytes };
    try {
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key == null) continue;
        const raw = store.getItem(key);
        const sv = raw == null ? '' : String(raw);
        count++;
        bytes += sv.length;
        const entry: StorageRawEntry = { area, key: String(key), valueType: typeof raw, valueLen: sv.length };
        if (re.test(String(key))) entry.value = sv; // 仅秘密键回传原值（供 Node 侧落指纹）
        entries.push(entry);
      }
    } catch {
      /* 访问被禁等：如实返回已读部分 */
    }
    return { entries, count, bytes };
  };
  const local = read('local', g.localStorage);
  const session = read('session', g.sessionStorage);
  return {
    local: local.entries,
    session: session.entries,
    areas: {
      local: { count: local.count, bytes: local.bytes },
      session: { count: session.count, bytes: session.bytes },
    },
  };
}

export class StorageCapture {
  private readonly sink: StorageSink;
  private readonly networkCookieSource: () => CookieObservation[];
  private readonly onWarn: (message: string) => void;
  private readonly engine: { suppressStorageValue(key: string, value: string): { secret: boolean; valueForm?: string } } | null;
  private readonly cdp = new Map<Page, CDPSession>();
  private stopped = false;
  private cdpFailures = 0;
  private snapshotRows = 0;
  private cookieRows = 0;
  private entries = 0;
  private secretEntries = 0;
  private cookies = 0;
  private httpOnlyCookies = 0;
  private mergedCookies = 0;
  private networkOnlyCookies = 0;
  private byArea = { local: 0, session: 0 };

  constructor(sink: StorageSink, opts?: StorageCaptureOptions) {
    this.sink = sink;
    this.networkCookieSource = opts?.networkCookieSource ?? (() => []);
    this.onWarn = opts?.onWarn ?? (() => {});
    this.engine = opts?.engine ?? null;
  }

  /** 逐 page 接线：为 `storage.cookies`（CDP `Network.getCookies`）准备独立 CDP 会话（幂等）。 */
  wire(page: Page): void {
    page.on('close', () => {
      this.cdp.delete(page);
    });
    void this.ensureCdp(page);
  }

  flush(): void {
    this.stopped = true;
  }

  /** 随快照采：快照落行后读一次浏览器状态，落 `storage.snapshot` + `storage.cookies`。 */
  async collectForSnapshot(ctx: SnapshotKeptContext): Promise<void> {
    if (this.stopped) return;
    const page = ctx.page;
    let state: ReturnType<typeof readStorageState> = {
      local: [],
      session: [],
      areas: { local: { count: 0, bytes: 0 }, session: { count: 0, bytes: 0 } },
    };
    try {
      state = await page.evaluate(readStorageState, {
        secretSrc: STORAGE_SECRET_KEY_RE.source,
        secretFlags: STORAGE_SECRET_KEY_RE.flags,
      });
    } catch (e) {
      this.onWarn('随快照读浏览器状态失败（该快照仍保留截图与 snap.mark 行）：' + String((e as Error)?.message ?? e));
    }
    const entries = suppressStorageEntries([...(state.local ?? []), ...(state.session ?? [])], this.engine ?? undefined);
    const secret = entries.filter((e) => e.secret === true).length;
    const snapSeqWritten = this.sink.emit({
      kind: 'storage.snapshot',
      ts: Date.now(),
      page: { url: ctx.url, title: ctx.title },
      for: ctx.snapshotId,
      snapSeq: ctx.snapSeq,
      url: ctx.url,
      areas: state.areas,
      entries,
      counts: {
        entries: entries.length,
        secret,
        local: entries.filter((e) => e.area === 'local').length,
        session: entries.filter((e) => e.area === 'session').length,
      },
    } as unknown as TimelineRowInput);
    if (snapSeqWritten) {
      this.snapshotRows++;
      this.entries += entries.length;
      this.secretEntries += secret;
      for (const e of entries) this.byArea[e.area]++;
    }

    // ---- storage.cookies（CDP 唯一 HttpOnly 通道）+ 网络层 Set-Cookie 双来源合并去重 ----
    const cdpCookies = await this.getCookies(page);
    const network = this.safeNetworkCookies();
    const merged = mergeCookieSources(cdpCookies ?? [], network);
    const cookieRow: Record<string, unknown> = {
      kind: 'storage.cookies',
      ts: Date.now(),
      page: { url: ctx.url, title: ctx.title },
      for: ctx.snapshotId,
      snapSeq: ctx.snapSeq,
      cookies: merged.entries,
      dedup: {
        cdp: merged.cdp,
        network: merged.network,
        mergedFromBothSources: merged.merged,
        cdpOnly: merged.cdpOnly,
        networkOnly: merged.networkOnly,
        uniqueRows: merged.entries.length,
      },
      channel: 'cdp:Network.getCookies',
    };
    if (cdpCookies == null) {
      cookieRow.cdpError = 'CDP Network.getCookies 不可用：本次仅落网络层（Set-Cookie）观测到的 Cookie';
    }
    const cookieWritten = this.sink.emit(cookieRow as unknown as TimelineRowInput);
    if (cookieWritten) {
      this.cookieRows++;
      this.cookies += merged.entries.length;
      this.httpOnlyCookies += merged.entries.filter((e) => e.httpOnly === true).length;
      this.mergedCookies += merged.merged;
      this.networkOnlyCookies += merged.networkOnly;
    }
  }

  summary(): Record<string, unknown> {
    return {
      snapshots: this.snapshotRows,
      entries: this.entries,
      secretEntries: this.secretEntries,
      byArea: { ...this.byArea },
      cookieRows: this.cookieRows,
      cookies: this.cookies,
      httpOnlyCookies: this.httpOnlyCookies,
      mergedFromBothSources: this.mergedCookies,
      networkOnlyCookies: this.networkOnlyCookies,
      cdpFailures: this.cdpFailures,
      channel: 'snapshot-time evaluate + cdp:Network.getCookies',
    };
  }

  // ------------------------------------------------------------------ 内部
  private async ensureCdp(page: Page): Promise<CDPSession | null> {
    const hit = this.cdp.get(page);
    if (hit) return hit;
    try {
      const session = await page.context().newCDPSession(page);
      // Network 域只为 `Network.getCookies`（Cookie 通道，非 console 通道）；不订阅任何事件、不落任何行。
      await session.send('Network.enable', {}).catch(() => undefined);
      this.cdp.set(page, session);
      return session;
    } catch (e) {
      this.cdpFailures++;
      this.onWarn('CDP Cookie 会话建立失败（storage.cookies 将缺 CDP 来源）：' + String((e as Error)?.message ?? e));
      return null;
    }
  }

  private async getCookies(page: Page): Promise<CdpCookie[] | null> {
    const session = await this.ensureCdp(page);
    if (!session) return null;
    try {
      const res = (await session.send('Network.getCookies', {})) as { cookies?: unknown };
      return Array.isArray(res?.cookies) ? (res.cookies as CdpCookie[]) : [];
    } catch (e) {
      this.cdpFailures++;
      this.onWarn('CDP Network.getCookies 调用失败（如实记 null 来源）：' + String((e as Error)?.message ?? e));
      return null;
    }
  }

  private safeNetworkCookies(): CookieObservation[] {
    try {
      return this.networkCookieSource() ?? [];
    } catch {
      return [];
    }
  }
}
