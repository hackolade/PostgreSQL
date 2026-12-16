const _ = require('lodash');
const { isVector } = require('../../../forward_engineering/ddlProvider/ddlHelpers/typeHelper');

// The typmod of an interval packs its fields in the high 16 bits and its precision in the low 16 bits,
// where 0xFFFF means no precision.
const INTERVAL_FIELDS_UNIT = 0x10000;
const INTERVAL_NO_PRECISION = 0xffff;

const decodeIntervalPrecision = typmod => {
	const precision = typmod % INTERVAL_FIELDS_UNIT;

	return precision === INTERVAL_NO_PRECISION ? undefined : precision;
};

const columnPropertiesMapper = {
	column_default: 'default',
	is_nullable: {
		keyword: 'required',
		values: {
			YES: false,
			NO: true,
		},
	},
	not_null: 'required',
	data_type: 'type',
	numeric_precision: 'precision',
	numeric_scale: 'scale',
	datetime_precision: 'timePrecision',
	attribute_mode: {
		keyword: ({ column }) => {
			if (isVector(column.udt_name)) {
				return 'dimension';
			}
			return 'timePrecision';
		},
		check: (column, value) => {
			if (!value || value === -1) {
				return false;
			}
			if (isVector(column.udt_name)) {
				return true;
			}
			if (column.data_type === 'interval') {
				return _.isNumber(decodeIntervalPrecision(value));
			}
			return canHaveTimePrecision(column.data_type);
		},
		convert: (column, value) => (column.data_type === 'interval' ? decodeIntervalPrecision(value) : value),
	},
	interval_type: {
		keyword: 'intervalOptions',
		// information_schema.columns appends the precision, as in DAY TO SECOND(3); it is read from attribute_mode.
		convert: (column, value) => value?.replace(/\(\d+\)$/u, ''),
	},
	collation_name: 'collationRule',
	column_name: 'name',
	number_of_array_dimensions: 'numberOfArrayDimensions',
	udt_name: 'udt_name',
	character_maximum_length: 'length',
	description: 'description',
	domain_name: 'domain_name',
};

const keysToExclude = ['numberOfArrayDimensions', 'udt_name'];

const getColumnValue = (column, key, value) => {
	const mapper = columnPropertiesMapper[key];
	if (mapper?.check && !mapper.check(column, value)) {
		return '';
	}
	if (mapper?.convert) {
		return mapper.convert(column, value);
	}

	return _.get(columnPropertiesMapper, `${key}.values.${value}`, value);
};

const getColumnKey = ({ column, key }) => {
	const mappedKey = columnPropertiesMapper[key];
	if (mappedKey?.keyword) {
		if (typeof mappedKey.keyword === 'function') {
			return mappedKey.keyword({ column });
		}
		return mappedKey.keyword;
	}
	return mappedKey;
};

const mapColumnData = userDefinedTypes => column => {
	return _.chain(column)
		.toPairs()
		.map(([key, value]) => [getColumnKey({ column, key }), getColumnValue(column, key, value)])
		.filter(([key, value]) => key && !_.isNil(value))
		.fromPairs()
		.thru(col => {
			const columnWithType = setColumnType(userDefinedTypes)(col);
			keysToExclude.forEach(key => delete columnWithType[key]);
			return columnWithType;
		})
		.value();
};

const setColumnType = userDefinedTypes => column => ({
	...column,
	...getType(userDefinedTypes, column),
});

const getType = (userDefinedTypes, column) => {
	if (column.type === 'ARRAY') {
		return getArrayType(userDefinedTypes, column);
	}

	if (column.type === 'USER-DEFINED') {
		return mapType(userDefinedTypes, column.udt_name);
	}

	if (column.domain_name) {
		return mapType(userDefinedTypes, column.domain_name);
	}

	return mapType(userDefinedTypes, column.type);
};

const getArrayType = (userDefinedTypes, column) => {
	const typeData = mapType(userDefinedTypes, column.udt_name.slice(1));

	return {
		...typeData,
		array_type: Array.from({ length: column.numberOfArrayDimensions }, () => ''),
	};
};

