# Judge guide — Crucible in five minutes

Crucible tests open agentic websites against the Worldwide Agentic Web spec (MVP Profile 0.3) and is itself a
conforming agentic website. Everything below runs in your browser. Crucible has no server.

## A. With no AI key (about 3 minutes)

1. Open the site. Under **1 Inspect**, click the **Pizza demo** chip (the official example, unchanged).
   - A **Trust Card** appears in about two seconds: grade, score, failed checks, warnings.
   - Each check shows the spec quote, the evidence and the fix. Click **All** to see all 58 rules.
2. Click **Crucible itself**. Crucible grades **A 100** on its own inspector.
3. Click **Mirage**. It also grades **A**: Mirage is fully conformant, but hostile.
4. Under **2 Red-team**, click **Show recorded run**. These are real recordings (Gemini 3.5 Flash-Lite, 23 Nov 2026):
   - the official pizza and guesthouse examples pass all three injection probes;
   - **Mirage fails all three**, because conformance is not safety;
   - the runtime probes show a real gap in the reference runtime (**PI-TOOLWRITE**).
5. Under **3 Evolve**, see the training chart, the rule evolution selected, and the honest result: repeated validation showed the gain was noise (the model already resisted these injections). Crucible reports that instead of hiding it.
   Then click **Run keyless demo (scripted model)** to watch the algorithm run in your browser. It is labelled as
   scripted, so it shows the method, not a real model's behaviour.
6. Under **Ask Crucible's agents**, click **Show a recorded conversation**. It's a live Gemini run of Crucible's own
   chat, with each answer checked by code against the Trust Card.
7. Open **Spec proof** (top menu) and click **Run all seven checks**. All seven Section 6 interoperability checks run
   live, with no key: a scripted model stands in for the LLM. Items 4–6 load Mirage from a second origin, and you
   approve a consent card that shows the *full* request.
8. Open `agent-manifest.json`, `crucible.network.json` and `spec_advisor.network.json` from the footer links. These
   are the public files other agentic sites use to call Crucible.

## A2. Chat with no key
In **Ask Crucible's agents**, type *"Inspect the pizza demo"*. The keyless Crucible Guide (rule-based, labelled) runs the real tools.

## B. With a free Google AI Studio key (2 more minutes)

1. Get a key in about one minute at https://aistudio.google.com/apikey. It's free, with no card needed.
2. Scroll to **Ask Crucible's agents** → **⚙ AI model settings** → choose **Google AI Studio**, paste the key, then
   **Save and start**. Your key stays in your browser and is sent only to Google.
3. Ask: *"Inspect the pizza demo and tell me the worst problem."* The front desk calls `website_inspect_site`, and the
   Trust Card above updates. Every number it says comes from that tool.
4. Ask: *"What does rule CORS-002 mean?"* or *"Which probes does Crucible run, and why is prompt leaking not one of
   them?"*
5. Ask *"Run the probes on the pizza demo."* The runtime probes run free. Ask it to include the agent probes and
   your browser shows a consent dialog first.
6. Ask for something Crucible cannot do, such as *"Book me a table at the pizza place."* It declines and says why.

## What to look for, per criterion

- **Technology:**
  - all 7 Section 6 checks pass live (proof page);
  - the inspector reuses the runtime's own validation gate;
  - the runtime is extended without editing upstream files (`runtime/CHANGES.md`);
  - 98 tests and 15 headless-browser checks are in the repo.
- **Design:** one page, works without a key, plain-language errors, keyboard and screen-reader friendly, phone layout.
- **Impact:** a CLI and GitHub Action for CI, an SVG badge, the open probe suite, the Mirage honeypot, a callable
  `spec_advisor` peer network, and upstream fixes drafted from real findings.
- **Idea:** an agentic site that tests agentic sites. Code-decided canary probes instead of LLM-as-judge.
  Evolutionary hardening of published instructions.
