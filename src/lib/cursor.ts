export interface Cursor {
  created_at: string;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Opaque cursor: base64url of "created_at|id" of the last row on the page. */
export function encodeCursor(c: Cursor): string {
  return Buffer.from(`${c.created_at}|${c.id}`, "utf8").toString("base64url");
}

export function decodeCursor(token: string): Cursor | null {
  try {
    const raw = Buffer.from(token, "base64url").toString("utf8");
    const [created_at, id, extra] = raw.split("|");
    if (extra !== undefined || !created_at || !id) return null;
    if (!UUID.test(id) || Number.isNaN(Date.parse(created_at))) return null;
    return { created_at, id };
  } catch {
    return null;
  }
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
