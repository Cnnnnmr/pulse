/**
 * src/ai-sessions/provider-cloud.ts
 *
 * Phase B6b (AI Sessions Daily Digest): 云端 LLM provider impl.
 *
 *跟 spec §4.4 "Provider2/3/4/5" 一致:
 * -4 个 providerId路由:
 * - openai → POST https://api.openai.com/v1/chat/completions (OpenAI兼容)
 * - anthropic → POST https://api.anthropic.com/v1/messages (anthropic-version header)
 * - deepseek → POST https://api.deepseek.com/v1/chat/completions (OpenAI兼容)
 * - minimax → POST https://api.minimax.chat/v1/chat/completions (OpenAI兼容)
 * - auth:
 * - OpenAI兼容: Authorization: Bearer <key>
 * - Anthropic: x-api-key: <key> + anthropic-version:2023-06-01
 * - healthcheck:走轻量 POST /chat/completions with max_tokens=1
 *200/201 = ok,401/403 = auth fail,其它4xx/5xx = error
 * - timeout120s, retry1 次 (走 httpClient 自带 retry)
 *
 *接入 LLMSummarizer:
 * - impl.healthcheck({ provider, model, config, httpClient })
 * - impl.summarize({ messages, provider, model, config, httpClient, meta })
 *
 * config形态:
 * {
 * providerId: 'openai' | 'anthropic' | 'deepseek' | 'minimax',
 * model: string, // 必须显式提供 (云端不猜)
 * apiKey: string, // DI注入 (wiring 从 safeStorage拿)
 * baseUrl?: string, // 可选覆盖 (默认 endpoint root)
 * }
 *
 * URL拼接规则:
 * - baseUrl 是 "root" (无 /v1),path总是 /v1/...
 * - user传 baseUrl 含 /v1 也 OK (避免 .../v1/v1/...)
 * - baseUrl trailing slash 自动 strip
 *
 * CommonJS,跟 src/config/ 一致.
 */

export const DEFAULT_TIMEOUT_MS =120_000; //跟 ollama 一致

// Provider 路由表. baseUrl 是 "root", path 总是 /v1/...
// Phase B7e.3 (2026-06): 端点更新到 2026 最新.
//   - DeepSeek: deepseek-chat = DeepSeek-V3.1 (128K context, 默认非思考模式).
//     也支持 deepseek-reasoner = 思考模式 (用户可手动改 model 字段切换).
//     Base URL 不变 (api.deepseek.com).
// v3.7 (2026-11): MiniMax 下线 — AI 接入收敛到 deepseek + glm (设置页可见集合).
//   openai / anthropic 端点保留供协议层单测与历史配置读取, 不在设置页暴露.
export const PROVIDER_ENDPOINTS = {
  openai: { baseUrl: 'https://api.openai.com', protocol: 'openai', path: '/v1/chat/completions' },
  anthropic: { baseUrl: 'https://api.anthropic.com', protocol: 'anthropic', path: '/v1/messages' },
  // DeepSeek: 官方推荐 deepseek-chat (= V3.1 非思考), 备 deepseek-reasoner
  deepseek: { baseUrl: 'https://api.deepseek.com', protocol: 'openai', path: '/v1/chat/completions' },
  // GLM (智谱 z.ai): OpenAI 兼容协议; base /api/paas/v4, chat 走 /chat/completions.
  glm: { baseUrl: 'https://api.z.ai/api/paas/v4', protocol: 'openai', path: '/chat/completions' },
};

/**
 * v3.7: 模型列表端点 (GET) — 拼在 baseUrl 后.
 * - DeepSeek: https://api.deepseek.com/models (官方文档 "Lists Models").
 * - GLM (z.ai): OpenAI 兼容约定 https://api.z.ai/api/paas/v4/models.
 * 未配置时 openai 协议默认走 '/models' (相对 baseUrl).
 */
export const PROVIDER_MODELS_PATHS: Record<string, string> = {
  deepseek: '/models',
  glm: '/models',
};

export const ANTHROPIC_VERSION = '2023-06-01';

