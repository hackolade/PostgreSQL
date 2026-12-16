const _ = require('lodash');
const {
	wrapInQuotes,
	checkAllKeysDeactivated,
	getColumnsList,
	getNamePrefixedWithSchemaName,
	getDbVersion,
	commentIfDeactivated,
	wrapComment,
} = require('../../utils/general');
const assignTemplates = require('../../utils/assignTemplates');
const templates = require('../templates');

/**
 * @param {object} params
 * @param {Record<string, unknown>} params.index
 * @returns {string[]}
 */
const getIndexExpressions = ({ index }) => {
	return _.map(index.indxExpression, ({ value = '' }) => _.trim(value)).filter(Boolean);
};

const mapIndexKey = ({ name, sortOrder, nullsOrder, collation, opclass }) => {
	const sortOrderStr = sortOrder ? ` ${sortOrder}` : '';
	const nullsOrderStr = nullsOrder ? ` ${nullsOrder}` : '';
	const collate = _.includes(collation, '"') ? collation : `"${collation}"`;
	const collationStr = collation ? ` COLLATE ${collate}` : '';
	const opclassStr = opclass ? ` ${opclass}` : '';

	return `${wrapInQuotes(name)}${collationStr}${opclassStr}${sortOrderStr}${nullsOrderStr}`;
};

const INDEX_NAME_PATTERN = String.raw`(?:"[^"]*"|[\w$]+)(?:\.(?:"[^"]*"|[\w$]+))*`;
const INDEX_ELEMENT_HEAD_REGEX = new RegExp(`^${INDEX_NAME_PATTERN}`, 'u');
const INDEX_ELEMENT_OPTIONS_REGEX = new RegExp(
	String.raw`^(\s+COLLATE\s+${INDEX_NAME_PATTERN})?(\s+(?!(?:ASC|DESC|NULLS)\b)${INDEX_NAME_PATTERN})?(\s+(ASC|DESC))?(\s+NULLS\s+(FIRST|LAST))?\s*$`,
	'iu',
);

const getClosingParenthesisIndex = (text, openIndex) => {
	let depth = 0;

	for (let index = openIndex; index < text.length; index++) {
		depth += { '(': 1, ')': -1 }[text[index]] ?? 0;

		if (depth === 0) {
			return index;
		}
	}

	return -1;
};

const getIndexElementEnd = expression => {
	const name = expression.match(INDEX_ELEMENT_HEAD_REGEX)?.[0] ?? '';

	if (expression[name.length] !== '(') {
		return name.length;
	}

	return getClosingParenthesisIndex(expression, name.length) + 1;
};

// An expression already written as an index element (column, function call or parenthesized expression,
// then collation, operator class and order) is kept as is: reverse-engineering stores keys like `lower(email) DESC`.
const wrapIndexExpression = expression => {
	const end = getIndexElementEnd(expression);

	return end > 0 && INDEX_ELEMENT_OPTIONS_REGEX.test(expression.slice(end)) ? expression : `(${expression})`;
};

const getIndexKeys = ({ columns = [], indexExpressions, isParentActivated, isAllColumnsDeactivated }) => {
	const expressionKeys = indexExpressions.map(expression => ({ expression: wrapIndexExpression(expression) }));

	return getColumnsList(
		[...columns, ...expressionKeys],
		isAllColumnsDeactivated,
		isParentActivated,
		key => key.expression ?? mapIndexKey(key),
	);
};

const getIndexOptions = ({ index, isParentActivated, nullsDistinct }) => {
	const includeKeys = getColumnsList(
		index.include || [],
		checkAllKeysDeactivated(index.include || []),
		isParentActivated,
	);
	const include = index.include?.length ? ` INCLUDE ${_.trim(includeKeys)}` : '';
	const withOptionsString = getWithOptions(index);
	const withOptions = withOptionsString ? ` WITH (\n\t${withOptionsString})` : '';
	const tableSpace = index.index_tablespace_name ? ` TABLESPACE ${index.index_tablespace_name}` : '';
	const whereExpression = index.where ? ` WHERE ${index.where}` : '';

	return _.compact([' ', include, nullsDistinct, withOptions, tableSpace, whereExpression]).join('\n');
};

const INDEX_STORAGE_OPTIONS_BY_METHOD = {
	btree: {
		index_fillfactor: 'fillfactor',
		deduplicate_items: 'deduplicate_items',
	},
	hash: {
		index_fillfactor: 'fillfactor',
	},
	spgist: {
		index_fillfactor: 'fillfactor',
	},
	gist: {
		index_fillfactor: 'fillfactor',
		index_buffering: 'buffering',
	},
	gin: {
		fastupdate: 'fastupdate',
		gin_pending_list_limit: 'gin_pending_list_limit',
	},
	brin: {
		pages_per_range: 'pages_per_range',
		autosummarize: 'autosummarize',
	},
	hnsw: {
		m: 'm',
		ef_construction: 'ef_construction',
	},
	ivfflat: {
		lists: 'lists',
	},
};

