# The live City next to the final reel

Each image: the final reel's frame on the left (branch `cycles-out/cycles-reel/nov24-render`, the shot's MP4 at t = 0.66), the live City from the same camera on the right (`lib/showcase/reel.mjs` planReelShot, the pose at t = 0.66), at a Dublin night in rain.

- `*-desktop.jpg`: a computer at 540 × 960 CSS px, DPR 2, the Cinematic tier.
- `*-phone.jpg`: the Galaxy A07 profile (360 × 800 CSS px, DPR 2, touch, 4 GB), the Medium tier (its default).
- `report.json`: each shot's tier, draw calls, triangles, render scale and camera pose.

Made with `node scripts/reel-match.mjs --reel <folder with the per-shot MP4s>` (it reads the existing MP4s with ffmpeg; it starts no render and calls no workflow). The live City uses the fixture feed (`tests/helpers/kingdomFixtures.mjs`), so its live events, drones and the Rate Shield differ from the reel's real week.
