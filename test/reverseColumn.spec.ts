import { expect, it } from 'vitest';

import { mapColumnData } from '../reverse_engineering/helpers/postgresHelpers/columnHelper.js';

const mapColumn = column => mapColumnData([])({ column_name: 'col', data_type: 'interval', ...column });

it('HCK-19198: reads the precision of an interval from its typmod', () => {
	expect(mapColumn({ interval_type: null, attribute_mode: 2147418115 })).toMatchObject({ timePrecision: 3 });
	expect(mapColumn({ interval_type: 'DAY TO SECOND(3)', attribute_mode: 470286339 })).toMatchObject({
		intervalOptions: 'DAY TO SECOND',
		timePrecision: 3,
	});
	expect(mapColumn({ interval_type: null, attribute_mode: 2147418112 })).toMatchObject({ timePrecision: 0 });
});

it('HCK-19198: reads no precision for an interval that has none', () => {
	expect(mapColumn({ interval_type: 'DAY TO HOUR', attribute_mode: 67698687 })).toMatchObject({
		intervalOptions: 'DAY TO HOUR',
		timePrecision: '',
	});
	expect(mapColumn({ datetime_precision: 6, interval_type: null, attribute_mode: -1 })).toMatchObject({
		timePrecision: '',
	});
});
