---
description: Quick health check — runs TypeScript compiler check and server health ping. Use after making code changes to catch errors early.
---

# /test — Quick Health Check

// turbo-all

1. Check TypeScript for errors (no build, just type-check):
```bash
cd "/Users/puttamanikanta/Desktop/code projects/GENROLL" && npx tsc --noEmit --pretty 2>&1 | tail -20
```

2. Check if API server is alive:
```bash
curl -s http://localhost:3001/api/health | cat
```

3. Check if frontend is alive:
```bash
curl -s -o /dev/null -w "Frontend: HTTP %{http_code}" http://localhost:5173
```

4. Report results to user in a simple table.
