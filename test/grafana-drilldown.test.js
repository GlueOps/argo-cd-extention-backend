'use strict';

// Grafana Drilldown app links + platform dashboards.
// Config is read at module load, so env must be set BEFORE requiring the server.
process.env.GRAFANA_BASE_URL = 'https://grafana.example.com';
process.env.GRAFANA_LOKI_DS_UID = 'P8E80F9AEF21F6940';
process.env.GRAFANA_PROMETHEUS_DS_UID = 'prometheus';
process.env.GRAFANA_TEMPO_DS_UID = 'de7lydl3hl9fkd';
process.env.GRAFANA_APM_DASHBOARD = 'apm-overview';
process.env.GRAFANA_K8S_OVERVIEW_DASHBOARD = 'kubernetes-overview';
process.env.GRAFANA_K8S_POD_DASHBOARD = 'kubernetes-pod-overview';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildGrafanaLogsUrl,
  buildGrafanaMetricsUrl,
  buildGrafanaTracesUrl,
  buildGrafanaPodsUrl,
  buildGrafanaRequestsUrl,
  buildGrafanaNamespaceUrl,
  podNamePattern,
  escapeRegexLiteral
} = require('../src/server');

// Decoding once keeps the assertions readable: these URLs are almost entirely
// percent-encoded pipes and regex metacharacters.
const paramsOf = (url) => new URL(url).searchParams;
const paneOf = (url) => JSON.parse(paramsOf(url).get('panes')).t;

test('logs link opens the log lines of one workload in one namespace', () => {
  const url = buildGrafanaLogsUrl('nonprod', 'checkout', 'deployment');
  assert.match(url, /^https:\/\/grafana\.example\.com\/a\/grafana-lokiexplore-app\/explore\/service\/checkout\/logs\?/);
  const p = paramsOf(url);
  assert.equal(p.get('var-ds'), 'P8E80F9AEF21F6940');
  assert.deepEqual(p.getAll('var-filters'), ['service_name|=|checkout', 'k8s_namespace_name|=|nonprod']);
  assert.equal(p.get('from'), 'now-1h');
  assert.equal(p.get('wrapLogMessage'), 'true');
});

test('no Grafana link shows more than the last hour', () => {
  const urls = [
    ...['deployment', 'cronjob'].map(type => buildGrafanaLogsUrl('nonprod', 'checkout', type)),
    buildGrafanaMetricsUrl('nonprod', 'checkout', 'deployment'),
    buildGrafanaTracesUrl('nonprod', 'checkout'),
    buildGrafanaPodsUrl('nonprod', 'checkout'),
    buildGrafanaRequestsUrl('checkout'),
    buildGrafanaNamespaceUrl('nonprod')
  ];
  assert.equal(urls.length, 7);
  for (const url of urls) {
    const p = paramsOf(url);
    const range = p.has('panes') ? paneOf(url).range : { from: p.get('from'), to: p.get('to') };
    assert.deepEqual(range, { from: 'now-1h', to: 'now' }, url);
  }
});

test('logs link cuts the time off Job names exactly like the collector does', () => {
  const service = (name, type) => paramsOf(buildGrafanaLogsUrl('nonprod', name, type)).getAll('var-filters')[0].split('|')[2];
  assert.equal(service('report-29412345', 'job'), 'report');
  assert.equal(service('report-2612301015', 'job'), 'report');
  assert.equal(service('migrate-20260115', 'job'), 'migrate-20260115');
  assert.equal(service('migrate-42', 'job'), 'migrate-42');
  assert.equal(service('report-29412345', 'cronjob'), 'report-29412345');
  assert.match(buildGrafanaLogsUrl('nonprod', 'report-29412345', 'job'), /\/explore\/service\/report\/logs\?/);
});

test('metrics link filters by namespace and pod name in BOTH var-filters and var-metrics_filters', () => {
  const url = buildGrafanaMetricsUrl('nonprod', 'checkout', 'deployment');
  assert.match(url, /^https:\/\/grafana\.example\.com\/a\/grafana-metricsdrilldown-app\/drilldown\?/);
  const p = paramsOf(url);
  assert.equal(p.get('var-ds'), 'prometheus');
  const filters = ['namespace|=|nonprod', 'pod|=~|checkout-[4-9bcdf]+-[a-z0-9]{5}'];
  assert.deepEqual(p.getAll('var-filters'), filters);
  assert.deepEqual(p.getAll('var-metrics_filters'), filters);
});

test('the pod name pattern fits the pods of its own workload only', () => {
  const matches = (name, type, pod) => new RegExp(`^(?:${podNamePattern(name, type)})$`).test(pod);
  assert.ok(matches('web', 'deployment', 'web-7d79746f95-q2jtm'));
  assert.ok(matches('web', 'statefulset', 'web-12'));
  assert.ok(matches('web', 'daemonset', 'web-x7k2p'));
  for (const type of ['deployment', 'statefulset', 'daemonset']) {
    for (const pod of ['web-api-7d79746f95-q2jtm', 'web-api-0', 'web-db-0', 'web-api-x7k2p', 'web-29978108-nz5xp']) {
      assert.ok(!matches('web', type, pod), `${type} ${pod}`);
    }
  }
});

