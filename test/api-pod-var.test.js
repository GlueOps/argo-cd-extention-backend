'use strict';

// End-to-end coverage for the POD Overview var-pod enrichment: the handler resolves a
// live pod per workload (CoreV1 listNamespacedPod) and threads it into the dashboard
// link. Env is read at module load, so it is set before requiring the server. A
// dedicated file keeps GRAFANA_K8S_POD_DASHBOARD isolated from the other suites.
process.env.ALLOWED_APP_NAMESPACES = 'argocd';
process.env.ALLOWED_DEST_NAMESPACES = 'tenant-b,argocd';
process.env.GRAFANA_BASE_URL = 'https://grafana.example.com';
process.env.GRAFANA_K8S_POD_DASHBOARD = 'kubernetes-pod-overview';
process.env.GRAFANA_K8S_OVERVIEW_DASHBOARD = 'kubernetes-overview';

const test = require('node:test');
const assert = require('node:assert/strict');
const { before, after } = require('node:test');

const { app, __setK8sClientsForTest } = require('../src/server');

const APP = {
  metadata: { namespace: 'argocd', name: 'checkout' },
  spec: { destination: { namespace: 'tenant-b' }, project: 'tenant-b' },
  status: { resources: [{ kind: 'Deployment', name: 'checkout', namespace: 'tenant-b' }] }
};

// Without a destination namespace, the backend looks in the Application's own one.
const NO_NAMESPACE = {
  metadata: { namespace: 'argocd', name: 'no-namespace' },
  spec: { destination: {} },
  status: { resources: [{ kind: 'ConfigMap', name: 'settings', namespace: 'tenant-b' }] }
};
const APPS = { checkout: APP, 'no-namespace': NO_NAMESPACE };

let httpServer, base, capturedLabelSelector, podError;

before(async () => {
  __setK8sClientsForTest({
    customObjectsApi: {
      getNamespacedCustomObject: async (_g, _v, ns, _p, name) =>
        (ns === 'argocd' && APPS[name]) ? { body: APPS[name] } : (() => { const e = new Error('nf'); e.statusCode = 404; throw e; })(),
      listNamespacedCustomObject: async () => ({ body: { items: [] } }),
      listClusterCustomObject: async () => ({ body: { items: [] } })
    },
    appsApi: {
      listNamespacedDeployment: async () => ({ body: { items: [] } }),
      listNamespacedStatefulSet: async () => ({ body: { items: [] } }),
      listNamespacedDaemonSet: async () => ({ body: { items: [] } })
    },
    coreApi: {
      // 0.22 positional API: (namespace, pretty, allowWatchBookmarks, _continue, fieldSelector, labelSelector)
      listNamespacedPod: async (_ns, _pretty, _awb, _cont, _fs, labelSelector) => {
        capturedLabelSelector = labelSelector;
        if (podError) throw new Error('forbidden');
        return { body: { items: [
          { metadata: { name: 'checkout-a-old', creationTimestamp: new Date('2026-01-01T09:00:00Z') }, status: { phase: 'Running' } },
          { metadata: { name: 'checkout-b-newest', creationTimestamp: new Date('2026-01-01T11:00:00Z') }, status: { phase: 'Pending' } },
          { metadata: { name: 'checkout-migrate-x', creationTimestamp: new Date('2026-01-01T12:00:00Z'), ownerReferences: [{ kind: 'Job' }] }, status: { phase: 'Succeeded' } },
          { metadata: { name: 'checkout-c-older', creationTimestamp: new Date('2026-01-01T10:00:00Z') }, status: { phase: 'Running' } }
        ] } };
      }
    }
  });
  httpServer = app.listen(0);
  await new Promise(r => httpServer.once('listening', r));
  base = `http://127.0.0.1:${httpServer.address().port}`;
});

after(() => new Promise(r => httpServer.close(r)));

function podOverviewUrl(body) {
  const pods = body.categories.find(c => c.id === 'pods');
  assert.ok(pods, 'expected a Pods category');
  return new URL(pods.links[0].url).searchParams;
}

async function getLinks(name = 'checkout') {
  const res = await fetch(`${base}/api/links`, { headers: { 'Argocd-Application-Name': `argocd:${name}` } });
  assert.equal(res.status, 200);
  return res.json();
}

test('the classic dashboards open the last hour too', async () => {
  const body = await getLinks();
  const linkOf = (id, label) => body.categories.find(c => c.id === id).links.find(l => l.label === label);
  for (const link of [linkOf('logs', 'checkout'), linkOf('more', 'All metrics')]) {
    const url = new URL(link.url);
    assert.match(url.pathname, /^\/d\//);
    assert.equal(url.searchParams.get('from'), 'now-1h', link.label);
  }
});

test('var-pod is set to the newest pod of the workload, also when it is not running', async () => {
  podError = false;
  const p = podOverviewUrl(await getLinks());
  assert.equal(p.get('var-pod'), 'checkout-b-newest');
  assert.equal(p.get('var-workload'), 'checkout');
  // Pods are selected by the same label the dashboard's var-pod query keys on.
  assert.equal(capturedLabelSelector, 'app.kubernetes.io/name=checkout');
});

test('a denied/failed pod list degrades gracefully: var-pod omitted, link still present', async () => {
  podError = true;
  const p = podOverviewUrl(await getLinks());
  assert.equal(p.has('var-pod'), false);
  // The rest of the link is intact (dashboard auto-selects a pod).
  assert.equal(p.get('var-workload'), 'checkout');
  podError = false;
});

test('an app without a destination namespace keeps the guess and gets no "All apps in" link', async () => {
  const body = await getLinks('no-namespace');
  assert.ok(body.categories.some(c => c.id === 'pods'));
  assert.deepEqual(body.categories.find(c => c.id === 'more').links.map(l => l.label), ['All metrics', 'Support', 'Documentation']);
});
