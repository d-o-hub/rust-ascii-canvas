# ADR 052 — Local draft backups and selection export

## Status
Accepted

## Context
Draft replacement can fail under storage pressure (#367). Users need portable snapshots (#368) and an SVG limited to the intended cells (#369).

## Decision and implementation plan
1. Keep the timeline attached to the live editor until a replacement succeeds.
2. Version the backup envelope independently of .asc. Validate snapshots in temporary editors, preview names and append in one revision-checked shelf change. IDs and history remain local.
3. Render an inclusive rectangle from the complete visible composite. Outside cells influence border geometry but never appear in the output.

## Consequences
Restore needs free shelf capacity. Test failed writes and stale revisions, a fresh-context round trip, and parsed SVG downloads alongside Rust geometry and state checks.
