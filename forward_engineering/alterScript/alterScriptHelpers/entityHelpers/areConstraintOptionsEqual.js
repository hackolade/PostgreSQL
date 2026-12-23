const _ = require('lodash');
const { AlterCollectionColumnKeyOptionDto } = require('../../types/AlterCollectionDto');

/**
 * @param {Object} options
 * @returns {Object}
 */
const omitEmptyOptions = options => _.omitBy(options, value => !value || _.isEqual(value, []));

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
				_.isEqual(omitEmptyOptions(oldOptions), omitEmptyOptions(options)),
			)
			.isEmpty()
	);
};

module.exports = {
	areConstraintOptionsEqual,
	omitEmptyOptions,
};
