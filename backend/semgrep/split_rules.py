"""Split the pinned Semgrep ruleset into one file per snippet language (run at image build).

Semgrep parses every rule in a config on each scan, so scanning with only the rules for the
snippet's language is much faster (~14s -> ~4s for Python). Generic/regex rules (e.g. secret
patterns) apply to every language. Output is deterministic for a given input file.

Usage: python split_rules.py <ruleset.yml> <output-dir>
"""

import hashlib
import json
import sys
from pathlib import Path

import ruamel.yaml

# Snippet language -> (file extension, Semgrep language names whose rules apply).
LANGUAGES = {
    'c': ('c', {'c'}),
    'cpp': ('cpp', {'cpp', 'c++', 'c'}),
    'csharp': ('cs', {'csharp', 'c#'}),
    'css': ('css', set()),
    'go': ('go', {'go', 'golang'}),
    'html': ('html', {'html'}),
    'java': ('java', {'java'}),
    'javascript': ('js', {'javascript', 'js'}),
    'kotlin': ('kt', {'kotlin', 'kt'}),
    'php': ('php', {'php'}),
    'python': ('py', {'python', 'py', 'python3'}),
    'ruby': ('rb', {'ruby', 'rb'}),
    'rust': ('rs', {'rust'}),
    'shell': ('sh', {'bash', 'sh'}),
    'sql': ('sql', set()),
    'swift': ('swift', {'swift'}),
    'typescript': ('ts', {'typescript', 'ts'}),
}
ALWAYS = {'generic', 'regex'}


def main(source: str, out_dir: str) -> None:
    raw = Path(source).read_bytes()
    rules = ruamel.yaml.YAML(typ='safe').load(raw)['rules']
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    writer = ruamel.yaml.YAML()

    counts = {}
    for language, (extension, names) in LANGUAGES.items():
        selected = [r for r in rules if set(r.get('languages', [])) & (names | ALWAYS)]
        counts[language] = {'extension': extension, 'rules': len(selected)}
        with open(out / f'{language}.yml', 'w', encoding='utf-8') as f:
            writer.dump({'rules': selected}, f)

    manifest = {
        'source': Path(source).name,
        'sha256': hashlib.sha256(raw).hexdigest(),
        'totalRules': len(rules),
        'languages': counts,
    }
    (out / 'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print(f"Split {len(rules)} rules into {len(LANGUAGES)} languages -> {out}")


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
