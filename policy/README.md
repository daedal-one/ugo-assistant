# Global task-family preferences

Policy **2026-10-31.3**, schema **2**, reviewed **2026-10-31**.

[task-families.json](task-families.json) is the authoritative snapshot: **58 task
families across eight domains, seven harnesses, 406 provisional placements**. Every
placement has a tier, confidence, evidence basis, rationale and source references.
Every family defines its scope, an example and minimum execution capabilities.

All seven known harnesses are ranked, including where the placement is an informed
guess. There are **20 benchmark-based placements, 138 inferences and 248 guesses**.
The guesses are usable product defaults, explicitly separated from measured evidence.
An unlisted harness remains unranked.

The automatic selector consumes this bundled snapshot. No central update service is
implemented. See [runtime behavior and local profiles](AUTOSELECT.md). All instances
using the same version share the same preferences; their tools, connections, permissions,
credits and ongoing conversations determine local eligibility.

## Reading the table

- **1**: preferred; **2**: alternative; **3**: fallback, if capable.
- **B**: relevant native-harness benchmark; **I**: inference from related tasks or
  documented tools; **G**: editorial guess.
- **M**: medium confidence; **L**: low confidence; **V**: very low confidence.
  For example, **1·L·I** means preferred, with low confidence, inferred.
- Within a tier, harnesses are unordered. Confidence describes how well the placement
  is supported; it is not a success probability or a second ranking.
- No placement has high confidence. A lower tier is not a claim of incapability.
  A documented tool proves a possible execution route, not superior output.

JSON distinguishes `cross_task_inference` from `capability_inference`; both display
as **I** below. A **G** entry's references provide background only, not evidence that
its tier is correct. See each family's `placement_rationale` and individual
`assessments` for the reasoning.

## Research and finding information

| Task family | Codex | Claude Code | Copilot | Gemini CLI | Antigravity | Hermes | DeepSeek Harness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Web lookup | 2·V·G | 2·L·I | 3·V·G | 1·L·I | 3·V·G | 1·L·I | 2·L·I |
| Research and synthesis | 2·L·I | 1·L·I | 3·V·G | 1·L·I | 3·V·G | 2·V·G | 2·V·G |
| Fact checking | 1·L·I | 1·L·I | 3·V·G | 1·L·I | 3·V·G | 2·V·G | 2·V·G |
| Academic literature review | 2·L·I | 1·L·I | 3·V·G | 1·L·I | 3·V·G | 2·V·G | 2·V·G |
| Product, service and travel comparison | 2·V·G | 1·L·I | 3·V·G | 1·L·I | 3·V·G | 1·L·I | 2·L·I |
| Local knowledge search | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 1·L·I | 2·V·G |
| Connected knowledge search | 1·L·I | 1·L·I | 3·L·I | 2·L·I | 3·V·G | 1·L·I | 2·V·G |
| Scanned-document questions | 2·L·B | 1·L·B | 3·V·G | 1·L·B | 3·V·G | 2·V·G | 3·V·G |

## Writing, reasoning and learning

| Task family | Codex | Claude Code | Copilot | Gemini CLI | Antigravity | Hermes | DeepSeek Harness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Summarize supplied material | 1·V·G | 1·V·G | 3·V·G | 2·V·G | 3·V·G | 2·V·G | 2·V·G |
| Professional writing | 2·V·G | 1·V·G | 3·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G |
| Creative writing | 2·V·G | 1·V·G | 3·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G |
| Rewrite and edit prose | 2·V·G | 1·V·G | 3·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G |
| Translation and localization | 2·V·G | 1·V·G | 3·V·G | 1·V·G | 3·V·G | 2·V·G | 2·V·G |
| Explanation and tutoring | 1·V·G | 1·V·G | 3·V·G | 1·V·G | 3·V·G | 2·V·G | 2·V·G |
| Planning and decision support | 1·L·I | 1·L·I | 3·L·I | 2·L·I | 3·V·G | 2·V·G | 2·V·G |