function _resolveProvider(providerId: any) {
 const cfg = (PROVIDER_ENDPOINTS as any)[providerId];
 if (!cfg) {
 throw new TypeError(`CloudSummarizer: unsupported providerId '${providerId}'. Allowed: deepseek|glm (openai/anthropic 仅协议层保留, 不在设置页暴露)`);
 }
 return cfg;
}

function _resolveBaseUrl(providerId: any, config: any) {
 const ep = _resolveProvider(providerId);
 const u = (config && typeof config.baseUrl === 'string' && config.baseUrl.length >0)
 ? config.baseUrl
 : ep.baseUrl;
 return u.replace(/\/+$/, '');
}

/**
 * user传 baseUrl 时, 可能含 /v1 也可能不含 /v1. path 总以 /v1/开头.
 *避免拼成 ".../v1/v1/..." 这种重复.
 */
function _joinUrl(baseUrl: any, path: any) {
 if (path.startsWith('/v1/') && baseUrl.endsWith('/v1')) {
 return `${baseUrl}${path.slice(3)}`; //剥 path 的 /v1
 }
 return `${baseUrl}${path}`;
}

function _resolveModel(config: any) {
 const m = config && typeof config.model === 'string' ? config.model : '';
 if (!m) throw new TypeError('CloudSummarizer: config.model must be non-empty string');
 return m;
}

function _resolveApiKey(config: any) {
 const k = config && typeof config.apiKey === 'string' ? config.apiKey : '';
 if (!k) throw new TypeError('CloudSummarizer: config.apiKey must be non-empty string (caller must load from safeStorage)');
 return k;
}

/**
 * healthcheck 用: 用户配错应该 graceful返 ok:false 而不是 throw. summarize 里才 throw.
 */
function _tryResolveModel(config: any) {
 try { return _resolveModel(config); } catch { return null; }
}
function _tryResolveApiKey(config: any) {
 try { return _resolveApiKey(config); } catch { return null; }
}

