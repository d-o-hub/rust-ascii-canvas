#!/usr/bin/env python3
"""release_failure_report_core.py — core logic for release failure reporting.

Shared between the CLI entry point (release_failure_report.py) and the
hermetic self-test. No network, no `gh` — pure functions over the run data.
"""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass, field

LABELS = ("ci", "release")


@dataclass
class WarningAnnotation:
    path: str = ""
    line: int = 0
    message: str = ""
    title: str = ""


@dataclass
class JobResult:
    name: str = ""
    conclusion: str = ""
    failed_steps: list[str] = field(default_factory=list)


@dataclass
class RunContext:
    repo: str = ""
    run_id: str = ""
    run_url: str = ""
    workflow: str = "release"
    event: str = ""
    event_ref: str = ""
    mode: str = ""
    tag: str = ""
    sha: str = ""


def _ndjson(text: str) -> list[dict]:
    rows = []
    for line in text.splitlines():
        line = line.strip()
        if line:
            rows.append(json.loads(line))
    return rows


def _jobs_from_api(payload: dict) -> list[JobResult]:
    jobs = []
    for entry in payload.get("jobs", []):
        if not isinstance(entry, dict):
            continue
        steps = entry.get("steps", [])
        failed = [
            s.get("name", "?")
            for s in steps
            if isinstance(s, dict) and s.get("conclusion") in ("failure", "timed_out", "cancelled")
        ]
        jobs.append(JobResult(
            name=entry.get("name", "?"),
            conclusion=entry.get("conclusion", ""),
            failed_steps=failed,
        ))
    return jobs


def _warnings_from_annotations(annotations: list) -> list[WarningAnnotation]:
    out = []
    for a in annotations:
        if not isinstance(a, dict):
            continue
        if a.get("annotation_level") != "warning":
            continue
        out.append(WarningAnnotation(
            path=a.get("path", ""),
            line=a.get("start_line", 0),
            message=a.get("message", ""),
            title=a.get("title", ""),
        ))
    return out


def classify(jobs: list[JobResult], warnings: list[WarningAnnotation]) -> str | None:
    """Return 'failure', 'warning', or None (green, nothing to report)."""
    for job in jobs:
        if job.conclusion in ("failure", "timed_out"):
            return "failure"
    if warnings:
        return "warning"
    return None


def title_for(context: RunContext) -> str:
    if context.tag:
        return f"[{context.workflow}] release {context.tag} failed"
    return f"[{context.workflow}] {context.event} {context.event_ref} failed"


def decide(open_issues: list[dict], title: str, resolved: bool = False) -> tuple[str, int | None]:
    """Decide whether to create, comment, close, or do nothing."""
    for issue in open_issues:
        if issue.get("title") == title:
            return ("close" if resolved else "comment", issue.get("number"))
    if resolved:
        return ("none", None)
    return ("create", None)


def render_body(
    context: RunContext,
    severity: str,
    jobs: list[JobResult],
    warnings: list[WarningAnnotation],
) -> str:
    lines = [
        f"## {severity.capitalize()}: `{context.workflow}` run",
        "",
        f"- Run: {context.run_url}",
        f"- Event: `{context.event}` on `{context.event_ref}`",
    ]
    if context.tag:
        lines.append(f"- Tag: `{context.tag}`")
    if context.sha:
        lines.append(f"- SHA: `{context.sha}`")
    if context.mode:
        lines.append(f"- Mode: `{context.mode}`")
    lines.append("")

    failed_jobs = [j for j in jobs if j.conclusion in ("failure", "timed_out", "cancelled")]
    if failed_jobs:
        lines.append("### Failing jobs")
        lines.append("")
        for job in failed_jobs:
            lines.append(f"- **{job.name}** ({job.conclusion})")
            for step in job.failed_steps:
                lines.append(f"  - step: `{step}`")
        lines.append("")

    if warnings:
        lines.append("### Warning annotations")
        lines.append("")
        for w in warnings:
            loc = f"{w.path}:{w.line}" if w.path else "workflow"
            title = f"**{w.title}** — " if w.title else ""
            lines.append(f"- `{loc}`: {title}{w.message}")
        lines.append("")

    lines.append("---")
    lines.append("This issue was filed automatically by the release pipeline. "
                 "A green run closes it.")
    return "\n".join(lines)


def run_self_test() -> int:
    """Hermetic controls: prove the classification and rendering rules."""
    failures = 0

    def check(name: str, cond: bool) -> None:
        nonlocal failures
        if cond:
            print(f"  ok: {name}")
        else:
            print(f"  FAIL: {name}")
            failures += 1

    # 1. A failed job classifies as failure.
    jobs = [JobResult(name="build", conclusion="failure", failed_steps=["cargo build"])]
    check("failed job -> failure", classify(jobs, []) == "failure")

    # 2. A timed-out job classifies as failure.
    jobs = [JobResult(name="build", conclusion="timed_out")]
    check("timed_out job -> failure", classify(jobs, []) == "failure")

    # 3. Green jobs with warnings classify as warning.
    jobs = [JobResult(name="build", conclusion="success")]
    warnings = [WarningAnnotation(message="deprecated action")]
    check("green + warnings -> warning", classify(jobs, warnings) == "warning")

    # 4. Green jobs with no warnings classify as None.
    check("green + no warnings -> None", classify(jobs, []) is None)

    # 5. Title includes the tag when present.
    ctx = RunContext(workflow="release", tag="v1.2.3")
    check("title names tag", "v1.2.3" in title_for(ctx))

    # 6. Title falls back to event/ref for a dry run.
    ctx = RunContext(workflow="release", event="workflow_dispatch", event_ref="main")
    t = title_for(ctx)
    check("title names event/ref", "workflow_dispatch" in t and "main" in t)

    # 7. decide: create when no open issue matches.
    action, num = decide([], "some title")
    check("no open issue -> create", action == "create" and num is None)

    # 8. decide: comment when an open issue matches.
    action, num = decide([{"number": 42, "title": "some title"}], "some title")
    check("open issue -> comment", action == "comment" and num == 42)

    # 9. decide: close when resolved and an open issue matches.
    action, num = decide([{"number": 42, "title": "some title"}], "some title", resolved=True)
    check("resolved -> close", action == "close" and num == 42)

    # 10. decide: none when resolved and no open issue matches.
    action, num = decide([], "some title", resolved=True)
    check("resolved + no issue -> none", action == "none" and num is None)

    # 11. render_body names the failing job and step.
    ctx = RunContext(repo="o/r", run_url="https://x/r/1", event="push", event_ref="refs/tags/v1.0.0", tag="v1.0.0")
    jobs = [JobResult(name="preflight", conclusion="failure", failed_steps=["verify"])]
    body = render_body(ctx, "failure", jobs, [])
    check("body names failing job", "preflight" in body)
    check("body names failing step", "verify" in body)

    if failures:
        print(f"release_failure_report_core: {failures} self-test failure(s)", file=sys.stderr)
        return 1
    print("release_failure_report_core: all self-tests passed")
    return 0
