/**
 * Turns a folder written by captureStudioInputs.js (one Forward-Engineering run) into test fixtures.
 *
 * Usage: node test/tools/importCapture.js <capture folder> <option set name>
 *
 * Studio sends, for each schema, a CREATE request followed by a "separate statements" request.
 * The Properties Pane configurations, the same in every request, are stored once in studio-configurations.json.gz.
 */
const fs = require('node:fs');
const path = require('node:path');
const process = require('node:process');
const zlib = require('node:zlib');
const { isDeepStrictEqual } = require('node:util');

const FIXTURES = path.resolve(__dirname, '..', 'fixtures');
const CONFIGURATIONS_FILE = path.join(FIXTURES, 'studio-configurations.json.gz');

const writeJson = (file, content) => fs.writeFileSync(file, JSON.stringify(content, null, '\t') + '\n');

const readStoredConfigurations = () =>
	fs.existsSync(CONFIGURATIONS_FILE) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(CONFIGURATIONS_FILE))) : {};

const mergeConfigurations = (stored, captured) => {
	const changed = Object.keys(captured).some(key => key in stored && !isDeepStrictEqual(stored[key], captured[key]));
	if (changed) {
		throw new Error(
			`Studio configurations differ from ${CONFIGURATIONS_FILE}. Delete it, then capture and import every option set again.`,
		);
	}
	return { ...stored, ...captured };
};

const toFixtures = requests => {
	let schemaName = '';
	return requests.flatMap(({ file, payload }) => {
		if (file.includes('generate-ddl-on-container-level')) {
			const { configurations, pluginConfiguration, appVersion, ddlType, data } = payload;
			schemaName = data.containerData[0].name;
			return [
				{
					file: `${schemaName}.create.json`,
					content: { ddlType, data },
					shared: { configurations, pluginConfiguration, studioVersion: appVersion },
				},
			];
		}
		if (file.includes('generateTargetScript')) {
			const { pluginConfiguration, appVersion, ...data } = payload;
			return [
				{
					file: `${schemaName}.separate-statements.json`,
					content: { data },
					shared: { pluginConfiguration, studioVersion: appVersion },
				},
			];
		}
		return [];
	});
};

const main = () => {
	const [captureFolder, optionSet] = process.argv.slice(2);
	if (!captureFolder || !optionSet) {
		throw new Error('Usage: node test/tools/importCapture.js <capture folder> <option set name>');
	}
	const requests = fs
		.readdirSync(captureFolder)
		.filter(file => file.endsWith('-request.json'))
		.toSorted()
		.map(file => ({ file, payload: JSON.parse(fs.readFileSync(path.join(captureFolder, file), 'utf8')) }));
	const fixtures = toFixtures(requests);
	const configurations = fixtures.reduce(
		(stored, { shared }) => mergeConfigurations(stored, shared),
		readStoredConfigurations(),
	);

	const outputFolder = path.join(FIXTURES, optionSet);
	fs.rmSync(outputFolder, { recursive: true, force: true });
	fs.mkdirSync(outputFolder, { recursive: true });
	fixtures.forEach(({ file, content }) => writeJson(path.join(outputFolder, file), content));
	fs.writeFileSync(CONFIGURATIONS_FILE, zlib.gzipSync(JSON.stringify(configurations)));
	console.log(`Imported ${fixtures.length} requests into ${outputFolder}`);
};

main();
