const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { wrapComment } = require('./general');

describe('wrapComment', () => {
	// MUST_BE_ESCAPED is a global regex: its lastIndex must not leak from one call to the next
	it('escapes each value on its own, whatever came before', () => {
		const values = ["it's", "x'y", 'ab', "c'", 'a\nb', "'"];

		assert.deepEqual(
			values.map(value => wrapComment(value)),
			["E'it\\'s'", "E'x\\'y'", "'ab'", "E'c\\''", "E'a\\nb'", "E'\\''"],
		);
	});
});
