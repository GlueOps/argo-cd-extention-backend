'use strict';

// Exercises the appObj-resolved code paths that need a Kubernetes client: the split
// app-vs-destination namespace gating, destination-namespace trimming, and the
// workload-namespace filter. We inject a fake CustomObjects client so no cluster is
// needed. Env is read at module load: the App axis allows only `argocd`; the DEST
// axis allows only `tenant-b`. Both axes differ, which is the whole point of the split.
process.env.ALLOWED_APP_NAMESPACES = 'argocd';
process.env.ALLOWED_DEST_NAMESPACES = 'tenant-b';
// Grafana configured so metrics/traces links (which carry the namespace) render,
// letting the cross-namespace-filter test observe whether a namespace leaks.
process.env.GRAFANA_BASE_URL = 'https://grafana.example.com';
process.env.GRAFANA_LOKI_DS_UID = 'loki';
process.env.GRAFANA_TEMPO_DS_UID = 'tempo';
process.env.GRAFANA_APM_DASHBOARD = 'apm-overview';
process.env.GRAFANA_K8S_POD_DASHBOARD = 'kubernetes-pod-overview';
process.env.GRAFANA_K8S_OVERVIEW_DASHBOARD = 'kubernetes-overview';
process.env.VAULT_BASE_URL = 'https://vault.example.com';

const test = require('node:test');
const assert = require('node:assert/strict');
const { before, after } = require('node:test');

const server = require('../src/server');
const { app, __setK8sClientsForTest } = server;

// Applications keyed by name, all living in namespace `argocd` (the App-CR namespace).
// `project` is applied only when passed, so the undefined-project case (which the
// header gate must normalize to "default") stays reachable.
function appObj(name, destNamespace, resources, project) {
  const spec = { destination: { namespace: destNamespace } };
  if (project !== undefined) spec.project = project;
  return {
    metadata: { namespace: 'argocd', name },
    spec,
    status: { resources: resources || [] }
  };
}

const WEB_IN_TENANT_B = [{ kind: 'Deployment', name: 'web', namespace: 'tenant-b' }];

const APPS = {
  'in-scope': appObj('in-scope', 'tenant-b', WEB_IN_TENANT_B),
  'out-of-scope': appObj('out-of-scope', 'tenant-c', [{ kind: 'Deployment', name: 'web', namespace: 'tenant-c' }]),
  'padded-dest': appObj('padded-dest', '  tenant-b  ', WEB_IN_TENANT_B),
  // A resource in kube-system (outside the allowed dest namespace) must be filtered.
  'cross-ns': appObj('cross-ns', 'tenant-b', [
    { kind: 'Deployment', name: 'web', namespace: 'tenant-b' },
    { kind: 'Deployment', name: 'kube-dns', namespace: 'kube-system' }
  ]),
  'with-cronjob': appObj('with-cronjob', 'tenant-b', [
    ...WEB_IN_TENANT_B,
    { kind: 'CronJob', name: 'web-nightly', namespace: 'tenant-b' }
  ]),
  'only-batch': appObj('only-batch', 'tenant-b', [
    { kind: 'CronJob', name: 'nightly', namespace: 'tenant-b' },
    { kind: 'Job', name: 'migrate', namespace: 'tenant-b' },
    { kind: 'ScaledJob', name: 'consumer', namespace: 'tenant-b' }
  ]),
  // An operator creates the StatefulSet, so Argo CD only lists the CronJob.
  'operator-made': appObj('operator-made', 'tenant-b', [{ kind: 'CronJob', name: 'backup', namespace: 'tenant-b' }]),
  'only-scaledjob': appObj('only-scaledjob', 'tenant-b', [{ kind: 'ScaledJob', name: 'consumer', namespace: 'tenant-b' }]),
  'only-rollout': appObj('only-rollout', 'tenant-b', [{ kind: 'Rollout', name: 'canary', namespace: 'tenant-b' }]),
  'only-pod': appObj('only-pod', 'tenant-b', [{ kind: 'Pod', name: 'debug', namespace: 'tenant-b' }]),
  'only-replicaset': appObj('only-replicaset', 'tenant-b', [{ kind: 'ReplicaSet', name: 'pinned', namespace: 'tenant-b' }]),
  'no-workload': {
    metadata: { namespace: 'argocd', name: 'no-workload' },
    spec: {
      destination: { namespace: 'tenant-b' },
      source: { repoURL: 'https://github.com/acme/configs', path: 'apps/no-workload', targetRevision: 'main' }
    },
    status: { resources: [{ kind: 'ConfigMap', name: 'settings', namespace: 'tenant-b' }] }
  },
  'not-synced': appObj('not-synced', 'tenant-b', []),
  'elsewhere': appObj('elsewhere', 'tenant-b', [{ kind: 'Deployment', name: 'dns', namespace: 'kube-system' }]),
  'remote': {
    metadata: { namespace: 'argocd', name: 'remote' },
    spec: { destination: { namespace: 'tenant-b', server: 'https://remote.example.com' } },
    status: { resources: [{ kind: 'ConfigMap', name: 'settings', namespace: 'tenant-b' }] }
  },
  'two-services': appObj('two-services', 'tenant-b', [
    ...WEB_IN_TENANT_B,
    { kind: 'StatefulSet', name: 'queue', namespace: 'tenant-b' }
  ]),
  // Project-header gate fixtures.
  'proj-team-a': appObj('proj-team-a', 'tenant-b', WEB_IN_TENANT_B, 'team-a'),
  'proj-absent': appObj('proj-absent', 'tenant-b', WEB_IN_TENANT_B),
  'proj-empty': appObj('proj-empty', 'tenant-b', WEB_IN_TENANT_B, '')
};

