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

const CONCURRENT_INDEX_START = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b/iu;
const DOLLAR_QUOTE_TAG = /\$\w*\$/uy;

const getEndAfter = (script, closing, from) => {
	const index = script.indexOf(closing, from);

	return index === -1 ? script.length : index + closing.length;
};

const IDENTIFIER_CHARACTER = /[\w$]/u;

// A doubled quote stays in the string; in an E'...' string, a backslash also escapes the next character.
const getQuoteEnd = (script, index) => {
	const isEscapeString = /e/iu.test(script[index - 1] ?? '') && !IDENTIFIER_CHARACTER.test(script[index - 2] ?? '');
	let position = index + 1;

	while (position < script.length) {
		if (isEscapeString && script[position] === '\\') {
			position += 2;
		} else if (script[position] === "'" && script[position + 1] !== "'") {
			return position + 1;
		} else {
			position += script[position] === "'" ? 2 : 1;
		}
	}

	return script.length;
};

// PostgreSQL block comments nest.
const getBlockCommentEnd = (script, index) => {
	let depth = 0;
	let position = index;

	while (position < script.length) {
		const pair = script.slice(position, position + 2);
		depth += { '/*': 1, '*/': -1 }[pair] ?? 0;
		position += pair === '/*' || pair === '*/' ? 2 : 1;

		if (depth === 0) {
			return position;
		}
	}

	return script.length;
};

const getDollarQuoteEnd = (script, index) => {
	if (IDENTIFIER_CHARACTER.test(script[index - 1] ?? '')) {
		return index;
	}

	DOLLAR_QUOTE_TAG.lastIndex = index;
	const tag = DOLLAR_QUOTE_TAG.exec(script)?.[0];

	return tag ? getEndAfter(script, tag, index + tag.length) : index;
};

// End of the comment or string that starts at index, or index itself when none starts there.
const getSkippedEnd = (script, index) => {
	const start = script.slice(index, index + 2);

	if (start === '--') {
		return getEndAfter(script, '\n', index);
	}

	if (start === '/*') {
		return getBlockCommentEnd(script, index);
	}

	if (script[index] === "'") {
		return getQuoteEnd(script, index);
	}

	return script[index] === '$' ? getDollarQuoteEnd(script, index) : index;
};

const splitStatements = script => {
	const statements = [];
	let start = 0;
	let index = 0;

	while (index < script.length) {
		const skippedEnd = getSkippedEnd(script, index);
		index = Math.max(skippedEnd, index + 1);

		if (skippedEnd === index - 1 && script[skippedEnd] === ';') {
			statements.push(script.slice(start, index));
			start = index;
		}
	}

	return [...statements, script.slice(start)];
};

const removeLeadingComments = statement => {
	const text = statement.trimStart();
	const isComment = text.startsWith('--') || text.startsWith('/*');

	return isComment ? removeLeadingComments(text.slice(getSkippedEnd(text, 0))) : text;
};

// A multi-statement query runs in one transaction, which CREATE INDEX CONCURRENTLY refuses:
// such a statement is sent alone, in script order. Statements inside comments (deactivated objects) and strings are skipped.
const splitConcurrentIndexes = script => {
	const queries = [''];

	for (const statement of splitStatements(script)) {
		if (CONCURRENT_INDEX_START.test(removeLeadingComments(statement))) {
			queries.push(statement, '');
		} else {
			queries[queries.length - 1] += statement;
		}
	}

	return queries.filter(query => query.trim());
};

const prepareError = error => {
	error = JSON.stringify(error, Object.getOwnPropertyNames(error));
	error = JSON.parse(error);
	return error;
};

module.exports = { applyToInstance };
