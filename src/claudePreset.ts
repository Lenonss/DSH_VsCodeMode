// @ts-nocheck -- 第三方收录代码保持原样，不做类型化改造；只调整了本包内的导入路径。
/**
 * 收录自 dsh-claude-preset 1.0.1（MIT，https://github.com/killher1/dsh-claude-preset）。
 * 提示词、工具描述与压缩指令文本原样保留；许可与出处见仓库根 THIRD-PARTY-NOTICE.md。
 * @module dsh-vscode-mode/claude-preset
 */

/**
 * Claude Code agent preset: replaces the deployment persona and the harness
 * identity line with the prompt this bundle ships, and shadows DeepSeek Harness
 * tools that have Claude Code equivalents on each bound agent's child scope
 * (`agent.ctx.tools.register`) while leaving DSH-only tools and sections intact.
 *
 * Why `agent.ctx` instead of the preset scope: every plugin inside
 * `preset-claude-code` shares one preset scope layer, so registering duplicate
 * tool names or `tool:*` prompt sections directly in `ctx` throws a same-layer
 * collision error. Every live `Agent` bound to this preset owns a child scope
 * `agent.ctx` (`bindScopeParent(agent, presetScopeKey)`), where registrations
 * cleanly shadow the preset layer without altering DSH internals or other presets.
 *
 * `complete` stays false on purpose. A complete section suppresses every other
 * section, including DSH-only capabilities (apply_patch, goal, schedule, jobs,
 * workflow, office) that Claude Code never had.
 * @module dsh-claude-preset
 */

import { CLAUDE_CODE_PROMPT } from './claudePresetPrompt.js';
import { TOOL_DESCRIPTION_BUILDERS } from './claudePresetTools.js';

/** Cordis plugin name. */
export const name = 'claude-code-prompt';

/** The prompt registry this row contributes to. */
export const inject = ['systemPrompt'];

const PRESET_ID = 'claude-code';

/** Safely invoke a Cordis disposer even if its owning scope has already unwound. */
function safeDispose(dispose) {
  if (typeof dispose !== 'function') return;
  try {
    dispose();
  } catch {
    // Scope may already be disposed during agent teardown or plugin reload.
  }
}

/** Web 工具 → 宿主就绪探针名（旧宿主由 register 的 when 调用，新宿主由本文件自行调用）。 */
const WEB_READY_PROBE = { web_fetch: 'fetchReady', web_search: 'searchReady' };

/**
 * 该 Agent 当前路由能否使用某个 Web 工具。
 *
 * 0.2.3-alpha.3 起 `ctx.tools.register()` 不再接受 `{ when }`，官方改成"路由就绪才显示"的
 * 独立注册表。本预设仍按需重注册同名工具，若不自己判定，就会把官方已隐藏的 web 工具
 * 重新暴露给模型。探测不到 web 服务时按可用处理，与旧宿主 when 缺省行为一致。
 * @author ddj 2026年11月30号
 * @param hostCtx 预设作用域上下文
 * @param agent 目标 Agent
 * @param toolName 待判定工具名
 * @returns 是否应当登记该工具
 */
function webRouteReady(hostCtx, agent, toolName) {
  const probeName = WEB_READY_PROBE[toolName];
  if (probeName === undefined) return true;
  const provider = agent?.model?.current?.()?.provider;
  const web = hostCtx.get('web');
  const probe = web?.[probeName];
  return typeof probe === 'function' ? Boolean(probe.call(web, provider)) : true;
}

/**
 * 构造影子工具定义。
 *
 * 新版宿主把工具提示词段并进了 `ToolDefinition.guidance`，且"最近作用域的注册"决定段文本：
 * 影子定义继承了原 guidance，若不清空，agent 作用域会把官方原文重新渲染出来，与下方
 * 清空 `tool:*` 段的意图相反。旧宿主没有 guidance 概念，保持原样。
 * @author ddj 2026年11月30号
 * @param baseDef 官方工具定义
 * @param buildDescription Claude 版描述构造器
 * @param modern 是否新注册表语义
 * @returns 影子定义
 */
function shadowDefOf(baseDef, buildDescription) {
  const shadowed = { ...baseDef, description: buildDescription(baseDef) };
  if (shadowed.guidance !== undefined) {
    shadowed.guidance = { ...shadowed.guidance, text: '' };
  }
  return shadowed;
}

/**
 * Register the Claude Code prompt sections and scoped tool-description shadows.
 * @param ctx - an agent-scope context owned by the selected preset revision.
 */
