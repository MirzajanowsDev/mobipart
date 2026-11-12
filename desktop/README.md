# CRM магазина — Windows

From the repository root on Windows, run `npm run typecheck` and `npm test`, then
`npm run build:windows` to build both branches. To build one branch, use
`npm run build:windows -- kara` or `npm run build:windows -- osh`.
The portable x64 files appear in `release/windows-kara` and `release/windows-osh`.
Each build checks that the bundled application is configured for the requested branch.

For development, run `npm run bundle:web` followed by `npm run desktop`.
`npm run desktop:smoke` checks the login screen, SQLite, encrypted session
storage and A4 PDF output using an isolated test profile in `release`.
Set `STORE_CRM_SMOKE_DIR` to an absolute output directory when running a
packaged executable with `--smoke-test`.

The Windows app connects to the same Supabase backend as Android. Session
credentials are encrypted using Windows secure storage. PDF documents can
be saved or printed through the Windows dialogs. Local debt notifications
are checked while the application is running.
