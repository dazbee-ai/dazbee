# Dazbee artwork comparison

From the repository root, run `node tools/line-art/build.mjs` after installing workspace dependencies. Open `.try-it/line-art/index.html` directly in a browser. The file contains both versions, including the font, and can be used offline.

The builder pairs current app artwork with the originals in [apps/web/artwork/previous](../../apps/web/artwork/previous). Those files preserve the previous light-theme SVGs and original WebP images from revision `8c8892e7cbc304fd1e9a46a93b5dd50c97e73bb2`. The comparison works in a shallow checkout. Rebuild after editing assets. The review page is separate from the production web bundle.

Search across names and source paths, browse a category, or use the left and right arrow keys to step through the results. Click an image to enlarge it. The download links save the displayed versions, including standalone light-theme SVG renders of the React components. The city comparison shows the backdrop without the HTML ad overlays.

The comparison covers web app illustrations and the editor’s offline notice. The app keeps its default icons and logo. Live chart data, measurements, editor handles, generated content, third-party catalogs, uploaded designs and test fixtures are outside this comparison.
