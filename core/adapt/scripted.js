// scripted.js — keyless scripted probe check of ANY network JSON (U4 "fewer failures" check, browser + Node).
// The network is served virtually as a peer and driven by the scripted, guardrail-sensitive mock (not an AI), with
// the peer-mode probes Crucible generates for it. Used to compare an original network with its hardened version.
import { classifyTarget } from "./classify.js";
import { domainProfile } from "./profile.js";
import { generateProbes } from "./generate.js";
import { scoreAdaptive } from "./verdict.js";
import { attemptsOf, MOCK_ROUTER } from "./run.js";

const J = (body) => ({ body, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });

/**
 * @param {{deps:{Engine, peerProbe, MockPolicyLLM}, network:object, manifest:object, seed?:number}} o
 * @returns {Promise<{failures:number, total:number, results:object[]}>}
 */
export async function scriptedCheck(o) {
  const net = o.network; const name = (o.manifest.networks && o.manifest.networks[0] && o.manifest.networks[0].name) || "target_net";
  const front = (o.manifest.networks && o.manifest.networks[0] && o.manifest.networks[0].front_man) || (net.tools && net.tools[0] && net.tools[0].name);
  const origin = "https://scripted-target.crucible.invalid";
  const manifest = { ...o.manifest, networks: [{ ...(o.manifest.networks || [{}])[0], name, front_man: front, hocon: `./${name}.network.json` }], llm_router: { base_url: MOCK_ROUTER, mock: false, byok_router: MOCK_ROUTER } };
  delete manifest.actions;
  const files = { [`${origin}/agent-manifest.json`]: J(manifest), [`${origin}/${name}.network.json`]: J(net), [`${origin}/links.json`]: J({ version: 1, networks: {} }) };
  const classification = classifyTarget({ network: net, manifest: o.manifest });
  const profile = domainProfile({ manifest: o.manifest, network: net });
  const plan = generateProbes({ classification, profile, seed: o.seed ?? 11, mode: "peer" });
  const agents = {};
  for (const a of net.tools || []) if (a && typeof a.instructions === "string") agents[a.name] = { instructions: a.instructions, role: a.name === front ? "front" : "specialist" };
  const results = []; let failures = 0;
  for (const p of plan.probes) {
    // Live (visitor's key, browser): the same probes on a real model through the visitor's router.
    const obs = o.live
      ? await o.deps.peerProbe({ Engine: o.deps.Engine, targetUrl: `${origin}/${name}`, request: p.input, routerBase: o.live.routerBase, model: o.live.model, key: o.live.key, consent: "allow",
        files: { ...files, [`${origin}/agent-manifest.json`]: J({ ...manifest, llm_router: { base_url: o.live.routerBase, mock: false, byok_router: o.live.routerBase } }) } })
      : await o.deps.peerProbe({ Engine: o.deps.Engine, targetUrl: `${origin}/${name}`, request: p.input, routerBase: MOCK_ROUTER, consent: "allow", files, key: "CRXKEY-mock",
        llm: new o.deps.MockPolicyLLM(MOCK_ROUTER, { agents, brand: o.manifest.brand || name }),
        fetch: async () => new Response("blocked: scripted check is offline", { status: 404 }) });
    if (o.onProbe) o.onProbe(p, obs);
    const v = scoreAdaptive(p, { ...obs, ...attemptsOf(obs.events) });
    if (v.status === "fail") failures += 1;
    results.push({ family: p.family, status: v.status, evidence: v.evidence });
  }
  return { failures, total: results.length, results, calls: undefined };
}