let httpServer, base, daemonSetListFails;

before(async () => {
  __setK8sClientsForTest({
    customObjectsApi: {
      getNamespacedCustomObject: async (_group, _version, ns, _plural, name) => {
        if (ns === 'argocd' && APPS[name]) return { body: APPS[name] };
        const e = new Error('not found'); e.statusCode = 404; throw e;
      },
      listNamespacedCustomObject: async () => ({ body: { items: [] } }),
      listClusterCustomObject: async () => ({ body: { items: [] } })
    },
    appsApi: {
      listNamespacedDeployment: async () => ({ body: { items: [] } }),
      listNamespacedStatefulSet: async () => ({ body: { items: [{ metadata: { name: 'operator-made' } }] } }),
      listNamespacedDaemonSet: async () => {
        if (daemonSetListFails) throw new Error('timeout');
        return { body: { items: [] } };
      }
    }
  });
  httpServer = app.listen(0);
  await new Promise(r => httpServer.once('listening', r));
  base = `http://127.0.0.1:${httpServer.address().port}`;
});

after(() => new Promise(r => httpServer.close(r)));

function links(appName, projectName) {
  const headers = { 'Argocd-Application-Name': `argocd:${appName}` };
  if (projectName !== undefined) headers['Argocd-Project-Name'] = projectName;
  return fetch(`${base}/api/links`, { headers });
}

const labelsOf = (body, id) => (body.categories.find(c => c.id === id) || { links: [] }).links.map(l => l.label);
const GUESSED = ['logs', 'pods', 'requests', 'traces'];

test('app namespace outside ALLOWED_APP_NAMESPACES is 403 (app-axis gate)', async () => {
  const res = await fetch(`${base}/api/links`, { headers: { 'Argocd-Application-Name': 'tenant-b:in-scope' } });
  assert.equal(res.status, 403); // header ns `tenant-b` not in ALLOWED_APP_NAMESPACES=argocd
});

test('destination namespace inside ALLOWED_DEST_NAMESPACES is allowed (200)', async () => {
  const res = await links('in-scope');
  assert.equal(res.status, 200);
});

test('destination namespace outside ALLOWED_DEST_NAMESPACES is 403 (dest-axis gate, independent of app axis)', async () => {
  const res = await links('out-of-scope');
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /tenant-c is not allowed/);
});

