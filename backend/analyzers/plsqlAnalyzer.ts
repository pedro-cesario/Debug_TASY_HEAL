import type {
  AnalyzedPlsqlObject,
  PlsqlDependencyNode,
  PlsqlStructuralAnnotation,
  SourceSearchHit,
} from '../../src/shared/types.js';
import { getOracleState, withTaggedReadOnlyOracleConnection } from '../config/oraclePool.js';
import { HML_CATALOG_OBJECTS, HML_PLSQL_SOURCES } from '../data/tasyHmlFixtures.js';

export function analyzePlsqlSourceLines(sourceLines: string[]): {
  annotations: PlsqlStructuralAnnotation[];
  tablesRead: string[];
  tablesWritten: string[];
  gttWarnings: string[];
  dynamicSqlDetected: boolean;
  userContextDependencies: string[];
} {
  const annotations: PlsqlStructuralAnnotation[] = [];
  const tablesRead = new Set<string>();
  const tablesWritten = new Set<string>();
  const gttWarnings: string[] = [];
  const userContextDeps = new Set<string>();
  let dynamicSqlDetected = false;

  const gttNames = new Set(
    HML_CATALOG_OBJECTS.filter((o) => o.temporary === 'Y' || o.category === 'GTT_TEMP').map((o) =>
      o.objectName.toUpperCase()
    )
  );

  sourceLines.forEach((rawLine, idx) => {
    const lineNum = idx + 1;
    const line = rawLine.trim();
    const upper = line.toUpperCase();

    if (/^(IF|ELSIF|CASE)\b/i.test(line)) {
      annotations.push({
        line: lineNum,
        kind: 'DECISION_BRANCH',
        summary: 'Desvio Condicional PL/SQL',
        detail: line,
        severity: 'INFO',
      });
    }

    if (/(OBTER_VALOR_PARAMETRO|OBTER_PARAMETRO|FUNCAO_PARAM)/i.test(upper)) {
      annotations.push({
        line: lineNum,
        kind: 'PARAMETER_READ',
        summary: 'Leitura de Parâmetro Tasy',
        detail: line,
        severity: 'INFO',
      });
    }

    const ruleMatches = upper.match(/\b(REGRA_[A-Z0-9_]+)\b/g);
    if (ruleMatches) {
      for (const r of ruleMatches) {
        tablesRead.add(r);
        annotations.push({
          line: lineNum,
          kind: 'RULE_QUERY',
          summary: `Consulta à tabela de regra ${r}`,
          detail: line,
          severity: 'INFO',
        });
      }
    }

    if (/^CURSOR\s+[A-Z0-9_]+/i.test(line)) {
      annotations.push({
        line: lineNum,
        kind: 'CURSOR',
        summary: 'Definição de Cursor',
        detail: line,
        severity: 'INFO',
      });
    }

    if (/(EXECUTE\s+IMMEDIATE|EXEC_SQL_DINAMICO|DBMS_SQL)/i.test(upper)) {
      dynamicSqlDetected = true;
      annotations.push({
        line: lineNum,
        kind: 'DYNAMIC_SQL',
        summary: 'SQL Dinâmico Detectado',
        detail: line,
        severity: 'WARNING',
      });
    }

    if (/TRUNCATE\s+TABLE/i.test(upper)) {
      const msg = `TRUNCATE TABLE em linha ${lineNum}: limpa os dados da tabela temporária na sessão inteira.`;
      gttWarnings.push(msg);
      annotations.push({
        line: lineNum,
        kind: 'GTT_TRAP',
        summary: 'Armadilha GTT / TRUNCATE',
        detail: line,
        severity: 'CRITICAL',
      });
    }

    for (const gtt of gttNames) {
      if (upper.includes(gtt)) {
        const msg = `Uso de Global Temporary Table ${gtt} (SYS$SESSION) na linha ${lineNum}: dados isolados por sessão Oracle.`;
        if (!gttWarnings.includes(msg)) {
          gttWarnings.push(msg);
        }
        annotations.push({
          line: lineNum,
          kind: 'GTT_TRAP',
          summary: `Referência à GTT ${gtt}`,
          detail: line,
          severity: 'WARNING',
        });
      }
    }

    if (/(SYS_CONTEXT|NM_USUARIO_COR|NM_USUARIO_P|USERENV)/i.test(upper)) {
      userContextDeps.add(line);
      annotations.push({
        line: lineNum,
        kind: 'USER_CONTEXT',
        summary: 'Dependência de Contexto / Usuário Oracle',
        detail: line,
        severity: 'WARNING',
      });
    }

    const fromMatch = upper.match(/\bFROM\s+(?:TASY\.)?([A-Z0-9_]+)/);
    if (fromMatch && fromMatch[1] && !['DUAL'].includes(fromMatch[1])) {
      tablesRead.add(fromMatch[1]);
    }
    const joinMatch = upper.match(/\bJOIN\s+(?:TASY\.)?([A-Z0-9_]+)/);
    if (joinMatch && joinMatch[1]) {
      tablesRead.add(joinMatch[1]);
    }
    const writeMatch = upper.match(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:TASY\.)?([A-Z0-9_]+)/);
    if (writeMatch && writeMatch[1]) {
      tablesWritten.add(writeMatch[1]);
    }
  });

  return {
    annotations,
    tablesRead: Array.from(tablesRead),
    tablesWritten: Array.from(tablesWritten),
    gttWarnings,
    dynamicSqlDetected,
    userContextDependencies: Array.from(userContextDeps),
  };
}

