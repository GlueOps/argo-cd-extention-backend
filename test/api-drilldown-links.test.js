'use strict';

// The namespace and workload type that /api/links passes to the Drilldown and Explore links.
// A separate file because the datasource UIDs are read at module load.
process.env.ALLOWED_APP_NAMESPACES = 'argocd';
process.env.ALLOWED_DEST_NAMESPACES = 'tenant-b';
process.env.GRAFANA_BASE_URL = 'https://grafana.example.com';
process.env.GRAFANA_PROMETHEUS_DS_UID = 'prometheus';
process.env.GRAFANA_TEMPO_DS_UID = 'tempo';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { app, __setK8sClientsForTest } = require('../src/server');

const DB = {
  metadata: { namespace: 'argocd', name: 'db' },
  spec: { destination: { namespace: 'tenant-b' } },
  status: { resources: [{ kind: 'StatefulSet', name: 'db', namespace: 'tenant-b' }] }
};

let httpServer;

before(async () => {
  const empty = async () => ({ body: { items: [] } });
  __setK8sClientsForTest({
    customObjectsApi: {
      getNamespacedCustomObject: async (_g, _v, _ns, _p, name) => {
        if (name === 'db') return { body: DB };
        throw Object.assign(new Error('not found'), { statusCode: 404 });
      },
      listNamespacedCustomObject: empty,
      listClusterCustomObject: empty
    },
    appsApi: { listNamespacedDeployment: empty, listNamespacedStatefulSet: empty, listNamespacedDaemonSet: empty },
    coreApi: { listNamespacedPod: empty }
  });
  httpServer = app.listen(0);
  await new Promise(resolve => httpServer.once('listening', resolve));
});

after(() => new Promise(resolve => httpServer.close(resolve)));

async function linksOf(name) {
  const res = await fetch(`http://127.0.0.1:${httpServer.address().port}/api/links`, {
    headers: { 'Argocd-Application-Name': `argocd:${name}` }
  });
  const { categories } = await res.json();
  const linkOf = (id, label) => new URL(categories.find(c => c.id === id).links.find(l => l.label === label).url).searchParams;
  return {
    metrics: linkOf('more', 'All metrics').getAll('var-filters'),
    traces: JSON.parse(linkOf('traces', name).get('panes')).t.queries[0].query
  };
}

test('links use the namespace and type of the workload', async () => {
  const { metrics, traces } = await linksOf('db');
  assert.deepEqual(metrics, ['namespace|=|tenant-b', 'pod|=~|db-[0-9]+']);
  assert.match(traces, /resource\.service\.namespace="tenant-b"/);
});

test('without the Application, links leave out the guessed namespace', async () => {
  const { metrics, traces } = await linksOf('unknown');
  assert.equal(metrics.length, 1);
  assert.match(metrics[0], /^pod\|=~\|unknown-/);
  assert.doesNotMatch(traces, /namespace/);
});
