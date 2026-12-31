# Changelog

## [0.4.0](https://github.com/GlueOps/argo-cd-extention-backend/compare/v0.3.0...v0.4.0) (2026-12-31)


### Features

* open the newest requests from the Traces button ([#90](https://github.com/GlueOps/argo-cd-extention-backend/issues/90)) ([f4c0c36](https://github.com/GlueOps/argo-cd-extention-backend/commit/f4c0c36d9b9c326dc669ad2458389d6a3a33e2cc))

## [0.3.0](https://github.com/GlueOps/argo-cd-extention-backend/compare/v0.2.1...v0.3.0) (2026-12-31)


### Features

* name the panel's links after what they show ([#88](https://github.com/GlueOps/argo-cd-extention-backend/issues/88)) ([1c21243](https://github.com/GlueOps/argo-cd-extention-backend/commit/1c21243b72bba8315b1be0f10bc318163588cf78))

## [0.2.1](https://github.com/GlueOps/argo-cd-extention-backend/compare/v0.2.0...v0.2.1) (2026-12-30)


### Bug Fixes

* open the newest pod in the Pod Overview link, in the viewer's own time ([#86](https://github.com/GlueOps/argo-cd-extention-backend/issues/86)) ([862b46d](https://github.com/GlueOps/argo-cd-extention-backend/commit/862b46dc0d6b6d0bacff0227bcda4743f12a2629))

## [0.2.0](https://github.com/GlueOps/argo-cd-extention-backend/compare/v0.1.4...v0.2.0) (2026-12-30)


### Features

* add /api/links endpoint with namespace filtering and external service configuration ([a3a4411](https://github.com/GlueOps/argo-cd-extention-backend/commit/a3a4411c3d2c66b686a66463f578e65c62d80547))
* **api-links:** enhance /api/links to include inferred app slugs for vault secret links ([e17164c](https://github.com/GlueOps/argo-cd-extention-backend/commit/e17164c535a7e591b46099cd49b5cf66929d556d))
* **api-links:** enhance /api/links with Grafana traces and metrics links ([bcec191](https://github.com/GlueOps/argo-cd-extention-backend/commit/bcec1915650ee7e95aa3112046f51b2f7b892edf))
* **api:** add support for external secrets and improve config repo link handling ([4f9d649](https://github.com/GlueOps/argo-cd-extention-backend/commit/4f9d6490167512189755c3fa1792ddc29865d347))
* **grafana:** add support for Grafana logs, metrics, and traces dashboards ([0732d08](https://github.com/GlueOps/argo-cd-extention-backend/commit/0732d08f42e7bf1a769d71c0ae2d294f8c90c0a3))
* **labeler:** add GitHub labeler configuration for file changes ([ab46342](https://github.com/GlueOps/argo-cd-extention-backend/commit/ab46342c2049171e47e30dfc2628378935f6946d))
* **links-api:** derive config and secrets links from app context ([45a07c7](https://github.com/GlueOps/argo-cd-extention-backend/commit/45a07c700d094a793dc39eb3154dfb568fcfb248))
* **phase-1.2:** add external service URLs to backend manifests (Grafana, Vault, deployment config) ([748a659](https://github.com/GlueOps/argo-cd-extention-backend/commit/748a65921150d4196b417e7ebc10b100bd49de52))
* **phase-1.3:** add Kubernetes client for pod/deployment discovery ([4faf798](https://github.com/GlueOps/argo-cd-extention-backend/commit/4faf798671f7d7a681d7709bb7cee691d7d30ba1))
* **phase-2:** update /api/links response format to match UI expectations ([2f53b28](https://github.com/GlueOps/argo-cd-extention-backend/commit/2f53b286ff38ae8d13b99472a05af37bf1f044d5))
* update @kubernetes/client-node to 0.22.3 #minor ([#17](https://github.com/GlueOps/argo-cd-extention-backend/issues/17)) ([bfb5863](https://github.com/GlueOps/argo-cd-extention-backend/commit/bfb58633cf955a0498f69f7e11c785a20d0d6ee1))


### Bug Fixes

* **docker:** bump node base image for CVE-2026-111497 ([#56](https://github.com/GlueOps/argo-cd-extention-backend/issues/56)) ([6cb45f2](https://github.com/GlueOps/argo-cd-extention-backend/commit/6cb45f2e28184381c97c8861fc82469cbf0dd270))
* harden the extension backend ([#27](https://github.com/GlueOps/argo-cd-extention-backend/issues/27)) ([7e20b9c](https://github.com/GlueOps/argo-cd-extention-backend/commit/7e20b9c9e3609bdc9f6c2740f7d84add9e2dd070))
* open the logs of exactly one app, also for CronJobs and Jobs ([#78](https://github.com/GlueOps/argo-cd-extention-backend/issues/78)) ([876f914](https://github.com/GlueOps/argo-cd-extention-backend/commit/876f914cee6bfa371fb68c3a61aa62fd3e067c98))
* use correct image tag v.0.0.1 (with dot) in deployment manifests ([05fef12](https://github.com/GlueOps/argo-cd-extention-backend/commit/05fef12303d998cd4a39f688bb32edc81a6b4e58))


### Documentation

* **phase-3:** add comprehensive backend and configuration documentation ([73fbafb](https://github.com/GlueOps/argo-cd-extention-backend/commit/73fbafb9e9cf54fa757cbf925fa9735715b3b0fd))


### Miscellaneous Chores

* add Apache-2.0 LICENSE ([#46](https://github.com/GlueOps/argo-cd-extention-backend/issues/46)) ([8ccafa2](https://github.com/GlueOps/argo-cd-extention-backend/commit/8ccafa2106457eb96de84f784f9cf1e20d339923))


### Continuous Integration

* delete old images without a tag ([#83](https://github.com/GlueOps/argo-cd-extention-backend/issues/83)) ([e2a66ec](https://github.com/GlueOps/argo-cd-extention-backend/commit/e2a66ece2d364053654da875861c0b3a98a582ba))
