---
description: Clean up vibe-coded junk — dead files, unused imports, console.logs, stale outputs, temp files. Run periodically to keep the project lean.
---

# /clean — Junk Cleanup

## Steps

1. **Find dead files** — files that exist but are never imported or referenced:
```bash
# Find .ts files not imported anywhere
for f in $(find genroll -name "*.ts" -not -name "*.d.ts"); do
  basename=$(basename "$f" .ts)
  count=$(grep -rl "$basename" genroll/ client/src/ --include="*.ts" --include="*.tsx" | grep -v "$f" | wc -l)
  if [ "$count" -eq 0 ]; then echo "⚠️  Possibly unused: $f"; fi
done
```

2. **Find stale output** — old scraping/recording outputs eating disk space:
```bash
du -sh output/*/  # Show size of each domain's output
ls -la output/*/.session.json 2>/dev/null  # Show saved sessions
```

3. **Find console.log pollution** — leftover debug logs:
```bash
grep -rn "console.log" genroll/ --include="*.ts" | grep -v "node_modules" | head -20
```

4. **Find temp/test files** — one-off scripts that should be deleted:
```bash
find . -name "test-*" -o -name "temp-*" -o -name "*.tmp" | grep -v node_modules
```

5. **Report** — Show the user a summary table of what to clean. **Do NOT auto-delete.** Let the user confirm each deletion.

6. **Clean on confirmation** — Delete only what the user approves.
