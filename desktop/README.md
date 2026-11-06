# CRM магазина — Windows

Build from the repository root with `npm run build:windows`.
The portable Windows x64 executable is written to
`release/windows/Mobipart-1.1.5-Windows-x64.exe` and needs no installation.

For development, run `npm run bundle:web` followed by `npm run desktop`.
`npm run desktop:smoke` checks the login screen, SQLite, encrypted session
storage and A4 PDF output using an isolated test profile in `release`.
Set `STORE_CRM_SMOKE_DIR` to an absolute output directory when running a
packaged executable with `--smoke-test`.

The Windows app connects to the same Supabase backend as Android. Session
credentials are encrypted using Windows secure storage. PDF documents can
be saved or printed through the Windows dialogs. Local debt notifications
are checked while the application is running.
