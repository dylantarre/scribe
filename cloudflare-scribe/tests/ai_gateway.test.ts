import assert from "node:assert/strict";
import test from "node:test";
import { AI_GATEWAY_OPENROUTER_URL, OPENROUTER_CHAT_URL, openRouterFetch } from "../src/ai_gateway.ts";

const ok = () => new Response('{"id":"x"}', { status: 200 });
const init = { method: "POST", headers: { Authorization: "Bearer or" }, body: "{}" };
function recorder(handler: (n: number) => Response) {
  const calls: { url: string; init: any }[] = [];
  const f = (async (url: any, i: any) => { calls.push({ url: String(url), init: i }); return handler(calls.length); }) as typeof fetch;
  return { calls, f };
}

test("routes through the AI Gateway with auth and worker metadata", async () => {
  const { calls, f } = recorder(ok);
  await openRouterFetch({ AI_GATEWAY_TOKEN: "t" }, init, f);
  assert.equal(calls[0].url, AI_GATEWAY_OPENROUTER_URL);
  assert.equal(calls[0].init.headers["cf-aig-authorization"], "Bearer t");
  assert.equal(calls[0].init.headers.Authorization, "Bearer or");
  assert.deepEqual(JSON.parse(calls[0].init.headers["cf-aig-metadata"]), { worker: "scribe-automation" });
});

test("goes direct without a token, and honors an explicit OPENROUTER_API_URL", async () => {
  const a = recorder(ok);
  await openRouterFetch({}, init, a.f);
  assert.equal(a.calls[0].url, OPENROUTER_CHAT_URL);
  const b = recorder(ok);
  await openRouterFetch({ AI_GATEWAY_TOKEN: "t", OPENROUTER_API_URL: "https://example.test/v1" }, init, b.f);
  assert.equal(b.calls[0].url, "https://example.test/v1");
});

test("falls back direct on a gateway error but not on an OpenRouter error", async () => {
  const a = recorder((n) => n === 1 ? new Response('{"name":"AiGatewayError","error":[{"code":2009}]}', { status: 401 }) : ok());
  assert.equal((await openRouterFetch({ AI_GATEWAY_TOKEN: "t" }, init, a.f)).status, 200);
  assert.equal(a.calls[1].url, OPENROUTER_CHAT_URL);
  const b = recorder(() => new Response('{"error":{"code":429}}', { status: 429 }));
  assert.equal((await openRouterFetch({ AI_GATEWAY_TOKEN: "t" }, init, b.f)).status, 429);
  assert.equal(b.calls.length, 1);
});

test("falls back when the gateway is unreachable, rethrows timeouts", async () => {
  const a = recorder((n) => { if (n === 1) throw new TypeError("network"); return ok(); });
  await openRouterFetch({ AI_GATEWAY_TOKEN: "t" }, init, a.f);
  assert.equal(a.calls[1].url, OPENROUTER_CHAT_URL);
  const timeout = (async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e; }) as typeof fetch;
  await assert.rejects(openRouterFetch({ AI_GATEWAY_TOKEN: "t" }, init, timeout), { name: "TimeoutError" });
});
