const _ = require('lodash');
const { commentIfDeactivated, wrapInQuotes, wrapComment } = require('../../utils/general');
const assignTemplates = require('../../utils/assignTemplates');
const templates = require('../templates');
const { isVector, isString, isDateTime, isUUID, isInet } = require('./typeHelper');

const addLength = (type, length) => {
	return `${type}(${length})`;
};

const addScalePrecision = (type, precision, scale) => {
	if (_.isNumber(scale)) {
		return `${type}(${precision},${scale})`;
	}

	return `${type}(${precision})`;
};

const addPrecision = (type, precision) => {
	if (_.isNumber(precision)) {
		return `${type}(${precision})`;
	}

	return type;
};

const addWithTimezone = (type, timezone) => {
	if (timezone) {
		return `${type} ${timezone}`;
	}

	return type;
};

const addTypeModifier = ({ type, typeModifier, srid }) => {
	const typeSrid = srid ? `, ${srid}` : ``;
	if (typeModifier && typeModifier !== '') {
		return `${type}(${typeModifier}${typeSrid})`;
	}
	return type;
};
const addArrayDecorator = (type, array_type) => {
	const arrayDecorator =
		array_type
			?.map(item => `[${item?.array_size_limit ?? ''}]`)
			.join('')
			.trim() || '';

	return `${type}${arrayDecorator}`;
};

const decorateVector = (type, dimension) => {
	return `${type}(${dimension})`;
};

// PostgreSQL accepts a precision on an interval only when its last field is SECOND.
const canHaveIntervalPrecision = intervalOptions => !intervalOptions || intervalOptions.endsWith('SECOND');

const decorateInterval = (type, intervalOptions, timePrecision) => {
	const typeWithFields = intervalOptions ? `${type} ${intervalOptions}` : type;

	return canHaveIntervalPrecision(intervalOptions) ? addPrecision(typeWithFields, timePrecision) : typeWithFields;
};

const canHaveLength = type => ['char', 'varchar', 'bit', 'varbit'].includes(type);
const canHavePrecision = type => type === 'numeric';
const canHaveTimePrecision = type => ['time', 'timestamp'].includes(type);
const canHaveScale = type => type === 'numeric';
const canHaveTypeModifier = type => ['geography', 'geometry'].includes(type);

const isKnownMultiwordsType = type => 'double precision' === type;

const decorateType = (type, columnDefinition) => {
	const {
		length,
		precision,
		scale,
		typeModifier,
		srid,
		timezone,
		timePrecision,
		intervalOptions,
		dimension,
		subtype,
		array_type,
	} = columnDefinition;

	const safeType = isKnownMultiwordsType(type) ? type : wrapInQuotes(type);

	if (canHaveLength(type) && _.isNumber(length)) {
		type = addLength(safeType, length);
	} else if (canHavePrecision(type) && canHaveScale(type) && _.isNumber(precision)) {
		type = addScalePrecision(safeType, precision, scale);
	} else if (canHavePrecision(type) && _.isNumber(precision)) {
		type = addPrecision(safeType, precision);
	} else if (canHaveTypeModifier(type)) {
		type = addTypeModifier({ type: safeType, typeModifier, srid });
	} else if (canHaveTimePrecision(type) && (_.isNumber(timePrecision) || timezone)) {
		type = addWithTimezone(addPrecision(safeType, timePrecision), timezone);
	} else if (type === 'interval') {
		type = decorateInterval(safeType, intervalOptions, timePrecision);
	} else if (isVector(type)) {
		type = dimension ? decorateVector(subtype, dimension) : subtype;
	} else {
		type = safeType;
	}

	return addArrayDecorator(type, array_type);
};

const SQL_VALUE_FUNCTIONS = new Set([
	'current_date',
	'current_time',
	'current_timestamp',
	'localtime',
	'localtimestamp',
	'current_user',
	'session_user',
	'current_role',
	'null',
]);

const SQL_EXPRESSION_START = /^(?:[a-z_][\w$]*(?:\.[a-z_][\w$]*)?\(|\(|e?')/iu;

const isEvaluatedDefault = defaultValue => {
	const value = _.trim(defaultValue);

	return SQL_VALUE_FUNCTIONS.has(_.toLower(value)) || SQL_EXPRESSION_START.test(value);
};

const decorateDefault = (type, defaultValue, isArrayType) => {
	const isQuotableType = isString(type) || isDateTime(type) || isUUID(type) || isInet(type);

	if (!isQuotableType || isArrayType || isEvaluatedDefault(defaultValue)) {
		return defaultValue;
	}

	return wrapComment(defaultValue);
};

const getColumnComments = (tableName, columnDefinitions) => {
	return _.chain(columnDefinitions)
		.filter('comment')
		.map(columnData => {
			const comment = assignTemplates(templates.comment, {
				object: 'COLUMN',
				objectName: `${tableName}.${wrapInQuotes(columnData.name)}`,
				comment: wrapComment(columnData.comment),
			});

			return commentIfDeactivated(comment, columnData);
		})
		.join('\n')
		.value();
};

const TYPES_MAPPING_BY_VERSION = {
	'v13.x': {
		int4multirange: 'int4range',
		int8multirange: 'int8range',
		nummultirange: 'numrange',
		datemultirange: 'daterange',
		tsmultirange: 'tsrange',
		tstzmultirange: 'tstzrange',
	},
	'v12.x': {
		int4multirange: 'int4range',
		int8multirange: 'int8range',
		nummultirange: 'numrange',
		datemultirange: 'daterange',
		tsmultirange: 'tsrange',
		tstzmultirange: 'tstzrange',
	},
	'v11.x': {
		int4multirange: 'int4range',
		int8multirange: 'int8range',
		nummultirange: 'numrange',
		datemultirange: 'daterange',
		tsmultirange: 'tsrange',
		tstzmultirange: 'tstzrange',
	},
	'v10.x': {
		int4multirange: 'int4range',
		int8multirange: 'int8range',
		nummultirange: 'numrange',
		datemultirange: 'daterange',
		tsmultirange: 'tsrange',
		tstzmultirange: 'tstzrange',
	},
};

const replaceTypeByVersion = (type, dbVersion) => {
	const dbVersionMap = TYPES_MAPPING_BY_VERSION[dbVersion];
	const replacedType = _.get(dbVersionMap, type);

	return replacedType || type;
};

module.exports = {
	decorateType,
	decorateDefault,
	getColumnComments,
	replaceTypeByVersion,
};
