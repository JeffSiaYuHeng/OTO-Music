export interface StoredObject {
  key: string;
  size: number;
  contentType: string;
}

export interface StorageDriver {
  readonly name: string;
  put(key: string, data: Buffer, contentType: string): Promise<StoredObject>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<boolean>;
  list(prefix?: string): Promise<StoredObject[]>;
  stat(key: string): Promise<StoredObject | null>;
  /** URL the browser should fetch from (may be an API route for local storage). */
  publicUrl(key: string): string;
}
