# River shape finder

Draw a line, write a word, or upload an SVG, and see the stretches of river around the world that look most like it, as close-up satellite photos turned to fit your line.

All searching runs in the visitor's browser. There is no server.

- `index.html` is the app. `rivers/` holds the river library, loaded when the page opens: rivers with mapped banks first, then the most winding smaller rivers. Coastlines, lake edges and canals are left out.
- `config.js` holds the Esri key for the satellite photos. Restrict the key to this site's address, because anyone can read the file.
- `source/app` is the readable code. `source/data` holds the scripts that made the river library from Overture Maps data. `python build.py rivers.bin streams.bin` puts the page together.

River data © OpenStreetMap contributors, available under the Open Database License, via Overture Maps Foundation. Satellite photos: powered by Esri; Vantor, Earthstar Geographics and the GIS User Community.
