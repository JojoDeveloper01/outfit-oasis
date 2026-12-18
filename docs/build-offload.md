# Dev image build offload

Pushes on `dev` build and test with Node 24/pnpm on native x64 GitHub runners.
Runtime and native optional dependencies target linux/arm64. Runtime retains
`@astrojs/node` and other devDependencies required by the Astro server.

The image is published privately in R2 bucket `empirecore-releases`, under
`images/outfit-oasis-dev/<full-sha>/`, with immutable conditional writes,
SHA256 sidecar and manifest last. GitHub Actions cache is optional, not deployment storage.
GitHub uses a bucket-scoped writer; Bunker uses a separate reader. Neither
credential is prefix-isolated: use dedicated buckets/tokens for strict isolation.
No automatic lifecycle deletion is installed; retain active and rollback releases.

Bunker `scripts/outfit_oasis/deploy.py dev` verifies SHA/platform/checksum before
heavy-queue image loading. Existing database backup, exact-version `/healthz`
and image rollback remain. Missing artifacts wait 1800 seconds across ticks;
only genuinely missing artifacts permit local fallback. Outages and integrity
failures keep the current image. Explicit `--local-build` is a manual recovery option.
Production/main remains on the existing local deployment path; no production
migration is authorized here. Roll back application releases by reverting the dev commit;
rollback restores the image, not the database, so schema changes must be additive.
