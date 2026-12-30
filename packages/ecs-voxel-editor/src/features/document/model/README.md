# model

The document and its files. A document's file, `*.voxel.json` (`VoxelFile`), holds its main model's name, its
materials, and its models by name, each embedded or a reference to a model of a library file, with each model's
thumbnail and the main model's saved selections. An embedded model's voxels are runs of material names.

- `loadDocument` opens a document from its file and those it references, as texts by path: each model a referenced
  file holds keeps that file as its `source`, which saving writes it back to. Its models and materials replace those of
  the document open before, so it opens the same whatever that was, with each standard material it has none of the name
  of; a file that can't be read leaves the open document as it was.
- `addReference` brings a library file's main model into the document, to place instances of it.
- `serializeDocument` gives the files to save: the document's own, and each referenced model's library file; or, with
  `standalone`, the document's own file alone, holding every model.
- `nameDocument` names the path the document is saved to; `document` holds it.

A document's materials each have a name of their own, so those of its files merge by name, as do those `addReference`
brings into it: the document's own keeps its properties, and one whose name differs from one it has only in case is an
error, reported, which takes the one it has.