function collectInvalidDeps(node: PlsqlDependencyNode, acc: string[] = []): string[] {
  if (node.status === 'INVALID') {
    acc.push(`${node.owner}.${node.name} (${node.type})`);
  }
  for (const child of node.children) {
    collectInvalidDeps(child, acc);
  }
  return acc;
}

export async function inspectPlsqlObject(
  owner: string,
  objectName: string,
  objectType?: string
): Promise<AnalyzedPlsqlObject | null> {
  const key = `${owner.toUpperCase()}.${objectName.toUpperCase()}`;
  const oracle = getOracleState();

  if (oracle.mode === 'ORACLE_LIVE') {
    const live = await withTaggedReadOnlyOracleConnection('INSPECT_PLSQL', objectName, async (conn) => {
      const srcRes = await conn.execute(
        `SELECT text FROM all_source WHERE owner = UPPER(:owner) AND name = UPPER(:name) ${
          objectType ? 'AND type = UPPER(:type)' : ''
        } ORDER BY type, line`,
        objectType ? { owner, name: objectName, type: objectType } : { owner, name: objectName },
        { outFormat: 4002 }
      );
      const lines = ((srcRes.rows ?? []) as Array<{ TEXT: string }>).map((r) => r.TEXT.replace(/\r?\n$/, ''));
      if (lines.length === 0) {
        return null;
      }
      const structural = analyzePlsqlSourceLines(lines);
      const depRes = await conn.execute(
        `SELECT referenced_owner, referenced_name, referenced_type
           FROM all_dependencies
          WHERE owner = UPPER(:owner) AND name = UPPER(:name)
            AND referenced_owner NOT IN ('SYS', 'PUBLIC')
            AND ROWNUM <= 50`,
        { owner, name: objectName },
        { outFormat: 4002 }
      );
      const children: PlsqlDependencyNode[] = (
        (depRes.rows ?? []) as Array<{
          REFERENCED_OWNER: string;
          REFERENCED_NAME: string;
          REFERENCED_TYPE: PlsqlDependencyNode['type'];
        }>
      ).map((d) => ({
        owner: d.REFERENCED_OWNER,
        name: d.REFERENCED_NAME,
        type: d.REFERENCED_TYPE,
        status: 'VALID',
        depth: 1,
        children: [],
      }));

      return {
        owner: owner.toUpperCase(),
        objectName: objectName.toUpperCase(),
        objectType: objectType?.toUpperCase() || 'PROCEDURE',
        status: 'VALID' as const,
        sourceLines: lines,
        arguments: [],
        annotations: structural.annotations,
        dependencies: {
          owner: owner.toUpperCase(),
          name: objectName.toUpperCase(),
          type: (objectType?.toUpperCase() as PlsqlDependencyNode['type']) || 'PROCEDURE',
          status: 'VALID' as const,
          depth: 0,
          children,
        },
        triggersTouched: [],
        viewsExpanded: [],
        tablesRead: structural.tablesRead,
        tablesWritten: structural.tablesWritten,
        gttWarnings: structural.gttWarnings,
        dynamicSqlDetected: structural.dynamicSqlDetected,
        userContextDependencies: structural.userContextDependencies,
        invalidDependencies: [],
      };
    });

    if (live) {
      return live;
    }
  }

  const fixture = HML_PLSQL_SOURCES[key];
  if (!fixture) {
    return null;
  }

  const structural = analyzePlsqlSourceLines(fixture.sourceLines);
  const invalidDependencies = collectInvalidDeps(fixture.dependencies);

  return {
    owner: fixture.owner,
    objectName: fixture.objectName,
    objectType: fixture.objectType,
    status: fixture.status,
    sourceLines: fixture.sourceLines,
    arguments: fixture.arguments,
    annotations: structural.annotations,
    dependencies: fixture.dependencies,
    triggersTouched: fixture.triggersTouched,
    viewsExpanded: fixture.viewsExpanded,
    tablesRead: structural.tablesRead,
    tablesWritten: structural.tablesWritten,
    gttWarnings: structural.gttWarnings,
    dynamicSqlDetected: structural.dynamicSqlDetected,
    userContextDependencies: structural.userContextDependencies,
    invalidDependencies,
  };
}

export async function searchPlsqlSource(
  pattern: string,
  objectType?: string,
  limit = 100
): Promise<SourceSearchHit[]> {
  const cleanPattern = pattern.trim();
  if (!cleanPattern) {
    return [];
  }

  let regex: RegExp;
  try {
    regex = new RegExp(cleanPattern, 'i');
  } catch {
    const escaped = cleanPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    regex = new RegExp(escaped, 'i');
  }

  const hits: SourceSearchHit[] = [];
  for (const src of Object.values(HML_PLSQL_SOURCES)) {
    if (objectType && objectType !== 'ALL' && src.objectType !== objectType) {
      continue;
    }
    src.sourceLines.forEach((lineText, idx) => {
      if (hits.length >= limit) {
        return;
      }
      if (regex.test(lineText)) {
        hits.push({
          owner: src.owner,
          objectName: src.objectName,
          objectType: src.objectType,
          status: src.status,
          line: idx + 1,
          lineText,
          contextBefore: src.sourceLines.slice(Math.max(0, idx - 2), idx),
          contextAfter: src.sourceLines.slice(idx + 1, Math.min(src.sourceLines.length, idx + 3)),
        });
      }
    });
  }
  return hits;
}

export function listInspectableObjects(): Array<{ owner: string; objectName: string; objectType: string; cdFuncao?: number }> {
  return Object.values(HML_PLSQL_SOURCES).map((s) => ({
    owner: s.owner,
    objectName: s.objectName,
    objectType: s.objectType,
    cdFuncao: s.cdFuncao,
  }));
}