test('the pod name pattern fits names that Kubernetes cuts at 58 characters', () => {
  for (let length = 40; length <= 63; length++) {
    const name = 'a'.repeat(length);
    const matches = (type, base) => new RegExp(`^(?:${podNamePattern(name, type)})$`).test(`${base.slice(0, 58)}q2jtm`);
    assert.ok(matches('deployment', `${name}-7d79746f95-`), `deployment ${length}`);
    assert.ok(matches('daemonset', `${name}-`), `daemonset ${length}`);
  }
});

test('traces link opens the newest requests in Explore, without health checks', () => {
  const url = buildGrafanaTracesUrl('nonprod', 'checkout');
  assert.match(url, /^https:\/\/grafana\.example\.com\/explore\?/);
  const pane = paneOf(url);
  assert.equal(pane.datasource, 'de7lydl3hl9fkd');
  const [query] = pane.queries;
  assert.deepEqual(query.datasource, { type: 'tempo', uid: 'de7lydl3hl9fkd' });
  assert.equal(query.limit, 50);
  assert.equal(query.tableType, 'traces');
  assert.equal(query.query, '// Newest requests of checkout, without health checks. Click a Trace ID to open one. ' +
    'Empty? No requests in this time range, or this app sends no traces.\n' +
    '{resource.service.name="checkout" && ' +
    '(resource.service.namespace="nonprod" || resource.service.namespace=nil) && kind=server && ' +
    '(span.user_agent.original=nil || span.user_agent.original!~"(kube-probe|ELB-HealthChecker|GoogleHC|Prometheus)/.*") && ' +
    '(span.http.user_agent=nil || span.http.user_agent!~"(kube-probe|ELB-HealthChecker|GoogleHC|Prometheus)/.*")} ' +
    'with (most_recent=true)');
});

test('an unknown namespace is left out of the traces query', () => {
  assert.doesNotMatch(paneOf(buildGrafanaTracesUrl('', 'checkout')).queries[0].query, /namespace/);
});

test('quotes and backslashes in a name stay inside the TraceQL string', () => {
  const { query } = paneOf(buildGrafanaTracesUrl('nonprod', 'a"b\\c')).queries[0];
  assert.ok(query.includes('\n{resource.service.name="a\\"b\\\\c" && '), query);
});

test('each dashboard link sets only the variables its dashboard declares', () => {
  const requests = buildGrafanaRequestsUrl('checkout');
  assert.match(requests, /\/d\/apm-overview\?/);
  assert.equal(paramsOf(requests).get('var-app'), 'checkout');

  const namespace = buildGrafanaNamespaceUrl('nonprod');
  assert.match(namespace, /\/d\/kubernetes-overview\?/);
  assert.equal(paramsOf(namespace).get('var-namespace'), 'nonprod');

  const url = buildGrafanaPodsUrl('nonprod', 'checkout', 'checkout-c8879b4f8-jgl2c');
  assert.match(url, /\/d\/kubernetes-pod-overview\?/);
  const pods = paramsOf(url);
  assert.equal(pods.get('var-namespace'), 'nonprod');
  assert.equal(pods.get('var-workload'), 'checkout');
  assert.equal(pods.get('var-pod'), 'checkout-c8879b4f8-jgl2c');
  // CLUSTER_NAME is unset here. An empty value would override the dashboard's own default.
  assert.equal(pods.has('var-cluster'), false);
});

test('an unknown pod name leaves var-pod out, so the dashboard picks a pod itself', () => {
  assert.equal(paramsOf(buildGrafanaPodsUrl('nonprod', 'checkout')).has('var-pod'), false);
  assert.equal(paramsOf(buildGrafanaPodsUrl('nonprod', 'checkout', '')).has('var-pod'), false);
});

test('a dashboard link without its workload or namespace is left out', () => {
  assert.equal(buildGrafanaPodsUrl('nonprod', ''), '');
  assert.equal(buildGrafanaRequestsUrl(''), '');
  assert.equal(buildGrafanaNamespaceUrl(''), '');
});

test('regex metacharacters in a workload name are escaped in the regex-matched metrics filter', () => {
  assert.equal(escapeRegexLiteral('a.b+c'), 'a\\.b\\+c');
  // Metrics uses `=~` (regex), so a dot must be escaped to not match an arbitrary char.
  const p = paramsOf(buildGrafanaMetricsUrl('nonprod', 'a.b', 'deployment'));
  assert.equal(p.getAll('var-filters')[1], 'pod|=~|a\\.b-[4-9bcdf]+-[a-z0-9]{5}');
});

test('a literal pipe in an inferred name cannot corrupt the Drilldown field split', () => {
  // `|` is the Drilldown `label|op|value` delimiter. Real k8s names never contain it,
  // but an inferred-from-header name (e.g. header `argocd:my|app`) could. It must be
  // stripped so the value stays a single field.
  const logs = paramsOf(buildGrafanaLogsUrl('nonprod', 'my|app'));
  assert.equal(logs.get('var-filters').split('|').length, 3);
  assert.equal(logs.get('var-filters'), 'service_name|=|myapp');

  const metrics = paramsOf(buildGrafanaMetricsUrl('nonprod', 'my|app', 'deployment'));
  metrics.getAll('var-filters').forEach(f => assert.equal(f.split('|').length, 3));
  assert.equal(metrics.getAll('var-filters')[1], 'pod|=~|myapp-[4-9bcdf]+-[a-z0-9]{5}');
});