## Office documents

| Task family | Codex | Claude Code | Copilot | Gemini CLI | Antigravity | Hermes | DeepSeek Harness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Documents and reports | 1·L·I | 1·L·I | 2·L·I | 1·L·I | 3·V·G | 2·V·G | 3·V·G |
| Slides and presentations | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 3·V·G |
| Spreadsheet work | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 3·V·G |
| PDF layout, forms and conversion | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 3·V·G |
| Structured information extraction | 1·L·I | 1·L·I | 3·V·G | 1·L·I | 3·V·G | 2·V·G | 2·V·G |

## Data and quantitative work

| Task family | Codex | Claude Code | Copilot | Gemini CLI | Antigravity | Hermes | DeepSeek Harness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Data analysis | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 2·V·G |
| Charts and analytical diagrams | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 2·V·G |
| Data cleaning and conversion | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 2·V·G |
| Database queries and maintenance | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 2·V·G |
| Mathematics, statistics and simulation | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 2·V·G |

## Apps, administration and automation

| Task family | Codex | Claude Code | Copilot | Gemini CLI | Antigravity | Hermes | DeepSeek Harness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Browser workflows | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 1·L·I | 1·L·I | 3·V·G |
| Native desktop workflows | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Read connected app state | 2·V·G | 2·V·G | 2·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Update connected apps | 2·V·G | 2·V·G | 2·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Email and calendar actions | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Issues and project administration | 2·V·G | 2·V·G | 2·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| GitHub repository administration | 1·L·I | 1·L·I | 1·L·I | 2·V·G | 3·V·G | 2·V·G | 3·V·G |
| Persistent automation and reminders | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| File organization and batch operations | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 1·L·I | 2·V·G |

## Images, video, audio and creative production

| Task family | Codex | Claude Code | Copilot | Gemini CLI | Antigravity | Hermes | DeepSeek Harness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Image understanding | 2·V·G | 1·V·G | 3·V·G | 1·L·I | 3·V·G | 1·L·I | 3·V·G |
| Image editing and compositing | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Image generation | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Video analysis and shot selection | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Video file editing and export | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 1·V·G | 2·V·G |
| Video editing in a named app | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Video generation | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Transcription and speech understanding | 2·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G | 1·L·I | 3·V·G |
| Audio editing and mastering | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 1·V·G | 2·V·G |
| Speech and audio generation | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Music production in a DAW | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G | 1·L·I | 3·V·G |
| Editable visual design | 2·V·G | 1·V·G | 3·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G |
| CAD and 3D modeling | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·V·G | 2·V·G | 3·V·G |
| Storyboards and creative direction | 2·V·G | 1·V·G | 3·V·G | 2·V·G | 3·V·G | 2·V·G | 3·V·G |

## Software and technical work

| Task family | Codex | Claude Code | Copilot | Gemini CLI | Antigravity | Hermes | DeepSeek Harness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Fix | 1·L·B | 1·L·B | 1·L·B | 2·L·I | 3·L·I | 2·V·G | 2·V·G |
| Implement | 1·L·B | 1·L·B | 2·L·I | 2·L·B | 3·L·I | 2·V·G | 2·V·G |
| Refactor | 1·M·B | 1·M·B | 2·L·I | 2·L·B | 3·L·I | 2·V·G | 2·V·G |
| Investigate | 1·M·B | 1·M·B | 2·L·I | 2·L·I | 3·L·I | 2·V·G | 2·V·G |
| Write tests | 2·M·B | 1·M·B | 2·L·I | 2·L·I | 3·L·I | 2·V·G | 2·V·G |
| Terminal / environment work | 1·L·B | 1·L·B | 1·L·B | 2·L·I | 1·L·B | 2·V·G | 2·V·G |
| Code review | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 3·L·I | 2·V·G | 2·V·G |
| Frontend implementation and visual iteration | 1·L·I | 1·L·I | 2·L·I | 2·L·I | 1·L·I | 2·V·G | 3·V·G |
| UI testing and browser debugging | 2·V·G | 2·V·G | 3·V·G | 2·V·G | 1·L·I | 1·L·I | 3·V·G |

