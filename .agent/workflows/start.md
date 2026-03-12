---
description: Start/restart the GENROLL project (kills old servers, starts fresh)
---

# /start — Launch GENROLL

// turbo-all

1. Kill existing servers on ports 3001 and 5173:
```bash
lsof -ti:3001 | xargs kill -9 2>/dev/null; lsof -ti:5173 | xargs kill -9 2>/dev/null; echo "✅ Ports cleared"
```

2. Start the API server (background):
```bash
cd "/Users/puttamanikanta/Desktop/code projects/GENROLL"
npm run server
```

3. Start the frontend (background):
```bash
cd "/Users/puttamanikanta/Desktop/code projects/GENROLL/client"
npm run dev
```

4. Open in browser:
```bash
open http://localhost:5173
```