export function apply(ctx) {
  // Empty text is dropped at render, so this only removes the harness identity line.
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'harness:identity',
    order: ctx.systemPrompt.getSectionOrder('HARNESS_IDENTITY'),
    text: '',
  }), 'claude-code-prompt.identity()');

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'deployment:persona-prefix',
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
    // Literal prose: the text is shipped verbatim, so no {{variable}} scanning.
    text: CLAUDE_CODE_PROMPT,
    interpolate: false,
  }), 'claude-code-prompt.persona()');

  ctx.inject(['tools', 'agents', 'agentPresets'], (shadowCtx) => {
    /** Map<Agent, { tools: Map<string, { baseDef, dispose }>, cleanupRegistered: boolean }> */
    const tracked = new Map();
    let disposed = false;
    let syncing = 0;
    let changeScheduled = false;
    let queue = Promise.resolve();

    const enqueue = (task) => {
      const run = queue.then(() => {
        if (disposed) return undefined;
        return task();
      });
      queue = run.catch(() => undefined);
      return run;
    };

    const withPresetKey = async (fn) => {
      const lease = await shadowCtx.agentPresets.acquireScope(PRESET_ID);
      try {
        if (disposed) return undefined;
        return await fn(lease.key);
      } finally {
        await lease[Symbol.asyncDispose]();
      }
    };

    const detachAgent = (agent) => {
      const entry = tracked.get(agent);
      if (entry === undefined) return;
      tracked.delete(agent);
      for (const record of entry.tools.values()) safeDispose(record.dispose);
      entry.tools.clear();
    };

    const syncAgentsWithKey = async (agents, presetKey) => {
      if (disposed || presetKey === undefined) return;
      syncing++;
      try {
        for (const agent of agents) {
          if (disposed) return;
          if (shadowCtx.agentPresets.composedPreset(agent.ctx) !== PRESET_ID) {
            detachAgent(agent);
            continue;
          }
          let entry = tracked.get(agent);
          if (entry === undefined) {
            entry = { tools: new Map(), cleanupRegistered: false };
            tracked.set(agent, entry);
          }
          if (!entry.cleanupRegistered) {
            entry.cleanupRegistered = true;
            try {
              agent.ctx.effect(() => () => {
                tracked.delete(agent);
              }, 'claude-code-prompt.agent-cleanup');
            } catch {
              // Ignore if agent.ctx is already tearing down.
              detachAgent(agent);
              continue;
            }
          }
          for (const [toolName, buildDescription] of Object.entries(TOOL_DESCRIPTION_BUILDERS)) {
            const baseDef = shadowCtx.tools.get(toolName, presetKey);
            const prev = entry.tools.get(toolName);
            // 新宿主没有 when：路由不可用时不登记影子，已登记的要撤掉。
            if (!webRouteReady(shadowCtx, agent, toolName)) {
              if (prev !== undefined) {
                safeDispose(prev.dispose);
                entry.tools.delete(toolName);
              }
              continue;
            }
            if (baseDef === prev?.baseDef) continue;
            if (prev !== undefined) {
              safeDispose(prev.dispose);
              entry.tools.delete(toolName);
            }
            if (baseDef !== undefined) {
              const dispose = agent.ctx.tools.register(shadowDefOf(baseDef, buildDescription));
              entry.tools.set(toolName, { baseDef, dispose });
            }
          }
        }
      } finally {
        syncing--;
      }
    };

    shadowCtx.on('agent/created', async ({ agent }) => {
      await enqueue(() => withPresetKey((key) => syncAgentsWithKey([agent], key)));
    });

    shadowCtx.on('session/event', (session, event) => {
      if (disposed || event?.type !== 'agent-preset/selected') return;
      const agent = shadowCtx.agents.get(session.id);
      if (agent === undefined) return;
      if (shadowCtx.agentPresets.composedPreset(agent.ctx) !== PRESET_ID) {
        syncing++;
        try {
          detachAgent(agent);
        } finally {
          syncing--;
        }
        return;
      }
      void enqueue(() => withPresetKey((key) => syncAgentsWithKey([agent], key))).catch((error) => {
        shadowCtx.logger.warn(`claude-code-prompt: failed to sync shadows on preset select: ${String(error)}`);
      });
    });

    shadowCtx.on('tools/change', () => {
      if (disposed || syncing > 0 || tracked.size === 0 || changeScheduled) return;
      changeScheduled = true;
      queueMicrotask(() => {
        changeScheduled = false;
        if (disposed || tracked.size === 0) return;
        const remaining = [];
        syncing++;
        try {
          for (const agent of [...tracked.keys()]) {
            if (shadowCtx.agentPresets.composedPreset(agent.ctx) !== PRESET_ID) {
              detachAgent(agent);
            } else {
              remaining.push(agent);
            }
          }
        } finally {
          syncing--;
        }
        if (remaining.length === 0) return;
        void enqueue(() => withPresetKey((key) => syncAgentsWithKey(remaining, key))).catch((error) => {
          shadowCtx.logger.warn(`claude-code-prompt: failed to sync shadows on tools/change: ${String(error)}`);
        });
      });
    });

    shadowCtx.on('agent/disposed', ({ agent }) => {
      syncing++;
      try {
        detachAgent(agent);
      } finally {
        syncing--;
      }
    });

    shadowCtx.effect(() => () => {
      disposed = true;
      syncing++;
      try {
        for (const agent of [...tracked.keys()]) {
          detachAgent(agent);
        }
      } finally {
        syncing--;
      }
    }, 'claude-code-prompt.shadow-cleanup');

    // Attach to any already-live agents after apply() finishes (never acquireScope synchronously in apply()).
    queueMicrotask(() => {
      if (disposed) return;
      const live = shadowCtx.agents.list().filter(
        (agent) => shadowCtx.agentPresets.composedPreset(agent.ctx) === PRESET_ID,
      );
      if (live.length === 0) return;
      void enqueue(() => withPresetKey((key) => syncAgentsWithKey(live, key))).catch((error) => {
        shadowCtx.logger.warn(`claude-code-prompt: failed to attach live agents: ${String(error)}`);
      });
    });
  });
}
