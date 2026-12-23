const _ = require('lodash');
const { AlterCollectionColumnKeyOptionDto } = require('../../types/AlterCollectionDto');

const DEFAULT_VALUES = ['NULLS DISTINCT', 'INITIALLY IMMEDIATE'];

/**
 * @param {Object} options
 * @returns {Object}
 */
const getComparableOptions = options => {
	const deferrableOptions = ['deferrable', 'deferrableConstraintCheckTime'];
	const usedOptions = options.deferrable === 'DEFERRABLE' ? options : _.omit(options, deferrableOptions);
	const definedOptions = _.omitBy(
		usedOptions,
		value => !value || DEFAULT_VALUES.includes(value) || _.isEqual(value, []),
	);

	return _.mapValues(definedOptions, value => (Array.isArray(value) ? _.map(value, 'keyId') : value));
};

/**
 * @param {Array<Partial<AlterCollectionColumnKeyOptionDto>>} oldConstraintOptions
 * @param {Array<Partial<AlterCollectionColumnKeyOptionDto>>} constraintOptions
 * @returns {boolean}
 */
const areConstraintOptionsEqual = (oldConstraintOptions = [], constraintOptions = []) => {
	return (
		oldConstraintOptions.length === constraintOptions.length &&
		_(oldConstraintOptions)
			.differenceWith(constraintOptions, (oldOptions, options) =>
				_.isEqual(getComparableOptions(oldOptions), getComparableOptions(options)),
			)
			.isEmpty()
	);
};

module.exports = {
	areConstraintOptionsEqual,
	getComparableOptions,
};
