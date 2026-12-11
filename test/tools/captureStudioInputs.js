/**
 * Records what Studio sends to its DDL engine and to this plugin during Forward-Engineering,
 * so the snapshot tests can replay it without Studio's user interface.
 *
 * Usage:
 *   1. Quit Hackolade Studio, then start it with a debugging port:
 *      /Applications/Hackolade.app/Contents/MacOS/Hackolade --remote-debugging-port=9229
 *   2. node test/tools/captureStudioInputs.js <output folder> [port]
 *   3. Run Forward-Engineering in Studio. Each request is written to the output folder.
 *   4. Stop with Ctrl+C, then restart Studio normally.
 */
const fs = require('node:fs');
const path = require('node:path');
const process = require('node:process');

const CHANNELS = [
	'generate-ddl-on-model-level',
	'generate-ddl-on-container-level',
	'generate-ddl-on-entity-level',
	'generate-ddl-on-view-level',
	'generateTargetScript',
	'generateContainerScript',
];

const hookSource = channels => `(() => {
	if (window.__ddlCapture) return 'already hooked';
	const { ipcRenderer } = require('electron');
	const channels = ${JSON.stringify(channels)};
	const records = [];
	window.__ddlCapture = records;
	const originalSend = ipcRenderer.send.bind(ipcRenderer);
	ipcRenderer.send = (channel, ...args) => {
		if (channels.includes(channel)) {
			records.push({ kind: 'request', channel, payload: JSON.stringify(args[0]) });
		}
		return originalSend(channel, ...args);
	};
	return 'hooked';
})()`;

const createSession = webSocketUrl =>
	new Promise((resolve, reject) => {
		const socket = new WebSocket(webSocketUrl);
		const pending = new Map();
		let nextId = 1;
		socket.addEventListener('message', event => {
			const message = JSON.parse(event.data);
			const handler = pending.get(message.id);
			if (handler) {
				pending.delete(message.id);
				handler(message);
			}
		});
		socket.addEventListener('error', reject);
		socket.addEventListener('open', () =>
			resolve({
				evaluate: expression =>
					new Promise((done, fail) => {
						const id = nextId++;
						pending.set(id, message => {
							const { result, exceptionDetails } = message.result ?? {};
							if (exceptionDetails || message.error) {
								fail(new Error(JSON.stringify(exceptionDetails ?? message.error)));
								return;
							}
							done(result.value);
						});
						socket.send(
							JSON.stringify({
								id,
								method: 'Runtime.evaluate',
								params: { expression, returnByValue: true },
							}),
						);
					}),
			}),
		);
	});

const withoutMachinePaths = payload =>
	JSON.stringify(JSON.parse(payload), (key, value) => (key === 'pluginPath' ? undefined : value), '\t');

const main = async () => {
	const [outputFolder, port = '9229'] = process.argv.slice(2);
	if (!outputFolder) {
		throw new Error('Usage: node test/tools/captureStudioInputs.js <output folder> [port]');
	}
	fs.mkdirSync(outputFolder, { recursive: true });

	const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
	const pages = targets.filter(target => target.type === 'page' && target.webSocketDebuggerUrl);
	const sessions = await Promise.all(pages.map(page => createSession(page.webSocketDebuggerUrl)));
	const hookResults = await Promise.allSettled(sessions.map(session => session.evaluate(hookSource(CHANNELS))));
	hookResults.forEach((result, index) =>
		console.log(`${pages[index].url}: ${result.status === 'fulfilled' ? result.value : result.reason.message}`),
	);

	let count = fs.readdirSync(outputFolder).length;
	setInterval(async () => {
		const batches = await Promise.all(
			sessions.map(session =>
				session.evaluate('JSON.stringify((window.__ddlCapture || []).splice(0))').catch(() => '[]'),
			),
		);
		for (const record of batches.flatMap(batch => JSON.parse(batch))) {
			count++;
			const fileName = `${String(count).padStart(2, '0')}-${record.channel}-${record.kind}.json`;
			fs.writeFileSync(path.join(outputFolder, fileName), withoutMachinePaths(record.payload) + '\n');
			console.log(`Saved ${fileName}`);
		}
	}, 1000);
	console.log('Waiting for Forward-Engineering in Studio. Stop with Ctrl+C.');
};

main().catch(error => {
	console.error(error.message);
	process.exit(1);
});
