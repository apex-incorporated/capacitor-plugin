# Contributing to `@apex-inc/capacitor-plugin`

Thanks for your interest in contributing. This plugin is developed primarily against the main Apex monorepo but lives here as a standalone, installable package.

## Development setup

```sh
git clone https://github.com/apex-incorporated/capacitor-plugin.git
cd capacitor-plugin
npm install
```

## Layout

```
src/                    TypeScript — Capacitor bridge + web fallback
ios/Sources/            Swift — iOS-specific native code (ATT, SKAN, IDFA)
android/src/main/java/  Kotlin — Android-specific native code (GAID, Install Referrer)
```

The `src/definitions.ts` file is the contract between JS and native code — keep it in lockstep with both Swift and Kotlin implementations.

## Tests

```sh
# TypeScript + web fallback tests
npx vitest run

# iOS (requires Xcode + iOS Simulator)
cd ios && swift test

# Android (requires Android SDK + adb)
cd android && ./gradlew test
```

## Style

- TypeScript strict mode — no `any` without a comment explaining why
- Kotlin + Swift follow the language-native style guides
- Public JS API methods are documented via JSDoc in `src/definitions.ts`

## Before submitting a PR

1. `npx vitest run` passes
2. `npm run build` produces clean `dist/` output
3. You have added (or updated) tests for any behavior change
4. The README is updated if you added/changed a public API method

## Licence

By contributing, you agree that your contributions will be licensed under the Apache-2.0 license that covers this project.
