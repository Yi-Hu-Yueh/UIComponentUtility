"""Inspect the Git index and every reachable history blob without printing secrets."""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


RULES = {
    'private-key': rb'-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----',
    'aws-key': rb'\b(?:AKIA|ASIA)[A-Z0-9]{16}\b',
    'github-token': rb'\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})\b',
    'service-token': rb'\b(?:xox[baprs]-[A-Za-z0-9-]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{25,}|AIza[A-Za-z0-9_-]{30,})\b',
    'jwt': rb'\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b',
    'url-credentials': rb'(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis)://[^\s/<>"\x27:]+:[^\s/<>"\x27@]+@',
    'credential-assignment': rb'(?i)\b(?:api[_-]?key|client[_-]?secret|access[_-]?token|password|passwd|authorization|secret)["\x27]?\s*[=:]\s*["\x27][^"\x27\r\n]{8,}["\x27]',
}


def main():
    staged = git('ls-files', '--stage', '-z').decode().split('\0')[:-1]
    entries = [(entry.split('\t', 1)[1], entry.split()[1]) for entry in staged]
    paths = [path for path, oid in entries]
    findings, blobs, reviewed_examples = [], {}, []
    history = git('rev-list', '--all', '--objects').decode().splitlines()
    labels = {oid: path for path, oid in entries}
    for entry in history:
        oid, _, label = entry.partition(' ')
        labels.setdefault(oid, 'history:' + (label or oid))
    process = subprocess.Popen(['git', 'cat-file', '--batch'], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    for oid, label in labels.items():
        process.stdin.write((oid + '\n').encode())
        process.stdin.flush()
        header = process.stdout.readline().decode().split()
        data = process.stdout.read(int(header[2]))
        process.stdout.read(1)
        if header[1] == 'blob':
            blobs[oid] = (label, data)
    process.stdin.close()
    process.wait()
    for path, oid in entries:
        lower = path.lower()
        parts = Path(path).parts
        if (any(word in lower for word in ['noapicall', 'aiuicomp-erpone'])
                or any(part.lower() in {'.venv', 'venv', 'node_modules', '__pycache__', 'evidence'} for part in parts)
                or Path(path).suffix.lower() in {'.md', '.sqlite3', '.sqlite', '.db', '.pem', '.key', '.log', '.png', '.zip'}
                or Path(path).name.startswith('.env')):
            findings.append({'path': path, 'rule': 'excluded-material'})
    commits = git('rev-list', '--all', '--count').decode().strip()
    for label, data in blobs.values():
        for name, pattern in RULES.items():
            for match in re.finditer(pattern, data):
                # These four literal placeholders test redaction; they are not credentials.
                known_examples = {f"{field}':'{prefix}-{field}'".encode() for field in ['secret', 'password'] for prefix in ['old', 'new']}
                if name == 'credential-assignment' and label.removeprefix('history:') == 'tests/audit-log-drawer/test_audit.py' and match.group() in known_examples:
                    reviewed_examples.append({'path': label, 'rule': name, 'reason': 'reviewed synthetic redaction fixture'})
                    continue
                findings.append({'path': label, 'rule': name, 'line': data.count(b'\n', 0, match.start()) + 1})
    components = sorted({path.split('/')[1] for path in paths if path.startswith('components/') and len(path.split('/')) > 2})
    report = {'result': 'PASS' if not findings and len(components) == 16 else 'FAIL',
              'files': len(paths), 'components': components, 'historyCommits': int(commits),
              'uniqueBlobsScanned': len(blobs), 'findings': findings, 'reviewedSyntheticExamples': len(reviewed_examples)}
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(report['result'] != 'PASS')


if __name__ == '__main__':
    sys.exit(main())
