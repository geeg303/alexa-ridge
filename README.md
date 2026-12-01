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

### Controls
- **Camera:** right-drag to orbit; middle-drag or WASD/arrow keys to pan; mouse wheel to zoom; Q and E rotate 90°.
- **Village view:** click a lot to select it. Gold outlines are yours and white ones are for sale. "Build on this lot" (or Tab) enters lot edit.
- **Lot edit, bottom panel:**
  - **Rooms:** drag a rectangle to get 4 walls plus a floor.
  - **Walls:** drag; runs snap straight or to 45°.
  - **Floors:** drag to paint, or tick "Fill whole room".
  - **Doors and Windows:** point at a wall and click; F flips which side faces out.
  - **Sell:** click a door or window, or drag along walls.
- **Ctrl+Z / Ctrl+Y** undo and redo. **C** cycles the wall view (Walls up, Cutaway, Walls down). **Esc** cancels the current tool; Esc again or the Village button goes back.
- The cursor shows the cost before you click (red means invalid or too expensive).

### For developers
`npm test` runs the unit tests, `npx playwright test` the browser smoke test, and `npm run build` makes a production build. `SHOWCASE=1 npx playwright test showcase` saves screenshots of a sample building to `test-results/`.

Milestones are tagged `m1`, `m2`, and so on. To play a specific one, run `git checkout m1`; to go back to the newest, run `git checkout master`.
