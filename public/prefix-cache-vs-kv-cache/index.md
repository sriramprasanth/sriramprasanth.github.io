---
title: "Prefix Cache vs. KV Cache: How LLMs Reuse Work"
date: 2027-01-01
spoiler: "One speeds up token generation inside a single request; the other stops you from paying to re-read the same prompt across requests."
---

While researching how to cut down token usage and speed up my coding-agent sessions, I kept seeing **KV cache** and **prefix cache** mentioned together and wanted to see what each one actually does in practice. So I tested it on a small, boring ticket on my board: upgrade one dependency in a lockfile, figure out what pulls it in, write a short upgrade plan, list the verification commands, and note how to roll it back. Just four quick turns with Claude Code on Claude Sonnet 5.5 (`claude-sonnet-5-5`) at `medium` effort.

My first two turns burned `$1.51` before I even got to the upgrade plan. On the second try, the whole ticket cost `$0.14`.

I pulled up Claude Code's `/cost` (token spend) and `/context` (prompt breakdown) commands from both runs to see what KV cache and prefix cache were actually doing.

## First Try: Burning $1.51 In Two Turns

I started the way I usually do, asking Claude to inspect the manifest and lockfile without changing any files:

> Me: inspect the package manifest and lockfile for this dependency upgrade ticket. tell me whether the package is direct or transitive and which parent pulls it in. keep it short.

I had a per-session spend cap set so a quick task couldn't run away. Turn 1 hit that cap on the very first request before Claude even finished reading the files, so I raised it and asked Claude to continue:

> Me: continue analyzing the ticket and give me a 3-step upgrade plan under 120 words.

It hit the raised cap on the next request too, still without an answer. I ran `/cost`:

![Claude Code /cost output from the first run showing $1.51 and 376.3k cache writes](run1-cost.png)

`$1.51`, zero cache reads, and `376.3k` cache writes for one dependency question.

I checked the session log to see what happened. My workspace had a pile of external MCP tool servers enabled (integrations for docs, issue trackers, databases, and browsers), so Claude Code loaded `302` tool definitions at the front of the prompt before my question even started. Writing to the cache costs slightly more than normal input (the savings only come when later calls read it back), and Turn 1 alone wrote `188,960` tokens into the cache (`$0.7587`).

On Turn 2, one flaky MCP server returned 9 fewer tools (`293` instead of `302`). Because tool definitions sit near the top of the prompt, that changed the opening. Every cached token from Turn 1 was thrown out, `cache read` stayed at `0`, and Turn 2 paid another `$0.7524` to rewrite `187,384` tokens.

## Second Try: Closing The Ticket For 14 Cents

I turned off the extra MCP servers, opened a fresh session, and ran through the same ticket in four short turns:

> Me: inspect the package manifest and lockfile for this dependency upgrade ticket. tell me whether the package is direct or transitive and which parent pulls it in. keep it short.

Claude read the manifest, searched the lockfile, and confirmed it was a transitive dependency (three internal API calls in one turn, `$0.1187`). Each follow-up was a quick message:

> Me: based on what you found, give me a 3-step upgrade plan and note any breaking-change risks for the test suite.

> Me: list the exact verification commands to run after updating the lockfile.

> Me: summarize the rollback step in 2 sentences.

Then I ran `/cost`:

![Claude Code /cost output from the second run showing $0.1392 and 151.0k cache reads](run2-cost.png)

The whole 4-turn ticket cost `$0.1392`:

| Turn | What happened | Input | Cache write | Cache read | Output | Cache hit | Cost (USD) | Latency |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Cold start (3 API calls) | 6 | 26,214 | 61,118 | 774 | 70.0% | `$0.1187` | 9,133 ms |
| 2 | 3-step upgrade plan | 2 | 438 | 29,524 | 369 | 98.5% | `$0.0084` | 4,475 ms |
| 3 | Verification commands | 2 | 428 | 29,962 | 192 | 98.6% | `$0.0066` | 2,823 ms |
| 4 | 2-sentence rollback | 2 | 243 | 30,390 | 145 | 99.2% | `$0.0055` | 2,574 ms |
| **Total** | **4 turns** | **12** | **27,323** | **150,994** | **1,480** | **84.7%** | **`$0.1392`** | **19,005 ms** |

`Cache write` (`cache_creation_input_tokens`) and `Cache read` (`cache_read_input_tokens`) aren't estimated—the Claude API returns both counts directly in every response's `usage` object, and `/cost` totals them up. `Input` is just the few uncached tokens left at the very end, while `Cache hit` is the share of prompt tokens served from cache: `Cache read / (Input + Cache write + Cache read)`.

