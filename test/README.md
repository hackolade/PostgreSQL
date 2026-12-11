# Tests

`npm test` generates the DDL of a reference model and compares it with the stored scripts in `snapshots/`.
A snapshot records what the plugin generates today, bugs included. When a fix changes the output on purpose,
rewrite the snapshots and review the diff in the pull request:

```sh
UPDATE_SNAPSHOTS=1 npm test
```

## What the test runs

The DDL comes from Hackolade Studio's own forward-engineering code, as in Studio, so the test needs Studio
installed (macOS, `/Applications/Hackolade.app`, or set `HACKOLADE_APP`). Without it the tests are skipped.
Studio's code is loaded from the installed application and started with Electron in Node mode; none of it is
copied into this repository. A different Studio version can change the output: when the installed version is not
the one the fixtures were captured with, the test output says so.

For each schema of the model, Studio produces:

- the CREATE script: Studio's DDL engine calling `forward_engineering/ddlProvider`;
- the statements generated "In separate statement": Studio sends them as `generateTargetScript`, which calls the
  plugin's `generateContainerScript`.

The test joins them as Studio does (index statements last), without the header comments and the custom scripts
that Studio adds around them.

## Fixtures

`fixtures/` holds the reference model and what Studio passed to the plugin for it, captured from a running Studio:

- `reference-model.json`: invented names, it covers the properties of `properties_pane` except `functionWindow`,
  the pgvector index options and vector `dimension`, PostGIS `typeModifier` and `srid`, `dbtConfig`,
  `dbtIncrementalStrategy`, `minProperties` and `maxProperties`. There is no property for identity columns;
- `default/`: Script Generation Options left to their defaults;
- `separate/`: every option set to "In separate statement";
- `studio-configurations.json.gz`: the Properties Pane configurations Studio passes with every request, and the
  Studio version used for the capture.

To capture again after a change to the model or a new option set:

1. Quit Studio, then start it with a debug port: `/Applications/Hackolade.app/Contents/MacOS/Hackolade --remote-debugging-port=9229`.
2. Open `fixtures/reference-model.json` and set the Script Generation Options.
3. Run `node test/tools/captureStudioInputs.js <capture folder>` and forward-engineer the model (one file per schema).
4. Stop the capture, then `node test/tools/importCapture.js <capture folder> <option set>`.
5. `UPDATE_SNAPSHOTS=1 npm test`, then compare the snapshots with the SQL files Studio wrote.

Use a plugin and a custom properties folder on their main branch, so local changes do not end up in the fixtures.

## Run the snapshots on PostgreSQL

`npm run test:postgres` runs every snapshot on PostgreSQL 17 in Docker and prints the statements that fail.
It is not part of `npm test`. `PG_IMAGE=postgres:18 npm run test:postgres` tries another version.
