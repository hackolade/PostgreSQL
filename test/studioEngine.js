/**
 * Runs Hackolade Studio's own forward-engineering workers against this plugin folder, outside Studio.
 * The workers are loaded from the installed application (HACKOLADE_APP, /Applications/Hackolade.app by default)
 * and started with Electron in Node mode, so no Studio code is copied into this repository.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const process = require('node:process');
const { fork } = require('node:child_process');

const PLUGIN_PATH = path.resolve(__dirname, '..');
const APP_PATH = process.env.HACKOLADE_APP || '/Applications/Hackolade.app';
const EXECUTABLE = path.join(APP_PATH, 'Contents', 'MacOS', 'Hackolade');
const WORKERS = path.join(APP_PATH, 'Contents', 'Resources', 'app.asar');

const isStudioInstalled = () => fs.existsSync(EXECUTABLE);

const getStudioVersion = () =>
	fs
		.readFileSync(path.join(APP_PATH, 'Contents', 'Info.plist'), 'utf8')
		.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/u)?.[1];

// The workers write their log under ~/Documents, which macOS may refuse to a process started from a terminal.
let workerHome;
const getWorkerHome = () => {
	if (!workerHome) {
		workerHome = fs.mkdtempSync(path.join(os.tmpdir(), 'hck-pg-tests-'));
		process.on('exit', () => fs.rmSync(workerHome, { recursive: true, force: true }));
	}
	return workerHome;
};

const callWorker = ({ workerFile, args = [], message, eventType }) =>
	new Promise((resolve, reject) => {
		const worker = fork(workerFile, args, {
			execPath: EXECUTABLE,
			execArgv: [],
			env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HOME: getWorkerHome() },
			stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
		});
		let stderr = '';
		worker.stderr.on('data', chunk => (stderr += chunk));
		worker.on('message', reply => {
			if (reply.isLogEvent || reply.isProgressLogEvent || reply.eventType !== eventType) {
				return;
			}
			worker.kill();
			if (reply.err) {
				reject(
					new Error(typeof reply.err === 'string' ? reply.err : reply.err.stack || JSON.stringify(reply.err)),
				);
				return;
			}
			resolve(reply.result);
		});
		worker.on('exit', code => reject(new Error(`${workerFile} exited with code ${code}\n${stderr}`)));
		worker.send(message);
	});

/**
 * CREATE script of one schema: Studio's DDL engine calling this plugin's ddlProvider.
 */
const generateCreateScript = ({ ddlType, data, configurations }) =>
	callWorker({
		workerFile: path.join(WORKERS, 'workers', 'ddlWorker.js'),
		eventType: 'generateDdlScript',
		message: {
			eventType: 'generateDdlScript',
			params: [
				'container',
				{ ddlType, data: { ...data, pluginPath: PLUGIN_PATH }, configurations, pluginPath: PLUGIN_PATH },
			],
		},
	});

/**
 * Statements that Studio asks this plugin for when a script generation option is "In separate statement":
 * the plugin's generateContainerScript on the delta model Studio computed.
 */
const generateContainerScript = ({ data }) =>
	callWorker({
		workerFile: path.join(__dirname, 'pluginApiRunner.js'),
		args: [path.join(WORKERS, 'workers')],
		eventType: 'generateContainerScript',
		message: { eventType: 'generateContainerScript', data },
	});

module.exports = {
	isStudioInstalled,
	getStudioVersion,
	generateCreateScript,
	generateContainerScript,
};
