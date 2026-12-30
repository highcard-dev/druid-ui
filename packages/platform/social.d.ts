declare module 'druid:account/social' {
  /**
   * Replace the activity. The host refreshes it until cleared or disposed.
   */
  export function setActivity(value: Activity): Promise<void>;
  export function clearActivity(): Promise<void>;
  /**
   * Consume one accepted join. Wait if none is queued.
   * The caller validates the data and handles game admission.
   */
  export function nextJoin(): Promise<string>;
  /**
   * Open Friends from a player gesture. Returns when the dialog closes.
   */
  export function openFriends(): Promise<void>;
  export interface Activity {
    status?: string,
    players?: number,
    maxPlayers?: number,
    /**
     * Opaque game-specific string. Omit to disable invites and direct joins.
     */
    joinData?: string,
  }
}
