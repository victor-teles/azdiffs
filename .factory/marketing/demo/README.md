# Demo video recording kit

Records the demo videos in `.github/assets/` from the real product, on made-up data:

- `demo.mp4`, `demo.gif`: the review queue in the terminal, then a pull request in the
  browser (go to the diff, comment on a line, approve).
- `demo-conflicts.mp4`, `demo-conflicts.gif`: resolve a merge conflict.

## Record again

Run these commands from the repository root. You need Node.js 24 or later, Python 3,
and `ffmpeg`.

```sh
bun run build && bunx turbo run build:e2e           # the CLI and the web app under test
npm install --prefix .factory/marketing/demo        # once: the terminal emulator (xterm.js)
python3 .factory/marketing/demo/capture-terminal.py # picker.json, from the real CLI
node .factory/marketing/demo/record.ts              # frames, in out/frames/
python3 .factory/marketing/demo/compose.py          # the MP4 and GIF files
```

To record one scene only, give its name: `node .factory/marketing/demo/record.ts review`.
The scenes are `terminal`, `review`, `conflicts`, and `endcard`.

## What is real and what is not

- **The web app is real.** `record.ts` starts the e2e build of azdiffs and drives it
  with Playwright. Azure DevOps is the mock of the e2e tests
  (`apps/web/e2e/support/mock-azure-devops.ts`), so the pull request is fixture data.
- **The terminal output is real.** `capture-terminal.py` runs the built CLI in a
  pseudo-terminal and saves what it prints. `fetch-mock.mjs` answers its Azure DevOps
  calls with made-up pull requests. `terminal.html` replays the output in xterm.js with
  the same timing; only the typing of `npx azdiffs` is simulated.
- **Names are replaced on screen.** The overlay in `record.ts` changes the fixture names
  to demo names (`fixture-repo` becomes `payments-api`) and hides one test-only
  paragraph. `capture-terminal.py` changes the port, the launch key, and the tenant name
  in the captured text; its header says why.
- **The pointer and the captions are drawn by the overlay.** A headless browser has no
  visible pointer.
- **Loading time is not representative.** The mock answers at once. Do not use the
  video as evidence of speed against a real organization.

## Change the video

- The steps and the captions of each scene are in `record.ts`, at the end of the file.
- The made-up pull requests of the terminal scene are in `fetch-mock.mjs`.
- The end card is `endcard.html`.
- The cross-fade, the end card's duration, and the GIF size are at the top of
  `compose.py`.