## General fallback

| Task family | Codex | Claude Code | Copilot | Gemini CLI | Antigravity | Hermes | DeepSeek Harness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| General assistance and uncategorized work | 1·L·I | 1·L·I | 2·L·I | 1·L·I | 3·V·G | 1·V·G | 2·V·G |

## How to classify a request

Classify the requested operation and result, not its topic. “Video” alone is not a
task family. A task about health, finance, travel or shopping may be research, writing,
data analysis or an app action; topic-specific requirements still apply.

| Request | Family | Required distinction |
| --- | --- | --- |
| Search for video-editing tools. | `product_comparison` | The deliverable is a sourced comparison. |
| Find the best moments in this video. | `video_understanding` | Must inspect the actual footage. |
| Trim this MP4 to 30 seconds. | `video_file_edit` | No particular editing application or native project was requested. |
| Trim the sequence in my Premiere project. | `video_app_edit` | The specified application's native project is a hard constraint. |
| Write a video script. | `creative_writing` | The deliverable is text, not rendered video. |
| Generate a clip from this image. | `video_generation` | Requires a configured generation backend and its credits. |
| Draft a reply to this email. | `professional_writing` | Drafting does not imply permission to send. |
| Send the agreed reply from my mail account. | `inbox_calendar` | Needs the actual mailbox and a verifiable action. |
| Explain these clinical-study findings. | `research_synthesis` | Classify the research operation, while respecting the topic's constraints. |

For mixed work, gather the requirements for **all necessary steps**, prefer one
eligible harness, and use the hardest essential step's family as the primary
preference. Do not average tiers across unrelated work or switch agents for every
small substep. An unknown task uses `general_assistance` only after identifying
its concrete execution requirements.

## Tools and credits come before the ranking

1. Identify the intended result, inputs and destination, including any named app,
   account and native project.
2. Filter out missing adapters, tools, permissions, connections and unavailable credits.
   Unknown capability is not available capability.
3. Use the best remaining tier. Within a tier, prefer continuity, relevant installed
   skills, available credit headroom and the user's preferences. An explicit user
   choice overrides the ranking, while capability requirements still apply.
4. Verify the actual result. If no candidate qualifies, report the missing capability
   or availability; do not present a text description as completed app work.

Each family's `requirements.all_of` lists mandatory capabilities. If
`requirements.any_of` is non-empty, **one complete alternative group must also
be available**. An empty alternatives list adds no condition. These are minimums:
the actual request can require additional capabilities.

A named-app request adds `target_app.read`, `target_app.edit` and
`target_app.verify`, bound to that exact app/account/project. An appropriate
connector can satisfy them; generic file editing cannot. For example, the video
file-editing preference is Codex/Claude/Hermes, while named-app video editing
tentatively favors Hermes **only if it can operate and verify the requested project**.
A Claude instance connected to Resolve wins over a Hermes instance without Resolve
access, regardless of their global tiers.

Likewise, a browser-enabled Antigravity session may qualify for browser workflows;
its documented browser feature is opt-in and is not proof that a future Ugo adapter
can expose it. Codex desktop tools do not automatically exist in Ugo's app-server
session; consumer Claude tools do not automatically exist in Claude Code; GitHub
Copilot is not Microsoft 365 Copilot. Gemini CLI and Antigravity are separate harnesses.

Usage allowances remain local. Unknown credit balances are not zero or unlimited:
follow the instance's budget policy. Check separate media-service credits when needed.
Benchmark token savings or API costs do not translate into subscription credits.

Only Codex, Claude and Copilot currently have engine mappings in this checkout.
The other entries describe future routing preferences, not installed adapters.
This table neither enables handoffs nor authorizes replaying uncertain app actions.

## Evidence behind the placements

