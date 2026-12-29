# Speaker cover models

Draws the Crystal Ball, The Butler and Polly for the Echo Dot and Dot Max.
Copy this folder somewhere outside the repository, run `npm i`, then:

1. `for k in crystal-ball butler polly; do unzip -p <plugin>/assets/print-files/cover-$k-dot.3mf Metadata/project_settings.config > p1s-${k%-ball}.json; done` (Bambu Studio settings, taken from the shipped files)
2. `node make-crystal.mjs` and `node make-rest.mjs`: the .3mf print files, in /tmp/out and /tmp/out2. `make-crystal.mjs` also makes the fit rings.
3. `node make-ypb.mjs`: the store page's 3D models.

Speaker sizes and gaps are in `kit.mjs`; they come from Amazon's published
sizes, not from a real speaker. After a change, slice again and update the
weights in Catalog > 3D Prints and data/print-part-shares.php.
Past orders link the same file names, so a changed file changes them too.