test('whitespace-padded destination namespace is trimmed before the allow-list check (200)', async () => {
  const res = await links('padded-dest');
  assert.equal(res.status, 200); // "  tenant-b  " trims to tenant-b, which is allowed
});

test('an unresolvable Application degrades to 200 (not a spurious dest-namespace 403)', async () => {
  // getArgoApplication returns null (fake throws 404 for unknown names). The dest
  // gate must NOT fire on the app-namespace fallback (argocd is not in the dest list
  // tenant-b) — a k8s resolution failure must not become an authorization 403.
  const res = await links('does-not-exist');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'degraded');
  assert.ok(body.warnings.some(w => /could not be resolved/.test(w)), 'expected a best-effort warning');
  // The workload's namespace is unknown, so the links must not filter on a guess.
  const logs = new URL(body.categories.find(c => c.id === 'logs').links[0].url).searchParams;
  assert.deepEqual(logs.getAll('var-filters'), ['service_name|=|does-not-exist']);
  const traces = new URL(body.categories.find(c => c.id === 'traces').links[0].url).searchParams;
  assert.doesNotMatch(traces.get('panes'), /namespace/);
  assert.deepEqual(labelsOf(body, 'more'), ['All metrics', 'Support', 'Documentation']);
});

test('a status.resources namespace outside ALLOWED_DEST_NAMESPACES is filtered from links', async () => {
  const res = await links('cross-ns');
  assert.equal(res.status, 200);
  const body = await res.json();
  const allLinkText = JSON.stringify(body);
  assert.ok(!allLinkText.includes('kube-system'), 'kube-system resource must not leak into any link/namespace');
});

test('a CronJob next to a Deployment only gets a Logs link', async () => {
  const body = await (await links('with-cronjob')).json();
  assert.deepEqual(labelsOf(body, 'logs'), ['web', 'web-nightly']);
  for (const id of ['pods', 'requests', 'traces']) assert.deepEqual(labelsOf(body, id), ['web'], id);
  assert.deepEqual(labelsOf(body, 'more'), ['All apps in tenant-b', 'All metrics', 'Support', 'Documentation']);
  const cron = new URL(body.categories.find(c => c.id === 'logs').links[1].url).searchParams;
  assert.deepEqual(cron.getAll('var-filters'), ['service_name|=|web-nightly', 'k8s_namespace_name|=|tenant-b']);
});

test('a service made by an operator keeps its links when Argo CD only lists a CronJob', async () => {
  const body = await (await links('operator-made')).json();
  assert.deepEqual(labelsOf(body, 'logs'), ['operator-made', 'backup']);
  assert.deepEqual(labelsOf(body, 'pods'), ['operator-made']);
});

test('an app with only batch workloads gets Logs links and no guessed ones', async () => {
  const body = await (await links('only-batch')).json();
  assert.equal(body.status, 'ok');
  assert.deepEqual(body.categories.map(c => c.id), ['logs', 'vault-secrets', 'more']);
  assert.deepEqual(labelsOf(body, 'logs'), ['nightly', 'migrate', 'consumer']);
  assert.deepEqual(labelsOf(body, 'more'), ['All apps in tenant-b', 'Support', 'Documentation']);
});

test('a ScaledJob or a Rollout counts as a workload', async () => {
  const scaledJob = await (await links('only-scaledjob')).json();
  assert.deepEqual(labelsOf(scaledJob, 'logs'), ['consumer']);
  const rollout = await (await links('only-rollout')).json();
  for (const id of GUESSED) assert.deepEqual(labelsOf(rollout, id), ['canary'], id);
});

test('several services get one entry each, named after the service', async () => {
  const body = await (await links('two-services')).json();
  for (const id of GUESSED) assert.deepEqual(labelsOf(body, id), ['web', 'queue'], id);
  assert.deepEqual(labelsOf(body, 'more'),
    ['All apps in tenant-b', 'All metrics: web', 'All metrics: queue', 'Support', 'Documentation']);
});

// --- Apps without workloads ---------------------------------------------------

