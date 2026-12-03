# Security Policy

## Reporting a Vulnerability

If you believe you have found a security vulnerability in SwingSight, please report it
privately. Do not open a public issue, pull request, or discussion, since that could
expose users of the project before a fix is available.

Use GitHub private vulnerability reporting: open the **Security** tab of this repository
and choose **Report a vulnerability**. That channel is private to the maintainers.

Please include:

- A description of the issue and the potential impact.
- Steps to reproduce, or a proof of concept.
- The affected area (module, command, dependency) if known.
- Any relevant logs or output, with secrets and personal data redacted.

## What to Expect

- We aim to acknowledge your report within 3 business days.
- We will investigate, keep you updated on progress, and let you know when a fix ships.
- Please give us a reasonable amount of time to address the issue before any public
  disclosure.

## Supported Versions

This project is under active development. Only the `main` branch receives security fixes.

## Scope

In scope:

- Credential handling: anything that causes an API key or other secret to reach logs,
  error messages, stored files, or stdout.
- Data the project persists: content that leaks information, or a stored file that can be
  crafted to make the project take an unintended action.
- Authentication, shot ownership, signed video access, and account or shot deletion.
- Upload validation, processing job isolation, model integrity, and retention controls.
- Dependency issues with a demonstrated, exploitable impact on this project.

Out of scope:

- Reports from automated scanners without a demonstrated, exploitable impact.
- Vulnerabilities in third-party services or SDKs we integrate with, unless our use of
  them is what creates the vulnerability.
- Denial of service, volumetric, or rate-limit testing.

## Handling Secrets

Never include real secrets, API keys, tokens, or production credentials in a report. If
you discover an exposed secret, tell us what was exposed and where, but do not paste the
value.

The same rule governs this repository: `.env` is git-ignored, `.env.example` holds
placeholders only, and any file committed by a tool in this project must be reviewed for
credentials and personal data before it lands.
