/**
 * capture/profile.ts — 启动档位（票 07；spec §2.12 / 18 定案④）
 *
 * 用户拍板的两档（**冻结口径，不得擅改**）：
 *  - **标准档** `standard`：视频开（1280×720 q80）+ 全通道 + body 会话软配额 **200MB**；
 *  - **轻量档** `light`：**视频关 / 长图关** + body 会话软配额 **50MB**。
 *
 * 档位只决定「哪些可选通道开、body 配额多大」，**不改变**任何其它通道语义
 * （操作/网络/快照/结构/console/storage/下载一律照常）。
 *
 * 关键纪律（判据⑪，堵 Ticket 22 审查 S-3 的 N/A 逃逸口）：档位关掉的通道**必须**在 manifest 里
 * 留下**降级声明**（`manifest.capture.degradeDeclarations`），核验方据此判「按档位关闭」而不是
 * 沉默缺失或写 `N/A`。声明由 `capture-child.ts` 在 finalize 时落。
 *
 * 入口：命令行 `--profile <standard|light>`，环境变量 `AC_PROFILE`；缺省 / 非法值 → 标准档。
 */
/** 两档名（冻结口径）。 */
export type CaptureProfile = 'standard' | 'light';

/** 标准档 body 会话软配额（冻结默认值，spec §7：200MB）。 */
export const STANDARD_BODY_SESSION_QUOTA_BYTES = 200 * 1024 * 1024;
/** 轻量档 body 会话软配额（冻结值，spec §2.12：50MB）。 */
export const LIGHT_BODY_SESSION_QUOTA_BYTES = 50 * 1024 * 1024;

export interface ProfileSpec {
  profile: CaptureProfile;
  /** 视频通道是否启用（轻量档 = false）。 */
  video: boolean;
  /** 长图（fullPage）补拍是否启用（轻量档 = false）。 */
  longShot: boolean;
  /** body 会话软配额（标准档 200MB / 轻量档 50MB）。 */
  bodySessionQuotaBytes: number;
}

/** 档位 → 通道与配额（单一事实源；生产与测试共用）。 */
export function profileSpec(profile: CaptureProfile): ProfileSpec {
  if (profile === 'light') {
    return {
      profile,
      video: false,
      longShot: false,
      bodySessionQuotaBytes: LIGHT_BODY_SESSION_QUOTA_BYTES,
    };
  }
  return {
    profile: 'standard',
    video: true,
    longShot: true,
    bodySessionQuotaBytes: STANDARD_BODY_SESSION_QUOTA_BYTES,
  };
}

/** 解析档位（命令行优先于环境变量；缺省 / 非法 → 标准档）。 */
export function resolveProfile(
  env: Record<string, string | undefined> = process.env,
  explicit?: string,
): ProfileSpec {
  const raw = String(explicit ?? env.AC_PROFILE ?? '').trim().toLowerCase();
  if (raw === 'light' || raw === '轻量' || raw === 'lite') return profileSpec('light');
  return profileSpec('standard');
}
