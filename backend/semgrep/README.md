# Semgrep rules

`rules/p-default.yml` is a pinned copy of the Semgrep Registry ruleset `p/default` (1,073 rules),
downloaded 2026-11-29 from `https://semgrep.dev/c/p/default`. It is vendored, not fetched at
review time, so the same snippet always gets the same static analysis results. The image build
splits it per language (`split_rules.py`); each review records the ruleset's SHA-256.

**Licensing:** 1,056 of these rules are under the *Semgrep Rules License v1.0*
(semgrep.dev/legal/rules-license) and 18 under AGPL-3.0. Review those terms before using this
in a hosted or commercial service; alternatives include Opengrep with openly licensed rules.

To update: download a new copy, replace `rules/p-default.yml`, rebuild the backend image.
