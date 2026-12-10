# Delivery Hub Setup

## Current instance

The root `index.html` previously embedded the production URL and public key
directly in Supabase client creation. The unchanged pair now serves as the
default for the centralized connection loader. Ship `delivery-deployment-config.js`
beside the root portal; its checked-in `null` selects that default. An invalid
or missing deployment asset fails closed rather than selecting another project.
The separate `deployment-ready` folder is an older site snapshot, not the
deployment source for this version of the portal.

The current portal creates one Supabase client, and the offline transport uses
the same connection. Existing business schema names are fixed, not editable
aliases. Setup inventories known tables, RPCs, storage, Auth and permissions,
and preserves the existing module logic and batch size. The inventory is not an
assertion about objects that can only be verified against the actual database.

## Prepare and stage a new instance

1. Sign in as a System Admin and select **Setup** after **Analytics**. Only the
   authenticated, server-resolved System Admin role is accepted. Setup needs
   a network connection; it cannot be authorized by an offline access snapshot.
2. Enter the standard HTTPS Supabase project URL and the target project's public
   publishable or legacy anon key. **Test connection** checks the public Auth
   settings endpoint without sending the active session. Check project ownership,
   Auth providers, Site URL and allowed redirects in Supabase separately.
3. Obtain a reviewed **schema-only** baseline from the current instance. This
   repository contains incremental migrations and SQL references, not the full
   fresh-install definitions for core objects such as User Master, Initiatives,
   Planner and To-Do tables. Do not infer or recreate those from API failures.
   Do not export production rows or Auth users as part of this process.
4. Run **Download catalog checks SQL** in the target project's Supabase SQL Editor.
   It reads PostgreSQL and Storage catalogs; it makes no changes. Compare the
   inventory against the baseline and migration history. `Configured` confirms
   only the individual check; `Missing` means the catalog did not contain the
   specific expected object; `Outdated` flags checks such as disabled RLS or an
   invalid index. A SQL execution error is a validation failure, not evidence
   that objects are missing. Review exact RPC signatures and grants, policies,
   constraints and indexes against the baseline before activation.
5. **Export Setup package** downloads the versioned manifest, candidate public
   configuration, catalog checks, reviewed-source SQL assets and checklist.
   Package export requires the named SQL assets to be served alongside the root
   portal. Apply only required scripts, in reviewed dependency order, using the
   SQL Editor. The package is not a single executable migration. Configure
   optional connector scheduling and secrets separately in Supabase. Deploy the
   Edge Functions used by the enabled modules; verify `admin-create-user` is
   available from the current project owner if it is needed.
6. The Supabase project owner must create the initial Auth account and link
   the active User Master profile to that Auth ID with `role = 'Admin'` and
   `admin_scope = 'system'`. Verify permissions with separate System Admin,
   Vertical Admin and normal-user accounts, including cross-user To-Do denial.
7. Save the public deployment asset from Setup and stage the current portal
   on a separate preview origin. Confirm that all modules load, write and sync
   against the intended staging project with test records.

## Activate, audit and roll back

After staging, schedule the cutover. Have users finish imports and edits,
drain offline synchronization queues, sign out, and close open tabs. Do not
publish while users are editing. Replacing the public asset cannot switch
connections in already-open tabs; do not instruct users to force reload while
work is in flight.

The deployment owner replaces `delivery-deployment-config.js` in the existing
static deployment with the generated asset. No `index.html` edit or privileged
browser credential is needed. Publish it with the current root portal and its
existing dependencies, plus `delivery-setup.js` and the curated migration
files referenced by `delivery-setup.js` if package export is enabled. Check
that the host is serving the latest asset before asking users to sign in again.
The activation ID gives the deployed client a new Auth storage key. Offline
datasets and write queues are separated by project, and the unchanged default
instance retains its existing offline and Auth storage keys.

Keep the generated **public** deployment asset in version control. Review the
commit author, timestamp, activation ID and public setting changes there; do
not record keys in audit notes. View timestamps in Asia/Kolkata. Roll back by
republishing a known-good public configuration with a new activation ID
(or restoring the `null` default after signing out/clearing any prior legacy
sessions). Setup does not override deployment history or publish changes from
the browser. JSON imports are validated candidates only; SQL and other package
metadata are not applied. Business records and private credentials are never
part of the package.
