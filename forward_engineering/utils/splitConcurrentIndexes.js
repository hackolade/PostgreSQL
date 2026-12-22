const CONCURRENT_INDEX_START = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b/iu;
const DOLLAR_QUOTE_TAG = /\$\w*\$/uy;

const getEndAfter = (script, closing, from) => {
	const index = script.indexOf(closing, from);

	return index === -1 ? script.length : index + closing.length;
};

const IDENTIFIER_CHARACTER = /[\w$]/u;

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

	if (script[index] === '"') {
		return getEndAfter(script, '"', index + 1);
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

const isConcurrentIndex = statement => CONCURRENT_INDEX_START.test(removeLeadingComments(statement));

// PostgreSQL refuses CREATE INDEX CONCURRENTLY inside the implicit transaction of a multi-statement query.
const splitConcurrentIndexes = script => {
	const queries = [''];

	for (const statement of splitStatements(script)) {
		if (isConcurrentIndex(statement)) {
			queries.push(statement, '');
		} else {
			queries[queries.length - 1] += statement;
		}
	}

	return queries.filter(query => query.trim());
};

module.exports = { splitConcurrentIndexes, isConcurrentIndex };
