#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "${1:-.}" && git rev-parse --show-toplevel)"
dest="$(mktemp -d "${TMPDIR:-/tmp}/dailyhello-dh01.XXXXXX")"
echo "Comparison folder: $dest"
node --version
cd "$repo"
old=$(git rev-parse c9f4984^{commit})
new=$(git rev-parse 7ec343e^{commit})
test "$old" = "$(git rev-parse "$new"^)"
cp -R frontend/node_modules "$dest/node_modules"
for rev in "$old" "$new"; do
    echo "Revision $rev"
    root="$dest/$rev"
    mkdir -p "$root"
    git archive "$rev" frontend | tar -xf - -C "$root"
    for file in frontend/src/pages/staff/TodayPage.test.tsx frontend/src/setupTests.ts; do
        git show "$new:$file" > "$root/$file"
    done
    (cd "$root/frontend"
    node ../../node_modules/vitest/vitest.mjs run src/pages/staff/TodayPage.test.tsx -t '^(send a visit posts the chosen volunteer|a failed volunteer lookup can be retried|in Chinese a failed lookup is distinct)' --reporter=json --outputFile="$root/results.json" > "$root/console.txt" 2>&1 || { test -s "$root/results.json" || { cat "$root/console.txt"; exit 1; }; }
    node -e 'const s=require("../results.json"); for(const f of s.testResults)for(const a of f.assertionResults)if(["passed","failed"].includes(a.status))console.log(a.status,a.title,a.failureMessages.map(m=>m.split("\n")[0]).join(" "))'
    )
done
