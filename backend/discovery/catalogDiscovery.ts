import type { CatalogCategory, CatalogObject, CatalogSummary } from '../../src/shared/types.js';
import { getOracleState, withTaggedReadOnlyOracleConnection } from '../config/oraclePool.js';
import { HML_CATALOG_OBJECTS } from '../data/tasyHmlFixtures.js';
import { getCatalogCache, replaceCatalogCache } from '../storage/sqlite.js';

export function classifyTableName(
  name: string,
  objectType: string,
  status: string,
  temporary?: string
): CatalogCategory {
  if (status === 'INVALID') {
    return 'INVALID_OBJECT';
  }
  if (temporary === 'Y' || /^W_/i.test(name)) {
    return 'GTT_TEMP';
  }
  if (objectType === 'VIEW') {
    return 'VIEW';
  }
  if (objectType !== 'TABLE') {
    return 'PLSQL_OBJECT';
  }
  if (/(REGRA|CRITERIO|EXCECAO|CONSISTENCIA|BLOQUEIO|VALIDACAO|RESTRICAO|CONDICAO)/i.test(name)) {
    return 'RULE_TABLE';
  }
  if (/(PARAMETR|CONFIG|PREFERENCIA)/i.test(name)) {
    return 'PARAM_TABLE';
  }
  if (/(LOG|AUDIT|ERRO|HISTORICO|TRACE)/i.test(name)) {
    return 'LOG_AUDIT';
  }
  return 'FUNCTION_META';
}

export async function refreshCatalog(owner = 'TASY'): Promise<CatalogSummary> {
  const oracle = getOracleState();
  let discovered: CatalogObject[] = [];

  if (oracle.mode === 'ORACLE_LIVE') {
    const liveObjects = await withTaggedReadOnlyOracleConnection('CATALOG_DISCOVERY', 'system', async (conn) => {
      const res = await conn.execute(
        `SELECT owner, object_name, object_type, status
           FROM all_objects
          WHERE owner = UPPER(:owner)
            AND object_type IN ('TABLE', 'VIEW', 'PROCEDURE', 'FUNCTION', 'PACKAGE', 'PACKAGE BODY', 'TRIGGER')
            AND ROWNUM <= 500
          ORDER BY object_name`,
        { owner },
        { outFormat: 4002 }
      );
      const rows = (res.rows ?? []) as Array<{
        OWNER: string;
        OBJECT_NAME: string;
        OBJECT_TYPE: CatalogObject['objectType'];
        STATUS: 'VALID' | 'INVALID';
      }>;
      const tempRes = await conn.execute(
        `SELECT table_name, temporary, duration
           FROM all_tables
          WHERE owner = UPPER(:owner)
            AND temporary = 'Y'`,
        { owner },
        { outFormat: 4002 }
      );
      const tempMap = new Map<string, { temporary: 'Y' | 'N'; duration: 'SYS$SESSION' | 'SYS$TRANSACTION' | null }>();
      for (const t of (tempRes.rows ?? []) as Array<{ TABLE_NAME: string; TEMPORARY: 'Y' | 'N'; DURATION: 'SYS$SESSION' | 'SYS$TRANSACTION' | null }>) {
        tempMap.set(t.TABLE_NAME, { temporary: t.TEMPORARY, duration: t.DURATION });
      }

      return rows.map((row): CatalogObject => {
        const tempInfo = tempMap.get(row.OBJECT_NAME);
        return {
          owner: row.OWNER,
          objectName: row.OBJECT_NAME,
          objectType: row.OBJECT_TYPE,
          status: row.STATUS,
          temporary: tempInfo?.temporary ?? 'N',
          duration: tempInfo?.duration ?? null,
          category: classifyTableName(row.OBJECT_NAME, row.OBJECT_TYPE, row.STATUS, tempInfo?.temporary),
          contextKeys: [],
        };
      });
    });

    if (liveObjects && liveObjects.length > 0) {
      discovered = liveObjects;
    }
  }

  if (discovered.length === 0) {
    discovered = HML_CATALOG_OBJECTS;
  }

  replaceCatalogCache(discovered);
  return summarizeCatalog(discovered, new Date().toISOString());
}

export async function getCatalogSummary(): Promise<CatalogSummary> {
  const cached = getCatalogCache();
  if (cached.objects.length === 0) {
    return refreshCatalog();
  }
  return summarizeCatalog(cached.objects, cached.updatedAt);
}

export async function searchCatalog(query: string, category?: string, limit = 50): Promise<CatalogObject[]> {
  const summary = await getCatalogSummary();
  const q = query.trim().toLowerCase();
  return summary.objects
    .filter((obj) => {
      if (category && category !== 'ALL' && obj.category !== category) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        obj.objectName.toLowerCase().includes(q) ||
        (obj.description ?? '').toLowerCase().includes(q) ||
        String(obj.cdFuncaoRelacionada ?? '').includes(q) ||
        obj.contextKeys.some((k) => k.toLowerCase().includes(q))
      );
    })
    .slice(0, Math.max(1, Math.min(200, limit)));
}

export async function getCatalogObjectDetails(owner: string, name: string): Promise<CatalogObject | null> {
  const summary = await getCatalogSummary();
  const found = summary.objects.find(
    (o) => o.owner.toUpperCase() === owner.toUpperCase() && o.objectName.toUpperCase() === name.toUpperCase()
  );
  return found ?? null;
}

function summarizeCatalog(objects: CatalogObject[], updatedAt: string): CatalogSummary {
  const counts: Record<CatalogCategory, number> = {
    RULE_TABLE: 0,
    PARAM_TABLE: 0,
    FUNCTION_META: 0,
    LOG_AUDIT: 0,
    GTT_TEMP: 0,
    PLSQL_OBJECT: 0,
    VIEW: 0,
    INVALID_OBJECT: 0,
  };
  for (const obj of objects) {
    counts[obj.category] = (counts[obj.category] ?? 0) + 1;
  }
  return {
    totalObjects: objects.length,
    lastRefreshedAt: updatedAt,
    counts,
    objects,
  };
}
