const postgresService = require('../reverse_engineering/helpers/postgresService');

const applyToInstance = async (connectionInfo, logger, app) => {
	try {
		const sshService = app.require('@hackolade/ssh-service');
		await postgresService.connect(connectionInfo, sshService, logger);
		await postgresService.logVersion();
		await splitConcurrentIndexes(removeCreateDbScript(connectionInfo.script)).reduce(
			(previous, statements) => previous.then(() => postgresService.applyScript(statements)),
			Promise.resolve(),
		);
	} catch (error) {
		logger.error(error);
		throw prepareError(error);
	}
};

const removeCreateDbScript = script => {
	const createDbScriptRegexp = /CREATE DATABASE[^;]*;/gi;

	return script.replace(createDbScriptRegexp, '');
};

const CONCURRENT_INDEX_REGEXP =
	/\/\*[\s\S]*?\*\/|--[^\n]*|'(?:[^']|'')*'|(CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b(?:'(?:[^']|'')*'|[^;'])*;)/giu;

// A multi-statement query runs in one transaction, which CREATE INDEX CONCURRENTLY refuses:
// such a statement is sent alone, in script order. Matches inside comments (deactivated objects) and strings are skipped.
const splitConcurrentIndexes = script => {
	const { parts, start } = [...script.matchAll(CONCURRENT_INDEX_REGEXP)]
		.filter(match => match[1])
		.reduce(
			(result, match) => ({
				parts: [...result.parts, script.slice(result.start, match.index), match[1]],
				start: match.index + match[0].length,
			}),
			{ parts: [], start: 0 },
		);

	return [...parts, script.slice(start)].filter(part => part.trim());
};

const prepareError = error => {
	error = JSON.stringify(error, Object.getOwnPropertyNames(error));
	error = JSON.parse(error);
	return error;
};

module.exports = { applyToInstance };
