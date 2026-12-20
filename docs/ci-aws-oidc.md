# AWS authentication in package CI

The build and publish jobs exchange GitHub Actions OIDC tokens for temporary AWS credentials through `aws-actions/configure-aws-credentials`. The workflow grants `id-token: write` and assumes the IAM role named by `vars.AWS_ROLE_ARN`.

## Required configuration

- `AWS_ROLE_ARN` is a GitHub repository or available organization variable containing the IAM role ARN.
- `AWS_REGION`, `AWS_ACCOUNT_ID`, and `CODEARTIFACT_DOMAIN` remain GitHub secrets used to select the AWS region and CodeArtifact registry.
- The AWS account has an OIDC provider for `https://token.actions.githubusercontent.com`, with audience `sts.amazonaws.com`.
- The role trust policy permits `sts:AssumeRoleWithWebIdentity` for this repository's pull-request workflows and main-branch/tag release workflows. The subject condition must match any repository-specific OIDC subject customization.
- Role permissions cover CodeArtifact authorization-token generation, dependency downloads, and package publishing.

The workflow reads neither `AWS_ACCESS_KEY_ID` nor `AWS_SECRET_ACCESS_KEY`. Those secrets can be removed after the OIDC build and publish jobs succeed with the intended role. The workflow does not provision IAM resources or configure the role variable.

## Action versions

Every action reference uses an explicit stable release:

| Action                                  | Version  |
| --------------------------------------- | -------- |
| `actions/checkout`                      | `v7.0.1` |
| `actions/setup-node`                    | `v7.2.0` |
| `aws-actions/configure-aws-credentials` | `v6.3.3` |
| `actions/dependency-review-action`      | `v5.0.1` |

## Validation and release

`actionlint` validates workflow structure, action inputs, expressions, and embedded shell scripts. A pull-request run validates OIDC role assumption, CodeArtifact authentication, dependency installation, tests, types, and the package build. The publish job runs on the main-branch release path, so pull-request success alone does not validate package publication.

Merging to main triggers the normal patch-release workflow, including for CI-only changes. Service dependency updates must select the release containing their required package changes.
