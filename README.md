# River shape finder

Draw a line, or upload an SVG, and see the stretches of river around the world that look most like it, as close-up satellite photos turned to fit your line.

All searching runs in the visitor's browser. There is no server.

- `index.html` is the app. `rivers/` holds the river library, loaded when the page opens.
- `config.js` holds the Esri key for the satellite photos. Restrict the key to this site's address, because anyone can read the file.
- `source/app` is the readable code. `source/data` holds the scripts that made the river library from Overture Maps data. `source/data/build.py` puts the page together.

River data © OpenStreetMap contributors, available under the Open Database License, via Overture Maps Foundation. Satellite photos: powered by Esri; Vantor, Earthstar Geographics and the GIS User Community.
