import type { IDBPDatabase } from "idb";
import { openOfflineDb, SUPERVISION_STORE } from "./db";
import type { SupervisionDraft } from "./supervision-types";

const STORE = SUPERVISION_STORE;

export class SupervisionDraftStore {
  private dbPromise: Promise<IDBPDatabase>;

  constructor(dbName = "raphl-offline") {
    this.dbPromise = openOfflineDb(dbName);
  }

  private async db() {
    return this.dbPromise;
  }

  async put(draft: SupervisionDraft) {
    await (await this.db()).put(STORE, draft);
  }

  async get(id: string) {
    return (await (await this.db()).get(STORE, id)) as SupervisionDraft | undefined;
  }

  async forProject(projectId: string) {
    return (await (await this.db()).getAllFromIndex(STORE, "projectId", projectId)) as SupervisionDraft[];
  }

  async all() {
    return (await (await this.db()).getAll(STORE)) as SupervisionDraft[];
  }

  async remove(id: string) {
    await (await this.db()).delete(STORE, id);
  }
}
