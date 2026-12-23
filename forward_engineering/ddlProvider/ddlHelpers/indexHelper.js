const _ = require('lodash');
const {
	wrapInQuotes,
	checkAllKeysDeactivated,
	getMultilineColumnsList,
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
	String.raw`^(\s+COLLATE\s+${INDEX_NAME_PATTERN})?(\s+(?!(?:ASC|DESC|NULLS|ISNULL|NOTNULL)\b)${INDEX_NAME_PATTERN}(?:\s*\([^()]*\))?)?(\s+(?:ASC|DESC))?(\s+NULLS\s+(?:FIRST|LAST))?\s*$`,
	'iu',
);
const KEYWORD_HEAD_REGEX = /^NOT\b/iu;
const QUOTE_CHARACTERS = new Set(["'", '"']);

const getClosingParenthesisIndex = (text, openIndex) => {
	let depth = 0;
	let index = openIndex;

	while (index !== -1 && index < text.length) {
		if (QUOTE_CHARACTERS.has(text[index])) {
			index = text.indexOf(text[index], index + 1);
		} else {
			depth += { '(': 1, ')': -1 }[text[index]] ?? 0;

			if (depth === 0) {
				return index;
			}
		}

		index = index === -1 ? -1 : index + 1;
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

const parseIndexElement = expression => {
	const end = KEYWORD_HEAD_REGEX.test(expression) ? 0 : getIndexElementEnd(expression);
	const options = end > 0 ? expression.slice(end).match(INDEX_ELEMENT_OPTIONS_REGEX) : null;

	if (!options) {
		return { head: `(${expression})`, collation: '', opclass: '', order: '' };
	}

	const [, collation = '', opclass = '', sortOrder = '', nullsOrder = ''] = options;

	return { head: expression.slice(0, end), collation, opclass, order: sortOrder + nullsOrder };
};

const mapIndexExpression = ({ expression, defaultOpclass }) => {
	const { head, collation, opclass, order } = parseIndexElement(expression);
	const opclassStr = opclass || (defaultOpclass ? ` ${defaultOpclass}` : '');

	return `${head}${collation}${opclassStr}${order}`;
};

const getIndexKeys = ({
	columns = [],
	indexExpressions,
	defaultOpclass,
	isParentActivated,
	isAllColumnsDeactivated,
}) => {
	const expressionKeys = indexExpressions.map(expression => ({
		expression: mapIndexExpression({ expression, defaultOpclass }),
	}));

	return getMultilineColumnsList({
		columns: [...columns, ...expressionKeys],
		isAllColumnsDeactivated,
		isParentActivated,
		mapColumn: key => key.expression ?? mapIndexKey(key),
	});
};

const getIndexOptions = ({ index, isParentActivated, nullsDistinct }) => {
	const includeKeys = getMultilineColumnsList({
		columns: index.include || [],
		isAllColumnsDeactivated: checkAllKeysDeactivated(index.include || []),
		isParentActivated,
	});
	const include = index.include?.length ? `INCLUDE${includeKeys}` : '';
	const withOptionsString = getWithOptions(index, ',\n\t\t');
	const withOptions = withOptionsString ? `WITH (\n\t\t${withOptionsString}\n\t)` : '';
	const tableSpace = index.index_tablespace_name ? `TABLESPACE ${index.index_tablespace_name}` : '';
	const whereExpression = index.where ? `WHERE ${index.where}` : '';

	return _.compact([include, nullsDistinct, withOptions, tableSpace, whereExpression])
		.map(option => `\n\t${option}`)
		.join('');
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

const getWithOptions = (index, delimiter = ',\n\t') => {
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
		.join(delimiter)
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

const getVectorOpclass = index => (VECTOR_INDEX_METHODS.has(index.index_method) ? index.vectorDistance : undefined);

const getIndexColumns = index => {
	if (index.index_method === 'btree') {
		return index.columns;
	}

	const columns = _.map(index.columns, column => _.omit(column, 'sortOrder', 'nullsOrder'));
	const opclass = getVectorOpclass(index);

	return opclass ? _.map(columns, column => ({ ...column, opclass })) : columns;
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
	const nullsDistinct = isUnique && index.nullsDistinct && dbVersion >= 15 ? index.nullsDistinct : '';
	const indexColumns = getIndexColumns(index);

	const isAllColumnsDeactivated = indexExpressions.length === 0 && checkAllKeysDeactivated(indexColumns);

	const keys = getIndexKeys({
		columns: indexColumns,
		indexExpressions,
		defaultOpclass: getVectorOpclass(index),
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