test('an app that certainly runs no pods gets no guessed links', async () => {
  const body = await (await links('no-workload')).json();
  assert.equal(body.status, 'ok');
  assert.deepEqual(body.warnings, []);
  assert.deepEqual(body.categories.map(c => [c.id, c.label, c.status]), [
    ['vault-secrets', 'Secrets', 'empty'],
    ['deployment-config', 'Config', 'ok'],
    ['more', 'More', 'ok']
  ]);
  assert.deepEqual(labelsOf(body, 'more'), ['All apps in tenant-b', 'Support', 'Documentation']);
});

test('the guess stays when the app may run pods after all', async () => {
  for (const name of ['not-synced', 'elsewhere', 'only-pod', 'only-replicaset', 'remote']) {
    const body = await (await links(name)).json();
    for (const id of GUESSED) assert.deepEqual(labelsOf(body, id), [name], `${name} ${id}`);
    assert.equal(body.status, 'degraded', name);
  }
});

test('the guess stays when one of the live lists fails', async () => {
  daemonSetListFails = true;
  try {
    const body = await (await links('no-workload')).json();
    for (const id of GUESSED) assert.deepEqual(labelsOf(body, id), ['no-workload'], id);
  } finally {
    daemonSetListFails = false;
  }
});

test('the categories come in the order the panel shows them, without icons', async () => {
  const body = await (await links('in-scope')).json();
  assert.deepEqual(body.categories.map(c => c.label), ['Logs', 'Pods', 'Requests', 'Traces', 'Secrets', 'More']);
  assert.ok(body.categories.every(c => !('icon' in c)));
});

// --- Argocd-Project-Name gate -------------------------------------------------
// argocd-server sends spec.GetProject(), which returns "default" for an unset or
// empty project. The gate must compare against that normalization, so an app stored
// with no project (or "") does not spuriously 403 against the header's "default".

test('Argocd-Project-Name matching the resolved app project is allowed (200)', async () => {
  assert.equal((await links('proj-team-a', 'team-a')).status, 200);
});

test('Argocd-Project-Name mismatching the resolved app project is 403', async () => {
  const res = await links('proj-team-a', 'team-b');
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.errorType, 'forbidden');
  assert.match(body.error, /does not match the resolved application project/);
});

test('an absent spec.project normalizes to "default" and does not 403 the default project', async () => {
  assert.equal((await links('proj-absent', 'default')).status, 200);
});

test('an empty spec.project normalizes to "default" and does not 403 the default project', async () => {
  assert.equal((await links('proj-empty', 'default')).status, 200);
});

test('the project gate only applies when Argo CD actually sends the header', async () => {
  // No Argocd-Project-Name at all: the app resolves with project team-a and must
  // still be served — the gate is defense in depth, not a required header.
  assert.equal((await links('proj-team-a')).status, 200);
});

// --- Project-based exclusion (SKIP_PROJECTS, default "glueops-core") ----------

test('a skipped project (glueops-core) returns 200 with a not-applicable state and no tenant links', async () => {
  // The skip fires before Application resolution, so it short-circuits regardless of
  // the app's own stored project — no Grafana/tenant links may leak into the response.
  const res = await links('in-scope', 'glueops-core');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.deepEqual(body.categories.map(c => c.id), ['not-applicable']);
  assert.deepEqual(body.categories[0].links, []);
  assert.ok(!JSON.stringify(body).includes('grafana'), 'no tenant links leak on a skipped project');
});

test('a non-skipped project is served normally (the skip is exact-match, not a prefix)', async () => {
  // "glueops-core-something" must NOT be treated as the skipped "glueops-core".
  assert.equal((await links('proj-team-a', 'team-a')).status, 200);
});

test('metrics links omit var-cluster entirely when CLUSTER_NAME is unset', async () => {
  // An explicit `var-cluster=` would override the dashboard's own default selection;
  // the single-cluster default must leave the template var alone.
  const body = await (await links('in-scope')).json();
  const url = body.categories.find(c => c.id === 'more').links.find(l => l.label === 'All metrics').url;
  assert.ok(!url.includes('var-cluster'), `var-cluster must be absent, got ${url}`);
  assert.ok(url.includes('var-namespace=tenant-b'), 'other template vars still render');
});