![Terminal view of Turn 2 API usage JSON and the cache hit percentage formula](run2-usage-math.png)

Even on Turn 1, the first API call wrote the `26k`-token opening into the cache and the next two tool calls inside that same turn reused it. Without caching, all `178,329` prompt tokens (`Input + Cache write + Cache read`) plus output would have cost `$0.3715`. Caching saved `$0.2322` (`62.5%`).

Where did ~30,000 tokens even come from for a lockfile question? I ran `/context`:

![Claude Code /context output showing 31.7k tokens across system prompt, tools, agents, and memory files](run2-context.png)

My own messages were only `1.3k` tokens. The rest was the system prompt (`2.5k`), system tools (`4.2k`), custom agents (`3.2k`), memory files like `CLAUDE.md` (`19.3k`), and one remaining MCP tool (`1.2k`).

## Inside One Turn: KV Cache

When a model writes a reply, it generates one word (token) at a time. To pick the next word, it looks back at everything so far and saves two small sets of notes for each token, called **Key (K)** and **Value (V)**.

Without a KV cache, it would throw those notes away after every word and re-read the whole prompt from scratch, like re-reading chapters 1 through 10 every time you write the next sentence of a book report. A **KV cache** keeps them in memory while the reply is being written, so each new word only adds its own instead of starting over.

![Excalidraw diagram comparing slow uncached generation against fast KV-cached generation](kv-cache-flow-full.svg)

That's why streamed replies come out smoothly instead of slowing down as answers get longer. Once the reply finishes, though, those notes get erased.

## Across Turns: Prefix Cache

Now I send Turn 2 asking for that 3-step upgrade plan. Nearly 30k tokens of the prompt match Turn 1 word for word.

A **prefix cache** (often called prompt caching) saves those K and V notes after a turn finishes, usually for a few minutes up to an hour. When Turn 2 arrives with the same opening text, the model skips re-reading the matching part and jumps straight to my new question. It's like marking up a 200-page manual and leaving your notes open on the desk instead of tossing them out.

![Excalidraw diagram showing Turn 2 reusing Turn 1's saved 29.5k-token opening from the prefix cache](prefix-cache-reuse-full.svg)

You see prefix caching anywhere prompts share a big opening: coding agents, multi-turn chats, repeated questions about the same document, or batch jobs with the same instructions. When it hits, the first word shows up faster and the repeated part costs 50% to 95% less, which is why Turns 2, 3, and 4 on my ticket each cost under a cent.

## Why 9 Missing Tools Broke Everything

Prefix matching stops at the first token that differs. On my first try, 9 disappearing MCP tools near the top of the prompt wiped out the cache and dropped `cache read` to `0`. Putting something dynamic like a live timestamp or request ID at the start of your prompt causes the same miss.

![Excalidraw diagram comparing a broken changing-start prompt against a fixed static-first prompt](prefix-cache-bust-full.svg)

## Same Notes, Different Lifetimes

People often talk about KV cache and prefix cache as if they were two separate features. They're the same saved K and V notes. One gets erased when a reply finishes, and the other sticks around long enough for the next turn to reuse.

![Excalidraw diagram comparing KV cache and prefix cache side by side](kv-vs-prefix-big-picture-full.svg)

Turning off the extra MCP servers took this ticket from `$1.51` (with no answer) down to `$0.14` for the whole thing—and in your own LLM apps, keeping changing details at the end of the prompt protects that exact same prefix cache.

## Resources

If you want to learn more, these are the resources I used while digging into this:

**KV cache**

- [The KV Cache: Memory Usage in Transformers](https://www.youtube.com/watch?v=80bIUggRJf4) (Efficient NLP) — clear walkthrough of how KV cache stores past K/V vectors during generation and why it takes up GPU memory.
- [How KV Cache Speeds Up LLMs for Faster AI Models on GPUs](https://www.youtube.com/watch?v=o0gkdZBtwEg) (IBM Technology) — quick overview of why caching keys and values makes token generation faster.

**Prefix cache (prompt caching)**

- [Anthropic: Prompt Caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) — how cache writes, cache reads, lifetimes, and breakpoints work in the Claude API.
- [OpenAI: Prompt Caching](https://developers.openai.com/api/docs/guides/prompt-caching) — prefix-matching rules and why static blocks belong at the start of a prompt.
- [vLLM: Automatic Prefix Caching](https://docs.vllm.ai/en/stable/features/automatic_prefix_caching/) — how self-hosted inference servers reuse KV cache blocks across requests.
