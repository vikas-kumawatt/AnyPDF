# Security policy

## Reporting a vulnerability

Report vulnerabilities **privately** through GitHub Security Advisories: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue, pull request or discussion for a security problem.

Include what you found, the steps to reproduce it and the impact you expect. If a PDF is needed to reproduce the problem, build a minimal synthetic one. **Never send personal or confidential documents.**

This is a personal project maintained in spare time. Reports are acknowledged and fixed on a best-effort basis, with no guaranteed response time.

## Scope

In scope:

- Anything that makes a file, its content or data derived from it leave the device, or bypasses the Content-Security-Policy (`connect-src 'self'`).
- Script injection (XSS) or code execution through a crafted PDF or other input file.
- Redaction that leaves the removed content recoverable from the output.
- Flaws in encryption, password removal or digital signature handling that weaken the protection users expect.
- Tampering with offline packs (WASM engines, models, fonts) that defeats checksum verification.
- Vulnerabilities in the code of this repository and in how it uses its dependencies.

Out of scope:

- A malformed file that only crashes or hangs the tab, unless it leads to one of the issues above. Report those as ordinary bugs.
- Vulnerabilities in third-party dependencies that don't affect AnyPDF; report them upstream.
- Issues that need a compromised device or browser, physical access, or social engineering.
- Missing hardening headers on forks or third-party deployments.

## Bounty

There is no bug bounty. Reporters are credited in the advisory if they want to be.

## Supported versions

AnyPDF has not been released yet (Phase 0). Once it has, only the latest release is supported.
