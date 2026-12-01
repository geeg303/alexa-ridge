# Alexa Ridge

An original ski resort tycoon and village builder, built with TypeScript, Vite, Three.js and Preact. See `DESIGN.md` for the full design.

## Play-test on Windows (PowerShell)

### One-time setup
```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install GitHub.cli
# close and reopen PowerShell so the new commands are found, then:
gh auth login
gh repo clone geeg303/alexa-ridge $HOME\alexa-ridge
```

### Each new milestone
```powershell
cd $HOME\alexa-ridge
git pull
npm install
npm run dev
```
Then open the address it prints (http://localhost:5173). Press Ctrl+C in PowerShell to stop the game.

Milestones are tagged `m1`, `m2`, and so on. To play a specific one, run `git checkout m1`; to go back to the newest, run `git checkout master`.
