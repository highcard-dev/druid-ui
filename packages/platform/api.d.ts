declare module 'druid:platform/api' {
  /**
   * Returns the current visitor’s public username when signed in.
   */
  export function getViewer(): Promise<Viewer>;
  export function getRouteContext(): Promise<RouteContext>;
  export function getPublicDeployments(): Promise<Array<Listing>>;
  export function getPublicDeployment(id: string): Promise<Listing>;
  export function getScrolls(): Promise<Array<Category>>;
  export function getCommunityScrolls(): Promise<Array<Category>>;
  export function getPlans(artifact: string): Promise<Array<Plan>>;
  export function getTags(repository: string): Promise<Array<Artifact>>;
  export function getArtifactMeta(artifact: string): Promise<Metadata>;
  export function getPublicArtifact(reference: string): Promise<Artifact>;
  export function getDeployments(): Promise<Array<Deployment>>;
  export function getSubscribedDeployments(): Promise<Array<Deployment>>;
  export function getDeployment(id: string): Promise<Deployment>;
  export function getDeploymentStatus(id: string): Promise<Status>;
  export function getHealth(id: string): Promise<Health>;
  export function getVersion(id: string): Promise<string>;
  export function getResourceLimits(id: string): Promise<Limits>;
  export function getResourceStats(id: string, intervalSeconds: number): Promise<Stats>;
  export function getEndpoints(id: string): Promise<Array<Endpoint>>;
  export function getPorts(id: string): Promise<Array<Port>>;
  export function getQueue(id: string): Promise<Array<Task>>;
  export function getConsoles(id: string): Promise<Array<ConsoleInfo>>;
  export function getRuntimeScroll(id: string): Promise<RuntimeScroll>;
  export function getInstalledRelease(id: string): Promise<string>;
  export function resolveScrollRevision(id: string, tag: string): Promise<string>;
  export function getUiPackages(id: string): Promise<Array<UiPackage>>;
  /**
   * An absent deployment filter includes the visitor’s current and archived deployments.
   * References are opaque and valid only in the guest instance that listed them.
   */
  export function getBackups(deploymentId: string | undefined): Promise<Array<Backup>>;
  export function createBackup(id: string, name: string): Promise<void>;
  export function restoreBackup(reference: string, targetDeploymentId: string): Promise<void>;
  export function deleteBackup(reference: string): Promise<void>;
  export function addSubscribedDeployment(id: string): Promise<void>;
  export function removeSubscribedDeployment(id: string): Promise<void>;
  export function editDeploymentOrder(ids: Array<string>): Promise<void>;
  export function createDeployment(config: Selection): Promise<string>;
  export function resumeDeployment(id: string): Promise<void>;
  export function finishColdStart(id: string): Promise<void>;
  export function restartDeployment(id: string): Promise<void>;
  export function runDeclaredCommand(id: string, command: string): Promise<void>;
  export function retireDeployment(id: string, backup: boolean): Promise<void>;
  export function deleteDeployment(id: string): Promise<void>;
  export function factoryResetDeployment(id: string, backup: boolean): Promise<void>;
  export function getRegistryUsage(): Promise<RegistryUsage>;
  export function getRepositories(): Promise<Array<RegistryEntry>>;
  export function getRepositoryTags(repository: string): Promise<Array<Revision>>;
  export function getMyScrollRepository(repository: string): Promise<Array<Category>>;
  export function previewScrollPublication(repository: string): Promise<Array<Publication>>;
  export function publishDeployment(listing: Listing): Promise<void>;
  export function unpublishDeployment(id: string): Promise<void>;
  export function publishUiPackage(id: string, scope: string): Promise<void>;
  export function publishScroll(repository: string, expectedSnapshot: Array<Publication>, reviewedPublicContent: boolean): Promise<void>;
  export function unpublishScroll(repository: string): Promise<void>;
  export function syncRegistryTag(repository: string, revision: Revision, mode: SyncMode, reviewedPublicContent: boolean): Promise<void>;
  export function deleteScroll(id: string): Promise<void>;
  export function deleteRepository(repository: string): Promise<void>;
  export function applyDeploymentUpdate(id: string, tag: string): Promise<void>;
  export function getPerks(): Promise<Perks>;
  export function getManaDrops(): Promise<Array<DropInfo>>;
  export function redeemManaDrop(id: string): Promise<void>;
  export function getManaUsage(deploymentId: string | undefined, interval: string, group: string): Promise<Array<Usage>>;
  export function spendManaOnDeployment(config: Selection): Promise<string>;
  export function unlockDeployment(id: string): Promise<void>;
  export function changeDeploymentPlan(id: string, plan: string, updateStorage: boolean): Promise<void>;
  export function readDataFile(id: string, path: string): Promise<string>;
  export function writeDataFile(id: string, path: string, content: string): Promise<void>;
  export function writeDataFileIfMatch(id: string, path: string, content: string, fingerprint: string): Promise<FileResult>;
  export interface Viewer {
    signedIn: boolean,
    username?: string,
  }
  export interface RouteContext {
    path: string,
    basePath: string,
  }
  export interface Listing {
    deploymentId: string,
    title: string,
    description: string,
    wasmUrl: string,
  }
  export interface Repository {
    id?: string,
    name: string,
    tags: Array<string>,
  }
  export interface Category {
    slug: string,
    repositories: Array<Repository>,
  }
  /**
   * Price per hour and monthly cap are in thousandths of a Mana, matching the Druid API.
   */
  export interface Plan {
    slug: string,
    ram: string,
    cpu: number,
    storage: string,
    price: number,
    maxPrice: number,
  }
  export interface Artifact {
    slug: string,
    artifact: string,
    image: string,
    category: string,
  }
  export interface Metadata {
    name?: string,
    description?: string,
    body: string,
  }
  export interface Deployment {
    id: string,
    name: string,
    icon?: string,
    plan?: string,
    status?: string,
    position?: number,
  }
  export interface Status {
    deployment?: string,
    engine?: string,
  }
  export interface Health {
    mode: string,
    progress?: number,
  }
  export interface Limits {
    cpu?: string,
    ram?: string,
    storage?: string,
  }
  export interface Point {
    name: string,
    value: number,
  }
  export interface Stats {
    cpu: Array<Point>,
    memory: Array<Point>,
  }
  export interface Endpoint {
    name: string,
    protocol: string,
    address: string,
    port: number,
  }
  export interface Port {
    name: string,
    protocol: string,
    number: number,
    open: boolean,
  }
  export interface Task {
    command: string,
    procedure: string,
    status: string,
    exitCode?: number,
    changed: number,
  }
  export interface ConsoleInfo {
    name: string,
    kind: string,
    exitCode?: number,
  }
  export interface RuntimeScroll {
    name: string,
    commands: Array<string>,
  }
  export interface UiPackage {
    scope: string,
    published: boolean,
  }
  export interface Backup {
    reference: string,
    deploymentLabel: string,
    name: string,
    digest: string,
    size: number,
    createdAt: string,
  }
  export interface RegistryUsage {
    used: number,
    limit: number,
  }
  export interface RegistryEntry {
    name: string,
    kind: string,
    published: boolean,
    active: boolean,
  }
  export interface Revision {
    tag: string,
    privateDigest?: string,
    publicDigest?: string,
  }
  export interface Publication {
    digest: string,
    tags: Array<string>,
  }
  /**
   * # Variants
   *
   * ## `"copy"`
   *
   * ## `"replace"`
   *
   * ## `"remove"`
   */
  export type SyncMode = 'copy' | 'replace' | 'remove';
  export interface Perk {
    slug: string,
    amount: number,
  }
  export interface Perks {
    total: number,
    active: Array<Perk>,
    available: Array<Perk>,
  }
  export interface DropInfo {
    id: string,
    amount: number,
  }
  export interface Usage {
    time: string,
    price: number,
    total: number,
  }
  export interface FileResult {
    status: string,
    fingerprint: string,
    remote?: string,
  }
  export interface Selection {
    plan: string,
    kind: string,
    icon: string,
    image: string,
    artifact: string,
  }
}
