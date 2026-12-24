import http from 'k6/http';
import { check, sleep } from 'k6';

const base = __ENV.BASE_URL || 'http://127.0.0.1:3002';
const mixed = __ENV.MIXED === '1';

export const options = {
  stages: [10, 50, 100, 0].map(target => ({ duration: '30s', target })),
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  const response = http.get(base + '/metrics');
  if (response.status !== 200 || !response.json('instrumented')) {
    throw new Error('Start node server.js --otel on port 3002 before running k6.');
  }
}

export default function () {
  const sample = mixed ? Math.random() : 1;
  const mode = sample < 0.05 ? 'error' : sample < 0.25 ? 'slow' : 'normal';
  const response = http.get(base + '/api/products?mode=' + mode);
  check(response, { 'status is 200': r => r.status === 200 });
  sleep(1);
}
