const { splitConcurrentIndexes, isConcurrentIndex } = require('./utils/splitConcurrentIndexes');
const postgresService = require('../reverse_engineering/helpers/postgresService');

const applyToInstance = async (connectionInfo, logger, app) => {
	try {
		const sshService = app.require('@hackolade/ssh-service');
		await postgresService.connect(connectionInfo, sshService, logger);
		await postgresService.logVersion();
		const queries = splitConcurrentIndexes(removeCreateDbScript(connectionInfo.script));

		await queries.reduce(
			(previous, statements, partIndex) => previous.then(() => applyScriptPart({ statements, partIndex })),
			Promise.resolve(),
		);
	} catch (error) {
		logger.error(error);
		throw prepareError(error);
	}
};

const applyScriptPart = async ({ statements, partIndex }) => {
	try {
		await postgresService.applyScript(statements);
	} catch (error) {
		const appliedParts =
			partIndex > 0
				? `The script runs in several parts because of CREATE INDEX CONCURRENTLY, and the first ${partIndex} part(s) were already applied. `
				: '';
		const invalidIndexHint = isConcurrentIndex(statements)
			? 'A failed CREATE INDEX CONCURRENTLY can leave an invalid index to drop before running the script again. '
			: '';
		error.message = appliedParts + invalidIndexHint + error.message;

		throw error;
	}
};

const removeCreateDbScript = script => {
	const createDbScriptRegexp = /CREATE DATABASE[^;]*;/gi;

	return script.replace(createDbScriptRegexp, '');
};

const prepareError = error => {
	error = JSON.stringify(error, Object.getOwnPropertyNames(error));
	error = JSON.parse(error);
	return error;
};

module.exports = { applyToInstance };
