# Druid platform guest API

Install `@druid-ui/platform` alongside `@druid-ui/client`. The public interface can be imported by a page or a canvas. For example, a backup page can declare this world in `world.wit`.

```wit
package customer:backups;

world backups {
    include druid:openui/openui-client;
    import druid:platform/api;
}
```

Pass both `--wit=world.wit` and `--wit=node_modules/@druid-ui/platform/wit/platform.wit` to the Druid UI build CLI with `--world-name=backups`. For a canvas, include `druid:openui/canvas-base` and implement both canvas lifecycle exports. The application hosting the guest supplies the platform interface.

```ts
import { getViewer, getBackups, restoreBackup } from 'druid:platform/api';

const viewer = await getViewer();
const backups = viewer.signedIn ? await getBackups(undefined) : [];

export async function restoreSelected(reference: string, destinationDeploymentId: string) {
  await restoreBackup(reference, destinationDeploymentId);
}
```

Omit the deployment filter to list the signed-in visitor’s backups. References belong to one guest instance. Druid asks the visitor to confirm every restore with the source recovery point and destination. A cancelled call rejects. Host-owned file and usage grants expire when the guest unloads or the visitor changes.
