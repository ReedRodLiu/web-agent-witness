/**
 * cli-args.ts — 极简命令行参数解析（各子进程共用）
 *
 * 支持：`--key value`、`--key=value`、布尔 flag（`--headless`）、裸位置参数。
 * 不做任何业务解释，只做切分。
 */
export interface ParsedArgs {
  /** `--key` → value（布尔 flag 的 value 为 true） */
  readonly flags: Map<string, string | true>;
  /** 不带 -- 前缀的位置参数 */
  readonly positionals: string[];
}

export function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Map<string, string | true>();
  const positionals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--')) {
      positionals.push(tok);
      continue;
    }
    const eq = tok.indexOf('=');
    if (eq > 2) {
      flags.set(tok.slice(2, eq), tok.slice(eq + 1));
      continue;
    }
    const name = tok.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(name, next);
      i++;
    } else {
      flags.set(name, true);
    }
  }
  return { flags, positionals };
}

export function argValue(args: ParsedArgs, name: string): string | undefined {
  const v = args.flags.get(name);
  return typeof v === 'string' ? v : undefined;
}

export function hasFlag(args: ParsedArgs, name: string): boolean {
  return args.flags.has(name);
}

/**
 * 解析目标 URL（编排进程用）：
 * ① `--url <v>`；② npm 透传的 `npm start --url <v>`（npm 会把 --url 吸成配置并以
 *    npm_config_url 环境变量交给脚本）；③ 裸位置参数中以 http(s):// 开头者。
 */
export function resolveTargetUrl(args: ParsedArgs): string | undefined {
  const byFlag = argValue(args, 'url');
  if (byFlag) return byFlag;
  const byEnv = process.env.npm_config_url;
  if (byEnv && /^https?:\/\//.test(byEnv)) return byEnv;
  const positional = args.positionals.find((p) => /^https?:\/\//.test(p));
  if (positional) return positional;
  return undefined;
}