const mapType = (userDefinedTypes, type) => {
	switch (type) {
		case 'bigint':
		case 'bigserial':
		case 'smallint':
		case 'integer':
		case 'numeric':
		case 'real':
		case 'double precision':
		case 'smallserial':
		case 'serial':
		case 'money':
			return { type: 'numeric', mode: type };
		case 'int8':
			return { type: 'numeric', mode: 'bigint' };
		case 'int2':
			return { type: 'numeric', mode: 'smallint' };
		case 'int4':
			return { type: 'numeric', mode: 'integer' };
		case 'float4':
			return { type: 'numeric', mode: 'real' };
		case 'float8':
			return { type: 'numeric', mode: 'double precision' };
		case 'bit':
		case 'char':
		case 'text':
		case 'tsvector':
		case 'tsquery':
			return { type: 'char', mode: type };
		case 'bit varying':
			return { type: 'char', mode: 'varbit' };
		case 'character':
			return { type: 'char', mode: 'char' };
		case 'character varying':
			return { type: 'char', mode: 'varchar' };
		case 'bpchar':
			return { type: 'char', mode: 'char' };
		case 'point':
		case 'line':
		case 'lseg':
		case 'box':
		case 'path':
		case 'polygon':
		case 'circle':
		case 'box2d':
		case 'box3d':
		case 'geometry':
		case 'geometry_dump':
		case 'geography':
			return { type: 'geometry', mode: type };
		case 'bytea':
			return { type: 'binary', mode: type };
		case 'inet':
		case 'cidr':
		case 'macaddr':
		case 'macaddr8':
			return { type: 'inet', mode: type };
		case 'date':
		case 'time':
		case 'timestamp':
		case 'interval':
			return { type: 'datetime', mode: type };
		case 'timestamptz':
		case 'timestamp with time zone':
			return { type: 'datetime', mode: 'timestamp', timezone: 'WITH TIME ZONE' };
		case 'timestamp without time zone':
			return { type: 'datetime', mode: 'timestamp', timezone: 'WITHOUT TIME ZONE' };
		case 'timetz':
		case 'time with time zone':
			return { type: 'datetime', mode: 'time', timezone: 'WITH TIME ZONE' };
		case 'time without time zone':
			return { type: 'datetime', mode: 'time', timezone: 'WITHOUT TIME ZONE' };
		case 'json':
		case 'jsonb':
			return { type: 'json', mode: type, subtype: 'object' };
		case 'int4range':
		case 'int8range':
		case 'numrange':
		case 'daterange':
		case 'tsrange':
		case 'tstzrange':
			return { type: 'range', mode: type };
		case 'int4multirange':
		case 'int8multirange':
		case 'nummultirange':
		case 'tsmultirange':
		case 'tstzmultirange':
		case 'datemultirange':
			return { type: 'multirange', mode: type };
		case 'uuid':
		case 'xml':
		case 'boolean':
			return { type };
		case 'bool':
			return { type: 'boolean' };
		case 'oid':
		case 'regclass':
		case 'regcollation':
		case 'regconfig':
		case 'regdictionary':
		case 'regnamespace':
		case 'regoper':
		case 'regoperator':
		case 'regproc':
		case 'regprocedure':
		case 'regrole':
		case 'regtype':
			return { type: 'oid', mode: type };
		case 'vector':
			return { type: 'vector', subtype: 'vector' };
		case 'halfvec':
			return { type: 'vector', subtype: 'halfvec' };
		case 'sparsevec':
			return { type: 'vector', subtype: 'sparsevec' };

		default: {
			if (_.some(userDefinedTypes, { name: type })) {
				return { $ref: `#/definitions/${type}` };
			}

			return { type: 'char', mode: 'varchar' };
		}
	}
};

const setSubtypeFromSampledJsonValues = (columns, documents) => {
	const sampleDocument = _.first(documents) || {};

	return columns.map(column => {
		if (column.type !== 'json') {
			return column;
		}

		const sampleValue = sampleDocument[column.name];
		const parsedValue = safeParse(sampleValue);
		const jsonType = getParsedJsonValueType(parsedValue);

		return {
			...column,
			subtype: jsonType,
		};
	});
};

const safeParse = json => {
	try {
		return JSON.parse(json);
	} catch {
		return {};
	}
};

const getParsedJsonValueType = value => {
	if (Array.isArray(value)) {
		return 'array';
	}

	const type = typeof value;

	if (type === 'undefined') {
		return 'object';
	}

	return type;
};

const canHaveTimePrecision = columnDataType => {
	return _.includes(
		['timestamp with time zone', 'timestamp without time zone', 'time with time zone', 'time without time zone'],
		columnDataType,
	);
};

module.exports = {
	mapColumnData,
	setSubtypeFromSampledJsonValues,
};