const getWithOptions = index => {
	const config = INDEX_STORAGE_OPTIONS_BY_METHOD[index.index_method];
	const parameters = { ...index.index_storage_parameter, ...index.vectorIndexOptions };

	return _.chain(config)
		.toPairs()
		.map(([keyInModel, postgresKey]) => {
			const value = parameters[keyInModel];

			if (_.isNil(value) || value === '') {
				return;
			}

			return `${postgresKey}=${getValue(value)}`;
		})
		.compact()
		.join(',\n\t')
		.value();
};

const getValue = value => {
	if (_.isBoolean(value)) {
		return value ? 'ON' : 'OFF';
	}

	return value;
};

/**
 * @param {{ indexName?: string, schemaName?: string, comment?: string, isRemoved?: boolean }} params
 * @returns {string}
 */
const getCommentOnIndexStatement = ({ indexName, schemaName, comment, isRemoved = false }) => {
	if (!indexName || (!comment && !isRemoved)) {
		return '';
	}

	return assignTemplates(templates.comment, {
		object: 'INDEX',
		objectName: getNamePrefixedWithSchemaName(indexName, schemaName),
		comment: isRemoved ? 'NULL' : wrapComment(comment),
	});
};

const VECTOR_INDEX_METHODS = new Set(['hnsw', 'ivfflat']);

const getIndexColumns = index => {
	if (index.index_method === 'btree') {
		return index.columns;
	}

	const columns = _.map(index.columns, column => _.omit(column, 'sortOrder', 'nullsOrder'));

	if (!VECTOR_INDEX_METHODS.has(index.index_method) || !index.vectorDistance) {
		return columns;
	}

	return _.map(columns, column => ({ ...column, opclass: index.vectorDistance }));
};

const createIndex = (tableName, index, dbData, isParentActivated = true) => {
	const isNameEmpty = !index.indxName && index.ifNotExist;
	const indexExpressions = getIndexExpressions({ index });
	const hasKeys = index.columns.length || indexExpressions.length;

	if (!hasKeys || isNameEmpty) {
		return '';
	}

	const isUnique = index.unique && index.index_method === 'btree';
	const name = wrapInQuotes(index.indxName);
	const unique = isUnique ? ' UNIQUE' : '';
	const concurrently = index.concurrently ? ' CONCURRENTLY' : '';
	const ifNotExist = index.ifNotExist ? ' IF NOT EXISTS' : '';
	const only = index.only ? ' ONLY' : '';
	const using = index.index_method ? ` USING ${_.toUpper(index.index_method)}` : '';
	const dbVersion = getDbVersion(_.get(dbData, 'dbVersion', ''));
	const nullsDistinct = isUnique && index.nullsDistinct && dbVersion >= 15 ? ` ${index.nullsDistinct}` : '';
	const indexColumns = getIndexColumns(index);

	const isAllColumnsDeactivated = !indexExpressions.length && checkAllKeysDeactivated(indexColumns);

	const keys = getIndexKeys({
		columns: indexColumns,
		indexExpressions,
		isParentActivated,
		isAllColumnsDeactivated,
	});
	const options = getIndexOptions({ index, isParentActivated, nullsDistinct });
	const createIndexStatement = assignTemplates(templates.index, {
		unique,
		concurrently,
		ifNotExist,
		name,
		only,
		using,
		keys,
		options,
		tableName: getNamePrefixedWithSchemaName(tableName, index.schemaName),
	});
	const commentStatement = getCommentOnIndexStatement({
		indexName: index.indxName,
		schemaName: index.schemaName,
		comment: index.indexComment,
	});
	const statement = commentStatement ? `${createIndexStatement}\n${commentStatement}` : createIndexStatement;

	return commentIfDeactivated(statement, {
		isActivated: index.isActivated && isParentActivated && !isAllColumnsDeactivated,
	});
};

/**
 * @param indexName {string}
 * @return {string}
 * */
const dropIndex = ({ indexName }) => {
	const templatesConfig = {
		indexName,
	};
	return assignTemplates(templates.dropIndex, templatesConfig);
};

module.exports = {
	createIndex,
	dropIndex,
	getCommentOnIndexStatement,
	getIndexKeys,
	getIndexOptions,
	getWithOptions,
	mapIndexKey,
};
