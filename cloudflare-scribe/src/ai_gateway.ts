// Cloudflare AI Gateway (lg-media) in front of OpenRouter.
export type OpenRouterGatewayEnv = { OPENROUTER_API_URL?: string; AI_GATEWAY_TOKEN?: string };

export const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
export const AI_GATEWAY_OPENROUTER_URL =
  "https://gateway.ai.cloudflare.com/v1/fefa8f581dde47330867051c9c1fbd0c/lg-media/openrouter/v1/chat/completions";

/** True when the response is the AI Gateway's own failure (auth, config, outage), not OpenRouter's. */
async function isAiGatewayError(response: Response) {
  if (response.status < 400) return false;
  try {
    const text = await response.clone().text();
    return text.includes('"AiGatewayError"') || (response.status === 401 && text.includes('"code":2009'));
  } catch {
    return false;
  }
}

/**
 * POST a chat completion to OpenRouter. With AI_GATEWAY_TOKEN set (and no OPENROUTER_API_URL override),
 * the call goes through the lg-media Cloudflare AI Gateway for logs and cost tracking. Bodies are unchanged.
 * Gateway-level failures fall back to OpenRouter directly; OpenRouter errors and timeouts do not.
 */
export async function openRouterFetch(env: OpenRouterGatewayEnv, init: RequestInit, fetchImpl: typeof fetch = fetch) {
  if (env.OPENROUTER_API_URL) return fetchImpl(env.OPENROUTER_API_URL, init);
  if (env.AI_GATEWAY_TOKEN) {
    try {
      const response = await fetchImpl(AI_GATEWAY_OPENROUTER_URL, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string>),
          "cf-aig-authorization": `Bearer ${env.AI_GATEWAY_TOKEN}`,
          "cf-aig-metadata": JSON.stringify({ worker: "scribe-automation" }),
        },
      });
      if (!(await isAiGatewayError(response))) return response;
      console.warn(`AI Gateway error ${response.status}; calling OpenRouter directly`);
    } catch (error) {
      const name = (error as Error)?.name;
      if (name === "TimeoutError" || name === "AbortError") throw error;
      console.warn("AI Gateway unreachable; calling OpenRouter directly");
    }
  }
  return fetchImpl(OPENROUTER_CHAT_URL, init);
}
