# Automatic selection in Ugo

Auto is the initial mode. The header shows **Automatico**; selecting **Scelta manuale**
reveals harness, model and reasoning controls. An explicit manual preference survives
reloads. Legacy saved models and reasoning levels do not opt a user out of Auto.

## Decision sequence

1. Classify the submitted or transcribed request locally, using Italian/English intent
   rules in `ugo/autoselect/tasks.py`. No classifier API call or prompt is sent.
2. Collect the minimum capabilities for every detected step, plus attachment and named
   app/service requirements. Mixed work uses the most constrained execution step for
   preferences: named destinations, app actions, artifact production, technical work,
   information gathering, then text work. This ordering is a heuristic, not a benchmark.
3. Keep available, ranked adapters with the required capabilities and no known exhausted
   allowance. Evaluate each family's `all_of` and complete `any_of` alternatives.
4. Select the best remaining global tier. Compare remaining allowance fractions only
   when every tied candidate reports one; otherwise prefer the current harness, then
   a stable harness ID. Confidence is explanatory metadata, not another score.
5. Use that harness's advertised default model (or first advertised model) and the
   smallest supported reasoning level. Never invent model IDs or reasoning values.

The three implemented adapters are Codex, Claude Code and Copilot. Other policy entries
remain future candidates until an adapter exists. The JSON snapshot ships with Ugo;
there is no central fetch service or per-instance learning.

A native conversation stays on its owning harness, including after reload. **Nuovo
incarico** makes the next message eligible for a fresh choice. The working directory
is preserved when Auto chooses another harness. Ugo does not transfer hidden context,
retry a partially executed action on another harness, or replay after a quota failure.
If no candidate qualifies, the message explains missing tools or availability.

## Reasoning

Ordinary work uses the lowest advertised level (`none`, `minimal`, `low`, or whichever
minimum the adapter offers), even if the native default is high. Long prompts alone do
not increase it. A theorem proof, security audit, or multiple concrete signals such as
distributed architecture plus concurrency can request `medium`. Explicit “think deeply”
or “ragiona a fondo” can request `high`. An explicit quick/brief instruction takes priority.
Auto never escalates its requested budget above `high`; a new ordinary message resets
to the minimum. Actual levels are clamped to what the provider offers, even if its
minimum is higher. Unknown level names retain their provider order;
Ugo cannot infer their cost. If no reasoning control is advertised, Ugo sends none and
the UI reports that the provider controls it.

ACP configuration can appear only after session creation. Ugo reads the resulting
catalog and applies the selected reasoning option **before** sending the prompt,
using native `session/set_config_option`. Manual mode uses the same native controls.

## Usage availability

| Adapter | Information used | Limit |
| --- | --- | --- |
| Codex | `account/rateLimits/read` and update events, combining subscription windows | Unsupported reads remain unknown; unrelated model buckets are excluded. |
| Claude Code | SDK rate-limit events from actual use, retaining limiting windows | No speculative prompt to obtain a balance; model-specific events do not rank the default alias. |
| Copilot | Unknown | The adapter currently exposes no comparable allowance read. |

Reads have a two-second deadline. Observations expire after 90 seconds, except known
exhaustion with a future reset. A passed reset becomes unknown until refreshed.
Unknown means eligible under the existing subscription-only setup, without a claim
that credit is unlimited. Fractions are a rough headroom tie-breaker, not comparable
currency or an estimate of task cost. No paid resets or purchases are performed.
Separate media-generation balances are not checked by this router.

## Specialized tools and local profiles

Adapters expose their supported native file/terminal/repository routes. Web and image
capabilities are taken from supported adapter configuration/negotiation where available.
This does not prove every native action is authorized: provider approvals and runtime
filesystem/network restrictions still apply.

There is no general MCP/skill/app discovery layer yet. For tools already connected and
verified in a workspace, set `UGO_AUTOSELECT_PROFILES` to an absolute JSON file path.
Profiles add eligibility facts; they do not install tools, authenticate services, grant
permissions, or change credit limits. An omitted profile adds no specialized capability.

Example for a Codex installation with a working Premiere connection in one folder:

```json
{
  "version": 1,
  "engines": {
    "codex": {
      "workspaces": ["/absolute/path/to/video-project"],
      "capabilities": [
        "video.inspect", "video.process", "video.verify",
        "target_app.read", "target_app.edit", "target_app.verify"
      ],
      "apps": ["premiere"],
      "services": [],
      "disabled_capabilities": []
    }
  }
}
```

Capabilities and named bindings apply only inside the listed folders after resolving
symlinks. `disabled_capabilities` removes capabilities for that engine globally.
Capability IDs come from `task-families.json` → `capability_definitions`. App/service
IDs come from `tasks.py` → `APPS` / `SERVICES`. The configured tool must operate on the
actual requested account and native project; a name in this file alone cannot prove
access. Keep profiles narrow and remove capabilities when access changes. Invalid
profiles fail visibly. A generic FFmpeg setup must not declare Premiere access.

The initial classifier is deterministic and incomplete: it recognizes common operations
and step separators, not arbitrary language, negation or every app name. It does not
inspect attachment contents during classification. Unknown requests use the general
family and recognized extra constraints; native permissions remain authoritative.
Manual mode is the explicit escape hatch for a misclassified request. Additional
language patterns and capability discovery can be added without changing global tiers.

Protocol references: [Codex app-server](https://learn.chatgpt.com/docs/app-server),
[ACP session configuration](https://agentclientprotocol.com/protocol/v1/session-config-options).
Preference evidence remains in [the global table](README.md).
