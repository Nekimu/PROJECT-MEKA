#!/bin/sh
# Elige un intérprete de Python: el venv del proyecto (o el del repo principal si es un
# worktree); si no hay, el del sistema.
principal=$(git rev-parse --git-common-dir 2>/dev/null)/..
for base in . "$principal"; do
  for py in venv/Scripts/python.exe venv/bin/python .venv/Scripts/python.exe .venv/bin/python; do
    [ -x "$base/$py" ] && { PY="$base/$py"; return 0 2>/dev/null || exit 0; }
  done
done
PY=$(command -v python3 || command -v python || command -v py)
