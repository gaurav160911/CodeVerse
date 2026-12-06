# Developer evaluation guide

## Onboarding

Give participants a verified candidate and its checksum, or use the bundled browser demo for interface-only exercises. Use CodeVerse itself or a small public repository with a named commit. For a private repository, run the study on the participant’s machine and collect redacted notes or a synthetic reproduction.

Explain the arrow direction, supported languages, and report fields. Ask participants to think aloud and describe the evidence they would trust before editing a project.

## Scenarios

| Task                           | Observable success                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Learn an unfamiliar repository | Locate a module, explain one outgoing and one incoming dependency, and open their evidence.                     |
| Review a proposed change       | Compare a reviewed commit, identify a changed relationship, and locate the matching baseline or current source. |
| Investigate a policy finding   | Explain the violated rule, locate the source line, and show the status of the evaluated scope.                  |
| Estimate downstream work       | Trace a direct and transitive route, explain candidate tests and coverage gaps, and export a redacted report.   |
| Test navigation recovery       | Resume via a recent folder, find a symbol quickly, and recover from a cancelled scan.                           |

## Research checklist

Record the version, fixture commit, OS, install condition, task start/end, assistance, wrong turns, success criteria, and any misleading wording. Use the same repository revision and tasks across tools. Compare steps to evidence, understanding of partial coverage, time to first useful result, and comfort reviewing a proposed change. Separate participant preference from observed behavior. Record the comparison tool version and data/storage assumptions.

## Feedback

1. What did you try to learn or decide?
2. Which evidence helped you trust the result?
3. Where did you get stuck or need help?
4. Which gaps or warnings changed your interpretation?
5. Could you reach the same conclusion with your usual tools?
6. Which single change would improve the workflow?

Submit ordinary defects through the repo’s bug template. Include a small public or synthetic fixture, exact workflow, expected and actual results, and diagnostic labels. Route sensitive security reports through [the security policy](../SECURITY.md). This protocol is prepared for recruitment. It contains no participant results.
