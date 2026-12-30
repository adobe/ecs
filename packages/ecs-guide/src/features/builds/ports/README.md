# ports

`createBuilds` makes the `Builds` the world is given: it checks and compiles each revision once it's been still for a
moment, in the workers the app starts, registers the service worker that serves runs, and dispatches each result on the
page's root as `guide-checked`, `guide-compiled` or `guide-retrying`.
