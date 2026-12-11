const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { generateCreateScript, generateContainerScript } = require('./studioEngine');

const FIXTURES = path.join(__dirname, 'fixtures');
const INDEX_TYPES = new Set(['CREATE_ENTITY_INDEX', 'CREATE_VIEW_INDEX']);

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

const { configurations, pluginConfiguration } = JSON.parse(
	zlib.gunzipSync(fs.readFileSync(path.join(FIXTURES, 'studio-configurations.json.gz'))),
);

const listCases = () =>
	fs
		.readdirSync(FIXTURES, { withFileTypes: true })
		.filter(entry => entry.isDirectory())
		.flatMap(({ name: optionSet }) =>
			fs
				.readdirSync(path.join(FIXTURES, optionSet))
				.filter(file => file.endsWith('.create.json'))
				.map(file => ({ optionSet, schemaName: file.replace(/\.create\.json$/u, '') })),
		);

const toStatements = result => (Array.isArray(result) ? result : [{ script: result?.document ?? result ?? '' }]);

/**
 * Script of one schema as Studio writes it, without the header and the custom scripts that Studio adds:
 * CREATE statements, then the separate statements, with index statements moved to the end.
 */
const generateSchemaScript = async ({ optionSet, schemaName }) => {
	const fixture = suffix => readJson(path.join(FIXTURES, optionSet, `${schemaName}.${suffix}.json`));
	const createStatements = toStatements(await generateCreateScript({ ...fixture('create'), configurations }));
	const separateStatements = toStatements(
		await generateContainerScript({ data: { ...fixture('separate-statements').data, pluginConfiguration } }),
	);
	const statements = [...createStatements, ...separateStatements];

	return [
		...statements.filter(({ scriptType }) => !INDEX_TYPES.has(scriptType)),
		...statements.filter(({ scriptType }) => INDEX_TYPES.has(scriptType)),
	]
		.map(({ script }) => script.trim())
		.filter(Boolean)
		.join('\n\n');
};

module.exports = { listCases, generateSchemaScript };
