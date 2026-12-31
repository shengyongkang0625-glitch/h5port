# Releasing Lightfold

From a clean copy of `main`, choose a new stable version above npm’s current `latest`. Set `tag` once. The example shows the format. Published versions cannot be reused.

```sh
git switch main
git pull --ff-only
npm view lightfold-cli version
tag=v0.44.5
git tag "$tag" && git push origin "refs/tags/$tag"
```

[Watch the release](https://github.com/shengyongkang0625-glitch/lightfold/actions/workflows/release.yml). Only new stable `vX.Y.Z` tags on commits from main can publish. The tag sets the packaged version without editing the repository. The version in the private source manifest identifies a local checkout build. A regular branch push cannot publish.

The workflow runs the test suite in a separate network namespace. Tests requiring extra SDKs or a browser can skip. It builds the CLI from the Git index, installs the candidate and validates the four local example ZIPs. Only the verified CLI tarball goes to the publish job. The private interop archive stays on the build runner.

The npm trusted publisher is scoped to this repository, `release.yml` and the `npm` environment. Only the publish job can request an OIDC token. Do not add a long-lived npm secret. Restrict write and tag access to trusted maintainers. The publish job has no checkout or application build steps.

After publication a fresh runner verifies the public tarball digest and both npx and global installs. It then installs the previous stable package from the public registry in a separate prefix. Only that isolated client runs without the CI flag. The ordinary example command triggers the old version’s background updater. The CLI must report the new version and recheck all four ZIPs. No second install command, clock adjustment or manual updater invocation is used. No games are uploaded.

## Rehearsal and recovery

- Choose **Run workflow** on main to test a candidate for the next patch. Manual runs skip publication and post-publish verification.
- If the installation check fails after publication, check npm first. Re-run the failed verification job for registry propagation issues. A full re-run can only verify a version that already exists if its bytes still match and it is still latest.
- A conflicting or older version stops the run. Fix the issue on main and push a new higher tag. Never move a published tag or force-push it.
