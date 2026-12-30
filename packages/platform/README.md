# Druid platform guest API

Install `@druid-ui/platform` alongside `@druid-ui/client`. The public interface can be imported by a page or a canvas. For example, a backup page can declare this world in `world.wit`.

```wit
package customer:backups;

world backups {
    export druid:openui/client;
    import druid:platform/api;
}
```

The SDK resolves the installed platform WIT when building the guest. A canvas exports `druid:openui/canvas-client` for `init` and `druid:openui/viewport-client` for `resize`. The application hosting the guest supplies the platform interface.

```ts
import { getViewer, getBackups, restoreBackup } from 'druid:platform/api';

const viewer = await getViewer();
const backups = viewer.signedIn ? await getBackups(undefined) : [];

export async function restoreSelected(reference: string, destinationDeploymentId: string) {
  await restoreBackup(reference, destinationDeploymentId);
}
```

## Avatars

`(await getViewer()).id` is the optional stable Druid user UUID, not a session ID or proof of identity. Apps can correlate this identifier across visits. If it is absent, skip the viewer avatar. Both synchronous helpers also accept another user UUID already known to the app:

```ts
import { getAvatarUrl, getAvatarPixels } from 'druid:platform/api';

export function avatar(id: string) {
  const url = getAvatarUrl(id); // SVG data URI
  const { width, height, pixels } = getAvatarPixels(id); // RGBA8 Uint8Array
  return { url, width, height, pixels };
}
```

The Druid host generates both forms locally, without checking whether the user exists. Pass a hyphenated UUID; malformed input can trap. Pixels start at the top left with `width * 4` bytes per row. Reuse the result rather than calling per frame. Deploy the supporting host before loading newly built guests.

## Backups

Omit the deployment filter to list the signed-in visitor’s backups. References belong to one guest instance.

Platform methods run with the visiting user’s server permissions. For repository publication, pass the snapshot from `preview-scroll-publication`. For tag synchronization, pass the revision from `get-repository-tags`. Both methods forward the caller’s explicit `reviewed-public-content` value to the registry.

## Migration to 4.0.0-rc.6

Rebuild guests against this release if their component imports the previous
`druid:platform/api` interface with deployment subscriptions or data file
operations. Remove calls to the old subscription functions. Manage App
favorites in Druid. For deployment files, use the contextual
`load_file`, `save_file`, and `save_file_if_match` host tools in an App linked
to a deployment you own.

## Joining a game

Add `import druid:account/social;` to the guest world when targeting a host with
social support. The build tool stages the interface from
`@druid-ui/platform/social.wit`. Rust guests can copy it into
`deps/account/social.wit` alongside other definitions of the same package.

Publish a short status, optional player counts and opaque join data with
`set-activity` after entering a room. Clear it on leaving. The host owns the
refresh timer and the user's sharing preferences. Treat an unsupported or
signed-out host as a reason to keep playing without social features.

Wait on one `next-join` call at a time, including on startup. Validate the
returned string using the same rules as manual room entry. Never execute it
as a command or log it. The game decides admission. A player who has received
a room code can still share it after the invitation expires.

Call `open-friends` from a button press in the focused published app. The host
shows Friends over the running game and resolves on dismissal without sharing
friend data. Keep listening for `next-join` independently. Handle an unavailable
host or missing player gesture by leaving gameplay uninterrupted.
