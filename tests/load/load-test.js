import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate } from 'k6/metrics';

const errorRate = new Rate('errors');

export const options = {
  stages: [
    { duration: '30s', target: 100 },   // Ramp up to 100 concurrent print centers
    { duration: '1m', target: 500 },    // Ramp up to 500 concurrent print centers
    { duration: '2m', target: 1000 },   // Ramp up to 1000 concurrent print centers
    { duration: '5m', target: 5000 },   // Ramp up to 5000 concurrent print centers
    { duration: '10m', target: 10000 }, // Ramp up to 10000 concurrent print centers (peak load)
    { duration: '2m', target: 0 },      // Ramp down
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],  // 95% of requests must complete within 500ms
    http_req_failed: ['rate<0.01'],    // Error rate must be less than 1%
    errors: ['rate<0.05'],             // Custom error rate must be less than 5%
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:5000';

export default function () {
  // Simulate print center polling for jobs
  const centerId = `center-${__VU}`;

  // Get pending jobs
  const jobsRes = http.get(`${BASE_URL}/api/spa/jobs/pending?center_id=${centerId}`);
  check(jobsRes, {
    'get jobs status 200': (r) => r.status === 200,
    'get jobs response time < 200ms': (r) => r.timings.duration < 200,
  });

  if (jobsRes.status === 200) {
    const jobs = jobsRes.json();
    if (jobs && jobs.length > 0) {
      for (const job of jobs) {
        // Download encrypted paper
        const paperRes = http.get(`${BASE_URL}/api/spa/paper/${job.ipfs_hash}`);
        check(paperRes, {
          'download paper status 200': (r) => r.status === 200,
          'download paper response time < 1000ms': (r) => r.timings.duration < 1000,
        });

        if (paperRes.status !== 200) {
          errorRate.add(1);
        }

        // Get key share
        const keyRes = http.get(`${BASE_URL}/api/spa/keys/share?exam_id=${job.exam_id}&agent_id=agent-${__VU}`);
        check(keyRes, {
          'get key share status 200': (r) => r.status === 200,
        });

        // Report job complete
        const completeRes = http.post(`${BASE_URL}/api/spa/jobs/${job.id}/complete`);
        check(completeRes, {
          'report complete status 200': (r) => r.status === 200,
        });
      }
    }
  }

  sleep(1);
}

export function handleSummary(data) {
  return {
    'load-test-results.json': JSON.stringify(data),
    stdout: textSummary(data, { indent: ' ', enableColors: true }),
  };
}

function textSummary(data, options) {
  const { indent = '', enableColors = false } = options;
  return `
${indent}Execution Summary:
${indent}  Scenarios:  ${data.state.scenarios}
${indent}  Duration:   ${data.state.testRunDurationMs / 1000}s
${indent}  Iterations: ${data.metrics.iterations.values.count}
${indent}  VUs:        ${data.metrics.vus.values.max}
${indent}
${indent}HTTP Stats:
${indent}  Requests:   ${data.metrics.http_reqs.values.count}
${indent}  Failed:     ${data.metrics.http_req_failed.values.rate * 100}%
${indent}  Duration:
${indent}    avg:      ${data.metrics.http_req_duration.values.avg.toFixed(2)}ms
${indent}    p90:      ${data.metrics.http_req_duration.values['p(90)'].toFixed(2)}ms
${indent}    p95:      ${data.metrics.http_req_duration.values['p(95)'].toFixed(2)}ms
${indent}    p99:      ${data.metrics.http_req_duration.values['p(99)'].toFixed(2)}ms
${indent}
${indent}Error Rate:   ${(data.metrics.errors?.values.rate || 0) * 100}%
`;
}