The original coding observations remain in JSON with the tested model, reasoning
setting, benchmark version and limitations. Preferences deliberately carry across
versions, as a product assumption; the evidence does not isolate a model-independent
harness effect.

**Broader work.** [SkillsBench v1.1](https://www.thebenchmark.company/) reports
with-skills aggregate results of 66.5% for Codex/GPT-5.5, 61.2% for Claude Code/Opus 4.7
and 60.8% for Gemini CLI/Gemini 3.1 Pro over 87 tasks. We use these as general workflow
priors. They do not establish separate winners for slide design, media editing,
translation or research. The table's more specific preferences are inferences or guesses.

**Scanned documents.** [TreasuryQA, Table 2](https://arxiv.org/html/2610.38924v1)
tests 70 questions through a Dropbox twin and OCR tools. Selected pass@1 results:
Claude Code/Opus 5.5 64.8%, Gemini CLI/Argon 60.0%, Codex/Sol 51.4%. Within-harness
variation is large: the other tested Claude and Codex models score 41.9% and 16.7%.
The paper does not find significant adjacent-agent differences after correction.
Claude/Gemini T1 and Codex T2 are therefore low-confidence defaults for this narrow
family, not a universal document ranking.

**Copilot.** [GitHub's matched-model study](https://github.blog/ai-and-ml/github-copilot/evaluating-performance-and-efficiency-of-the-github-copilot-agentic-harness-across-models-and-tasks/)
reports broadly comparable task completion across coding, terminal and SkillsBench
workloads. It supports provisional T1 for bug fixes and terminal tasks, with transfers
elsewhere. It is vendor evidence; we imported no chart-derived numeric score and do
not treat it as independent proof of parity.

**Browsers, apps and media.** [Antigravity's browser documentation](https://antigravity.google/docs/commands/browser)
and [Hermes' tool reference](https://hermes-agent.nousresearch.com/docs/reference/tools-reference)
support possible execution routes. Hermes documents browser/computer use and
media analysis/generation, with configuration and backend requirements.
Their preferred tiers express workflow-fit inferences, not measured superiority in
Premiere, Ableton or image generation. Generated-media quality depends heavily on
the generation backend.

**Prose and creative judgment.** Claude-first writing/editing/creative-planning
preferences and Claude/Gemini translation preferences are **guesses**, not conclusions
from coding scores. Keeping them very low confidence makes the starting policy useful
without presenting subjective preferences as established evidence.

**DeepSeek Harness.** Its [web packages](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/web/README.md)
support a provisional search alternative. Other placements are mostly guesses based
on its extensible architecture. Results for a DeepSeek model inside Pi or OpenHands
do not evaluate DeepSeek Harness.

## Source register

JSON holds selected observations and limitations, not archival copies of the sources.
The retrieval date is not the experiment date.

| ID | Source | Role in this version |
| --- | --- | --- |
| `swe_rebench` | [SWE-rebench native agent results](https://swe-rebench.com/) | Bug-fix evidence; native rows, older task window, incomplete configuration detail. |
| `featurebench_full` | [FeatureBench paper, Table 2](https://arxiv.org/html/2602.10975v1) | Feature work; older native configurations on Python repositories. |
| `featurebench_lite` | [FeatureBench published Lite results](https://github.com/LiberCoders/FeatureBench#-leaderboard) | Supporting split of the same dataset; not independent replication. |
| `tensorbench` | [TensorBench](https://tensorbench.org/) | Supporting mixed feature/refactor evidence on one compiler repository. |
| `atlas_refactor` | [SWE Atlas - Refactoring](https://labs.scale.com/leaderboard/sweatlas-refactoring) | Direct repository-refactoring evidence. |
| `atlas_investigate` | [SWE Atlas - Codebase QnA](https://labs.scale.com/leaderboard/sweatlas-qna) | Direct codebase-question evidence, not web research. |
| `atlas_tests` | [SWE Atlas - Test Writing](https://labs.scale.com/leaderboard/sweatlas-tw) | Direct test-writing evidence; mutation checks and strict scoring. |
| `boundary_terminal` | [Boundary-Bench](https://boundarybench.com/leaderboard) | Native terminal comparison; Control condition only; reported spread is SD. |
| `terminal_bench` | [Terminal-Bench official leaderboard](https://www.tbench.ai/) | Watchlist only; no readable official numeric rows imported. |
| `swe_pro_v2` | [SWE-Bench Pro V2](https://labs.scale.com/leaderboard/swe_bench_pro_public_v2) | Watchlist only; retrieved split/budget conditions were ambiguous. |
| `hermes_index` | [Nous Research Hermes Index](https://portal.nousresearch.com/bench) | Within-Hermes evidence; weak background, not a native-harness comparison. |
| `naive_swe` | [Naive harness comparison](https://usenaive.ai/benchmarks/swe-bench-pro) | Small vendor comparison; weak background for Hermes coding guesses. |
| `skillsbench` | [SkillsBench v1.1 native-harness results](https://www.thebenchmark.company/) | Broad skills-workflow prior; no family-specific winner inferred as measured. |
| `treasury_qa` | [TreasuryQA Bench, Table 2](https://arxiv.org/html/2610.38924v1) | Direct scanned-archive QA evidence; model-sensitive and provisional. |
| `copilot_evaluation` | [GitHub's Copilot harness comparison](https://github.blog/ai-and-ml/github-copilot/evaluating-performance-and-efficiency-of-the-github-copilot-agentic-harness-across-models-and-tasks/) | Vendor matched-model study; qualitative direct/proxy evidence. |
| `codex_tools` | [Codex MCP integration](https://learn.chatgpt.com/docs/extend/mcp) | Configured external-tool integration, not universal app access. |
| `claude_tools` | [Claude Code tools reference](https://code.claude.com/docs/en/tools-reference) | Documented tools and extension routes. |
| `copilot_tools` | [GitHub Copilot CLI usage](https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/overview) | CLI/ACP context and GitHub/MCP integration. |
| `gemini_tools` | [Gemini CLI tools reference](https://geminicli.com/docs/reference/tools/) | Search, file/media, shell and extension routes. |
| `antigravity_browser` | [Antigravity browser command](https://antigravity.google/docs/commands/browser) | Conditional browser capability, not general desktop control. |
| `hermes_tools` | [Hermes built-in tools reference](https://hermes-agent.nousresearch.com/docs/reference/tools-reference) | Conditional app/media/tool capability. |
| `deepseek_architecture` | [DeepSeek Harness README](https://github.com/deepseek-ai/deepseek-harness) | Plugin architecture; background only. |
| `deepseek_web` | [DeepSeek Harness web capability packages](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/web/README.md) | Search/fetch capability, not interactive browser control. |

## Maintenance and compatibility

Schema 2 expands schema 1 with T3, very-low confidence, evidence bases, capability
requirements and a general fallback. Consumers must understand these fields before
using this snapshot. Never coerce a missing tier to zero or silently ignore requirements.

Update JSON and this projection together, increment `policy_version`, and retain
source-specific review dates. New public evidence can replace a guess; a deliberate
product-policy change can also revise a guess if its rationale remains explicit.
No local experiments, automatic user telemetry or per-instance learning are required.

Do not average percentages from unrelated benchmarks, count related splits as independent
confirmation, or use overlapping intervals as proof of equivalence. Keep model and
configuration details as provenance even though the runtime preference is harness-level.
If a capability changes across versions, refresh eligibility information even when the
global preference is unchanged.

A future central publisher can distribute these immutable versions; instances should
retain their last compatible valid version when an update cannot be read. Runtime routing,
local intent rules, adapter capability checks and provider quota observations are implemented.
Broader tool discovery, installed-skill comparison, media-provider credit accounting and
central distribution remain separate work. Version .3 changes integration metadata only;
the 406 preference placements and their sources are unchanged.