export class CloudSummarizer {
 /**
 * 健康检查:走轻量 POST /chat/completions with max_tokens=1.
 *200/201 = ok,401/403 = auth fail,其它4xx/5xx = error.
 *
 * @param {object} opts
 * @param {string} opts.provider 'openai' | 'anthropic' | 'deepseek' | 'minimax'
 * @param {string} opts.model
 * @param {object} opts.config { providerId, model, apiKey, baseUrl? }
 * @param {object} opts.httpClient
 * @returns {Promise<{ok: boolean, error?: string, latencyMs?: number, status?: number}>}
 */
 async healthcheck({ config, httpClient }: any = {}) {
 if (!httpClient) return { ok: false, error: 'httpClient not provided' };
 const providerId = config && config.providerId;
 if (!providerId) return { ok: false, error: 'config.providerId required' };
 const apiKey = _tryResolveApiKey(config);
 if (!apiKey) return { ok: false, error: 'config.apiKey required' };
 let ep;
 try { ep = _resolveProvider(providerId); } catch (err: any) { return { ok: false, error: err.message }; }
 const baseUrl = _resolveBaseUrl(providerId, config);
 const modelName = _tryResolveModel(config);
 if (!modelName) return { ok: false, error: 'config.model required' };
 const url = _joinUrl(baseUrl, ep.path);

 const t0 = Date.now();
 let r;
 try {
 if (ep.protocol === 'openai') {
 const body = {
 model: modelName,
 messages: [{ role: 'user', content: 'ping' }],
 max_tokens:1,
 stream: false,
 };
 r = await httpClient.post(
 url,
 body,
 { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
 { timeout:10_000 }
 );
 } else {
 const body = {
 model: modelName,
 messages: [{ role: 'user', content: 'ping' }],
 max_tokens:1,
 };
 r = await httpClient.post(
 url,
 body,
 {
 'Content-Type': 'application/json',
 'x-api-key': apiKey,
 'anthropic-version': ANTHROPIC_VERSION,
 },
 { timeout:10_000 }
 );
 }
 } catch (err: any) {
 return { ok: false, error: (err && err.message) || 'unknown', latencyMs: Date.now() - t0 };
 }

 const latencyMs = Date.now() - t0;
 if (r.error) return { ok: false, error: r.error, latencyMs, status: r.status };
 if (r.status >=200 && r.status <300) return { ok: true, latencyMs, status: r.status };
 if (r.status ===401 || r.status ===403) {
 return { ok: false, error: `auth_${r.status}`, latencyMs, status: r.status };
 }
 return { ok: false, error: `http_status_${r.status}`, latencyMs, status: r.status };
 }

 /**
 * v3.7: 拉取 provider 最新模型列表 (GET {base}/models, OpenAI 兼容).
 *
 * @param {object} opts
 * @param {string} opts.provider 'deepseek' | 'glm' | ...
 * @param {object} opts.config { providerId, apiKey, baseUrl? }  — model 非必需
 * @param {object} opts.httpClient
 * @returns {Promise<{ok: boolean, models?: string[], error?: string, status?: number}>}
 *
 * 失败语义与 healthcheck 一致: 用户配错时 graceful 返 ok:false 而不是 throw.
 * 响应解析: OpenAI 兼容 { data: [{id}, ...] }; 拿不到 data 数组时尝试
 * data 是字符串数组 / body 本身是数组两种宽容形态.
 */
 async listModels({ config, httpClient }: any = {}) {
 if (!httpClient) return { ok: false, error: 'httpClient not provided' };
 const providerId = config && config.providerId;
 if (!providerId) return { ok: false, error: 'config.providerId required' };
 const apiKey = _tryResolveApiKey(config);
 if (!apiKey) return { ok: false, error: 'config.apiKey required' };
 let ep;
 try { ep = _resolveProvider(providerId); } catch (err: any) { return { ok: false, error: err.message }; }
 const baseUrl = _resolveBaseUrl(providerId, config);
 const modelsPath = (PROVIDER_MODELS_PATHS as any)[providerId] || '/models';
 const url = _joinUrl(baseUrl, modelsPath);

 let r;
 try {
 const headers: Record<string, string> = ep.protocol === 'anthropic'
 ? { 'x-api-key': apiKey, 'anthropic-version': ANTHROPIC_VERSION }
 : { 'Authorization': `Bearer ${apiKey}` };
 r = await httpClient.get(url, { headers, timeout: 15_000 });
 } catch (err: any) {
 return { ok: false, error: (err && err.message) || 'unknown' };
 }

 if (r.error) return { ok: false, error: r.error, status: r.status };
 if (r.status === 401 || r.status === 403) {
 return { ok: false, error: `auth_${r.status}`, status: r.status };
 }
 if (r.status <200 || r.status >=300) {
 return { ok: false, error: `http_status_${r.status}`, status: r.status };
 }
 let parsed;
 try {
 parsed = JSON.parse(r.body);
 } catch (err: any) {
 return { ok: false, error: `response_not_json: ${err.message}`, status: r.status };
 }
 const rawList = parsed && Array.isArray(parsed.data)
 ? parsed.data
 : Array.isArray(parsed) ? parsed : null;
 if (!rawList) return { ok: false, error: 'missing_data_array', status: r.status };
 const models = rawList
 .map((item: any) => (typeof item === 'string' ? item : item && item.id))
 .filter((id: any) => typeof id === 'string' && id.length > 0)
 .sort((a: string, b: string) => a.localeCompare(b));
 return { ok: true, models, status: r.status };
 }

 /**
 *调 cloud LLM 出 daily digest markdown.
 *
 * @param {object} opts
 * @param {Array<{role: string, content: string}>} opts.messages
 * @param {string} opts.provider
 * @param {string} opts.model
 * @param {object} opts.config { providerId, model, apiKey, baseUrl? }
 * @param {object} opts.httpClient
 * @param {object} [opts.meta]  透传 (dateKey / locale / sessionCount)
 * @returns {Promise<string>} markdown summary
 */
 async summarize({ messages, model, config, httpClient, signal }: any = {}) {
 if (!httpClient) throw new TypeError('CloudSummarizer.summarize: httpClient not provided');
 if (!Array.isArray(messages) || messages.length ===0) {
 throw new TypeError('CloudSummarizer.summarize: messages must be non-empty array');
 }
 const providerId = config && config.providerId;
 if (!providerId) throw new TypeError('CloudSummarizer.summarize: config.providerId required');
 if (typeof model !== 'string' || model.length ===0) {
 throw new TypeError('CloudSummarizer.summarize: model must be non-empty string');
 }
 const apiKey = _resolveApiKey(config);
 const ep = _resolveProvider(providerId);
 const baseUrl = _resolveBaseUrl(providerId, config);
 const url = _joinUrl(baseUrl, ep.path);

 let r;
 if (ep.protocol === 'openai') {
 const body = {
 model,
 messages,
 stream: false,
 temperature:0.3,
 // 思考型模型 (MiniMax-M2/M3 等) 的推理 token 计入 max_tokens，太小会截断正文
 max_tokens:8192,
 };
 r = await httpClient.post(
 url,
 body,
 { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
 { timeout: DEFAULT_TIMEOUT_MS, signal }
 );
 } else {
 // Anthropic: system message拆出, messages数组只剩 user/assistant
 const systemMsgs = messages.filter((m: any) => m && m.role === 'system');
 const chatMsgs = messages.filter((m: any) => m && m.role !== 'system');
 const body: any = {
 model,
 messages: chatMsgs,
 max_tokens:8192,
 temperature:0.3,
 };
 if (systemMsgs.length >0) {
 body.system = systemMsgs.map((m: any) => m.content).join('\n\n');
 }
 r = await httpClient.post(
 url,
 body,
 {
 'Content-Type': 'application/json',
 'x-api-key': apiKey,
 'anthropic-version': ANTHROPIC_VERSION,
 },
 { timeout: DEFAULT_TIMEOUT_MS, signal }
 );
 }

 if (r.error) {
 throw new Error(`cloud_summarize: ${r.error} (provider=${providerId} status=${r.status || 'no_status'})`);
 }
 if (r.status ===401 || r.status ===403) {
 throw new Error(`cloud_summarize: auth_${r.status} (provider=${providerId} — check API key)`);
 }
 if (r.status <200 || r.status >=300) {
 throw new Error(`cloud_summarize: http_status_${r.status} body=${(r.body || '').slice(0,200)}`);
 }
 let parsed;
 try {
 parsed = JSON.parse(r.body);
 } catch (err: any) {
 throw new Error(`cloud_summarize: response not JSON: ${err.message}; body=${(r.body || '').slice(0,200)}`);
 }

 let content = null;
 if (ep.protocol === 'openai') {
 // OpenAI兼容: choices[0].message.content
 content = parsed && parsed.choices && parsed.choices[0]
 && parsed.choices[0].message
 && typeof parsed.choices[0].message.content === 'string'
 ? parsed.choices[0].message.content
 : null;
 } else {
 // Anthropic: content[0].text
 const blocks = parsed && parsed.content;
 if (Array.isArray(blocks) && blocks.length >0 && typeof blocks[0].text === 'string') {
 content = blocks[0].text;
 }
 }
 if (content == null) {
 throw new Error(`cloud_summarize: missing content in response (provider=${providerId}); body=${(r.body || '').slice(0,200)}`);
 }

 // P71: 透出 token usage 给预算统计. 协议差异归一成 { total_tokens, prompt_tokens, completion_tokens }.
 let usage = null;
 if (parsed && parsed.usage && typeof parsed.usage === 'object') {
   if (ep.protocol === 'openai') {
     const u = parsed.usage;
     const num = (v: any) => (typeof v === 'number' ? v : null);
     usage = {
       total_tokens: num(u.total_tokens),
       prompt_tokens: num(u.prompt_tokens),
       completion_tokens: num(u.completion_tokens),
     };
   } else {
     // Anthropic: input_tokens / output_tokens
     const input = typeof parsed.usage.input_tokens === 'number' ? parsed.usage.input_tokens : 0;
     const output = typeof parsed.usage.output_tokens === 'number' ? parsed.usage.output_tokens : 0;
     usage = {
       total_tokens: input + output,
       prompt_tokens: input || null,
       completion_tokens: output || null,
     };
   }
 }
 return { content, usage };
 }
}

