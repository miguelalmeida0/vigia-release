"""Contract check for the live Compare endpoint, independent of provider uptime."""
import json
from unittest.mock import patch
from urllib.error import HTTPError

import serve


def test_history_recovery():
    response = dict(body=json.dumps({'2026-01-01T10:00':{'1':{'temperatura': 11}}}), at='original')
    down = HTTPError('https://api.ipma.pt/',503,'Unavailable',{},None)
    with patch.object(serve,'snapshots',{}), patch.object(serve.time,'monotonic') as clock, \
            patch.object(serve,'read_source',side_effect=[down,response,down,down,dict(body='{}'),response]) as fetch:
        clock.return_value = 10
        assert serve.history_product() == response
        assert serve.history_product() == response and fetch.call_count == 2
        clock.return_value = 50
        try:
            serve.history_product()
        except HTTPError:
            pass
        else:
            raise AssertionError('Expired response served')
        assert serve.history_product() == response and fetch.call_count == 6
    print('Compare history passed transient failure, reuse, expiry, malformed data and recovery')


if __name__ == '__main__':
    test_history_recovery()
