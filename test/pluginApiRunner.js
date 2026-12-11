/**
 * Child process started by studioEngine.js with Hackolade's executable in Node mode.
 * Calls a forward-engineering API method of this plugin with the `app` instance Studio gives to plugins.
 */
const fs = require('node:fs');
const path = require('node:path');
const process = require('node:process');

const [workersFolder] = process.argv.slice(2);
const chunksFolder = path.join(workersFolder, 'chunks');
const appInstanceChunk = fs.readdirSync(chunksFolder).find(file => file.startsWith('createAppInstance-'));
const createAppInstance = appInstanceChunk && require(path.join(chunksFolder, appInstanceChunk)).t;
if (typeof createAppInstance !== 'function') {
	throw new TypeError(
		`No createAppInstance-*.js chunk exporting t() in ${chunksFolder}: this Studio build packs its workers differently, update pluginApiRunner.js`,
	);
}
const app = createAppInstance();
const api = require('../forward_engineering/api');

const logger = { log: () => {}, clear: () => {}, progress: () => {} };

process.on('message', ({ eventType, data }) => {
	api[eventType](data, logger, (err, result) => process.send({ eventType, err: err ?? null, result }), app);
});
